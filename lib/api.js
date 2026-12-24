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
const WEAK_KEY = !!ADMIN_KEY && ADMIN_KEY.length < core.LIMIT.adminKey; // 짧은 키는 다 넣어 볼 수 있다
const store = makeStore(process.env);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 한 주소(IP)에서 너무 많이 못 하게: [몇 번, 몇 ms 안에]
// 학교 와이파이는 전교생이 주소 하나를 같이 쓸 수 있다 → 학교 전체가 한꺼번에 써도 안 걸릴 만큼 넉넉하게 잡는다.
// 서버 메모리에만 적는다: 서버가 다시 켜지면 지워지고, 서버가 여러 대면 대마다 따로 센다 (Render 는 1대라 괜찮다).
const RATE = {
  create: [20, 600e3],   // 새 팀 (만들어진 것만 셈): 10분에 20개
  slow: [60, 60e3],      // 느린 비밀번호 계산이 드는 요청 (팀 올리기·로그인·비밀번호 바꾸기): 1분에 60번
  miss: [5, 600e3],      // 한 팀에 틀린 비밀번호 (주소+팀마다 셈): 10분에 5번
  adminMiss: [10, 60e3], // 틀린 관리자 키: 1분에 10번 (ADMIN_KEY 가 짧을 때만 막는다)
};
const BUSY = '너무 여러 번 했어요. 잠시 뒤에 다시 해 주세요';
const HITS = new Map(); // '종류|주소…' → [시각…]
function recent(kind, who, now) { const a = HITS.get(kind + '|' + who); return a ? a.filter((t) => now - t < RATE[kind][1]) : []; }
const over = (kind, who, now) => recent(kind, who, now).length >= RATE[kind][0];
// 요청을 받을 때 바로 센다 (끝난 뒤에 세면, 한꺼번에 보낸 요청이 다 통과한다). 세지 말아야 했으면 unhit 으로 뺀다
function hit(kind, who, now) {
  if (HITS.size > 5000) { // 메모리가 끝없이 늘지 않게: 지난 것부터 지우고, 그래도 많으면 다 지운다
    for (const [k, a] of HITS) if (!a.length || now - a[a.length - 1] > 600e3) HITS.delete(k);
    if (HITS.size > 5000) HITS.clear();
  }
  HITS.set(kind + '|' + who, recent(kind, who, now).concat(now));
}
function unhit(kind, who, now) {
  const k = kind + '|' + who, a = HITS.get(k), i = a ? a.lastIndexOf(now) : -1;
  if (i >= 0) a.splice(i, 1);
  if (a && !a.length) HITS.delete(k);
}

// 요청을 보낸 주소. 앞단(Render 앞의 Cloudflare · Vercel)이 붙여 주는 헤더만 믿는다.
// x-forwarded-for 의 앞쪽 값은 보내는 사람이 지어낼 수 있고, 맨 뒤 값은 앞단 서버 주소일 수 있다 (그러면 모두가 한 주소로 보임).
function ipOf(req) {
  const h = req.headers || {}, first = (v) => String((Array.isArray(v) ? v[0] : v) || '').split(',')[0].trim();
  const ip = process.env.VERCEL ? first(h['x-real-ip']) || first(h['x-forwarded-for'])
    : process.env.RENDER ? first(h['cf-connecting-ip']) || first(h['true-client-ip']) || first(h['x-forwarded-for'])
    : '';
  return (ip || (req.socket && req.socket.remoteAddress) || '?').slice(0, 60);
}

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

