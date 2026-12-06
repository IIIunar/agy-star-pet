import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Only non-invasive CDP domains required for UI styling, DOM reading,
 * and lifecycle tracking are allowed.
 */
export const ALLOWED_CDP_DOMAINS = Object.freeze(['Page', 'Runtime', 'Target']);
const ALLOWED_DOMAIN_SET = new Set(ALLOWED_CDP_DOMAINS);

export function assertAllowedCdpMethod(method) {
  if (typeof method !== 'string' || !/^[A-Z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*$/.test(method)) {
    throw new Error(`Invalid CDP method name: ${String(method)}`);
  }
  const domain = method.split('.')[0];
  if (!ALLOWED_DOMAIN_SET.has(domain)) {
    throw new Error(`Blocked CDP method "${method}": only ${ALLOWED_CDP_DOMAINS.join(', ')} domains are permitted.`);
  }
  return method;
}

export function assertLoopbackUrl(rawUrl, allowedProtocols = ['http:', 'ws:']) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    throw new Error(`Invalid URL: ${String(rawUrl)}`);
  }
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error(`Disallowed URL protocol: ${parsed.protocol}`);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    throw new Error(`Refusing non-loopback endpoint: ${host}`);
  }
  return parsed;
}

/**
 * Verifies no path segment from root (or stopRoot) down to targetPath is a symlink.
 * Allows macOS system symlinks (/var -> /private/var, /tmp -> /private/tmp).
 */
export function assertNoSymlinkPath(targetPath) {
  const resolved = path.resolve(String(targetPath || ''));
  const root = path.parse(resolved).root;
  const segments = path.relative(root, resolved).split(path.sep).filter(Boolean);
  let cur = root;
  for (const seg of segments) {
    cur = path.join(cur, seg);
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) {
        if (process.platform === 'darwin' && (cur === '/tmp' || cur === '/var')) {
          continue;
        }
        throw new Error(`Refusing symlink in path: ${cur}`);
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') break;
      throw err;
    }
  }
  return resolved;
}

export function writeFileAtomic(filePath, content, mode = 0o600) {
  const resolved = assertNoSymlinkPath(filePath);
  const dir = path.dirname(resolved);
  fs.mkdirSync(dir, { recursive: true });
  assertNoSymlinkPath(dir);

  const tmp = path.join(
    dir,
    `.${path.basename(resolved)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  );
  let fd = null;
  try {
    fd = fs.openSync(tmp, 'wx', mode);
    if (Buffer.isBuffer(content)) {
      fs.writeFileSync(fd, content);
    } else {
      fs.writeFileSync(fd, String(content), 'utf8');
    }
    fs.closeSync(fd);
    fd = null;
    fs.chmodSync(tmp, mode);
    fs.renameSync(tmp, resolved);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

export function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

/**
 * Fail-closed verification that a CDP Runtime.bindingCalled event came
 * from the page's top-level default execution context (not a nested iframe).
 */
export function isTrustedTopFrameContext(entry, executionContextId) {
  if (!entry || typeof executionContextId !== 'number' || !entry.mainFrameId) {
    return false;
  }
  const meta = entry.contexts?.get(executionContextId);
  if (!meta) return false;
  if (meta.isDefault !== true) return false;
  if (meta.frameId !== entry.mainFrameId) return false;
  return true;
}
