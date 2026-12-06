import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertAllowedCdpMethod, assertLoopbackUrl } from './security.mjs';
import { isEligibleHostPage } from './target-filter.mjs';

export function getDefaultPortFilePath(platform = process.platform, homeDir = os.homedir(), env = process.env) {
  if (platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort');
  }
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
    return path.join(appData, 'Antigravity', 'DevToolsActivePort');
  }
  const xdgConfig = env.XDG_CONFIG_HOME || path.join(homeDir, '.config');
  return path.join(xdgConfig, 'Antigravity', 'DevToolsActivePort');
}

export function discoverDebugPort({ port = null, portFile = null } = {}) {
  const explicit = port ?? (process.env.AGY_UI_KIT_CDP_PORT ? Number(process.env.AGY_UI_KIT_CDP_PORT) : null);
  if (Number.isInteger(explicit) && explicit >= 1 && explicit <= 65535) {
    return { port: explicit, source: 'override', portFile: null };
  }

  const candidate = portFile || getDefaultPortFilePath();
  try {
    const st = fs.lstatSync(candidate);
    if (st.isSymbolicLink() || !st.isFile() || st.size === 0 || st.size > 4096) {
      return { port: null, source: 'missing', portFile: candidate };
    }
    const firstLine = fs.readFileSync(candidate, 'utf8').split(/\r?\n/, 1)[0]?.trim() || '';
    const parsed = Number.parseInt(firstLine, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
      return { port: parsed, source: 'DevToolsActivePort', portFile: candidate };
    }
  } catch {
    // Port file absent when host was launched without --remote-debugging-port=0
  }
  return { port: null, source: 'missing', portFile: candidate };
}

export async function fetchCdpVersion(port, timeoutMs = 2500) {
  const url = `http://127.0.0.1:${port}/json/version`;
  assertLoopbackUrl(url, ['http:']);
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`CDP /json/version returned HTTP ${res.status}`);
  return res.json();
}

export async function listCdpTargets(port, { onlyEligible = true, timeoutMs = 2500 } = {}) {
  const url = `http://127.0.0.1:${port}/json/list`;
  assertLoopbackUrl(url, ['http:']);
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`CDP /json/list returned HTTP ${res.status}`);
  const list = await res.json();
  if (!Array.isArray(list)) return [];
  return onlyEligible ? list.filter(isEligibleHostPage) : list;
}

/**
 * Lightweight zero-dependency WebSocket client for Chrome DevTools Protocol.
 * Enforces loopback-only connections and strict CDP domain allowlisting.
 */
export class CdpConnection {
  constructor(ws) {
    this._ws = ws;
    this._nextId = 1;
    this._pending = new Map();
    this._listeners = new Map();
    this.closed = false;

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (typeof msg.id === 'number') {
        const slot = this._pending.get(msg.id);
        if (!slot) return;
        this._pending.delete(msg.id);
        clearTimeout(slot.timer);
        if (msg.error) {
          slot.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        } else {
          slot.resolve(msg.result);
        }
        return;
      }
      if (typeof msg.method === 'string') {
        const handlers = this._listeners.get(msg.method);
        if (handlers) {
          for (const fn of handlers) {
            try { fn(msg.params); } catch {}
          }
        }
      }
    });

    const handleClose = () => {
      this.closed = true;
      for (const [id, slot] of this._pending.entries()) {
        clearTimeout(slot.timer);
        slot.reject(new Error('CDP connection closed'));
        this._pending.delete(id);
      }
      const closeHandlers = this._listeners.get('__close__');
      if (closeHandlers) {
        for (const fn of closeHandlers) {
          try { fn(); } catch {}
        }
      }
    };

    ws.addEventListener('close', handleClose);
    ws.addEventListener('error', handleClose);
  }

  static connect(wsUrl, timeoutMs = 4000) {
    assertLoopbackUrl(wsUrl, ['ws:']);
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch {}
        reject(new Error(`Timed out connecting to CDP target: ${wsUrl}`));
      }, timeoutMs);

      ws.addEventListener('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(new CdpConnection(ws));
      });

      ws.addEventListener('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`CDP WebSocket error: ${err?.message || 'connection failed'}`));
      });
    });
  }

  on(eventName, handler) {
    if (!this._listeners.has(eventName)) {
      this._listeners.set(eventName, new Set());
    }
    this._listeners.get(eventName).add(handler);
    return () => this._listeners.get(eventName)?.delete(handler);
  }

  onClose(handler) {
    return this.on('__close__', handler);
  }

  send(method, params = {}, timeoutMs = 5000) {
    assertAllowedCdpMethod(method);
    if (this.closed) {
      return Promise.reject(new Error('CDP connection is already closed'));
    }
    const id = this._nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pending.delete(id);
        reject(new Error(`CDP call timed out: ${method}`));
      }, timeoutMs);
      this._pending.set(id, { resolve, reject, timer });
      try {
        this._ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        this._pending.delete(id);
        clearTimeout(timer);
        reject(err);
      }
    });
  }

  async evaluate(expression, { returnByValue = true, awaitPromise = false, contextId = undefined, timeoutMs = 5000 } = {}) {
    const params = { expression, returnByValue, awaitPromise };
    if (typeof contextId === 'number') {
      params.contextId = contextId;
    }
    const res = await this.send('Runtime.evaluate', params, timeoutMs);
    if (res?.exceptionDetails) {
      const text = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Runtime exception';
      throw new Error(text);
    }
    return returnByValue ? res?.result?.value : res?.result;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try { this._ws.close(); } catch {}
  }
}
