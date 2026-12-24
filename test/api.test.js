// 요청 처리 시험 (주소별 횟수 제한 · 틀린 비밀번호 · 관리자 키):  npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const KEY = 'k9-Zq3-vT7-mB2-xW5-pL8-rD4'; // 20자 이상
// 빈 저장 폴더와 주어진 환경 변수로 lib/api.js 를 새로 불러온다 (횟수 기록도 새로 시작)
const dirs = [];
process.on('exit', () => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
function fresh(env) {
  for (const k of ['MONGODB_URI', 'VERCEL', 'RENDER']) delete process.env[k];
  dirs.push(fs.mkdtempSync(path.join(os.tmpdir(), 'mp2-test-')));
  Object.assign(process.env, { DATA_DIR: dirs[dirs.length - 1], ADMIN_KEY: KEY }, env);
  delete require.cache[require.resolve('../lib/api')];
  return require('../lib/api');
}
let seq = 0;
const team = (pw) => { const n = ++seq; return { op: 'create', name: '팀' + n, pw: pw || 'good-pw-77', members: [{ a: 'u' + n, n: '학생' + n }] }; };
const state = () => JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, 'state.json'), 'utf8'));
const version = () => state().v; // 저장할 때마다 1씩 오른다

test('새 팀: 한 주소에서 정해진 수까지만 · 다른 주소는 그대로 · 실패한 것은 안 셈', async () => {
  const api = fresh(), N = api.RATE.create[0];
  assert.match((await api.run(team('12345'), 'A')).err, /6자 이상/); // 실패는 횟수에 안 들어감
  const first = await api.run(team(), 'A');
  assert.ok(first.ok && first.token && first.view.my);
  // 나머지를 한꺼번에 보내도 N 개까지만 만들어진다
  const rest = await Promise.all(Array.from({ length: N + 5 }, () => api.run(team(), 'A')));
  assert.equal(rest.filter((r) => r.ok).length, N - 1);
  assert.equal(rest.filter((r) => /너무 여러 번/.test(r.err)).length, 6);
  assert.match((await api.run(team(), 'A')).err, /너무 여러 번/);
  assert.ok((await api.run(team(), 'B')).ok); // 다른 주소
  assert.equal((await api.run({ op: 'board' }, 'A')).teams.length, N + 1); // 보기는 안 막힘
});

test('로그인: 틀린 비밀번호는 저장 없이 주소+팀별로 세고, 넘으면 그 주소만 잠깐 막힘', async () => {
  const api = fresh(), N = api.RATE.miss[0];
  const a = await api.run(team('good-pw-77'), 'X'), b = await api.run(team('other-pw-88'), 'X');
  const v0 = version();
  for (let i = 0; i < 2; i++) assert.equal((await api.run({ op: 'login', id: a.id, pw: 'wrong-' + i }, 'A')).err, '비밀번호가 달라요');
  assert.equal(version(), v0); // 틀린 로그인은 아무것도 저장하지 않는다
  // 맞는 로그인은 횟수에 안 들어간다
  for (let i = 0; i < N + 2; i++) assert.ok((await api.run({ op: 'login', id: a.id, pw: 'good-pw-77' }, 'A')).token);
  // 없는 팀도 안 센다
  for (let i = 0; i < N + 2; i++) assert.match((await api.run({ op: 'login', id: 'nope', pw: 'x' }, 'A')).err, /찾을 수 없어요/);
  // 한꺼번에 틀려도 N 번까지만 비밀번호를 확인한다 (이미 2번 틀림)
  const burst = await Promise.all(Array.from({ length: N + 5 }, (_, i) => api.run({ op: 'login', id: a.id, pw: 'burst-' + i }, 'A')));
  assert.equal(burst.filter((r) => r.err === '비밀번호가 달라요').length, N - 2);
  assert.match((await api.run({ op: 'login', id: a.id, pw: 'good-pw-77' }, 'A')).err, /너무 여러 번/); // 이 주소는 이 팀에 잠깐 못 들어감
  assert.ok((await api.run({ op: 'login', id: a.id, pw: 'good-pw-77' }, 'B')).token); // 다른 주소에서는 팀장이 들어갈 수 있음
  assert.ok((await api.run({ op: 'login', id: b.id, pw: 'other-pw-88' }, 'A')).token); // 같은 주소라도 다른 팀은 됨
  assert.equal(JSON.stringify(state()).includes('fails'), false);
});

