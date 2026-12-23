// 팀 신청 규칙 시험:  npm test
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../lib/core');

const KEY = 'admin-key-1234-admin-key'; // 20자 이상
const ENV = () => ({ domain: 'kbs.hs.kr', adminKey: KEY, now: Date.now() });
const ppl = (prefix, n) => Array.from({ length: n }, (_, i) => ({ a: `${prefix}_0${i + 1}`, n: `학생${prefix}${i + 1}` }));
// 팀 하나 만들고 토큰을 돌려준다
function mk(state, name, prefix, n) { return core.ops.create(state, { name, pw: 'pw1234', intro: '', members: ppl(prefix, n) }, ENV()); }
const failsWith = (fn, re) => assert.throws(fn, (e) => e instanceof core.Fail && re.test(e.message));
// 팀 고치기: 화면처럼, 지금 팀(upd)을 보고 연 창에서 저장한다
const save = (state, token, data, env) => core.ops.save(state, Object.assign({ token, upd: core.view(state, token, env).my.upd }, data), env);
const adminSave = (state, id, data, env) => core.admin(state, Object.assign({ act: 'save', id, upd: state.teams[id].upd }, data), env);
const sizes = (state) => Object.values(state.teams).map((t) => `${t.name}:${t.members.length}`).sort().join(' ');

test('팀 만들기: 1명도 되고, 6명이면 확정', () => {
  const s = core.fresh();
  const a = mk(s, '혼자', '11', 1), b = mk(s, '여섯', '12', 6);
  assert.ok(a.token && b.token);
  const v = core.view(s, a.token, ENV());
  assert.equal(v.my.name, '혼자');
  assert.deepEqual(v.teams.map((t) => t.n), [1, 6]); // 모집 중인 팀이 먼저
  assert.ok(s.teams[b.id].fullAt > 0);
  assert.equal(v.teams[0].names[0], '학***1'); // 다른 학생에겐 이름 가운데를 가림
  assert.equal(JSON.stringify(v.teams).includes('11_01'), false); // 계정은 목록에 안 나감
});

test('입력 확인: 계정 모양 · 겹치는 사람 · 겹치는 팀 이름 · 7명', () => {
  const s = core.fresh(), E = ENV();
  mk(s, '수학 왕', '21', 2);
  failsWith(() => core.ops.create(s, { name: '수학왕', pw: 'pw1234', members: ppl('22', 1) }, E), /이미 있어요/);
  failsWith(() => core.ops.create(s, { name: '새팀', pw: 'pw1234', members: [{ a: '2101', n: '겹침' }] }, E), /21_01\)님은 이미 다른 팀에/); // 2101 = 21_01 · 어느 팀인지는 안 알려 줌
  failsWith(() => core.ops.create(s, { name: '새팀', pw: 'pw1234', members: ppl('23', 7) }, E), /6명까지/);
  failsWith(() => core.ops.create(s, { name: '새팀', pw: '12345', members: ppl('23', 1) }, E), /6자 이상/);
  for (const pw of ['123456', '000000', '987654', 'abcdef', 'Password1', 'qwerty12']) failsWith(() => core.ops.create(s, { name: '새팀', pw, members: ppl('23', 1) }, E), /너무 쉬운/);
  failsWith(() => core.ops.create(s, { name: '새팀', pw: 'pw1234', members: [{ a: 'a@gmail.com', n: '밖' }] }, E), /학교 계정/);
  failsWith(() => core.ops.create(s, { name: '새팀', pw: 'pw1234', members: [{ a: '23_01', n: '가' }, { a: '23_01', n: '나' }] }, E), /두 번/);
  assert.equal(core.normAcct(' 33_01@KBS.hs.kr ', 'kbs.hs.kr'), '33_01');
  assert.equal(core.normAcct('3301', 'kbs.hs.kr'), '33_01');
  assert.equal(Object.keys(s.teams).length, 1);
});

