// Clean-room read-only watcher for documented ~/.gemini/antigravity/brain/ conversation & subagent metadata.
// Zero external dependencies, fail-closed on unreadable paths, mtime-cached JSON reads for low-overhead polling.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseModelSignal, resolveModelTheme } from './agy-signals.mjs';

const DEFAULT_BRAIN_DIR = path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
const DEFAULT_STALE_WINDOW_MS = 20 * 60 * 1000;

const jsonCache = new Map(); // filePath -> { mtimeMs, size, data }

function readJsonCached(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return null;
    const hit = jsonCache.get(filePath);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
      return { data: hit.data, mtimeMs: st.mtimeMs };
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (jsonCache.size > 4000) jsonCache.clear();
    jsonCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, data: parsed });
    return { data: parsed, mtimeMs: st.mtimeMs };
  } catch {
    return null;
  }
}

function readFileTailUtf8(filePath, maxBytes = 24576) {
  let fd = null;
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size === 0) return { text: '', mtimeMs: st.mtimeMs };
    const start = Math.max(0, st.size - maxBytes);
    const len = st.size - start;
    const buf = Buffer.allocUnsafe(len);
    fd = fs.openSync(filePath, 'r');
    const bytesRead = fs.readSync(fd, buf, 0, len, start);
    return { text: buf.subarray(0, bytesRead).toString('utf8'), mtimeMs: st.mtimeMs };
  } catch {
    return { text: '', mtimeMs: 0 };
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function parseTimestampMs(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

function inspectTranscriptTail(transcriptPath, maxBytes = 24576) {
  const { text, mtimeMs } = readFileTailUtf8(transcriptPath, maxBytes);
  if (!text) {
    return { modelName: '', latestStatus: '', latestStepTs: mtimeMs, mtimeMs };
  }
  const lines = text.split('\n');
  let plannerModel = '';
  let anyModel = '';
  let latestStatus = '';
  let latestStepTs = 0;

  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line || !line.startsWith('{') || !line.endsWith('}')) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    if (!latestStatus && typeof obj.status === 'string') {
      latestStatus = obj.status;
    }
    if (!latestStepTs) {
      const ts = parseTimestampMs(obj.created_at || obj.timestamp);
      if (ts > 0) latestStepTs = ts;
    }
    if (typeof obj.model === 'string' && obj.model.trim()) {
      if (!anyModel) anyModel = obj.model.trim();
      if (!plannerModel && obj.type === 'PLANNER_RESPONSE') {
        plannerModel = obj.model.trim();
      }
    }
    if (plannerModel && latestStatus && latestStepTs) break;
  }

  return {
    modelName: plannerModel || anyModel,
    latestStatus,
    latestStepTs: latestStepTs || mtimeMs,
    mtimeMs,
  };
}

function isSafeConversationId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9._-]{3,128}$/.test(id) && !id.includes('..');
}

function readSwarmMembersMap(convDir) {
  const membersPath = path.join(convDir, '.system_generated', 'swarm', 'members.json');
  const cached = readJsonCached(membersPath);
  if (!cached || !cached.data || typeof cached.data !== 'object') return null;
  const raw =
    cached.data.members && typeof cached.data.members === 'object' && !Array.isArray(cached.data.members)
      ? cached.data.members
      : cached.data;
  return { members: raw, mtimeMs: cached.mtimeMs };
}

function collectKnownChildIds(brainDir, dirNames) {
  const childIds = new Set();
  for (const name of dirNames) {
    const convDir = path.join(brainDir, name);
    const sw = readSwarmMembersMap(convDir);
    if (sw) {
      for (const [mName, m] of Object.entries(sw.members)) {
        if (mName === 'coordinator' || m?.role === 'coordinator') continue;
        if (m && typeof m.conversation_id === 'string' && m.conversation_id) {
          childIds.add(m.conversation_id);
        }
      }
    }
    const subDir = path.join(convDir, '.system_generated', 'subagents');
    try {
      if (fs.existsSync(subDir)) {
        for (const f of fs.readdirSync(subDir)) {
          if (!f.endsWith('.json')) continue;
          const subCached = readJsonCached(path.join(subDir, f));
          const cid = subCached?.data?.conversationId || path.basename(f, '.json');
          if (cid && cid !== name) childIds.add(String(cid));
        }
      }
    } catch {}
  }
  return childIds;
}

