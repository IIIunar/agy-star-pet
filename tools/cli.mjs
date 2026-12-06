#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assemblePayload, buildTeardownExpression } from '../lib/bundler.mjs';
import { CdpConnection, discoverDebugPort, fetchCdpVersion, listCdpTargets } from '../lib/cdp-client.mjs';
import { assertNoSymlinkPath, isPidAlive, writeFileAtomic } from '../lib/security.mjs';
import { redactTargetSummary } from '../lib/target-filter.mjs';
import { BridgeDaemon } from '../sidecars/bridge/daemon.mjs';
import { runDomProbe } from './dom-probe.mjs';
import { createMacosLauncher, removeMacosLauncher } from './macos-launcher.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_PLUGIN_DIR = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'agy-ui-kit');

const DEPLOY_FILES = [
  'package.json',
  'plugin.json',
  'config/defaults.json',
  'lib/bundler.mjs',
  'lib/cdp-client.mjs',
  'lib/security.mjs',
  'lib/target-filter.mjs',
  'lib/agy-signals.mjs',
  'lib/agy-host-watcher.mjs',
  'ui/theme.css',
  'ui/custom.css',
  'ui/runtime.js',
  'ui/pet-atlas.js',
  'ui/pet-eggs-atlas.js',
  'ui/pet-engine.js',
  'sidecars/bridge/sidecar.json',
  'sidecars/bridge/daemon.mjs',
];

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq > 0) {
      flags[token.slice(2, eq)] = token.slice(eq + 1);
    } else if (argv[i + 1] && !argv[i + 1].startsWith('--')) {
      flags[token.slice(2)] = argv[++i];
    } else {
      flags[token.slice(2)] = true;
    }
  }
  return flags;
}

async function cmdDoctor(flags) {
  const targetPluginDir = flags.target ? path.resolve(String(flags.target)) : DEFAULT_PLUGIN_DIR;
  const discovered = discoverDebugPort({ port: flags.port ? Number(flags.port) : null });
  const appPath = '/Applications/Antigravity.app';

  let cdpVersion = null;
  let eligibleTargets = [];
  if (discovered.port) {
    try {
      cdpVersion = await fetchCdpVersion(discovered.port);
      eligibleTargets = (await listCdpTargets(discovered.port, { onlyEligible: true })).map(redactTargetSummary);
    } catch {}
  }

  let deployedDaemonPid = null;
  let deployedDaemonAlive = false;
  const pidPath = path.join(targetPluginDir, 'sidecars', 'bridge', '.daemon.pid');
  try {
    if (fs.existsSync(pidPath)) {
      const parsed = JSON.parse(fs.readFileSync(pidPath, 'utf8'));
      deployedDaemonPid = parsed?.pid || null;
      deployedDaemonAlive = isPidAlive(deployedDaemonPid);
    }
  } catch {}

  const report = {
    nodeVersion: process.version,
    nodeSupported: Number(process.versions.node.split('.')[0]) >= 22,
    platform: process.platform,
    arch: process.arch,
    antigravityAppInstalled: process.platform === 'darwin' ? fs.existsSync(appPath) : null,
    cdp: {
      port: discovered.port,
      source: discovered.source,
      portFile: discovered.portFile,
      browser: cdpVersion?.Browser || null,
      eligibleTargets,
    },
    plugin: {
      targetDir: targetPluginDir,
      deployed: fs.existsSync(path.join(targetPluginDir, 'plugin.json')),
      daemonPid: deployedDaemonPid,
      daemonAlive: deployedDaemonAlive,
    },
  };
  console.log(JSON.stringify(report, null, 2));
}

async function cmdProbe(flags) {
  const res = await runDomProbe({
    port: flags.port ? Number(flags.port) : null,
    selector: typeof flags.selector === 'string' ? flags.selector : null,
    limit: flags.limit ? Number(flags.limit) : 40,
  });
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) process.exitCode = 1;
}

