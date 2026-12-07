import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const KIT_NAMESPACE = '__agyUiKit';
export const KIT_STYLE_ID = 'agy-ui-kit-style';
export const KIT_ATTR = 'data-agy-ui-kit';
export const KIT_BINDING = '__agyUiKitBridge';

export function readProjectConfig(rootDir) {
  const defaultsPath = path.join(rootDir, 'config', 'defaults.json');
  const localPath = path.join(rootDir, 'config', 'local.json');
  let base = {};
  try {
    base = JSON.parse(fs.readFileSync(defaultsPath, 'utf8'));
  } catch {}
  let override = {};
  try {
    if (fs.existsSync(localPath)) {
      override = JSON.parse(fs.readFileSync(localPath, 'utf8'));
    }
  } catch {}
  return {
    ...base,
    ...override,
    pet: { ...(base.pet || {}), ...(override.pet || {}) },
  };
}

export function assemblePayload(rootDir, configOverride = null) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const baseCfg = readProjectConfig(rootDir);
  const config = configOverride
    ? {
        ...baseCfg,
        ...configOverride,
        pet: { ...(baseCfg.pet || {}), ...(configOverride.pet || {}) },
      }
    : baseCfg;

  const themeCss = fs.existsSync(path.join(rootDir, 'ui', 'theme.css'))
    ? fs.readFileSync(path.join(rootDir, 'ui', 'theme.css'), 'utf8')
    : '';
  const customCss = fs.existsSync(path.join(rootDir, 'ui', 'custom.css'))
    ? fs.readFileSync(path.join(rootDir, 'ui', 'custom.css'), 'utf8')
    : '';
  const runtimeSrc = fs.readFileSync(path.join(rootDir, 'ui', 'runtime.js'), 'utf8');
  const petEnginePath = path.join(rootDir, 'ui', 'pet-engine.js');
  const petAtlasPath = path.join(rootDir, 'ui', 'pet-atlas.js');
  const petEggsAtlasPath = path.join(rootDir, 'ui', 'pet-eggs-atlas.js');
  const agySignalsPath = path.join(rootDir, 'lib', 'agy-signals.mjs');
  const petEngineSrc = fs.existsSync(petEnginePath) ? fs.readFileSync(petEnginePath, 'utf8') : '';
  const petAtlasRaw = fs.existsSync(petAtlasPath) ? fs.readFileSync(petAtlasPath, 'utf8') : '';
  const petEggsAtlasRaw = fs.existsSync(petEggsAtlasPath) ? fs.readFileSync(petEggsAtlasPath, 'utf8') : '';
  const agySignalsRaw = fs.existsSync(agySignalsPath) ? fs.readFileSync(agySignalsPath, 'utf8') : '';

  // Strip ESM exports cleanly when embedding into browser IIFE
  const petAtlasIifeBody = petAtlasRaw
    ? `${petAtlasRaw.replace(/\bexport\s+const\s+/g, 'const ')}\nreturn { meta: PET_ATLAS_META, dataUri: PET_ATLAS_DATA_URI };`
    : 'return null;';
  const petEggsAtlasIifeBody = petEggsAtlasRaw
    ? `${petEggsAtlasRaw.replace(/\bexport\s+const\s+/g, 'const ')}\nreturn { meta: PET_EGGS_META, dataUri: PET_EGGS_DATA_URI };`
    : 'return null;';
  const agySignalsIifeBody = agySignalsRaw
    ? `${agySignalsRaw.replace(/\bexport\s+function\s+/g, 'function ')}\nreturn { resolveModelTheme, isMaxModelTier, parseModelSignal };`
    : 'return null;';

  const combinedCss = [themeCss.trim(), customCss.trim()].filter(Boolean).join('\n\n');
  const hash = crypto
    .createHash('sha256')
    .update(combinedCss)
    .update('\0')
    .update(runtimeSrc)
    .update('\0')
    .update(petEngineSrc)
    .update('\0')
    .update(petAtlasRaw)
    .update('\0')
    .update(petEggsAtlasRaw)
    .update('\0')
    .update(agySignalsRaw)
    .update('\0')
    .update(JSON.stringify(config))
    .digest('hex')
    .slice(0, 12);

  const meta = {
    version: pkg.version || '2.1.0',
    hash,
    styleId: KIT_STYLE_ID,
    attr: KIT_ATTR,
    binding: KIT_BINDING,
    config,
  };

  // Idempotent browser expression: safe to re-run on hot-reload or page refresh.
  const expression = `(() => {
  const META = ${JSON.stringify(meta)};
  const CSS_TEXT = ${JSON.stringify(combinedCss)};
  const NS = ${JSON.stringify(KIT_NAMESPACE)};
  try {
    if (window[NS] && typeof window[NS].unmount === 'function') {
      try {
        const st = typeof window[NS].pet?.getState === 'function' ? window[NS].pet.getState() : null;
        if (st) {
          window.__agyUiKitCarry = {
            x: st.x,
            facing: st.facing,
            form: st.form,
            slimeTheme: st.slimeTheme,
            colorOverrideMode: st.colorOverrideMode,
            maxTierHalo: st.maxTierHalo,
            ts: Date.now(),
          };
        }
      } catch {}
      window[NS].unmount();
    }
  } catch {}
  const PET_ATLAS = (() => {
${petAtlasIifeBody}
  })();
  const PET_EGGS_ATLAS = (() => {
${petEggsAtlasIifeBody}
  })();
  const AGY_SIGNALS = (() => {
${agySignalsIifeBody}
  })();
  const CREATE_PET_ENGINE = ${petEngineSrc ? `(() => {\n${petEngineSrc}\n  })()` : 'null'};
  const runtimeFactory = (() => {
${runtimeSrc}
  })();
  if (typeof runtimeFactory !== 'function') {
    throw new Error('ui/runtime.js must return an initializer function');
  }
  const instance = runtimeFactory({
    meta: META,
    cssText: CSS_TEXT,
    petAtlas: PET_ATLAS,
    eggsAtlas: PET_EGGS_ATLAS,
    createPetEngine: CREATE_PET_ENGINE,
    agySignals: AGY_SIGNALS,
  });
  window[NS] = instance;
  if (instance && typeof instance.mount === 'function') {
    instance.mount();
  }
  return { ok: true, version: META.version, hash: META.hash, hasPet: Boolean(instance?.pet) };
})();`;

  return {
    version: meta.version,
    hash,
    bytes: Buffer.byteLength(expression, 'utf8'),
    expression,
  };
}

export function buildTeardownExpression() {
  return `(() => {
  const NS = ${JSON.stringify(KIT_NAMESPACE)};
  const STYLE_ID = ${JSON.stringify(KIT_STYLE_ID)};
  const ATTR = ${JSON.stringify(KIT_ATTR)};
  let unmounted = false;
  try {
    if (window[NS] && typeof window[NS].unmount === 'function') {
      window[NS].unmount();
      unmounted = true;
    }
    delete window[NS];
    delete window.__agyUiKitCarry;
  } catch {}
  try {
    const styleEl = document.getElementById(STYLE_ID);
    if (styleEl) styleEl.remove();
    const stageEl = document.getElementById('agy-ui-kit-pet-stage');
    if (stageEl) stageEl.remove();
    const menuEl = document.getElementById('agy-ui-kit-pet-menu');
    if (menuEl) menuEl.remove();
    document.documentElement?.removeAttribute(ATTR);
  } catch {}
  return { ok: true, unmounted };
})();`;
}
