/* MP 2026 본선 2 · 팀 신청 규칙
 *  - 한 팀 = 정확히 6명. 덜 모인 팀도 올릴 수 있고, 다른 팀과 합쳐서 6명을 채운다.
 *  - 합치기: 한 팀이 요청 → 상대 팀장이 수락 → 사람이 더 많은 팀으로 합쳐짐 (같으면 요청 받은 팀으로)
 *  - 상태 = 평범한 객체 하나 (저장은 lib/store.js). 여기 함수들은 상태를 고치고 결과를 돌려준다.
 *  - 학생이 고칠 수 있는 잘못 = fail('안내 글') → 화면에 그 글이 나오고 저장은 안 함.
 */
'use strict';
const crypto = require('crypto');
const scrypt = require('util').promisify(crypto.scrypt);

const SIZE = 6; // 한 팀 인원
const LIMIT = { team: 16, intro: 120, name: 20, msg: 100, pwMin: 6, pwMax: 40, teams: 300, out: 5, toks: 20, log: 300, notice: 300, adminKey: 20 };

class Fail extends Error {}
const fail = (msg, extra) => { throw Object.assign(new Fail(msg), extra || {}); };

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const newId = () => crypto.randomBytes(6).toString('hex');
const newToken = () => crypto.randomBytes(24).toString('hex');
// 비밀번호 해시는 일부러 느리다. 한 요청 안에서는 한 번만 계산하게 env.memo 에 적어 둔다
// (api.js 가 warm 으로 미리 계산해 두면, 저장이 겹쳐 다시 돌 때도 또 계산하지 않는다)
function hashPw(pw, salt, env) {
  const M = env.memo || (env.memo = new Map()), k = salt + ':' + pw;
  if (!M.has(k)) M.set(k, crypto.scryptSync(String(pw), salt, 32).toString('hex'));
  return M.get(k);
}
const newSalt = (env) => env.salt || (env.salt = crypto.randomBytes(12).toString('hex')); // 요청 하나에 새 비밀번호는 하나
async function warm(pw, salt, env) {
  pw = String(pw == null ? '' : pw);
  if (!pw || pw.length > LIMIT.pwMax) return;
  salt = salt || newSalt(env);
  (env.memo || (env.memo = new Map())).set(salt + ':' + pw, (await scrypt(pw, salt, 32)).toString('hex'));
}
// 글자 다듬기: 보이지 않는 글자·줄바꿈 → 빈칸 하나
const clean = (s) => String(s == null ? '' : s).normalize('NFC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
const nameKey = (s) => clean(s).toLowerCase().replace(/\s/g, ''); // 팀 이름 겹침 확인 (띄어쓰기·대소문자 무시)
// 다른 학생에게 보이는 이름: 가운데를 가린다 (김민수 → 김*수)
const mask = (n) => { const c = Array.from(String(n)); return c.length <= 1 ? '*' : c.length === 2 ? c[0] + '*' : c[0] + '*'.repeat(c.length - 2) + c[c.length - 1]; };

function fresh() {
  return { ver: 1, settings: { open: true, notice: '' }, teams: {}, reqs: [], moved: {}, log: [] };
}
// id 로 팀 찾기 (없으면 null · '__proto__' 같은 이름으로 엉뚱한 걸 못 꺼내게 자기 것만)
const teamOf = (state, id) => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(state.teams, id) ? state.teams[id] : null);
function log(state, now, s) { state.log.push({ t: now, s }); if (state.log.length > LIMIT.log) state.log = state.log.slice(-LIMIT.log); }

