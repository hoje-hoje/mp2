/* 학생 화면: 팀 목록 · 팀 올리기 · 우리 팀 · 합치기 요청 */
'use strict';
(() => {
  const { $, h, fill, foot, api, seats, toast, openDlg, closeDlg, busyRun, ask, teamForm } = window.MP;
  const KEY = 'mp2026_final2_token'; // 이 기기에 남는 우리 팀 로그인
  const SEEN = 'mp2026_final2_joined'; // '팀이 합쳐졌어요' 안내를 이미 본 합치기 (한 번만 보여 주려고)
  let token = localStorage.getItem(KEY) || '';
  let V = null, sig = ''; // 서버가 준 목록 · 바뀌었는지 보는 글자

  function setToken(t) { token = t || ''; if (token) localStorage.setItem(KEY, token); else localStorage.removeItem(KEY); }
  // 서버에 일 시키기: 결과에 새 목록(view)이 같이 오면 화면도 바꾼다
  async function call(op, data) {
    const r = await api(Object.assign({ op, token }, data));
    if (r.token !== undefined) setToken(r.token);
    if (r.relog) { setToken(''); refresh(); }
    if (r.stale) refresh(); // 그 사이 팀이 바뀜 → 새 목록을 받아 둔다
    if (r.view) show(r.view);
    return r;
  }
  async function refresh() {
    const r = await api({ op: 'board', token });
    if (r.ok) show(r);
    else if (!V) fill($('#app'), h('p', { class: 'loading' }, r.err || '불러오지 못했어요', h('br'), h('button', { class: 'btn', type: 'button', onclick: refresh }, '다시 불러오기')));
  }
  function show(v) {
    if (v.relog) { setToken(''); toast('다시 로그인해 주세요'); }
    // 우리 팀이 다른 팀으로 합쳐져 들어감 → 이 기기는 합쳐진 팀을 계속 본다 (로그인은 그대로 · 관리는 그 팀 팀장). 한 번만 알려 준다
    const j = v.my && !v.my.lead && v.my.joined;
    if (j && localStorage.getItem(SEEN) !== String(j.at)) {
      localStorage.setItem(SEEN, String(j.at));
      openDlg(h('h2', null, '팀이 합쳐졌어요'),
        h('p', null, `'${j.was}' 팀이 `, h('b', null, `'${v.my.name}'`), ` 팀으로 합쳐져서 ${v.my.n}명이 됐어요.`),
        h('p', { class: 'hint' }, `이 기기에서는 합쳐진 팀을 계속 볼 수 있어요. 팀원 고치기와 합치기는 팀장 ${v.my.members[0].n} 님이 해요.`),
        foot(null, h('button', { class: 'btn primary', type: 'button', autofocus: true, onclick: closeDlg }, '알겠어요')));
    }
    const s = JSON.stringify([v.teams, v.my, v.open, v.notice]);
    V = v;
    if (s !== sig) { sig = s; render(); }
  }

  // ---- 합치기 규칙 (서버 lib/core.js 와 같게): 사람이 더 많은 팀이 남고, 같으면 요청 받은 팀이 남는다
  const keeper = (from, to) => (from.n > to.n ? from : to);
  const fits = (a, b) => a.n < V.size && b.n < V.size && a.n + b.n <= V.size;

  // ---- 그리기
  function render() {
    const my = V.my, size = V.size;
    const open = V.teams.filter((t) => t.n < size), full = V.teams.filter((t) => t.n >= size);
    const tally = $('#tally');
    tally.hidden = false;
    fill(tally, h('span', null, h('b', null, full.length), ' 팀 확정'), h('span', null, h('b', null, open.length), ' 팀 모집 중'));

    if (my && my.lead && my.n < size) { // 우리 팀과 합칠 수 있는 팀을 위로 (딱 6명 되는 팀이 맨 위)
      const rank = (t) => (t.id === my.id ? -1 : !fits(my, t) ? 9 : size - my.n - t.n);
      open.sort((a, b) => rank(a) - rank(b));
    }
    fill($('#app'),
      V.notice ? h('p', { class: 'notice' }, V.notice) : null,
      V.open ? null : h('p', { class: 'notice closed' }, '팀 신청이 마감됐어요. 목록만 볼 수 있어요.'),
      my ? myCard(my) : startCard(),
      h('section', null,
        h('h2', null, '모집 중인 팀 ', h('span', { class: 'num' }, open.length)),
        open.length ? h('div', { class: 'grid' }, open.map((t) => teamCard(t, my))) : h('p', { class: 'empty' }, full.length ? '지금은 모집 중인 팀이 없어요.' : '아직 올라온 팀이 없어요. 첫 팀이 되어 보세요!')),
      full.length ? h('section', null,
        h('h2', null, '확정된 팀 ', h('span', { class: 'num' }, full.length)),
        h('div', { class: 'grid' }, full.map((t) => teamCard(t, my)))) : null);
  }

  function startCard() {
    return h('section', { class: 'card start' },
      h('ol', { class: 'steps' },
        h('li', null, h('b', null, '팀 올리기'), '지금 모인 사람끼리 올려요. 혼자여도 돼요.'),
        h('li', null, h('b', null, '합치기'), '인원이 맞는 팀에 요청하고, 상대 팀장이 수락하면 한 팀이 돼요.'),
        h('li', null, h('b', null, '6명 확정'), '6명이 차면 팀이 확정돼요.')),
      h('div', { class: 'row' },
        // 마감되면 회색으로 바뀌고 안 눌린다
        h('button', { class: 'btn primary big' + (V.open ? '' : ' closed'), type: 'button', disabled: !V.open, onclick: newTeam }, V.open ? '팀 올리기' : '팀 올리기 (마감)'),
        h('button', { class: 'btn big', type: 'button', onclick: () => loginForm() }, '우리 팀 로그인')));
  }

  function myCard(my) {
    const size = V.size, isFull = my.n >= size;
    return h('section', { class: 'card my' + (isFull ? ' done' : '') },
      h('div', { class: 'head' },
        h('div', null, h('p', { class: 'tag' }, '우리 팀'), h('h2', null, my.name)),
        h('div', { class: 'row' },
          V.open && my.lead ? h('button', { class: 'btn small', type: 'button', onclick: editTeam }, '팀 고치기') : null,
          h('button', { class: 'btn small', type: 'button', onclick: () => call('logout') }, '로그아웃'))),
      h('p', { class: 'status' }, seats(my.n, size), isFull ? h('b', { class: 'ok' }, `${size}명 확정!`) : h('span', null, h('b', null, `${my.n} / ${size}명`), ` · ${size - my.n}명 더 모으면 확정`)),
      my.intro ? h('p', { class: 'intro' }, my.intro) : null,
      h('ul', { class: 'people' }, my.members.map((m, i) => h('li', null, i === 0 ? h('span', { class: 'badge' }, '팀장') : null, m.n, h('small', null, m.a)))),
      my.incoming.length ? h('div', { class: 'reqs' },
        h('h3', null, '받은 합치기 요청 ', h('span', { class: 'num' }, my.incoming.length)),
        my.incoming.map((r) => h('div', { class: 'req' },
          h('div', null,
            h('p', null, h('b', null, r.team.name), ` · ${r.team.n}명 `, h('small', null, r.team.names.join(', '))),
            r.msg ? h('p', { class: 'msg' }, `“${r.msg}”`) : null,
            h('p', { class: 'hint' }, `합치면 ${my.n + r.team.n}명 · ` + (r.keep === my.id ? '이 팀원들이 우리 팀으로 들어와요.' : `우리 팀이 '${r.team.name}' 팀으로 들어가요.`))),
          h('div', { class: 'row' },
            h('button', { class: 'btn small primary', type: 'button', onclick: () => accept(r) }, '수락'),
            h('button', { class: 'btn small', type: 'button', onclick: () => call('answer', { id: r.id, accept: false }) }, '거절'))))) : null,
      my.outgoing.length ? h('div', { class: 'reqs' },
        h('h3', null, '보낸 합치기 요청 ', h('span', { class: 'num' }, my.outgoing.length)),
        my.outgoing.map((r) => h('div', { class: 'req' },
          h('p', null, h('b', null, r.team.name), ` · ${r.team.n}명 `, h('small', null, '답을 기다리는 중')),
          h('button', { class: 'btn small', type: 'button', onclick: () => call('cancel', { id: r.id }) }, '요청 취소')))) : null,
      my.lead ? null : h('p', { class: 'hint' }, `'${my.joined.was}' 팀이 합쳐져 들어온 팀이에요. 팀원 고치기와 합치기는 팀장 ${my.members[0].n} 님이 해요.`),
      V.open && my.lead && !isFull && !my.incoming.length && !my.outgoing.length ? h('p', { class: 'hint' }, '아래 목록에서 인원이 맞는 팀에 합치기 요청을 보내 보세요. 친구가 더 모였으면 ‘팀 고치기’로 바로 넣어도 돼요.') : null);
  }

  function teamCard(t, my) {
    const size = V.size, isFull = t.n >= size, mineTeam = my && my.id === t.id;
    const lead = my && my.lead; // 합치기는 팀장 기기만 (합쳐져 들어온 팀의 기기는 보기만)
    const can = lead && !mineTeam && fits(my, t);
    let act = null;
    if (!isFull && !mineTeam && V.open && (!my || lead)) {
      const out = my && my.outgoing.find((r) => r.team.id === t.id), inc = my && my.incoming.find((r) => r.team.id === t.id);
      if (!my) act = h('button', { class: 'btn small', type: 'button', onclick: needTeam }, '합치기 요청');
      else if (out) act = h('span', { class: 'sent' }, '요청 보냄 ', h('button', { class: 'link', type: 'button', onclick: () => call('cancel', { id: out.id }) }, '취소'));
      else if (inc) act = h('button', { class: 'btn small primary', type: 'button', onclick: () => accept(inc) }, '요청 받음 · 수락');
      else if (can) act = h('button', { class: 'btn small primary', type: 'button', onclick: () => requestForm(t) }, '합치기 요청');
      else if (my.n < size) act = h('span', { class: 'no' }, `합치면 ${my.n + t.n}명이라 안 돼요`);
    }
    return h('article', { class: 'team' + (isFull ? ' done' : '') + (mineTeam ? ' mine' : '') + (lead && !mineTeam && !isFull && my.n < size && !can ? ' dim' : '') },
      h('div', { class: 'head' },
        h('h3', null, t.name),
        mineTeam ? h('span', { class: 'badge' }, '우리 팀') : can && my.n + t.n === size ? h('span', { class: 'badge gold' }, `딱 ${size}명!`) : null),
      h('p', { class: 'status' }, seats(t.n, size, can ? my.n : 0), isFull ? h('b', { class: 'ok' }, '확정') : h('span', null, h('b', null, `${t.n} / ${size}명`), ` · ${size - t.n}명 더 필요`)),
      t.intro ? h('p', { class: 'intro' }, t.intro) : null,
      h('p', { class: 'names' }, t.names.join(' · ')),
      act ? h('div', { class: 'act' }, act) : null);
  }

  // ---- 창
  function newTeam() {
    teamForm({
      title: '팀 올리기', size: V.size, domain: V.domain, pw: 'new', yes: '팀 올리기',
      note: `${V.size}명이 다 안 모였어도 괜찮아요. 올린 뒤에 다른 팀과 합치거나, 친구가 모이면 팀원을 더 넣으면 돼요.`,
      submit: async (d) => { const r = await call('create', d); if (r.ok) { closeDlg(); toast('팀을 올렸어요'); } return r; },
    });
  }
  function editTeam() {
    const my = V.my;
    const del = h('button', { class: 'btn danger left', type: 'button', onclick: () => ask({
      title: `'${my.name}' 팀을 지울까요?`, yes: '팀 지우기', danger: true,
      body: h('p', null, '팀 신청이 없어지고, 주고받은 합치기 요청도 사라져요. 되돌릴 수 없어요.'),
      job: async () => { const r = await call('withdraw'); if (r.ok) { closeDlg(); toast('팀을 지웠어요'); } return r; },
    }) }, '팀 지우기');
    teamForm({
      title: '팀 고치기', size: V.size, domain: V.domain, team: my, pw: 'change', yes: '저장', extra: del,
      submit: async (d) => { const r = await call('save', Object.assign(d, { upd: my.upd })); if (r.ok) { closeDlg(); toast('저장했어요'); } return r; }, // upd = 이 창을 열 때의 팀 (그 사이 바뀌었으면 서버가 저장을 막는다)
    });
  }
  function loginForm() {
    if (!V.teams.length) return toast('아직 올라온 팀이 없어요');
    const sel = h('select', { required: true, autofocus: true }, h('option', { value: '' }, '팀을 골라 주세요'), [...V.teams].sort((a, b) => a.name.localeCompare(b.name, 'ko')).map((t) => h('option', { value: t.id }, `${t.name} (${t.n}명)`)));
    const pw = h('input', { type: 'password', maxlength: 40, required: true, autocomplete: 'current-password' });
    const err = h('p', { class: 'err', role: 'alert' });
    const ok = h('button', { class: 'btn primary', type: 'submit' }, '로그인');
    const form = h('form', { class: 'form', novalidate: true },
      h('h2', null, '우리 팀 로그인'),
      h('p', { class: 'hint' }, '팀을 올릴 때 정한 팀 비밀번호로 들어가요. 비밀번호를 잊었으면 운영진에게 말해 주세요.'),
      h('label', { class: 'field' }, h('span', null, '팀'), sel),
      h('label', { class: 'field' }, h('span', null, '팀 비밀번호'), pw),
      foot(err, h('button', { class: 'btn', type: 'button', onclick: closeDlg }, '닫기'), ok));
    form.addEventListener('submit', busyRun(ok, err, async () => {
      if (!sel.value) return { ok: false, err: '팀을 골라 주세요' };
      const r = await call('login', { id: sel.value, pw: pw.value });
      if (r.ok) closeDlg();
      return r;
    }));
    openDlg(form);
  }
  function needTeam() {
    openDlg(h('h2', null, '먼저 우리 팀을 올려 주세요'),
      h('p', null, '합치기는 팀끼리 해요. 혼자여도 1명 팀으로 올린 다음 요청을 보낼 수 있어요.'),
      foot(null,
        h('button', { class: 'btn', type: 'button', onclick: () => loginForm() }, '우리 팀 로그인'),
        h('button', { class: 'btn primary', type: 'button', autofocus: true, onclick: newTeam }, '팀 올리기')));
  }
  function requestForm(t) {
    const my = V.my, keep = keeper(my, t), sum = my.n + t.n;
    const msg = h('input', { type: 'text', maxlength: 100, placeholder: '예: 2학년 3반이에요. 같이 해요!', autocomplete: 'off', autofocus: true });
    const err = h('p', { class: 'err', role: 'alert' });
    const ok = h('button', { class: 'btn primary', type: 'submit' }, '요청 보내기');
    const form = h('form', { class: 'form', novalidate: true },
      h('h2', null, `'${t.name}' 팀에 합치기 요청`),
      h('p', { class: 'status' }, seats(t.n, V.size, my.n), h('span', null, `${t.n}명 + 우리 ${my.n}명 = `, h('b', null, `${sum}명`))),
      h('p', null, keep.id === my.id
        ? `상대 팀장이 수락하면 '${t.name}' 팀원 ${t.n}명이 우리 팀으로 들어와요. 팀 이름과 팀장은 우리 팀 그대로예요.`
        : `상대 팀장이 수락하면 우리 팀원 ${my.n}명이 '${t.name}' 팀으로 들어가요. 팀 이름과 팀장은 '${t.name}' 팀 것을 써요. (이 기기에서는 합쳐진 팀을 계속 볼 수 있어요)`),
      h('p', { class: 'hint' }, '사람이 더 많은 팀 쪽으로 합쳐져요 (같으면 요청 받은 팀 쪽). 요청을 보내면 상대 팀장에게 우리 팀원 이름이 보여요.'),
      h('label', { class: 'field' }, h('span', null, '한마디 ', h('em', null, '(안 적어도 돼요)')), msg),
      foot(err, h('button', { class: 'btn', type: 'button', onclick: closeDlg }, '닫기'), ok));
    form.addEventListener('submit', busyRun(ok, err, async () => {
      const r = await call('request', { to: t.id, msg: msg.value });
      if (r.ok) { closeDlg(); toast('요청을 보냈어요. 상대 팀장이 수락하면 합쳐져요'); }
      return r;
    }));
    openDlg(form);
  }
  function accept(r) {
    const my = V.my, sum = my.n + r.team.n, stay = r.keep === my.id;
    ask({
      title: `'${r.team.name}' 팀과 합칠까요?`, yes: '합치기',
      body: [
        h('p', { class: 'status' }, seats(my.n, V.size, r.team.n), h('span', null, `우리 ${my.n}명 + ${r.team.n}명 = `, h('b', null, `${sum}명`))),
        h('p', null, stay
          ? `'${r.team.name}' 팀원 ${r.team.n}명(${r.team.names.join(', ')})이 우리 팀으로 들어와요.`
          : `우리 팀원 ${my.n}명이 '${r.team.name}' 팀으로 들어가요. 팀 이름과 팀장은 '${r.team.name}' 팀 것을 써요. 이 기기에서는 합쳐진 팀을 계속 볼 수 있지만, 팀원 고치기와 합치기는 그 팀 팀장이 해요.`),
        h('p', { class: 'hint' }, '합친 뒤에는 되돌릴 수 없어요. (팀원을 빼는 건 팀장이 ‘팀 고치기’에서 할 수 있어요.)')],
      job: async () => { const res = await call('answer', { id: r.id, accept: true }); if (res.ok) { closeDlg(); toast(`'${res.into}' 팀 ${res.n}명이 됐어요`); } return res; },
    });
  }

  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 30000); // 화면을 보고 있으면 30초마다 새 목록
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