test('로그인: 틀리면 안 되고 아무것도 안 바뀜 (횟수는 서버가 주소별로 셈 → api.test.js)', () => {
  const s = core.fresh(), E = ENV(), a = mk(s, '가', '31', 2), before = JSON.stringify(s);
  for (const pw of ['wrong1', '', 'x'.repeat(5000)]) assert.throws(() => core.ops.login(s, { id: a.id, pw }, E), (e) => e instanceof core.Fail && e.wrongPw === true && e.message === '비밀번호가 달라요');
  assert.equal(JSON.stringify(s), before); // 틀린 횟수를 저장하지 않는다
  const later = Object.assign(ENV(), { now: E.now + 61e3 });
  const ok = core.ops.login(s, { id: a.id, pw: 'pw1234' }, later);
  assert.ok(ok.ok && ok.token);
  assert.equal(core.view(s, ok.token, later).my.name, '가');
  core.ops.logout(s, { token: ok.token });
  assert.equal(core.view(s, ok.token, later).relog, true);
});

test('합치기: 사람이 더 많은 팀으로 합쳐지고, 같으면 요청 받은 팀으로', () => {
  const s = core.fresh(), E = ENV();
  const big = mk(s, '넷', '41', 4), small = mk(s, '둘', '42', 2), x = mk(s, '셋A', '43', 3), y = mk(s, '셋B', '44', 3);
  // 큰 팀(4)이 작은 팀(2)에 요청 → 작은 팀이 수락 → 큰 팀이 남는다
  core.ops.request(s, { token: big.token, to: small.id, msg: '같이 해요' }, E);
  const inc = core.view(s, small.token, E).my.incoming;
  assert.equal(inc.length, 1);
  assert.equal(inc[0].keep, big.id);
  assert.equal(inc[0].team.names[0], '학생411'); // 받은 요청에는 이름이 다 보임
  const r = core.ops.answer(s, { token: small.token, id: inc[0].id, accept: true }, E);
  assert.equal(r.into, '넷');
  assert.equal(sizes(s), '넷:6 셋A:3 셋B:3');
  assert.equal(s.teams[big.id].members[0].a, '41_01'); // 팀장 그대로
  const sv = core.view(s, small.token, E).my; // 없어진 팀의 기기: 로그인이 안 풀리고 합쳐진 팀을 본다 (보기만)
  assert.deepEqual([sv.name, sv.n, sv.lead, sv.joined.was], ['넷', 6, false, '둘']);
  assert.equal(core.view(s, big.token, E).my.n, 6);
  // 3 + 3 → 요청 받은 팀(셋B)이 남는다
  core.ops.request(s, { token: x.token, to: y.id }, E);
  const q = core.view(s, y.token, E).my.incoming[0];
  assert.equal(q.keep, y.id);
  core.ops.answer(s, { token: y.token, id: q.id, accept: true }, E);
  assert.equal(sizes(s), '넷:6 셋B:6');
  assert.equal(s.reqs.length, 0);
});

test('합치기 막힘: 6명 넘음 · 같은 요청 두 번 · 엇갈린 요청 · 꽉 찬 팀', () => {
  const s = core.fresh(), E = ENV();
  const a = mk(s, 'A', '51', 4), b = mk(s, 'B', '52', 3), c = mk(s, 'C', '53', 2), f = mk(s, 'F', '54', 6);
  failsWith(() => core.ops.request(s, { token: a.token, to: b.id }, E), /7명/);
  failsWith(() => core.ops.request(s, { token: c.token, to: f.id }, E), /이미 6명/);
  failsWith(() => core.ops.request(s, { token: a.token, to: a.id }, E), /찾을 수 없어요/);
  core.ops.request(s, { token: c.token, to: a.id }, E);
  failsWith(() => core.ops.request(s, { token: c.token, to: a.id }, E), /이미 요청/);
  failsWith(() => core.ops.request(s, { token: a.token, to: c.id }, E), /먼저 요청/);
  // C 는 B 에도 요청 (2+3) → A 와 합쳐지면(6명) B 로 간 요청은 저절로 없어진다
  core.ops.request(s, { token: c.token, to: b.id }, E);
  assert.equal(s.reqs.length, 2);
  const id = core.view(s, a.token, E).my.incoming[0].id;
  core.ops.answer(s, { token: a.token, id, accept: true }, E);
  assert.equal(sizes(s), 'A:6 B:3 F:6');
  assert.equal(s.reqs.length, 0);
});