// ---- 입력 확인
// 학교 계정 = 메일 @ 앞부분 (예: 33_01). 3301 → 33_01 (본선 1 로그인과 같게)
function normAcct(raw, domain) {
  let s = String(raw == null ? '' : raw).trim().toLowerCase();
  const at = s.indexOf('@');
  if (at >= 0) { if (s.slice(at + 1) !== domain) fail(`학교 계정(@${domain})만 쓸 수 있어요`); s = s.slice(0, at); }
  if (/^\d{4}$/.test(s)) s = s.slice(0, 2) + '_' + s.slice(2);
  if (!/^[a-z0-9][a-z0-9._-]{0,29}$/.test(s)) fail('학교 계정을 다시 확인해 주세요 (예: 33_01)');
  return s;
}
function readMembers(list, domain) {
  if (!Array.isArray(list) || !list.length) fail('팀원을 한 명 이상 적어 주세요');
  if (list.length > SIZE) fail(`한 팀은 ${SIZE}명까지예요`);
  const seen = new Set();
  return list.map((m, i) => {
    const who = i === 0 ? '팀장' : `${i + 1}번째 팀원`;
    const n = clean(m && m.n);
    if (!n) fail(`${who}의 이름을 적어 주세요`);
    if (n.length > LIMIT.name) fail(`${who}의 이름이 너무 길어요 (${LIMIT.name}자까지)`);
    let a; try { a = normAcct(m && m.a, domain); } catch (e) { if (e instanceof Fail) fail(`${who}: ${e.message}`); throw e; }
    if (seen.has(a)) fail(`같은 계정(${a})이 두 번 들어갔어요`);
    seen.add(a);
    return { a, n };
  });
}
function readName(state, raw, exceptId) {
  const name = clean(raw);
  if (!name) fail('팀 이름을 적어 주세요');
  if (name.length > LIMIT.team) fail(`팀 이름은 ${LIMIT.team}자까지예요`);
  const k = nameKey(name);
  for (const t of Object.values(state.teams)) if (t.id !== exceptId && nameKey(t.name) === k) fail(`'${t.name}' 팀이 이미 있어요. 다른 이름으로 해 주세요`);
  return name;
}
function readIntro(raw) { const s = clean(raw); if (s.length > LIMIT.intro) fail(`소개는 ${LIMIT.intro}자까지예요`); return s; }
// 누구나 먼저 넣어 볼 비밀번호: 같은 글자만 · 123456 같은 차례 · 아주 흔한 것
const EASY = ['password', 'qwerty', 'asdfgh', 'zxcvbn', 'abc123', '123123', '112233', '121212', '123qwe', '1q2w3e', 'iloveyou'];
const easyPw = (pw) => { const s = pw.toLowerCase(); return /^(.)\1*$/.test(s) || '01234567890123456789 09876543210987654321 abcdefghijklmnopqrstuvwxyz'.includes(s) || EASY.some((w) => s.startsWith(w)); };
function readPw(raw) {
  const pw = String(raw == null ? '' : raw);
  if (pw.length < LIMIT.pwMin) fail(`팀 비밀번호는 ${LIMIT.pwMin}자 이상으로 해 주세요`);
  if (pw.length > LIMIT.pwMax) fail(`팀 비밀번호는 ${LIMIT.pwMax}자까지예요`);
  if (easyPw(pw)) fail('너무 쉬운 비밀번호예요. 남이 맞히기 어려운 걸로 해 주세요');
  return pw;
}
// 한 사람은 한 팀에만. 어느 팀인지는 운영진에게만 알려 준다 (계정을 차례로 넣어 '누가 어느 팀'인지 캐내지 못하게)
function checkFree(state, members, exceptId, showTeam) {
  for (const t of Object.values(state.teams)) {
    if (t.id === exceptId) continue;
    for (const m of members) if (t.members.some((q) => q.a === m.a)) fail(`${m.n}(${m.a})님은 이미 ${showTeam ? `'${t.name}'` : '다른'} 팀에 있어요`);
  }
}
const mustOpen = (state) => { if (!state.settings.open) fail('팀 신청이 마감됐어요'); };
// upd = 팀이 마지막으로 바뀐 때. 바뀔 때마다 꼭 커진다 → 옛 화면으로 저장하는 것을 막는 데도 쓴다 (save)
function touch(t, now) { t.upd = Math.max(now, (t.upd || 0) + 1); if (t.members.length === SIZE) { if (!t.fullAt) t.fullAt = now; } else t.fullAt = 0; }
// 인원이 바뀌면: 합쳐서 6명이 넘는 요청·없어진 팀의 요청을 지운다. 없어진 팀을 가리키는 기기(moved)도 지운다
function prune(state) {
  const n = (id) => (teamOf(state, id) ? state.teams[id].members.length : SIZE + 1);
  state.reqs = state.reqs.filter((r) => n(r.from) + n(r.to) <= SIZE);
  for (const [h, mv] of Object.entries(state.moved)) if (!teamOf(state, mv.to)) delete state.moved[h];
}

