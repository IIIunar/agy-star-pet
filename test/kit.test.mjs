import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  assemblePayload,
  buildTeardownExpression,
  KIT_ATTR,
  KIT_NAMESPACE,
  KIT_STYLE_ID,
} from '../lib/bundler.mjs';
import { isMaxModelTier, parseModelSignal, resolveModelTheme } from '../lib/agy-signals.mjs';
import { readAgyHostSnapshot } from '../lib/agy-host-watcher.mjs';
import { discoverDebugPort } from '../lib/cdp-client.mjs';
import {
  assertAllowedCdpMethod,
  assertLoopbackUrl,
  assertNoSymlinkPath,
  isTrustedTopFrameContext,
  writeFileAtomic,
} from '../lib/security.mjs';
import { isEligibleHostPage, redactTargetSummary } from '../lib/target-filter.mjs';
import { deployPluginBundle, undeployPluginBundle } from '../tools/cli.mjs';
import { buildReadOnlyProbeExpression } from '../tools/dom-probe.mjs';
import { createMacosLauncher, isManagedLauncher, removeMacosLauncher } from '../tools/macos-launcher.mjs';
import { PET_ATLAS_META } from '../ui/pet-atlas.js';
import { PET_EGGS_META } from '../ui/pet-eggs-atlas.js';
import { BridgeDaemon, extractConversationIdFromUrl } from '../sidecars/bridge/daemon.mjs';

const __filename = fileURLToPath(import.meta.url);
const ROOT_DIR = path.resolve(path.dirname(__filename), '..');

function makeMockDom() {
  const elements = [];
  let arcCallCount = 0;
  let fillRectCallCount = 0;
  let drawnTexts = [];
  let petCanvasOps = [];
  let petLastShadow = { blur: 0, color: '' };
  const windowListeners = new Map();
  let mockStopBtn = null;
  const createEl = (tag) => {
    const attrs = new Map();
    const styles = new Map();
    const listeners = new Map();
    const classes = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      children: [],
      parentNode: null,
      parentElement: null,
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        toggle(c, force) {
          if (force === true) { classes.add(c); return true; }
          if (force === false) { classes.delete(c); return false; }
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        },
        contains(c) { return classes.has(c); },
      },
      style: {
        setProperty(k, v) { styles.set(k, v); },
        removeProperty(k) { styles.delete(k); },
        getPropertyValue(k) { return styles.get(k) || ''; },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(child) {
        child.parentNode = el;
        child.parentElement = el;
        el.children.push(child);
        if (!elements.includes(child)) elements.push(child);
        return child;
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      remove() {
        if (el.parentNode) {
          el.parentNode.children = el.parentNode.children.filter((c) => c !== el);
          el.parentNode = null;
          el.parentElement = null;
        }
        const idx = elements.indexOf(el);
        if (idx >= 0) elements.splice(idx, 1);
      },
      addEventListener(type, fn, opts) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
        if (opts && opts.signal && typeof opts.signal.addEventListener === 'function') {
          opts.signal.addEventListener('abort', () => {
            const arr = listeners.get(type);
            if (arr) {
              const idx = arr.indexOf(fn);
              if (idx >= 0) arr.splice(idx, 1);
            }
          });
        }
      },
      dispatchEvent(type, ev = {}) {
        for (const fn of (listeners.get(type) || []).slice()) fn(ev);
        if (type === 'pointermove' || type === 'pointerup' || type === 'pointercancel') {
          windowObj.dispatchEvent(type, ev);
        }
      },
      setPointerCapture() {},
      getBoundingClientRect() {
        return { x: 10, y: 20, left: 10, top: 20, width: 420, height: 136 };
      },
    };
    return el;
  };

  const documentElement = createEl('html');
  const head = createEl('head');
  const body = createEl('body');
  documentElement.appendChild(head);
  documentElement.appendChild(body);

  // Add a sample React-backed button with data-testid for probe testing
  const modelBtn = createEl('button');
  modelBtn.setAttribute('data-testid', 'model-selector-trigger');
  modelBtn.setAttribute('role', 'button');
  modelBtn.textContent = 'Gemini Pro';
  modelBtn['__reactFiber$mock'] = { memoizedProps: { onClick: () => {}, disabled: false } };
  body.appendChild(modelBtn);

  const document = {
    title: 'Antigravity Mock',
    hidden: false,
    documentElement,
    head,
    body,
    createElement: createEl,
    addEventListener() {},
    getElementById(id) {
      return elements.find((e) => e.id === id) || null;
    },
    querySelector(sel) {
      if (typeof sel === 'string' && sel.includes('Stop')) {
        return mockStopBtn;
      }
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-testid]') return elements.filter((e) => e.getAttribute('data-testid'));
      if (sel === '[data-testid="agent-input-box"]') {
        return elements.filter((e) => e.getAttribute('data-testid') === 'agent-input-box');
      }
      if (sel === '[role]') return elements.filter((e) => e.getAttribute('role'));
      if (sel === 'button') return elements.filter((e) => e.tagName === 'BUTTON');
      if (sel === '[contenteditable="true"][aria-label="Message input"]') {
        return elements.filter(
          (e) => e.getAttribute('contenteditable') === 'true' && e.getAttribute('aria-label') === 'Message input'
        );
      }
      if (typeof sel === 'string' && sel.includes('aria-label*="Message"')) {
        return elements.filter(
          (e) =>
            e.getAttribute('contenteditable') === 'true' &&
            /(message|ask|prompt|chat|input)/i.test(String(e.getAttribute('aria-label') || ''))
        );
      }
      if (typeof sel === 'string' && sel.includes('[role="combobox"][contenteditable="true"]')) {
        return elements.filter(
          (e) =>
            e.getAttribute('contenteditable') === 'true' &&
            (e.getAttribute('role') === 'combobox' || e.getAttribute('role') === 'textbox')
        );
      }
      if (typeof sel === 'string' && sel.includes('textarea')) {
        return elements.filter((e) => e.tagName === 'TEXTAREA');
      }
      if (sel === '[contenteditable="true"]') {
        return elements.filter((e) => e.getAttribute('contenteditable') === 'true');
      }
      return [];
    },
  };

  // Add getContext mock for canvas elements
  const origCreateEl = createEl;
  document.createElement = (tag) => {
    const el = origCreateEl(tag);
    if (tag.toLowerCase() === 'canvas') {
      el.width = 0;
      el.height = 0;
      el.getContext = () => {
        const ctx = {
          shadowBlur: 0,
          shadowColor: '',
          shadowOffsetX: 0,
          shadowOffsetY: 0,
          setTransform() {},
          clearRect() {
            if (el.id === 'agy-ui-kit-pet-canvas') {
              petCanvasOps = [];
              petLastShadow = { blur: 0, color: '' };
            }
          },
          drawImage() {
            if (el.id === 'agy-ui-kit-pet-canvas') {
              petCanvasOps.push('drawImage');
              if (ctx.shadowBlur > 0) {
                petLastShadow = { blur: ctx.shadowBlur, color: String(ctx.shadowColor || '') };
              }
            }
          },
          fillRect() {
            fillRectCallCount += 1;
            if (el.id === 'agy-ui-kit-pet-canvas') petCanvasOps.push('fillRect');
          },
          fillText(txt) {
            drawnTexts.push(String(txt || ''));
          },
          strokeText(txt) {
            drawnTexts.push(String(txt || ''));
          },
          beginPath() {},
          arc() { arcCallCount += 1; },
          ellipse() {},
          fill() {},
          stroke() {},
          save() {},
          restore() {},
          translate() {},
          rotate() {},
          scale() {},
          measureText(txt) { return { width: String(txt || '').length * 7 }; },
          createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
          getImageData(x, y, w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
          putImageData() {},
          strokeStyle: '',
          lineWidth: 1,
          textAlign: 'start',
          imageSmoothingEnabled: true,
          imageSmoothingQuality: 'high',
        };
        return ctx;
      };
    }
    return el;
  };

  let rafCb = null;
  const windowObj = {
    innerWidth: 1440,
    innerHeight: 900,
    devicePixelRatio: 2,
    document,
    AbortController,
    performance,
    setTimeout,
    clearTimeout,
    Image: class MockImage {
      set src(v) {
        this._src = v;
        if (typeof this.onload === 'function') this.onload();
      }
    },
    addEventListener(type, fn, opts) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
      if (opts && opts.signal && typeof opts.signal.addEventListener === 'function') {
        opts.signal.addEventListener('abort', () => {
          const arr = windowListeners.get(type);
          if (arr) {
            const idx = arr.indexOf(fn);
            if (idx >= 0) arr.splice(idx, 1);
          }
        });
      }
    },
    dispatchEvent(type, ev = {}) {
      for (const fn of (windowListeners.get(type) || []).slice()) fn(ev);
    },
    requestAnimationFrame: (cb) => {
      rafCb = cb;
      return 1;
    },
    cancelAnimationFrame() {
      rafCb = null;
    },
    getComputedStyle: (el) => Object.assign(['--bg-primary', '--fg-primary'], (el && el.style) || {}),
    location: { pathname: '/chat/conv-1', href: 'vscode-file://vscode-app/chat/conv-1' },
  };
  windowObj.window = windowObj;
  windowObj.globalThis = windowObj;
  return {
    windowObj,
    document,
    modelBtn,
    tickRaf: (ts) => rafCb && rafCb(ts),
    getArcCallCount: () => arcCallCount,
    resetArcCallCount: () => { arcCallCount = 0; },
    getFillRectCallCount: () => fillRectCallCount,
    resetFillRectCallCount: () => { fillRectCallCount = 0; },
    getDrawnTexts: () => drawnTexts.slice(),
    resetDrawnTexts: () => { drawnTexts = []; },
    getPetCanvasOps: () => petCanvasOps.slice(),
    getPetLastShadow: () => ({ ...petLastShadow }),
    setMockStopBtn: (el) => { mockStopBtn = el; },
  };
}

test('Security: CDP domain allowlist permits Page/Runtime/Target and blocks invasive domains', () => {
  assert.equal(assertAllowedCdpMethod('Page.enable'), 'Page.enable');
  assert.equal(assertAllowedCdpMethod('Runtime.evaluate'), 'Runtime.evaluate');
  assert.equal(assertAllowedCdpMethod('Target.getTargets'), 'Target.getTargets');

  for (const blocked of ['Network.enable', 'Fetch.enable', 'Debugger.pause', 'Storage.getCookies', 'Input.dispatchKeyEvent', 'invalid']) {
    assert.throws(() => assertAllowedCdpMethod(blocked));
  }
});

test('Security: Loopback guard strictly restricts CDP endpoints to local loopback', () => {
  assert.equal(assertLoopbackUrl('http://127.0.0.1:9222/json/list', ['http:']).hostname, '127.0.0.1');
  assert.equal(assertLoopbackUrl('ws://localhost:9222/devtools/page/1', ['ws:']).hostname, 'localhost');
  assert.throws(() => assertLoopbackUrl('http://192.168.1.50:9222/json/list', ['http:']));
  assert.throws(() => assertLoopbackUrl('ws://example.com/devtools/page/1', ['ws:']));
  assert.throws(() => assertLoopbackUrl('file:///etc/passwd', ['http:', 'ws:']));
});

test('Security: Main-frame binding verification fails closed on iframes and isolated worlds', () => {
  const entry = {
    mainFrameId: 'MAIN_1',
    contexts: new Map([
      [1, { frameId: 'MAIN_1', isDefault: true }],
      [2, { frameId: 'MAIN_1', isDefault: false }],
      [3, { frameId: 'SUBFRAME_2', isDefault: true }],
    ]),
  };
  assert.equal(isTrustedTopFrameContext(entry, 1), true);
  assert.equal(isTrustedTopFrameContext(entry, 2), false);
  assert.equal(isTrustedTopFrameContext(entry, 3), false);
  assert.equal(isTrustedTopFrameContext(entry, 999), false);
  assert.equal(isTrustedTopFrameContext({ mainFrameId: null, contexts: new Map() }, 1), false);
});

