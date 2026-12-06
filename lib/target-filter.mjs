/**
 * Filters CDP /json/list targets so injection and read-only probing only touch
 * top-level Antigravity desktop application pages — never DevTools windows,
 * extensions, service workers, or embedded third-party webviews.
 */
const IGNORED_URL_PREFIXES = [
  'devtools://',
  'chrome-devtools://',
  'chrome-extension://',
  'chrome://',
  'about:',
  'data:',
  'blob:',
  'plugin://',
];

export function isEligibleHostPage(target) {
  if (!target || typeof target !== 'object') return false;
  if (target.type !== 'page') return false;
  if (typeof target.webSocketDebuggerUrl !== 'string' || !target.webSocketDebuggerUrl) {
    return false;
  }

  const url = String(target.url || '').trim();
  const lowerUrl = url.toLowerCase();
  if (!lowerUrl) return false;

  for (const prefix of IGNORED_URL_PREFIXES) {
    if (lowerUrl.startsWith(prefix)) return false;
  }

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  const title = String(target.title || '').trim();
  const lowerTitle = title.toLowerCase();
  if (lowerTitle.startsWith('devtools -') || lowerTitle.includes('developer tools')) {
    return false;
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  const hasAntigravityTitle = lowerTitle === 'antigravity' || lowerTitle.endsWith(' - antigravity');

  // Antigravity 2.0 serves its main Electron shell over local HTTPS loopback
  // (https://127.0.0.1:<ephemeral-port>/...). IDE builds use file:// / vscode-file:// / app://.
  if (parsed.protocol === 'https:' && isLoopback) {
    return true;
  }
  if (parsed.protocol === 'file:' || parsed.protocol === 'app:' || parsed.protocol === 'vscode-file:') {
    return true;
  }
  if (parsed.protocol === 'http:' && isLoopback && hasAntigravityTitle) {
    return true;
  }

  return false;
}

export function redactTargetSummary(target) {
  const safeUrl = String(target?.url || '').replace(
    /([?&](?:token|key|secret|auth|signature)=)[^&#\s]+/gi,
    '$1<REDACTED>'
  );
  return {
    id: String(target?.id || ''),
    title: String(target?.title || '(untitled)'),
    url: safeUrl,
  };
}
