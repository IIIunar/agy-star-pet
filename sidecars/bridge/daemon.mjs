#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAgyHostSnapshot } from '../../lib/agy-host-watcher.mjs';
import {
  assemblePayload,
  buildTeardownExpression,
  KIT_BINDING,
  KIT_NAMESPACE,
  readProjectConfig,
} from '../../lib/bundler.mjs';
import { CdpConnection, discoverDebugPort, listCdpTargets } from '../../lib/cdp-client.mjs';
import { isPidAlive, isTrustedTopFrameContext, writeFileAtomic } from '../../lib/security.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..', '..');

const MAX_BINDING_PAYLOAD_BYTES = 16384;

export function extractConversationIdFromUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  let pathname = '';
  try {
    pathname = new URL(rawUrl).pathname || '';
  } catch {
    pathname = rawUrl.split(/[?#]/)[0] || '';
  }
  const m = pathname.match(/\/c\/([a-zA-Z0-9._-]{6,128})/);
  if (!m || !m[1] || m[1].includes('..')) return '';
  return m[1];
}

export class BridgeDaemon {
  constructor({
    rootDir = DEFAULT_ROOT,
    brainDir = null,
    port = null,
    pollIntervalMs = null,
    watchFiles = true,
    cleanOnExit = false,
    logger = (msg) => console.log(`[agy-ui-kit] ${msg}`),
  } = {}) {
    this.rootDir = path.resolve(rootDir);
    this.brainDir = brainDir ? path.resolve(brainDir) : null;
    this.overridePort = port;
    this.watchFiles = watchFiles;
    this.cleanOnExit = cleanOnExit;
    this.log = logger;

    const cfg = readProjectConfig(this.rootDir);
    this.pollIntervalMs = Math.max(500, Number(pollIntervalMs || cfg.pollIntervalMs || 1500));
    this.pidFile = path.join(this.rootDir, 'sidecars', 'bridge', '.daemon.pid');

    this.running = false;
    this.sessions = new Map(); // targetId -> { id, title, conn, mainFrameId, contexts, hash, conversationId, lastHostSnapshotJson }
    this.watchers = [];
    this.pollTimer = null;
    this.hostPollTimer = null;
    this.reloadTimer = null;
    this.lastPayload = null;
  }

  acquirePidLock() {
    try {
      if (fs.existsSync(this.pidFile)) {
        const existing = JSON.parse(fs.readFileSync(this.pidFile, 'utf8'));
        if (existing?.pid && existing.pid !== process.pid && isPidAlive(existing.pid)) {
          return false;
        }
      }
    } catch {}
    writeFileAtomic(
      this.pidFile,
      JSON.stringify({ pid: process.pid, startedAt: Date.now(), rootDir: this.rootDir }, null, 2) + '\n',
      0o600
    );
    return true;
  }

  releasePidLock() {
    try {
      if (fs.existsSync(this.pidFile)) {
        const existing = JSON.parse(fs.readFileSync(this.pidFile, 'utf8'));
        if (existing?.pid === process.pid) {
          fs.unlinkSync(this.pidFile);
        }
      }
    } catch {}
  }

  rebuildPayload() {
    this.lastPayload = assemblePayload(this.rootDir);
    return this.lastPayload;
  }

  async attachTarget(target) {
    if (this.sessions.has(target.id)) return;
    const conn = await CdpConnection.connect(target.webSocketDebuggerUrl);
    const entry = {
      id: target.id,
      title: target.title || '',
      conn,
      mainFrameId: null,
      contexts: new Map(),
      hash: null,
      conversationId: extractConversationIdFromUrl(target.url || ''),
      lastHostSnapshotJson: '',
      injecting: null,
      failCount: 0,
    };
    this.sessions.set(target.id, entry);

    conn.onClose(() => {
      this.sessions.delete(target.id);
    });

    // Track execution contexts to enforce main-frame-only binding calls (fail-closed).
    conn.on('Runtime.executionContextCreated', (params) => {
      const ctx = params?.context;
      if (!ctx || typeof ctx.id !== 'number') return;
      entry.contexts.set(ctx.id, {
        frameId: ctx.auxData?.frameId || null,
        isDefault: ctx.auxData?.isDefault === true,
      });
    });
    conn.on('Runtime.executionContextDestroyed', (params) => {
      if (typeof params?.executionContextId === 'number') {
        entry.contexts.delete(params.executionContextId);
      }
    });
    conn.on('Runtime.executionContextsCleared', () => {
      entry.contexts.clear();
    });
    conn.on('Page.frameNavigated', (params) => {
      if (params?.frame && !params.frame.parentId) {
        entry.mainFrameId = params.frame.id;
        if (typeof params.frame.url === 'string' && params.frame.url) {
          const nextCid = extractConversationIdFromUrl(params.frame.url);
          if (nextCid !== entry.conversationId) {
            entry.conversationId = nextCid;
            entry.lastHostSnapshotJson = '';
            void this.pushHostStateToEntry(entry, true);
          }
        }
      }
    });
    conn.on('Page.loadEventFired', () => {
      void (async () => {
        const payload = this.lastPayload || this.rebuildPayload();
        const health = await this.checkEntryHealth(entry);
        if (health.alive && health.hash === payload.hash) return;
        await this.injectIntoEntry(entry, true);
      })();
    });
    conn.on('Runtime.bindingCalled', (params) => {
      if (params?.name !== KIT_BINDING) return;
      void this.handleBindingCall(entry, params.payload, params.executionContextId);
    });

    await conn.send('Page.enable');
    await conn.send('Runtime.enable');
    const tree = await conn.send('Page.getFrameTree');
    entry.mainFrameId = tree?.frameTree?.frame?.id || null;
    await conn.send('Runtime.addBinding', { name: KIT_BINDING });

    const payload = this.lastPayload || this.rebuildPayload();
    const existingHealth = await this.checkEntryHealth(entry);
    if (existingHealth.alive && existingHealth.hash === payload.hash) {
      entry.hash = payload.hash;
      await this.pushHostStateToEntry(entry, true);
      this.log(`Re-attached seamlessly to "${entry.title || entry.id}" (hash=${entry.hash})`);
    } else {
      await this.injectIntoEntry(entry, true);
      this.log(`Attached to window "${entry.title || entry.id}" (hash=${entry.hash})`);
    }
  }

  async checkEntryHealth(entry) {
    if (!entry || entry.conn.closed) return { alive: false, hash: null };
    try {
      const expr = `(() => {
        const kit = window[${JSON.stringify(KIT_NAMESPACE)}];
        const stage = document.getElementById('agy-ui-kit-pet-stage');
        if (!kit) return { alive: false, hash: null };
        if (typeof kit.getHealth === 'function') {
          const h = kit.getHealth();
          return { alive: Boolean(h && h.alive), hash: h?.hash || kit?.meta?.hash || null };
        }
        const canvas = document.getElementById('agy-ui-kit-pet-canvas');
        const ok = Boolean(stage && stage.isConnected !== false && (!canvas || canvas.isConnected !== false));
        return { alive: ok, hash: kit?.meta?.hash || null };
      })()`;
      const res = await entry.conn.evaluate(expr, { returnByValue: true });
      // CdpConnection.evaluate({ returnByValue: true }) already unwraps res.result.value; support both unwrapped & raw CDP shapes!
      const val = res && typeof res === 'object' && 'alive' in res ? res : res?.result?.value;
      return {
        alive: Boolean(val && val.alive),
        hash: typeof val?.hash === 'string' ? val.hash : null,
      };
    } catch {
      return { alive: false, hash: null };
    }
  }

  async injectIntoEntry(entry, force = false) {
    if (!entry || entry.conn.closed) return;
    // v2.1: Serialize concurrent injections per target so tick(), Page.loadEventFired, and fs.watch never race-unmount each other!
    if (entry.injecting) {
      await entry.injecting.catch(() => {});
      if (!force) return;
      const latest = this.lastPayload || this.rebuildPayload();
      if (entry.hash === latest.hash) {
        const h = await this.checkEntryHealth(entry);
        if (h.alive && h.hash === latest.hash) return;
      }
    }
    let payload;
    try {
      payload = this.lastPayload || this.rebuildPayload();
    } catch (err) {
      this.log(`Payload build skipped (${entry.id}): ${err?.message || err}`);
      return;
    }
    if (!force && entry.hash === payload.hash) return;
    const run = (async () => {
      try {
        await entry.conn.evaluate(payload.expression, { returnByValue: true });
        entry.hash = payload.hash;
        entry.failCount = 0;
        await this.pushHostStateToEntry(entry, true);
      } catch (err) {
        entry.failCount = (entry.failCount || 0) + 1;
        this.log(`Inject warning (${entry.id}, fail=${entry.failCount}): ${err?.message || err}`);
        // v2.1: If a CDP WebSocket goes half-open (e.g. after macOS sleep/wake), drop & reconnect cleanly on next tick!
        if (entry.failCount >= 2) {
          this.log(`Dropping unresponsive CDP session (${entry.id}) for fresh reconnect`);
          entry.conn.close();
          this.sessions.delete(entry.id);
        }
      } finally {
        if (entry.injecting === run) {
          entry.injecting = null;
        }
      }
    })();
    entry.injecting = run;
    await run;
  }

  readSnapshotForEntry(entry) {
    const cid = typeof entry?.conversationId === 'string' ? entry.conversationId : '';
    const opts = {
      activeConversationId: cid,
      allowFallbackLatest: false,
    };
    if (this.brainDir) opts.brainDir = this.brainDir;
    return readAgyHostSnapshot(opts);
  }

  async pushHostStateToEntry(entry, forceFresh = false) {
    if (!entry || entry.conn.closed) return;
    let json = entry.lastHostSnapshotJson || '';
    if (forceFresh || !json) {
      const snap = this.readSnapshotForEntry(entry);
      json = JSON.stringify(snap);
      entry.lastHostSnapshotJson = json;
    }
    const expr = `window[${JSON.stringify(KIT_NAMESPACE)}]?.receiveHostState?.(${json});void 0`;
    await entry.conn.evaluate(expr, { returnByValue: false }).catch(() => {});
  }

  async pollHostState() {
    if (!this.running || this.sessions.size === 0) return;
    for (const entry of this.sessions.values()) {
      if (!entry || entry.conn.closed) continue;
      let snap;
      try {
        snap = this.readSnapshotForEntry(entry);
      } catch {
        continue;
      }
      const json = JSON.stringify(snap);
      if (json === entry.lastHostSnapshotJson) continue;
      entry.lastHostSnapshotJson = json;
      const expr = `window[${JSON.stringify(KIT_NAMESPACE)}]?.receiveHostState?.(${json});void 0`;
      await entry.conn.evaluate(expr, { returnByValue: false }).catch(() => {});
    }
  }

  async handleBindingCall(entry, rawPayload, executionContextId) {
    if (!isTrustedTopFrameContext(entry, executionContextId)) {
      this.log(`Rejected untrusted binding call from non-main context ${executionContextId}`);
      return;
    }
    if (typeof rawPayload !== 'string' || rawPayload.length > MAX_BINDING_PAYLOAD_BYTES) return;
    let msg;
    try {
      msg = JSON.parse(rawPayload);
    } catch {
      return;
    }

    const reqId = Number.isInteger(msg?.id) ? msg.id : null;
    let result = { ok: false, error: 'unknown_action' };

    if (msg?.action === 'ping') {
      result = { ok: true, pid: process.pid, version: this.lastPayload?.version || '2.1.0' };
    } else if (msg?.action === 'get-config') {
      result = { ok: true, config: readProjectConfig(this.rootDir) };
    } else if (msg?.action === 'save-config' && msg.payload && typeof msg.payload === 'object' && !Array.isArray(msg.payload)) {
      const localPath = path.join(this.rootDir, 'config', 'local.json');
      const current = readProjectConfig(this.rootDir);
      const next = { ...current };
      if (typeof msg.payload.compactDensity === 'boolean') next.compactDensity = msg.payload.compactDensity;
      if (typeof msg.payload.showStatusPill === 'boolean') next.showStatusPill = msg.payload.showStatusPill;
      if (typeof msg.payload.accentColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(msg.payload.accentColor)) {
        next.accentColor = msg.payload.accentColor;
      }
      writeFileAtomic(localPath, JSON.stringify(next, null, 2) + '\n', 0o600);
      this.rebuildPayload();
      result = { ok: true, config: next };
    } else if (msg?.action === 'set-active-conversation' && msg.payload && typeof msg.payload === 'object') {
      const rawCid = typeof msg.payload.conversationId === 'string' ? msg.payload.conversationId.trim() : '';
      const isEmpty = rawCid === '';
      const isValidId = !isEmpty && /^[a-zA-Z0-9._-]{3,128}$/.test(rawCid) && !rawCid.includes('..');
      if (isEmpty || isValidId) {
        if (entry.conversationId !== rawCid) {
          entry.conversationId = rawCid;
          entry.lastHostSnapshotJson = '';
          await this.pushHostStateToEntry(entry, true);
        }
        result = { ok: true, conversationId: entry.conversationId };
      } else {
        result = { ok: false, error: 'invalid_conversation_id' };
      }
    }

    if (reqId !== null && !entry.conn.closed) {
      const replyExpr = `window[${JSON.stringify(KIT_NAMESPACE)}]?.receiveBridgeReply?.(${JSON.stringify({ id: reqId, result })});void 0`;
      await entry.conn.evaluate(replyExpr, { returnByValue: false, contextId: executionContextId }).catch(() => {});
    }
  }

  async tick({ discoverPortFn = discoverDebugPort, listTargetsFn = listCdpTargets } = {}) {
    if (!this.running) return;
    const { port } = discoverPortFn({ port: this.overridePort });
    if (!port) return;

    let targets;
    try {
      targets = await listTargetsFn(port, { onlyEligible: true });
    } catch {
      return;
    }

    const liveIds = new Set(targets.map((t) => t.id));
    for (const [id, entry] of this.sessions.entries()) {
      if (!liveIds.has(id) || entry.conn.closed) {
        entry.conn.close();
        this.sessions.delete(id);
      }
    }

    let payload;
    try {
      payload = this.lastPayload || this.rebuildPayload();
    } catch (err) {
      this.log(`Payload build skipped: ${err?.message || err}`);
      return;
    }
    for (const target of targets) {
      if (!this.sessions.has(target.id)) {
        await this.attachTarget(target).catch((err) => {
          this.log(`Attach skipped (${target.id}): ${err?.message || err}`);
        });
      } else {
        // Lightweight health check: auto-recover immediately if host DOM wiped the mounted pet stage!
        const entry = this.sessions.get(target.id);
        if (entry && !entry.conn.closed) {
          const health = await this.checkEntryHealth(entry);
          if (!health.alive || health.hash !== payload.hash) {
            this.log(`Recovering unmounted/stale pet on "${entry.title || entry.id}" (alive=${health.alive})`);
            await this.injectIntoEntry(entry, true);
          }
        }
      }
    }
  }

  startFileWatchers() {
    const dirs = [path.join(this.rootDir, 'ui'), path.join(this.rootDir, 'config'), path.join(this.rootDir, 'lib')];
    for (const dir of dirs) {
      if (!fs.existsSync(dir)) continue;
      try {
        const w = fs.watch(dir, () => {
          if (this.reloadTimer) clearTimeout(this.reloadTimer);
          this.reloadTimer = setTimeout(async () => {
            this.reloadTimer = null;
            if (!this.running) return;
            try {
              const payload = this.rebuildPayload();
              this.log(`Hot-reloading ${this.sessions.size} window(s) (hash=${payload.hash}, ${payload.bytes} B)`);
              for (const entry of this.sessions.values()) {
                await this.injectIntoEntry(entry, true);
              }
            } catch (err) {
              this.log(`Hot-reload error: ${err?.message || err}`);
            }
          }, 120);
        });
        this.watchers.push(w);
      } catch {}
    }
  }

  async start() {
    if (!this.acquirePidLock()) {
      this.log('Another AGY UI Kit bridge daemon is already running; exiting.');
      return false;
    }
    this.running = true;
    this.rebuildPayload();
    if (this.watchFiles) this.startFileWatchers();
    this.log(`Bridge daemon started (pid=${process.pid}, root=${this.rootDir})`);

    await this.tick().catch((err) => {
      this.log(`Initial tick warning: ${err?.message || err}`);
    });
    const loop = async () => {
      if (!this.running) return;
      try {
        await this.tick();
      } catch (err) {
        this.log(`Poll tick error: ${err?.message || err}`);
      } finally {
        if (this.running) {
          this.pollTimer = setTimeout(loop, this.pollIntervalMs);
        }
      }
    };
    this.pollTimer = setTimeout(loop, this.pollIntervalMs);
    const hostLoop = async () => {
      if (!this.running) return;
      try {
        await this.pollHostState();
      } catch (err) {
        this.log(`Host poll error: ${err?.message || err}`);
      } finally {
        if (this.running) {
          this.hostPollTimer = setTimeout(hostLoop, 750);
        }
      }
    };
    this.hostPollTimer = setTimeout(hostLoop, 750);
    return true;
  }

  async stop() {
    this.running = false;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (this.hostPollTimer) clearTimeout(this.hostPollTimer);
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    for (const w of this.watchers) {
      try { w.close(); } catch {}
    }
    this.watchers = [];

    const teardownExpr = this.cleanOnExit ? buildTeardownExpression() : null;
    for (const entry of this.sessions.values()) {
      if (teardownExpr && !entry.conn.closed) {
        await entry.conn.evaluate(teardownExpr).catch(() => {});
      }
      entry.conn.close();
    }
    this.sessions.clear();
    this.releasePidLock();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const args = process.argv.slice(2);
  let port = null;
  let cleanOnExit = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' && args[i + 1]) port = Number(args[++i]);
    if (args[i] === '--clean-on-exit') cleanOnExit = true;
  }

  const daemon = new BridgeDaemon({ port, cleanOnExit });
  const shutdown = async () => {
    await daemon.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('unhandledRejection', (err) => {
    console.error('[agy-ui-kit] Unhandled rejection (kept alive):', err?.message || err);
  });
  process.on('uncaughtException', (err) => {
    console.error('[agy-ui-kit] Uncaught exception (kept alive):', err?.message || err);
  });

  daemon.start().catch((err) => {
    console.error('[agy-ui-kit] Fatal error:', err);
    process.exit(1);
  });
}
