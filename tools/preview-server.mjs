#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const ROOT_DIR = path.resolve(path.dirname(__filename), '..');

const ALLOWED_FILES = new Map([
  ['/', { file: path.join(ROOT_DIR, 'preview', 'index.html'), mime: 'text/html; charset=utf-8' }],
  ['/index.html', { file: path.join(ROOT_DIR, 'preview', 'index.html'), mime: 'text/html; charset=utf-8' }],
  ['/ui/pet-atlas.js', { file: path.join(ROOT_DIR, 'ui', 'pet-atlas.js'), mime: 'text/javascript; charset=utf-8' }],
  ['/ui/theme.css', { file: path.join(ROOT_DIR, 'ui', 'theme.css'), mime: 'text/css; charset=utf-8' }],
]);

const port = Number(process.env.AGY_UI_KIT_PREVIEW_PORT || 4179);

const server = http.createServer((req, res) => {
  const host = String(req.headers.host || '').toLowerCase();
  if (host && !host.startsWith('127.0.0.1:') && !host.startsWith('localhost:')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden Host');
    return;
  }
  const urlPath = (req.url || '/').split('?')[0];
  const entry = ALLOWED_FILES.get(urlPath);
  if (!entry || !fs.existsSync(entry.file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  res.writeHead(200, { 'Content-Type': entry.mime, 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(entry.file));
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[agy-ui-kit] 15-Action Mascot Preview running at http://127.0.0.1:${port}/`);
});