async function route(m, ip) {
  if (!store) return { ok: false, err: '서버 설정이 덜 됐어요 (MONGODB_URI 가 없음). 운영진에게 말해 주세요' };
  const env = { domain: DOMAIN, adminKey: ADMIN_KEY, now: Date.now() }, now = env.now;
  const op = String(m.op || '');
  if (op === 'board') return core.view(await read(), m.token, env);
  if (op === 'admin') {
    if (!ADMIN_KEY) return { ok: false, err: '관리자 화면이 꺼져 있어요 (서버에 ADMIN_KEY 가 없음)', badKey: true };
    // 키가 길면 따로 막지 않는다: 맞는 키는 늘 통과한다 (남이 일부러 틀려서 운영진을 막지 못하게).
    // 키가 짧을 때만, 많이 틀린 주소를 잠깐 막는다 (다 넣어 보지 못하게).
    if (WEAK_KEY && over('adminMiss', ip, now)) return { ok: false, err: BUSY, badKey: true };
    if (!core.adminOk(m.key, env)) { if (WEAK_KEY) hit('adminMiss', ip, now); return { ok: false, err: '비밀번호가 달라요', badKey: true }; }
    if (m.act === 'pw') await core.warm(m.pw, null, env);
    if (m.act === 'open' && !m.on) { // 마감하기 전에 지금 신청 내용을 백업본으로 남긴다 (백업이 안 되면 마감도 안 한다)
      const s = await read();
      if (s.settings.open) { env.backup = 'close-' + new Date(now + 9 * 3600e3).toISOString().slice(0, 16).replace(/[T:]/g, '-'); await store.backup(env.backup, s); } // 한국 시각
    }
    if (m.act !== 'list') await mutate((s) => core.admin(s, m, env));
    // ip = 서버가 본 내 주소 (주소별 제한이 제대로 세는지 확인용) · store = 어디에 저장하나 (파일이면 서버가 다시 켜질 때 지워질 수 있다)
    return Object.assign(core.adminView(await read(), env), { ip, store: store.kind, lasting: store.lasting });
  }
  if (!Object.prototype.hasOwnProperty.call(core.ops, op)) return { ok: false, err: '모르는 요청이에요' };

  // 일단 세 두고, 세지 말아야 했으면 뺀다: 새 팀은 만들어진 것만 · 로그인은 틀린 비밀번호만 (주소+팀마다)
  const count = op === 'create' ? ['create', ip] : op === 'login' ? ['miss', ip + '|' + String(m.id || '').slice(0, 40)] : null;
  const slow = op === 'create' || op === 'login' || (op === 'save' && !!m.pw);
  if ((count && over(count[0], count[1], now)) || (slow && over('slow', ip, now))) return { ok: false, err: BUSY };
  if (slow) hit('slow', ip, now);
  if (count) hit(count[0], count[1], now);
  try {
    // 느린 비밀번호 계산은 줄 서기 전에 미리 해 둔다 (그동안 다른 요청을 막지 않게)
    const salt = op === 'login' ? core.saltOf(await read(), m.id) : null; // 로그인은 그 팀의 salt 로 (없는 팀이면 계산 안 함)
    if (slow && (salt || op !== 'login')) await core.warm(m.pw, salt, env);
    // 고친 뒤의 목록도 같이 돌려준다 (화면이 한 번 더 묻지 않게)
    const r = await mutate((s) => {
      const r = core.ops[op](s, m, env);
      if (r.ok) r.view = core.view(s, r.token !== undefined ? r.token : m.token, env);
      return r;
    });
    if (op === 'login') unhit(count[0], count[1], now);
    return r;
  } catch (e) { // 틀린 비밀번호는 저장하지 않고 여기 메모리에만 남는다
    if (count && !e.wrongPw) unhit(count[0], count[1], now);
    throw e;
  }
}
// 학생이 고칠 수 있는 잘못(Fail)은 안내 글로 돌려준다
async function run(m, ip) {
  try { return await route(m, String(ip || '?')); }
  catch (e) { if (e instanceof core.Fail) return { ok: false, err: e.message, relog: e.relog || undefined, stale: e.stale || undefined }; throw e; }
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
  try { out(200, await run(m, ipOf(req))); }
  catch (e) {
    console.error('[오류]', e);
    out(500, { ok: false, err: '서버에 문제가 생겼어요. 잠시 뒤에 다시 해 주세요' });
  }
}

module.exports = { handle, run, ipOf, RATE, weakKey: WEAK_KEY, storeKind: store ? store.kind : '없음 (MONGODB_URI 필요)' };
