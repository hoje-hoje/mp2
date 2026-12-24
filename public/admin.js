/* 관리자 화면: 서버의 ADMIN_KEY 로 들어온다. POST /api { op: 'admin', key, act } */
'use strict';
(() => {
  const { $, h, fill, foot, api, seats, when, toast, openDlg, closeDlg, busyRun, ask, teamForm } = window.MP;
  const KEY = 'mp2026_final2_admin'; // 이 탭을 닫으면 지워진다
  let key = sessionStorage.getItem(KEY) || '';
  let V = null;

  async function call(act, data) {
    const r = await api(Object.assign({ op: 'admin', key, act }, data));
    if (r.ok) { V = r; render(); }
    else if (r.badKey) { key = ''; sessionStorage.removeItem(KEY); gate(r.err); }
    return r;
  }

  function gate(msg) {
    $('#tally').hidden = true;
    const pw = h('input', { type: 'password', autocomplete: 'current-password', autofocus: true, 'aria-label': '관리자 비밀번호' });
    const err = h('p', { class: 'err', role: 'alert' }, msg || '');
    const ok = h('button', { class: 'btn primary', type: 'submit' }, '들어가기');
    const form = h('form', { class: 'panel gate', novalidate: true }, h('h2', null, '관리자 비밀번호'), h('p', { class: 'hint' }, '서버에 넣은 ADMIN_KEY 예요.'), pw, err, ok);
    form.addEventListener('submit', busyRun(ok, err, async () => {
      key = pw.value; sessionStorage.setItem(KEY, key);
      const r = await call('list');
      return r.badKey ? null : r; // 틀리면 call 이 이 창을 다시 그린다
    }));
    fill($('#app'), form);
    pw.focus();
  }

  function render() {
    const size = V.size, full = V.teams.filter((t) => t.n >= size), open = V.teams.filter((t) => t.n < size);
    const people = V.teams.reduce((s, t) => s + t.n, 0), left = open.reduce((s, t) => s + t.n, 0);
    const tally = $('#tally');
    tally.hidden = false;
    fill(tally, h('span', null, h('b', null, full.length), ' 팀 확정'), h('span', null, h('b', null, open.length), ' 팀 모집 중'), h('span', null, h('b', null, people), ' 명 신청'));

    const notice = h('textarea', { maxlength: 300, placeholder: '예: 신청 마감 12/26(토) 밤 12시 · 확정된 팀에는 학교 메일로 안내가 가요' }, V.notice);
    const saveNotice = h('button', { class: 'btn small', type: 'button' }, '알림 글 저장');
    saveNotice.addEventListener('click', busyRun(saveNotice, null, async () => { const r = await call('notice', { text: notice.value }); if (r.ok) toast('알림 글을 저장했어요'); return r; }));
    const toggle = h('button', { class: 'btn small' + (V.open ? ' danger' : ' primary'), type: 'button' }, V.open ? '신청 마감하기' : '신청 다시 열기');
    toggle.addEventListener('click', busyRun(toggle, null, async () => { const closing = V.open, r = await call('open', { on: !closing }); if (r.ok) toast(closing ? '마감했어요. 마감 직전 신청 내용은 백업해 뒀어요 (아래 기록)' : '신청을 다시 열었어요'); return r; }));

    fill($('#app'),
      V.lasting === false ? h('p', { class: 'notice' }, '지금은 서버 안의 파일에 저장하고 있어요. 서버가 다시 켜지면 신청이 모두 지워질 수 있으니, 서버 설정(Environment)에 MONGODB_URI 를 넣어 주세요.') : null,
      V.weakKey ? h('p', { class: 'notice' }, `ADMIN_KEY 가 너무 짧아요. 남이 하나씩 다 넣어 볼 수 있으니, 서버 설정(Environment)에서 아무렇게나 섞은 24자 이상으로 바꿔 주세요.`) : null,
      h('section', { class: 'panel' },
        h('h2', null, '신청 받기'),
        h('div', { class: 'switch' }, h('span', null, h('i', { class: 'dot' + (V.open ? '' : ' off') }), V.open ? '신청 받는 중' : '마감됨 (학생은 보기만 됨 · 운영진은 고칠 수 있음)'), toggle),
        h('label', { class: 'field' }, h('span', null, '학생 화면 맨 위 알림 글'), notice),
        h('div', { class: 'row' }, saveNotice)),
      h('section', { class: 'panel' },
        h('h2', null, '명단 내보내기'),
        h('p', { class: 'hint' }, `확정 ${full.length}팀 ${full.length * size}명 · 모집 중 ${open.length}팀 ${left}명 (아직 ${size}명이 안 된 사람)`),
        h('div', { class: 'row' },
          h('button', { class: 'btn small primary', type: 'button', onclick: () => mails(full, '확정된 팀') }, '확정 팀 메일 주소'),
          h('button', { class: 'btn small', type: 'button', onclick: () => mails(open, '모집 중인 팀') }, '모집 중 팀 메일 주소'),
          h('button', { class: 'btn small', type: 'button', onclick: () => csv(full, '확정') }, '확정 팀 CSV'),
          h('button', { class: 'btn small', type: 'button', onclick: () => csv(V.teams, '전체') }, '전체 CSV'),
          h('button', { class: 'btn small', type: 'button', onclick: () => call('list').then((r) => r.ok && toast('새로 불러왔어요')) }, '새로 고침'))),
      V.trash && !V.teams.length ? h('p', { class: 'notice' }, `${when(V.trash.at)}에 초기화로 지운 팀 ${V.trash.teams}개를 되돌릴 수 있어요. `, h('button', { class: 'btn small', type: 'button', onclick: () => call('unreset').then((r) => toast(r.ok ? '되돌렸어요' : r.err)) }, '초기화 되돌리기')) : null,
      h('section', null,
        h('h2', null, '확정된 팀 ', h('span', { class: 'num' }, full.length)),
        full.length ? h('div', { class: 'list' }, full.map(row)) : h('p', { class: 'empty' }, '아직 없어요')),
      h('section', null,
        h('h2', null, '모집 중인 팀 ', h('span', { class: 'num' }, open.length)),
        open.length ? h('div', { class: 'list' }, open.map(row)) : h('p', { class: 'empty' }, '없어요')),
      V.reqs.length ? h('section', { class: 'panel' },
        h('h2', null, '기다리는 합치기 요청 ', h('span', { class: 'num' }, V.reqs.length)),
        h('ul', { class: 'log' }, V.reqs.map((r) => h('li', null, h('time', null, when(r.at)), `'${r.from}' → '${r.to}'`, r.msg ? ` · “${r.msg}”` : '')))) : null,
      h('section', { class: 'panel' },
        h('h2', null, '기록'),
        V.log.length ? h('ul', { class: 'log' }, V.log.map((l) => h('li', null, h('time', null, when(l.t)), l.s))) : h('p', { class: 'hint' }, '아직 없어요'),
        h('p', { class: 'hint' }, `서버가 본 내 주소(IP): ${V.ip || '?'} · 팀 올리기와 로그인은 주소마다 횟수를 제한해요`),
        h('p', { class: 'hint' }, `저장하는 곳: ${V.store || '?'}`)),
      V.teams.length ? h('section', { class: 'panel' },
        h('h2', null, '전체 초기화'),
        h('p', { class: 'hint' }, '시험 삼아 넣은 팀을 한꺼번에 지울 때 써요. 팀·요청이 모두 없어져요 (알림 글·마감 설정은 그대로).'),
        h('div', { class: 'row' }, h('button', { class: 'btn small danger', type: 'button', onclick: resetAll }, '전체 초기화'))) : null);
  }

  function row(t) {
    const size = V.size, isFull = t.n >= size;
    return h('article', { class: 'trow' + (isFull ? ' done' : '') },
      h('div', { class: 'head' },
        h('h3', null, t.name, seats(t.n, size), h('small', null, `${t.n}/${size}명 · ${when(t.at)} 올림` + (isFull ? ` · ${when(t.fullAt)} 확정` : ''))),
        h('div', { class: 'row' },
          h('button', { class: 'btn small', type: 'button', onclick: () => edit(t) }, '고치기'),
          isFull ? null : h('button', { class: 'btn small', type: 'button', onclick: () => mergeInto(t) }, '다른 팀에 넣기'),
          h('button', { class: 'btn small', type: 'button', onclick: () => resetPw(t) }, '비밀번호'),
          h('button', { class: 'btn small danger', type: 'button', onclick: () => del(t) }, '삭제'))),
      t.intro ? h('p', { class: 'intro' }, t.intro) : null,
      h('ul', { class: 'people' }, t.members.map((m, i) => h('li', null, i === 0 ? h('span', { class: 'badge' }, '팀장') : null, m.n, h('small', null, m.a)))));
  }

  // ---- 창
  function edit(t) {
    teamForm({
      title: `'${t.name}' 고치기`, size: V.size, domain: V.domain, team: t, pw: 'none', yes: '저장',
      note: '운영진은 마감 뒤에도 고칠 수 있어요. 팀원 줄을 지우면 그 학생은 팀에서 빠져요.',
      // upd = 이 목록을 불러올 때의 팀. 그 사이 합쳐졌거나 고쳐졌으면 서버가 저장을 막는다 (옛 팀원 줄로 덮어쓰지 않게) → 목록을 새로 불러온다
      submit: async (d) => { const r = await call('save', Object.assign({ id: t.id, upd: t.upd }, d)); if (r.ok) { closeDlg(); toast('저장했어요'); } else if (r.stale) { closeDlg(); toast('그 사이에 팀이 바뀌어서 목록을 새로 불러왔어요. 다시 고쳐 주세요'); call('list'); } return r; },
    });
  }
  function del(t) {
    ask({
      title: `'${t.name}' 팀을 지울까요?`, yes: '팀 삭제', danger: true,
      body: h('p', null, `팀원 ${t.n}명의 신청이 없어져요. 되돌릴 수 없어요.`),
      job: async () => { const r = await call('del', { id: t.id }); if (r.ok) { closeDlg(); toast('지웠어요'); } return r; },
    });
  }
  function resetPw(t) {
    const pw = h('input', { type: 'text', maxlength: 40, autocomplete: 'off', autofocus: true, placeholder: '6자 이상' });
    const err = h('p', { class: 'err', role: 'alert' });
    const ok = h('button', { class: 'btn primary', type: 'submit' }, '새 비밀번호로 바꾸기');
    const form = h('form', { class: 'form', novalidate: true },
      h('h2', null, `'${t.name}' 팀 비밀번호`),
      h('p', { class: 'hint' }, '팀장이 비밀번호를 잊었을 때 써요. 바꾸면 그 팀은 모든 기기에서 로그아웃돼요. 새 비밀번호를 팀장에게 직접 알려 주세요.'),
      h('label', { class: 'field' }, h('span', null, '새 비밀번호'), pw),
      foot(err, h('button', { class: 'btn', type: 'button', onclick: closeDlg }, '닫기'), ok));
    form.addEventListener('submit', busyRun(ok, err, async () => { const r = await call('pw', { id: t.id, pw: pw.value }); if (r.ok) { closeDlg(); toast('비밀번호를 바꿨어요'); } return r; }));
    openDlg(form);
  }
  function resetAll() {
    const word = h('input', { type: 'text', autocomplete: 'off', autofocus: true, placeholder: '초기화' });
    const err = h('p', { class: 'err', role: 'alert' });
    const ok = h('button', { class: 'btn danger', type: 'submit' }, `팀 ${V.teams.length}개 모두 지우기`);
    const form = h('form', { class: 'form', novalidate: true },
      h('h2', null, '전체 초기화'),
      h('p', null, `올라온 팀 ${V.teams.length}개와 합치기 요청이 모두 없어져요. 진짜 신청을 받는 중이면 하지 마세요.`),
      h('label', { class: 'field' }, h('span', null, '확인하려면 ‘초기화’라고 적어 주세요'), word),
      foot(err, h('button', { class: 'btn', type: 'button', onclick: closeDlg }, '닫기'), ok));
    form.addEventListener('submit', busyRun(ok, err, async () => {
      if (word.value.trim() !== '초기화') return { ok: false, err: '‘초기화’라고 적어야 지워져요' };
      const r = await call('reset'); if (r.ok) { closeDlg(); toast('모두 지웠어요'); } return r;
    }));
    openDlg(form);
  }
  function mergeInto(t) {
    const fit = V.teams.filter((q) => q.id !== t.id && q.n + t.n <= V.size);
    if (!fit.length) return toast(`합쳐서 ${V.size}명 이하가 되는 팀이 없어요`);
    const sel = h('select', { autofocus: true }, fit.map((q) => h('option', { value: q.id }, `${q.name} (${q.n}명 → ${q.n + t.n}명)`)));
    const err = h('p', { class: 'err', role: 'alert' });
    const ok = h('button', { class: 'btn primary', type: 'submit' }, '넣기');
    const form = h('form', { class: 'form', novalidate: true },
      h('h2', null, `'${t.name}' 팀을 다른 팀에 넣기`),
      h('p', { class: 'hint' }, `'${t.name}' 팀원 ${t.n}명이 고른 팀으로 들어가고, '${t.name}' 팀은 없어져요. 고른 팀의 이름·팀장·비밀번호는 그대로예요. 마감 뒤 남은 팀을 정리할 때 써요.`),
      h('label', { class: 'field' }, h('span', null, '들어갈 팀'), sel),
      foot(err, h('button', { class: 'btn', type: 'button', onclick: closeDlg }, '닫기'), ok));
    form.addEventListener('submit', busyRun(ok, err, async () => { const r = await call('merge', { keep: sel.value, gone: t.id }); if (r.ok) { closeDlg(); toast('합쳤어요'); } return r; }));
    openDlg(form);
  }
  function mails(teams, label) {
    const list = teams.flatMap((t) => t.members.map((m) => m.email));
    const box = h('textarea', { class: 'copy', readonly: true }, list.join(', '));
    const copy = h('button', { class: 'btn primary', type: 'button', autofocus: true, onclick: async () => {
      try { await navigator.clipboard.writeText(box.value); toast('복사했어요'); } catch (e) { box.select(); toast('글자를 골랐어요. Ctrl+C 로 복사해 주세요'); }
    } }, '복사');
    openDlg(h('h2', null, `${label} 메일 주소 ${list.length}개`),
      h('p', { class: 'hint' }, '메일을 보낼 때 ‘숨은 참조(BCC)’ 칸에 붙여 넣으면 서로의 주소가 보이지 않아요.'),
      box, foot(null, h('button', { class: 'btn', type: 'button', onclick: closeDlg }, '닫기'), copy));
  }
  function csv(teams, label) {
    // 엑셀이 수식으로 읽지 않게 = + - @ 로 시작하는 칸 앞에 ' 를 붙인다
    const cell = (v) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    const lines = [['팀', '상태', '인원', '역할', '이름', '학교 계정', '메일', '올린 때']];
    for (const t of teams) t.members.forEach((m, i) => lines.push([t.name, t.n >= V.size ? '확정' : '모집 중', t.n, i === 0 ? '팀장' : '팀원', m.n, m.a, m.email, when(t.at)]));
    const blob = new Blob(['\ufeff' + lines.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    // 파일 이름은 영문으로 (한글 이름을 못 쓰는 브라우저가 있음)
    const d = new Date(), a = h('a', { href: URL.createObjectURL(blob), download: `mp2026_final2_${label === '확정' ? 'confirmed' : 'all'}_${d.getMonth() + 1}-${d.getDate()}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  if (key) call('list'); else gate();
})();
