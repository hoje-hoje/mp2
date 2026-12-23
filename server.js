/* 내 컴퓨터·Render 용 서버: public/ 파일 + POST /api
 *   npm install && npm start  →  http://localhost:8080  (관리자: /admin)
 * Vercel 에서는 이 파일을 안 쓴다 (public/ 은 그대로 올라가고, /api 는 api/index.js).
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const api = require('./lib/api');

const PUBLIC = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };

// 사이트를 다른 주소로 옮겼을 때: 옛 서버에 MOVED_TO=https://새주소 를 넣으면, 들어온 사람을 새 주소로 보낸다 (옛 링크가 계속 통하게)
const MOVED_TO = /^https?:\/\/[^\s/]+\/?$/.test((process.env.MOVED_TO || '').trim()) ? process.env.MOVED_TO.trim().replace(/\/$/, '') : '';

// 다른 사이트가 이 화면을 틀(iframe) 안에 넣지 못하게 (<meta> CSP 로는 못 막는다 · Vercel 은 vercel.json)
const NO_FRAME = { 'Content-Security-Policy': "frame-ancestors 'none'", 'X-Frame-Options': 'DENY' };

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (p === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); } // 깨우기(UptimeRobot)용
  if (MOVED_TO) {
    // 열어 둔 옛 화면이 보내는 요청에는 안내 글로 답한다 (새로 고치면 새 주소로 간다)
    if (p === '/api') { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ ok: false, err: '사이트 주소가 바뀌었어요. 화면을 새로 고쳐 주세요' })); }
    res.writeHead(302, { Location: MOVED_TO + (p === '/admin' ? '/admin' : '/'), 'Cache-Control': 'no-store' }); return res.end();
  }
  if (p === '/api') return api.handle(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  if (p === '/') p = '/index.html';
  if (!path.extname(p)) p += '.html'; // /admin → admin.html
  const file = path.join(PUBLIC, p);
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('없는 주소예요'); }
    const ext = path.extname(file);
    res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.woff2' ? 'public, max-age=604800' : 'no-cache', 'X-Content-Type-Options': 'nosniff', ...NO_FRAME });
    res.end(req.method === 'HEAD' ? undefined : buf);
  });
});

const PORT = +process.env.PORT || 8080;
server.listen(PORT, () => {
  console.log(`MP 2026 본선 2 팀 신청: http://localhost:${PORT}`);
  if (MOVED_TO) return console.log(`옮긴 사이트: 들어오는 사람을 모두 ${MOVED_TO} 로 보내요 (MOVED_TO)`);
  if (process.env.MOVED_TO) console.error('[주의] MOVED_TO 는 https://주소 모양이어야 해요 (지금 값은 안 씀)');
  console.log(`저장소: ${api.storeKind}`);
  if (!process.env.ADMIN_KEY) console.log('ADMIN_KEY 가 없어서 관리자 화면(/admin)은 꺼져 있어요');
  else if (api.weakKey) console.error('[주의] ADMIN_KEY 가 너무 짧아요. 아무렇게나 섞은 24자 이상으로 바꿔 주세요');
});
