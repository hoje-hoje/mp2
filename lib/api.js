/* 요청 처리: POST /api  { op, ... } → { ok, ... } 또는 { ok: false, err }
 *  - 학생: board(목록 보기) · create · login · logout · save · withdraw · request · cancel · answer
 *  - 운영진: admin { key, act }  (act: list · open · notice · del · pw · save · merge · reset · unreset)
 * server.js (내 컴퓨터·Render) 와 api/index.js (Vercel) 가 같이 쓴다.
 */
'use strict';
const core = require('./core');
const { makeStore } = require('./store');

const DOMAIN = (process.env.LOGIN_DOMAIN || 'kbs.hs.kr').trim().toLowerCase().replace(/^@/, '');
const ADMIN_KEY = (process.env.ADMIN_KEY || '').trim();
const store = makeStore(process.env);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 읽기 → 고치기 → 저장. 그 사이 다른 서버가 먼저 저장했으면 처음부터 다시 (판 번호가 달라서 save 가 false)
async function attempt(fn) {
  for (let i = 0; i < 16; i++) {
    const { state, v } = await store.load();
    const s = state || core.fresh();
    const out = fn(s);
    if (await store.save(s, v)) return out;
    await sleep(10 + Math.random() * Math.min(300, 30 * (i + 1)));
  }
  throw new Error('저장이 계속 겹침');
}
// 같은 서버 안에서는 한 줄로 세워서 하나씩 (한꺼번에 몰려도 서로 겹치지 않게)
let line = Promise.resolve();
function mutate(fn) {
  const run = line.then(() => attempt(fn));
  line = run.catch(() => {});
  return run;
}
const read = async () => (await store.load()).state || core.fresh();

async function run(m) {
  if (!store) return { ok: false, err: '서버 설정이 덜 됐어요 (MONGODB_URI 가 없음). 운영진에게 말해 주세요' };
  const env = { domain: DOMAIN, adminKey: ADMIN_KEY, now: Date.now() };
  const op = String(m.op || '');
  if (op === 'board') return core.view(await read(), m.token, env);
  if (op === 'admin') {
    const gate = core.adminGate(await read(), m.key, env);
    if (gate) { if (gate.count) await mutate((s) => core.adminMiss(s, env)); return { ok: false, err: gate.err, badKey: true }; }
    if (m.act === 'pw') await core.warm(m.pw, null, env);
    if (m.act !== 'list') await mutate((s) => core.admin(s, m, env));
    return core.adminView(await read(), env);
  }
  if (!Object.prototype.hasOwnProperty.call(core.ops, op)) return { ok: false, err: '모르는 요청이에요' };
  // 느린 비밀번호 계산은 줄 서기 전에 미리 해 둔다 (그동안 다른 요청을 막지 않게)
  if (op === 'create' || op === 'save') await core.warm(m.pw, null, env);
  if (op === 'login') { const salt = core.saltOf(await read(), m.id, env); if (salt) await core.warm(m.pw, salt, env); }
  // 고친 뒤의 목록도 같이 돌려준다 (화면이 한 번 더 묻지 않게)
  return mutate((s) => {
    const r = core.ops[op](s, m, env);
    if (r.ok) r.view = core.view(s, r.token !== undefined ? r.token : m.token, env);
    return r;
  });
}

// Vercel 은 본문을 미리 읽어 req.body 에 넣어 준다 · 그냥 Node 서버에서는 직접 읽는다
function readJson(req) {
  if (req.body !== undefined) {
    const b = req.body;
    return Promise.resolve(Buffer.isBuffer(b) ? JSON.parse(b.toString('utf8')) : typeof b === 'string' ? JSON.parse(b) : b);
  }
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { body += c; if (body.length > 20000) { reject(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

async function handle(req, res) {
  const out = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(obj)); };
  if (req.method !== 'POST') return out(405, { ok: false, err: 'POST 로 보내 주세요' });
  let m;
  try { m = await readJson(req); } catch (e) { return out(400, { ok: false, err: '잘못된 요청이에요' }); }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return out(400, { ok: false, err: '잘못된 요청이에요' });
  try { out(200, await run(m)); }
  catch (e) {
    if (e instanceof core.Fail) return out(200, { ok: false, err: e.message, relog: e.relog || undefined });
    console.error('[오류]', e);
    out(500, { ok: false, err: '서버에 문제가 생겼어요. 잠시 뒤에 다시 해 주세요' });
  }
}

module.exports = { handle, run, storeKind: store ? store.kind : '없음 (MONGODB_URI 필요)' };