async function cmdInject(flags) {
  const discovered = discoverDebugPort({ port: flags.port ? Number(flags.port) : null });
  if (!discovered.port) {
    console.error('No active CDP port found. Start Antigravity with --remote-debugging-port=0 first.');
    process.exit(1);
  }
  const payload = assemblePayload(ROOT_DIR);
  const targets = await listCdpTargets(discovered.port, { onlyEligible: true });
  const injected = [];
  for (const t of targets) {
    let conn = null;
    try {
      conn = await CdpConnection.connect(t.webSocketDebuggerUrl);
      const result = await conn.evaluate(payload.expression, { returnByValue: true });
      injected.push({ target: redactTargetSummary(t), result });
    } finally {
      conn?.close();
    }
  }
  console.log(JSON.stringify({ ok: true, port: discovered.port, bytes: payload.bytes, injected }, null, 2));
}

async function cmdRemove(flags) {
  const discovered = discoverDebugPort({ port: flags.port ? Number(flags.port) : null });
  if (!discovered.port) {
    console.log(JSON.stringify({ ok: true, port: null, removedPages: 0 }));
    return;
  }
  const teardown = buildTeardownExpression();
  const targets = await listCdpTargets(discovered.port, { onlyEligible: true });
  let removedPages = 0;
  for (const t of targets) {
    let conn = null;
    try {
      conn = await CdpConnection.connect(t.webSocketDebuggerUrl);
      await conn.evaluate(teardown, { returnByValue: true });
      removedPages += 1;
    } catch {
    } finally {
      conn?.close();
    }
  }
  console.log(JSON.stringify({ ok: true, port: discovered.port, removedPages }, null, 2));
}

async function cmdWatch(flags) {
  const daemon = new BridgeDaemon({
    rootDir: ROOT_DIR,
    port: flags.port ? Number(flags.port) : null,
    watchFiles: true,
    cleanOnExit: Boolean(flags['clean-on-exit']),
  });
  const shutdown = async () => {
    await daemon.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  await daemon.start();
}

export function deployPluginBundle({ sourceDir = ROOT_DIR, targetDir = DEFAULT_PLUGIN_DIR } = {}) {
  const resolvedTarget = assertNoSymlinkPath(targetDir);
  fs.mkdirSync(resolvedTarget, { recursive: true });
  let copied = 0;

  for (const rel of DEPLOY_FILES) {
    const src = path.join(sourceDir, ...rel.split('/'));
    const dst = path.join(resolvedTarget, ...rel.split('/'));
    const st = fs.lstatSync(src);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error(`Refusing non-regular source file: ${src}`);
    }
    const mode = rel.endsWith('daemon.mjs') ? 0o755 : 0o644;
    writeFileAtomic(dst, fs.readFileSync(src), mode);
    copied += 1;
  }

  return {
    ok: true,
    targetDir: resolvedTarget,
    copiedFiles: copied,
    touchedHostConfigJson: false,
  };
}

export async function undeployPluginBundle({
  targetDir = DEFAULT_PLUGIN_DIR,
  port = null,
  cleanLiveWindow = path.resolve(targetDir) === path.resolve(DEFAULT_PLUGIN_DIR),
} = {}) {
  const resolvedTarget = assertNoSymlinkPath(targetDir);
  const pidPath = path.join(resolvedTarget, 'sidecars', 'bridge', '.daemon.pid');
  let stoppedPid = null;
  try {
    if (fs.existsSync(pidPath)) {
      const parsed = JSON.parse(fs.readFileSync(pidPath, 'utf8'));
      if (parsed?.pid && isPidAlive(parsed.pid)) {
        process.kill(parsed.pid, 'SIGTERM');
        stoppedPid = parsed.pid;
      }
    }
  } catch {}

  let cleanedLiveWindow = false;
  if (cleanLiveWindow) {
    const discovered = discoverDebugPort({ port });
    if (discovered.port) {
      const teardown = buildTeardownExpression();
      const targets = await listCdpTargets(discovered.port, { onlyEligible: true }).catch(() => []);
      for (const t of targets) {
        let conn = null;
        try {
          conn = await CdpConnection.connect(t.webSocketDebuggerUrl);
          await conn.evaluate(teardown, { returnByValue: true });
          cleanedLiveWindow = true;
        } catch {
        } finally {
          conn?.close();
        }
      }
    }
  }

  const existed = fs.existsSync(resolvedTarget);
  if (existed) {
    fs.rmSync(resolvedTarget, { recursive: true, force: true });
  }
  return { ok: true, targetDir: resolvedTarget, removed: existed, stoppedPid, cleanedLiveWindow };
}