// ---- 로그인 (팀 비밀번호 → 이 기기에 남는 토큰)
// 기기는 두 가지: 팀장 기기 (t.toks · 팀 비밀번호로 로그인 · 다 할 수 있음)
//               합쳐져 들어온 팀의 기기 (state.moved · 합쳐진 팀을 볼 수만 있음 · 합쳐도 로그인이 안 풀리게)
function who(state, token) {
  if (!token) return null;
  const h = sha(token);
  for (const t of Object.values(state.teams)) if (t.toks.includes(h)) return { t, lead: true };
  const mv = Object.prototype.hasOwnProperty.call(state.moved, h) ? state.moved[h] : null, t = mv && teamOf(state, mv.to);
  return t ? { t, lead: false, mv } : null;
}
function need(state, token) {
  const w = who(state, token);
  if (!w) fail('다시 로그인해 주세요', { relog: true });
  if (!w.lead) fail('팀장만 할 수 있어요. 팀장에게 부탁해 주세요');
  return w.t;
}
function setPw(t, pw, keepHash, env) { t.salt = newSalt(env); t.hash = hashPw(pw, t.salt, env); t.toks = keepHash ? [keepHash] : []; }
// 로그인하려는 팀의 salt (없는 팀이면 null) → api.js 가 미리 계산할 때 씀
const saltOf = (state, id) => { const t = teamOf(state, id); return t ? t.salt : null; };
// 팀 비밀번호가 맞나. 틀린 횟수는 여기서 안 센다 → api.js 가 주소(IP)별로 메모리에서 센다 (틀릴 때마다 저장하지 않게)
function pwOk(state, m, env) {
  const t = teamOf(state, m.id), pw = String(m.pw == null ? '' : m.pw);
  return !!t && !!pw && pw.length <= LIMIT.pwMax && safeEq(hashPw(pw, t.salt, env), t.hash);
}

// ---- 화면에 보내는 모양
const pub = (t) => ({ id: t.id, name: t.name, intro: t.intro, n: t.members.length, names: t.members.map((m) => mask(m.n)), at: t.at });
// 합치면 남는 팀: 사람이 더 많은 쪽 (같으면 요청 받은 쪽)
const keeper = (from, to) => (from.members.length > to.members.length ? from : to);
function mine(state, t, w) {
  const T = state.teams, base = { id: t.id, name: t.name, intro: t.intro, n: t.members.length, members: t.members.map((m) => ({ a: m.a, n: m.n })), upd: t.upd, lead: w.lead };
  // 합쳐져 들어온 팀의 기기: 팀을 볼 수만 있다 (joined = 어느 팀이 언제 합쳐졌나 → 화면이 한 번 알려 줌)
  if (!w.lead) return Object.assign(base, { joined: { was: w.mv.was, at: w.mv.at }, incoming: [], outgoing: [] });
  return Object.assign(base, {
    // 받은 요청: 누가 오려는지 알 수 있게 그 팀 이름을 다 보여 준다
    incoming: state.reqs.filter((r) => r.to === t.id && T[r.from]).map((r) => ({ id: r.id, msg: r.msg, at: r.at, team: Object.assign(pub(T[r.from]), { names: T[r.from].members.map((m) => m.n) }), keep: keeper(T[r.from], t).id })),
    outgoing: state.reqs.filter((r) => r.from === t.id && T[r.to]).map((r) => ({ id: r.id, msg: r.msg, at: r.at, team: pub(T[r.to]), keep: keeper(t, T[r.to]).id })),
  });
}
function view(state, token, env) {
  const teams = Object.values(state.teams).map(pub).sort((a, b) => (a.n === SIZE) - (b.n === SIZE) || b.n - a.n || a.at - b.at);
  const out = { ok: true, size: SIZE, open: !!state.settings.open, notice: state.settings.notice || '', domain: env.domain, teams };
  if (token) {
    const w = who(state, token);
    if (w) out.my = mine(state, w.t, w);
    else out.relog = true; // 토큰이 더는 안 맞음 (팀 삭제·비밀번호 바뀜)
  }
  return out;
}