test('Security: Symlink guard rejects symlinked paths and runtime avoids innerHTML/eval', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-kit-sym-'));
  try {
    const realFile = path.join(tmpDir, 'real.txt');
    const linkFile = path.join(tmpDir, 'link.txt');
    writeFileAtomic(realFile, 'hello', 0o600);
    fs.symlinkSync(realFile, linkFile);
    assert.throws(() => assertNoSymlinkPath(linkFile));
    assert.throws(() => writeFileAtomic(linkFile, 'nope', 0o600));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const runtimeSrc = fs.readFileSync(path.join(ROOT_DIR, 'ui', 'runtime.js'), 'utf8');
  const petEngineSrc = fs.readFileSync(path.join(ROOT_DIR, 'ui', 'pet-engine.js'), 'utf8');
  const agySignalsSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'agy-signals.mjs'), 'utf8');
  const agyWatcherSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'agy-host-watcher.mjs'), 'utf8');
  const buildPreviewSrc = fs.readFileSync(path.join(ROOT_DIR, 'tools', 'build-preview.mjs'), 'utf8');
  const previewIndexSrc = fs.readFileSync(path.join(ROOT_DIR, 'preview', 'index.html'), 'utf8');
  const previewStandalonePath = path.join(ROOT_DIR, 'preview', 'standalone.html');
  const previewStandaloneSrc = fs.existsSync(previewStandalonePath) ? fs.readFileSync(previewStandalonePath, 'utf8') : '';
  const forbiddenRe = /\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|\beval\s*\(|new\s+Function\s*\(/;
  assert.equal(forbiddenRe.test(runtimeSrc), false);
  assert.equal(forbiddenRe.test(petEngineSrc), false);
  assert.equal(forbiddenRe.test(agySignalsSrc), false);
  assert.equal(forbiddenRe.test(agyWatcherSrc), false);
  assert.equal(forbiddenRe.test(buildPreviewSrc), false);
  assert.equal(forbiddenRe.test(previewIndexSrc), false);
  if (previewStandaloneSrc) {
    assert.equal(forbiddenRe.test(previewStandaloneSrc), false);
  }
  assert.equal(/\.arc\s*\(/.test(petEngineSrc), false, 'pet-engine.js must contain zero ctx.arc() calls');
  const extUrlRe = /https?:\/\//i;
  assert.equal(extUrlRe.test(petEngineSrc), false, 'pet-engine.js must contain zero external URLs');
  assert.equal(extUrlRe.test(agySignalsSrc), false, 'agy-signals.mjs must contain zero external URLs');
  assert.equal(extUrlRe.test(agyWatcherSrc), false, 'agy-host-watcher.mjs must contain zero external URLs');
  assert.equal(extUrlRe.test(buildPreviewSrc), false, 'build-preview.mjs must contain zero external URLs');
  assert.equal(extUrlRe.test(previewIndexSrc), false, 'preview/index.html must contain zero external URLs');
  if (previewStandaloneSrc) {
    assert.equal(extUrlRe.test(previewStandaloneSrc), false, 'preview/standalone.html must contain zero external URLs');
  }
});

test('Target filter: selects Antigravity host pages, filters local web previews & devtools, and redacts query secrets', () => {
  assert.equal(
    isEligibleHostPage({
      type: 'page',
      title: 'Workspace - Antigravity',
      url: 'https://127.0.0.1:54422/c/1234',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1',
    }),
    true
  );
  assert.equal(
    isEligibleHostPage({
      type: 'page',
      title: 'Antigravity',
      url: 'file:///Applications/Antigravity.app/index.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1b',
    }),
    true
  );
  assert.equal(
    isEligibleHostPage({
      type: 'page',
      title: 'Local Dev App',
      url: 'http://127.0.0.1:8765/',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1c',
    }),
    false
  );
  assert.equal(
    isEligibleHostPage({
      type: 'page',
      title: 'DevTools - Antigravity',
      url: 'devtools://devtools/bundled/inspector.html',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/2',
    }),
    false
  );
  assert.equal(
    isEligibleHostPage({
      type: 'service_worker',
      title: 'SW',
      url: 'file:///sw.js',
      webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/3',
    }),
    false
  );

  const redacted = redactTargetSummary({
    id: '1',
    title: 'App',
    url: 'http://127.0.0.1:5000/?token=supersecret123&view=main',
  });
  assert.equal(redacted.url, 'http://127.0.0.1:5000/?token=<REDACTED>&view=main');
});

test('Bundler + Runtime + 19-Action + 36-Egg Pet Engine: idempotent mount, worn crown, persistent subagents, M19 stacking, 36 eggs, C1 transform, and clean teardown', () => {
  const { windowObj, document, modelBtn, tickRaf, getArcCallCount, resetArcCallCount } = makeMockDom();
  const payload = assemblePayload(ROOT_DIR);
  assert.ok(payload.bytes > 50_000, 'bundled payload must include offline sprite atlas');
  assert.match(payload.hash, /^[0-9a-f]{12}$/);

  const res1 = vm.runInNewContext(payload.expression, windowObj);
  assert.equal(res1.ok, true);
  assert.equal(res1.hasPet, true);
  assert.ok(windowObj[KIT_NAMESPACE]);
  assert.ok(document.getElementById(KIT_STYLE_ID));
  assert.ok(document.getElementById('agy-ui-kit-pet-stage'));
  assert.ok(document.documentElement.getAttribute(KIT_ATTR)?.includes(payload.hash));

  // Verify 256x256 Retina HD v16 core atlas (12x10 = 3072x2560, 116f incl. M19 slime_stack) AND 36-egg atlas (6x6 = 1536x1536, 36 eggs)
  assert.equal(PET_ATLAS_META.cellSize, 256, 'v16 Retina HD atlas cellSize must be 256');
  assert.equal(PET_ATLAS_META.width, 3072, 'v16 Retina HD atlas width must be 3072 (12 cols x 256)');
  assert.equal(PET_ATLAS_META.height, 2560, 'v16 Retina HD atlas height must be 2560 (10 rows x 256)');
  assert.ok(PET_ATLAS_META.stackMetrics, 'v16 atlas must expose pixel-exact stackMetrics');
  for (const roleKey of ['base', 'mid', 'top', 'crushed']) {
    const sm = PET_ATLAS_META.stackMetrics[roleKey];
    assert.ok(sm && Number.isFinite(sm.topY) && Number.isFinite(sm.bottomY) && Number.isFinite(sm.bodyWidth) && Number.isFinite(sm.centerX), `stackMetrics.${roleKey} must have finite metrics`);
    assert.equal(Array.isArray(sm.frames) && sm.frames.length, 2, `stackMetrics.${roleKey}.frames must have 2 frames`);
  }
  assert.equal(PET_EGGS_META.cellSize, 256, 'v16 eggs atlas cellSize must be 256');
  assert.equal(PET_EGGS_META.width, 1536, 'v16 eggs atlas width must be 1536 (6 cols x 256)');
  assert.equal(PET_EGGS_META.height, 1536, 'v16 eggs atlas height must be 1536 (6 rows x 256)');
  assert.equal(PET_EGGS_META.eggs.length, 36, 'v16 eggs atlas must contain all 36 eggs (E01-E36)');
  const pet = windowObj[KIT_NAMESPACE].pet;
  // Verify v14 default AGY config (Big Slime main form, Catgirl disabled by default, status pill hidden)
  assert.equal(pet.getState().form, 'big_slime', 'v14 default initialForm must be big_slime');
  assert.equal(pet.getState().enableCatgirl, false, 'v14 default enableCatgirl must be false');
  assert.equal(document.getElementById('agy-ui-kit-pill'), null, 'v14 showStatusPill must default to false');
  assert.equal(pet.setForm('catgirl'), false, 'setForm(catgirl) must return false when enableCatgirl === false');
  assert.equal(pet.transform('catgirl'), false, 'transform(catgirl) must return false when enableCatgirl === false');
  assert.equal(pet.play('M09'), false, 'play(M09) must return false when enableCatgirl === false');
  // Re-enable Catgirl explicitly to run full 19-module & D1 backward-compatibility regression assertions
  pet.update({ pet: { enableCatgirl: true } });
  assert.equal(pet.getState().enableCatgirl, true);
  const mods = pet.listModules();
  assert.equal(mods.length, 19);
  const m02 = mods.find((m) => m.id === 'M02');
  const m03 = mods.find((m) => m.id === 'M03');
  const m04 = mods.find((m) => m.id === 'M04');
  const m06 = mods.find((m) => m.id === 'M06');
  const m07 = mods.find((m) => m.id === 'M07');
  const m10 = mods.find((m) => m.id === 'M10');
  const m16 = mods.find((m) => m.id === 'M16');
  const m17 = mods.find((m) => m.id === 'M17');
  const m18 = mods.find((m) => m.id === 'M18');
  const m19 = mods.find((m) => m.id === 'M19');
  assert.equal(m02?.frames, 12, 'M02 slime_hop must have 12 frames');
  assert.equal(m03?.frames, 8, 'M03 slime_melt must have 8 frames');
  assert.equal(m04?.frames, 8, 'M04 slime_pet must have 8 frames');
  assert.equal(m06?.frames, 6, 'M06 slime_bounce must have 6 frames');
  assert.equal(m07?.frames, 8, 'M07 slime_shock must have 8 frames');
  assert.equal(m10?.frames, 8, 'M10 d1_walk must have 8 frames');
  assert.equal(m16?.key, 'd1_drag');
  assert.equal(m17?.key, 'd1_fall_land');
  assert.equal(m17?.frames, 6, 'M17 d1_fall_land must have 6 frames');
  assert.equal(m18?.key, 'big_slime_split', 'M18 key must be big_slime_split');
  assert.equal(m18?.form, 'big_slime', 'M18 form must be big_slime');
  assert.equal(m18?.frames, 8, 'M18 big_slime_split must have 8 frames');
  assert.equal(m18?.loop, false, 'M18 big_slime_split must have loop === false');
  assert.equal(m19?.key, 'slime_stack', 'M19 key must be slime_stack');
  assert.equal(m19?.form, 'slime', 'M19 form must be slime');
  assert.equal(m19?.frames, 8, 'M19 slime_stack must have 8 frames');
  assert.equal(m19?.loop, true, 'M19 slime_stack must have loop === true');
  const totalActionFrames = mods.reduce((sum, m) => sum + m.frames, 0);
  assert.equal(totalActionFrames, 112, '19 action modules must total 112 frames (+4 props = 116)');
  const propsMod = PET_ATLAS_META.modules.find((m) => m.id === 'PROPS');
  assert.equal(propsMod?.frames?.length, 4, 'PROPS module must have 4 frames');
  assert.equal(
    PET_ATLAS_META.modules.reduce((sum, m) => sum + m.frames.length, 0),
    116,
    'atlas must contain 116 total frames (112 action + 4 props)'
  );

  for (const mod of mods) {
    assert.equal(pet.play(mod.id), true, `module ${mod.id} must play cleanly`);
    for (const ms of [0, 350, 900, 1800, 3300]) {
      const ch = pet.evaluateChoreography(mod.key, ms, { isPreview: true });
      assert.ok(Number.isInteger(ch.frameIdx) && ch.frameIdx >= 0 && ch.frameIdx < mod.frames, `${mod.id} frameIdx out of range`);
      for (const field of ['scaleX', 'scaleY', 'offsetX', 'offsetY', 'rotate', 'pivotY']) {
        assert.ok(Number.isFinite(ch[field]), `${mod.id}.${field} must be finite`);
      }
    }
    tickRaf(performance.now() + 16);
  }
  // Cleanly recall the subagent created by testing M18 above, then reset to slime
  {
    let cleanNow = performance.now();
    pet.mergeAllSubagents({ startMs: cleanNow });
    for (let s = 0; s < 240 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) {
      cleanNow += 25;
      tickRaf(cleanNow);
    }
  }
  assert.equal(pet.getState().subagentCount, 0);
  pet.setForm('slime');

  // Verify all 36 Slime Easter Eggs (E01-E36) bundle cleanly, play cleanly, evaluate finite 60fps choreography, and recolor cleanly across 4 themes
  assert.equal(typeof pet.listEggs, 'function', 'pet API must expose listEggs()');
  assert.equal(typeof pet.playRandomEgg, 'function', 'pet API must expose playRandomEgg()');
  assert.equal(typeof pet.getThemedEggsAtlas, 'function', 'pet API must expose getThemedEggsAtlas()');
  const eggsList = pet.listEggs();
  assert.equal(eggsList.length, 36, 'pet.listEggs() must expose all 36 Easter Eggs');
  for (let i = 0; i < 36; i++) {
    const expectedId = `E${String(i + 1).padStart(2, '0')}`;
    const egg = eggsList.find((e) => e.id === expectedId);
    assert.ok(egg, `missing Easter Egg ${expectedId}`);
    assert.equal(pet.play(egg.id), true, `Easter Egg ${egg.id} must play cleanly`);
    assert.equal(pet.getState().moduleKey, egg.key);
    for (const ms of [0, 450, 1400, 2900]) {
      const ch = pet.evaluateChoreography(egg.key, ms, { isPreview: true });
      assert.equal(ch.frameIdx, 0);
      for (const field of ['scaleX', 'scaleY', 'offsetX', 'offsetY', 'rotate', 'pivotY']) {
        assert.ok(Number.isFinite(ch[field]), `${egg.id}.${field} must be finite`);
      }
    }
    tickRaf(performance.now() + 16);
  }
  for (const theme of ['starlight', 'hydrogen', 'carbon', 'neon']) {
    assert.ok(pet.getThemedEggsAtlas(theme), `getThemedEggsAtlas('${theme}') must return a drawable atlas`);
  }
  const randEgg = pet.playRandomEgg({ manual: true, durationMs: 5500 });
  assert.ok(randEgg && /^E\d{2}$/.test(randEgg.id), 'playRandomEgg() must play and return a valid E01-E36 descriptor');
  pet.setForm('slime');

  // Verify v2.2 calmMode defaults to false (lively active production default) and toggles cleanly via pet.setCalmMode()
  assert.equal(pet.getState().calmMode, false, 'v2.2 calmMode must default to false (lively active mode)');
  assert.equal(typeof pet.setCalmMode, 'function', 'pet API must expose setCalmMode(bool)');
  pet.setCalmMode(true);
  assert.equal(pet.getState().calmMode, true, 'setCalmMode(true) must switch to calm mode');
  pet.setCalmMode(false);
  assert.equal(pet.getState().calmMode, false, 'setCalmMode(false) must restore lively mode');

  // Verify v16 calm idle/resting modules have zero rocking (rotate === 0), whisper-soft breathing (<= 2.5%), and silky zero-dip cross-fade
  const calmSamples = [0, 80, 200, 420, 950, 1650, 2400, 3600, 4700, 5100, 6400, 7250];
  const expectedCalmFade = { slime_idle: 140, d1_idle: 80, slime_melt: 75, c4_sleep: 75 };
  for (const calmKey of ['slime_idle', 'd1_idle', 'slime_melt', 'c4_sleep']) {
    for (const ms of calmSamples) {
      const ch = pet.evaluateChoreography(calmKey, ms, { isPreview: false });
      assert.equal(ch.rotate, 0, `${calmKey} at ${ms}ms must have rotate === 0 (no constant rocking)`);
      assert.ok(Math.abs(ch.scaleX - 1) <= 0.025, `${calmKey}.scaleX at ${ms}ms exceeds calm amplitude (got ${ch.scaleX})`);
      assert.ok(Math.abs(ch.scaleY - 1) <= 0.025, `${calmKey}.scaleY at ${ms}ms exceeds calm amplitude (got ${ch.scaleY})`);
      assert.equal(ch.crossfadeMs, expectedCalmFade[calmKey], `${calmKey} must use v16 zero-dip cross-fade (${expectedCalmFade[calmKey]}ms)`);
    }
  }
  // Verify calm work/moon/pet rocking restraint & sparse particle cadence
  for (const ms of [0, 350, 900, 1750, 2900, 4200]) {
    const workCh = pet.evaluateChoreography('d1_work', ms, { isPreview: false });
    assert.ok(Math.abs(workCh.rotate) <= 0.005, `d1_work rotate must stay <= 0.005 (got ${workCh.rotate})`);
    assert.ok(workCh.emitIntervalMs >= 900, 'd1_work particle rate must be calm (>= 900ms)');
    const moonCh = pet.evaluateChoreography('c2_moon', ms, { isPreview: false });
    assert.ok(Math.abs(moonCh.rotate) <= 0.012, `c2_moon rotate must stay <= 0.012 (got ${moonCh.rotate})`);
    assert.equal(moonCh.crossfadeMs, 75);
    const petCh = pet.evaluateChoreography('slime_pet', ms, { isPreview: false });
    assert.equal(petCh.rotate, 0, `M04 slime_pet must have rotate === 0 (no rocking; got ${petCh.rotate})`);
    assert.ok(Math.abs(petCh.scaleX - 1) <= 0.025, `slime_pet scaleX must stay <= 2.5% (got ${petCh.scaleX})`);
    assert.ok(Math.abs(petCh.scaleY - 1) <= 0.025, `slime_pet scaleY must stay <= 2.5% (got ${petCh.scaleY})`);
    assert.equal(petCh.crossfadeMs, 90, 'M04 slime_pet must use v16 90ms zero-dip morph on cohesive ^ w ^ frames');
  }

  // Verify M04 (8f) soothing zero-flicker locked ^ w ^ headpat loop [0, 1, 2, 1, 0, 3, 6, 3] at v16 8.5 fps (skips f4/f5 face jump & f7 eye flip)
  const petSeq = [];
  for (let i = 0; i < 8; i++) {
    const ms = Math.round(((i + 0.5) / 8.5) * 1000);
    petSeq.push(pet.evaluateChoreography('slime_pet', ms, { isPreview: true }).frameIdx);
  }
  assert.deepEqual(petSeq, [0, 1, 2, 1, 0, 3, 6, 3], 'M04 slime_pet must cycle smoothly over locked ^ w ^ frames with zero face-jump/eye-flip');

  // Verify M02 (10-frame 100%-forward sequence @ v16 15fps = 667ms, strictly skipping f7 & backward-turning f11!) & M10 (8f @ 12fps)
  const m02Visited = new Set();
  for (let ms = 0; ms < 670; ms += 10) {
    const ch = pet.evaluateChoreography('slime_hop', ms, { isPreview: true });
    assert.notEqual(ch.frameIdx, 7, `M02 slime_hop must NEVER select redundant f7 (at ${ms}ms)`);
    assert.notEqual(ch.frameIdx, 11, `M02 slime_hop must NEVER select backward-glancing f11 (at ${ms}ms)`);
    m02Visited.add(ch.frameIdx);
    assert.ok(Math.abs(ch.rotate) <= 0.012, `M02 slime_hop at ${ms}ms must have |rotate| <= 0.012 (got ${ch.rotate})`);
    assert.equal(ch.crossfadeMs, 68, 'M02 patrol must use v16 68ms full-frame zero-dip morph');
    if (ch.frameIdx <= 2 || ch.frameIdx >= 9) {
      assert.equal(ch.offsetY, 0, `M02 must stay grounded (offsetY === 0) on f${ch.frameIdx} at ${ms}ms (got ${ch.offsetY})`);
    }
  }
  assert.deepEqual([...m02Visited].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 8, 9, 10], 'M02 slime_hop must sequence strictly through the 10 clean forward frames');
  for (const ms of [0, 75, 150, 225, 296, 370, 445, 520, 580]) {
    const ch = pet.evaluateChoreography('d1_walk', ms, { isPreview: true });
    assert.ok(Math.abs(ch.rotate) <= 0.02, `d1_walk at ${ms}ms must have |rotate| <= 0.02 (got ${ch.rotate})`);
    assert.equal(ch.crossfadeMs, 48, 'd1_walk patrol must use v16 48ms zero-dip cross-fade');
  }
  const hopApex = pet.evaluateChoreography('slime_hop', 367, { isPreview: true });
  assert.ok(hopApex.offsetY < -4.5 && hopApex.offsetY >= -5.6, `M02 mid-hop apex must elevate ~5.5px (got ${hopApex.offsetY})`);
  const hopStart = pet.evaluateChoreography('slime_hop', 0, { isPreview: false, patrolRamp: 0 });
  assert.equal(hopStart.offsetY, 0, 'M02 patrol start ramp=0 must stay grounded for seamless M01 transition');
  assert.equal(hopStart.scaleX, 1);
  assert.equal(hopStart.scaleY, 1);

  // Verify harmonious 3-form scale ratio (slime 0.80x = 67px, big_slime 1.32x = 111px, catgirl 1.28x = 108px)
  assert.equal(typeof pet.setForm, 'function', 'pet API must expose setForm');
  assert.equal(typeof pet.splitBabySlime, 'function', 'pet API must expose splitBabySlime');
  pet.setForm('slime');
  const slimeSt = pet.getState();
  assert.equal(slimeSt.slimeScale, 0.8);
  assert.equal(slimeSt.bigSlimeScale, 1.32);
  assert.equal(slimeSt.catgirlScale, 1.28);
  assert.equal(slimeSt.effectiveSize, 67, 'default 84px slime effectiveSize must be 67px (84 * 0.80)');
  pet.setForm('big_slime');
  const bigSt = pet.getState();
  assert.equal(bigSt.form, 'big_slime', 'setForm(big_slime) must switch immediately to big_slime');
  assert.equal(bigSt.effectiveSize, 111, 'default 84px big_slime effectiveSize must be 111px (84 * 1.32)');
  pet.play('M02');
  assert.equal(pet.getState().form, 'big_slime', 'shared F3 action M02 must keep big_slime form active');
  pet.setScale(108);
  assert.equal(pet.getState().effectiveSize, 143, 'setScale(108) big_slime effectiveSize must be 143px (108 * 1.32)');
  pet.play('M09');
  const catSt108 = pet.getState();
  assert.equal(catSt108.effectiveSize, 138, 'setScale(108) catgirl effectiveSize must be 138px (108 * 1.28)');
  pet.setScale(84);
  const catSt = pet.getState();
  assert.equal(catSt.effectiveSize, 108, 'default 84px catgirl effectiveSize must be 108px (84 * 1.28)');
  assert.ok(slimeSt.effectiveSize < catSt.effectiveSize, 'slime effective size must be strictly smaller than catgirl');
  assert.ok(bigSt.effectiveSize > catSt.effectiveSize, 'big_slime effective size must be larger than catgirl');
  pet.play('M01');
  assert.equal(pet.getState().form, 'slime');
  assert.equal(pet.getState().effectiveSize, 67);

  // Verify Big Slime weightier landing squish & 4 themes + adaptive contrast filters + M18 8-frame preview showcase
  const normalLand = pet.evaluateChoreography('slime_bounce', 60, { isPreview: false, airPhase: 'landing', throwDir: 'up', impactStrength: 0.9, isBigSlime: false });
  const bigLand = pet.evaluateChoreography('slime_bounce', 60, { isPreview: false, airPhase: 'landing', throwDir: 'up', impactStrength: 0.9, isBigSlime: true });
  assert.ok(bigLand.scaleX > normalLand.scaleX, 'big_slime bounce landing must have heavier plush jelly squish');

  const m18PreviewFrames = new Set([100, 400, 750, 1080, 1450, 1900, 2320, 2750].map((ms) => pet.evaluateChoreography('big_slime_split', ms, { isPreview: true }).frameIdx));
  assert.deepEqual([...m18PreviewFrames].sort(), [0, 1, 2, 3, 4, 5, 6, 7], 'M18 preview wall must showcase all 8 split/merge frames');
  assert.equal(pet.evaluateChoreography('big_slime_split', 100, { isPreview: true, previewFacing: -1 }).flipX, true, 'M18 must flipX when facing left');

  // Verify WORN (flush, non-floating!) Big Slime crown forehead anchors across modules (hidden on M07/M18/C1/D1)
  assert.equal(typeof pet.getBigSlimeCrownAnchor, 'function', 'pet API must expose getBigSlimeCrownAnchor');
  const idleCrown = pet.getBigSlimeCrownAnchor('slime_idle', 0);
  assert.ok(idleCrown && idleCrown.foreheadYRatio >= 0.45 && idleCrown.foreheadYRatio <= 0.54, `M01 crown must seat flush on forehead contour (got ${JSON.stringify(idleCrown)})`);
  const pancakeCrown = pet.getBigSlimeCrownAnchor('slime_bounce', 3);
  assert.ok(pancakeCrown && pancakeCrown.foreheadYRatio >= 0.55, `M06 f3 pancake crown must lower flush onto pancake head (got ${JSON.stringify(pancakeCrown)})`);
  const meltCrown = pet.getBigSlimeCrownAnchor('slime_melt', 1);
  assert.ok(meltCrown && meltCrown.foreheadYRatio >= 0.50, `M03 melt crown must lower flush onto melted head (got ${JSON.stringify(meltCrown)})`);
  assert.equal(pet.getBigSlimeCrownAnchor('slime_shock', 0), null, 'crown overlay must be hidden on M07 slime_shock full puff');
  assert.equal(pet.getBigSlimeCrownAnchor('big_slime_split', 0), null, 'crown overlay must be hidden on M18 big_slime_split');
  assert.equal(pet.getBigSlimeCrownAnchor('star_transform', 0), null, 'crown overlay must be hidden on C1 star_transform');
  assert.equal(pet.getBigSlimeCrownAnchor('d1_idle', 0), null, 'crown overlay must be hidden on D1 catgirl');

  // Verify Persistent Independent Mini-Slime Subagent Avatars (up to 6, NEVER auto-vanish past 10s, interactive update/dismiss/mergeAll, ZERO ctx.arc!)
  resetArcCallCount();
  assert.equal(typeof pet.spawnSubagent, 'function', 'pet API must expose spawnSubagent');
  assert.equal(typeof pet.updateSubagent, 'function', 'pet API must expose updateSubagent');
  assert.equal(typeof pet.dismissSubagent, 'function', 'pet API must expose dismissSubagent');
  assert.equal(typeof pet.mergeAllSubagents, 'function', 'pet API must expose mergeAllSubagents');
  assert.equal(typeof pet.listSubagents, 'function', 'pet API must expose listSubagents');

  pet.setForm('slime');
  assert.equal(pet.getState().subagentCount, 0);
  assert.equal(pet.getState().hasBabySlime, false);

  // 1. Trigger Big Slime M18 split to spawn persistent subagent #1
  const sub1 = pet.splitBabySlime({ id: 'agent-1', label: 'explorer', theme: 'carbon', status: 'working' });
  assert.ok(sub1 && sub1.id === 'agent-1', 'splitBabySlime() must spawn persistent subagent descriptor');
  assert.equal(pet.getState().form, 'big_slime', 'splitBabySlime() must switch form to big_slime');
  assert.equal(pet.getState().moduleKey, 'big_slime_split', 'splitBabySlime() must start M18 big_slime_split');
  assert.equal(pet.getState().subagentCount, 1);
  assert.equal(pet.getState().hasBabySlime, true);

  // 2. Spawn 2 additional simultaneous independent subagents (total = 3)
  const sub2 = pet.spawnSubagent({ id: 'agent-ver', label: 'verifier', theme: 'hydrogen', status: 'thinking' });
  const sub3 = pet.spawnSubagent({ id: 'agent-bld', label: 'builder', theme: 'neon', status: 'idle' });
  assert.equal(sub2?.id, 'agent-ver');
  assert.equal(sub3?.id, 'agent-bld');
  assert.equal(pet.getState().subagentCount, 3, 'pool must support multiple simultaneous independent subagents');
  assert.equal(pet.listSubagents().length, 3);

  // 3. Verify updateSubagent updates status, label, and theme cleanly
  const upd = pet.updateSubagent('agent-ver', { status: 'thinking', label: 'verifier', theme: 'hydrogen' });
  assert.equal(upd?.status, 'thinking');
  assert.equal(upd?.label, 'verifier');
  assert.equal(upd?.theme, 'hydrogen');
  const upd2 = pet.updateSubagent('agent-ver', { status: 'done', label: 'verifier-ok', theme: 'starlight' });
  assert.equal(upd2?.status, 'done');
  assert.equal(upd2?.label, 'verifier-ok');
  assert.equal(upd2?.theme, 'starlight');

  // 4. Verify adaptive contrast filters on big_slime & subagents across dark/light & carbon/neon themes
  document.body.classList.remove('light');
  pet.setSlimeTheme('carbon');
  const petCanvasForBig = document.getElementById('agy-ui-kit-pet-canvas');
  assert.ok(
    String(petCanvasForBig.style.filter || '').includes('rgba(210, 220, 255, 0.82)'),
    `big_slime carbon on dark bg must apply silver-lavender rim halo (got: ${petCanvasForBig.style.filter})`
  );
  document.body.classList.add('light');
  pet.setSlimeTheme('neon');
  assert.ok(
    String(petCanvasForBig.style.filter || '').includes('rgba(62, 74, 122, 0.68)'),
    `big_slime neon on light bg must apply crisp dark-indigo contour shadow (got: ${petCanvasForBig.style.filter})`
  );
  document.body.classList.remove('light');
  pet.setSlimeTheme('starlight');

  // 5. Verify persistence past 12,000ms (> 10s!) AND across main-pet form switches (NEVER auto-vanishes!)
  {
    let simNow = performance.now();
    for (let step = 0; step < 480; step++) {
      simNow += 25; // 12,000ms total
      tickRaf(simNow);
    }
    assert.equal(pet.getState().subagentCount, 3, 'persistent subagents must stay alive past 10,000ms without auto-vanishing');
    pet.setForm('catgirl');
    for (let step = 0; step < 60; step++) { simNow += 25; tickRaf(simNow); }
    assert.equal(pet.getState().subagentCount, 3, 'subagents must persist independently even when main pet transforms to catgirl');
    pet.setForm('big_slime');
    for (let step = 0; step < 60; step++) { simNow += 25; tickRaf(simNow); }
    assert.equal(pet.getState().subagentCount, 3);

    // 6. Dismiss 1 specific subagent -> Big Slime hops over & crush-eats it cleanly (count 3 -> 2)
    assert.equal(pet.dismissSubagent('agent-ver', { startMs: simNow }), true);
    for (let step = 0; step < 260 && (pet.getState().subagentCount > 2 || pet.getState().eatRecall); step++) {
      simNow += 25;
      tickRaf(simNow);
    }
    assert.equal(pet.getState().subagentCount, 2, 'dismissSubagent(id) must eat-recall that subagent cleanly');

    // 7. mergeAllSubagents() -> Big Slime hops & crush-eats remaining 2 -> satisfied burp -> settles at 0
    assert.equal(pet.mergeAllSubagents({ startMs: simNow }), 2);
    let sawEatCrush = false;
    for (let step = 0; step < 400; step++) {
      simNow += 25;
      tickRaf(simNow);
      const st = pet.getState();
      if (st.eatRecall?.phase === 'crush_eat') sawEatCrush = true;
      if (st.subagentCount === 0 && !st.eatRecall && st.moduleKey === 'slime_idle') break;
    }
    assert.equal(pet.getState().subagentCount, 0, 'mergeAllSubagents() must cleanly eat-recall all subagents to 0');
    assert.equal(pet.getState().hasBabySlime, false);
    assert.equal(pet.getState().eatRecall, null);
    assert.equal(sawEatCrush, true, 'eat-recalling subagents must execute Big-on-Mini crush_eat phase');
  }
  assert.equal(getArcCallCount(), 0, 'big_slime worn crown, 36 eggs & persistent subagents must draw ZERO ctx.arc() circles');

  // Verify all 4 Big Slime x Mini-Slime Duo Interactions (v10: fair round-robin rotation, group participation, full zero-cutoff multi-phase flow!)
  assert.equal(typeof pet.triggerDuoInteraction, 'function', 'pet API must expose triggerDuoInteraction');
  assert.equal(typeof pet.listDuoInteractions, 'function', 'pet API must expose listDuoInteractions');
  assert.equal(pet.listDuoInteractions().length, 4, 'must expose all 4 duo interactions');
  resetArcCallCount();
  pet.setForm('slime');
  assert.equal(pet.getState().subagentCount, 0);
  {
    let duoNow = performance.now();

    // 1. Auto-spawn check when 0 subagents exist
    const autoStarted = pet.triggerDuoInteraction('head_stack', { startMs: duoNow });
    assert.ok(autoStarted && autoStarted.kind === 'head_stack');
    assert.equal(pet.getState().form, 'big_slime');
    assert.equal(pet.getState().subagentCount, 1, 'must auto-spawn 1 persistent subagent when none existed');
    pet.mergeAllSubagents({ startMs: duoNow });
    for (let s = 0; s < 240 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) { duoNow += 25; tickRaf(duoNow); }
    assert.equal(pet.getState().subagentCount, 0);

    // 2. Spawn 3 distinct subagents (including one placed ~400px away for far-distance approach test!)
    pet.setForm('big_slime');
    const bigX0 = pet.getState().x;
    const farX = bigX0 + 400 <= 616 ? bigX0 + 400 : Math.max(24, bigX0 - 400);
    pet.spawnSubagent({ id: 'duo-a1', label: 'A1', theme: 'starlight', status: 'idle', x: farX, startMs: duoNow });
    pet.spawnSubagent({ id: 'duo-a2', label: 'A2', theme: 'hydrogen', status: 'working', x: Math.min(610, bigX0 + 180), startMs: duoNow });
    pet.spawnSubagent({ id: 'duo-a3', label: 'A3', theme: 'carbon', status: 'thinking', x: Math.max(30, bigX0 - 120), startMs: duoNow });
    assert.equal(pet.getState().subagentCount, 3);

    // 3. Fair round-robin rotation across ALL 3 subagents (NEVER stuck on agent-1!)
    const rrSeq = [];
    for (const kind of ['head_stack', 'toss_play', 'head_stack']) {
      const r = pet.triggerDuoInteraction(kind, { startMs: duoNow });
      rrSeq.push(r.subId);
      pet.throwPet('up'); // cancel cleanly between rotation probes
      for (let s = 0; s < 120; s++) { duoNow += 16; tickRaf(duoNow); }
    }
    assert.deepEqual(rrSeq, ['duo-a1', 'duo-a2', 'duo-a3'], 'repeated 1-on-1 duo triggers must rotate fairly across all 3 subagents');

    // Explicit target subId
    const targeted = pet.triggerDuoInteraction('head_stack', { subId: 'duo-a3', startMs: duoNow });
    assert.equal(targeted.subId, 'duo-a3', 'explicit { subId } must target that exact subagent');
    assert.deepEqual([...targeted.subIds], ['duo-a3']);
    pet.throwPet('up');
    for (let s = 0; s < 120; s++) { duoNow += 16; tickRaf(duoNow); }

    // 4. Full frame-by-frame stepping through ALL 4 interactions with an active pre-existing Big Slime lockedUntil timer!
    // 4a. head_stack from far distance (~400px) + pre-existing Big Slime lockedUntil timer
    pet.play('slime_pet', { manual: true, durationMs: 600, startMs: duoNow }); // pre-existing timer that MUST NOT cut duo!
    const hs = pet.triggerDuoInteraction('head_stack', { subId: 'duo-a1', startMs: duoNow });
    assert.equal(hs.subId, 'duo-a1');
    const hsPhases = [];
    let hsSawNegVy = false;
    let hsSawPosVy = false;
    for (let step = 0; step < 360 && pet.getState().duoInteraction; step++) {
      const cur = pet.getState();
      const ph = cur.duoInteraction.phase;
      if (hsPhases[hsPhases.length - 1] !== ph) hsPhases.push(ph);
      if (ph === 'jump_on') {
        const subSnap = cur.subagents.find((s) => s.id === 'duo-a1');
        if (subSnap && subSnap.vy < -40) hsSawNegVy = true;
        if (subSnap && subSnap.vy > 0) hsSawPosVy = true;
      }
      duoNow += 25;
      tickRaf(duoNow);
    }
    assert.equal(pet.getState().duoInteraction, null, 'head_stack must complete cleanly');
    assert.deepEqual(hsPhases, ['approach', 'crouch', 'jump_on', 'perch', 'hop_off', 'land_settle'], 'head_stack must traverse all 6 continuous phases');
    assert.equal(hsSawNegVy && hsSawPosVy, true, 'head_stack jump_on must compute real negative->positive sub.vy');
    assert.deepEqual({ ...pet.getState().duoTransforms }, { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, crownAlpha: 1 });

    // 4b. nuzzle_purr with >= 2 eligible subagents -> 2 flanking partners + clean settle with duoOffsetX === 0
    pet.play('slime_melt', { manual: true, durationMs: 500, startMs: duoNow });
    const np = pet.triggerDuoInteraction('nuzzle_purr', { startMs: duoNow });
    assert.equal(np.subIds.length, 2, 'nuzzle_purr with >=2 subagents must invite 2 flanking cheek partners');
    const npPhases = [];
    let npSettleOffX = null;
    for (let step = 0; step < 320 && pet.getState().duoInteraction; step++) {
      const cur = pet.getState();
      const ph = cur.duoInteraction.phase;
      if (npPhases[npPhases.length - 1] !== ph) npPhases.push(ph);
      if (ph === 'settle') npSettleOffX = cur.duoTransforms.offsetX;
      duoNow += 25;
      tickRaf(duoNow);
    }
    assert.equal(pet.getState().duoInteraction, null, 'nuzzle_purr must complete cleanly');
    assert.deepEqual(npPhases, ['approach', 'nuzzle', 'settle'], 'nuzzle_purr must traverse approach -> nuzzle -> settle');
    assert.equal(npSettleOffX, 0, 'nuzzle_purr settle must have duoOffsetX === 0');
    assert.deepEqual({ ...pet.getState().duoTransforms }, { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, crownAlpha: 1 });

    // 4c. sync_hop includes ALL 3 subagents + Big Slime stays anchored (|dx| < 1px!)
    pet.play('slime_pet', { manual: true, durationMs: 500, startMs: duoNow });
    const syncStartBigX = pet.getState().x;
    const sh = pet.triggerDuoInteraction('sync_hop', { startMs: duoNow });
    assert.equal(sh.subIds.length, 3, 'sync_hop must include ALL 3 eligible subagents');
    const shPhases = [];
    let maxBigDrift = 0;
    for (let step = 0; step < 340 && pet.getState().duoInteraction; step++) {
      const cur = pet.getState();
      const ph = cur.duoInteraction.phase;
      if (shPhases[shPhases.length - 1] !== ph) shPhases.push(ph);
      maxBigDrift = Math.max(maxBigDrift, Math.abs(cur.x - syncStartBigX));
      duoNow += 25;
      tickRaf(duoNow);
    }
    assert.equal(pet.getState().duoInteraction, null, 'sync_hop must complete cleanly');
    assert.deepEqual(shPhases, ['approach', 'ready', 'hop_sync', 'settle'], 'sync_hop must traverse approach -> ready -> hop_sync -> settle');
    assert.ok(maxBigDrift < 1, `Big Slime must stay anchored during sync_hop (got drift ${maxBigDrift}px)`);
    assert.deepEqual({ ...pet.getState().duoTransforms }, { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, crownAlpha: 1 });

    // 4d. toss_play traverses all 6 continuous phases (approach -> board -> windup -> flight -> land_settle -> cheer -> null)
    pet.play('slime_pet', { manual: true, durationMs: 500, startMs: duoNow });
    const tp = pet.triggerDuoInteraction('toss_play', { subId: 'duo-a2', startMs: duoNow });
    assert.equal(tp.subId, 'duo-a2');
    const tpPhases = [];
    for (let step = 0; step < 360 && pet.getState().duoInteraction; step++) {
      const cur = pet.getState();
      const ph = cur.duoInteraction.phase;
      if (tpPhases[tpPhases.length - 1] !== ph) tpPhases.push(ph);
      duoNow += 25;
      tickRaf(duoNow);
    }
    assert.equal(pet.getState().duoInteraction, null, 'toss_play must complete cleanly without premature cutoff');
    assert.deepEqual(tpPhases, ['approach', 'board', 'windup', 'flight', 'land_settle', 'cheer'], 'toss_play must traverse all 6 continuous phases');
    assert.deepEqual({ ...pet.getState().duoTransforms }, { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, crownAlpha: 1 });
    assert.equal(pet.getState().subagentCount, 3, 'all 3 persistent subagents must remain alive after all 4 duo plays');

    // 5. Verify interrupting active duo via throw cancels duo cleanly & resets transforms
    pet.triggerDuoInteraction('head_stack', { startMs: duoNow });
    assert.equal(pet.getState().duoInteraction?.kind, 'head_stack');
    pet.throwPet('up');
    assert.equal(pet.getState().duoInteraction, null, 'throwing Big Slime mid-duo must cancel duo cleanly');
    assert.deepEqual({ ...pet.getState().duoTransforms }, { offsetX: 0, offsetY: 0, scaleX: 1, scaleY: 1, crownAlpha: 1 });
    for (let s = 0; s < 150; s++) { duoNow += 16; tickRaf(duoNow); }

    // Cleanly eat-recall all 3 subagents before subsequent stacking & patrol tests
    pet.mergeAllSubagents({ startMs: duoNow });
    for (let s = 0; s < 480 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) { duoNow += 25; tickRaf(duoNow); }
    assert.equal(pet.getState().subagentCount, 0);
  }
  assert.equal(getArcCallCount(), 0, 'all 4 duo interactions must draw ZERO ctx.arc() circles');

  // Verify v11 M19 Unlimited Modular Persistent Stacking Engine (10-tier stack, Big-on-Mini crushed pancake, crown visibility, unstack middle/bottom, unstackAll, drag-drop, zero leaks & zero ctx.arc!)
  assert.equal(typeof pet.stackSlimeOn, 'function', 'pet API must expose stackSlimeOn');
  assert.equal(typeof pet.stackNewSlime, 'function', 'pet API must expose stackNewSlime');
  assert.equal(typeof pet.triggerBigOnMini, 'function', 'pet API must expose triggerBigOnMini');
  assert.equal(typeof pet.unstackSlime, 'function', 'pet API must expose unstackSlime');
  assert.equal(typeof pet.unstackAll, 'function', 'pet API must expose unstackAll');
  assert.equal(typeof pet.getStacks, 'function', 'pet API must expose getStacks');
  resetArcCallCount();
  {
    const stageNode = document.getElementById('agy-ui-kit-pet-stage');
    const getStackBadgeCount = () =>
      (stageNode?.children || []).filter((c) => c.className === 'agy-pet-stack-badge').length;

    // 1. Infinite 10-tier Stack Test: Big Slime at base + 9 stacked minis -> height 10, roles base/mid*8/top, strictly monotonic zero-gap y, ascending zIndex
    pet.setForm('big_slime');
    let stkNow = performance.now();
    for (let s = 0; s < 30; s++) { stkNow += 16; tickRaf(stkNow); }
    for (let k = 0; k < 9; k++) {
      const added = pet.stackNewSlime({ startMs: stkNow, animate: false });
      assert.ok(added && added.tower, `stackNewSlime #${k + 1} must return tower summary`);
    }
    for (let s = 0; s < 10; s++) { stkNow += 16; tickRaf(stkNow); }
    const st10 = pet.getState();
    assert.equal(st10.maxStackHeight, 10, '10-tier tower must report maxStackHeight === 10');
    assert.equal(st10.stacks.length, 1, 'must have exactly 1 active tower');
    assert.equal(getStackBadgeCount(), 0, 'v14 pure-effect UI must render ZERO tower text badges');
    const tw10 = st10.stacks[0];
    assert.deepEqual(
      [...tw10.members.map((m) => m.role)],
      ['base', 'mid', 'mid', 'mid', 'mid', 'mid', 'mid', 'mid', 'mid', 'top'],
      '10-tier Big-base stack roles must strictly be [base, mid x8, top]'
    );
    assert.equal(st10.crownVisible, false, 'Big Slime crown must be HIDDEN while supporting stacked slimes');
    assert.equal(tw10.members[0].y, 0, 'bottom tier must sit grounded at y === 0');
    for (let i = 1; i < tw10.members.length; i++) {
      assert.ok(
        tw10.members[i].y < tw10.members[i - 1].y,
        `tier ${i} y (${tw10.members[i].y}) must be strictly above tier ${i - 1} y (${tw10.members[i - 1].y})`
      );
      assert.ok(
        tw10.members[i].zIndex > tw10.members[i - 1].zIndex,
        `tier ${i} zIndex (${tw10.members[i].zIndex}) must exceed tier ${i - 1} zIndex (${tw10.members[i - 1].zIndex})`
      );
    }

    // Quick click on stacked petHitEl must keep 10-tier tower intact!
    const petCanvasForStk = document.getElementById('agy-ui-kit-pet-canvas');
    const petHitForStk = document.getElementById('agy-ui-kit-pet-hit');
    petHitForStk.dispatchEvent('pointerdown', { button: 0, clientX: 200, clientY: 160, pointerId: 31 });
    petHitForStk.dispatchEvent('pointerup', { pointerId: 31 });
    assert.equal(pet.getState().maxStackHeight, 10, 'quick click on stacked slime must keep tower intact');

    // 2. Unstack middle tier (#4) -> height 9, roles cleanly recomputed; unstack bottom ('main') -> height 8 mini tower, roles cleanly recomputed
    const midId = tw10.members[4].id;
    assert.equal(pet.unstackSlime(midId), true, 'unstackSlime on middle tier must succeed');
    assert.equal(pet.getState().maxStackHeight, 9, 'removing middle tier must leave 9-tier tower');
    assert.deepEqual(
      [...pet.getStacks()[0].members.map((m) => m.role)],
      ['base', 'mid', 'mid', 'mid', 'mid', 'mid', 'mid', 'mid', 'top'],
      'roles after removing middle tier must cleanly recompute'
    );
    assert.equal(pet.unstackSlime('main'), true, 'unstackSlime on bottom Big Slime must detach cleanly');
    assert.equal(pet.getState().stackId, null, 'Big Slime must be detached from tower');
    assert.equal(pet.getState().maxStackHeight, 8, 'remaining 8 minis must remain stacked with new base');
    assert.equal(pet.getStacks()[0].members[0].role, 'base', 'new bottom mini must become base');
    assert.equal(pet.getStacks()[0].members[7].role, 'top', 'apex mini must stay top');
    assert.equal(petCanvasForStk.style.zIndex, '2', 'unstacked petCanvas must restore zIndex=2');

    // 3. unstackAll() -> dissolves all towers cleanly with ZERO DOM badge leaks!
    assert.ok(pet.unstackAll() >= 8, 'unstackAll() must dissolve all remaining stacked slimes');
    assert.equal(pet.getState().maxStackHeight, 0, 'unstackAll() must leave maxStackHeight === 0');
    assert.equal(pet.getStacks().length, 0, 'unstackAll() must leave 0 towers');
    assert.equal(getStackBadgeCount(), 0, 'unstackAll() must remove all tower badge elements cleanly');
    for (let s = 0; s < 140; s++) { stkNow += 20; tickRaf(stkNow); }
    pet.mergeAllSubagents({ startMs: stkNow });
    for (let s = 0; s < 960 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) { stkNow += 25; tickRaf(stkNow); }
    assert.equal(pet.getState().subagentCount, 0);

    // 4. Big-on-Mini Crushed Pancake Test: triggerBigOnMini() -> bottom mini crushed, Big Slime top (crown visible!), then stack mini on top -> Big Slime becomes mid (crown hidden!), bottom stays crushed, top mini is top!
    const crushTower = pet.triggerBigOnMini(null, { animate: false, startMs: stkNow });
    assert.ok(crushTower && crushTower.height === 2 && crushTower.crushed === true, 'triggerBigOnMini() must build a 2-tier crushed tower');
    for (let s = 0; s < 8; s++) { stkNow += 16; tickRaf(stkNow); }
    const crushedSt = pet.getState();
    assert.equal(crushedSt.form, 'big_slime');
    assert.equal(crushedSt.stackRole, 'top', 'Big Slime on top of mini must have stackRole === top');
    assert.equal(crushedSt.crownVisible, true, 'Big Slime on top of crushed mini MUST display its golden crown');
    assert.equal(crushedSt.stacks[0].members[0].role, 'crushed', 'bottom mini beneath Big Slime must have stackRole === crushed');
    assert.equal(crushedSt.stacks[0].members[1].id, 'main');
    assert.equal(crushedSt.stacks[0].members[1].role, 'top');
    assert.ok(
      crushedSt.stacks[0].members[1].zIndex > crushedSt.stacks[0].members[0].zIndex,
      'Big Slime on top must have higher zIndex than crushed mini beneath'
    );
    assert.ok(crushedSt.stacks[0].members[1].y < crushedSt.stacks[0].members[0].y, 'Big Slime y must sit strictly above crushed mini');

    // Stack another mini on top of Big Slime -> [mini(crushed), main(mid, crown hidden!), mini2(top)]
    const topAdd = pet.stackNewSlime({ startMs: stkNow, animate: false });
    assert.equal(topAdd.tower.height, 3);
    for (let s = 0; s < 6; s++) { stkNow += 16; tickRaf(stkNow); }
    const sandwichSt = pet.getState();
    assert.deepEqual(
      [...sandwichSt.stacks[0].members.map((m) => m.role)],
      ['crushed', 'mid', 'top'],
      'adding mini on top of Big-on-Mini must switch Big Slime to mid while bottom mini stays crushed & new mini is top'
    );
    assert.equal(sandwichSt.stackRole, 'mid');
    assert.equal(sandwichSt.crownVisible, false, 'Big Slime crown must hide once another slime sits on top of it');

    // 5. Verify animated stackArrive entry completes cleanly + live pointer drag-drop Big-on-Mini & drag-off-tower!
    pet.unstackAll();
    for (let s = 0; s < 140; s++) { stkNow += 20; tickRaf(stkNow); }
    const dragSub = pet.spawnSubagent({ id: 'drag-mini', label: 'DragMini', x: 260, status: 'idle', startMs: stkNow });
    assert.ok(dragSub);
    pet.setForm('big_slime');
    for (let s = 0; s < 10; s++) { stkNow += 16; tickRaf(stkNow); }
    // Drag Big Slime gently onto DragMini at stage x=260 -> drops into crushed Big-on-Mini stack!
    // Note: mock stage rect has left=10, top=20, STAGE_HEIGHT=176
    const bigXBefore = pet.getState().x;
    petHitForStk.dispatchEvent('pointerdown', { button: 0, clientX: 10 + bigXBefore, clientY: 20 + 176, pointerId: 44 });
    petHitForStk.dispatchEvent('pointermove', { clientX: 10 + 260, clientY: 20 + 176 - 24, pointerId: 44 });
    // Pause move timestamp slightly so speed <= 220 (gentle drop, not fast fling)
    for (let s = 0; s < 14; s++) { stkNow += 25; tickRaf(stkNow); }
    petHitForStk.dispatchEvent('pointerup', { pointerId: 44 });
    for (let s = 0; s < 20; s++) { stkNow += 20; tickRaf(stkNow); }
    const dragDroppedSt = pet.getState();
    assert.equal(dragDroppedSt.maxStackHeight, 2, 'dragging Big Slime gently over Mini-Slime must form a 2-tier stack');
    assert.equal(dragDroppedSt.stackRole, 'top', 'Big Slime dropped onto Mini must become top');
    assert.equal(dragDroppedSt.stacks[0].crushed, true, 'Mini beneath dragged Big Slime must become crushed');

    // 6. Regression: play('E01') while stacked must detach cleanly and restore petCanvas.style.zIndex === '2' (never leaked at '120'!)
    assert.equal(pet.play('E01', { manual: true, durationMs: 3000, startMs: stkNow }), true);
    assert.equal(pet.getState().stackId, null, 'play(E01) must detach main from stack');
    assert.equal(petCanvasForStk.style.zIndex, '2', 'play(E01) while stacked must restore petCanvas.style.zIndex === 2');

    // Verify M19 evaluateChoreography for all 4 roles + natural-left facing flip
    assert.equal(pet.evaluateChoreography('slime_stack', 100, { isPreview: true, previewFacing: 1 }).flipX, true, 'M19 slime_stack must flipX when facing right (natural left)');
    assert.equal(pet.evaluateChoreography('slime_stack', 100, { isPreview: true, previewFacing: -1 }).flipX, false, 'M19 slime_stack must not flipX when facing left');
    assert.equal(pet.evaluateChoreography('slime_stack', 100, { isPreview: false, stackRole: 'crushed' }).emitParticle, 'sweat', 'crushed role must emit pure pixel cyan sweat drops');

    // Cleanly tear down stack & eat-recall subagents back to 0 before v12 eat-recall tests
    pet.unstackAll();
    assert.equal(getStackBadgeCount(), 0, 'all tower badges must be removed on unstackAll');
    pet.mergeAllSubagents({ startMs: stkNow });
    for (let s = 0; s < 480 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) { stkNow += 25; tickRaf(stkNow); }
    assert.equal(pet.getState().subagentCount, 0);
  }
  assert.equal(getArcCallCount(), 0, 'M19 modular stacking & crushed sweat VFX must draw ZERO ctx.arc() circles');

  // Verify v12 Big Slime Hop -> Pounce -> Big-on-Mini Crush-Eat Recall Choreography (multi-target sequential, Case A direct gulp, Case B scatter, cancel safety, zero DOM leaks & zero ctx.arc!)
  resetArcCallCount();
  {
    const stageNode = document.getElementById('agy-ui-kit-pet-stage');
    const petCanvasForEat = document.getElementById('agy-ui-kit-pet-canvas');
    const countSubDom = () =>
      (stageNode?.children || []).filter(
        (c) =>
          c.className === 'agy-pet-subagent-canvas' ||
          c.className === 'agy-pet-subagent-hit' ||
          c.className === 'agy-pet-subagent-pill'
      ).length;

    let eatNow = performance.now();
    pet.setForm('big_slime');
    for (let s = 0; s < 20; s++) { eatNow += 16; tickRaf(eatNow); }

    // 1. Multi-subagent sequential hop_to -> pounce -> crush_eat -> burp across x = 120, 320, 480
    pet.spawnSubagent({ id: 'eat-1', label: 'Snack1', x: 120, status: 'idle', startMs: eatNow });
    pet.spawnSubagent({ id: 'eat-2', label: 'Snack2', x: 320, status: 'working', startMs: eatNow });
    pet.spawnSubagent({ id: 'eat-3', label: 'Snack3', x: 480, status: 'thinking', startMs: eatNow });
    assert.equal(pet.getState().subagentCount, 3);
    assert.equal(pet.mergeAllSubagents({ startMs: eatNow }), 3);
    assert.ok(pet.getState().eatRecall, 'mergeAllSubagents() must start state.eatRecall');

    const seenPhases = new Set();
    const crushedIds = new Set();
    let sawBigZAboveSub = false;
    for (let s = 0; s < 520 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) {
      const st = pet.getState();
      if (st.eatRecall) {
        seenPhases.add(st.eatRecall.phase);
        if (st.eatRecall.phase === 'crush_eat') {
          const curSub = st.subagents.find((x) => x.id === st.eatRecall.currentId);
          if (curSub && curSub.stackRole === 'crushed') {
            crushedIds.add(curSub.id);
          }
          const subCv = (stageNode?.children || []).find(
            (c) => c.getAttribute('data-subagent-id') === st.eatRecall.currentId
          );
          if (subCv && Number(petCanvasForEat.style.zIndex) > Number(subCv.style.zIndex)) {
            sawBigZAboveSub = true;
          }
        }
      }
      eatNow += 25;
      tickRaf(eatNow);
    }
    assert.equal(pet.getState().subagentCount, 0, 'Big Slime must eat all 3 subagents cleanly');
    assert.equal(pet.getState().eatRecall, null, 'eatRecall must finish cleanly to null');
    assert.equal(petCanvasForEat.style.zIndex, '2', 'petCanvas.style.zIndex must restore to 2 after eat-recall');
    assert.equal(countSubDom(), 0, 'zero leftover subagent canvases or pills after eat-recall');
    assert.equal(seenPhases.has('converge'), true, 'multi-target eat-recall must traverse bidirectional converge');
    assert.equal(seenPhases.has('pounce'), true, 'multi-target eat-recall must traverse pounce');
    assert.equal(seenPhases.has('crush_eat'), true, 'multi-target eat-recall must traverse crush_eat');
    assert.equal(seenPhases.has('burp'), true, 'multi-target eat-recall must traverse burp');
    assert.deepEqual([...crushedIds].sort(), ['eat-1', 'eat-2', 'eat-3'], 'all 3 targets must enter stackRole === crushed during crush_eat');
    assert.equal(sawBigZAboveSub, true, 'Big Slime must land ON TOP of crushed target with zIndex > sub zIndex');

    // 2. Case A: Big-on-Mini Direct Gulp (already sitting on crushed mini -> immediately enters crush_eat!)
    const bom = pet.triggerBigOnMini(null, { animate: false, startMs: eatNow });
    assert.ok(bom && bom.height === 2 && bom.crushed === true);
    assert.equal(pet.mergeAllSubagents({ startMs: eatNow }), 1);
    assert.equal(pet.getState().eatRecall?.phase, 'crush_eat', 'Big-on-Mini recall must jump directly into crush_eat in place');
    for (let s = 0; s < 160 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) {
      eatNow += 25;
      tickRaf(eatNow);
    }
    assert.equal(pet.getState().subagentCount, 0, 'Case A direct gulp must eat crushed mini cleanly');
    assert.equal(pet.getStacks().length, 0, 'Case A direct gulp must leave 0 stacks');
    assert.equal(pet.getState().eatRecall, null);
    assert.equal(petCanvasForEat.style.zIndex, '2');
    assert.equal(countSubDom(), 0);

    // 2b. Case B: Recall while minis are stacked ON TOP of Big Slime -> scatters both onto runway & hops to eat each cleanly!
    pet.setForm('big_slime');
    pet.stackNewSlime({ startMs: eatNow, animate: false });
    pet.stackNewSlime({ startMs: eatNow, animate: false });
    assert.equal(pet.getState().maxStackHeight, 3);
    assert.equal(pet.mergeAllSubagents({ startMs: eatNow }), 2);
    assert.equal(pet.getStacks().length, 0, 'Case B recall must cleanly dissolve tower and remove tower badge');
    for (let s = 0; s < 420 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) {
      eatNow += 25;
      tickRaf(eatNow);
    }
    assert.equal(pet.getState().subagentCount, 0, 'Case B stacked-on-Big recall must eat all scattered minis cleanly');
    assert.equal(pet.getState().eatRecall, null);
    assert.equal(petCanvasForEat.style.zIndex, '2');
    assert.equal(countSubDom(), 0);

    // 3. Cancel Mid-Eat Safety: throwPet('up') & setForm('catgirl') cleanly cancel & restore uneaten subagents!
    pet.spawnSubagent({ id: 'cancel-1', label: 'Safe1', x: 120, status: 'idle', startMs: eatNow });
    pet.spawnSubagent({ id: 'cancel-2', label: 'Safe2', x: 460, status: 'idle', startMs: eatNow });
    pet.mergeAllSubagents({ startMs: eatNow });
    for (let s = 0; s < 12; s++) { eatNow += 25; tickRaf(eatNow); }
    assert.ok(pet.getState().eatRecall, 'eatRecall must be active before cancel probe');
    pet.throwPet('up');
    assert.equal(pet.getState().eatRecall, null, 'throwPet mid-eat must cancel eatRecall cleanly');
    assert.equal(petCanvasForEat.style.zIndex, '2', 'throwPet mid-eat must restore zIndex === 2');
    for (const rem of pet.listSubagents()) {
      assert.equal(rem.merging, false, 'uneaten subagent must have merging === false after throw cancel');
      assert.equal(rem.eatTargeted, false, 'uneaten subagent must have eatTargeted === false after throw cancel');
      assert.equal(rem.eatAlpha, 1, 'uneaten subagent must restore eatAlpha === 1 after throw cancel');
    }
    for (let s = 0; s < 120; s++) { eatNow += 16; tickRaf(eatNow); }

    // Cancel via setForm('catgirl') mid-eat
    pet.mergeAllSubagents({ startMs: eatNow });
    for (let s = 0; s < 10; s++) { eatNow += 25; tickRaf(eatNow); }
    assert.ok(pet.getState().eatRecall);
    pet.setForm('catgirl');
    assert.equal(pet.getState().eatRecall, null, 'setForm(catgirl) mid-eat must cancel eatRecall cleanly');
    assert.equal(petCanvasForEat.style.zIndex, '2', 'setForm(catgirl) mid-eat must restore zIndex === 2');
    for (const rem of pet.listSubagents()) {
      assert.equal(rem.merging, false);
      assert.equal(rem.eatAlpha, 1);
    }
    for (let s = 0; s < 80; s++) { eatNow += 16; tickRaf(eatNow); }

    // Cleanly eat remaining 2 subagents so subsequent patrol tests start at 0 subagents
    pet.mergeAllSubagents({ startMs: eatNow });
    for (let s = 0; s < 420 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) { eatNow += 25; tickRaf(eatNow); }
    assert.equal(pet.getState().subagentCount, 0);
    assert.equal(countSubDom(), 0);
  }
  assert.equal(getArcCallCount(), 0, 'v12 Big Slime eat-recall choreography must draw ZERO ctx.arc() circles');

  // Verify #99 Zero-3-Slime splitBabySlime() Fix & v13 Aerial Throw-to-Stack Catches (Mini->Big, Big->Mini Meteor Slam, Escape Guard, Harmonic Rebound, Zero ctx.arc!)
  resetArcCallCount();
  {
    const stageNode = document.getElementById('agy-ui-kit-pet-stage');
    const petCanvasForV13 = document.getElementById('agy-ui-kit-pet-canvas');
    let v13Now = Math.max(performance.now(), pet.getState().x ? performance.now() + 30000 : performance.now());
    // Sync simulated clock strictly ahead of previous test steps
    for (let s = 0; s < 5; s++) { v13Now += 16; tickRaf(v13Now); }

    // 1. #99 Split Test: step splitBabySlime() frame-by-frame (16ms, 0..900ms) -> NEVER render f3 AND NEVER show visible sub while moduleKey === 'big_slime_split'!
    const splitRes = pet.splitBabySlime({ id: 'split-zero-3', label: 'Bud', startMs: v13Now });
    assert.ok(splitRes && splitRes.id === 'split-zero-3');
    let sawHiddenDuringSplit = false;
    let sawVisibleAfterSplit = false;
    for (let step = 0; step < 60; step++) {
      const st = pet.getState();
      const bud = st.subagents.find((s) => s.id === 'split-zero-3');
      if (st.moduleKey === 'big_slime_split') {
        assert.notEqual(st.frameIdx, 3, `live big_slime_split must NEVER select baked-2-slime f3 (step ${step})`);
        assert.equal(bud?.visible, false, `delayed split subagent must stay hidden while big_slime_split plays (step ${step})`);
        sawHiddenDuringSplit = true;
      }
      if (bud?.visible) {
        assert.notEqual(st.moduleKey, 'big_slime_split', `visible split subagent must NEVER coexist with big_slime_split (step ${step})`);
        sawVisibleAfterSplit = true;
      }
      v13Now += 16;
      tickRaf(v13Now);
    }
    assert.equal(sawHiddenDuringSplit, true, 'split must hide live subagent during f0..f2');
    assert.equal(sawVisibleAfterSplit, true, 'split must reveal live subagent cleanly after switching to slime_idle');
    assert.equal(pet.getState().moduleKey, 'slime_idle');
    pet.mergeAllSubagents({ startMs: v13Now });
    for (let s = 0; s < 260 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) { v13Now += 25; tickRaf(v13Now); }
    assert.equal(pet.getState().subagentCount, 0);

    // 2. v13 Aerial Catch #1: Thrown Mini-Slime -> Big Slime (crosses Big Slime's top shelf on descent -> catches into 2-tier stack, positive swayVel, harmonic squish, never hits floor!)
    pet.setForm('big_slime');
    for (let s = 0; s < 25; s++) { v13Now += 16; tickRaf(v13Now); }
    const bigX1 = pet.getState().x;
    const launchFromRight = bigX1 < 230;
    const miniStartX = launchFromRight ? bigX1 + 190 : bigX1 - 190;
    const flyer = pet.spawnSubagent({ id: 'air-mini', label: 'Flyer', x: miniStartX, status: 'idle', startMs: v13Now });
    assert.ok(flyer);
    const flyerHit = (stageNode?.children || []).find(
      (c) => c.className === 'agy-pet-subagent-hit' && c.getAttribute('data-subagent-id') === 'air-mini'
    );
    assert.ok(flyerHit, 'flyer subagent tight hitbox must exist');
    // Lift flyer to y=-85 and fling horizontally toward Big Slime (speed > 220 so it launches as real aerial throw!)
    const dxSign = launchFromRight ? -1 : 1;
    flyerHit.dispatchEvent('pointerdown', { button: 0, clientX: 10 + miniStartX, clientY: 20 + 176, pointerId: 71 });
    flyerHit.dispatchEvent('pointermove', { clientX: 10 + miniStartX, clientY: 20 + 176 - 85, pointerId: 71 });
    // Pause briefly in place to zero dragVx/Vy before final crisp fling impulse
    for (let s = 0; s < 6; s++) { v13Now += 25; tickRaf(v13Now); }
    flyerHit.dispatchEvent('pointermove', { clientX: 10 + miniStartX + dxSign * 6, clientY: 20 + 176 - 85 - 5, pointerId: 71 });
    flyerHit.dispatchEvent('pointerup', { pointerId: 71 });

    let miniHitFloor = false;
    let caughtMiniStack = false;
    let sawHarmonicPos = false;
    let sawHarmonicNeg = false;
    let caughtSwayVel = 0;
    for (let s = 0; s < 90; s++) {
      v13Now += 16;
      tickRaf(v13Now);
      const st = pet.getState();
      const snap = st.subagents.find((x) => x.id === 'air-mini');
      if (!caughtMiniStack && snap && snap.y >= 0 && !snap.stackId) {
        miniHitFloor = true;
      }
      if (st.maxStackHeight === 2 && !caughtMiniStack) {
        caughtMiniStack = true;
        caughtSwayVel = st.stacks[0].swayVel;
      }
      if (caughtMiniStack && st.stacks[0]) {
        const topSq = st.stacks[0].members[1]?.squish || 0;
        if (topSq > 0.1) sawHarmonicPos = true;
        if (topSq < -0.02) sawHarmonicNeg = true;
      }
    }
    assert.equal(caughtMiniStack, true, 'thrown Mini-Slime descending across Big Slime top shelf must catch into a 2-tier stack');
    assert.equal(miniHitFloor, false, 'caught Mini-Slime must land on Big Slime head without ever hitting floor y=0');
    assert.deepEqual([...pet.getStacks()[0].members.map((m) => m.role)], ['base', 'top']);
    assert.ok(dxSign > 0 ? caughtSwayVel > 0 : caughtSwayVel < 0, `lateral throw momentum must transfer into tower.swayVel (got ${caughtSwayVel})`);
    assert.equal(sawHarmonicPos && sawHarmonicNeg, true, 'catch landing must trigger damped harmonic mochi squish -> tall rebound oscillation');

    // 3. v13 Escape Guard Test: fling top mini-slime OFF Big Slime's head (away from nearer wall) -> 220ms escape guard lets it fly away & land separately!
    const topMiniSnap = pet.getState().subagents.find((x) => x.id === 'air-mini');
    const escapeDir = topMiniSnap.x > 340 ? -1 : 1;
    flyerHit.dispatchEvent('pointerdown', { button: 0, clientX: 10 + topMiniSnap.x, clientY: 20 + 176 + topMiniSnap.y, pointerId: 72 });
    flyerHit.dispatchEvent('pointermove', { clientX: 10 + topMiniSnap.x + escapeDir * 8, clientY: 20 + 176 + topMiniSnap.y - 10, pointerId: 72 });
    flyerHit.dispatchEvent('pointerup', { pointerId: 72 });
    for (let s = 0; s < 120; s++) { v13Now += 16; tickRaf(v13Now); }
    assert.equal(pet.getState().maxStackHeight, 0, 'flinging top mini OFF tower must escape via 220ms guard instead of re-sticking');
    const escapedMini = pet.getState().subagents.find((x) => x.id === 'air-mini');
    assert.equal(escapedMini?.stackId, null);
    assert.equal(escapedMini?.y, 0, 'escaped mini must land cleanly on ground');
    pet.mergeAllSubagents({ startMs: v13Now });
    for (let s = 0; s < 260 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) { v13Now += 25; tickRaf(v13Now); }
    assert.equal(pet.getState().subagentCount, 0);

    // 4. v13 Aerial Catch #2: Thrown Big Slime -> Mini-Slime Meteor Slam Catch (throwPet onto mini -> crushed + top, crownVisible, zMain > zSub, swayVel transferred!)
    pet.setForm('big_slime');
    for (let s = 0; s < 20; s++) { v13Now += 16; tickRaf(v13Now); }
    const bigX2 = pet.getState().x;
    const throwDir2 = bigX2 <= 420 ? 'right' : 'left';
    const targetMiniX = throwDir2 === 'right' ? bigX2 + 140 : bigX2 - 140;
    const targetMini = pet.spawnSubagent({ id: 'slam-mini', label: 'Target', x: targetMiniX, status: 'idle', startMs: v13Now });
    assert.ok(targetMini);
    for (let s = 0; s < 4; s++) { v13Now += 16; tickRaf(v13Now); }
    pet.throwPet(throwDir2);
    let slamCaught = false;
    let slamSwayVel = 0;
    for (let s = 0; s < 80; s++) {
      v13Now += 16;
      tickRaf(v13Now);
      const st = pet.getState();
      if (st.maxStackHeight === 2 && !slamCaught) {
        slamCaught = true;
        slamSwayVel = st.stacks[0].swayVel;
      }
    }
    assert.equal(slamCaught, true, 'thrown Big Slime descending onto Mini-Slime must catch into Big-on-Mini Meteor Slam');
    assert.equal(
      (stageNode?.children || []).filter((c) => c.className === 'agy-pet-stack-popup').length,
      0,
      'v14 pure-effect UI must create ZERO .agy-pet-stack-popup action text overlays'
    );
    assert.equal(
      (stageNode?.children || []).filter((c) => c.className === 'agy-pet-stack-badge').length,
      0,
      'v14 pure-effect UI must create ZERO .agy-pet-stack-badge tower overlays'
    );
    const slamSt = pet.getState();
    assert.equal(slamSt.stacks[0].crushed, true, 'Meteor Slam must flatten target Mini-Slime into crushed');
    assert.deepEqual([...slamSt.stacks[0].members.map((m) => m.role)], ['crushed', 'top']);
    assert.equal(slamSt.crownVisible, true, 'Big Slime landing on top of mini must keep its golden crown visible');
    assert.ok(
      slamSt.stacks[0].members[1].zIndex > slamSt.stacks[0].members[0].zIndex,
      'Big Slime Meteor Slam must have higher zIndex than crushed mini beneath'
    );
    assert.ok(
      throwDir2 === 'right' ? slamSwayVel > 0 : slamSwayVel < 0,
      `Meteor Slam must transfer lateral throw momentum into tower.swayVel (got ${slamSwayVel})`
    );
    assert.equal(petCanvasForV13.style.zIndex, '5');

    // Cleanly dissolve & eat-recall so subsequent patrol tests start at 0 subagents
    pet.unstackAll();
    pet.mergeAllSubagents({ startMs: v13Now });
    for (let s = 0; s < 260 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) { v13Now += 25; tickRaf(v13Now); }
    assert.equal(pet.getState().subagentCount, 0);
  }
  assert.equal(getArcCallCount(), 0, 'v13 aerial throw-to-stack catches & split fix must draw ZERO ctx.arc() circles');

  // Verify throwing big_slime lands cleanly back into big_slime slime_idle AND locks final facing even after hitting stage walls!
  pet.setForm('big_slime');
  pet.throwPet('left');
  assert.equal(pet.getState().form, 'big_slime');
  assert.equal(pet.getState().moduleKey, 'slime_bounce');
  assert.equal(pet.getState().facing, -1);
  {
    let btNow = performance.now();
    // Throw left twice so it definitely reaches and bounces off the left wall
    for (let step = 0; step < 170; step++) { btNow += 16; tickRaf(btNow); }
    assert.equal(pet.getState().facing, -1, 'throwing LEFT (even hitting left wall!) must lock final settled facing to -1');
    assert.equal(pet.getState().form, 'big_slime', 'big_slime throw must preserve big_slime form after landing');
    assert.equal(pet.getState().moduleKey, 'slime_idle', 'big_slime throw must settle into slime_idle');

    // Throw UP while facing left must preserve facing === -1
    pet.throwPet('up');
    for (let step = 0; step < 170; step++) { btNow += 16; tickRaf(btNow); }
    assert.equal(pet.getState().facing, -1, 'throwing UP must preserve prior facing (-1)');

    // Throw RIGHT repeatedly to reach & cushion off right wall -> final facing MUST remain +1!
    for (let rep = 0; rep < 3; rep++) {
      pet.throwPet('right');
      for (let step = 0; step < 170; step++) { btNow += 16; tickRaf(btNow); }
      assert.equal(pet.getState().facing, 1, 'throwing RIGHT (even hitting right wall!) must lock final settled facing to +1');
    }
    assert.equal(pet.getState().moduleKey, 'slime_idle');
  }
  pet.setForm('slime');

  // Verify Unified Canonical Facing across M01/M03/M04/M07 (natural left) <-> M02/M06/D1 (natural right) + computeSpriteFlip API!
  assert.equal(typeof pet.setFacing, 'function', 'pet API must expose setFacing');
  assert.equal(typeof pet.computeSpriteFlip, 'function', 'pet API must expose computeSpriteFlip');
  for (const natLeftKey of ['slime_idle', 'slime_melt', 'slime_pet', 'slime_shock']) {
    assert.equal(pet.evaluateChoreography(natLeftKey, 100, { isPreview: true, previewFacing: 1 }).flipX, true, `${natLeftKey} (raw tail right) must flipX when facing right (1) to match M02`);
    assert.equal(pet.evaluateChoreography(natLeftKey, 100, { isPreview: true, previewFacing: -1 }).flipX, false, `${natLeftKey} (raw tail right) must not flipX when facing left (-1)`);
  }
  assert.equal(pet.computeSpriteFlip('slime_bounce', 1, 1, { airPhase: 'flying', throwDir: 'right' }), false, 'M06 f1 right soar stays unflipped (tail left)');
  assert.equal(pet.computeSpriteFlip('slime_bounce', 4, 1, { airPhase: 'landing', throwDir: 'right' }), true, 'M06 f4 rebound flips when facing right so tail stays left matching M01');
  assert.equal(pet.computeSpriteFlip('slime_bounce', 5, 1, { airPhase: 'landing', throwDir: 'right' }), true, 'M06 f5 settle flips when facing right so tail stays left matching M01');
  assert.equal(pet.computeSpriteFlip('slime_bounce', 1, -1, { airPhase: 'flying', throwDir: 'left' }), true, 'M06 f1 left soar flips (tail right)');
  assert.equal(pet.computeSpriteFlip('slime_bounce', 4, -1, { airPhase: 'landing', throwDir: 'left' }), false, 'M06 f4 rebound stays unflipped when facing left so tail stays right matching M01');
  assert.equal(pet.computeSpriteFlip('slime_bounce', 5, -1, { airPhase: 'landing', throwDir: 'left' }), false, 'M06 f5 settle stays unflipped when facing left so tail stays right matching M01');
  for (const dirKey of ['slime_hop', 'd1_idle', 'd1_walk', 'd1_work', 'd1_cheer', 'c2_moon', 'slime_drag', 'd1_drag']) {
    assert.equal(pet.evaluateChoreography(dirKey, 100, { isPreview: true, previewFacing: -1 }).flipX, true, `${dirKey} must flipX when facing left`);
    assert.equal(pet.evaluateChoreography(dirKey, 100, { isPreview: true, previewFacing: 1 }).flipX, false, `${dirKey} must not flipX when facing right`);
  }

  const petCanvasEl = document.getElementById('agy-ui-kit-pet-canvas');
  // 1) Rightward patrol turns cleanly at right edge without EVER fading invisible (wrapAlpha === 1 always!)
  pet.setFacing('right');
  assert.equal(pet.getState().facing, 1);
  for (const walkModId of ['M02', 'M10']) {
    pet.setFacing('right');
    pet.play(walkModId, { manual: true });
    let patrolNow = performance.now();
    let sawFractionalTransform = false;
    let sawTurnedLeft = false;
    let maxX = -Infinity;
    for (let step = 0; step < 1200; step++) {
      patrolNow += 16;
      tickRaf(patrolNow);
      const st = pet.getState();
      assert.equal(st.wrapAlpha, 1, `${walkModId} patrol must stay 100% visible (wrapAlpha === 1, never fading invisible)`);
      const tf = String(petCanvasEl.style.transform || '');
      if (/translate3d\(-?\d+\.(?!00)\d{2}px,/.test(tf)) sawFractionalTransform = true;
      if (st.x > maxX) maxX = st.x;
      if (maxX > 500 && st.facing === -1) {
        sawTurnedLeft = true;
        break;
      }
    }
    assert.equal(sawFractionalTransform, true, `${walkModId} must render sub-pixel fractional translate3d coordinates`);
    assert.equal(sawTurnedLeft, true, `${walkModId} must cleanly turn inward at right stage edge`);
  }
  // 2) Leftward patrol turns cleanly at left edge without EVER fading invisible (wrapAlpha === 1 always!)
  pet.setFacing('left');
  assert.equal(pet.getState().facing, -1);
  pet.play('M10', { manual: true });
  {
    let patrolNow = performance.now();
    let sawTurnedRight = false;
    let minX = Infinity;
    for (let step = 0; step < 1200; step++) {
      patrolNow += 16;
      tickRaf(patrolNow);
      const st = pet.getState();
      assert.equal(st.wrapAlpha, 1, 'M10 leftward patrol must stay 100% visible (wrapAlpha === 1)');
      if (st.x < minX) minX = st.x;
      if (minX < 100 && st.facing === 1) {
        sawTurnedRight = true;
        break;
      }
    }
    assert.equal(sawTurnedRight, true, 'M10 leftward patrol must cleanly turn inward at left stage edge');
  }
  pet.setFacing('right');

  // Verify all 4 F3 slime color themes (starlight, hydrogen, carbon, neon), offscreen cache, AND background-adaptive silhouette contrast filters!
  assert.equal(pet.getState().slimeTheme, 'starlight', 'slimeTheme must default to starlight');
  assert.equal(typeof pet.setSlimeTheme, 'function');
  assert.equal(typeof pet.getThemedAtlas, 'function');
  assert.equal(typeof pet.syncContrastFilter, 'function');
  assert.equal(typeof pet.resolveContrastFilter, 'function');
  for (const theme of ['hydrogen', 'carbon', 'neon', 'starlight']) {
    pet.setSlimeTheme(theme);
    assert.equal(pet.getState().slimeTheme, theme, `setSlimeTheme('${theme}') must update state.slimeTheme`);
    assert.ok(pet.getThemedAtlas(theme), `getThemedAtlas('${theme}') must return a drawable atlas source`);
  }
  pet.setSlimeTheme('unknown-theme');
  assert.equal(pet.getState().slimeTheme, 'starlight', 'invalid slimeTheme must safely fall back to starlight');

  // Contrast filter check: Carbon on dark bg gets bright silver-lavender rim halo; Neon on light bg gets crisp dark-indigo contour shadow
  pet.play('M01');
  document.body.classList.remove('light');
  pet.setSlimeTheme('carbon');
  assert.ok(
    String(petCanvasEl.style.filter || '').includes('rgba(210, 220, 255, 0.82)'),
    `carbon on dark background must apply bright silver-lavender rim halo (got: ${petCanvasEl.style.filter})`
  );
  document.body.classList.add('light');
  pet.setSlimeTheme('neon');
  assert.ok(
    String(petCanvasEl.style.filter || '').includes('rgba(62, 74, 122, 0.68)'),
    `neon on light background must apply crisp dark-indigo contour shadow (got: ${petCanvasEl.style.filter})`
  );
  document.body.classList.remove('light');
  pet.setSlimeTheme('starlight');

  // Verify M07 (8f) smooth startle -> f2 peak -> strict matched-pair f3<->f4 shiver (ZERO f2<->f3 strobe) -> f5->f6->f7 recovery
  const shockArc = [30, 110, 320, 550, 670, 1380, 1680, 2150].map((ms) => pet.evaluateChoreography('slime_shock', ms, { isPreview: false }).frameIdx);
  assert.deepEqual(shockArc, [0, 1, 2, 3, 4, 5, 6, 7], 'M07 slime_shock must progress cleanly through all 8 frames 0..7');
  const shiverFrames = new Set();
  for (let ms = 525; ms < 1315; ms += 25) {
    const ch = pet.evaluateChoreography('slime_shock', ms, { isPreview: false });
    assert.ok(ch.frameIdx === 3 || ch.frameIdx === 4, `M07 shiver at ${ms}ms must strictly alternate f3<->f4 (never strobe f2; got f${ch.frameIdx})`);
    shiverFrames.add(ch.frameIdx);
  }
  assert.deepEqual([...shiverFrames].sort(), [3, 4], 'M07 shiver must alternate both f3 and f4');
  const shockEnd = pet.evaluateChoreography('slime_shock', 2460, { isPreview: false });
  assert.equal(shockEnd.done, true, 'M07 must finish cleanly at 2.45s');
  assert.equal(shockEnd.frameIdx, 7);
  assert.equal(shockEnd.scaleX, 1);
  assert.equal(shockEnd.scaleY, 1);
  assert.equal(shockEnd.rotate, 0);
  assert.equal(shockEnd.crossfadeMs, 58, 'M07 recovery frames must use v16 58ms zero-dip cross-fade');

  // Verify M03 calm 8-frame typing-peek choreography (180ms f0 intro -> calm holds f1/f4/f7 + crisp high-FPS glides f2/f3/f5/f6, never jumping back to f0)
  assert.equal(pet.evaluateChoreography('slime_melt', 60, { isPreview: false }).frameIdx, 0);
  const peekVisited = new Set();
  for (const ms of [400, 1830, 1930, 2600, 3775, 3870, 4500, 6000, 7400]) {
    const ch = pet.evaluateChoreography('slime_melt', ms, { isPreview: false });
    assert.ok(ch.frameIdx >= 1 && ch.frameIdx <= 7, `M03 after 180ms intro must stay in f1..f7 (got f${ch.frameIdx} at ${ms}ms)`);
    peekVisited.add(ch.frameIdx);
  }
  assert.equal(peekVisited.size, 7, 'M03 must visit all 7 typing-peek loop frames (f1..f7)');

  // Verify 3-way directional throw & landing choreography for BOTH F3 slime (M06) and D1 catgirl (M17)
  // M06 slime_bounce flying
  assert.equal(pet.evaluateChoreography('slime_bounce', 50, { isPreview: false, airPhase: 'flying', throwDir: 'up', vx: 0, vy: -220 }).frameIdx, 0);
  assert.equal(pet.evaluateChoreography('slime_bounce', 50, { isPreview: false, airPhase: 'flying', throwDir: 'up', vx: 0, vy: 60 }).frameIdx, 2);
  const slimeSideLeft = pet.evaluateChoreography('slime_bounce', 50, { isPreview: false, airPhase: 'flying', throwDir: 'left', vx: -320, vy: -140 });
  assert.equal(slimeSideLeft.frameIdx, 1);
  assert.equal(slimeSideLeft.flipX, true);
  const slimeSideRight = pet.evaluateChoreography('slime_bounce', 50, { isPreview: false, airPhase: 'flying', throwDir: 'right', vx: 320, vy: -140 });
  assert.equal(slimeSideRight.frameIdx, 1);
  assert.equal(slimeSideRight.flipX, false);
  assert.equal(pet.evaluateChoreography('slime_bounce', 50, { isPreview: false, airPhase: 'flying', throwDir: 'left', vx: -200, vy: 150 }).frameIdx, 2);
  assert.equal(pet.evaluateChoreography('slime_bounce', 50, { isPreview: false, airPhase: 'flying', throwDir: 'right', vx: 200, vy: 150 }).frameIdx, 2);

  // M06 slime_bounce landing across all 3 throwDir values (f3 -> f4 -> f5 -> clean settle)
  for (const dir of ['up', 'left', 'right']) {
    const f3 = pet.evaluateChoreography('slime_bounce', 60, { isPreview: false, airPhase: 'landing', throwDir: dir, impactStrength: 0.9 });
    const f4 = pet.evaluateChoreography('slime_bounce', 320, { isPreview: false, airPhase: 'landing', throwDir: dir, impactStrength: 0.9 });
    const f5 = pet.evaluateChoreography('slime_bounce', 650, { isPreview: false, airPhase: 'landing', throwDir: dir, impactStrength: 0.9 });
    const end = pet.evaluateChoreography('slime_bounce', 920, { isPreview: false, airPhase: 'landing', throwDir: dir, impactStrength: 0.9 });
    assert.equal(f3.frameIdx, 3, `slime_bounce landing (${dir}) starts with f3 pancake`);
    assert.equal(f4.frameIdx, 4, `slime_bounce landing (${dir}) rebounds with f4`);
    assert.equal(f5.frameIdx, 5, `slime_bounce landing (${dir}) settles with f5`);
    assert.equal(end.done, true);
    assert.equal(end.scaleX, 1);
    assert.equal(end.scaleY, 1);
    assert.equal(end.rotate, 0);
    if (dir === 'up') assert.equal(f3.rotate, 0);
    if (dir === 'left') assert.ok(f3.rotate < 0);
    if (dir === 'right') assert.ok(f3.rotate > 0);
  }
  const m06PreviewFrames = new Set([100, 600, 1020, 1400, 1700, 2040, 2500].map((ms) => pet.evaluateChoreography('slime_bounce', ms, { isPreview: true }).frameIdx));
  assert.deepEqual([...m06PreviewFrames].sort(), [0, 1, 2, 3, 4, 5], 'M06 preview wall must showcase all 6 frames');
  assert.equal(pet.evaluateChoreography('slime_bounce', 600, { isPreview: true }).flipX, false, 'M06 preview must showcase RIGHT soar');
  assert.equal(pet.evaluateChoreography('slime_bounce', 1020, { isPreview: true }).flipX, true, 'M06 preview must showcase LEFT flipped soar');

  // M17 d1_fall_land flying
  assert.equal(pet.evaluateChoreography('d1_fall_land', 50, { isPreview: false, airPhase: 'flying', throwDir: 'up', vx: 0, vy: -220 }).frameIdx, 0);
  assert.equal(pet.evaluateChoreography('d1_fall_land', 50, { isPreview: false, airPhase: 'flying', throwDir: 'up', vx: 0, vy: 60 }).frameIdx, 2);
  const d1SideLeft = pet.evaluateChoreography('d1_fall_land', 50, { isPreview: false, airPhase: 'flying', throwDir: 'left', vx: -300, vy: -120 });
  assert.equal(d1SideLeft.frameIdx, 1);
  assert.equal(d1SideLeft.flipX, true);
  const d1SideRight = pet.evaluateChoreography('d1_fall_land', 50, { isPreview: false, airPhase: 'flying', throwDir: 'right', vx: 300, vy: -120 });
  assert.equal(d1SideRight.frameIdx, 1);
  assert.equal(d1SideRight.flipX, false);
  assert.equal(pet.evaluateChoreography('d1_fall_land', 50, { isPreview: false, airPhase: 'flying', throwDir: 'left', vx: -180, vy: 150 }).frameIdx, 2);
  assert.equal(pet.evaluateChoreography('d1_fall_land', 50, { isPreview: false, airPhase: 'flying', throwDir: 'right', vx: 180, vy: 150 }).frameIdx, 2);

  // M17 d1_fall_land landing: 'up' plays f3 -> f5; 'left'/'right' plays f3 -> f4 (skid) -> f5
  assert.equal(pet.evaluateChoreography('d1_fall_land', 80, { isPreview: false, airPhase: 'landing', throwDir: 'up', impactStrength: 0.8 }).frameIdx, 3);
  assert.equal(pet.evaluateChoreography('d1_fall_land', 420, { isPreview: false, airPhase: 'landing', throwDir: 'up', impactStrength: 0.8 }).frameIdx, 5);
  assert.equal(pet.evaluateChoreography('d1_fall_land', 820, { isPreview: false, airPhase: 'landing', throwDir: 'up', impactStrength: 0.8 }).done, true);
  for (const dir of ['left', 'right']) {
    const f3 = pet.evaluateChoreography('d1_fall_land', 80, { isPreview: false, airPhase: 'landing', throwDir: dir, impactStrength: 0.85 });
    const f4 = pet.evaluateChoreography('d1_fall_land', 380, { isPreview: false, airPhase: 'landing', throwDir: dir, impactStrength: 0.85 });
    const f5 = pet.evaluateChoreography('d1_fall_land', 740, { isPreview: false, airPhase: 'landing', throwDir: dir, impactStrength: 0.85 });
    const end = pet.evaluateChoreography('d1_fall_land', 1000, { isPreview: false, airPhase: 'landing', throwDir: dir, impactStrength: 0.85 });
    assert.equal(f3.frameIdx, 3, `d1_fall_land landing (${dir}) starts with f3 crouch`);
    assert.equal(f4.frameIdx, 4, `d1_fall_land landing (${dir}) skids with f4`);
    assert.equal(f5.frameIdx, 5, `d1_fall_land landing (${dir}) stands up with f5`);
    assert.equal(end.done, true);
    assert.equal(end.scaleX, 1);
    assert.equal(end.scaleY, 1);
    assert.equal(end.rotate, 0);
  }
  const m17PreviewFrames = new Set([100, 620, 1060, 1480, 1840, 2200, 2650].map((ms) => pet.evaluateChoreography('d1_fall_land', ms, { isPreview: true }).frameIdx));
  assert.deepEqual([...m17PreviewFrames].sort(), [0, 1, 2, 3, 4, 5], 'M17 preview wall must showcase all 6 frames');
  assert.equal(pet.evaluateChoreography('d1_fall_land', 620, { isPreview: true }).flipX, false, 'M17 preview must showcase RIGHT soar');
  assert.equal(pet.evaluateChoreography('d1_fall_land', 1060, { isPreview: true }).flipX, true, 'M17 preview must showcase LEFT flipped soar');

  assert.equal(pet.evaluateChoreography('d1_drag', 100, { isPreview: false, pendulumAngle: -0.2 }).frameIdx, 1);
  assert.equal(pet.evaluateChoreography('d1_drag', 100, { isPreview: false, pendulumAngle: 0.2 }).frameIdx, 2);

  // Verify pet.throwPet('up' | 'left' | 'right') for BOTH slime and catgirl forms
  assert.equal(typeof pet.throwPet, 'function', 'pet API must expose throwPet(dir)');
  for (const [formMod, expectedKey, expectedIdle] of [
    ['M01', 'slime_bounce', 'slime_idle'],
    ['M09', 'd1_fall_land', 'd1_idle'],
  ]) {
    for (const dir of ['up', 'left', 'right']) {
      pet.play(formMod);
      assert.equal(pet.throwPet(dir), true);
      const st = pet.getState();
      assert.equal(st.moduleKey, expectedKey, `throwPet('${dir}') on ${formMod} must trigger ${expectedKey}`);
      assert.equal(st.throwDir, dir, `throwPet('${dir}') must set throwDir='${dir}'`);
      assert.equal(st.airPhase, 'flying', `throwPet('${dir}') must enter flying phase`);
      if (dir === 'left') assert.equal(st.facing, -1);
      if (dir === 'right') assert.equal(st.facing, 1);

      // Step physics cleanly through flight -> landing -> idle return + grounded combo reset
      let simNow = performance.now();
      for (let step = 0; step < 170; step++) {
        simNow += 16;
        tickRaf(simNow);
      }
      assert.equal(pet.getState().moduleKey, expectedIdle, `throwPet('${dir}') on ${formMod} must settle cleanly back to ${expectedIdle}`);
    }
  }

  // Verify aerial consecutive throw combo escalation (1 -> 2 -> 3 -> 4 -> 5+) & grounded reset with ZERO geometric circle rings (ctx.arc === 0)
  resetArcCallCount();
  for (const formMod of ['M01', 'M09']) {
    pet.play(formMod);
    let cNow = performance.now();
    // Ensure grounded combo starts at 0
    for (let s = 0; s < 55; s++) { cNow += 16; tickRaf(cNow); }
    assert.equal(pet.getState().throwCombo, 0, `${formMod} grounded combo must reset to 0`);
    const dirs = ['up', 'left', 'right', 'up', 'right'];
    for (let idx = 0; idx < dirs.length; idx++) {
      pet.throwPet(dirs[idx]);
      assert.equal(pet.getState().throwCombo, idx + 1, `${formMod} rapid aerial throw #${idx + 1} must escalate throwCombo to ${idx + 1}`);
      for (let f = 0; f < 4; f++) { cNow += 16; tickRaf(cNow); }
    }
    // Step through full landing + >750ms grounded rest -> combo resets to 0
    for (let s = 0; s < 180; s++) { cNow += 16; tickRaf(cNow); }
    assert.equal(pet.getState().throwCombo, 0, `${formMod} throwCombo must reset cleanly to 0 after >750ms grounded`);
  }
  assert.equal(getArcCallCount(), 0, 'consecutive throws must draw ZERO geometric circle rings (ctx.arc call count must be 0)');

  // Verify live pointer mid-air catch & re-fling preserves and increments aerial throwCombo!
  const petHitEl = document.getElementById('agy-ui-kit-pet-hit');
  pet.play('M01');
  pet.throwPet('up');
  assert.equal(pet.getState().throwCombo, 1);
  petHitEl.dispatchEvent('pointerdown', { button: 0, clientX: 200, clientY: 140, pointerId: 9 });
  petHitEl.dispatchEvent('pointermove', { clientX: 260, clientY: 110, pointerId: 9 });
  petHitEl.dispatchEvent('pointerup', { pointerId: 9 });
  assert.equal(pet.getState().throwCombo, 2, 'mid-air pointer catch + fling must increment throwCombo to 2');
  {
    let resetNow = performance.now();
    for (let s = 0; s < 180; s++) { resetNow += 16; tickRaf(resetNow); }
  }

  // Verify live pointer drag & throw triggers d1_drag -> d1_fall_land with velocity-classified throwDir
  pet.play('M09');
  assert.equal(pet.getState().form, 'catgirl');
  petHitEl.dispatchEvent('pointerdown', { button: 0, clientX: 200, clientY: 140, pointerId: 1 });
  petHitEl.dispatchEvent('pointermove', { clientX: 240, clientY: 80, pointerId: 1 });
  assert.equal(pet.getState().moduleKey, 'd1_drag', 'dragging D1 catgirl must play d1_drag');
  petHitEl.dispatchEvent('pointerup', { pointerId: 1 });
  assert.equal(pet.getState().moduleKey, 'd1_fall_land', 'releasing airborne D1 catgirl must play d1_fall_land');
  assert.equal(pet.getState().throwDir, 'up', 'upward-dominant fling must classify as throwDir=up');

  // Verify live horizontal left/right flings classify as left/right and set facing accordingly
  pet.play('M01');
  assert.equal(pet.getState().form, 'slime');
  petHitEl.dispatchEvent('pointerdown', { button: 0, clientX: 260, clientY: 140, pointerId: 2 });
  petHitEl.dispatchEvent('pointermove', { clientX: 210, clientY: 132, pointerId: 2 });
  assert.equal(pet.getState().moduleKey, 'slime_drag', 'dragging F3 slime must play slime_drag');
  petHitEl.dispatchEvent('pointerup', { pointerId: 2 });
  assert.equal(pet.getState().moduleKey, 'slime_bounce', 'releasing flung F3 slime must play slime_bounce');
  assert.equal(pet.getState().throwDir, 'left', 'leftward fling must classify as throwDir=left');
  assert.equal(pet.getState().facing, -1, 'leftward fling must set facing=-1');

  pet.play('M09');
  petHitEl.dispatchEvent('pointerdown', { button: 0, clientX: 200, clientY: 140, pointerId: 3 });
  petHitEl.dispatchEvent('pointermove', { clientX: 255, clientY: 132, pointerId: 3 });
  assert.equal(pet.getState().moduleKey, 'd1_drag');
  petHitEl.dispatchEvent('pointerup', { pointerId: 3 });
  assert.equal(pet.getState().moduleKey, 'd1_fall_land');
  assert.equal(pet.getState().throwDir, 'right', 'rightward fling must classify as throwDir=right');
  assert.equal(pet.getState().facing, 1, 'rightward fling must set facing=1');

  // Verify C1 dual-form transform switches module to star_transform — even when triggered mid-throw while airborne!
  pet.play('M01');
  assert.equal(pet.getState().form, 'slime');
  pet.throwPet('right');
  assert.equal(pet.getState().moduleKey, 'slime_bounce');
  assert.equal(pet.getState().airPhase, 'flying');
  pet.transform();
  assert.equal(pet.getState().moduleKey, 'star_transform', 'transform() mid-throw must immediately enter star_transform');
  let tfNow = performance.now();
  for (let step = 0; step < 80; step++) {
    tfNow += 16;
    tickRaf(tfNow);
  }
  assert.equal(pet.getState().form, 'catgirl', 'transform() mid-throw must complete form switch to catgirl without stale landing hijack');
  assert.equal(pet.getState().moduleKey, 'd1_idle', 'transform() mid-throw must settle cleanly into d1_idle');

  // Verify manual stage preview mid-throw also clears residual flight physics cleanly
  pet.throwPet('left');
  assert.equal(pet.getState().airPhase, 'flying');
  pet.play('M11', { manual: true });
  assert.equal(pet.getState().moduleKey, 'd1_work');
  for (let step = 0; step < 60; step++) {
    tfNow += 16;
    tickRaf(tfNow);
  }
  assert.equal(pet.getState().moduleKey, 'd1_work', 'manual preview mid-throw must not be overwritten by stale landing');

  // Verify React Fiber discovery helper works on host element
  const fiber = windowObj[KIT_NAMESPACE].helpers.findReactFiber(modelBtn);
  assert.equal(typeof fiber?.memoizedProps?.onClick, 'function');

  // Re-run payload (hot-reload) — must remain idempotent with exactly 1 stage & 1 style tag
  const res2 = vm.runInNewContext(payload.expression, windowObj);
  assert.equal(res2.ok, true);
  const stageCount = document.body.children.filter((el) => el.id === 'agy-ui-kit-pet-stage').length;
  assert.equal(stageCount, 1);

  // Teardown must remove style, pet stage, attribute, and window namespace cleanly
  const teardownRes = vm.runInNewContext(buildTeardownExpression(), windowObj);
  assert.equal(teardownRes.ok, true);
  assert.equal(teardownRes.unmounted, true);
  assert.equal(windowObj[KIT_NAMESPACE], undefined);
  assert.equal(document.getElementById(KIT_STYLE_ID), null);
  assert.equal(document.getElementById('agy-ui-kit-pet-stage'), null);
  assert.equal(document.documentElement.getAttribute(KIT_ATTR), null);
});

test('DOM Probe: read-only probe extracts data-testid, role, and React Fiber keys without mutating DOM', () => {
  const { windowObj } = makeMockDom();
  const expr = buildReadOnlyProbeExpression({ selector: 'button', limit: 20 });
  const snap = vm.runInNewContext(expr, windowObj);

  assert.equal(snap.kitActive, false);
  assert.equal(snap.testIds.some((t) => t.id === 'model-selector-trigger'), true);
  assert.equal(snap.roles.some((r) => r.role === 'button'), true);
  assert.equal(Array.isArray(snap.selectorMatches), true);
  assert.equal(snap.selectorMatches[0].hasReactFiber, true);
  assert.ok(snap.selectorMatches[0].fiberPropKeys.includes('onClick'));
});

test('Discover port reads DevToolsActivePort cleanly from custom file', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-kit-port-'));
  try {
    const pf = path.join(tmpDir, 'DevToolsActivePort');
    fs.writeFileSync(pf, '54321\n/devtools/browser/abc\n', 'utf8');
    const res = discoverDebugPort({ portFile: pf });
    assert.equal(res.port, 54321);
    assert.equal(res.source, 'DevToolsActivePort');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Deploy & Undeploy copy plugin bundle cleanly into isolated target without touching host config', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-kit-deploy-'));
  const targetDir = path.join(tmpDir, 'agy-ui-kit');
  try {
    const dep = deployPluginBundle({ sourceDir: ROOT_DIR, targetDir });
    assert.equal(dep.ok, true);
    assert.equal(dep.touchedHostConfigJson, false);
    assert.equal(fs.existsSync(path.join(targetDir, 'plugin.json')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'ui', 'pet-atlas.js')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'ui', 'pet-eggs-atlas.js')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'lib', 'agy-signals.mjs')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'lib', 'agy-host-watcher.mjs')), true);
    assert.equal(fs.existsSync(path.join(targetDir, 'sidecars', 'bridge', 'sidecar.json')), true);

    const undep = await undeployPluginBundle({ targetDir });
    assert.equal(undep.ok, true);
    assert.equal(undep.removed, true);
    assert.equal(undep.cleanedLiveWindow, false, 'undeploy on non-default temp dir must NEVER tear down live AGY window');
    assert.equal(fs.existsSync(targetDir), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('macOS Launcher creates managed bundle, protects unmanaged apps, and removes cleanly', { skip: process.platform !== 'darwin' }, () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-kit-launcher-'));
  try {
    const created = createMacosLauncher({ launcherDir: tmpDir });
    assert.equal(created.ok, true);
    assert.equal(isManagedLauncher(created.appPath), true);
    assert.equal(fs.existsSync(path.join(created.appPath, 'Contents', 'Info.plist')), true);
    const launchMode = fs.statSync(path.join(created.appPath, 'Contents', 'MacOS', 'launch')).mode & 0o111;
    assert.ok(launchMode > 0, 'launch script must be executable');

    const removed = removeMacosLauncher({ launcherDir: tmpDir });
    assert.equal(removed.ok, true);
    assert.equal(removed.removed, true);

    // Unmanaged app bundle must never be overwritten or deleted
    const unmanaged = path.join(tmpDir, 'Antigravity DevKit.app');
    fs.mkdirSync(unmanaged, { recursive: true });
    assert.throws(() => createMacosLauncher({ launcherDir: tmpDir }));
    assert.throws(() => removeMacosLauncher({ launcherDir: tmpDir }));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v14/v15 Pure-Effect UI, Big Slime Main Form Guard, Double-Click Color Toggle & Prism Star-Crown Upgrade', () => {
  const {
    windowObj,
    document,
    tickRaf,
    getArcCallCount,
    resetArcCallCount,
    getDrawnTexts,
    resetDrawnTexts,
    getPetCanvasOps,
    getPetLastShadow,
  } = makeMockDom();
  const payload = assemblePayload(ROOT_DIR);
  const res = vm.runInNewContext(payload.expression, windowObj);
  assert.equal(res.ok, true);

  const pet = windowObj[KIT_NAMESPACE].pet;
  const stageNode = document.getElementById('agy-ui-kit-pet-stage');
  const petCanvas = document.getElementById('agy-ui-kit-pet-canvas');
  const petHit = document.getElementById('agy-ui-kit-pet-hit');
  let simNow = performance.now();

  // 1. Default v14 form & Catgirl disabled guard
  assert.equal(pet.getState().form, 'big_slime');
  assert.equal(pet.getState().enableCatgirl, false);
  assert.equal(document.getElementById('agy-ui-kit-pill'), null, 'status pill must stay hidden by default');
  assert.equal(pet.setForm('catgirl'), false);
  assert.equal(pet.transform('catgirl'), false);
  assert.equal(pet.play('M08'), false);
  assert.equal(pet.play('M09'), false);
  assert.equal(pet.getState().form, 'big_slime');

  // v2.2 Right-click menu: production default (enableTestMenu: false) opens ZERO special menu;
  // enabling enableTestMenu: true exposes full dev menu (M19 + Starlight/Model toggle) while still hiding Catgirl & D1 M08-M17!
  petHit.dispatchEvent('contextmenu', { preventDefault() {}, clientX: 200, clientY: 300 });
  assert.equal(document.getElementById('agy-ui-kit-pet-menu'), null, 'v2.2 production right-click must NOT open any menu');
  const collectTexts = (node) => {
    const out = [];
    if (node.textContent) out.push(node.textContent);
    for (const c of node.children || []) out.push(...collectTexts(c));
    return out;
  };

  pet.update({ pet: { enableTestMenu: true } });
  petHit.dispatchEvent('contextmenu', { preventDefault() {}, clientX: 200, clientY: 300 });
  const devMenuNode = document.getElementById('agy-ui-kit-pet-menu');
  assert.ok(devMenuNode, 'test menu must open when enableTestMenu === true');
  const devMenuTexts = collectTexts(devMenuNode);
  assert.equal(devMenuTexts.some((t) => t.includes('全身猫娘')), false, 'dev menu still hides Catgirl when enableCatgirl === false');
  assert.equal(devMenuTexts.some((t) => t === 'M09' || t === 'M08'), false, 'dev menu still hides D1 modules when enableCatgirl === false');
  assert.equal(devMenuTexts.some((t) => t.includes('星光/模型色')), true, 'dev menu exposes Starlight/Model color toggle');
  assert.equal(devMenuTexts.some((t) => t === 'M19'), true, 'dev menu exposes M19 slime_stack');
  devMenuNode.remove();
  pet.update({ pet: { enableTestMenu: false } });

  // 2. v15 Max-Tier Prism Star-Crown Upgrade & Soft Breathing Cosmic Aura (NO hard ellipse ring, ZERO ctx.arc!)
  resetArcCallCount();
  pet.syncHostModel({ modelName: 'gemini-4-neon-xhigh', isMaxTier: true });
  assert.equal(pet.getState().slimeTheme, 'neon', 'syncHostModel must auto-sync slimeTheme to neon');
  assert.equal(pet.getState().hostModelTheme, 'neon');
  assert.equal(pet.getState().maxTierHalo, true, 'xhigh model must activate maxTierHalo');

  // Measure normal crown fillRect count vs upgraded Prism Star-Crown fillRect count
  pet.setMaxTierHalo(false);
  for (let s = 0; s < 35; s++) { simNow += 20; tickRaf(simNow); }
  const opsBase = getPetCanvasOps();
  const drawIdxBase = opsBase.indexOf('drawImage');
  const baseCrownRects = opsBase.slice(drawIdxBase + 1).filter((op) => op === 'fillRect').length;

  pet.setMaxTierHalo(true);
  for (let s = 0; s < 35; s++) {
    simNow += 20;
    tickRaf(simNow);
  }
  assert.ok(pet.getState().starRingAlpha >= 0.95, `starRingAlpha must ease cleanly toward 1 (got ${pet.getState().starRingAlpha})`);
  const opsMax = getPetCanvasOps();
  const drawImgIdx = opsMax.indexOf('drawImage');
  assert.equal(drawImgIdx, 0, 'v15 must draw ZERO hard ellipse ring fillRects BEFORE main sprite drawImage');
  const maxCrownRects = opsMax.slice(drawImgIdx + 1).filter((op) => op === 'fillRect').length;
  assert.ok(
    maxCrownRects > baseCrownRects,
    `upgraded Prism Star-Crown must draw extra royal highlight & prism gem fillRects (${maxCrownRects} > ${baseCrownRects})`
  );
  const shadowSnap = getPetLastShadow();
  assert.ok(
    shadowSnap.blur >= 5.5 && shadowSnap.color.includes('255, 232, 163'),
    `max-tier neon must render soft 2D-canvas breathing cosmic aura (got ${JSON.stringify(shadowSnap)})`
  );
  // Verify CSS filter stays 100% STATIC across 60 frames (ZERO 12Hz Electron GPU filter thrashing!)
  const staticFilter = petCanvas.style.filter;
  for (let s = 0; s < 60; s++) {
    simNow += 20;
    tickRaf(simNow);
    assert.equal(petCanvas.style.filter, staticFilter, `petCanvas.style.filter must stay 100% static at frame ${s}`);
  }
  assert.equal(pet.getState().afterimageCount, 0, 'resting idle Big Slime must produce 0 afterimages');
  assert.equal(getArcCallCount(), 0, 'Prism Star-Crown & aura must draw ZERO ctx.arc calls');

  // 3. Double-Click on Big Slime tight hitbox toggles Starlight <-> ModelColor across neon, hydrogen, and carbon (NEVER Catgirl!)
  petHit.dispatchEvent('dblclick', { preventDefault() {} });
  assert.equal(pet.getState().form, 'big_slime', 'dblclick must NOT transform to catgirl');
  assert.equal(pet.getState().slimeTheme, 'starlight', '1st dblclick must flip neon -> starlight');
  assert.equal(pet.getState().colorOverrideMode, 'starlight');
  petHit.dispatchEvent('dblclick', { preventDefault() {} });
  assert.equal(pet.getState().slimeTheme, 'neon', '2nd dblclick must flip starlight -> neon');
  assert.equal(pet.getState().colorOverrideMode, 'model');

  for (const [mName, expectedTheme] of [
    ['gemini-4-hydrogen', 'hydrogen'],
    ['gemini-4-carbon', 'carbon'],
  ]) {
    pet.syncHostModel({ modelName: mName, isMaxTier: false });
    assert.equal(pet.getState().slimeTheme, expectedTheme);
    assert.equal(pet.getState().maxTierHalo, false);
    petHit.dispatchEvent('dblclick', { preventDefault() {} });
    assert.equal(pet.getState().slimeTheme, 'starlight');
    petHit.dispatchEvent('dblclick', { preventDefault() {} });
    assert.equal(pet.getState().slimeTheme, expectedTheme);
  }

  // 4. Pure-Effect UI Verification: 5-tier stack, Big-on-Mini, aerial throws & 5x combo throws create ZERO action text popups/tower badges while preserving subagent name pills!
  resetArcCallCount();
  resetDrawnTexts();
  pet.spawnSubagent({ id: 'named-sub', label: 'stack-dev', theme: 'neon', x: 300, startMs: simNow });
  for (let k = 0; k < 4; k++) {
    pet.stackNewSlime({ startMs: simNow, animate: false });
  }
  for (let s = 0; s < 10; s++) { simNow += 16; tickRaf(simNow); }
  assert.equal(pet.getState().maxStackHeight, 5);
  assert.equal((stageNode?.children || []).filter((c) => c.className === 'agy-pet-stack-badge').length, 0, 'ZERO .agy-pet-stack-badge allowed');
  assert.equal((stageNode?.children || []).filter((c) => c.className === 'agy-pet-stack-popup').length, 0, 'ZERO .agy-pet-stack-popup allowed');

  const namePills = (stageNode?.children || []).filter((c) => c.className === 'agy-pet-subagent-pill');
  assert.equal(
    namePills.some((el) => collectTexts(el).includes('stack-dev')),
    true,
    'Subagent name pill (.agy-pet-subagent-pill) must preserve real subagent name stack-dev'
  );

  // Trigger Big-on-Mini (still ZERO stack action popups / ZERO tower badges!) + classic aerial throw combo popups (2x COMBO -> 3x SUPER! -> 5x FEVER! ✦)!
  pet.triggerBigOnMini('named-sub', { animate: false, startMs: simNow });
  for (let s = 0; s < 8; s++) { simNow += 16; tickRaf(simNow); }
  assert.equal((stageNode?.children || []).filter((c) => c.className === 'agy-pet-stack-popup').length, 0);
  assert.equal((stageNode?.children || []).filter((c) => c.className === 'agy-pet-stack-badge').length, 0);
  const stackTexts = getDrawnTexts().filter((t) => /NICE CATCH|大压小|叠叠乐/i.test(t));
  assert.deepEqual(stackTexts, [], 'stacking & Big-on-Mini must still draw ZERO action text popups');

  pet.unstackAll();
  resetDrawnTexts();
  for (const [idx, dir] of ['up', 'left', 'right', 'up', 'right'].entries()) {
    pet.throwPet(dir);
    assert.equal(pet.getState().throwCombo, idx + 1);
    assert.equal(
      pet.getState().comboPopupCount,
      idx === 0 ? 0 : 1,
      `aerial throw #${idx + 1} must hold a single non-overlapping comboPopup entry when combo >= 2`
    );
    for (let f = 0; f < 4; f++) { simNow += 16; tickRaf(simNow); }
  }
  const comboDrawn = getDrawnTexts();
  assert.equal(comboDrawn.includes('2x COMBO'), true, '2x aerial throw must render classic 2x COMBO popup');
  assert.equal(comboDrawn.includes('3x SUPER!'), true, '3x aerial throw must render classic 3x SUPER! popup');
  assert.equal(comboDrawn.includes('5x FEVER! ✦'), true, '5x aerial throw must render classic 5x FEVER! ✦ popup');
  // Fade out cleanly back to 0 combo popups
  for (let s = 0; s < 90; s++) { simNow += 20; tickRaf(simNow); }
  assert.equal(pet.getState().comboPopupCount, 0, 'comboPopups must fade out cleanly to 0');
  assert.equal((stageNode?.children || []).filter((c) => c.className === 'agy-pet-stack-popup').length, 0);
  assert.equal((stageNode?.children || []).filter((c) => c.className === 'agy-pet-stack-badge').length, 0);
  assert.equal(getArcCallCount(), 0);

  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v14 Bidirectional Converge Eat Recall: Big Slime and target mini-slime both run toward each other before pounce -> crush_eat -> burp', () => {
  const { windowObj, document, tickRaf, getArcCallCount, resetArcCallCount } = makeMockDom();
  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const pet = windowObj[KIT_NAMESPACE].pet;
  const stageNode = document.getElementById('agy-ui-kit-pet-stage');
  resetArcCallCount();

  let simNow = performance.now();
  for (let s = 0; s < 10; s++) { simNow += 16; tickRaf(simNow); }
  const bigStartX = pet.getState().x;
  const subStartX = bigStartX + 240 <= 580 ? bigStartX + 240 : Math.max(40, bigStartX - 240);
  const dirToSub = subStartX >= bigStartX ? 1 : -1;

  pet.spawnSubagent({ id: 'runner-1', label: 'verifier', theme: 'hydrogen', x: subStartX, status: 'working', startMs: simNow });
  for (let s = 0; s < 3; s++) { simNow += 16; tickRaf(simNow); }

  const beforeSubX = pet.listSubagents().find((s) => s.id === 'runner-1').x;
  assert.equal(pet.dismissSubagent('runner-1', { startMs: simNow }), true);
  assert.equal(pet.getState().eatRecall?.phase, 'converge', '240px apart dismissSubagent must enter bidirectional converge phase');

  const phases = [];
  let maxBigToward = 0;
  let maxSubToward = 0;
  for (let s = 0; s < 260 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) {
    const st = pet.getState();
    const ph = st.eatRecall?.phase;
    if (ph && phases[phases.length - 1] !== ph) phases.push(ph);
    if (ph === 'converge') {
      const subSnap = st.subagents.find((x) => x.id === 'runner-1');
      const bigDelta = (st.x - bigStartX) * dirToSub;
      if (bigDelta > maxBigToward) maxBigToward = bigDelta;
      if (subSnap) {
        const subDelta = (beforeSubX - subSnap.x) * dirToSub;
        if (subDelta > maxSubToward) maxSubToward = subDelta;
      }
    }
    simNow += 20;
    tickRaf(simNow);
  }

  assert.deepEqual(
    phases,
    ['converge', 'windup', 'pounce', 'crush_eat', 'burp'],
    'v16 bidirectional eat recall must traverse converge -> windup -> pounce -> crush_eat -> burp'
  );
  assert.ok(maxBigToward > 25, `Big Slime must actively hop toward mini-slime during converge (moved ${maxBigToward}px)`);
  assert.ok(maxSubToward > 35, `Mini-slime must eagerly hop toward Big Slime during converge (moved ${maxSubToward}px)`);
  assert.equal(pet.getState().subagentCount, 0);
  assert.equal(pet.getState().eatRecall, null);
  assert.equal(pet.getState().moduleKey, 'slime_idle');
  assert.equal((stageNode?.children || []).filter((c) => c.className === 'agy-pet-stack-popup').length, 0);
  assert.equal((stageNode?.children || []).filter((c) => c.className === 'agy-pet-subagent-canvas').length, 0);
  assert.equal(getArcCallCount(), 0);

  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v14 AGY Signals, Host Watcher & syncHostState Full Active-Task Subagent Lifecycle', () => {
  // 1. agy-signals parser coverage
  assert.equal(resolveModelTheme('gemini-4-hydrogen'), 'hydrogen');
  assert.equal(resolveModelTheme('gemini-3-flash'), 'hydrogen');
  assert.equal(resolveModelTheme('gemini-4-carbon-xhigh'), 'carbon');
  assert.equal(resolveModelTheme('gemini-4-neon-xhigh'), 'neon');
  assert.equal(resolveModelTheme('gemini-3-pro'), 'starlight');
  assert.equal(isMaxModelTier('gemini-4-neon-xhigh'), true);
  assert.equal(isMaxModelTier('Gemini 4 Neon (XHigh)'), true);
  assert.equal(isMaxModelTier('Hydrogen Extra High'), true);
  assert.equal(isMaxModelTier('gemini-4-hydrogen'), false);
  assert.deepEqual(parseModelSignal('gemini-4-carbon-xhigh'), {
    modelName: 'gemini-4-carbon-xhigh',
    theme: 'carbon',
    isMaxTier: true,
  });

  // 2. Mock ~/.gemini/antigravity/brain/ directory with swarm + non-swarm subagents
  const tmpBrain = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-kit-brain-'));
  try {
    const rootId = '11111111-2222-3333-4444-555555555555';
    const rootDir = path.join(tmpBrain, rootId);
    const logsDir = path.join(rootDir, '.system_generated', 'logs');
    const swarmDir = path.join(rootDir, '.system_generated', 'swarm');
    const subMetaDir = path.join(rootDir, '.system_generated', 'subagents');
    const msgDir = path.join(rootDir, '.system_generated', 'messages');
    fs.mkdirSync(logsDir, { recursive: true });
    fs.mkdirSync(swarmDir, { recursive: true });
    fs.mkdirSync(subMetaDir, { recursive: true });
    fs.mkdirSync(msgDir, { recursive: true });

    const nowMs = Date.now();
    fs.writeFileSync(
      path.join(logsDir, 'transcript.jsonl'),
      JSON.stringify({ type: 'PLANNER_RESPONSE', model: 'gemini-4-carbon-xhigh', status: 'DONE', created_at: new Date(nowMs - 2000).toISOString() }) + '\n',
      'utf8'
    );

    const writeMembers = (members) => {
      fs.writeFileSync(
        path.join(swarmDir, 'members.json'),
        JSON.stringify({ title: 'Test Swarm', members }, null, 2),
        'utf8'
      );
    };

    writeMembers({
      coordinator: { conversation_id: rootId, role: 'coordinator', applied_model: 'gemini-4-carbon-xhigh', wake_mode: 'working', killed: false },
      'old-worker': { conversation_id: 'conv-old-worker', role: 'worker', applied_model: 'gemini-4-hydrogen', wake_mode: 'mentions', killed: false },
      'stack-dev': { conversation_id: 'conv-stack-dev', role: 'worker', applied_model: 'gemini-4-neon', wake_mode: 'working', killed: false },
    });

    // Historical completed non-swarm subagent (must be detected as active === false)
    const oldSubId = 'sub-done-001';
    const oldSubLogs = path.join(tmpBrain, oldSubId, '.system_generated', 'logs');
    fs.mkdirSync(oldSubLogs, { recursive: true });
    fs.writeFileSync(
      path.join(subMetaDir, `${oldSubId}.json`),
      JSON.stringify({ conversationId: oldSubId, subagentDescriptor: { role: 'Old Researcher' }, state: 'SUBAGENT_STATE_IDLE' }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(oldSubLogs, 'transcript.jsonl'),
      JSON.stringify({ type: 'PLANNER_RESPONSE', model: 'gemini-4-hydrogen', status: 'DONE', created_at: new Date(nowMs - 8000).toISOString() }) + '\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(msgDir, 'delivery-1.json'),
      JSON.stringify({ sender: oldSubId, timestamp: new Date(nowMs - 5000).toISOString() }),
      'utf8'
    );

    // Verify watcher picks root conversation (not children!) & classifies active vs inactive accurately
    const snap1 = readAgyHostSnapshot({ brainDir: tmpBrain, nowMs });
    assert.equal(snap1.conversationId, rootId);
    assert.equal(snap1.modelName, 'gemini-4-carbon-xhigh');
    assert.equal(snap1.modelTheme, 'carbon');
    assert.equal(snap1.isMaxTier, true);
    const swStack1 = snap1.subagents.find((s) => s.id === 'conv-stack-dev');
    const swOld1 = snap1.subagents.find((s) => s.id === 'conv-old-worker');
    const nsOld1 = snap1.subagents.find((s) => s.id === oldSubId);
    assert.equal(swStack1?.active, true);
    assert.equal(swStack1?.label, 'stack-dev');
    assert.equal(swStack1?.theme, 'neon');
    assert.equal(swOld1?.active, false);
    assert.equal(nsOld1?.active, false);

    // 3. Feed snapshots into mounted pet engine via window.__agyUiKit.receiveHostState()
    const { windowObj, tickRaf } = makeMockDom();
    const payload = assemblePayload(ROOT_DIR);
    vm.runInNewContext(payload.expression, windowObj);
    const kit = windowObj[KIT_NAMESPACE];
    const pet = kit.pet;
    let simNow = performance.now();

    // Add a manual non-hostManaged subagent to prove syncHostState NEVER auto-eats user's manual slimes
    pet.spawnSubagent({ id: 'manual-keep', label: 'ManualBuddy', theme: 'starlight', x: 100, startMs: simNow });

    // Initial hydrate: spawns ONLY currently active 'stack-dev' (ignores 'old-worker' & 'sub-done-001'!), syncs carbon + star-ring
    kit.receiveHostState(snap1);
    assert.equal(pet.getState().slimeTheme, 'carbon', 'initial snapshot must sync main slime color to carbon');
    assert.equal(pet.getState().maxTierHalo, true, 'initial snapshot must activate maxTierHalo');
    const subsAfter1 = pet.listSubagents();
    assert.equal(subsAfter1.length, 2, 'initial hydrate must spawn ONLY active stack-dev + keep manual-keep');
    assert.ok(subsAfter1.some((s) => s.id === 'conv-stack-dev' && s.label === 'stack-dev' && s.theme === 'neon' && s.hostManaged === true));
    assert.ok(subsAfter1.some((s) => s.id === 'manual-keep' && s.hostManaged === false));

    // Step 2: New swarm worker 'verifier' becomes active -> splits out with M18 big_slime_split, name 'verifier', theme 'hydrogen'
    writeMembers({
      coordinator: { conversation_id: rootId, role: 'coordinator', applied_model: 'gemini-4-carbon-xhigh', wake_mode: 'working', killed: false },
      'old-worker': { conversation_id: 'conv-old-worker', role: 'worker', applied_model: 'gemini-4-hydrogen', wake_mode: 'mentions', killed: false },
      'stack-dev': { conversation_id: 'conv-stack-dev', role: 'worker', applied_model: 'gemini-4-neon', wake_mode: 'working', killed: false },
      verifier: { conversation_id: 'conv-verifier', role: 'worker', applied_model: 'gemini-4-hydrogen', wake_mode: 'working', killed: false },
    });
    const snap2 = readAgyHostSnapshot({ brainDir: tmpBrain, nowMs: nowMs + 1000 });
    kit.receiveHostState(snap2);
    assert.equal(pet.getState().moduleKey, 'big_slime_split', 'newly active host subagent must trigger M18 big_slime_split');
    for (let s = 0; s < 55; s++) { simNow += 20; tickRaf(simNow); }
    const subsAfter2 = pet.listSubagents();
    assert.equal(subsAfter2.length, 3);
    assert.ok(subsAfter2.some((s) => s.id === 'conv-verifier' && s.label === 'verifier' && s.theme === 'hydrogen' && s.visible === true));

    // Step 3: 'stack-dev' finishes and delivers (wake_mode: 'mentions') -> triggers bidirectional eat recall ONLY for 'stack-dev'!
    writeMembers({
      coordinator: { conversation_id: rootId, role: 'coordinator', applied_model: 'gemini-4-carbon-xhigh', wake_mode: 'working', killed: false },
      'old-worker': { conversation_id: 'conv-old-worker', role: 'worker', applied_model: 'gemini-4-hydrogen', wake_mode: 'mentions', killed: false },
      'stack-dev': { conversation_id: 'conv-stack-dev', role: 'worker', applied_model: 'gemini-4-neon', wake_mode: 'mentions', killed: false },
      verifier: { conversation_id: 'conv-verifier', role: 'worker', applied_model: 'gemini-4-hydrogen', wake_mode: 'working', killed: false },
    });
    const snap3 = readAgyHostSnapshot({ brainDir: tmpBrain, nowMs: nowMs + 2000 });
    kit.receiveHostState(snap3);
    assert.ok(pet.getState().eatRecall, 'transition active -> inactive must trigger bidirectional eat recall');
    assert.equal(pet.getState().eatRecall.currentId, 'conv-stack-dev');
    for (let s = 0; s < 260 && pet.getState().eatRecall; s++) { simNow += 25; tickRaf(simNow); }
    const subsAfter3 = pet.listSubagents();
    assert.equal(subsAfter3.length, 2, 'only completed stack-dev must be eaten; verifier & manual-keep must remain untouched');
    assert.equal(subsAfter3.some((s) => s.id === 'conv-stack-dev'), false);
    assert.equal(subsAfter3.some((s) => s.id === 'conv-verifier'), true);
    assert.equal(subsAfter3.some((s) => s.id === 'manual-keep'), true);

    // Step 4: 'stack-dev' re-wakes later (wake_mode: 'working') -> splits out AGAIN with exact name & neon theme!
    writeMembers({
      coordinator: { conversation_id: rootId, role: 'coordinator', applied_model: 'gemini-4-carbon-xhigh', wake_mode: 'working', killed: false },
      'old-worker': { conversation_id: 'conv-old-worker', role: 'worker', applied_model: 'gemini-4-hydrogen', wake_mode: 'mentions', killed: false },
      'stack-dev': { conversation_id: 'conv-stack-dev', role: 'worker', applied_model: 'gemini-4-neon', wake_mode: 'working', killed: false },
      verifier: { conversation_id: 'conv-verifier', role: 'worker', applied_model: 'gemini-4-hydrogen', wake_mode: 'working', killed: false },
    });
    const snap4 = readAgyHostSnapshot({ brainDir: tmpBrain, nowMs: nowMs + 3000 });
    kit.receiveHostState(snap4);
    assert.equal(pet.getState().moduleKey, 'big_slime_split', 're-woken subagent must split out of Big Slime again');
    for (let s = 0; s < 55; s++) { simNow += 20; tickRaf(simNow); }
    assert.ok(
      pet.listSubagents().some((s) => s.id === 'conv-stack-dev' && s.label === 'stack-dev' && s.theme === 'neon' && s.visible === true),
      're-woken stack-dev must reappear with exact name & model theme'
    );

    vm.runInNewContext(buildTeardownExpression(), windowObj);
  } finally {
    fs.rmSync(tmpBrain, { recursive: true, force: true });
  }
});

test('v15 Max-Tier +18% Nimble Speed Boost & Translucent Pixel Speed Afterimages (Zero Idle Spam)', () => {
  const { windowObj, tickRaf, getArcCallCount, resetArcCallCount } = makeMockDom();
  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const pet = windowObj[KIT_NAMESPACE].pet;
  resetArcCallCount();

  // Helper: run a clean 1.0s slime_hop patrol starting from default x=180
  const measureHopPatrol = (enableMaxTier) => {
    const dom = makeMockDom();
    vm.runInNewContext(payload.expression, dom.windowObj);
    const p = dom.windowObj[KIT_NAMESPACE].pet;
    let t = performance.now();
    p.setMaxTierHalo(enableMaxTier);
    // Warm up starRingAlpha -> 1 (or 0) while idle
    for (let s = 0; s < 30; s++) { t += 20; dom.tickRaf(t); }
    assert.equal(p.getState().afterimageCount, 0, `standing still in slime_idle must produce 0 afterimages (maxTier=${enableMaxTier})`);
    const startX = p.getState().x;
    p.setFacing('right');
    p.play('slime_hop', { manual: true, startMs: t });
    let maxAfterimages = 0;
    for (let s = 0; s < 63; s++) {
      t += 16; // 1.008s total
      dom.tickRaf(t);
      const c = p.getState().afterimageCount;
      if (c > maxAfterimages) maxAfterimages = c;
    }
    const dist = p.getState().x - startX;
    // Return to idle and verify trails decay cleanly back to 0 with zero idle regeneration
    p.play('slime_idle', { manual: true, startMs: t });
    for (let s = 0; s < 40; s++) { t += 20; dom.tickRaf(t); }
    assert.equal(p.getState().afterimageCount, 0, 'afterimages must decay cleanly to 0 once back in slime_idle');
    vm.runInNewContext(buildTeardownExpression(), dom.windowObj);
    return { dist, maxAfterimages };
  };

  const normalRun = measureHopPatrol(false);
  const maxTierRun = measureHopPatrol(true);
  const ratio = maxTierRun.dist / normalRun.dist;
  assert.ok(
    ratio >= 1.12 && ratio <= 1.24,
    `maxTierHalo must boost slime_hop patrol distance by ~18% (got ratio ${ratio.toFixed(3)}: ${maxTierRun.dist.toFixed(1)} / ${normalRun.dist.toFixed(1)})`
  );
  assert.equal(normalRun.maxAfterimages, 0, 'normal tier slime_hop must produce 0 afterimages');
  assert.ok(
    maxTierRun.maxAfterimages >= 2,
    `max-tier slime_hop must produce >= 2 translucent speed afterimages (got ${maxTierRun.maxAfterimages})`
  );

  // Verify speed afterimages also fire during bidirectional eatRecall converge & pounce!
  let simNow = performance.now();
  pet.setMaxTierHalo(true);
  for (let s = 0; s < 30; s++) { simNow += 20; tickRaf(simNow); }
  assert.equal(pet.getState().afterimageCount, 0, 'idle max-tier pet must start with 0 afterimages');
  const startBigX = pet.getState().x;
  const targetX = startBigX + 240 <= 580 ? startBigX + 240 : Math.max(40, startBigX - 240);
  pet.spawnSubagent({ id: 'speed-snack', label: 'Snack', theme: 'hydrogen', x: targetX, status: 'idle', startMs: simNow });
  pet.dismissSubagent('speed-snack', { startMs: simNow });

  let convergeMaxTrails = 0;
  let pounceMaxTrails = 0;
  for (let s = 0; s < 260 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); s++) {
    simNow += 20;
    tickRaf(simNow);
    const st = pet.getState();
    if (st.eatRecall?.phase === 'converge' && st.afterimageCount > convergeMaxTrails) {
      convergeMaxTrails = st.afterimageCount;
    }
    if (st.eatRecall?.phase === 'pounce' && st.afterimageCount > pounceMaxTrails) {
      pounceMaxTrails = st.afterimageCount;
    }
  }
  assert.ok(convergeMaxTrails >= 2, `max-tier eatRecall converge must produce >= 2 speed afterimages (got ${convergeMaxTrails})`);
  assert.ok(pounceMaxTrails >= 2, `max-tier eatRecall pounce must produce >= 2 speed afterimages (got ${pounceMaxTrails})`);
  // Settle in idle -> afterimages decay cleanly to 0
  for (let s = 0; s < 40; s++) { simNow += 20; tickRaf(simNow); }
  assert.equal(pet.getState().afterimageCount, 0, 'settled slime_idle after eatRecall must decay to 0 afterimages');
  assert.equal(getArcCallCount(), 0);

  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v15 Live-AGY Anti-Flicker & Anti-Vanish: constant canvas dimensions, static CSS filter, dual-composer left-pane anchor & transient null-gap hold', () => {
  const { windowObj, document, tickRaf } = makeMockDom();
  windowObj.innerWidth = 1728;
  windowObj.innerHeight = 1040;

  // Build real AGY 2.0 dual-composer DOM where RIGHT-hand subagent pane appears FIRST in DOM order!
  const rightPaneInput = document.createElement('div');
  rightPaneInput.setAttribute('contenteditable', 'true');
  rightPaneInput.setAttribute('role', 'combobox');
  rightPaneInput.setAttribute('aria-label', 'Message input');
  let showInputs = true;
  rightPaneInput.getBoundingClientRect = () =>
    showInputs ? { left: 910, top: 876, width: 734, height: 40, bottom: 916, right: 1644 } : { left: 0, top: 0, width: 0, height: 0, bottom: 0, right: 0 };

  const mainChatInput = document.createElement('div');
  mainChatInput.setAttribute('contenteditable', 'true');
  mainChatInput.setAttribute('role', 'combobox');
  mainChatInput.setAttribute('aria-label', 'Message input');
  mainChatInput.getBoundingClientRect = () =>
    showInputs ? { left: 282, top: 876, width: 577, height: 40, bottom: 916, right: 859 } : { left: 0, top: 0, width: 0, height: 0, bottom: 0, right: 0 };

  document.body.appendChild(rightPaneInput);
  document.body.appendChild(mainChatInput);

  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const pet = windowObj[KIT_NAMESPACE].pet;
  const stageEl = document.getElementById('agy-ui-kit-pet-stage');
  const petCanvas = document.getElementById('agy-ui-kit-pet-canvas');

  // 1. Dual-composer deterministic primary main-chat anchor (must pick left: 282px, width: 577px, NOT right pane 910px!)
  assert.equal(stageEl.style.left, '282px', 'must deterministically anchor to leftmost primary main-chat composer');
  assert.equal(stageEl.style.width, '577px', 'stage width must match primary main-chat composer (577px)');

  // 2. Transient 0x0 React re-render gap (< 900ms) must HOLD last valid composer rect without teleporting!
  showInputs = false;
  pet.setScale(84); // triggers syncStagePosition()
  assert.equal(stageEl.style.left, '282px', 'transient 0x0 anchor gap must hold stage left at 282px without teleporting');
  assert.equal(stageEl.style.width, '577px', 'transient 0x0 anchor gap must hold stage width at 577px');
  showInputs = true;

  // 3. Constant petCanvas.width & height + 100% static petCanvas.style.filter across idle -> max-tier hop (afterimages!) -> idle!
  let simNow = performance.now();
  pet.syncHostModel({ modelName: 'gemini-4-neon-xhigh', isMaxTier: true });
  for (let s = 0; s < 30; s++) { simNow += 20; tickRaf(simNow); }
  const constW = petCanvas.width;
  const constH = petCanvas.height;
  const constFilter = petCanvas.style.filter;
  assert.ok(constW > 200 && constH > 200, 'canvas dimensions must be initialized');

  pet.setFacing('right');
  pet.play('slime_hop', { manual: true, startMs: simNow });
  let sawTrails = false;
  for (let s = 0; s < 75; s++) {
    simNow += 16;
    tickRaf(simNow);
    if (pet.getState().afterimageCount >= 2) sawTrails = true;
    assert.equal(petCanvas.width, constW, `petCanvas.width must NEVER reallocate mid-motion (frame ${s})`);
    assert.equal(petCanvas.height, constH, `petCanvas.height must NEVER reallocate mid-motion (frame ${s})`);
    assert.equal(petCanvas.style.filter, constFilter, `petCanvas.style.filter must NEVER thrash mid-motion (frame ${s})`);
    assert.equal(pet.getState().wrapAlpha, 1, `patrol must stay 100% visible at frame ${s}`);
  }
  assert.equal(sawTrails, true, 'max-tier hop must generate >= 2 afterimages without resizing canvas');

  pet.play('slime_idle', { manual: true, startMs: simNow });
  for (let s = 0; s < 45; s++) {
    simNow += 20;
    tickRaf(simNow);
    assert.equal(petCanvas.width, constW, 'petCanvas.width must stay constant after trails fade to 0');
    assert.equal(petCanvas.height, constH, 'petCanvas.height must stay constant after trails fade to 0');
    assert.equal(petCanvas.style.filter, constFilter, 'petCanvas.style.filter must stay static in idle');
  }
  assert.equal(pet.getState().afterimageCount, 0);

  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v15.2 Pixel-Tight Hitboxes & Anti-Snap-Back Throw Physics (mid-flight guards + 75ms rolling velocity window)', () => {
  const { windowObj, document, tickRaf, setMockStopBtn, getArcCallCount, resetArcCallCount } = makeMockDom();
  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const kit = windowObj[KIT_NAMESPACE];
  const pet = kit.pet;
  const stageNode = document.getElementById('agy-ui-kit-pet-stage');
  const petCanvas = document.getElementById('agy-ui-kit-pet-canvas');
  const petHit = document.getElementById('agy-ui-kit-pet-hit');
  resetArcCallCount();

  let simNow = performance.now();
  pet.spawnSubagent({ id: 'hit-sub', label: 'HitMini', theme: 'hydrogen', x: 340, status: 'idle', startMs: simNow });
  for (let s = 0; s < 5; s++) { simNow += 16; tickRaf(simNow); }

  const subCanvas = (stageNode?.children || []).find(
    (c) => c.className === 'agy-pet-subagent-canvas' && c.getAttribute('data-subagent-id') === 'hit-sub'
  );
  const subHit = (stageNode?.children || []).find(
    (c) => c.className === 'agy-pet-subagent-hit' && c.getAttribute('data-subagent-id') === 'hit-sub'
  );

  // 1. Pixel-tight hitbox dimensions & non-blocking canvases
  assert.equal(petCanvas.style.pointerEvents, 'none', 'petCanvas must have pointer-events: none');
  assert.equal(subCanvas?.style?.pointerEvents, 'none', 'sub.canvas must have pointer-events: none');
  assert.ok(petHit, '#agy-ui-kit-pet-hit must exist');
  assert.equal(petHit.style.pointerEvents, 'auto', 'petHit must have pointer-events: auto');
  const mainHitW = parseInt(petHit.style.width, 10);
  const mainHitH = parseInt(petHit.style.height, 10);
  assert.ok(mainHitW > 40 && mainHitW <= 74, `Big Slime tight hitbox width must be <= 74px (got ${mainHitW})`);
  assert.ok(mainHitH > 35 && mainHitH <= 64, `Big Slime tight hitbox height must be <= 64px (got ${mainHitH})`);

  assert.ok(subHit, '.agy-pet-subagent-hit must exist');
  assert.equal(subHit.style.pointerEvents, 'auto', 'sub.hitEl must have pointer-events: auto');
  const subHitW = parseInt(subHit.style.width, 10);
  const subHitH = parseInt(subHit.style.height, 10);
  assert.ok(subHitW > 18 && subHitW <= 32, `Mini-slime tight hitbox width must be <= 32px (got ${subHitW})`);
  assert.ok(subHitH > 16 && subHitH <= 28, `Mini-slime tight hitbox height must be <= 28px (got ${subHitH})`);

  // 2. Mid-flight anti-snap-back guard: detectHostSignal + expired lockedUntil + incoming syncHostState active subagent NEVER snap y back to 0!
  kit.receiveHostState({ conversationId: 'conv-air', modelName: 'gemini-4-neon', isMaxTier: false, subagents: [] });
  pet.play('slime_pet', { durationMs: 80, startMs: simNow }); // armed lockedUntil timer that expires mid-flight
  pet.throwPet('up');
  for (let s = 0; s < 10; s++) { simNow += 16; tickRaf(simNow); }
  assert.equal(pet.getState().airPhase, 'flying');
  assert.ok(pet.getState().y < -40, `Big Slime must be high airborne (got y=${pet.getState().y})`);

  // Fire ALL 3 real-world mid-flight interrupts simultaneously!
  const fakeStop = document.createElement('button');
  fakeStop.setAttribute('aria-label', 'Stop');
  setMockStopBtn(fakeStop); // triggers detectHostSignal() -> 'working' after 800ms window
  kit.receiveHostState({
    conversationId: 'conv-air',
    modelName: 'gemini-4-neon',
    isMaxTier: false,
    subagents: [{ id: 'air-worker', label: 'air-worker', model: 'gemini-4-hydrogen', theme: 'hydrogen', active: true, kind: 'swarm' }],
  });
  // Advance >800ms clock (dt clamped to 0.05s so Big Slime stays mid-air!) to guarantee both lockedUntil expiry & detectHostSignal() fire!
  simNow += 850;
  tickRaf(simNow);
  assert.equal(pet.getState().airPhase, 'flying', 'mid-flight host signal & syncHostState must NOT abort flying state');
  assert.ok(pet.getState().y < -10, `mid-flight Big Slime must NEVER snap to y=0 (got y=${pet.getState().y})`);
  assert.equal(pet.getState().hostStatus, 'idle', 'detectHostSignal() must be skipped while airborne');
  assert.ok(pet.listSubagents().some((s) => s.id === 'air-worker'), 'incoming host subagent still spawns cleanly without snapping Big Slime');
  setMockStopBtn(null);

  // Settle cleanly to ground before testing rolling velocity window
  for (let s = 0; s < 150; s++) { simNow += 16; tickRaf(simNow); }
  assert.equal(pet.getState().y, 0);

  // 3. Smooth 75ms rolling velocity window: rightward drag + tiny -3px 8ms lift-off reverse twitch MUST still launch rightward!
  const t0 = 5000;
  const startPx = 10 + pet.getState().x;
  const startPy = 20 + 176 - 20;
  petHit.dispatchEvent('pointerdown', { button: 0, clientX: startPx, clientY: startPy, pointerId: 88, ts: t0 });
  windowObj.dispatchEvent('pointermove', { clientX: startPx + 18, clientY: startPy - 6, pointerId: 88, ts: t0 + 16 });
  windowObj.dispatchEvent('pointermove', { clientX: startPx + 36, clientY: startPy - 12, pointerId: 88, ts: t0 + 32 });
  windowObj.dispatchEvent('pointermove', { clientX: startPx + 54, clientY: startPy - 18, pointerId: 88, ts: t0 + 48 });
  // macOS trackpad 1-frame reverse lift-off micro-twitch (-3px in 8ms)!
  windowObj.dispatchEvent('pointermove', { clientX: startPx + 51, clientY: startPy - 18, pointerId: 88, ts: t0 + 56 });
  // Spurious pointercancel from a different pointerId must be ignored!
  windowObj.dispatchEvent('pointercancel', { pointerId: 999, ts: t0 + 57 });
  assert.equal(pet.getState().moduleKey, 'slime_drag', 'spurious pointercancel with mismatched pointerId must be ignored');
  windowObj.dispatchEvent('pointerup', { pointerId: 88, ts: t0 + 58 });

  const thrownSt = pet.getState();
  assert.equal(thrownSt.airPhase, 'flying', 'rightward drag with tiny lift-off twitch must launch cleanly');
  assert.ok(thrownSt.vx > 150, `75ms rolling window must reject -3px lift-off twitch & launch strongly rightward (got vx=${thrownSt.vx})`);
  assert.equal(thrownSt.throwDir, 'right', 'must classify throwDir as right (zero reverse snap-back!)');
  assert.equal(thrownSt.facing, 1);

  assert.equal(getArcCallCount(), 0);
  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v15.4 Daemon Health-Check Zero-Reinject & Auto-Recovery (no double-unwrap reset)', async () => {
  const daemon = new BridgeDaemon({
    rootDir: ROOT_DIR,
    watchFiles: false,
    logger: () => {},
  });
  assert.equal(daemon.pollIntervalMs, 1500, 'default daemon pollIntervalMs must be 1500ms');
  daemon.running = true;
  const payload = daemon.rebuildPayload();

  let injectCount = 0;
  let healthReturn = { alive: true, hash: payload.hash };
  const fakeEntry = {
    id: 'win-1',
    title: 'Antigravity',
    hash: payload.hash,
    conn: {
      closed: false,
      close() { this.closed = true; },
      async evaluate(expr, opts) {
        if (typeof expr === 'string' && expr.includes('agy-ui-kit-pet-stage') && expr.includes('alive:')) {
          return healthReturn;
        }
        if (typeof expr === 'string' && expr.includes('CREATE_PET_ENGINE')) {
          injectCount += 1;
          return undefined;
        }
        return undefined;
      },
    },
  };
  daemon.sessions.set('win-1', fakeEntry);

  // 1. Direct unwrapped shape (real CdpConnection.evaluate returnByValue: true return!)
  const h1 = await daemon.checkEntryHealth(fakeEntry);
  assert.deepEqual(h1, { alive: true, hash: payload.hash });

  // 2. Raw CDP envelope fallback also supported
  healthReturn = { result: { value: { alive: true, hash: payload.hash } } };
  const h2 = await daemon.checkEntryHealth(fakeEntry);
  assert.deepEqual(h2, { alive: true, hash: payload.hash });

  // 3. tick() with healthy unwrapped response MUST NOT re-inject (injectCount stays 0!)
  healthReturn = { alive: true, hash: payload.hash };
  const fakeDeps = {
    discoverPortFn: () => ({ port: 9222 }),
    listTargetsFn: async () => [{ id: 'win-1', title: 'Antigravity' }],
  };
  await daemon.tick(fakeDeps);
  await daemon.tick(fakeDeps);
  assert.equal(injectCount, 0, 'healthy window must NEVER be unmounted/re-injected on poll ticks');

  // 4. Unhealthy response ({ alive: false, hash: null }) triggers immediate auto-recovery!
  healthReturn = { alive: false, hash: null };
  await daemon.tick(fakeDeps);
  assert.equal(injectCount, 1, 'unmounted pet stage must auto-recover immediately');
  daemon.running = false;
});

test('v15.4 Centered New-Conversation 5-Level Card Anchoring & Continuous 220ms Transition Tracking', () => {
  const { windowObj, document, tickRaf } = makeMockDom();
  windowObj.innerWidth = 1440;
  windowObj.innerHeight = 970;

  // Decoy top navigation search input (< 72px) must be ignored!
  const topSearch = document.createElement('div');
  topSearch.setAttribute('contenteditable', 'true');
  topSearch.setAttribute('aria-label', 'Ask search');
  topSearch.getBoundingClientRect = () => ({ left: 420, top: 14, width: 420, height: 32, bottom: 46, right: 840 });
  document.body.appendChild(topSearch);

  // 5-level nested composer card representing AGY New Conversation centered screen (39% vh < 45%!)
  let mode = 'new_chat'; // 'new_chat' | 'bottom_chat' | 'empty'
  const card = document.createElement('div');
  card.style.borderRadius = '16px';
  card.style.border = '1px solid rgba(255,255,255,0.14)';
  card.getBoundingClientRect = () => {
    if (mode === 'new_chat') return { left: 340, top: 328, width: 760, height: 140, bottom: 468, right: 1100 };
    if (mode === 'bottom_chat') return { left: 422, top: 852, width: 595, height: 110, bottom: 962, right: 1017 };
    return { left: 0, top: 0, width: 0, height: 0, bottom: 0, right: 0 };
  };
  document.body.appendChild(card);

  let parent = card;
  for (let lvl = 4; lvl >= 1; lvl--) {
    const wrap = document.createElement('div');
    const padX = (5 - lvl) * 4;
    const padY = (5 - lvl) * 4;
    wrap.getBoundingClientRect = () => {
      const cr = card.getBoundingClientRect();
      if (cr.width === 0) return cr;
      return {
        left: cr.left + padX,
        top: cr.top + padY,
        width: cr.width - padX * 2,
        height: Math.max(40, cr.height - padY * 2),
        bottom: cr.top + padY + Math.max(40, cr.height - padY * 2),
        right: cr.right - padX,
      };
    };
    parent.appendChild(wrap);
    parent = wrap;
  }

  const input = document.createElement('div');
  input.setAttribute('contenteditable', 'true');
  input.setAttribute('aria-label', 'Ask anything');
  input.getBoundingClientRect = () => {
    if (mode === 'new_chat') return { left: 380, top: 340, width: 680, height: 40, bottom: 380, right: 1060 };
    if (mode === 'bottom_chat') return { left: 442, top: 864, width: 555, height: 36, bottom: 900, right: 997 };
    return { left: 0, top: 0, width: 0, height: 0, bottom: 0, right: 0 };
  };
  parent.appendChild(input);

  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const stageEl = document.getElementById('agy-ui-kit-pet-stage');

  // 1. Anchors directly onto the 5-level rounded New Conversation dialog card (even though bottom 380/970 = 39% < 45%)!
  assert.equal(stageEl.style.left, '340px', 'centered New Conversation card left must anchor to 340px');
  assert.equal(stageEl.style.top, '158px', 'centered New Conversation card top must anchor to 158px (328 - 176 + 6)');
  assert.equal(stageEl.style.width, '760px', 'centered New Conversation card width must anchor to 760px');

  // 2. Move composer to bottom chat WITHOUT firing window.resize -> stepFrame past 220ms auto-rebinds!
  mode = 'bottom_chat';
  let simNow = performance.now();
  for (let i = 0; i < 14; i++) {
    simNow += 20;
    tickRaf(simNow);
  }
  assert.equal(stageEl.style.left, '422px', 'must auto-rebind left to bottom chat composer (422px) without window.resize');
  assert.equal(stageEl.style.top, '682px', 'must auto-rebind top to 682px (852 - 176 + 6) without window.resize');
  assert.equal(stageEl.style.width, '595px', 'must auto-rebind width to 595px without window.resize');

  // 3. SPA route change immediately invalidates lastValidAnchorRect instead of holding stale rect!
  mode = 'empty';
  windowObj.location.href = 'vscode-file://vscode-app/chat/conv-2';
  simNow += 240;
  tickRaf(simNow);
  assert.equal(stageEl.style.width, '680px', 'SPA route change with no composer must release stale 595px hold to fallback immediately');

  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v15.4 Hot-Reload State Carry preserves pet x/facing/theme and teardown deletes carry key', () => {
  const { windowObj, document, tickRaf } = makeMockDom();
  windowObj.innerWidth = 1440;
  windowObj.innerHeight = 900;

  const composer = document.createElement('div');
  composer.setAttribute('data-testid', 'agent-input-box');
  composer.getBoundingClientRect = () => ({ left: 320, top: 760, width: 760, height: 80, bottom: 840, right: 1080 });
  document.body.appendChild(composer);

  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const pet1 = windowObj[KIT_NAMESPACE].pet;

  // Move Big Slime far right from default x=180 via pointer drag to x ~= 420
  const petHit = document.getElementById('agy-ui-kit-pet-hit');
  const t0 = performance.now();
  petHit.dispatchEvent('pointerdown', { button: 0, clientX: 10 + 180, clientY: 20 + 150, pointerId: 7, ts: t0 });
  windowObj.dispatchEvent('pointermove', { clientX: 10 + 420, clientY: 20 + 150, pointerId: 7, ts: t0 + 120 });
  windowObj.dispatchEvent('pointerup', { pointerId: 7, ts: t0 + 260 });
  let simNow = t0 + 280;
  for (let i = 0; i < 10; i++) { simNow += 20; tickRaf(simNow); }

  pet1.setFacing('left');
  pet1.syncHostModel({ modelName: 'gemini-4-neon-xhigh', isMaxTier: true });
  pet1.toggleModelStarlightColor();
  const before = pet1.getState();
  assert.ok(before.x > 360, `expected Big Slime moved near x=420 before hot-reload (got ${before.x})`);
  assert.equal(before.facing, -1);
  assert.equal(before.colorOverrideMode, 'starlight');
  assert.equal(before.slimeTheme, 'starlight');
  assert.equal(before.maxTierHalo, true);

  // Re-run assemblePayload (hot-reload!) -> MUST carry x, facing, slimeTheme, colorOverrideMode, maxTierHalo (NEVER reset to x=180!)
  vm.runInNewContext(payload.expression, windowObj);
  const pet2 = windowObj[KIT_NAMESPACE].pet;
  const after = pet2.getState();
  assert.ok(
    Math.abs(after.x - before.x) < 1,
    `hot-reload must carry state.x (${before.x}) instead of resetting to 180 (got ${after.x})`
  );
  assert.equal(after.facing, before.facing, 'hot-reload must preserve facing');
  assert.equal(after.slimeTheme, before.slimeTheme, 'hot-reload must preserve slimeTheme');
  assert.equal(after.colorOverrideMode, before.colorOverrideMode, 'hot-reload must preserve colorOverrideMode');
  assert.equal(after.maxTierHalo, true, 'hot-reload must preserve maxTierHalo');
  assert.equal(windowObj.__agyUiKitCarry, undefined, '__agyUiKitCarry must be consumed & deleted on mount');

  // Teardown must also cleanly delete any lingering __agyUiKitCarry
  windowObj.__agyUiKitCarry = { x: 420, ts: Date.now() };
  vm.runInNewContext(buildTeardownExpression(), windowObj);
  assert.equal(windowObj.__agyUiKitCarry, undefined, 'buildTeardownExpression() must delete window.__agyUiKitCarry');
});

test('v16 Multi-Window Conversation Isolation in BridgeDaemon & readDomConversationId', async () => {
  // 1. Strict pathname-only conversationId extraction (never leaks ?project= or side_question__ query UUIDs!)
  assert.equal(
    extractConversationIdFromUrl('vscode-file://vscode-app/c/conv-window-a?project=11111111-2222-3333-4444-555555555555'),
    'conv-window-a'
  );
  assert.equal(
    extractConversationIdFromUrl('vscode-file://vscode-app/?project=11111111-2222-3333-4444-555555555555&tab=side_question__aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'),
    ''
  );

  // 2. Two isolated conversations on disk: conv-window-a (worker-A active) & conv-window-b (worker-B active)
  const tmpBrain = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-v16-multiwin-'));
  try {
    const mkConv = (cid, workerId, workerName) => {
      const logs = path.join(tmpBrain, cid, '.system_generated', 'logs');
      const sw = path.join(tmpBrain, cid, '.system_generated', 'swarm');
      fs.mkdirSync(logs, { recursive: true });
      fs.mkdirSync(sw, { recursive: true });
      fs.writeFileSync(
        path.join(logs, 'transcript.jsonl'),
        JSON.stringify({ type: 'PLANNER_RESPONSE', model: 'gemini-4-neon', status: 'DONE', created_at: new Date().toISOString() }) + '\n'
      );
      fs.writeFileSync(
        path.join(sw, 'members.json'),
        JSON.stringify({
          members: {
            coordinator: { role: 'coordinator', conversation_id: cid, wake_mode: 'working' },
            [workerName]: {
              role: 'worker',
              conversation_id: workerId,
              applied_model: 'gemini-4-hydrogen',
              wake_mode: 'working',
              killed: false,
            },
          },
        })
      );
    };
    mkConv('conv-window-a', 'worker-A', 'stack-dev');
    mkConv('conv-window-b', 'worker-B', 'verifier');

    // Direct watcher check: allowFallbackLatest: false with empty activeConversationId returns ZERO subagents!
    const emptySnap = readAgyHostSnapshot({ brainDir: tmpBrain, activeConversationId: '', allowFallbackLatest: false });
    assert.equal(emptySnap.conversationId, '');
    assert.deepEqual(emptySnap.subagents, []);

    const daemon = new BridgeDaemon({ rootDir: ROOT_DIR, brainDir: tmpBrain, watchFiles: false, logger: () => {} });
    daemon.running = true;

    const makeWinEntry = (id, url) => {
      const pushed = [];
      return {
        id,
        title: id,
        mainFrameId: 'MAIN',
        contexts: new Map([[1, { frameId: 'MAIN', isDefault: true }]]),
        hash: 'abc',
        conversationId: extractConversationIdFromUrl(url),
        lastHostSnapshotJson: '',
        pushed,
        conn: {
          closed: false,
          close() { this.closed = true; },
          async evaluate(expr) {
            const m = typeof expr === 'string' ? expr.match(/receiveHostState\?\.\((.*)\);void 0$/) : null;
            if (m) pushed.push(JSON.parse(m[1]));
          },
        },
      };
    };

    const winA = makeWinEntry('win-A', 'vscode-file://vscode-app/c/conv-window-a');
    const winB = makeWinEntry('win-B', 'vscode-file://vscode-app/?project=11111111-2222-3333-4444-555555555555');
    daemon.sessions.set(winA.id, winA);
    daemon.sessions.set(winB.id, winB);

    await daemon.pollHostState();
    assert.equal(winA.pushed.length, 1);
    assert.equal(winA.pushed[0].conversationId, 'conv-window-a');
    assert.deepEqual(winA.pushed[0].subagents.map((s) => s.id), ['worker-A']);

    assert.equal(winB.pushed.length, 1);
    assert.equal(winB.pushed[0].conversationId, '');
    assert.deepEqual(winB.pushed[0].subagents, [], 'New Conversation window must NEVER borrow subagents from another window!');

    // Switching winB to conv-window-b must ONLY update winB — winA stays completely untouched!
    await daemon.handleBindingCall(
      winB,
      JSON.stringify({ id: 1, action: 'set-active-conversation', payload: { conversationId: 'conv-window-b' } }),
      1
    );
    assert.equal(winB.conversationId, 'conv-window-b');
    assert.equal(winA.conversationId, 'conv-window-a', 'winB switch must NEVER overwrite winA conversationId');
    assert.equal(winA.pushed.length, 1, 'winB switch must NOT trigger spurious push on winA');
    assert.equal(winB.pushed.length, 2);
    assert.equal(winB.pushed[1].conversationId, 'conv-window-b');
    assert.deepEqual(winB.pushed[1].subagents.map((s) => s.id), ['worker-B']);

    // Switching winB to empty "" (New Conversation) clears winB to [] while keeping winA on conv-window-a!
    await daemon.handleBindingCall(
      winB,
      JSON.stringify({ id: 2, action: 'set-active-conversation', payload: { conversationId: '' } }),
      1
    );
    assert.equal(winB.conversationId, '');
    assert.deepEqual(winB.pushed[2].subagents, []);
    assert.equal(winA.conversationId, 'conv-window-a');
    daemon.running = false;
  } finally {
    fs.rmSync(tmpBrain, { recursive: true, force: true });
  }

  // 3. Runtime readDomConversationId sends "" (NOT ?project= or side_question__ UUID!) on New Conversation page
  const { windowObj } = makeMockDom();
  const sentRpc = [];
  windowObj.__agyUiKitBridge = (raw) => sentRpc.push(JSON.parse(raw));
  windowObj.location = {
    pathname: '/',
    href: 'vscode-file://vscode-app/?project=11111111-2222-3333-4444-555555555555&tab=side_question__aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  };
  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const convMsgs = sentRpc.filter((m) => m.action === 'set-active-conversation');
  assert.equal(convMsgs.length, 1, 'runtime must report empty conversationId "" on New Conversation page');
  assert.equal(convMsgs[0].payload.conversationId, '', 'must NEVER extract ?project= or side_question__ UUID as conversationId');
  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v16 Silent Re-Hydration on Conversation Switch vs Intra-Conversation Split & Eat-Recall', () => {
  const { windowObj, tickRaf } = makeMockDom();
  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const pet = windowObj[KIT_NAMESPACE].pet;

  let simNow = performance.now();
  // Manual user subagent must stay untouched across all host conversation switches!
  pet.spawnSubagent({ id: 'manual-keep', label: 'Manual', theme: 'starlight', status: 'idle', hostManaged: false, startMs: simNow });

  // 1. Initial hydration on conv-A: silent spawn of worker-A (no split burst, no eatRecall)
  pet.syncHostState({
    conversationId: 'conv-A',
    modelName: 'gemini-4-neon',
    subagents: [{ id: 'worker-A', label: 'worker-A', theme: 'hydrogen', active: true }],
  });
  assert.equal(pet.getState().hostConversationId, 'conv-A');
  assert.equal(pet.getState().eatRecall, null);
  assert.notEqual(pet.getState().moduleKey, 'big_slime_split');
  assert.deepEqual([...pet.listSubagents().map((s) => s.id)].sort(), ['manual-keep', 'worker-A']);

  // 2. Intra-conversation new worker in SAME conv-A -> MUST fire real splitBabySlime!
  pet.syncHostState({
    conversationId: 'conv-A',
    modelName: 'gemini-4-neon',
    subagents: [
      { id: 'worker-A', label: 'worker-A', theme: 'hydrogen', active: true },
      { id: 'worker-A2', label: 'worker-A2', theme: 'carbon', active: true },
    ],
  });
  assert.equal(pet.getState().moduleKey, 'big_slime_split', 'intra-conversation new active worker must fire real split animation');
  for (let i = 0; i < 60; i++) { simNow += 25; tickRaf(simNow); }

  // 3. Switch to conv-B -> SILENT RE-HYDRATION (ZERO eatRecall, ZERO big_slime_split!)
  pet.syncHostState({
    conversationId: 'conv-B',
    modelName: 'gemini-4-hydrogen',
    subagents: [{ id: 'worker-B', label: 'worker-B', theme: 'neon', active: true }],
  });
  assert.equal(pet.getState().hostConversationId, 'conv-B');
  assert.equal(pet.getState().eatRecall, null, 'conversation switch conv-A -> conv-B must NEVER trigger false eatRecall');
  assert.notEqual(pet.getState().moduleKey, 'big_slime_split', 'conversation switch must NEVER trigger false split');
  assert.deepEqual([...pet.listSubagents().map((s) => s.id)].sort(), ['manual-keep', 'worker-B']);

  // 4. Switch to "" (New Conversation) -> SILENT RE-HYDRATION (removes worker-B silently, keeps manual-keep!)
  pet.syncHostState({
    conversationId: '',
    modelName: '',
    subagents: [],
  });
  assert.equal(pet.getState().hostConversationId, '');
  assert.equal(pet.getState().eatRecall, null, 'switching to New Conversation must NEVER trigger false eatRecall');
  assert.deepEqual([...pet.listSubagents().map((s) => s.id)], ['manual-keep']);

  // 5. Switch to conv-C with worker-C active, then worker-C finishes in SAME conv-C -> MUST trigger real eatRecall!
  pet.syncHostState({
    conversationId: 'conv-C',
    subagents: [{ id: 'worker-C', label: 'worker-C', theme: 'hydrogen', active: true }],
  });
  assert.equal(pet.getState().eatRecall, null);
  pet.syncHostState({
    conversationId: 'conv-C',
    subagents: [{ id: 'worker-C', label: 'worker-C', theme: 'hydrogen', active: false }],
  });
  assert.ok(pet.getState().eatRecall, 'intra-conversation active -> inactive must trigger real eatRecall');
  assert.equal(pet.getState().eatRecall.currentId, 'worker-C');

  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v16 5-Beat Natural Eat-Recall (converge -> windup -> pounce -> crush_eat -> burp) & Wide Belly-Melt', () => {
  const { windowObj, tickRaf, getArcCallCount } = makeMockDom();
  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const pet = windowObj[KIT_NAMESPACE].pet;

  let simNow = performance.now();
  const bigX = pet.getState().x;
  const subX = bigX + 220 < 600 ? bigX + 220 : bigX - 220;
  pet.spawnSubagent({ id: 'snack-5b', label: 'Snack5', theme: 'hydrogen', x: subX, status: 'idle', startMs: simNow });
  for (let i = 0; i < 6; i++) { simNow += 16; tickRaf(simNow); }

  assert.equal(pet.dismissSubagent('snack-5b', { startMs: simNow }), true);
  const phases = [];
  let windupMaxScaleX = 1;
  let windupMinScaleY = 1;
  let pounceEarlyNonShock = false;
  let pounceLateShock = false;
  let pounceStartTs = -1;
  let maxBellyMeltScaleX = 1;
  let minBellyMeltScaleY = 1;

  for (let i = 0; i < 320 && (pet.getState().subagentCount > 0 || pet.getState().eatRecall); i++) {
    const st = pet.getState();
    const ph = st.eatRecall?.phase;
    if (ph && phases[phases.length - 1] !== ph) {
      phases.push(ph);
      if (ph === 'pounce') pounceStartTs = simNow;
    }
    const sub = st.subagents.find((s) => s.id === 'snack-5b');
    if (ph === 'windup') {
      if (st.duoTransforms.scaleX > windupMaxScaleX) windupMaxScaleX = st.duoTransforms.scaleX;
      if (st.duoTransforms.scaleY < windupMinScaleY) windupMinScaleY = st.duoTransforms.scaleY;
    } else if (ph === 'pounce' && sub) {
      const pEl = (simNow - pounceStartTs) / 1000;
      if (pEl < 0.14 && sub.moduleKey !== 'slime_shock') pounceEarlyNonShock = true;
      if (pEl > 0.21 && sub.moduleKey === 'slime_shock') pounceLateShock = true;
    } else if (ph === 'crush_eat' && sub) {
      if (sub.eatScaleX > maxBellyMeltScaleX) maxBellyMeltScaleX = sub.eatScaleX;
      if (sub.eatScaleY < minBellyMeltScaleY) minBellyMeltScaleY = sub.eatScaleY;
    }
    simNow += 16;
    tickRaf(simNow);
  }

  assert.deepEqual(phases, ['converge', 'windup', 'pounce', 'crush_eat', 'burp'], 'must execute all 5 eat-recall beats in order');
  assert.ok(windupMaxScaleX >= 1.14 && windupMinScaleY <= 0.86, `windup must perform juicy crouch-squish (got ${windupMaxScaleX} / ${windupMinScaleY})`);
  assert.equal(pounceEarlyNonShock, true, 'mini-slime must NOT shock prematurely at start of pounce');
  assert.equal(pounceLateShock, true, 'mini-slime must flash startled M07 during final 45% of pounce');
  assert.ok(maxBellyMeltScaleX >= 1.15, `crush_eat Beat 2 must melt mini-slime WIDE (eatScaleX > 1, got ${maxBellyMeltScaleX})`);
  assert.ok(minBellyMeltScaleY <= 0.25, `crush_eat Beat 2 must flatten mini-slime into belly (eatScaleY -> 0, got ${minBellyMeltScaleY})`);
  assert.equal(pet.getState().subagentCount, 0);
  assert.equal(pet.getState().eatRecall, null);
  assert.equal(getArcCallCount(), 0);
  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v16 60fps Cross-Module Blend, Transform Smoother, 3x Retina DPR & Anti-Welcome-Heading Anchor', () => {
  const { windowObj, document, tickRaf, getArcCallCount } = makeMockDom();
  windowObj.innerWidth = 1440;
  windowObj.innerHeight = 970;
  windowObj.devicePixelRatio = 3;

  // Transparent welcome wrapper containing a "What would you like to build?" heading above the rounded composer card!
  const welcomeWrap = document.createElement('div');
  welcomeWrap.getBoundingClientRect = () => ({ left: 340, top: 220, width: 760, height: 220, bottom: 440, right: 1100 });
  document.body.appendChild(welcomeWrap);

  const composerCard = document.createElement('div');
  composerCard.style.borderRadius = '16px';
  composerCard.style.border = '1px solid rgba(255,255,255,0.16)';
  composerCard.getBoundingClientRect = () => ({ left: 340, top: 328, width: 760, height: 112, bottom: 440, right: 1100 });
  welcomeWrap.appendChild(composerCard);

  const input = document.createElement('div');
  input.setAttribute('contenteditable', 'true');
  input.setAttribute('aria-label', 'Ask anything');
  input.getBoundingClientRect = () => ({ left: 360, top: 340, width: 720, height: 40, bottom: 380, right: 1080 });
  composerCard.appendChild(input);

  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const pet = windowObj[KIT_NAMESPACE].pet;
  const stageEl = document.getElementById('agy-ui-kit-pet-stage');
  const petCanvas = document.getElementById('agy-ui-kit-pet-canvas');

  // 1. Must anchor to composerCard (top: 328 -> 158px), NEVER climbing into welcomeWrap (top: 220 -> 50px)!
  assert.equal(stageEl.style.top, '158px', 'must lock onto rounded composer card, NOT transparent welcome heading wrapper');
  assert.equal(stageEl.style.width, '760px');

  // 2. 3x Retina DPR canvas backing resolution
  let simNow = performance.now();
  for (let i = 0; i < 4; i++) { simNow += 16; tickRaf(simNow); }
  const cssW = parseInt(petCanvas.style.width, 10);
  assert.equal(petCanvas.width, cssW * 3, 'dpr=3 must render 3x Retina physical pixels');

  // 3. Cross-module 75ms zero-dip blend on BOTH Big Slime and Mini-Slime + critically-damped transform smoother
  pet.play('slime_hop', { manual: true, startMs: simNow });
  simNow += 16; tickRaf(simNow);
  pet.play('slime_idle', { manual: true, startMs: simNow });
  simNow += 16; tickRaf(simNow);
  assert.equal(pet.getState().crossFadeActive, true, 'Big Slime switching slime_hop -> slime_idle must activate 75ms cross-module blend');
  simNow += 85; tickRaf(simNow);
  assert.equal(pet.getState().crossFadeActive, false, 'cross-module blend must finish cleanly after 75ms');

  pet.spawnSubagent({ id: 'blend-sub', label: 'Smooth', x: 300, status: 'working', startMs: simNow });
  simNow += 16; tickRaf(simNow);
  pet.updateSubagent('blend-sub', { status: 'idle' });
  simNow += 16; tickRaf(simNow);
  const subMid = pet.listSubagents().find((s) => s.id === 'blend-sub');
  assert.equal(subMid.crossFadeActive, true, 'Mini-Slime switching slime_hop -> slime_idle must activate cross-module blend');
  assert.ok(Number.isFinite(subMid.smoothScaleX) && subMid.smoothScaleX > 0.5 && subMid.smoothScaleX < 1.5);

  assert.equal(getArcCallCount(), 0);
  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v2.2 Production Right-Click = Left-Click (Zero Special Menu), Test Menu Parity & Lively Active Default', () => {
  // 1. Manifests & defaults check: v2.2.0, calmMode: false, enableTestMenu: false
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  const pluginManifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'plugin.json'), 'utf8'));
  const defaults = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'config', 'defaults.json'), 'utf8'));
  assert.equal(pkg.version, '2.2.0', 'package.json version must be 2.2.0');
  assert.equal(pluginManifest.version, '2.2.0', 'plugin.json version must be 2.2.0');
  assert.equal(defaults.pet.calmMode, false, 'production default calmMode must be false (lively)');
  assert.equal(defaults.pet.enableTestMenu, false, 'production default enableTestMenu must be false');

  const { windowObj, document, tickRaf, getArcCallCount } = makeMockDom();
  const payload = assemblePayload(ROOT_DIR);
  const ctx = vm.createContext(windowObj);
  vm.runInContext(payload.expression, ctx);
  const pet = windowObj[KIT_NAMESPACE].pet;
  const stageNode = document.getElementById('agy-ui-kit-pet-stage');
  const petHit = document.getElementById('agy-ui-kit-pet-hit');

  const collectTexts = (node) => {
    const out = [];
    if (node.textContent) out.push(node.textContent);
    for (const c of node.children || []) out.push(...collectTexts(c));
    return out;
  };

  let simNow = performance.now();
  pet.spawnSubagent({ id: 'rc-mini', label: 'MiniRC', theme: 'hydrogen', x: 340, status: 'idle', startMs: simNow });
  for (let i = 0; i < 4; i++) { simNow += 16; tickRaf(simNow); }
  const subHit = (stageNode?.children || []).find(
    (c) => c.className === 'agy-pet-subagent-hit' && c.getAttribute('data-subagent-id') === 'rc-mini'
  );
  assert.ok(subHit, 'subagent hitbox must exist');

  // 2. Production mode (enableTestMenu === false): ZERO special menus on main OR subagent contextmenu!
  assert.equal(pet.getState().enableTestMenu, false);
  assert.equal(pet.getState().calmMode, false);
  assert.equal(petHit.title.includes('右键菜单') || petHit.title.includes('测试菜单'), false, 'production main tooltip must not mention right-click menu');
  assert.equal(subHit.title.includes('右键菜单') || subHit.title.includes('右键互动'), false, 'production subagent tooltip must not mention right-click menu');

  petHit.dispatchEvent('contextmenu', { preventDefault() {}, clientX: 240, clientY: 320 });
  assert.equal(document.getElementById('agy-ui-kit-pet-menu'), null, 'production contextmenu on Big Slime must NOT open any menu');
  subHit.dispatchEvent('contextmenu', { preventDefault() {}, stopPropagation() {}, clientX: 340, clientY: 320 });
  assert.equal(document.getElementById('agy-ui-kit-pet-menu'), null, 'production contextmenu on Mini-Slime must NOT open any menu');

  // 3. Production right-click (button: 2) acts identically to left-click:
  // 3a. Single right-click pets Big Slime -> slime_pet
  const startPx = 10 + pet.getState().x;
  const startPy = 20 + 176 - 20;
  petHit.dispatchEvent('pointerdown', { button: 2, clientX: startPx, clientY: startPy, pointerId: 31, ts: 2000 });
  windowObj.dispatchEvent('pointerup', { button: 2, pointerId: 31, ts: 2060 });
  assert.equal(pet.getState().moduleKey, 'slime_pet', 'production single right-click must pet Big Slime');

  // 3b. Double right-click within 340ms toggles Starlight <-> Model color!
  pet.syncHostModel({ modelName: 'gemini-4-neon', isMaxTier: false });
  assert.equal(pet.getState().colorOverrideMode, 'model');
  petHit.dispatchEvent('pointerdown', { button: 2, clientX: startPx, clientY: startPy, pointerId: 32, ts: 3000 });
  windowObj.dispatchEvent('pointerup', { button: 2, pointerId: 32, ts: 3040 });
  petHit.dispatchEvent('pointerdown', { button: 2, clientX: startPx, clientY: startPy, pointerId: 33, ts: 3180 });
  windowObj.dispatchEvent('pointerup', { button: 2, pointerId: 33, ts: 3220 });
  assert.equal(pet.getState().colorOverrideMode, 'starlight', 'production double right-click must toggle Starlight <-> Model color');
  assert.equal(pet.getState().slimeTheme, 'starlight');

  // 3c. Right-drag (button: 2) lifts & throws Big Slime identically to left-drag!
  petHit.dispatchEvent('pointerdown', { button: 2, clientX: startPx, clientY: startPy, pointerId: 34, ts: 4000 });
  windowObj.dispatchEvent('pointermove', { clientX: startPx + 24, clientY: startPy - 18, pointerId: 34, ts: 4016 });
  windowObj.dispatchEvent('pointermove', { clientX: startPx + 52, clientY: startPy - 36, pointerId: 34, ts: 4032 });
  assert.equal(pet.getState().moduleKey, 'slime_drag', 'production right-drag must lift Big Slime');
  windowObj.dispatchEvent('pointerup', { button: 2, pointerId: 34, ts: 4048 });
  assert.equal(pet.getState().airPhase, 'flying', 'production right-drag release must throw Big Slime');
  for (let i = 0; i < 140; i++) { simNow += 16; tickRaf(simNow); }

  // 3d. Mini-slime right-click pets & right-drag lifts/throws cleanly!
  const subStartPx = 10 + 340;
  const subStartPy = 20 + 176 - 14;
  subHit.dispatchEvent('pointerdown', { button: 2, clientX: subStartPx, clientY: subStartPy, pointerId: 41, ts: 6000 });
  windowObj.dispatchEvent('pointerup', { button: 2, pointerId: 41, ts: 6050 });
  assert.equal(
    pet.listSubagents().find((s) => s.id === 'rc-mini')?.moduleKey,
    'slime_pet',
    'production single right-click on Mini-Slime must pet it'
  );
  subHit.dispatchEvent('pointerdown', { button: 2, clientX: subStartPx, clientY: subStartPy, pointerId: 42, ts: 6500 });
  windowObj.dispatchEvent('pointermove', { clientX: subStartPx - 28, clientY: subStartPy - 24, pointerId: 42, ts: 6516 });
  windowObj.dispatchEvent('pointermove', { clientX: subStartPx - 58, clientY: subStartPy - 44, pointerId: 42, ts: 6532 });
  assert.equal(
    pet.listSubagents().find((s) => s.id === 'rc-mini')?.moduleKey,
    'slime_drag',
    'production right-drag on Mini-Slime must lift it'
  );
  windowObj.dispatchEvent('pointerup', { button: 2, pointerId: 42, ts: 6548 });
  assert.equal(
    pet.listSubagents().find((s) => s.id === 'rc-mini')?.moduleKey,
    'slime_bounce',
    'production right-drag release on Mini-Slime must throw it cleanly'
  );

  // 4. Test mode (enableTestMenu === true): opens FULL main test menu AND FULL subagent test menu, and ignores button: 2 drag!
  pet.update({ pet: { enableTestMenu: true } });
  assert.equal(pet.getState().enableTestMenu, true);

  petHit.dispatchEvent('contextmenu', { preventDefault() {}, clientX: 240, clientY: 320 });
  const devMenu = document.getElementById('agy-ui-kit-pet-menu');
  assert.ok(devMenu, 'test mode contextmenu on Big Slime must open full test menu');
  const devTexts = collectTexts(devMenu);
  for (const visible of ['分裂子代理', '叠叠乐 +1', '大压小', '拆散叠叠乐', 'M19', '彩蛋']) {
    assert.equal(devTexts.some((t) => t.includes(visible)), true, `test mode main menu must include "${visible}"`);
  }
  devMenu.remove();

  subHit.dispatchEvent('contextmenu', { preventDefault() {}, stopPropagation() {}, clientX: 340, clientY: 320 });
  const subMenu = document.getElementById('agy-ui-kit-pet-menu');
  assert.ok(subMenu, 'test mode contextmenu on Mini-Slime must open full subagent menu');
  const subMenuTexts = collectTexts(subMenu);
  for (const visible of ['工作中', '叠到大史莱姆头上', '让大史莱姆压扁我', '大压小吃掉回收']) {
    assert.equal(subMenuTexts.some((t) => t.includes(visible)), true, `test mode subagent menu must include "${visible}"`);
  }
  subMenu.remove();

  // In test mode, right button pointerdown must NOT hijack drag/pet
  pet.play('slime_idle', { manual: false, startMs: simNow });
  petHit.dispatchEvent('pointerdown', { button: 2, clientX: startPx, clientY: startPy, pointerId: 51, ts: 8000 });
  windowObj.dispatchEvent('pointerup', { button: 2, pointerId: 51, ts: 8050 });
  assert.equal(pet.getState().moduleKey, 'slime_idle', 'test mode button: 2 pointerdown must NOT trigger left-click pet');

  // 5. Lively default (calmMode: false) autonomous idle roll naturally triggers BOTH random Big+Mini duo AND random 36 Easter Eggs!
  pet.update({ pet: { enableTestMenu: false, calmMode: false } });
  // Settle subagent onto ground first
  for (let i = 0; i < 120; i++) { simNow += 16; tickRaf(simNow); }
  pet.play('slime_idle', { manual: false, startMs: simNow });

  // Advance VM Date.now() past nextWanderAt (still well below idleSleepSec 90s) and roll 0.15 (< 0.28) -> autonomous duo!
  vm.runInContext('const __baseDateNow = Date.now(); Date.now = () => __baseDateNow + 25000; Math.random = () => 0.15;', ctx);
  simNow += 20;
  tickRaf(simNow);
  assert.ok(pet.getState().duoInteraction, 'lively default with subagent and roll=0.15 must randomly trigger Big+Mini duo');

  // Step duo to natural completion, then advance Date.now() past nextWanderAt (50s < 90s idleSleepSec) & roll 0.40 -> random Easter Egg!
  for (let i = 0; i < 360 && pet.getState().duoInteraction; i++) { simNow += 25; tickRaf(simNow); }
  assert.equal(pet.getState().duoInteraction, null);
  pet.play('slime_idle', { manual: false, startMs: simNow });
  vm.runInContext('Date.now = () => __baseDateNow + 50000; Math.random = () => 0.40;', ctx);
  simNow += 20;
  tickRaf(simNow);
  assert.ok(
    pet.getState().moduleKey.startsWith('egg_'),
    `lively default roll=0.40 must randomly trigger one of the 36 Easter Eggs (got ${pet.getState().moduleKey})`
  );

  assert.equal(getArcCallCount(), 0);
  vm.runInContext(buildTeardownExpression(), ctx);
});

