// チョーク決闘 ローカルログサーバー（設計: docs/logging-design.md）
// - www/ を配信し、POST /api/log で受け取ったログを logs/ に書く
// - 127.0.0.1 だけで待ち受けるので、このPCの中からしか届かない
// 使い方: node tools/log-server.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WWW = path.join(ROOT, 'www');
const LOGS = path.join(ROOT, 'logs');
const PORT = Number(process.argv[2] || process.env.PORT || 8787);
const HOST = '127.0.0.1';
const MAX_BODY = 5 * 1024 * 1024;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

fs.mkdirSync(LOGS, { recursive: true });
const sessions = new Map();  // sid -> { dir, lines, types, startedAt }

function sessionDir(sid) {
  let s = sessions.get(sid);
  if (!s) {
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const dir = path.join(LOGS, `${stamp}_${sid}`);
    fs.mkdirSync(dir, { recursive: true });
    s = { dir, lines: 0, types: {}, startedAt: new Date().toISOString(), env: null, matches: new Set() };
    sessions.set(sid, s);
    console.log(`[log] 新しいセッション ${sid} → ${path.relative(ROOT, dir)}`);
  }
  return s;
}

function handleLog(req, res, sid) {
  let size = 0; const chunks = [];
  req.on('data', c => { size += c.length; if (size > MAX_BODY) { res.writeHead(413).end(); req.destroy(); } else chunks.push(c); });
  req.on('end', () => {
    if (size > MAX_BODY) return;
    const s = sessionDir(sid);
    fs.mkdirSync(s.dir, { recursive: true });  // 途中でフォルダを消されても書けるように
    const lines = Buffer.concat(chunks).toString('utf8').split('\n').filter(Boolean);
    const good = [];
    for (const line of lines) {
      let o; try { o = JSON.parse(line); } catch { continue; }
      good.push(line); s.lines++; s.types[o.type] = (s.types[o.type] || 0) + 1;
      if (o.type === 'session_start') s.env = o;
      if (o.type === 'match_summary' && o.summary && /^[a-z0-9]{1,40}$/.test(o.summary.matchId || '')) {
        s.matches.add(o.summary.matchId);
        fs.writeFileSync(path.join(s.dir, `summary-${o.summary.matchId}.json`), JSON.stringify(o.summary, null, 2));
      }
      if (o.type === 'match_end') console.log(`[log] ${sid} 試合おわり: ${o.result} ${o.score?.join(' - ')}（${o.sec}秒）`);
      if (o.type === 'error') console.log(`[log] ${sid} エラー: ${o.msg}`);
    }
    if (good.length) fs.appendFileSync(path.join(s.dir, 'events.jsonl'), good.join('\n') + '\n');
    fs.writeFileSync(path.join(s.dir, 'session.json'), JSON.stringify({ sid, startedAt: s.startedAt, updatedAt: new Date().toISOString(),
      lines: s.lines, types: s.types, matches: [...s.matches], env: s.env && s.env.env, version: s.env && s.env.version }, null, 2));
    res.writeHead(204).end();
  });
}

function serveStatic(req, res) {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(WWW, p));
  if (!file.startsWith(WWW + path.sep)) return res.writeHead(403).end();
  fs.readFile(file, (err, buf) => {
    if (err) return res.writeHead(404).end('not found');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(buf);
  });
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/ping') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ playlog: true }));
  if (url.pathname === '/api/log' && req.method === 'POST') {
    const sid = url.searchParams.get('sid') || '';
    if (!/^[a-z0-9]{4,40}$/.test(sid)) return res.writeHead(400).end('bad sid');
    return handleLog(req, res, sid);
  }
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res);
  res.writeHead(405).end();
}).listen(PORT, HOST, () => {
  console.log(`チョーク決闘（ログあり）: http://${HOST}:${PORT}/`);
  console.log(`ログの保存先: ${path.relative(process.cwd(), LOGS) || LOGS}/  （止めるときは Ctrl+C）`);
});