function resolveRootConversationId(brainDir, activeConversationId, allowFallbackLatest = true) {
  if (isSafeConversationId(activeConversationId)) {
    const candidateDir = path.join(brainDir, activeConversationId);
    const transcriptPath = path.join(candidateDir, '.system_generated', 'logs', 'transcript.jsonl');
    const membersPath = path.join(candidateDir, '.system_generated', 'swarm', 'members.json');
    if (fs.existsSync(transcriptPath) || fs.existsSync(membersPath)) {
      return activeConversationId;
    }
    if (!allowFallbackLatest) return '';
  } else if (!allowFallbackLatest) {
    return '';
  }

  let dirNames = [];
  try {
    dirNames = fs
      .readdirSync(brainDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && isSafeConversationId(d.name))
      .map((d) => d.name);
  } catch {
    return null;
  }
  if (!dirNames.length) return null;

  const childIds = collectKnownChildIds(brainDir, dirNames);
  let bestId = null;
  let bestMtime = -1;

  for (const name of dirNames) {
    if (childIds.has(name)) continue;
    const convDir = path.join(brainDir, name);
    const transcriptPath = path.join(convDir, '.system_generated', 'logs', 'transcript.jsonl');
    const membersPath = path.join(convDir, '.system_generated', 'swarm', 'members.json');
    let mtime = -1;
    try {
      if (fs.existsSync(transcriptPath)) {
        mtime = Math.max(mtime, fs.statSync(transcriptPath).mtimeMs);
      }
      if (fs.existsSync(membersPath)) {
        mtime = Math.max(mtime, fs.statSync(membersPath).mtimeMs);
      }
    } catch {}
    if (mtime > bestMtime) {
      bestMtime = mtime;
      bestId = name;
    }
  }
  return bestId;
}

function readLatestMessagesBySender(convDir) {
  const msgDir = path.join(convDir, '.system_generated', 'messages');
  const bySender = new Map();
  let files = [];
  try {
    if (!fs.existsSync(msgDir)) return bySender;
    files = fs.readdirSync(msgDir).filter((f) => f.endsWith('.json') && f !== 'read.json');
  } catch {
    return bySender;
  }
  for (const f of files) {
    const cached = readJsonCached(path.join(msgDir, f));
    if (!cached || !cached.data || typeof cached.data !== 'object') continue;
    const sender = typeof cached.data.sender === 'string' ? cached.data.sender : '';
    if (!sender) continue;
    const ts = parseTimestampMs(cached.data.timestamp || cached.data.created_at) || cached.mtimeMs;
    const prev = bySender.get(sender) || 0;
    if (ts > prev) bySender.set(sender, ts);
  }
  return bySender;
}

function readLatestInboundMessageTs(subConvDir) {
  const msgDir = path.join(subConvDir, '.system_generated', 'messages');
  let maxTs = 0;
  let files = [];
  try {
    if (!fs.existsSync(msgDir)) return 0;
    files = fs.readdirSync(msgDir).filter((f) => f.endsWith('.json') && f !== 'read.json');
  } catch {
    return 0;
  }
  for (const f of files) {
    const cached = readJsonCached(path.join(msgDir, f));
    if (!cached || !cached.data || typeof cached.data !== 'object') continue;
    const ts = parseTimestampMs(cached.data.timestamp || cached.data.created_at) || cached.mtimeMs;
    if (ts > maxTs) maxTs = ts;
  }
  return maxTs;
}