test('v16.1 Live AGY Host Signal Transitions (enableTestMenu: false) never crash stepFrame loop', () => {
  const { windowObj, document, tickRaf } = makeMockDom();
  let hostStop = false;
  let hostThinking = false;
  const origQuerySelector = document.querySelector;
  document.querySelector = (sel) => {
    if (typeof sel === 'string' && sel.includes('Stop') && hostStop) return { tagName: 'BUTTON' };
    if (typeof sel === 'string' && sel.includes('Thinking') && hostThinking) return { tagName: 'DIV' };
    return origQuerySelector ? origQuerySelector(sel) : null;
  };

  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const pet = windowObj[KIT_NAMESPACE].pet;
  assert.equal(pet.getState().enableTestMenu, false);

  let simNow = Math.max(1000, performance.now() + 900);
  // 1. Transition idle -> thinking while enableTestMenu === false
  hostStop = true;
  hostThinking = true;
  simNow += 900;
  tickRaf(simNow);
  assert.equal(pet.getState().hostStatus, 'thinking');
  assert.equal(pet.getState().moduleKey, 'slime_melt');

  // 2. Transition thinking -> working while enableTestMenu === false
  hostThinking = false;
  simNow += 900;
  tickRaf(simNow);
  assert.equal(pet.getState().hostStatus, 'working');
  assert.equal(pet.getState().moduleKey, 'slime_idle');

  // 3. Transition working -> idle while enableTestMenu === false (never throws ReferenceError in stepFrame!)
  hostStop = false;
  simNow += 900;
  tickRaf(simNow);
  assert.equal(pet.getState().hostStatus, 'idle');
  assert.ok(['slime_pet', 'slime_idle'].includes(pet.getState().moduleKey));

  // Ensure petCanvas actually painted and scaled
  const petCanvas = document.getElementById('agy-ui-kit-pet-canvas');
  assert.ok(petCanvas.width > 300, 'petCanvas must resize & paint normally during hostStatus transitions');

  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v2.1 Anti-Vanish: stepFrame exception recovery, detached stage self-heal, & runtime.getHealth()', () => {
  const { windowObj, document, tickRaf } = makeMockDom();
  let throwOnce = false;
  const origQuerySelector = document.querySelector;
  document.querySelector = (sel) => {
    if (throwOnce) {
      throwOnce = false;
      throw new Error('simulated transient host DOM mutation crash');
    }
    return origQuerySelector ? origQuerySelector(sel) : null;
  };

  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const kit = windowObj[KIT_NAMESPACE];
  const pet = kit.pet;

  let simNow = Math.max(1000, performance.now() + 100);
  tickRaf(simNow);
  const rcBefore = pet.getState().renderCount;
  assert.ok(rcBefore >= 1, 'initial frame must paint');
  assert.equal(pet.getState().rafActive, true);

  // 1. Throw mid-stepFrame -> rAF loop MUST survive, increment stepErrorCount, and paint on next frame!
  throwOnce = true;
  simNow += 950; // triggers detectHostSignal() -> document.querySelector -> throws once
  assert.doesNotThrow(() => tickRaf(simNow));
  assert.equal(pet.getState().stepErrorCount, 1, 'exception must be caught and counted');
  assert.equal(pet.getState().rafActive, true, 'rAF MUST stay scheduled after transient exception');

  simNow += 32;
  tickRaf(simNow);
  assert.ok(pet.getState().renderCount > rcBefore, 'pet must immediately resume painting on the next frame');

  // 2. Host DOM detaches stageEl and hides it -> next stepFrame MUST self-heal and re-attach!
  const stage = document.getElementById('agy-ui-kit-pet-stage');
  assert.ok(stage);
  stage.style.display = 'none';
  stage.remove();
  assert.equal(document.getElementById('agy-ui-kit-pet-stage'), null);

  simNow += 32;
  tickRaf(simNow);
  const healedStage = document.getElementById('agy-ui-kit-pet-stage');
  assert.ok(healedStage, 'detached stageEl must self-heal back into document.body');
  assert.equal(healedStage.style.display, 'block', 'hidden stageEl display must be restored');

  // 3. runtime.getHealth() accurately reports live health
  const health = kit.getHealth();
  assert.equal(health.alive, true);
  assert.equal(health.hash, payload.hash);
  assert.equal(health.rafActive, true);
  assert.equal(health.stageConnected, true);
  assert.ok(health.renderCount > rcBefore);

  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v2.1 Anti-Vanish: off-screen drawer composer rejection, viewport clamp, & minimized 0x0 window guard', () => {
  const { windowObj, document, tickRaf } = makeMockDom();
  windowObj.innerWidth = 1440;
  windowObj.innerHeight = 900;

  // Off-screen left slide drawer with data-testid="agent-input-box" (left = -960!)
  const offscreenDrawer = document.createElement('div');
  offscreenDrawer.setAttribute('data-testid', 'agent-input-box');
  offscreenDrawer.getBoundingClientRect = () => ({ left: -960, top: 810, width: 600, height: 80, right: -360, bottom: 890 });
  document.body.appendChild(offscreenDrawer);

  // Off-screen right tab
  const rightOffscreen = document.createElement('div');
  rightOffscreen.setAttribute('data-testid', 'agent-input-box');
  rightOffscreen.getBoundingClientRect = () => ({ left: 1600, top: 810, width: 600, height: 80, right: 2200, bottom: 890 });
  document.body.appendChild(rightOffscreen);

  // Real visible composer
  const realComposer = document.createElement('div');
  realComposer.setAttribute('data-testid', 'agent-input-box');
  realComposer.style.border = '1px solid rgba(255,255,255,0.16)';
  realComposer.getBoundingClientRect = () => ({ left: 420, top: 790, width: 600, height: 90, right: 1020, bottom: 880 });
  document.body.appendChild(realComposer);

  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const pet = windowObj[KIT_NAMESPACE].pet;

  let simNow = Math.max(1000, performance.now() + 100);
  tickRaf(simNow);
  const stage = document.getElementById('agy-ui-kit-pet-stage');
  assert.equal(stage.style.left, '420px', 'off-screen left/right composers must NEVER hijack pet stage');
  const savedLeft = stage.style.left;
  const savedX = pet.getState().x;

  // Minimize Electron window (0x0 viewport) -> syncStagePosition must preserve coordinates!
  windowObj.innerWidth = 0;
  windowObj.innerHeight = 0;
  windowObj.dispatchEvent('resize', {});
  simNow += 300;
  tickRaf(simNow);
  assert.equal(stage.style.left, savedLeft, 'minimized 0x0 viewport must NOT corrupt stageEl.style.left');
  assert.ok(Number.isFinite(pet.getState().x) && pet.getState().x > 0, 'pet x must remain finite & positive while minimized');
  assert.equal(pet.getState().x, savedX);

  // Restore viewport -> pet stays cleanly visible inside viewport
  windowObj.innerWidth = 1440;
  windowObj.innerHeight = 900;
  windowObj.dispatchEvent('resize', {});
  simNow += 300;
  tickRaf(simNow);
  assert.equal(stage.style.left, '420px');

  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v2.1 Anti-Vanish: idle Easter egg falls back to main atlas cleanly when eggsImg has not loaded yet', () => {
  const { windowObj, document, tickRaf, getPetCanvasOps } = makeMockDom();
  let pendingEggImg = null;
  let imgCount = 0;
  windowObj.Image = class StagedMockImage {
    set src(v) {
      this._src = v;
      imgCount += 1;
      if (imgCount === 1) {
        // Main atlas loads immediately
        if (typeof this.onload === 'function') this.onload();
      } else {
        // Eggs atlas stays pending to simulate delayed decode or transient failure
        pendingEggImg = this;
      }
    }
  };

  const payload = assemblePayload(ROOT_DIR);
  vm.runInNewContext(payload.expression, windowObj);
  const pet = windowObj[KIT_NAMESPACE].pet;

  assert.equal(pet.getState().atlasReady, true);
  assert.equal(pet.getState().eggsReady, false);

  // Activate idle-sleep Easter egg while eggsReady is false -> MUST still render fallback slime, NOT blank!
  pet.play('egg_slime_blanket');
  let simNow = Math.max(1000, performance.now() + 100);
  tickRaf(simNow);
  assert.ok(pet.getState().renderCount >= 1, 'fallback render must paint when eggsReady === false');
  assert.ok(getPetCanvasOps().includes('drawImage'), 'petCanvas must draw fallback sprite instead of going blank');

  // Once eggsImg finishes loading, eggsReady flips true seamlessly
  assert.ok(pendingEggImg);
  pendingEggImg.onload();
  simNow += 32;
  tickRaf(simNow);
  assert.equal(pet.getState().eggsReady, true);
  assert.ok(pet.getState().renderCount >= 2);

  vm.runInNewContext(buildTeardownExpression(), windowObj);
});

