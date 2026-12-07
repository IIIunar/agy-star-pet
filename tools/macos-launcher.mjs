import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertNoSymlinkPath, writeFileAtomic } from '../lib/security.mjs';

export const DEFAULT_LAUNCHER_NAME = 'Antigravity DevKit.app';
export const LAUNCHER_BUNDLE_ID = 'local.agy-ui-kit.launcher';
const MARKER_REL = path.join('Contents', 'Resources', '.agy-ui-kit-launcher');

function escapeXml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function shellQuote(value) {
  return "'" + String(value || '').replace(/'/g, "'\\''") + "'";
}

export function buildInfoPlist({ displayName = 'Antigravity DevKit', version = '2.1.0' } = {}) {
  const safeName = escapeXml(displayName);
  const safeVer = escapeXml(version);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>${safeName}</string>
  <key>CFBundleExecutable</key>
  <string>launch</string>
  <key>CFBundleIdentifier</key>
  <string>${LAUNCHER_BUNDLE_ID}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>${safeName}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${safeVer}</string>
  <key>CFBundleVersion</key>
  <string>${safeVer}</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
}

export function buildLaunchScript(targetApp = '/Applications/Antigravity.app') {
  return [
    '#!/bin/sh',
    'set -eu',
    '',
    '# Clean-room lossless wrapper launcher for Antigravity (never modifies Antigravity.app)',
    `TARGET_APP=${shellQuote(targetApp)}`,
    'if [ ! -d "$TARGET_APP" ]; then',
    '  /usr/bin/osascript -e \'display dialog "Antigravity.app not found." with title "Antigravity DevKit" buttons {"OK"} default button "OK"\' >/dev/null 2>&1 || true',
    '  exit 1',
    'fi',
    'unset ELECTRON_RUN_AS_NODE',
    'exec /usr/bin/open -na "$TARGET_APP" --args --remote-debugging-port=0',
    '',
  ].join('\n');
}

export function isManagedLauncher(appPath) {
  try {
    const st = fs.lstatSync(appPath);
    if (st.isSymbolicLink() || !st.isDirectory()) return false;
    const markerPath = path.join(appPath, MARKER_REL);
    const mst = fs.lstatSync(markerPath);
    if (mst.isSymbolicLink() || !mst.isFile()) return false;
    const parsed = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
    return parsed?.managedBy === 'agy-ui-kit' && parsed?.bundleId === LAUNCHER_BUNDLE_ID;
  } catch {
    return false;
  }
}

export function createMacosLauncher({
  launcherDir = path.join(os.homedir(), 'Applications'),
  launcherName = DEFAULT_LAUNCHER_NAME,
  targetApp = '/Applications/Antigravity.app',
  version = '2.1.0',
} = {}) {
  if (process.platform !== 'darwin') {
    return { ok: false, error: 'macos_only' };
  }
  const safeName = launcherName.endsWith('.app') ? launcherName : `${launcherName}.app`;
  const appPath = path.join(path.resolve(launcherDir), safeName);
  assertNoSymlinkPath(launcherDir);

  if (fs.existsSync(appPath) && !isManagedLauncher(appPath)) {
    throw new Error(`Refusing to overwrite unmanaged app bundle: ${appPath}`);
  }

  const contentsDir = path.join(appPath, 'Contents');
  const macosDir = path.join(contentsDir, 'MacOS');
  const resDir = path.join(contentsDir, 'Resources');
  fs.mkdirSync(macosDir, { recursive: true });
  fs.mkdirSync(resDir, { recursive: true });

  const displayName = safeName.replace(/\.app$/i, '');
  writeFileAtomic(path.join(contentsDir, 'Info.plist'), buildInfoPlist({ displayName, version }), 0o644);
  writeFileAtomic(path.join(contentsDir, 'PkgInfo'), 'APPL????', 0o644);
  writeFileAtomic(
    path.join(appPath, MARKER_REL),
    JSON.stringify({ managedBy: 'agy-ui-kit', bundleId: LAUNCHER_BUNDLE_ID, targetApp, createdAt: new Date().toISOString() }, null, 2) + '\n',
    0o644
  );
  writeFileAtomic(path.join(macosDir, 'launch'), buildLaunchScript(targetApp), 0o755);

  return { ok: true, appPath, targetApp, bundleId: LAUNCHER_BUNDLE_ID };
}

export function removeMacosLauncher({
  launcherDir = path.join(os.homedir(), 'Applications'),
  launcherName = DEFAULT_LAUNCHER_NAME,
} = {}) {
  const safeName = launcherName.endsWith('.app') ? launcherName : `${launcherName}.app`;
  const appPath = path.join(path.resolve(launcherDir), safeName);
  if (!fs.existsSync(appPath)) {
    return { ok: true, removed: false, reason: 'not_found', appPath };
  }
  if (!isManagedLauncher(appPath)) {
    throw new Error(`Refusing to remove unmanaged app bundle: ${appPath}`);
  }
  fs.rmSync(appPath, { recursive: true, force: true });
  return { ok: true, removed: true, appPath };
}
