// Clean-room browser runtime factory for AGY UI Kit.
// Executed inside an IIFE by lib/bundler.mjs; must return `({ meta, cssText }) => ({ mount, update, unmount, ... })`.
// Security rules: zero innerHTML, zero eval, full cleanup on unmount.

return function createRuntime({
  meta,
  cssText,
  petAtlas = null,
  eggsAtlas = null,
  createPetEngine = null,
  agySignals = null,
}) {
  let activeConfig = { ...(meta.config || {}) };
  let abortCtl = null;
  let observer = null;
  let domSignalTimer = null;
  let pillEl = null;
  let petEngine = null;
  let reqSeq = 1;
  const pendingRpc = new Map();

  const parseModelSignal =
    agySignals && typeof agySignals.parseModelSignal === 'function'
      ? agySignals.parseModelSignal
      : (raw) => {
          const s = String(raw || '').trim();
          const theme = /hydrogen|flash/i.test(s)
            ? 'hydrogen'
            : /carbon/i.test(s)
              ? 'carbon'
              : /neon/i.test(s)
                ? 'neon'
                : 'starlight';
          const isMaxTier =
            /\b(xhigh|x-high|extra[\s_-]*high|ultra|max|highest|extreme)\b/i.test(s) || /-xhigh\b/i.test(s);
          return { modelName: s, theme, isMaxTier };
        };

  let lastDomModelKey = '';
  let domModelSignal = null; // { modelName, theme, isMaxTier, changedAtMs }
  let lastSidecarModelName = '';
  let lastReportedConvId = null;
  let lastSidecarSnapshot = null;

  // ── 1. Reusable DOM & React Bridge Helpers ───────────────────────────────

  /**
   * Reads the React internal Fiber node attached to a DOM element (if present).
   * Useful for inspecting props/callbacks when bridging native React menus.
   */
  function findReactFiber(el) {
    if (!el || typeof el !== 'object') return null;
    for (const key of Object.keys(el)) {
      if (key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')) {
        return el[key];
      }
    }
    return null;
  }

  /**
   * Dispatches a synthetic pointer/click sequence on a native host element
   * so custom UI controls can delegate actions back to stock Antigravity handlers.
   */
  function triggerNativeClick(el) {
    if (!el || typeof el.dispatchEvent !== 'function') return false;
    const opts = { bubbles: true, cancelable: true, view: window };
    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
    }
    el.dispatchEvent(new MouseEvent('click', opts));
    return true;
  }

  /**
   * Debounced MutationObserver helper for reacting when host portals/menus mount.
   */
  function watchHostMutations(callback, debounceMs = 120) {
    if (typeof MutationObserver !== 'function' || !document.body) return null;
    let timer = null;
    const mo = new MutationObserver(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        try { callback(); } catch {}
      }, debounceMs);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return {
      disconnect() {
        if (timer) clearTimeout(timer);
        mo.disconnect();
      },
    };
  }

  // ── 2. Sidecar Bidirectional RPC Bridge ──────────────────────────────────

  function sendToSidecar(action, payload = {}, timeoutMs = 3000) {
    const binding = window[meta.binding];
    if (typeof binding !== 'function') {
      return Promise.resolve({ ok: false, reason: 'sidecar-not-attached' });
    }
    const id = reqSeq++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingRpc.delete(id);
        resolve({ ok: false, reason: 'timeout' });
      }, timeoutMs);
      pendingRpc.set(id, { resolve, timer });
      try {
        binding(JSON.stringify({ id, action, payload }));
      } catch (err) {
        clearTimeout(timer);
        pendingRpc.delete(id);
        resolve({ ok: false, reason: String(err?.message || err) });
      }
    });
  }

  function handleSidecarReply(msg) {
    if (!msg || typeof msg.id !== 'number') return;
    const slot = pendingRpc.get(msg.id);
    if (!slot) return;
    clearTimeout(slot.timer);
    pendingRpc.delete(msg.id);
    slot.resolve(msg.result);
  }

  // ── 3. Stylesheet & Status Pill Lifecycle ────────────────────────────────

  function ensureStyleTag(text) {
    let styleEl = document.getElementById(meta.styleId);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = meta.styleId;
      (document.head || document.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = text;
  }

  function applyConfigAttributes(cfg) {
    const root = document.documentElement;
    if (!root) return;
    root.setAttribute(meta.attr, `${meta.version}:${meta.hash}`);
    if (cfg.accentColor && /^#[0-9a-fA-F]{3,8}$/.test(String(cfg.accentColor))) {
      root.style.setProperty('--agy-kit-accent', String(cfg.accentColor));
    }
    if (cfg.compactDensity) {
      root.setAttribute('data-agy-ui-kit-compact', '1');
    } else {
      root.removeAttribute('data-agy-ui-kit-compact');
    }
  }

  function renderStatusPill(cfg) {
    if (!cfg.showStatusPill) {
      if (pillEl) {
        pillEl.remove();
        pillEl = null;
      }
      return;
    }
    if (!document.body) return;
    if (!pillEl) {
      pillEl = document.createElement('button');
      pillEl.id = 'agy-ui-kit-pill';
      pillEl.type = 'button';
      pillEl.title = 'AGY UI Kit active (click to toggle compact density or ping Sidecar)';

      const dot = document.createElement('span');
      dot.className = 'agy-kit-dot';
      const label = document.createElement('span');
      label.className = 'agy-kit-label';
      label.textContent = `UI Kit ${meta.version}`;

      pillEl.append(dot, label);
      pillEl.addEventListener(
        'click',
        async () => {
          const nextCompact = !activeConfig.compactDensity;
          activeConfig = { ...activeConfig, compactDensity: nextCompact };
          applyConfigAttributes(activeConfig);
          const reply = await sendToSidecar('save-config', { compactDensity: nextCompact });
          label.textContent = reply?.ok
            ? `UI Kit · ${nextCompact ? 'Compact' : 'Standard'}`
            : `UI Kit · Local (${nextCompact ? 'Compact' : 'Standard'})`;
        },
        { signal: abortCtl?.signal }
      );
      document.body.appendChild(pillEl);
    }
  }

  // ── 3b. Read-Only AGY DOM Model/Tier & ConversationId Observer ───────────

  function readDomModelSignal() {
    if (typeof document === 'undefined') return null;
    try {
      const texts = [];
      const addElText = (el) => {
        if (!el) return;
        const t = String(el.textContent || el.getAttribute?.('aria-label') || '').trim();
        if (t && t.length <= 96) texts.push(t);
      };

      const inputBox =
        document.querySelector('[data-testid="agent-input-box"]') ||
        document.querySelector('form textarea') ||
        document.querySelector('[contenteditable="true"][role="textbox"]');
      let container = inputBox;
      for (let i = 0; i < 4 && container && container.parentElement; i++) {
        container = container.parentElement;
      }

      const scopes = container ? [container, document] : [document];
      for (const scope of scopes) {
        if (typeof scope.querySelectorAll !== 'function') continue;
        const nodes = scope.querySelectorAll(
          '[data-testid*="model" i], [data-testid*="tier" i], [data-testid*="effort" i], [aria-label*="model" i], [aria-label*="effort" i], button[role="combobox"], button'
        );
        for (const el of nodes) {
          const t = String(el.textContent || el.getAttribute?.('aria-label') || '').trim();
          if (!t || t.length > 96) continue;
          if (/hydrogen|carbon|neon|flash|gemini|claude|opus|sonnet|gpt|xhigh|x-high|extra\s*high|ultra|max|effort/i.test(t)) {
            addElText(el);
          }
        }
        if (texts.length > 0) break;
      }
      if (!texts.length) return null;

      const joined = [...new Set(texts)].join(' ');
      const parsed = parseModelSignal(joined);
      if (parsed.theme === 'starlight' && !parsed.isMaxTier && !/gemini|claude|gpt|model/i.test(joined)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function readDomConversationId() {
    try {
      let pathname = '';
      if (typeof window?.location?.pathname === 'string' && window.location.pathname) {
        pathname = window.location.pathname;
      } else if (typeof window?.location?.href === 'string' && window.location.href) {
        try {
          pathname = new URL(window.location.href).pathname || '';
        } catch {
          pathname = window.location.href.split(/[?#]/)[0] || '';
        }
      }
      const pathMatch = pathname.match(/\/c\/([a-zA-Z0-9._-]{6,128})/);
      if (pathMatch && pathMatch[1] && !pathMatch[1].includes('..')) return pathMatch[1];
      if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        const node = document.querySelector('[data-conversation-id]');
        const attrVal = node && typeof node.getAttribute === 'function' ? node.getAttribute('data-conversation-id') : '';
        if (attrVal && /^[a-zA-Z0-9._-]{6,128}$/.test(attrVal) && !attrVal.includes('..')) return attrVal;
      }
    } catch {}
    return '';
  }

  function pollDomHostSignals() {
    try {
      if (typeof document !== 'undefined') {
        if (!document.getElementById(meta.styleId)) {
          ensureStyleTag(cssText);
        }
        if (document.documentElement && !document.documentElement.getAttribute(meta.attr)) {
          applyConfigAttributes(activeConfig);
        }
      }
    } catch {}
    const convId = readDomConversationId();
    if (convId !== lastReportedConvId) {
      lastReportedConvId = convId;
      void sendToSidecar('set-active-conversation', { conversationId: convId });
    }
    const sig = readDomModelSignal();
    if (sig) {
      const key = `${sig.modelName}|${sig.theme}|${sig.isMaxTier ? 1 : 0}`;
      if (key !== lastDomModelKey) {
        lastDomModelKey = key;
        domModelSignal = { ...sig, changedAtMs: Date.now() };
        if (petEngine && typeof petEngine.syncHostModel === 'function') {
          petEngine.syncHostModel({
            modelName: sig.modelName,
            tier: sig.isMaxTier ? 'xhigh' : '',
            isMaxTier: sig.isMaxTier,
          });
        }
      }
    }
  }

  function receiveHostState(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    lastSidecarSnapshot = snapshot;
    const scModel = String(snapshot.modelName || '').trim();
    const sidecarModelChanged = Boolean(scModel && scModel !== lastSidecarModelName);
    if (scModel) lastSidecarModelName = scModel;

    // Prefer fresh DOM model dropdown selection when user just switched model before next turn writes transcript.jsonl
    const domIsFresh = Boolean(
      domModelSignal &&
      !sidecarModelChanged &&
      Date.now() - domModelSignal.changedAtMs < 45000
    );
    const merged = domIsFresh
      ? {
          ...snapshot,
          modelName: domModelSignal.modelName || snapshot.modelName,
          modelTheme: domModelSignal.theme || snapshot.modelTheme,
          isMaxTier: domModelSignal.isMaxTier,
        }
      : snapshot;

    if (petEngine && typeof petEngine.syncHostState === 'function') {
      petEngine.syncHostState(merged);
    } else if (petEngine && typeof petEngine.syncHostModel === 'function') {
      petEngine.syncHostModel({
        modelName: merged.modelName,
        isMaxTier: merged.isMaxTier,
      });
    }
  }

  // ── 4. Public Idempotent API ─────────────────────────────────────────────

  const helpers = {
    findReactFiber,
    triggerNativeClick,
    watchHostMutations,
    sendToSidecar,
  };

  if (typeof createPetEngine === 'function' && petAtlas && petAtlas.meta && petAtlas.dataUri) {
    petEngine = createPetEngine({
      meta,
      atlasMeta: petAtlas.meta,
      atlasDataUri: petAtlas.dataUri,
      eggsAtlas,
      agySignals,
      config: activeConfig,
      helpers,
    });
  }

  function mount() {
    abortCtl = new AbortController();
    applyConfigAttributes(activeConfig);
    ensureStyleTag(cssText);
    const mountBodyUi = () => {
      if (!document.body) return;
      renderStatusPill(activeConfig);
      if (petEngine && activeConfig.pet?.enabled !== false) {
        petEngine.mount();
      }
    };
    if (document.body) {
      mountBodyUi();
    } else if (typeof document.addEventListener === 'function') {
      document.addEventListener('DOMContentLoaded', mountBodyUi, { once: true, signal: abortCtl.signal });
    }

    pollDomHostSignals();
    if (typeof setInterval === 'function') {
      domSignalTimer = setInterval(pollDomHostSignals, 650);
    }

    // Optional example observer hook: extend here when building custom overlays.
    if (activeConfig.enableMenuHelper) {
      observer = watchHostMutations(() => {
        // Place custom DOM/portal enhancement hooks here.
      });
    }
  }

  function update(nextConfig = {}) {
    activeConfig = { ...activeConfig, ...nextConfig };
    applyConfigAttributes(activeConfig);
    renderStatusPill(activeConfig);
    if (petEngine) {
      petEngine.update(activeConfig);
    }
  }

  function unmount() {
    if (domSignalTimer && typeof clearInterval === 'function') {
      clearInterval(domSignalTimer);
      domSignalTimer = null;
    }
    lastReportedConvId = null;
    if (petEngine) {
      petEngine.unmount();
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (abortCtl) {
      abortCtl.abort();
      abortCtl = null;
    }
    for (const [, slot] of pendingRpc.entries()) {
      clearTimeout(slot.timer);
      slot.resolve({ ok: false, reason: 'unmounted' });
    }
    pendingRpc.clear();
    if (pillEl) {
      pillEl.remove();
      pillEl = null;
    }
    const styleEl = document.getElementById(meta.styleId);
    if (styleEl) styleEl.remove();
    const root = document.documentElement;
    if (root) {
      root.removeAttribute(meta.attr);
      root.removeAttribute('data-agy-ui-kit-compact');
      root.style.removeProperty('--agy-kit-accent');
    }
  }

  function getHealth() {
    const stage = typeof document !== 'undefined' ? document.getElementById('agy-ui-kit-pet-stage') : null;
    const canvas = typeof document !== 'undefined' ? document.getElementById('agy-ui-kit-pet-canvas') : null;
    const ps = petEngine && typeof petEngine.getState === 'function' ? petEngine.getState() : null;
    const petEnabled = activeConfig.pet?.enabled !== false;
    const hidden = Boolean(typeof document !== 'undefined' && document.hidden);
    const now = Date.now();
    let stageVisible = Boolean(stage);
    if (stage && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      try {
        const cs = window.getComputedStyle(stage);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || String(cs.opacity) === '0')) {
          stageVisible = false;
        }
      } catch {}
    }
    const stageConnected = Boolean(stage && (typeof stage.isConnected === 'boolean' ? stage.isConnected : Boolean(stage.parentNode)));
    const canvasConnected = Boolean(canvas && (typeof canvas.isConnected === 'boolean' ? canvas.isConnected : Boolean(canvas.parentNode)));
    const mountAt = Number(ps?.mountAt || 0);
    const lastHeartbeatAt = Number(ps?.lastHeartbeatAt || 0);
    const renderCount = Number(ps?.renderCount || 0);
    const rafActive = Boolean(ps?.rafActive);
    const canvasWidth = Number(canvas?.width || 0);
    const canvasHeight = Number(canvas?.height || 0);
    const focused =
      typeof document !== 'undefined' && typeof document.hasFocus === 'function'
        ? Boolean(document.hasFocus())
        : true;
    const inBootGrace = mountAt > 0 && now - mountAt < 3500;
    const heartbeatFresh =
      hidden ||
      inBootGrace ||
      (!focused && rafActive) ||
      (rafActive && lastHeartbeatAt > 0 && now - lastHeartbeatAt < 6000);
    const canvasPainted = hidden || inBootGrace || (renderCount > 0 && canvasWidth > 0 && canvasHeight > 0);
    const alive = petEnabled
      ? Boolean(stageConnected && canvasConnected && stageVisible && ps?.mounted && rafActive && heartbeatFresh && canvasPainted)
      : true;
    return {
      alive,
      hash: meta.hash,
      version: meta.version,
      hidden,
      focused,
      rafActive,
      stageConnected,
      canvasConnected,
      stageVisible,
      renderCount,
      canvasWidth,
      canvasHeight,
      lastHeartbeatAt,
      heartbeatAgeMs: lastHeartbeatAt > 0 ? Math.max(0, now - lastHeartbeatAt) : -1,
    };
  }

  return {
    meta,
    mount,
    update,
    unmount,
    getHealth,
    pet: petEngine,
    receiveBridgeReply: handleSidecarReply,
    receiveHostState,
    helpers,
  };
};