test('요청 취소·거절, 팀원 고치기로 인원이 늘면 안 맞는 요청은 사라짐', () => {
  const s = core.fresh(), E = ENV();
  const a = mk(s, 'A', '61', 2), b = mk(s, 'B', '62', 3), c = mk(s, 'C', '63', 1);
  core.ops.request(s, { token: a.token, to: b.id }, E);
  core.ops.cancel(s, { token: a.token, id: s.reqs[0].id });
  assert.equal(s.reqs.length, 0);
  core.ops.request(s, { token: a.token, to: b.id }, E);
  core.ops.answer(s, { token: b.token, id: s.reqs[0].id, accept: false }, E);
  assert.equal(s.reqs.length, 0);
  core.ops.request(s, { token: a.token, to: b.id }, E); // 2 + 3
  core.ops.request(s, { token: c.token, to: b.id }, E); // 1 + 3
  save(s, b.token, { name: 'B', intro: '다섯 됐어요', members: ppl('62', 3).concat(ppl('64', 2)) }, E); // B = 5명
  assert.deepEqual(s.reqs.map((r) => r.from), [c.id]); // A(2)+B(5)=7 은 지워지고 C(1)+B(5)=6 은 남음
  // 남의 요청은 못 건드림
  failsWith(() => core.ops.answer(s, { token: a.token, id: s.reqs[0].id, accept: true }, E), /없어졌어요/);
  // 다른 팀 사람을 우리 팀원으로 적을 수 없음
  failsWith(() => save(s, a.token, { name: 'A', members: ppl('61', 2).concat([{ a: '63_01', n: '남의팀' }]) }, E), /63_01\)님은 이미 다른 팀에/);
});

test('비밀번호 바꾸기 · 팀 삭제 · 마감', () => {
  const s = core.fresh(), E = ENV();
  const a = mk(s, 'A', '71', 2), b = mk(s, 'B', '72', 2);
  const other = core.ops.login(s, { id: a.id, pw: 'pw1234' }, E).token; // 다른 기기
  save(s, a.token, { name: 'A', members: ppl('71', 2), pw: 'newpw99' }, E);
  assert.ok(core.view(s, a.token, E).my);
  assert.equal(core.view(s, other, E).relog, true); // 다른 기기는 로그아웃
  failsWith(() => core.ops.login(s, { id: a.id, pw: 'pw1234' }, E), /달라요/);
  assert.ok(core.ops.login(s, { id: a.id, pw: 'newpw99' }, E).ok);
  core.admin(s, { act: 'open', on: false }, E);
  failsWith(() => mk(s, 'C', '73', 1), /마감/);
  failsWith(() => core.ops.request(s, { token: a.token, to: b.id }, E), /마감/);
  failsWith(() => core.ops.withdraw(s, { token: a.token }, E), /마감/);
  core.admin(s, { act: 'open', on: true }, E);
  core.ops.withdraw(s, { token: a.token }, E);
  assert.equal(sizes(s), 'B:2');
  assert.equal(core.view(s, a.token, E).relog, true);
});

test('운영진: 비밀번호 확인 · 목록(메일) · 고치기 · 강제로 합치기 · 삭제', () => {
  const s = core.fresh(), E = ENV();
  const a = mk(s, 'A', '81', 2), b = mk(s, 'B', '82', 4);
  assert.equal(core.adminOk(KEY, E), true);
  for (const k of ['nope', '', undefined, KEY + 'x']) assert.equal(core.adminOk(k, E), false);
  assert.equal(core.adminOk('', Object.assign(ENV(), { adminKey: '' })), false); // 키가 없으면 관리자 화면은 꺼짐
  const v = core.adminView(s, E);
  assert.equal(v.weakKey, false);
  assert.equal(core.adminView(s, Object.assign(ENV(), { adminKey: 'short' })).weakKey, true); // 짧은 키는 화면에 알림
  failsWith(() => adminSave(s, a.id, { name: 'A', intro: '', members: ppl('81', 2).concat(ppl('82', 1)) }, E), /이미 'B' 팀/); // 운영진에게는 어느 팀인지 보여 줌
  assert.equal(v.teams[0].name, 'B');
  assert.equal(v.teams[0].members[0].email, '82_01@kbs.hs.kr');
  core.admin(s, { act: 'open', on: false }, E);
  core.admin(s, { act: 'merge', keep: a.id, gone: b.id }, E); // 마감 뒤에도 운영진은 합칠 수 있음 · 고른 팀(A)이 남음
  assert.equal(sizes(s), 'A:6');
  adminSave(s, a.id, { name: '새 이름', intro: '', members: ppl('81', 2) }, E);
  assert.equal(sizes(s), '새 이름:2');
  core.admin(s, { act: 'pw', id: a.id, pw: 'reset77' }, E);
  assert.equal(core.view(s, a.token, E).relog, true);
  assert.ok(core.ops.login(s, { id: a.id, pw: 'reset77' }, E).ok);
  core.admin(s, { act: 'notice', text: '마감 12/26' }, E);
  assert.equal(core.view(s, '', E).notice, '마감 12/26');
  core.admin(s, { act: 'del', id: a.id }, E);
  assert.equal(Object.keys(s.teams).length, 0);
  assert.ok(core.adminView(s, E).log.length >= 5);
});

