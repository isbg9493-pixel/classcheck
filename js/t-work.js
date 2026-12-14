/**
 * 우리반 체크보드 — 🗂️ 내 업무 (교사 할 일 · 교사 일정, 2026-12-13)
 *
 *  📥 업무 넣기: 쪽지·공문·학사일정을 붙여 넣거나 파일(txt·hwpx·docx·pdf·xlsx·csv·사진)을 고르면
 *      → 명단의 학생 이름·전화번호를 ○○로 가린 글을 Gemini 에 보낸다(선생님 기기에서, 키는 tsecret/gemini — 알림장 퀴즈와 같은 키)
 *      → ✅ 교사 할 일(기한·제출 내용·제출 방법·제출처) · 🧑‍🏫 교사 일정(날짜·시각·장소) · 🏫 학생 일정(고르면 학급 달력 portal/events)
 *      → 미리보기에서 고치고 고른 것만 저장. 같은 것(종류·날짜·이름)이 이미 있으면 '이미 있음'으로 빼 둔다
 *  저장: tasks/{id} = {k:'task'|'ev', title, date?, time?, what?, how?, to?, place?, memo?, src?, done?, at}   (선생님만 읽기·쓰기)
 *        tsrc/{id}  = {text, name?, at}  원문(가리기 전 글) — '원문 보기'를 누를 때만 읽는다(크니까 듣지 않음)
 *  보이는 곳: 🗂️ 내 업무 화면 · 🏠 홈 '오늘 할 일' 칸(T.workHome) · 📅 달력(보라색, 선생님 화면에만 — T.workCal·T.workOn)
 *  학생 화면에는 아무것도 가지 않는다(학생 일정으로 고른 것만 portal/events 로).
 *
 *  한계: 옛 한글(.hwp)은 브라우저가 못 연다 → hwpx·PDF 로 저장하거나 붙여 넣기. 사진·글자 없는 PDF 는 이름을 가릴 수 없다(그대로 보냄).
 *        기한 알림은 앱을 열었을 때만(푸시 없음).
 */
