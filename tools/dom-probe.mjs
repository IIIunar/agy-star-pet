import { CdpConnection, discoverDebugPort, listCdpTargets } from '../lib/cdp-client.mjs';
import { redactTargetSummary } from '../lib/target-filter.mjs';

/**
 * Builds a strictly read-only browser expression that inspects live DOM anchors,
 * semantic roles, CSS custom properties, and optional selector matches (including
 * React Fiber prop key names) with ZERO DOM mutations and ZERO synthetic events.
 */
export function buildReadOnlyProbeExpression({ selector = null, limit = 40 } = {}) {
  const safeLimit = Math.max(5, Math.min(200, Number(limit) || 40));
  return `(() => {
  const LIMIT = ${safeLimit};
  const SELECTOR = ${JSON.stringify(selector || null)};

  const isVisible = (el) => {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const getFiberPropKeys = (el) => {
    if (!el || typeof el !== 'object') return null;
    for (const k of Object.keys(el)) {
      if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
        const fiber = el[k];
        const props = fiber?.memoizedProps || fiber?.pendingProps;
        if (props && typeof props === 'object') {
          return Object.keys(props).slice(0, 20);
        }
        return [];
      }
    }
    return null;
  };

  const testIdCounts = new Map();
  for (const el of document.querySelectorAll('[data-testid]')) {
    const id = el.getAttribute('data-testid');
    if (!id) continue;
    const prev = testIdCounts.get(id) || { id, count: 0, visible: 0, tag: el.tagName.toLowerCase() };
    prev.count += 1;
    if (isVisible(el)) prev.visible += 1;
    testIdCounts.set(id, prev);
  }

  const roleCounts = new Map();
  for (const el of document.querySelectorAll('[role]')) {
    const role = el.getAttribute('role');
    if (!role) continue;
    roleCounts.set(role, (roleCounts.get(role) || 0) + 1);
  }

  const rootVars = [];
  try {
    const cs = getComputedStyle(document.documentElement);
    for (let i = 0; i < cs.length && rootVars.length < LIMIT; i++) {
      const prop = cs[i];
      if (prop && prop.startsWith('--')) rootVars.push(prop);
    }
  } catch {}

  let selectorMatches = null;
  if (SELECTOR) {
    try {
      const nodes = [...document.querySelectorAll(SELECTOR)].slice(0, LIMIT);
      selectorMatches = nodes.map((el) => {
        const rect = el.getBoundingClientRect();
        return {
          tag: el.tagName.toLowerCase(),
          id: el.id || null,
          testId: el.getAttribute('data-testid') || null,
          role: el.getAttribute('role') || null,
          ariaLabel: el.getAttribute('aria-label') || null,
          classes: typeof el.className === 'string' ? el.className.trim().split(/\\s+/).slice(0, 8) : [],
          textPreview: String(el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 80),
          rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) },
          hasReactFiber: getFiberPropKeys(el) !== null,
          fiberPropKeys: getFiberPropKeys(el),
        };
      });
    } catch (err) {
      selectorMatches = { error: String(err?.message || err) };
    }
  }

  return {
    title: document.title || '',
    kitActive: Boolean(window.__agyUiKit),
    kitAttr: document.documentElement?.getAttribute('data-agy-ui-kit') || null,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    testIds: [...testIdCounts.values()].sort((a, b) => b.visible - a.visible || b.count - a.count).slice(0, LIMIT),
    roles: [...roleCounts.entries()].map(([role, count]) => ({ role, count })).sort((a, b) => b.count - a.count).slice(0, 25),
    cssVarSample: rootVars,
    selectorMatches,
  };
})();`;
}

export async function runDomProbe({ port = null, selector = null, limit = 40 } = {}) {
  const discovered = discoverDebugPort({ port });
  if (!discovered.port) {
    return {
      ok: false,
      error: 'cdp_port_not_found',
      hint: 'Launch Antigravity with --remote-debugging-port=0 (or run `npm run launcher -- --print`).',
      portFile: discovered.portFile,
    };
  }

  const targets = await listCdpTargets(discovered.port, { onlyEligible: true });
  const results = [];
  const expr = buildReadOnlyProbeExpression({ selector, limit });

  for (const target of targets) {
    let conn = null;
    try {
      conn = await CdpConnection.connect(target.webSocketDebuggerUrl);
      const snapshot = await conn.evaluate(expr, { returnByValue: true });
      results.push({ target: redactTargetSummary(target), snapshot });
    } catch (err) {
      results.push({ target: redactTargetSummary(target), error: String(err?.message || err) });
    } finally {
      conn?.close();
    }
  }

  return {
    ok: true,
    port: discovered.port,
    targetCount: targets.length,
    results,
  };
}
