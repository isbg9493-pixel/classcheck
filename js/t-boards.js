/**
 * 교사 화면 ① 체크보드
 *   - 보드를 탭으로 넘겨 보기 (과제 📘 / 가정통신문 📄 — 통신문은 세부 항목 최대 5개)
 *   - 학생 칸을 누르면 선생님이 대신 체크/취소 (학생이 스스로 한 것은 '스스로' 표시)
 *   - '안 한 학생만' 보기, 큰 화면으로 안 한 학생 띄우기, 마감·보관·수정·삭제
 * 데이터: boards/{bid} = {title, kind:'hw'|'notice', items:{i1:'동의서'…}, memo, date, month, emoji, closed, archived, created}
 *         checks/{bid}/{sid} = {d:true} 또는 {i:{i1:true}}, at, by:'s'(학생)|'t'(교사)
 */
(function () {
  'use strict';
  const EMOJI = ['📘', '📄', '✏️', '📚', '🧮', '🎨', '🔬', '🎵', '⚽', '🥛', '🪥', '📝', '💌', '🗓️', '⭐'];
  let sel = store.get('bsel', null), filter = 'all', showArch = false;

  const list = () => Object.keys(T.d.boards || {}).map((k) => Object.assign({ bid: k }, T.d.boards[k]))
    .filter((b) => showArch || !b.archived)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.created || 0) - (a.created || 0));
  const chk = (bid, sid) => ((T.d.checks || {})[bid] || {})[sid] || null;
  const doneOf = (b, sid) => { const c = cellScore(b, chk(b.bid, sid)); return c.max > 0 && c.got === c.max; };

  T.pages.boards = {
    render(el) {
      const bs = list(), st = T.students();
      if (!bs.some((b) => b.bid === sel)) sel = bs.length ? bs[0].bid : null;
      const tabs = '<nav class="tabs">' + bs.map((b) => {
        const n = st.filter((s) => doneOf(b, s.sid)).length;
        return '<button class="tab' + (b.bid === sel ? ' on' : '') + (b.archived ? ' arch' : '') + '" data-b="' + b.bid + '">' + esc(b.emoji || '📘') + ' ' + esc(b.title) +
          '<span class="cnt">' + n + '/' + st.length + '</span>' + (b.closed ? '🔒' : '') + '</button>';
      }).join('') + '<button class="tab add" id="addB">＋ 새 체크보드</button></nav>';

      if (!st.length) {
        el.innerHTML = '<div class="card empty"><b>👥</b>먼저 <b>명단·모둠</b>에서 학생 명단을 올려 주세요.<br><br><button class="btn primary" id="goR">명단 올리러 가기</button></div>';
        $('goR').onclick = () => T.go('roster'); return;
      }
      if (!bs.length) {
        el.innerHTML = tabs + '<div class="card empty"><b>📋</b>아직 체크보드가 없어요.<br>숙제·준비물은 <b>과제</b>, 동의서·회신서는 <b>가정통신문</b>으로 만들어요.<br><br>' +
          '<div class="row" style="justify-content:center"><button class="btn primary" id="q1">📘 오늘 과제 만들기</button><button class="btn" id="q2">📄 가정통신문 만들기</button></div>' +
          (Object.keys(T.d.boards || {}).length ? '<p><button class="btn ghost sm" id="arch">📦 보관한 보드 보기</button></p>' : '') + '</div>';
        $('addB').onclick = () => editor();
        $('q1').onclick = () => editor({ kind: 'hw', title: '오늘 숙제', emoji: '📘' });
        $('q2').onclick = () => editor({ kind: 'notice', title: '가정통신문', emoji: '📄', items: { i1: '' } });
        if ($('arch')) $('arch').onclick = () => { showArch = true; T.render(); };
        return;
      }
      const b = bs.find((x) => x.bid === sel);
      const items = boardItems(b);
      const total = st.length, done = st.filter((s) => doneOf(b, s.sid)).length;
      const itemStat = items ? '<div class="row item-stat">' + items.map((k, n) => {
        const c = st.filter((s) => ((chk(b.bid, s.sid) || {}).i || {})[k]).length;
        return '<span class="chip ' + (c === total ? 'ok' : '') + '">' + '①②③④⑤'[n] + ' ' + esc(b.items[k]) + ' ' + c + '/' + total + '</span>';
      }).join('') + '</div>' : '';

      const shown = st.filter((s) => filter === 'all' || !doneOf(b, s.sid));
      const cards = shown.map((s) => {
        const c = chk(b.bid, s.sid) || {};
        const dn = doneOf(b, s.sid);
        const by = c.at ? (c.by === 's' ? '<em class="by s">스스로</em>' : '<em class="by t">선생님</em>') : '';
        const pills = items ? '<div class="pills">' + items.map((k, n) => '<button class="pill' + ((c.i || {})[k] ? ' on' : '') + '" data-s="' + s.sid + '" data-k="' + k + '" title="' + esc(b.items[k]) + '">' + (n + 1) + '</button>').join('') + '</div>' : '';
        return '<div class="stu' + (dn ? ' done' : '') + '" data-s="' + s.sid + '"><span class="no">' + s.no + '</span><span class="nm">' + esc(s.name) + '</span>' + (dn && !items ? '<span class="ck">✓</span>' : '') + by + pills + '</div>';
      }).join('') || '<div class="empty"><b>🎉</b>모두 했어요!</div>';

      el.innerHTML = tabs +
        '<div class="card board">' +
        '<div class="board-head"><div class="grow"><h2>' + esc(b.emoji || '📘') + ' ' + esc(b.title) + ' ' +
        (b.kind === 'notice' ? '<span class="chip pri">가정통신문</span>' : '<span class="chip">과제</span>') +
        (b.closed ? ' <span class="chip bad">🔒 마감</span>' : '') + (b.archived ? ' <span class="chip">📦 보관됨</span>' : '') + '</h2>' +
        '<p class="muted small">' + esc(b.date) + (b.memo ? ' · ' + esc(b.memo) : '') + '</p></div>' +
        '<div class="big-num"><b>' + done + '</b>/' + total + '<small>' + (total ? Math.round(done / total * 100) : 0) + '%</small></div></div>' +
        '<div class="bar"><i style="width:' + (total ? done / total * 100 : 0) + '%"></i></div>' + itemStat +
        '<div class="row tools noprint">' +
        '<div class="seg"><button data-f="all" class="' + (filter === 'all' ? 'on' : '') + '">모두</button><button data-f="todo" class="' + (filter === 'todo' ? 'on' : '') + '">안 한 학생만</button></div>' +
        '<span class="grow"></span>' +
        '<button class="btn sm" id="big">📺 안 한 학생 크게</button>' +
        '<button class="btn sm" id="close">' + (b.closed ? '🔓 다시 열기' : '🔒 마감') + '</button>' +
        '<button class="btn sm" id="edit">✏️ 수정</button>' +
        '<button class="btn sm" id="arch">' + (b.archived ? '📤 꺼내기' : '📦 보관') + '</button>' +
        '<button class="btn sm ghost" id="del">🗑</button></div>' +
        '<p class="hint small muted">학생 칸을 누르면 선생님이 대신 체크하거나 취소해요.' + (items ? ' 숫자 칸은 통신문 항목별 체크예요.' : '') + '</p>' +
        '<div class="stu-grid">' + cards + '</div></div>' +
        '<p class="small muted center"><button class="btn ghost sm" id="sa">' + (showArch ? '보관한 보드 숨기기' : '📦 보관한 보드도 보기') + '</button></p>';

      el.querySelectorAll('.tab[data-b]').forEach((t) => { t.onclick = () => { sel = t.dataset.b; store.set('bsel', sel); T.render(); }; });
      $('addB').onclick = () => editor();
      $('sa').onclick = () => { showArch = !showArch; T.render(); };
      el.querySelectorAll('.seg button').forEach((x) => { x.onclick = () => { filter = x.dataset.f; T.render(); }; });
      $('big').onclick = () => bigTodo(b);
      $('close').onclick = () => T.save('boards/' + b.bid + '/closed', !b.closed, b.closed ? '다시 열었어요. 학생이 체크할 수 있어요.' : '마감했어요. 학생은 더 이상 바꿀 수 없어요.');
      $('edit').onclick = () => editor(b);
      $('arch').onclick = () => T.save('boards/' + b.bid + '/archived', !b.archived, b.archived ? '꺼냈어요.' : '보관했어요. 점수 계산에는 그대로 들어가요.');
      $('del').onclick = async () => {
        if (!(await ask('"' + b.title + '" 보드와 체크 기록을 모두 지울까요?\n모둠 점수에서도 빠져요. 되돌릴 수 없어요.\n(점수에 남기려면 "보관"을 쓰세요)', '지우기', true))) return;
        T.upd('', { ['boards/' + b.bid]: null, ['checks/' + b.bid]: null }, '지웠어요.');
      };
      // 학생 칸 누르기
      el.querySelectorAll('.stu').forEach((card) => {
        card.onclick = (e) => {
          if (e.target.closest('.pill')) return;
          const sid = card.dataset.s, c = chk(b.bid, sid) || {};
          if (items) {
            const all = items.every((k) => (c.i || {})[k]);
            const i = {}; if (!all) items.forEach((k) => { i[k] = true; });
            setChk(b.bid, sid, all ? { at: Date.now(), by: 't' } : { i, at: Date.now(), by: 't' });
            all ? SFX.undo() : SFX.ding();
          } else {
            const v = !(c.d === true);
            setChk(b.bid, sid, { d: v, at: Date.now(), by: 't' }); v ? SFX.ding() : SFX.undo();
          }
        };
      });
      el.querySelectorAll('.pill').forEach((p) => {
        p.onclick = () => {
          const sid = p.dataset.s, k = p.dataset.k, c = chk(b.bid, sid) || {};
          const i = {}; items.forEach((x) => { if ((c.i || {})[x]) i[x] = true; });
          if (i[k]) { delete i[k]; SFX.undo(); } else { i[k] = true; SFX.ding(); }
          setChk(b.bid, sid, Object.keys(i).length ? { i, at: Date.now(), by: 't' } : { at: Date.now(), by: 't' });
        };
      });
    }
  };

  function setChk(bid, sid, v) {
    T.d.checks = T.d.checks || {}; T.d.checks[bid] = T.d.checks[bid] || {}; T.d.checks[bid][sid] = v; T.render();   // 바로 보이게
    T.FB.set('checks/' + bid + '/' + sid, v).catch((e) => toast('저장 실패: ' + (e.code || e.message)));
  }

  /** 아직 안 한 학생을 TV에 크게 */
  function bigTodo(b) {
    const todo = T.students().filter((s) => !doneOf(b, s.sid));
    const m = T.modal('<div class="big-todo"><h2>' + esc(b.emoji || '📘') + ' ' + esc(b.title) + '</h2>' +
      (todo.length ? '<p class="muted">아직 체크하지 않은 친구 ' + todo.length + '명</p><div class="todo-names">' + todo.map((s) => '<span>' + s.no + ' ' + esc(s.name) + '</span>').join('') + '</div>'
        : '<p class="all-done pop">🎉 모두 했어요!</p>') +
      '<div class="row end"><button class="btn primary" data-close>닫기</button></div></div>', 'wide');
    if (!todo.length) { SFX.fanfare(); FX.confetti(140); }
    return m;
  }

  /** 새 보드 / 수정 창 */
  function editor(b) {
    const isNew = !b || !b.bid;
    b = Object.assign({ kind: 'hw', title: '', emoji: '📘', date: todayStr(), memo: '', items: {} }, b || {});
    let kind = b.kind, emoji = b.emoji;
    const itemKeys = Object.keys(b.items || {});
    const m = T.modal(
      '<h3>' + (isNew ? '새 체크보드' : '체크보드 고치기') + '</h3>' +
      '<div class="seg wide" id="kind"><button data-k="hw">📘 과제 (한 번 체크)</button><button data-k="notice">📄 가정통신문 (항목별)</button></div>' +
      '<label class="field"><span>제목</span><input id="bt" maxlength="30" value="' + esc(b.title) + '" placeholder="예) 수학 익힘책 52~53쪽"></label>' +
      '<div class="row"><label class="field grow"><span>날짜 (모둠 점수는 이 날짜의 달로 계산)</span><input type="date" id="bd" value="' + esc(b.date) + '"></label></div>' +
      '<div class="field"><span>그림</span><div class="emojis" id="em">' + EMOJI.map((e) => '<button type="button" data-e="' + e + '">' + e + '</button>').join('') + '</div></div>' +
      '<label class="field"><span>메모 (학생 화면에 보여요, 선택)</span><input id="bm" maxlength="80" value="' + esc(b.memo || '') + '" placeholder="예) 내일까지 · 부모님 서명 꼭!"></label>' +
      '<div class="field" id="itemsBox"><span>통신문 항목 (최대 5개)</span><div id="items"></div><button type="button" class="btn sm ghost" id="addI">＋ 항목 추가</button></div>' +
      '<div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">' + (isNew ? '만들기' : '저장') + '</button></div>');
    const items = itemKeys.length ? itemKeys.map((k) => ({ k, v: b.items[k] })) : [{ k: null, v: '' }];
    const drawItems = () => {
      m.querySelector('#items').innerHTML = items.map((it, n) => '<div class="row item-row"><b>' + '①②③④⑤'[n] + '</b><input class="grow" data-n="' + n + '" maxlength="20" value="' + esc(it.v) + '" placeholder="예) 현장체험학습 동의서"><button type="button" class="btn sm ghost" data-x="' + n + '">✕</button></div>').join('');
      m.querySelectorAll('#items input').forEach((i) => { i.oninput = () => { items[+i.dataset.n].v = i.value; }; });
      m.querySelectorAll('#items [data-x]').forEach((x) => { x.onclick = () => { if (items.length > 1) { items.splice(+x.dataset.x, 1); drawItems(); } }; });
      m.querySelector('#addI').disabled = items.length >= 5;
    };
    const drawKind = () => {
      m.querySelectorAll('#kind button').forEach((x) => x.classList.toggle('on', x.dataset.k === kind));
      m.querySelector('#itemsBox').classList.toggle('hidden', kind !== 'notice');
      m.querySelectorAll('#em button').forEach((x) => x.classList.toggle('on', x.dataset.e === emoji));
    };
    m.querySelectorAll('#kind button').forEach((x) => { x.onclick = () => { kind = x.dataset.k; if (isNew) emoji = kind === 'notice' ? '📄' : '📘'; drawKind(); }; });
    m.querySelectorAll('#em button').forEach((x) => { x.onclick = () => { emoji = x.dataset.e; drawKind(); }; });
    m.querySelector('#addI').onclick = () => { if (items.length < 5) { items.push({ k: null, v: '' }); drawItems(); m.querySelector('#items input:last-of-type') && m.querySelectorAll('#items input')[items.length - 1].focus(); } };
    drawItems(); drawKind();
    setTimeout(() => m.querySelector('#bt').focus(), 50);

    m.querySelector('#ok').onclick = async () => {
      const title = m.querySelector('#bt').value.trim();
      const date = m.querySelector('#bd').value || todayStr();
      if (!title) return toast('제목을 넣어 주세요.');
      const nb = { title, kind, emoji, date, month: date.slice(0, 7), memo: m.querySelector('#bm').value.trim(),
        closed: !!b.closed, archived: !!b.archived, created: b.created || Date.now() };
      if (kind === 'notice') {
        const its = items.map((x) => ({ k: x.k, v: String(x.v || '').trim() })).filter((x) => x.v);
        if (!its.length) return toast('통신문 항목을 하나 이상 넣어 주세요.');
        // 원래 있던 항목은 같은 키를 쓴다(학생 체크가 그대로 남게). 새 항목은 빈 번호를 쓴다
        const used = {}; its.forEach((x) => { if (x.k) used[x.k] = 1; });
        let n = 1; nb.items = {};
        its.forEach((x) => { if (!x.k) { while (used['i' + n]) n++; x.k = 'i' + n; used[x.k] = 1; } nb.items[x.k] = x.v; });
      }
      const bid = isNew ? 'b' + Date.now().toString(36) : b.bid;
      const up = { ['boards/' + bid]: nb };
      // 지운 통신문 항목·종류가 바뀐 경우: 남아 있는 체크 정리 (점수가 틀어지지 않게)
      if (!isNew) {
        const old = (T.d.checks || {})[bid] || {};
        Object.keys(old).forEach((sid) => {
          const c = old[sid] || {};
          if (kind === 'hw' && c.i) up['checks/' + bid + '/' + sid + '/i'] = null;
          if (kind === 'notice') {
            if (c.d != null) up['checks/' + bid + '/' + sid + '/d'] = null;
            Object.keys(c.i || {}).forEach((k) => { if (!nb.items[k]) up['checks/' + bid + '/' + sid + '/i/' + k] = null; });
          }
        });
      }
      await T.upd('', up, isNew ? '만들었어요! 학생 화면에 바로 나타나요.' : '고쳤어요.');
      sel = bid; store.set('bsel', sel); m.close(); T.render();
    };
  }
  T.boardEditor = editor;
})();