// ---- 학생이 하는 일
function create(state, m, env) {
  mustOpen(state);
  if (Object.keys(state.teams).length >= LIMIT.teams) fail('팀이 너무 많아요. 운영진에게 말해 주세요');
  const name = readName(state, m.name, null), pw = readPw(m.pw), intro = readIntro(m.intro), members = readMembers(m.members, env.domain);
  checkFree(state, members, null);
  const id = newId(), token = newToken();
  const t = state.teams[id] = { id, name, intro, members, salt: '', hash: '', toks: [], at: env.now, upd: env.now, fullAt: 0 };
  setPw(t, pw, sha(token), env); touch(t, env.now);
  log(state, env.now, `새 팀 '${name}' (${members.length}명)`);
  return { ok: true, token, id };
}
function login(state, m, env) {
  const t = teamOf(state, m.id);
  if (!t) fail('그 팀을 찾을 수 없어요');
  if (!pwOk(state, m, env)) fail('비밀번호가 달라요', { wrongPw: true });
  const token = newToken();
  t.toks = t.toks.concat(sha(token)).slice(-LIMIT.toks);
  return { ok: true, token, id: t.id };
}
function logout(state, m) {
  const w = who(state, m.token), h = sha(m.token);
  if (w && w.lead) w.t.toks = w.t.toks.filter((x) => x !== h);
  else if (w) delete state.moved[h];
  return { ok: true, token: '' };
}
// 팀 이름·소개·팀원 고치기 (첫 줄 = 팀장). 운영진은 team 을 직접 넘긴다
function save(state, m, env, team) {
  if (!team) mustOpen(state);
  const t = team || need(state, m.token);
  // 창을 연 뒤에 팀이 바뀌었으면 (합쳐졌거나 다른 기기에서 고침) 저장하지 않는다: 옛 팀원 줄로 덮어쓰면 그 사이 들어온 팀원이 빠진다
  if (m.upd !== t.upd) fail('그 사이에 팀이 바뀌었어요. 화면을 새로 고친 뒤 다시 고쳐 주세요', { stale: true });
  const name = readName(state, m.name, t.id), intro = readIntro(m.intro), members = readMembers(m.members, env.domain);
  checkFree(state, members, t.id, !!team);
  const pw = !team && m.pw ? readPw(m.pw) : null;
  const was = t.members.map((q) => q.a), now = members.map((q) => q.a);
  const out = was.filter((a) => !now.includes(a)), add = now.filter((a) => !was.includes(a));
  if (out.length || add.length || t.name !== name) log(state, env.now, `${team ? '운영진: ' : ''}'${t.name}' 고침` + (t.name !== name ? ` · 새 이름 '${name}'` : '') + (out.length ? ` · 빠짐 ${out.join(', ')}` : '') + (add.length ? ` · 들어옴 ${add.join(', ')}` : '') + ` (${members.length}명)`);
  Object.assign(t, { name, intro, members });
  if (pw) setPw(t, pw, sha(m.token), env); // 비밀번호를 바꾸면 다른 기기는 로그아웃
  touch(t, env.now); prune(state);
  return { ok: true };
}
function withdraw(state, m, env) {
  mustOpen(state);
  const t = need(state, m.token);
  delete state.teams[t.id]; prune(state);
  log(state, env.now, `팀 삭제 '${t.name}' (${t.members.length}명 · 팀장이 지움)`);
  return { ok: true, token: '' };
}
function request(state, m, env) {
  mustOpen(state);
  const t = need(state, m.token), to = teamOf(state, m.to);
  if (!to || to.id === t.id) fail('그 팀을 찾을 수 없어요. 새로 고쳐 주세요');
  if (t.members.length >= SIZE) fail(`우리 팀은 이미 ${SIZE}명이에요`);
  if (to.members.length >= SIZE) fail(`그 팀은 이미 ${SIZE}명이에요`);
  const sum = t.members.length + to.members.length;
  if (sum > SIZE) fail(`합치면 ${sum}명이라 안 돼요 (한 팀 ${SIZE}명)`);
  if (state.reqs.some((r) => r.from === t.id && r.to === to.id)) fail('이미 요청을 보냈어요');
  if (state.reqs.some((r) => r.from === to.id && r.to === t.id)) fail('그 팀이 먼저 요청을 보냈어요. 받은 요청에서 수락해 주세요');
  if (state.reqs.filter((r) => r.from === t.id).length >= LIMIT.out) fail(`요청은 한 번에 ${LIMIT.out}개까지 보낼 수 있어요. 먼저 보낸 요청을 취소해 주세요`);
  const msg = clean(m.msg);
  if (msg.length > LIMIT.msg) fail(`한마디는 ${LIMIT.msg}자까지예요`);
  state.reqs.push({ id: newId(), from: t.id, to: to.id, msg, at: env.now });
  return { ok: true };
}
function cancel(state, m) {
  const t = need(state, m.token);
  state.reqs = state.reqs.filter((r) => !(r.id === m.id && r.from === t.id));
  return { ok: true };
}
function merge(state, keep, gone, env, why) {
  const sum = keep.members.length + gone.members.length;
  if (sum > SIZE) fail(`합치면 ${sum}명이라 안 돼요 (한 팀 ${SIZE}명)`);
  log(state, env.now, `합침 '${gone.name}' (${gone.members.length}명) → '${keep.name}' (${keep.members.length}명) = ${sum}명${why ? ' · ' + why : ''}`);
  keep.members = keep.members.concat(gone.members);
  // 없어지는 팀의 기기는 합쳐진 팀을 계속 본다 (로그인이 풀리지 않게). 전에 그 팀으로 들어왔던 기기도 같이 옮긴다
  for (const mv of Object.values(state.moved)) if (mv.to === gone.id) mv.to = keep.id;
  for (const h of gone.toks) state.moved[h] = { to: keep.id, was: gone.name, at: env.now };
  delete state.teams[gone.id];
  touch(keep, env.now); prune(state);
}
function answer(state, m, env) {
  const t = need(state, m.token), r = state.reqs.find((q) => q.id === m.id && q.to === t.id), from = r && teamOf(state, r.from);
  if (!r || !from) fail('그 요청이 없어졌어요. 새로 고쳐 주세요');
  if (!m.accept) { state.reqs = state.reqs.filter((q) => q !== r); return { ok: true }; }
  mustOpen(state);
  const keep = keeper(from, t), gone = keep === t ? from : t;
  merge(state, keep, gone, env);
  // 우리 팀이 상대 팀으로 들어갔으면 이 기기는 합쳐진 팀을 보기만 하는 기기가 된다 (who)
  return { ok: true, into: keep.name, n: keep.members.length };
}