function cmdLauncher(flags) {
  const targetApp = typeof flags['target-app'] === 'string' ? flags['target-app'] : '/Applications/Antigravity.app';
  if (flags.print) {
    console.log(`open -a "${targetApp}" --args --remote-debugging-port=0`);
    return;
  }
  if (flags.remove) {
    const res = removeMacosLauncher({
      launcherDir: typeof flags.dir === 'string' ? flags.dir : undefined,
      launcherName: typeof flags.name === 'string' ? flags.name : undefined,
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }
  const res = createMacosLauncher({
    launcherDir: typeof flags.dir === 'string' ? flags.dir : undefined,
    launcherName: typeof flags.name === 'string' ? flags.name : undefined,
    targetApp,
  });
  console.log(JSON.stringify(res, null, 2));
}

function printHelp() {
  console.log(`AGY UI Kit — Clean-room Sidecar + CDP starter toolkit

Usage:
  node tools/cli.mjs <command> [options]

Commands:
  doctor                        Check Node, Antigravity.app, CDP port, targets, and plugin status
  probe [--selector <css>]      Read-only DOM & React Fiber anchor inspector (zero mutations)
  inject [--port <n>]           One-shot idempotent CSS/JS injection into running AGY windows
  watch [--clean-on-exit]       Live hot-reload dev server watching ui/ and config/
  remove [--port <n>]           Cleanly unmount injected UI & remove style tag from AGY windows
  deploy [--target <dir>]       Copy plugin bundle to ~/.gemini/config/plugins/agy-ui-kit (never touches host config.json)
  undeploy [--target <dir>]     Stop daemon, clean DOM, and remove deployed plugin bundle
  launcher [--print|--remove]   Create/remove lossless macOS wrapper launcher (~/Applications/Antigravity DevKit.app)
`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const [command = 'help', ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);
  try {
    switch (command) {
      case 'doctor':
        await cmdDoctor(flags);
        break;
      case 'probe':
        await cmdProbe(flags);
        break;
      case 'inject':
        await cmdInject(flags);
        break;
      case 'watch':
        await cmdWatch(flags);
        break;
      case 'remove':
        await cmdRemove(flags);
        break;
      case 'deploy':
        console.log(JSON.stringify(deployPluginBundle({ targetDir: flags.target ? String(flags.target) : DEFAULT_PLUGIN_DIR }), null, 2));
        break;
      case 'undeploy':
        console.log(
          JSON.stringify(
            await undeployPluginBundle({
              targetDir: flags.target ? String(flags.target) : DEFAULT_PLUGIN_DIR,
              port: flags.port ? Number(flags.port) : null,
            }),
            null,
            2
          )
        );
        break;
      case 'launcher':
        cmdLauncher(flags);
        break;
      case 'help':
      case '--help':
      case '-h':
        printHelp();
        break;
      default:
        console.error(`Unknown command: ${command}\n`);
        printHelp();
        process.exit(1);
    }
  } catch (err) {
    console.error(`[agy-ui-kit] Error: ${err?.message || err}`);
    process.exit(1);
  }
}