test('운영진: 전체 초기화와 되돌리기 · 팀원 바뀐 기록 · 이상한 id', () => {
  const s = core.fresh(), E = ENV();
  const a = mk(s, 'A', '91', 3);
  mk(s, 'B', '92', 2);
  save(s, a.token, { name: 'A', members: ppl('91', 2).concat([{ a: '93_01', n: '새친구' }]) }, E);
  assert.match(s.log[s.log.length - 1].s, /'A' 고침 · 빠짐 91_03 · 들어옴 93_01 \(3명\)/);
  failsWith(() => core.ops.login(s, { id: '__proto__', pw: 'x' }, E), /찾을 수 없어요/);
  failsWith(() => core.ops.request(s, { token: a.token, to: 'constructor' }, E), /찾을 수 없어요/);
  core.admin(s, { act: 'reset' }, E);
  assert.equal(Object.keys(s.teams).length, 0);
  assert.equal(core.view(s, a.token, E).relog, true);
  assert.equal(core.adminView(s, E).trash.teams, 2);
  core.admin(s, { act: 'unreset' }, E);
  assert.equal(sizes(s), 'A:3 B:2');
  assert.equal(core.view(s, a.token, E).my.name, 'A');
  core.admin(s, { act: 'reset' }, E);
  mk(s, '새 팀', '94', 1);
  failsWith(() => core.admin(s, { act: 'unreset' }, E), /되돌릴 수 없어요/);
});

test('합친 것이 풀리지 않는다: 합쳐져 들어간 팀의 기기는 로그인 그대로 (보기만) · 시간이 지나도 · 또 합쳐져도', () => {
  const s = core.fresh(), E = ENV();
  const a = mk(s, 'A', 'a1', 2), b = mk(s, 'B', 'b1', 1), c = mk(s, 'C', 'c1', 3);
  const b2 = core.ops.login(s, { id: b.id, pw: 'pw1234' }, E).token; // B 의 다른 기기
  const merge = (from, to) => { core.ops.request(s, { token: from.token, to: to.id }, E); core.ops.answer(s, { token: to.token, id: core.view(s, to.token, E).my.incoming[0].id, accept: true }, E); };
  merge(b, a); // B(1) → A(2): A 가 남는다
  assert.equal(sizes(s), 'A:3 C:3');
  for (const tok of [b.token, b2]) {
    const my = core.view(s, tok, E).my;
    assert.deepEqual([my.name, my.n, my.lead, my.joined.was, my.incoming.length], ['A', 3, false, 'B', 0]);
    assert.equal(my.members.length, 3); // 같은 팀이니 팀원이 다 보인다
  }
  // 보기만 하는 기기는 팀을 못 고친다
  const viewer = { token: b.token };
  failsWith(() => core.ops.save(s, Object.assign({ name: 'A', members: ppl('a1', 2), upd: s.teams[a.id].upd }, viewer), E), /팀장만/);
  failsWith(() => core.ops.request(s, Object.assign({ to: c.id }, viewer), E), /팀장만/);
  failsWith(() => core.ops.withdraw(s, viewer, E), /팀장만/);
  assert.equal(sizes(s), 'A:3 C:3');
  // 40일이 지나도 그대로
  const later = Object.assign(ENV(), { now: E.now + 40 * 24 * 3600e3 });
  mk(s, 'D', 'd1', 1); core.admin(s, { act: 'del', id: Object.values(s.teams).find((t) => t.name === 'D').id }, later); // 다른 팀이 생기고 지워져도
  assert.equal(core.view(s, b.token, later).my.name, 'A');
  // A(3) 가 C(3) 로 또 합쳐져도: A 팀장 기기도, 먼저 들어왔던 B 기기도 C 를 본다
  merge(a, c);
  assert.equal(sizes(s), 'C:6');
  assert.deepEqual([a.token, b.token, b2].map((tok) => { const my = core.view(s, tok, later).my; return [my.name, my.n, my.lead, my.joined.was].join(); }), ['C,6,false,A', 'C,6,false,B', 'C,6,false,B']);
  assert.equal(core.view(s, c.token, later).my.lead, true);
  // 로그아웃하면 그 기기만 끝난다 · 팀이 지워지면 모두 끝난다
  core.ops.logout(s, { token: b2 });
  assert.equal(core.view(s, b2, later).relog, true);
  assert.equal(core.view(s, b.token, later).my.name, 'C');
  core.admin(s, { act: 'del', id: c.id }, later);
  assert.equal(core.view(s, b.token, later).relog, true);
  assert.equal(Object.keys(s.moved).length, 0);
});