test('비밀번호 계산이 드는 요청은 한 주소에서 1분에 정해진 수까지만', async () => {
  const api = fresh(), N = api.RATE.slow[0];
  const a = await api.run(team(), 'X');
  let token; // 기기 토큰은 마지막 몇 개만 남으니, 맨 나중 것을 쓴다
  for (let i = 0; i < N; i++) token = (await api.run({ op: 'login', id: a.id, pw: 'good-pw-77' }, 'A')).token;
  assert.ok(token);
  assert.match((await api.run({ op: 'login', id: a.id, pw: 'good-pw-77' }, 'A')).err, /너무 여러 번/);
  const upd = (await api.run({ op: 'board', token }, 'A')).my.upd;
  assert.match((await api.run({ op: 'save', token, upd, name: '새 이름', members: [{ a: 'z1', n: '학생' }], pw: 'changed-pw-1' }, 'A')).err, /너무 여러 번/);
  const saved = await api.run({ op: 'save', token, upd, name: '새 이름', members: [{ a: 'z1', n: '학생' }] }, 'A'); // 비밀번호를 안 바꾸면 안 셈
  assert.ok(saved.ok && saved.view.my.upd > upd);
  // 옛 화면으로 또 저장하면 막히고, 화면이 새로 받아 가라는 표시(stale)가 간다
  assert.deepEqual(await api.run({ op: 'save', token, upd, name: '옛 화면', members: [{ a: 'z1', n: '학생' }] }, 'A'), { ok: false, err: '그 사이에 팀이 바뀌었어요. 화면을 새로 고친 뒤 다시 고쳐 주세요', relog: undefined, stale: true });
  assert.ok((await api.run({ op: 'login', id: a.id, pw: 'good-pw-77' }, 'B')).ok); // 다른 주소는 그대로
});

test('관리자: 긴 키는 아무리 틀려도 안 막힘 (맞는 키는 늘 통과) · 틀려도 저장 안 함', async () => {
  const api = fresh();
  assert.equal(api.weakKey, false);
  await api.run(team(), 'X');
  const v0 = version();
  for (let i = 0; i < 50; i++) assert.deepEqual(await api.run({ op: 'admin', key: 'guess' + i, act: 'list' }, 'A'), { ok: false, err: '비밀번호가 달라요', badKey: true });
  assert.equal(version(), v0);
  const v = await api.run({ op: 'admin', key: KEY, act: 'list' }, 'A');
  assert.ok(v.ok && v.teams.length === 1 && v.weakKey === false && v.ip === 'A');
  assert.ok((await api.run({ op: 'admin', key: KEY, act: 'open', on: false }, 'A')).ok);
  assert.match((await api.run(team(), 'B')).err, /마감/);
});

test('관리자: 짧은 키는 많이 틀린 주소를 잠깐 막음 · 키가 없으면 꺼짐', async () => {
  let api = fresh({ ADMIN_KEY: 'short-key' });
  assert.equal(api.weakKey, true);
  const N = api.RATE.adminMiss[0];
  for (let i = 0; i < N; i++) assert.equal((await api.run({ op: 'admin', key: 'guess' + i, act: 'list' }, 'A')).err, '비밀번호가 달라요');
  assert.match((await api.run({ op: 'admin', key: 'short-key', act: 'list' }, 'A')).err, /너무 여러 번/);
  const v = await api.run({ op: 'admin', key: 'short-key', act: 'list' }, 'B'); // 다른 주소에서는 들어감
  assert.ok(v.ok && v.weakKey === true);
  api = fresh({ ADMIN_KEY: '' });
  assert.match((await api.run({ op: 'admin', key: '', act: 'list' }, 'A')).err, /꺼져/);
});