// ---- 운영진 (ADMIN_KEY)
// 틀린 횟수는 api.js 가 주소(IP)별로 센다. 맞는 키는 늘 통과 (남이 일부러 틀려서 운영진을 막지 못하게)
const adminOk = (key, env) => !!env.adminKey && safeEq(sha(key), sha(env.adminKey));
function adminView(state, env) {
  const T = state.teams;
  return {
    ok: true, size: SIZE, open: !!state.settings.open, notice: state.settings.notice || '', domain: env.domain,
    teams: Object.values(T).sort((a, b) => (b.members.length === SIZE) - (a.members.length === SIZE) || b.members.length - a.members.length || a.at - b.at)
      .map((t) => ({ id: t.id, name: t.name, intro: t.intro, n: t.members.length, at: t.at, upd: t.upd, fullAt: t.fullAt, members: t.members.map((m) => ({ a: m.a, n: m.n, email: m.a + '@' + env.domain })) })),
    reqs: state.reqs.filter((r) => T[r.from] && T[r.to]).map((r) => ({ from: T[r.from].name, to: T[r.to].name, msg: r.msg, at: r.at })),
    log: state.log.slice(-100).reverse(),
    trash: state.trash ? { at: state.trash.at, teams: Object.keys(state.trash.teams).length } : null, // 방금 초기화한 것 (되돌릴 수 있음)
    weakKey: String(env.adminKey || '').length < LIMIT.adminKey, // ADMIN_KEY 가 짧으면 화면에 알림
  };
}
function admin(state, m, env) {
  const team = () => teamOf(state, m.id) || fail('그 팀이 없어요. 새로 고쳐 주세요');
  switch (m.act) {
    case 'open': state.settings.open = !!m.on; log(state, env.now, m.on ? '운영진: 신청 열기' : '운영진: 신청 마감' + (env.backup ? ` (마감 직전 백업: backup-${env.backup})` : '')); break;
    case 'notice': { const s = String(m.text == null ? '' : m.text).replace(/\r/g, '').trim(); if (s.length > LIMIT.notice) fail(`알림 글은 ${LIMIT.notice}자까지예요`); state.settings.notice = s; break; }
    case 'del': { const t = team(); delete state.teams[t.id]; prune(state); log(state, env.now, `운영진: 팀 삭제 '${t.name}' (${t.members.length}명)`); break; }
    case 'pw': { const t = team(); setPw(t, readPw(m.pw), null, env); log(state, env.now, `운영진: '${t.name}' 비밀번호 새로 정함`); break; }
    case 'save': save(state, m, env, team()); break;
    case 'merge': { // gone 팀을 keep 팀에 넣기 (마감 뒤 남은 팀 정리용 · 신청이 닫혀 있어도 됨)
      const keep = teamOf(state, m.keep), gone = teamOf(state, m.gone);
      if (!keep || !gone || keep === gone) fail('합칠 두 팀을 다시 골라 주세요');
      merge(state, keep, gone, env, '운영진'); break;
    }
    case 'reset': { // 전체 초기화 (시험 삼아 넣은 팀 지우기) · 바로 전 것은 trash 에 두어 한 번 되돌릴 수 있다
      const n = Object.keys(state.teams).length;
      if (!n) fail('지울 팀이 없어요');
      state.trash = { at: env.now, teams: state.teams, reqs: state.reqs };
      state.teams = {}; state.reqs = []; state.moved = {};
      log(state, env.now, `운영진: 전체 초기화 (팀 ${n}개 지움)`); break;
    }
    case 'unreset': {
      if (!state.trash) fail('되돌릴 초기화가 없어요');
      if (Object.keys(state.teams).length) fail('초기화 뒤에 새 팀이 올라와서 되돌릴 수 없어요');
      state.teams = state.trash.teams; state.reqs = state.trash.reqs; delete state.trash;
      log(state, env.now, `운영진: 초기화 되돌림 (팀 ${Object.keys(state.teams).length}개)`); break;
    }
    default: fail('모르는 요청이에요');
  }
  return { ok: true };
}

module.exports = { SIZE, LIMIT, Fail, fresh, view, mask, normAcct, warm, saltOf, adminOk, adminView, admin,
  ops: { create, login, logout, save: (s, m, env) => save(s, m, env), withdraw, request, cancel, answer } };