test('v2.1 Sidecar Resilience: concurrent injectIntoEntry mutex & unresponsive zombie session drop', async () => {
  const daemon = new BridgeDaemon({ rootDir: ROOT_DIR, watchFiles: false, logger: () => {} });
  daemon.running = true;
  const payload = daemon.rebuildPayload();

  // 1. Concurrent injectIntoEntry calls must serialize & coalesce (only 1 Runtime.evaluate!)
  let evalCount = 0;
  let releaseEval;
  const gate = new Promise((resolve) => { releaseEval = resolve; });
  const entry = {
    id: 'win-mutex',
    title: 'Antigravity',
    hash: null,
    injecting: null,
    failCount: 0,
    conversationId: '',
    lastHostSnapshotJson: '',
    conn: {
      closed: false,
      close() { this.closed = true; },
      async evaluate(expr) {
        if (typeof expr === 'string' && expr.includes('CREATE_PET_ENGINE')) {
          evalCount += 1;
          await gate;
          return { ok: true };
        }
        if (typeof expr === 'string' && expr.includes('agy-ui-kit-pet-stage') && expr.includes('alive:')) {
          return { alive: true, hash: payload.hash };
        }
        return undefined;
      },
    },
  };
  daemon.sessions.set(entry.id, entry);

  const p1 = daemon.injectIntoEntry(entry, false);
  const p2 = daemon.injectIntoEntry(entry, false);
  const p3 = daemon.injectIntoEntry(entry, true);
  releaseEval();
  await Promise.all([p1, p2, p3]);
  assert.equal(evalCount, 1, 'concurrent injections for identical healthy hash must coalesce into a single evaluate');

  // 2. Repeated unresponsive inject timeouts drop zombie session so next tick reconnects cleanly!
  const zombie = {
    id: 'win-zombie',
    title: 'Antigravity',
    hash: null,
    injecting: null,
    failCount: 0,
    conversationId: '',
    lastHostSnapshotJson: '',
    conn: {
      closed: false,
      close() { this.closed = true; },
      async evaluate() {
        throw new Error('CDP call timed out: Runtime.evaluate');
      },
    },
  };
  daemon.sessions.set(zombie.id, zombie);

  await daemon.injectIntoEntry(zombie, true);
  assert.equal(zombie.failCount, 1);
  assert.equal(daemon.sessions.has(zombie.id), true, 'single transient error keeps session for one retry');

  await daemon.injectIntoEntry(zombie, true);
  assert.equal(zombie.conn.closed, true, '2nd consecutive inject failure must close zombie CDP connection');
  assert.equal(daemon.sessions.has(zombie.id), false, 'zombie session must be evicted so next tick reconnects');

  daemon.running = false;
});