test('합친 것이 풀리지 않는다: 합쳐지기 전에 열어 둔 창으로 저장하면 막힌다 (들어온 팀원이 안 빠짐)', () => {
  const s = core.fresh(), E = ENV();
  const a = mk(s, 'A', 'e1', 4), b = mk(s, 'B', 'f1', 2);
  const opened = core.view(s, a.token, E).my; // A 팀장이 '팀 고치기' 창을 연다 (4명)
  const adminOpened = core.adminView(s, E).teams.find((t) => t.id === a.id); // 운영진도 목록을 띄워 둔다
  core.ops.request(s, { token: a.token, to: b.id }, E);
  core.ops.answer(s, { token: b.token, id: core.view(s, b.token, E).my.incoming[0].id, accept: true }, E); // 그 사이 합쳐짐 → A 6명
  assert.equal(sizes(s), 'A:6');
  const stale = (fn) => assert.throws(fn, (e) => e instanceof core.Fail && e.stale === true && /그 사이에 팀이 바뀌었어요/.test(e.message));
  stale(() => core.ops.save(s, { token: a.token, name: 'A', intro: '소개만 고침', members: opened.members, upd: opened.upd }, E));
  stale(() => core.ops.save(s, { token: a.token, name: 'A', intro: '', members: opened.members }, E)); // 옛 화면(upd 를 안 보냄)도 막힌다
  stale(() => core.admin(s, { act: 'save', id: a.id, name: 'A', intro: '', members: adminOpened.members, upd: adminOpened.upd }, E));
  assert.equal(sizes(s), 'A:6');
  assert.equal(s.teams[a.id].intro, '');
  // 새로 연 창에서는 된다 (팀장이 일부러 빼는 것은 그대로 됨)
  const now = core.view(s, a.token, E).my;
  assert.equal(now.members.length, 6);
  core.ops.save(s, { token: a.token, name: 'A', intro: '소개만 고침', members: now.members, upd: now.upd }, E);
  assert.equal(sizes(s), 'A:6');
  // 저장하면 판이 바뀌므로, 같은 창으로 두 번 저장은 안 된다 (다른 기기에서 고친 것도 같다)
  stale(() => core.ops.save(s, { token: a.token, name: 'A', intro: '또', members: now.members, upd: now.upd }, E));
});

test('로그인한 기기가 많아져도 먼저 로그인한 팀장 기기가 바로 밀려나지 않는다', () => {
  const s = core.fresh(), E = ENV(), a = mk(s, 'A', 'g1', 6);
  for (let i = 0; i < 12; i++) core.ops.login(s, { id: a.id, pw: 'pw1234' }, E);
  assert.equal(core.view(s, a.token, E).my.lead, true);
});
