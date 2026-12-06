// Pure zero-dependency Antigravity model/tier signal parser (shared by Node watcher & browser runtime).

export function resolveModelTheme(modelName) {
  const s = String(modelName || '').trim();
  if (!s) return 'starlight';
  if (/hydrogen|flash/i.test(s)) return 'hydrogen';
  if (/carbon/i.test(s)) return 'carbon';
  if (/neon/i.test(s)) return 'neon';
  return 'starlight';
}

export function isMaxModelTier(modelOrTierText) {
  const s = String(modelOrTierText || '').trim();
  if (!s) return false;
  return /\b(xhigh|x-high|extra[\s_-]*high|ultra|max|highest|extreme)\b/i.test(s) || /-xhigh\b/i.test(s);
}

export function parseModelSignal(rawText) {
  const modelName = String(rawText || '').trim();
  return {
    modelName,
    theme: resolveModelTheme(modelName),
    isMaxTier: isMaxModelTier(modelName),
  };
}