test('마감: 먼저 신청 내용을 백업하고 닫는다 · 백업이 안 되면 닫지 않는다', async () => {
  const api = fresh(), dir = process.env.DATA_DIR;
  const backups = () => fs.readdirSync(dir).filter((f) => f.startsWith('backup-close-'));
  await api.run(team(), 'A'); await api.run(team(), 'B');
  const admin = (act, data) => api.run(Object.assign({ op: 'admin', key: KEY, act }, data), 'adm');
  // 백업이 실패하면 마감하지 않는다
  const write = fs.writeFileSync;
  fs.writeFileSync = (file, ...rest) => { if (String(file).includes('backup-close-')) throw new Error('디스크 고장'); return write(file, ...rest); };
  try { await assert.rejects(admin('open', { on: false }), /디스크 고장/); } finally { fs.writeFileSync = write; }
  assert.equal((await api.run({ op: 'board' }, 'A')).open, true);
  assert.equal(backups().length, 0);
  // 마감 → 마감 직전 상태(열려 있고 팀 2개)가 백업본으로 남는다
  const v = await admin('open', { on: false });
  assert.equal(v.open, false);
  assert.equal(backups().length, 1);
  assert.match(backups()[0], /^backup-close-\d{4}-\d\d-\d\d-\d\d-\d\d\.json$/);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, backups()[0]), 'utf8'));
  assert.deepEqual([saved.settings.open, Object.keys(saved.teams).length], [true, 2]);
  assert.match(v.log[0].s, /신청 마감 \(마감 직전 백업: backup-close-/);
  assert.match((await api.run(team(), 'C')).err, /마감/);
  // 이미 마감된 상태에서 또 누르면 백업본을 덮어쓰지 않는다 · 다시 열면 올릴 수 있다
  fs.writeFileSync(path.join(dir, backups()[0]), 'KEEP');
  await admin('open', { on: false });
  assert.equal(fs.readFileSync(path.join(dir, backups()[0]), 'utf8'), 'KEEP');
  assert.equal((await admin('open', { on: true })).open, true);
  assert.ok((await api.run(team(), 'C')).ok);
});

test('Render 에서 MONGODB_URI 가 없으면 파일에 저장하지 않고 알려 준다 (서버가 다시 켜질 때 신청이 사라지지 않게)', async () => {
  const { makeStore } = require('../lib/store');
  assert.equal(makeStore({ RENDER: 'true' }), null);
  assert.equal(makeStore({ VERCEL: '1' }), null);
  assert.equal(makeStore({ RENDER: 'true', DATA_DIR: os.tmpdir() }).lasting, false); // 디스크를 달고 위치를 알려 주면 파일
  assert.equal(makeStore({ RENDER: 'true', MONGODB_URI: 'mongodb://127.0.0.1:1/' }).lasting, true);
  const api = fresh({ RENDER: 'true', DATA_DIR: '' });
  assert.match((await api.run({ op: 'board' }, 'A')).err, /MONGODB_URI 가 없음/);
  assert.match((await api.run({ op: 'admin', key: KEY, act: 'list' }, 'A')).err, /MONGODB_URI 가 없음/);
  const local = await fresh().run({ op: 'admin', key: KEY, act: 'list' }, 'A'); // 내 컴퓨터에서는 파일 (관리자 화면에 알림)
  assert.ok(local.ok && local.lasting === false && /^파일/.test(local.store));
});

test('요청 보낸 주소: 앞단이 붙여 준 헤더만 믿는다', () => {
  const req = { headers: { 'x-forwarded-for': '1.1.1.1, 2.2.2.2', 'cf-connecting-ip': '3.3.3.3', 'x-real-ip': '4.4.4.4' }, socket: { remoteAddress: '9.9.9.9' } };
  assert.equal(fresh().ipOf(req), '9.9.9.9'); // 앞단이 없으면 (내 컴퓨터) 헤더는 지어낸 것일 수 있다 → 연결 주소
  assert.equal(fresh({ RENDER: 'true' }).ipOf(req), '3.3.3.3');
  assert.equal(fresh({ RENDER: 'true' }).ipOf({ headers: { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' }, socket: {} }), '1.1.1.1');
  assert.equal(fresh({ VERCEL: '1' }).ipOf(req), '4.4.4.4');
  assert.equal(fresh().ipOf({ headers: {} }), '?');
});