export function readAgyHostSnapshot({
  brainDir = DEFAULT_BRAIN_DIR,
  activeConversationId = null,
  allowFallbackLatest = true,
  nowMs = Date.now(),
  staleWindowMs = DEFAULT_STALE_WINDOW_MS,
} = {}) {
  const emptyConvId = allowFallbackLatest
    ? null
    : (isSafeConversationId(activeConversationId) ? activeConversationId : '');
  const empty = {
    conversationId: emptyConvId,
    modelName: '',
    modelTheme: 'starlight',
    isMaxTier: false,
    subagents: [],
  };
  if (!allowFallbackLatest && !activeConversationId) return empty;
  if (!brainDir || !fs.existsSync(brainDir)) return empty;

  const conversationId = resolveRootConversationId(brainDir, activeConversationId, allowFallbackLatest);
  if (!conversationId) return empty;

  const convDir = path.join(brainDir, conversationId);
  const transcriptPath = path.join(convDir, '.system_generated', 'logs', 'transcript.jsonl');
  const mainTranscript = inspectTranscriptTail(transcriptPath, 24576);
  const parsedMain = parseModelSignal(mainTranscript.modelName);

  const subagents = [];
  const seenIds = new Set();

  // 1. Swarm workers from .system_generated/swarm/members.json
  const sw = readSwarmMembersMap(convDir);
  if (sw) {
    for (const [name, m] of Object.entries(sw.members)) {
      if (!m || typeof m !== 'object') continue;
      if (name === 'coordinator' || m.role === 'coordinator') continue;
      const id = String(m.conversation_id || name);
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const model = String(m.applied_model || m.model || m.desired_model || parsedMain.modelName || '');
      const active = Boolean(!m.killed && m.wake_mode === 'working');
      subagents.push({
        id,
        label: String(name),
        model,
        theme: resolveModelTheme(model),
        active,
        kind: 'swarm',
      });
    }
  }

  // 2. Non-swarm subagents from .system_generated/subagents/*.json
  const subDir = path.join(convDir, '.system_generated', 'subagents');
  let subFiles = [];
  try {
    if (fs.existsSync(subDir)) {
      subFiles = fs.readdirSync(subDir).filter((f) => f.endsWith('.json'));
    }
  } catch {}

  if (subFiles.length > 0) {
    const latestDeliveryBySender = readLatestMessagesBySender(convDir);
    for (const f of subFiles) {
      const cached = readJsonCached(path.join(subDir, f));
      if (!cached || !cached.data || typeof cached.data !== 'object') continue;
      const d = cached.data;
      const id = String(d.conversationId || path.basename(f, '.json'));
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);

      const label = String(
        d.subagentDescriptor?.role ||
        d.subagentDescriptor?.typeName ||
        id.slice(0, 8)
      );
      const subConvDir = isSafeConversationId(id) ? path.join(brainDir, id) : '';
      const subTr = subConvDir
        ? inspectTranscriptTail(path.join(subConvDir, '.system_generated', 'logs', 'transcript.jsonl'), 12288)
        : { modelName: '', latestStatus: '', latestStepTs: 0, mtimeMs: 0 };
      const subInboundTs = subConvDir ? readLatestInboundMessageTs(subConvDir) : 0;
      const model = subTr.modelName || parsedMain.modelName || '';

      let active = false;
      if (d.state !== 'SUBAGENT_STATE_KILLED') {
        const lastDeliveryTs = latestDeliveryBySender.get(id) || 0;
        const stepOrMsgTs = Math.max(subTr.latestStepTs || 0, subInboundTs || 0);
        const lastActivityTs = Math.max(stepOrMsgTs, cached.mtimeMs || 0);
        const isRecent = lastActivityTs > 0 && nowMs - lastActivityTs <= staleWindowMs;
        const hasIncompleteStep = Boolean(subTr.latestStatus && subTr.latestStatus !== 'DONE' && isRecent);
        const invokedSinceDelivery =
          isRecent &&
          (lastDeliveryTs === 0
            ? !subTr.latestStatus || subTr.latestStatus !== 'DONE' || subInboundTs > (subTr.latestStepTs || 0) + 500
            : stepOrMsgTs > lastDeliveryTs + 500);
        active = hasIncompleteStep || invokedSinceDelivery;
      }

      subagents.push({
        id,
        label,
        model,
        theme: resolveModelTheme(model),
        active,
        kind: 'subagent',
      });
    }
  }

  return {
    conversationId,
    modelName: parsedMain.modelName,
    modelTheme: parsedMain.theme,
    isMaxTier: parsedMain.isMaxTier,
    subagents,
  };
}