(function () {
  'use strict';
  // 이 화면 안에서 먼저 찾는 $ — 다른 메뉴 화면에 같은 id 가 있어도 남의 단추를 잡지 않게
  const $ = (id) => { const pg = document.getElementById('p-work'); return (pg && pg.querySelector('[id="' + id + '"]')) || document.getElementById(id); };
  const today = () => todayStr();
  const HOW = ['에듀파인 공문', '업무관리 메신저', '이메일', '구글 폼·설문', 'NEIS', '종이(직접 제출)', '학교 누리집', '구두 보고'];
  const KIND = { task: { i: '✅', n: '교사 할 일' }, ev: { i: '🧑‍🏫', n: '교사 일정' }, stu: { i: '🏫', n: '학생 일정(학급 달력)' } };
  const LIM = { title: 60, what: 300, how: 60, to: 60, place: 60, memo: 300 };
  let view = store.get('wkview', 'task');   // task | ev | done

  /* ---------- 계산 ---------- */
  const all = () => Object.keys(T.d.tasks || {}).map((id) => Object.assign({ id }, T.d.tasks[id])).filter((t) => t && t.title);
  const norm = (s) => String(s || '').replace(/[\s·.,:;()\[\]{}<>~\-_'"!?]/g, '').toLowerCase();
  const dupKey = (t) => (t.k === 'stu' ? 'stu' : t.k) + '|' + (t.date || '') + '|' + norm(t.title);
  const gap = (d) => Math.round((PORTAL.toDate(d) - PORTAL.toDate(today())) / 86400000);
  /** 할 일의 칸: late 기한 지남 · today 오늘 · week 7일 안 · later 그 뒤 · none 기한 없음 · done 끝냄 */
  function bucket(t) {
    if (t.done) return 'done';
    if (!t.date) return 'none';
    const n = gap(t.date);
    return n < 0 ? 'late' : n === 0 ? 'today' : n <= 7 ? 'week' : 'later';
  }
  const ddText = (t) => { if (!t.date) return ''; const n = gap(t.date); return n < 0 ? (-n) + '일 지남' : n === 0 ? (t.k === 'ev' ? '오늘' : '오늘까지') : 'D-' + n; };
  const byDate = (a, b) => ((a.date || '9999') + (a.time || '')).localeCompare((b.date || '9999') + (b.time || ''));
  const tasksOpen = () => all().filter((t) => t.k === 'task' && !t.done).sort(byDate);
  const evNext = () => all().filter((t) => t.k === 'ev' && t.date && t.date >= today()).sort(byDate);
  const when = (t) => (t.date ? PORTAL.shortDay(t.date) : '') + (t.time ? ' ' + t.time : '');

  /** 메뉴 빨간 숫자·상태 한마디: 기한 지남 + 오늘까지 */
  T.workCount = () => {
    const o = tasksOpen(), late = o.filter((t) => bucket(t) === 'late').length, td = o.filter((t) => bucket(t) === 'today').length;
    const evT = all().filter((t) => t.k === 'ev' && t.date === today()).length;
    return { due: late + td, label: T.workDenied ? '⚠️ 보안 규칙을 새로 게시해 주세요' : (late ? '기한 지남 ' + late + ' · ' : '') + '할 일 ' + o.length + '개' + (evT ? ' · 오늘 일정 ' + evT : '') };
  };
  /** 📅 선생님 달력에 얹을 것(보라색). 끝낸 할 일은 뺀다 */
  T.workCal = () => {
    const o = {};
    all().forEach((t) => { if (t.date && !(t.k === 'task' && t.done)) o['wk_' + t.id] = { date: t.date, title: t.title, icon: t.k === 'ev' ? '🧑‍🏫' : '⏰', tk: true }; });
    return o;
  };
  /** 📅 그날 창에 보일 업무 */
  T.workOn = (d) => all().filter((t) => t.date === d).sort(byDate).map((t) => ({ id: t.id, title: t.title, icon: t.k === 'ev' ? '🧑‍🏫' : t.done ? '☑️' : '⏰', sub: t.k === 'ev' ? '교사 일정' + (t.time ? ' ' + t.time : '') : t.done ? '끝낸 할 일' : '할 일 기한' + (t.to ? ' · ' + t.to : '') }));

  /* ---------- 줄 하나 ---------- */
  function row(t) {
    const b = t.k === 'task' ? bucket(t) : (t.date && t.date < today() ? 'past' : '');
    const sub = t.k === 'ev' ? [when(t), t.place].filter(Boolean).join(' · ') : [t.to && '📮 ' + t.to, t.how && '📤 ' + t.how].filter(Boolean).join(' · ');
    return '<li class="wk-row ' + b + (t.done ? ' done' : '') + '">' +
      (t.k === 'task' ? '<label class="wk-chk" title="끝냈어요"><input type="checkbox" data-wdone="' + t.id + '"' + (t.done ? ' checked' : '') + '></label>' : '<span class="wk-ic">🧑‍🏫</span>') +
      '<button type="button" class="wk-main" data-wopen="' + t.id + '"><b>' + esc(t.title) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</button>' +
      (t.date ? '<em class="wk-dd">' + esc(t.k === 'task' ? ddText(t) + (t.date ? ' · ' + PORTAL.shortDay(t.date) : '') : ddText(t)) + '</em>' : '') + '</li>';
  }
  /** 체크(끝냄)·열기를 붙인다 — 홈 칸에서도 같이 쓴다 */
  function bind(el) {
    el.querySelectorAll('[data-wdone]').forEach((x) => (x.onchange = () => setDone(x.dataset.wdone, x.checked)));
    el.querySelectorAll('[data-wopen]').forEach((x) => (x.onclick = () => T.workOpen(x.dataset.wopen)));
  }
  function setDone(id, on) {
    T.upd('', { ['tasks/' + id + '/done']: on ? Date.now() : null }, on ? '☑️ 끝낸 일로 옮겼어요.' : '다시 할 일로 돌렸어요.').catch(() => {});
  }

  /* ---------- 🏠 홈 '오늘 할 일' 칸 ---------- */
  T.workHome = () => {
    if (T.workDenied) return '<div class="h-card h-work"><h3>✅ 오늘 할 일</h3><p class="warn-text small">🗂️ 내 업무를 쓰려면 보안 규칙을 새로 게시해 주세요. (관리 → 설정 → 규칙 복사)</p></div>';
    const o = tasksOpen(), late = o.filter((t) => bucket(t) === 'late'), td = o.filter((t) => bucket(t) === 'today'), wk = o.filter((t) => bucket(t) === 'week');
    const evT = all().filter((t) => t.k === 'ev' && t.date === today()).sort(byDate);
    const shown = late.concat(td, evT, wk).slice(0, 8), more = late.length + td.length + evT.length + wk.length - shown.length;
    return '<div class="h-card h-work" id="hWork"><div class="wk-head"><h3>✅ 오늘 할 일 <small>' + (late.length ? '<b class="warn-text">기한 지남 ' + late.length + '</b> · ' : '') + '오늘 ' + (td.length + evT.length) + ' · 이번 주 ' + wk.length + '</small></h3>' +
      '<div class="row"><button class="btn sm" data-wgo="1">🗂️ 모두 보기</button><button class="btn sm primary" data-wimp="1">📥 업무 넣기</button></div></div>' +
      (shown.length ? '<ul class="wk-list">' + shown.map(row).join('') + '</ul>' + (more > 0 ? '<p class="small muted">… ' + more + '개 더 — 모두 보기</p>' : '')
        : '<p class="h-ok">오늘·이번 주 할 일이 없어요' + (o.length ? ' (그 뒤 할 일 ' + o.length + '개)' : '') + '. 쪽지나 공문이 오면 📥 업무 넣기로 넣어요.</p>') + '</div>';
  };
  T.workBind = (el) => {
    const c = el.querySelector('#hWork'); if (!c) return;
    bind(c);
    c.querySelectorAll('[data-wgo]').forEach((x) => (x.onclick = () => T.go('work')));
    c.querySelectorAll('[data-wimp]').forEach((x) => (x.onclick = () => importModal()));
  };

  /* ---------- 🗂️ 내 업무 화면 ---------- */
  T.pages.work = {
    render(el) {
      const L = all(), open = tasksOpen(), evs = evNext(), done = L.filter((t) => t.k === 'task' && t.done).sort((a, b) => b.done - a.done);
      const evPast = L.filter((t) => t.k === 'ev' && t.date && t.date < today()).sort(byDate).reverse(), evNone = L.filter((t) => t.k === 'ev' && !t.date);
      let body = '';
      if (view === 'task') {
        const sec = [['late', '⏰ 기한 지남'], ['today', '📌 오늘까지'], ['week', '📆 이번 주(7일 안)'], ['later', '🗓️ 그 뒤'], ['none', '📎 기한 없음']];
        body = sec.map(([k, n]) => { const xs = open.filter((t) => bucket(t) === k); return xs.length ? '<h3 class="wk-cap ' + k + '">' + n + ' <small>' + xs.length + '</small></h3><ul class="wk-list">' + xs.map(row).join('') + '</ul>' : ''; }).join('') ||
          '<div class="empty"><b>🎉</b>남은 할 일이 없어요.<br><span class="small muted">쪽지·공문·학사일정을 📥 업무 넣기로 넣으면 AI 가 할 일과 기한을 골라 줘요.</span></div>';
      } else if (view === 'ev') {
        body = (evs.length || evNone.length ? '<ul class="wk-list">' + evs.concat(evNone).map(row).join('') + '</ul>' : '<div class="empty"><b>🧑‍🏫</b>다가오는 교사 일정이 없어요.</div>') +
          (evPast.length ? '<details><summary class="small">지난 일정 ' + evPast.length + '개</summary><ul class="wk-list done">' + evPast.map(row).join('') + '</ul><button class="btn sm ghost" id="wkEvClean">지난 일정 모두 지우기</button></details>' : '');
      } else {
        body = done.length ? '<ul class="wk-list done">' + done.map(row).join('') + '</ul><button class="btn sm ghost" id="wkDoneClean">끝낸 일 모두 지우기</button>' : '<div class="empty"><b>☑️</b>끝낸 일이 아직 없어요. 할 일 앞의 네모를 누르면 여기로 와요.</div>';
      }
      el.innerHTML =
        (T.workDenied ? '<p class="warn-text">⚠️ 🗂️ 내 업무를 쓰려면 Firebase 보안 규칙을 새로 게시해야 해요. (관리 → 설정 → 규칙 복사)</p>' : '') +
        '<div class="card"><div class="wk-head"><h2>🗂️ 내 업무 <small class="muted">선생님만 보여요</small></h2>' +
        '<div class="row"><button class="btn" id="wkAdd">＋ 직접 넣기</button><button class="btn primary" id="wkImp">📥 업무 넣기</button></div></div>' +
        '<p class="small muted">쪽지·공문·학사일정을 붙여 넣거나 파일을 올리면 AI 가 <b>교사 할 일</b>(기한·제출 내용·방법·제출처)과 <b>교사 일정</b>을 골라 줘요. 기한은 🏠 홈 \'오늘 할 일\'과 📅 달력(보라색)에 나와요.</p>' +
        '<div class="seg" id="wkSeg"><button data-v="task" class="' + (view === 'task' ? 'on' : '') + '">✅ 할 일 ' + open.length + '</button><button data-v="ev" class="' + (view === 'ev' ? 'on' : '') + '">🧑‍🏫 교사 일정 ' + evs.length + '</button><button data-v="done" class="' + (view === 'done' ? 'on' : '') + '">☑️ 끝낸 일 ' + done.length + '</button></div>' +
        '<div class="wk-body">' + body + '</div></div>';
      $('wkAdd').onclick = () => editModal(null, view === 'ev' ? 'ev' : 'task');
      $('wkImp').onclick = () => importModal();
      el.querySelectorAll('#wkSeg [data-v]').forEach((b) => (b.onclick = () => { view = b.dataset.v; store.set('wkview', view); T._changedAt = Date.now(); T.render(); }));
      bind(el);
      if ($('wkDoneClean')) $('wkDoneClean').onclick = async () => { if (await ask('끝낸 일 ' + done.length + '개를 지울까요? (원문도 함께)', '지우기', true)) removeMany(done); };
      if ($('wkEvClean')) $('wkEvClean').onclick = async () => { if (await ask('지난 교사 일정 ' + evPast.length + '개를 지울까요?', '지우기', true)) removeMany(evPast); };
    },
  };
  /** 여러 개 지우기 — 다른 업무가 쓰지 않는 원문(tsrc)도 함께 */
  function removeMany(xs) {
    const ids = new Set(xs.map((t) => t.id)), up = {};
    xs.forEach((t) => { up['tasks/' + t.id] = null; });
    const keepSrc = new Set(all().filter((t) => !ids.has(t.id) && t.src).map((t) => t.src));
    xs.forEach((t) => { if (t.src && !keepSrc.has(t.src)) up['tsrc/' + t.src] = null; });
    T.upd('', up, '지웠어요.').catch(() => {});
  }

  /* ---------- 자세히 보기 ---------- */
  T.workOpen = (id) => {
    const t = (T.d.tasks || {})[id]; if (!t) return toast('지워진 업무예요.');
    const it = Object.assign({ id }, t), K = KIND[t.k] || KIND.task;
    const dl = (n, v) => (v ? '<dt>' + n + '</dt><dd>' + esc(v) + '</dd>' : '');
    const m = T.modal('<h3>' + K.i + ' ' + esc(t.title) + '</h3><dl class="wk-det">' +
      dl(t.k === 'ev' ? '날짜' : '기한', t.date ? PORTAL.dayLabel(t.date) + (t.time ? ' ' + t.time : '') + ' (' + ddText(it) + ')' : '정해지지 않음') +
      dl(t.k === 'ev' ? '장소' : '', t.k === 'ev' ? t.place : '') + dl(t.k === 'ev' ? '준비·메모' : '제출 내용', t.what) + dl('제출 방법', t.how) + dl('제출처', t.to) + dl('메모', t.memo) +
      (t.done ? dl('끝낸 때', new Date(t.done).toLocaleString('ko-KR')) : '') + '</dl>' +
      (t.src ? '<details class="wk-src" id="wkSrc"><summary class="small">📄 원문 보기</summary><pre class="small">불러오는 중…</pre></details>' : '') +
      '<div class="row end"><button class="btn red" id="wdX">지우기</button><button class="btn ghost" id="wdE">✏️ 고치기</button>' +
      (t.k === 'task' ? '<button class="btn primary" id="wdD">' + (t.done ? '↩️ 다시 할 일로' : '☑️ 끝냈어요') + '</button>' : '<button class="btn primary" data-close>닫기</button>') + '</div>');
    const sd = m.querySelector('#wkSrc');
    if (sd) sd.ontoggle = () => {
      if (!sd.open || sd._got) return; sd._got = true;
      T.FB.get('tsrc/' + t.src).then((s) => { sd.querySelector('pre').textContent = s ? (s.name ? '[' + s.name + ']\n' : '') + s.text : '원문이 지워졌어요.'; }, () => { sd.querySelector('pre').textContent = '원문을 읽지 못했어요.'; });
    };
    m.querySelector('#wdE').onclick = () => { m.close(); editModal(id); };
    m.querySelector('#wdX').onclick = async () => { if (await ask('"' + t.title + '"을(를) 지울까요?', '지우기', true)) { m.close(); removeMany([it]); } };
    if (m.querySelector('#wdD')) m.querySelector('#wdD').onclick = () => { m.close(); setDone(id, !t.done); };
  };

  /* ---------- 고치기 · 직접 넣기 ---------- */
  const howList = '<datalist id="wkHow">' + HOW.map((h) => '<option value="' + esc(h) + '">').join('') + '</datalist>';
  function editModal(id, kind) {
    const t = id ? (T.d.tasks || {})[id] : null, k0 = t ? t.k : kind || 'task';
    const f = (n, lab, v, ex) => '<label class="field wk-f wk-' + n + '"><span>' + lab + '</span><input id="we_' + n + '" maxlength="' + (LIM[n] || 60) + '" value="' + esc(v || '') + '"' + (ex || '') + '></label>';
    const m = T.modal('<h3>' + (t ? '✏️ 업무 고치기' : '＋ 업무 직접 넣기') + '</h3>' + howList +
      '<div class="seg" id="weK"><button data-k="task" class="' + (k0 === 'task' ? 'on' : '') + '">✅ 할 일</button><button data-k="ev" class="' + (k0 === 'ev' ? 'on' : '') + '">🧑‍🏫 교사 일정</button></div>' +
      '<div class="wk-form k-' + k0 + '" id="weF">' + f('title', '이름', t && t.title) +
      '<div class="row"><label class="field"><span class="wk-dlab">' + (k0 === 'ev' ? '날짜' : '기한') + '</span><input type="date" id="we_date" value="' + esc((t && t.date) || '') + '"></label>' +
      '<label class="field"><span>시각(선택)</span><input type="time" id="we_time" value="' + esc((t && t.time) || '') + '"></label></div>' +
      f('what', '<span class="wk-o-task">제출 내용</span><span class="wk-o-ev">준비·메모</span>', t && t.what) + f('how', '제출 방법', t && t.how, ' list="wkHow"') + f('to', '제출처', t && t.to) + f('place', '장소', t && t.place) + f('memo', '메모', t && t.memo) + '</div>' +
      '<div class="row end"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="weS">저장</button></div>');
    let k = k0;
    m.querySelectorAll('#weK [data-k]').forEach((b) => (b.onclick = () => {
      k = b.dataset.k; m.querySelectorAll('#weK [data-k]').forEach((x) => x.classList.toggle('on', x === b));
      m.querySelector('#weF').className = 'wk-form k-' + k; m.querySelector('.wk-dlab').textContent = k === 'ev' ? '날짜' : '기한';
    }));
    m.querySelector('#weS').onclick = () => {
      const g = (n) => m.querySelector('#we_' + n).value.trim();
      const v = clean({ k, title: g('title'), date: g('date'), time: g('time'), what: g('what'), how: g('how'), to: g('to'), place: g('place'), memo: g('memo') });
      if (!v.title) return toast('이름을 써 주세요.');
      if (k === 'ev' && !v.date) return toast('교사 일정은 날짜가 있어야 해요.');
      v.at = t ? t.at : Date.now();
      if (t && t.src) v.src = t.src;
      if (t && t.done) v.done = t.done;
      T.save('tasks/' + (id || PORTAL.newId()), v, '저장했어요.').then(() => m.close(), () => {});
    };
  }
  /** 저장할 모양으로 다듬기: 빈칸 빼기 · 길이 자르기 · 종류에 안 맞는 칸 빼기 · 날짜/시각 모양 확인 */
  function clean(x) {
    const v = { k: x.k === 'ev' ? 'ev' : 'task' };
    Object.keys(LIM).forEach((n) => { const s = String(x[n] == null ? '' : x[n]).replace(/\s+/g, ' ').trim().slice(0, LIM[n]); if (s) v[n] = s; });
    if (v.k === 'ev') { delete v.how; delete v.to; } else delete v.place;
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(x.date || '')) ? x.date : (x.date ? PORTAL.parseDate(x.date, today()) : null);
    if (d) v.date = d;
    const tm = String(x.time || '').match(/^(\d{1,2}):(\d{2})/);
    if (tm && +tm[1] < 24 && +tm[2] < 60) v.time = pad2(+tm[1]) + ':' + tm[2];
    return v;
  }

  /**
   * 📅 할 일 기한 바로잡기 (2026-12-14) — AI 가 기한을 비워 두거나, 제출 기간의 시작 날·쪽지 보낸 날을 기한으로 고를 때가 있었다.
   *   예) '(12/8/박광호) 12/15(화)~12.23.(수) … 제출' → 기한 12/23 (12/15 는 '부터', 12/8 은 보낸 날)
   *   그 항목의 원문 줄(AI 가 준 line, 없으면 제목 낱말이 가장 많이 겹치는 줄)을 PORTAL.dueOf 로 다시 읽는다.
   */
  function fixDue(v, x, text) {
    let line = String((x && x.line) || '').trim();
    if (!line) {
      const words = String(v.title || '').split(/[\s,·()\[\]]+/).filter((w) => w.length >= 2);
      let best = 0;
      String(text || '').split(/\r?\n/).forEach((l) => { const n = words.filter((w) => l.indexOf(w) >= 0).length; if (n > best && n >= 2) { best = n; line = l; } });
    }
    const due = line && PORTAL.dueOf(line, today());
    if (!due) return;
    const sent = [];   // 쪽지 머리 '(12/8/이름)' 의 날짜 = 보낸 날
    line.replace(/\(\s*(\d{1,2})\s*[./]\s*(\d{1,2})\s*[./][^)]*\)/g, (a, mo, d) => { const t = PORTAL.parseDate(mo + '/' + d, today()); if (t) sent.push(t); return a; });
    if (!v.date || v.date === due.start || sent.indexOf(v.date) >= 0) v.date = due.date;
    if (due.start && due.start !== v.date && !/부터/.test(v.what || '')) v.what = (PORTAL.shortDay(due.start) + '부터 제출' + (v.what ? ' · ' + v.what : '')).slice(0, LIM.what);
  }

  /* ---------- 📥 업무 넣기 ---------- */
  /** 보내기 전 가리기: 명단의 학생 이름(긴 이름부터) → ○○, 전화번호 → 010-****-**** */
  function mask(text) {
    let s = String(text || ''), n = 0;
    const names = T.students(true).map((x) => String(x.name || '').trim()).filter((x) => x.length >= 2).sort((a, b) => b.length - a.length);
    names.forEach((nm) => { const parts = s.split(nm); if (parts.length > 1) { n += parts.length - 1; s = parts.join('○○'); } });
    s = s.replace(/\b(01[016789]|0\d{1,2})[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, () => { n++; return '0**-****-****'; });
    return { text: s, n };
  }
  const loadScript = (src, test) => (test() ? Promise.resolve() : new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error('도구를 불러오지 못했어요(인터넷 확인)')); document.head.appendChild(s);
  }));
  /** hwpx·docx: 압축을 풀어 문단(p)마다 글자(t)를 모은다 */
  async function zipText(buf, re) {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', () => !!window.JSZip);
    const zip = await window.JSZip.loadAsync(buf);
    const names = Object.keys(zip.files).filter((n) => re.test(n)).sort((a, b) => (Number((a.match(/(\d+)\.xml$/) || [])[1]) || 0) - (Number((b.match(/(\d+)\.xml$/) || [])[1]) || 0));
    const out = [];
    for (const n of names) {
      const doc = new DOMParser().parseFromString(await zip.file(n).async('string'), 'application/xml');
      let lastP = null, line = '';
      Array.from(doc.getElementsByTagName('*')).forEach((e) => {
        if (e.localName !== 't') return;
        let p = e.parentNode; while (p && p.localName !== 'p') p = p.parentNode;
        if (p !== lastP) { if (line.trim()) out.push(line.trim()); line = ''; lastP = p; }
        line += e.textContent;
      });
      if (line.trim()) out.push(line.trim());
    }
    return out.join('\n');
  }
  async function pdfText(buf) {
    const V = '3.11.174';
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + V + '/pdf.min.js', () => !!window.pdfjsLib);
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/' + V + '/pdf.worker.min.js';
    const doc = await window.pdfjsLib.getDocument({ data: buf }).promise, out = [];
    for (let p = 1; p <= Math.min(doc.numPages, 30); p++) {
      const tc = await (await doc.getPage(p)).getTextContent();
      let line = '';
      tc.items.forEach((it) => { line += it.str; if (it.hasEOL) { out.push(line); line = ''; } else if (it.str && !/\s$/.test(it.str)) line += ' '; });
      if (line.trim()) out.push(line);
    }
    return out.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  }
  const b64 = (buf) => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  /** 사진 → 긴 변 1800px JPEG (글씨가 읽힐 만큼, 너무 크지 않게) */
  function imgPart(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => {
        const sc = Math.min(1, 1800 / Math.max(im.width, im.height)), c = document.createElement('canvas');
        c.width = Math.round(im.width * sc); c.height = Math.round(im.height * sc);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        res({ inline_data: { mime_type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] } });
      };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('이 사진을 열지 못했어요(HEIC 는 JPG 로 바꿔 주세요)')); };
      im.src = url;
    });
  }
  /** 파일 하나 → {text} 또는 {part}(사진·글자 없는 PDF — AI 에 그대로 보냄) */
  async function readFile(file) {
    const nm = file.name || '', ext = (nm.match(/\.([^.]+)$/) || [])[1] || '';
    const e = ext.toLowerCase();
    if (e === 'hwp') throw new Error('옛 한글(.hwp)은 열 수 없어요. 한글에서 [다른 이름으로 저장] → hwpx 나 PDF 로 저장하거나, 내용을 복사해 붙여 넣어 주세요.');
    if (e === 'hwpx') return { text: await zipText(await file.arrayBuffer(), /^Contents\/section\d+\.xml$/i) };
    if (e === 'docx') return { text: await zipText(await file.arrayBuffer(), /^word\/document\.xml$/i) };
    if (/^xlsx?$/.test(e)) {
      await T.loadXLSX();
      const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true, dateNF: 'yyyy-mm-dd' });
      return { text: wb.SheetNames.map((s) => '[' + s + ']\n' + window.XLSX.utils.sheet_to_csv(wb.Sheets[s], { FS: '\t', dateNF: 'yyyy-mm-dd', blankrows: false })).join('\n\n') };
    }
    if (e === 'pdf' || file.type === 'application/pdf') {
      const buf = await file.arrayBuffer();
      let txt = '';
      try { txt = await pdfText(buf.slice(0)); } catch (er) { console.warn(er); }
      if (txt.replace(/\s/g, '').length >= 20) return { text: txt };
      if (buf.byteLength > 15e6) throw new Error('글자가 없는(스캔한) PDF 가 너무 커요(15MB 넘음). 필요한 쪽만 사진으로 올려 주세요.');
      return { part: { inline_data: { mime_type: 'application/pdf', data: b64(buf) } }, raw: true };
    }
    if (/^image\//.test(file.type) || /^(png|jpe?g|webp|gif|heic|bmp)$/.test(e)) return { part: await imgPart(file), raw: true };
    let txt = await file.text();
    if (txt.indexOf('�') >= 0) txt = new TextDecoder('euc-kr').decode(await file.arrayBuffer());   // 옛 한글 txt·csv
    return { text: txt.replace(/^﻿/, '') };
  }

  const PROMPT = (text, nParts) => {
    const t = today(), y = +t.slice(0, 4), mo = +t.slice(5, 7), sy = mo >= 3 ? y : y - 1, gr = Number((T.d.meta || {}).grade) || 0;
    return `너는 한국 초등학교 ${gr ? gr + '학년 ' : ''}담임 교사의 업무 비서다. [자료]는 학교에서 받은 쪽지·공문·학사일정이다${nParts ? '(사진·PDF 파일 ' + nParts + '개도 함께 읽는다)' : ''}.
오늘은 ${t}(${'일월화수목금토'[new Date(t + 'T00:00').getDay()]}요일)이다. 학년도는 3월에 시작한다: 해가 없는 날짜는 3~12월이면 ${sy}년, 1~2월이면 ${sy + 1}년으로 본다.

[자료]에서 아래 세 가지를 뽑는다.
1) "task" 교사가 해야 할 일(제출·작성·입력·확인·신청·회신·준비·지도 등)
   title: 무엇을 하는지 짧게(30자 안, '○○ 제출', '○○ 입력', '○○ 회신' 처럼)
   date: 기한 'YYYY-MM-DD'('~까지'의 날짜). 제출 기간이 '12/15~12/23'처럼 주어지면 끝 날(12/23)이 기한이고, 시작 날은 what 에 '12/15부터 제출'처럼 적는다. 기한이 없으면 ""
   time: 기한 시각 'HH:MM'(24시간). 없으면 ""
   what: 제출·작성할 내용과 서류(100자 안)
   how: 제출 방법(예: 에듀파인 공문, 업무관리 메신저, 이메일, 구글 폼, NEIS, 종이 직접 제출). 없으면 ""
   to: 제출처(받는 부서·사람·메일 주소 등). 없으면 ""
2) "ev" 교사가 참석하거나 챙겨야 하는 교사 일정(교직원 회의, 연수, 협의회, 출장, 학부모 상담, 업무 행사 등)
   title, date, time(시작 시각), place(장소), what(준비물·메모)
3) "stu" 학생도 알아야 하는 학교 행사·학사일정(방학식, 개학, 현장체험학습, 운동회, 평가, 재량휴업일 등)
   title(20자 안), date

규칙
- 자료에 있는 것만 뽑는다. 날짜·제출처를 지어내지 않는다.
- ${gr ? gr + '학년이 아닌 다른 학년만의 일, ' : ''}다른 업무 담당자만의 일이 분명하면 넣지 않는다. 모든 교사·모든 담임 대상이거나 애매하면 넣는다.
- 일정(ev·stu)이 기간(예: 12/22~12/24)이면 시작 날을 date 로, title 에 '(~12/24)'처럼 끝 날을 붙인다. 할 일(task)은 위처럼 끝 날이 기한이다.
- 쪽지 머리의 '(12/8/박광호)'처럼 날짜와 이름이 함께 든 괄호는 쪽지를 보낸 날·보낸 사람이다. 기한으로 쓰지 않는다.
- 날짜는 12/23, 12.23., 12.23.(수), 12월 23일, 2026.12.23. 처럼 여러 모양으로 온다. 모두 날짜로 읽는다.
- line: 그 항목을 뽑은 원문 줄을 그대로(120자 안) 적는다.
- 같은 일을 두 번 넣지 않는다. 요일 표시는 무시한다. '○○'는 가려 둔 이름이니 그대로 둔다.

JSON 으로만 답한다:
{"items":[{"kind":"task","title":"","date":"","time":"","what":"","how":"","to":"","place":"","line":""}]}

[자료]
${text}`;
  };

  function importModal() {
    if (T.workDenied) return toast('🗂️ 내 업무를 쓰려면 보안 규칙을 새로 게시해 주세요. (관리 → 설정 → 규칙 복사)', 5000);
    const m = T.modal('<h3>📥 업무 넣기</h3>' + howList +
      '<p class="small muted">쪽지·공문·학사일정을 붙여 넣거나 파일을 골라요(txt · hwpx · docx · PDF · 엑셀 · 사진). AI 가 <b>교사 할 일 · 교사 일정 · 학생 일정</b>을 골라 주면, 확인하고 고쳐서 저장해요.</p>' +
      '<div class="row"><label class="btn sm">📁 파일 고르기<input type="file" id="wiF" multiple accept=".txt,.csv,.tsv,.hwpx,.hwp,.docx,.pdf,.xlsx,.xls,.png,.jpg,.jpeg,.webp,.gif,.heic,image/*,application/pdf" hidden></label><span class="small muted" id="wiFs"></span></div>' +
      '<textarea id="wiTa" rows="8" style="width:100%;margin-top:8px" placeholder="예) [교무부] 12월 18일(금)까지 2학기 학교생활기록부 교과 세특 입력을 마치고 메신저로 회신해 주세요.\n12월 16일(수) 15:00 교직원 회의(도서실)"></textarea>' +
      '<p class="small wk-priv">🔒 명단에 있는 학생 이름은 <b>○○</b>로, 전화번호는 가려서 보내요. 사진·스캔 PDF 속 글자는 가릴 수 없어요. 무료 Gemini 키는 보낸 내용이 구글 서비스 개선에 쓰일 수 있으니, 건강·가정 사정 같은 민감한 내용은 빼고 넣어 주세요.</p>' +
      '<p class="small" id="wiSt"></p><div id="wiRes"></div>' +
      '<div class="row end" style="margin-top:10px"><button class="btn ghost" data-close>닫기</button><button class="btn" id="wiAi">🤖 AI 로 읽기</button><button class="btn primary hidden" id="wiSave">저장</button></div>', 'wide');
    const ta = m.querySelector('#wiTa'), st = m.querySelector('#wiSt'), res = m.querySelector('#wiRes'), sv = m.querySelector('#wiSave'), aiB = m.querySelector('#wiAi');
    const parts = [], fnames = [];   // 사진·글자 없는 PDF(그대로 보냄) · 넣은 파일 이름
    let items = [];
    const drawFiles = () => { m.querySelector('#wiFs').innerHTML = fnames.map((n, i) => '<span class="chip">' + esc(n) + '</span>').join(' ') + (parts.length ? ' <span class="warn-text">(사진·스캔 ' + parts.length + '개는 이름을 못 가려요)</span>' : ''); };
    m.querySelector('#wiF').onchange = async (ev) => {
      const files = Array.from(ev.target.files || []); ev.target.value = '';
      for (const file of files) {
        st.textContent = '📄 ' + file.name + ' 읽는 중…';
        try {
          const r = await readFile(file);
          if (r.part) parts.push(r.part);
          else if (r.text && r.text.trim()) ta.value = (ta.value.trim() ? ta.value.trim() + '\n\n' : '') + '[' + file.name + ']\n' + r.text.trim();
          else throw new Error('글자를 찾지 못했어요');
          fnames.push(file.name);
          st.textContent = '';
        } catch (e) { console.warn(e); st.innerHTML = '<span class="warn-text">⚠️ ' + esc(file.name) + ': ' + esc(e.message) + '</span>'; }
      }
      drawFiles();
    };

    aiB.onclick = async () => {
      const raw = ta.value.trim();
      if (!raw && !parts.length) return toast('글을 붙여 넣거나 파일을 골라 주세요.');
      const key = await T.ai.getKey().catch(() => '');
      if (!key) { st.innerHTML = '<span class="warn-text">🔑 Gemini API 키가 아직 없어요. 관리 → 설정 → 🤖 AI 도우미에서 키를 넣어 주세요.</span> 키 없이도 [＋ 직접 넣기]로 넣을 수 있어요.'; return; }
      const mk = mask(raw.slice(0, 20000));
      aiB.disabled = true; st.textContent = '🤖 읽는 중… (10~30초)' + (mk.n ? ' · 이름·전화번호 ' + mk.n + '곳을 가려서 보냈어요' : '');
      try {
        const out = await T.ai.callGemini(key, PROMPT(mk.text, parts.length), parts, { temp: 0.2 });
        items = (out && Array.isArray(out.items) ? out.items : []).slice(0, 40).map((x) => {
          const k = /^(task|ev|stu)$/.test(x && x.kind) ? x.kind : 'task';
          const v = clean(Object.assign({}, x, { k: k === 'stu' ? 'ev' : k }));
          v.k = k; v.on = true;
          if (k === 'task') fixDue(v, x, mk.text);
          return v;
        }).filter((v) => v.title);
        if (!items.length) { st.textContent = '할 일이나 일정을 찾지 못했어요. 글을 확인하고 한 번 더 눌러 보거나 [＋ 직접 넣기]를 써 주세요.'; aiB.disabled = false; return; }
        // 이미 있는 것(같은 종류·날짜·이름)은 체크를 꺼 둔다 · 학생 일정은 기본으로 꺼 둔다(학생 화면에 나가니까 선생님이 골라야)
        const have = new Set(all().map(dupKey).concat(PORTAL.eventList((T.d.portal || {}).events).map((e) => 'stu|' + e.date + '|' + norm(e.title))));
        items.forEach((v) => { v.dup = have.has(dupKey(v)); if (v.dup || v.k === 'stu') v.on = false; });
        st.textContent = '✅ ' + items.length + '개를 찾았어요. 확인하고 고친 뒤 저장해 주세요.' + (mk.n ? ' (이름·전화번호 ' + mk.n + '곳을 가려서 보냈어요)' : '');
        drawItems(); aiB.textContent = '🔄 다시 읽기';
      } catch (e) {
        console.warn(e);
        st.innerHTML = '<span class="warn-text">⚠️ AI 가 읽지 못했어요: ' + esc(e.message || e) + '</span>';
      }
      aiB.disabled = false;
    };

    function drawItems() {
      const f = (i, n, ph, v, ex) => '<input data-i="' + i + '" data-f="' + n + '" class="wk-' + n + '" placeholder="' + ph + '" title="' + ph + '" maxlength="' + (LIM[n] || 60) + '" value="' + esc(v || '') + '"' + (ex || '') + '>';
      res.innerHTML = '<div class="wk-items">' + items.map((v, i) => '<div class="wk-it k-' + v.k + (v.on ? '' : ' off') + '">' +
        '<div class="row"><label class="chk"><input type="checkbox" data-i="' + i + '" data-f="on"' + (v.on ? ' checked' : '') + '></label>' +
        '<select data-i="' + i + '" data-f="k">' + Object.keys(KIND).map((k) => '<option value="' + k + '"' + (v.k === k ? ' selected' : '') + '>' + KIND[k].i + ' ' + KIND[k].n + '</option>').join('') + '</select>' +
        (v.dup ? '<span class="chip">이미 있음</span>' : '') + (!v.date && v.k !== 'task' ? '<span class="chip bad">날짜 필요</span>' : '') + '</div>' +
        f(i, 'title', '이름', v.title, ' style="width:100%"') +
        '<div class="row"><input type="date" data-i="' + i + '" data-f="date" value="' + esc(v.date || '') + '"><input type="time" class="wk-time" data-i="' + i + '" data-f="time" value="' + esc(v.time || '') + '">' + f(i, 'place', '장소', v.place) + '</div>' +
        '<div class="row">' + f(i, 'what', '제출 내용 · 준비물', v.what) + f(i, 'how', '제출 방법', v.how, ' list="wkHow"') + f(i, 'to', '제출처', v.to) + '</div></div>').join('') + '</div>';
      res.querySelectorAll('[data-f]').forEach((x) => {
        const on = () => {
          const v = items[+x.dataset.i], n = x.dataset.f;
          if (n === 'on') v.on = x.checked; else v[n] = x.value;
          if (n === 'k' || n === 'on') drawItems(); else count();
        };
        x.onchange = on; if (x.tagName === 'INPUT' && x.type !== 'checkbox') x.oninput = on;
      });
      count();
    }
    function count() {
      const n = items.filter((v) => v.on).length;
      sv.classList.toggle('hidden', !items.length); sv.disabled = !n; sv.textContent = n ? '고른 ' + n + '개 저장' : '저장할 것을 골라 주세요';
    }

    sv.onclick = () => {
      const pick = items.filter((v) => v.on), up = {}, now = Date.now();
      const bad = pick.filter((v) => v.k !== 'task' && !(v.date && /^\d{4}-\d{2}-\d{2}$/.test(v.date)));
      if (bad.length) return toast('일정에는 날짜가 있어야 해요: ' + bad[0].title, 4000);
      if (pick.some((v) => !String(v.title || '').trim())) return toast('이름이 빈 칸이 있어요.');
      const srcId = PORTAL.newId();
      let nT = 0, nS = 0;
      pick.forEach((v, i) => {
        if (v.k === 'stu') {   // 🏫 학생 일정 → 학급 달력(학생 화면 D-day)
          const title = String(v.title).trim().slice(0, 24);
          up['portal/events/' + PORTAL.newId() + i] = { date: v.date, title, icon: PORTAL.guessIcon(title) };
          nS++; return;
        }
        const c = clean(v); c.at = now + i; c.src = srcId;
        up['tasks/' + PORTAL.newId() + i] = c; nT++;
      });
      if (nT) up['tsrc/' + srcId] = { text: (ta.value.trim() || '(사진·PDF만 넣음)').slice(0, 30000), at: now, name: fnames.join(', ').slice(0, 200) || null };
      if (up['tsrc/' + srcId] && up['tsrc/' + srcId].name == null) delete up['tsrc/' + srcId].name;
      T.upd('', up, '🗂️ ' + [nT && '업무 ' + nT + '개', nS && '학생 일정 ' + nS + '개(학급 달력)'].filter(Boolean).join(' · ') + '를 넣었어요.').then(() => m.close(), () => {});
    };
  }
  T.workImport = importModal;
  T.workEdit = editModal;
  T.workMask = mask;   // 시험용
  T.workRead = readFile;   // 시험용(파일 읽기)
})();
