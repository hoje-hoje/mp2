/* 학생 화면(app.js)·관리자 화면(admin.js)이 같이 쓰는 것: 요소 만들기 · 서버에 묻기 · 창 · 팀 적는 칸 */
'use strict';
window.MP = (() => {
  const $ = (s) => document.querySelector(s);

  // h('button', { class: 'btn', onclick: f }, '글자') → 요소. 글자는 늘 textContent 로 들어가서 안전하다
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    return put(el, kids);
  }
  // 아이 넣기: 배열은 풀어서, null·false 는 빼고
  function put(el, kids) {
    const add = (c) => { if (Array.isArray(c)) c.forEach(add); else if (c != null && c !== false) el.append(c.nodeType ? c : String(c)); };
    add(kids);
    return el;
  }

  async function api(body) {
    try {
      const r = await fetch('/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return await r.json();
    } catch (e) { return { ok: false, err: '서버에 연결하지 못했어요. 잠시 뒤에 다시 해 주세요' }; }
  }

  const fill = (el, ...kids) => { el.replaceChildren(); return put(el, kids); };

  // 자리 6칸: n = 찬 자리 · plus = 합치면 더 차는 자리(금색)
  function seats(n, size, plus) {
    const el = h('span', { class: 'seats' + (n >= size ? ' full' : ''), role: 'img', 'aria-label': `${size}명 중 ${n}명` });
    for (let i = 0; i < size; i++) el.append(h('i', { class: i < n ? 'on' : i < n + (plus || 0) ? 'plus' : '' }));
    return el;
  }

  const pad = (n) => String(n).padStart(2, '0');
  const when = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  let toastTimer = 0;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
  }

  // ---- 창 (dialog 하나를 돌려 쓴다)
  const dlg = () => $('#dlg');
  function openDlg(...kids) {
    const d = dlg();
    fill(d, h('button', { class: 'x', type: 'button', 'aria-label': '닫기', onclick: closeDlg }, '✕'), kids);
    if (!d.open) d.showModal();
    const first = d.querySelector('[autofocus]'); if (first) first.focus();
  }
  function closeDlg() { const d = dlg(); if (d.open) d.close(); d.replaceChildren(); }
  document.addEventListener('DOMContentLoaded', () => {
    dlg().addEventListener('click', (e) => { if (e.target === dlg()) closeDlg(); }); // 바깥을 누르면 닫힘
  });

  // 창 맨 아래 줄: 안내 글(err) + 버튼들. 창이 길어도 늘 보이게 아래에 붙는다
  const foot = (err, ...btns) => h('div', { class: 'foot' }, err, h('div', { class: 'row end' }, btns));

  // 버튼을 누르면 일을 하고, 그동안은 못 누르게. 잘못되면 창 안에 안내
  function busyRun(btn, errEl, job) {
    return async (e) => {
      if (e) e.preventDefault();
      if (btn.disabled) return;
      btn.disabled = true; if (errEl) errEl.textContent = '';
      try {
        const r = await job();
        if (r && r.ok === false) { if (errEl) errEl.textContent = r.err || '잘못됐어요'; else toast(r.err || '잘못됐어요'); }
      } finally { btn.disabled = false; }
    };
  }
  // 확인 창: 예 → job()
  function ask({ title, body, yes, danger, job }) {
    const err = h('p', { class: 'err', role: 'alert' });
    const ok = h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), type: 'button', autofocus: true }, yes);
    ok.addEventListener('click', busyRun(ok, err, job));
    openDlg(h('h2', null, title), body, foot(err, h('button', { class: 'btn', type: 'button', onclick: closeDlg }, '닫기'), ok));
  }

  // ---- 팀 적는 칸 (새 팀 · 팀 고치기 · 운영진 고치기)
  // opt: { title, size, domain, team(고칠 때), pw: 'new'|'change'|'none', yes, note, extra, submit(data) → 결과 }
  function teamForm(opt) {
    const t = opt.team || { name: '', intro: '', members: [] };
    const name = h('input', { type: 'text', maxlength: 16, required: true, value: t.name, placeholder: '예: 오일러의 후예', autocomplete: 'off', autofocus: !opt.team });
    const intro = h('input', { type: 'text', maxlength: 120, value: t.intro, placeholder: '예: 2학년 3명이에요. 같이 하실 분!', autocomplete: 'off' });
    const pw = opt.pw === 'none' ? null : h('input', { type: 'password', maxlength: 40, minlength: 6, required: opt.pw === 'new', autocomplete: 'new-password', placeholder: opt.pw === 'new' ? '6자 이상' : '바꿀 때만 적어요 (6자 이상)' });
    const rows = h('div', { class: 'members' });
    const count = h('span', { class: 'count' });
    const addBtn = h('button', { class: 'btn small', type: 'button', onclick: () => { addRow(); rows.lastChild.querySelector('input').focus(); } }, '+ 팀원 추가');
    const sync = () => {
      const n = rows.children.length;
      [...rows.children].forEach((r, i) => { r.querySelector('.no').textContent = i === 0 ? '팀장' : i + 1; r.querySelector('.del').hidden = i === 0; });
      count.textContent = `${n} / ${opt.size}명`; addBtn.hidden = n >= opt.size;
    };
    function addRow(m) {
      const row = h('div', { class: 'mrow' },
        h('span', { class: 'no' }),
        h('label', { class: 'acct' }, h('input', { type: 'text', class: 'a', maxlength: 60, value: m ? m.a : '', placeholder: '33_01', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', 'aria-label': '학교 계정' }), h('span', null, '@' + opt.domain)),
        h('input', { type: 'text', class: 'n', maxlength: 20, value: m ? m.n : '', placeholder: '이름', autocomplete: 'off', 'aria-label': '이름' }),
        h('button', { class: 'del', type: 'button', 'aria-label': '이 줄 지우기', onclick: () => { row.remove(); sync(); } }, '✕'));
      rows.append(row); sync();
    }
    (t.members.length ? t.members : [null, null]).forEach((m) => addRow(m));

    const err = h('p', { class: 'err', role: 'alert' });
    const ok = h('button', { class: 'btn primary', type: 'submit' }, opt.yes);
    const form = h('form', { class: 'form', novalidate: true },
      h('h2', null, opt.title),
      opt.note ? h('p', { class: 'hint' }, opt.note) : null,
      h('label', { class: 'field' }, h('span', null, '팀 이름'), name),
      pw ? h('label', { class: 'field' }, h('span', null, opt.pw === 'new' ? '팀 비밀번호' : '팀 비밀번호 바꾸기'), pw, opt.pw === 'new' ? h('small', null, '나중에 팀을 고치거나 합칠 때 써요. 팀장만 알고 있으면 돼요.') : null) : null,
      h('label', { class: 'field' }, h('span', null, '한 줄 소개 ', h('em', null, '(안 적어도 돼요)')), intro),
      h('div', { class: 'field' }, h('span', null, '팀원 ', count), h('small', null, '첫 줄이 팀장이에요. 학교 계정(메일 @ 앞부분)과 이름을 적어요. 빈 줄은 빼고 올라가요.'), rows, addBtn),
      foot(err, opt.extra || null, h('button', { class: 'btn', type: 'button', onclick: closeDlg }, '닫기'), ok));
    form.addEventListener('submit', busyRun(ok, err, () => {
      const members = [...rows.children].map((r) => ({ a: r.querySelector('.a').value.trim(), n: r.querySelector('.n').value.trim() })).filter((m) => m.a || m.n);
      return opt.submit({ name: name.value, intro: intro.value, pw: pw ? pw.value : '', members });
    }));
    openDlg(form);
  }

  return { $, h, fill, foot, api, seats, when, toast, openDlg, closeDlg, busyRun, ask, teamForm };
})();
