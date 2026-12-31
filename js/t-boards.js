/**
 * 교사 화면 ① 체크보드
 *   - 보드를 탭으로 넘겨 보기. 보드는 '체크 종류'(우유·잔반 통과·과제 제출·가정통신문 + 선생님이 만든 것)로 만든다
 *   - 학생 칸을 누르면 선생님이 대신 체크/취소 (학생이 스스로 한 것은 '스스로' 표시)
 *   - 매일 보드(우유·잔반): 날짜를 골라 그날 체크를 본다 (기본 오늘)
 *   - 증빙 보드: 📎 표시를 누르면 학생 증빙(사진·링크·메모), [증빙 모아보기]
 *   - '안 한 학생만' 보기, 큰 화면으로 안 한 학생 띄우기, 마감·보관·수정·삭제
 *   - [체크 종류 관리]: 종류 추가·수정·삭제 (아이콘 전/후, 소리, 매일 여부, 증빙, 통신문 기본 항목)
 * 데이터: types/{tid} · boards/{bid} = {title, kind, items, memo, date, month, emoji, done, sound, daily, proof, type, closed, archived, created, quiz}
 *         📢 알림장(kind 'memo'): memo = 알림장 내용(긴 글), quiz = {q1:{q, o[]}} (정답 없음) · quizKey/{bid} = {q1: 정답 번호} (선생님만)
 *         quizTry/{bid}/{sid} = {n: 몇 번째 도전, ans, at} — 학생이 맞힐 때까지. 통과하면 checks/{bid}/{sid}.n = 통과한 도전 번호
 *         checks/{bid}/{sid} (보통) · days/{bid}/{날짜}/{sid} (매일) · proofs/{bid}/{sid} + proofImg/{bid}/{sid}
 */
(function () {
  'use strict';
  // 이 화면 안에서 먼저 찾는 $ (2026-12-12): 같은 id(add·cp·csv·pw…)가 다른 메뉴 화면에도 있어서, 문서 전체에서 찾으면 먼저 그려진 남의 단추에 동작이 붙었다(상점 [＋ 품목 추가]가 안 눌림)
  const $ = (id) => { const pg = document.getElementById('p-boards'); return (pg && pg.querySelector('[id="' + id + '"]')) || document.getElementById(id); };
  const ICONS = ['🐄', '🥛', '🍱', '😋', '🍽️', '✨', '📝', '💯', '📄', '📨', '📘', '📚', '✏️', '🧮', '🎨', '🔬', '🎵', '⚽', '🪥', '😁', '💌', '🗓️', '⭐', '🌟', '✅', '👍', '🏃', '📖', '🧹', '🌱', '💧', '🎒'];
  let sel = store.get('bsel', null), filter = 'all', showArch = false, day = todayStr(), moreOpen = false;

  const list = () => Object.keys(T.d.boards || {}).map((k) => Object.assign({ bid: k }, T.d.boards[k]))
    .filter((b) => showArch || !b.archived).sort(boardSort);   // 선생님이 정한 순서 (◀ ▶)
  const chkPath = (b, sid) => (b.daily ? 'days/' + b.bid + '/' + day + '/' + sid : 'checks/' + b.bid + '/' + sid);
  const chk = (b, sid) => (b.daily ? ((((T.d.days || {})[b.bid] || {})[day] || {})[sid]) : (((T.d.checks || {})[b.bid] || {})[sid])) || null;
  const catSel = {};   // 묶음별로 마지막에 본 보드 (묶음 탭을 다시 누르면 거기로)
  T.openBoard = (bid) => { sel = bid; store.set('bsel', sel); T.render(); };   // 묶음 안 보드도 바로 열기
  const seenDone = {};   // 칸별로 지난번에 다 됐었는지 (완료 아이콘 효과를 방금 바뀐 칸에만 주려고)
  /** 🙅 이 보드가 해당 없는 학생인가 / 이 보드를 해야 하는 학생들 */
  const skipOf = (b, sid) => isSkip(T.d.skip, b.bid, sid);
  const needOf = (b, st) => st.filter((s) => !skipOf(b, s.sid));
  const doneOf = (b, sid) => { const c = cellScore(b, chk(b, sid), b.daily ? day : null); return c.max > 0 && c.got === c.max; };
  const kindLabel = (k) => (k === 'notice' ? '항목별' : k === 'memo' ? '📢 알림장 퀴즈' : '한 번 체크');
  const OX = ['⭕ 맞아요', '❌ 아니에요'];   // O·X 문제의 보기 (알림장 퀴즈)
  // ⏰ 예약 게시: boards/{bid}/pubAt(ms) 이 지나야 학생에게 보인다(규칙도 그 전엔 학생 쓰기 거절)
  const waiting = (b) => b && b.pubAt && b.pubAt > Date.now();
  const hm = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  const localDT = (t) => { const d = new Date(t); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  /**
   * 👑 모둠장 제출 보드(boards/{bid}/lead, 한 번 체크 보드만): 보드 날짜의 모둠장만 내면 되고 나머지 모둠원은 '해당 없음'(skip)으로 둔다.
   *  → 해당 없음의 기존 길을 그대로 탄다: 모둠장이 아닌 학생 화면에는 보드가 안 보이고, 모둠 점수는 모둠장 한 칸(냈으면 10점), MKL 은 낸 모둠장에게.
   *  - 모둠장 = 그 달 모둠의 모둠 안 번호순으로 등교일마다 한 칸씩(leaderOf), 결석이면 다음 번호. 이미 낸 모둠원이 있으면 그 학생 그대로.
   *  - 선생님 화면이 열려 있을 때 맞춘다(출결을 넣으면 바로 다음 번호로). 날짜가 지난 보드는 건드리지 않는다(기록 고정). 그 달 모둠이 없으면 보통 보드처럼 둔다.
   */
  /** 그 달 모둠이 아직 없으면 가장 가까운 지난달 모둠을 쓴다(2026-12-18 — 달이 바뀌고 모둠을 새로 안 만들면 모둠장 제출이 '모든 학생 보드'로 남았다) */
  const grpFor = (m) => {
    const g = T.groups(m) || {}; if (Object.keys(g).length) return g;
    const ms = Object.keys(T.d.months || {}).filter((k) => k < m && Object.keys(((T.d.months[k] || {}).groups) || {}).length).sort();
    return ms.length ? T.d.months[ms[ms.length - 1]].groups : {};
  };
  T.grpFor = grpFor;
  const leadsOf = (b) => {
    const groups = grpFor((b.date || '').slice(0, 7)), cur = (T.d.skip || {})[b.bid] || {}, chk = (T.d.checks || {})[b.bid] || {}, out = {};
    Object.keys(groups).forEach((g) => {
      const o = groupOrd(groups[g], T.d.roster);
      const done = o.find((x) => chk[x] && !cur[x]);
      const L = done || leaderOf(groups[g], T.d.roster, b.date, T.d.meta, b.date <= todayStr() ? T.d.att : null);
      if (L) out[g] = L;
    });
    return out;
  };
  let leadBusy = false;
  T.leadSync = () => {
    if (leadBusy || !T.d.boards || !T.d.roster) return;
    const today = todayStr(), up = {};
    Object.keys(T.d.boards).forEach((bid) => {
      const b = T.d.boards[bid];
      if (!b || !b.lead || b.daily || b.archived || !b.date || b.date < today) return;
      const L = leadsOf(Object.assign({ bid: bid }, b)), isL = {}; Object.keys(L).forEach((g) => { isL[L[g]] = true; });
      if (!Object.keys(L).length) return;
      const cur = (T.d.skip || {})[bid] || {};
      T.students().forEach((x) => { if (!isL[x.sid] && !cur[x.sid]) up['skip/' + bid + '/' + x.sid] = true; if (isL[x.sid] && cur[x.sid]) up['skip/' + bid + '/' + x.sid] = null; });
    });
    // 📣 오늘의 모둠장을 학생 화면에 알려 준다(months/{달}/lead/{오늘}/{gid} = sid — 결석까지 따진 것. 학생은 출석부를 못 읽어서 선생님 화면이 적어 준다)
    if (!offDay(today, { off: (T.d.meta || {}).off })) {
      const M = today.slice(0, 7), G = grpFor(M), pub = ((((T.d.months || {})[M] || {}).lead || {})[today]) || {};
      Object.keys(G).forEach((g) => { const L = leaderOf(G[g], T.d.roster, today, T.d.meta, T.d.att); if ((pub[g] || null) !== (L || null)) up['months/' + M + '/lead/' + today + '/' + g] = L || null; });
      Object.keys(pub).forEach((g) => { if (!G[g]) up['months/' + M + '/lead/' + today + '/' + g] = null; });
    }
    if (!Object.keys(up).length) return;
    leadBusy = true;
    T.FB.update('', up).catch(() => {}).then(() => { leadBusy = false; });
  };

  /** 예약한 알림장이 게시되면 그보다 앞선 알림장을 보관 + 날짜가 지난 알림장도 보관 (선생님 화면이 열려 있을 때 정리 — 학생 화면은 이것과 상관없이 오늘(이후) 최신 것만 탭으로 보여 줌) */
  function memoCleanup() {
    const all = Object.keys(T.d.boards || {}).map((k) => Object.assign({ bid: k }, T.d.boards[k]));
    const up = {};
    all.filter((b) => b.kind === 'memo' && b.archOld && !waiting(b)).forEach((nb) => {
      const t0 = nb.pubAt || nb.created || 0;
      all.forEach((o) => { if (o.bid !== nb.bid && o.kind === 'memo' && !o.archived && (o.pubAt || o.created || 0) < t0) up['boards/' + o.bid + '/archived'] = true; });
      up['boards/' + nb.bid + '/archOld'] = null;
    });
    // 📢 날짜가 지난 알림장은 보관 (학생 탭에서도 빠짐 — 학생은 '📅 지난 알림장'에서 다시 볼 수 있음, 점수는 그대로)
    const today = todayStr();
    all.filter((b) => b.kind === 'memo' && !b.archived && !waiting(b) && memoDay(b) < today).forEach((b) => { up['boards/' + b.bid + '/archived'] = true; });
    if (Object.keys(up).length) T.FB.update('', up).catch(() => {});
    // 다음 예약 시각에 다시 그리기(⏰ 표시 지우기·정리)
    const next = all.filter(waiting).map((b) => b.pubAt).sort((a, c) => a - c)[0];
    clearTimeout(memoCleanup.t);
    if (next) memoCleanup.t = setTimeout(() => T.render(), Math.min(next - Date.now() + 1500, 2147483000));
  }
  T.memoCleanup = () => { if (T.d.boards) memoCleanup(); };
  const types = () => Object.keys(T.d.types || {}).map((k) => Object.assign({ tid: k }, T.d.types[k])).sort((a, b) => (a.order || 99) - (b.order || 99));

  T.pages.boards = {
    render(el) {
      memoCleanup();
      const bs = list(), st = T.students();
      if (!bs.some((b) => b.bid === sel)) sel = bs.length ? bs[0].bid : null;
      // ↔️ 탭 줄(묶음·보드)을 옆으로 밀어 둔 자리 기억: 학생이 체크할 때마다 화면을 다시 그리는데, 그때마다 탭 줄이 맨 앞으로 돌아가던 것을 막는다
      const keepX = ['.tabs.cats', '.tabs.sub'].map((q) => { const x = el.querySelector(q); return x ? x.scrollLeft : 0; }), wasSel = el.dataset.sel;
      el.dataset.sel = sel || '';
      // 🗂️ 2단 탭: 윗줄 = 묶음(체크 종류), 아랫줄 = 고른 묶음 안의 보드 (보드가 하나뿐인 묶음은 바로 그 보드)
      const boardTab = (b, cls) => {
        const nd = needOf(b, st), n = nd.filter((s) => doneOf(b, s.sid)).length;
        return '<button class="tab' + (cls || '') + (b.bid === sel ? ' on' : '') + (b.archived ? ' arch' : '') + '" data-b="' + b.bid + '">' + esc(b.emoji || '📘') + ' ' + esc(b.title) +
          (b.daily ? '<span class="cnt">매일</span>' : '') + '<span class="cnt">' + n + '/' + nd.length + '</span>' + (isShut(b) ? '🔒' : '') + (waiting(b) ? '<span class="cnt wait">⏰ ' + hm(b.pubAt) + '</span>' : '') + '</button>';
      };
      const groups = boardGroups(bs, T.d.types);
      const curG = groups.find((g) => g.boards.some((b) => b.bid === sel));
      if (curG) catSel[curG.key] = sel;
      const tabs = '<nav class="tabs cats">' + groups.map((g) => {
        if (g.boards.length === 1) return boardTab(g.boards[0]);
        const left = g.boards.filter((b) => needOf(b, st).some((s) => !doneOf(b, s.sid))).length;   // 아직 다 안 된 보드 수
        return '<button class="tab cat' + (g === curG ? ' on' : '') + '" data-c="' + esc(g.key) + '">' + esc(g.icon) + ' ' + esc(g.name) +
          '<span class="cnt' + (left ? ' left' : '') + '" title="' + (left ? '아직 다 안 된 보드 ' + left + '개' : '모두 완료') + '">' + g.boards.length + '개</span><span class="caret">▾</span></button>';
      }).join('') + '<button class="tab add" id="addB">＋ 새 체크보드</button><button class="tab add memo-add" id="addM">📢 알림장 올리기</button></nav>' +
        (curG && curG.boards.length > 1 ? '<nav class="tabs sub">' + curG.boards.map((b) => boardTab(b, ' subt')).join('') + '</nav>' : '');

      if (!st.length) {
        el.innerHTML = '<div class="card empty"><b>👥</b>먼저 <b>명단·모둠</b>에서 학생 명단을 올려 주세요.<br><br><button class="btn primary" id="goR">명단 올리러 가기</button></div>';
        $('goR').onclick = () => T.go('roster'); return;
      }
      if (!bs.length) {
        const ty = types();
        el.innerHTML = tabs + '<div class="card empty"><b>📋</b>아직 체크보드가 없어요. 종류를 골라 바로 만들어요.<br><br>' +
          '<div class="row" style="justify-content:center">' + ty.map((t) => '<button class="btn" data-ty="' + t.tid + '">' + esc(t.icon) + ' ' + esc(t.name) + (t.daily ? ' (매일)' : '') + '</button>').join('') + '</div>' +
          '<p><button class="btn ghost sm" id="mgr">🧩 체크 종류 관리</button>' + (Object.keys(T.d.boards || {}).length ? ' <button class="btn ghost sm" id="arch">📦 보관한 보드 보기</button>' : '') + '</p></div>';
        $('addB').onclick = () => editor(); $('addM').onclick = memoPost;
        el.querySelectorAll('[data-ty]').forEach((x) => { x.onclick = () => editor(null, x.dataset.ty); });
        $('mgr').onclick = typesManager;
        if ($('arch')) $('arch').onclick = () => { showArch = true; T.render(); };
        return;
      }
      const b = bs.find((x) => x.bid === sel);
      const items = boardItems(b);
      const nd = needOf(b, st), skipN = st.length - nd.length;
      const total = nd.length, done = nd.filter((s) => doneOf(b, s.sid)).length;
      const useProof = b.proof && b.proof !== 'none';
      const itemStat = items ? '<div class="row item-stat">' + items.map((k, n) => {
        const c = nd.filter((s) => ((chk(b, s.sid) || {}).i || {})[k]).length;
        return '<span class="chip ' + (c === total ? 'ok' : '') + '">' + '①②③④⑤'[n] + ' ' + esc(b.items[k]) + ' ' + c + '/' + total + '</span>';
      }).join('') + '</div>' : '';
      let memoStat = '';
      if (b.kind === 'memo') {
        const passN = nd.map((s) => chk(b, s.sid)).filter((c) => c && c.d === true && c.by === 's' && c.n);
        const first = passN.filter((c) => c.n === 1).length, avg = passN.length ? (passN.reduce((t, c) => t + c.n, 0) / passN.length) : 0;
        const qz = memoQuiz(b), key = (T.d.quizKey || {})[b.bid] || {};
        memoStat = '<div class="memo-prev"><p class="memo-text">' + esc(b.memo || '') + '</p>' +
          '<ol class="small">' + qz.map((q) => '<li>' + esc(q.q) + ' <span class="muted">→ ' + esc(q.o[key[q.k]] != null ? q.o[key[q.k]] : '정답 없음') + '</span></li>').join('') + '</ol>' +
          '<p class="small"><b>✅ 한 번에 통과 ' + first + '명</b> · 통과 ' + passN.length + '명 평균 ' + (avg ? avg.toFixed(1) : '-') + '번째' + (!Object.keys(key).length ? ' · <b class="closed">⚠️ 정답이 없어요. ✏️ 수정에서 정답을 골라 주세요</b>' : '') + '</p></div>';
      }
      const dual = isDual(b);
      const askN = dual ? nd.filter((s) => { const c = chk(b, s.sid) || {}; return c.d === true && !doneOf(b, s.sid); }).length : 0;
      const proofN = useProof ? st.filter((s) => ((T.d.proofs || {})[b.bid] || {})[s.sid]).length : 0;

      const shown = st.filter((s) => filter === 'all' || (!skipOf(b, s.sid) && !doneOf(b, s.sid)));
      const cards = shown.map((s) => {
        // 🙅 해당 없는 학생: 흐리게, 체크 칸 없음 (누르면 안내만)
        if (skipOf(b, s.sid)) return '<div class="stu skip" data-s="' + s.sid + '" data-skip="1"><span class="no">' + s.no + '</span><span class="nm">' + esc(s.name) + '</span><em class="by skip">' + (b.lead ? '👑 모둠장이 제출' : '🙅 해당 없음') + '</em></div>';
        const c = chk(b, s.sid) || {};
        const dn = doneOf(b, s.sid);
        // ✨ 방금 체크된 칸만 '톡' (다른 학생이 체크해 화면이 다시 그려질 때 모든 칸이 깜빡이지 않게)
        const sk = b.bid + '|' + (b.daily ? day : '') + '|' + s.sid, pop = dn && seenDone[sk] === false;
        seenDone[sk] = dn;
        const pf = useProof && ((T.d.proofs || {})[b.bid] || {})[s.sid];
        let by = c.at ? (c.by === 's' ? '<em class="by s">스스로</em>' : '<em class="by t">선생님</em>') : '';
        if (dual) {   // 👀 이중 확인: 학생 체크 + 선생님 확인
          by = dn ? (c.d === true ? '<em class="by t">👀 확인 완료</em>' : '<em class="by t">👀 선생님 통과</em>') : c.d === true ? '<em class="by wait">🙋 확인해 주세요</em>' : '';
        }
        if (b.kind === 'memo') {   // 📢 알림장: 몇 번째에 통과했는지 / 아직 도전 중이면 몇 번 했는지
          const tr = ((T.d.quizTry || {})[b.bid] || {})[s.sid];
          by = dn ? (c.by === 's' ? '<em class="by s">' + (c.n || '?') + '번째 통과</em>' : '<em class="by t">선생님</em>') : (tr && tr.n ? '<em class="by try">도전 ' + tr.n + '번</em>' : '');
        }
        // 🤒 📋 출석부에서 결석한 날이면 표시 (그날 모둠 점수 계산에서 빠짐 — 선생님은 그래도 체크할 수 있다)
        const ab = !dn && absentOn(T.d.att, s.sid, b.daily ? day : b.date);
        if (ab) by = '<em class="by abs">🤒 결석</em>' + by;
        const pills = items ? '<div class="pills">' + items.map((k, n) => '<button class="pill' + ((c.i || {})[k] ? ' on' : '') + '" data-s="' + s.sid + '" data-k="' + k + '" title="' + esc(b.items[k]) + '">' + (n + 1) + '</button>').join('') + '</div>' : '';
        return '<div class="stu' + (dn ? ' done' : dual && c.d === true ? ' ask' : ab ? ' absent' : '') + '" data-s="' + s.sid + '"><span class="no">' + s.no + '</span><span class="nm">' + esc(s.name) + '</span>' +
          (!items ? '<span class="ico' + (dn ? ' on' : '') + (pop ? ' pop' : '') + '">' + esc(dn ? b.done || '✓' : b.emoji || '') + '</span>' : '') +
          (pf ? '<button class="pf-badge" data-pf="' + s.sid + '" title="증빙 보기">📎' + (pf.img ? '📷' : '') + (pf.url ? '🔗' : '') + '</button>' : '') + by + pills + '</div>';
      }).join('') || '<div class="empty"><b>🎉</b>모두 했어요!</div>';

      el.innerHTML = tabs +
        '<div class="card board">' +
        '<div class="board-head"><div class="grow"><h2>' + esc(b.emoji || '📘') + ' ' + esc(b.title) + ' ' +
        '<span class="chip ' + (b.kind !== 'hw' ? 'pri' : '') + '">' + kindLabel(b.kind) + '</span>' +
        (b.daily ? ' <span class="chip warn">📅 매일</span>' + (((T.d.meta || {}).dayHours || {}).on === true ? ' <span class="chip">⏰ ' + T.d.meta.dayHours.open + '~' + T.d.meta.dayHours.close + '시</span>' : '') : '') + (dual ? ' <span class="chip pri">👀 이중 확인</span>' : '') + (useProof ? ' <span class="chip">📎 증빙 ' + (b.proof === 'req' ? '필수' : '선택') + '</span>' : '') +
        (b.lead ? ' <span class="chip pri" id="leadChip">👑 모둠장만 제출</span>' : '') +
        (isShut(b) ? ' <span class="chip bad">🔒 마감' + (!b.closed ? ' (' + esc(dueLabel(b.closeAt)) + ' 지남)' : '') + '</span>' : b.closeAt && !b.daily ? ' <span class="chip">⏰ ' + esc(dueLabel(b.closeAt)) + '까지</span>' : '') + (b.archived ? ' <span class="chip">📦 보관됨</span>' : '') + (waiting(b) ? ' <span class="chip warn">⏰ ' + hm(b.pubAt) + ' 게시 예정 · 아직 학생에게 안 보여요</span>' : '') + '</h2>' +
        '<p class="muted small">' + (b.daily ? '날짜 <input type="date" id="day" value="' + day + '" max="' + todayStr() + '"> ' + (day === todayStr() ? '(오늘)' : '') : esc(b.date)) +
        ' · 체크하면 ' + esc(b.emoji || '') + '→' + esc(b.done || '✅') + ' · ' + esc((SOUNDS[b.sound] || '').replace(/^\S+\s/, '')) + '</p>' +
        '</div>' +
        '<div class="big-num"><b>' + done + '</b>/' + total + '<small>' + (total ? Math.round(done / total * 100) : 0) + '%</small></div></div>' +
        // 설명·모둠장·링크는 머리 줄 아래에 화면 너비 그대로 (2026-12-18 — 숫자 칸이 옆에 끼어 설명이 좁아지고 % 가 줄바꿈됐다)
        (b.memo && b.kind !== 'memo' ? '<p class="b-desc" id="bDesc">' + esc(b.memo) + '</p>' : '') +   // 설명은 따로 크게(교실 TV 에서도 읽히게)
        (b.lead ? (function () { const G = grpFor((b.date || '').slice(0, 7)), L = leadsOf(b), gs = Object.keys(G);
          return '<p class="small lead-line" id="leadLine">' + (gs.length ? '👑 ' + esc(b.date) + ' 모둠장 — ' + gs.map((g) => '<span class="chip">' + esc(G[g].name || g) + ' <b>' + (L[g] ? esc(T.name(L[g])) : '모두 결석') + '</b></span>').join(' ') : '⚠️ ' + esc(monthLabel((b.date || '').slice(0, 7))) + ' 모둠이 아직 없어서 모든 학생이 내는 보드로 보여요. 명단·모둠에서 모둠을 정해 주세요.') + '</p>'; })() : '') +
        (boardLinks(b).length ? '<div class="b-links">' + boardLinks(b).map((x) => '<a class="link-btn" href="' + esc(normUrl(x.u)) + '" target="_blank" rel="noopener" title="' + esc(x.u) + '"><i>🔗</i><b>' + esc(x.n || '링크 열기') + '</b><span>열기 ↗</span></a>').join('') + '</div>' : '') +
        '<div class="bar"><i style="width:' + (total ? done / total * 100 : 0) + '%"></i></div>' + itemStat + memoStat +
        '<div class="row tools noprint">' +
        '<div class="seg"><button data-f="all" class="' + (filter === 'all' ? 'on' : '') + '">모두</button><button data-f="todo" class="' + (filter === 'todo' ? 'on' : '') + '">안 한 학생만</button></div>' +
        '<span class="grow"></span>' +
        (askN ? '<button class="btn sm primary" id="okAll">👀 체크한 ' + askN + '명 모두 확인</button>' : '') +
        (useProof ? '<button class="btn sm" id="pfAll">📎 증빙 모아보기 ' + proofN + '</button>' : '') +
        (useProof && window.GAL ? '<button class="btn sm" id="galAll">🖼️ 작품 전시판' + (b.gal ? ' · 👀 공개 중' : '') + '</button>' : '') +
        '<button class="btn sm" id="big">📺 안 한 학생 크게</button>' +
        '<button class="btn sm" id="kioskB" title="전자칠판에 체크보드만 띄워 학생이 직접 눌러요">🖥️ 칠판 모드</button>' +
        '<button class="btn sm" id="edit">✏️ 수정</button></div>' +
        // ⚙️ 가끔 쓰는 단추는 접어 둔다 (순서·해당 없음·모둠 점수·마감·보관·지우기) — 펼친 상태는 다시 그려도 그대로
        '<details class="b-more noprint" id="bMore"' + (moreOpen ? ' open' : '') + '><summary>⚙️ 보드 관리' + (skipN ? ' · 🙅 ' + skipN + '명' : '') + (b.noScore ? ' · 점수 빠짐' : '') + (b.closed ? ' · 마감' : '') + '</summary><div class="row">' +
        '<span class="ord">순서 <button class="btn sm" id="mvL" title="앞으로">◀</button><button class="btn sm" id="mvR" title="뒤로">▶</button></span>' +
        (b.lead ? '<span class="hidden">' : '') + '<button class="btn sm" id="skipB" title="이 보드를 안 해도 되는 학생 (도움반·우유 안 먹는 학생 등)">🙅 해당 없음' + (skipN ? ' ' + skipN + '명' : '') + '</button>' +
        (b.lead ? '</span>' : '') +
        '<button class="btn sm' + (b.noScore ? ' off' : '') + '" id="scoreB" title="모둠 점수에 넣을지 (체크·MKL 은 그대로)">' + (b.noScore ? '⬜ 모둠 점수 빠짐' : '🏆 모둠 점수') + '</button>' +
        '<button class="btn sm" id="close">' + (isShut(b) ? '🔓 다시 열기' : '🔒 지금 마감') + '</button>' +
        '<button class="btn sm" id="arch">' + (b.archived ? '📤 꺼내기' : '📦 보관') + '</button>' +
        '<button class="btn sm ghost" id="del">🗑 지우기</button></div></details>' +
        '<p class="hint small muted">' + (dual ? '👀 <b>선생님 확인이 있어야</b> 인정돼요(학생 체크만으로는 안 돼요). 학생 칸을 누르면 확인(통과)하거나 풀어요 — 학생이 체크를 깜빡해도 선생님이 누르면 통과. 🙋 = 학생이 체크하고 확인을 기다려요.'
          : '학생 칸을 누르면 선생님이 대신 체크하거나 취소해요.') + (items ? ' 숫자 칸은 통신문 항목별 체크예요.' : '') + (useProof ? ' 📎를 누르면 증빙을 봐요.' : '') + '</p>' +
        '<div class="stu-grid">' + cards + '</div></div>' +
        '<p class="small muted center"><button class="btn ghost sm" id="mgr">🧩 체크 종류 관리</button> <button class="btn ghost sm" id="sa">' + (showArch ? '보관한 보드 숨기기' : '📦 보관한 보드도 보기') + '</button></p>';

      ['.tabs.cats', '.tabs.sub'].forEach((q, i) => { const x = el.querySelector(q); if (x) x.scrollLeft = keepX[i]; });
      // 다른 보드를 골랐거나 순서를 옮겼을 때만, 고른 탭이 가려져 있으면 보이게 민다
      if (wasSel !== sel || T._tabPeek) { T._tabPeek = 0; el.querySelectorAll('.tabs .tab.on').forEach((x) => { const p = x.parentNode, l = x.offsetLeft - p.offsetLeft; if (l < p.scrollLeft || l + x.offsetWidth > p.scrollLeft + p.clientWidth) p.scrollLeft = Math.max(0, l - 24); }); }
      el.querySelectorAll('.tab[data-b]').forEach((t) => { t.onclick = () => { sel = t.dataset.b; store.set('bsel', sel); T.render(); }; });
      // 묶음을 누르면 그 묶음에서 마지막으로 보던 보드(없으면 첫 보드)로
      el.querySelectorAll('.tab[data-c]').forEach((t) => { t.onclick = () => {
        const g = groups.find((x) => x.key === t.dataset.c); if (!g) return;
        sel = (g.boards.find((b) => b.bid === catSel[g.key]) || g.boards[0]).bid; store.set('bsel', sel); T.render();
      }; });
      $('addB').onclick = () => editor(); $('addM').onclick = memoPost;
      $('mgr').onclick = typesManager;
      $('sa').onclick = () => { showArch = !showArch; T.render(); };
      if ($('day')) $('day').onchange = () => { day = $('day').value || todayStr(); T.render(); };
      el.querySelectorAll('.seg button').forEach((x) => { x.onclick = () => { filter = x.dataset.f; T.render(); }; });
      if ($('pfAll')) $('pfAll').onclick = () => proofGallery(b);
      if ($('galAll')) $('galAll').onclick = () => T.openGallery(b.bid);
      // 👀 학생이 체크하고 기다리는 학생을 한 번에 확인 (점심시간에 줄 서서 확인할 때)
      if ($('okAll')) $('okAll').onclick = () => {
        nd.forEach((s) => { const c = chk(b, s.sid) || {}; if (c.d === true && !doneOf(b, s.sid)) confirmT(b, s.sid, true); });
        SFX.play(b.sound);
      };
      $('big').onclick = () => bigTodo(b);
      $('kioskB').onclick = () => kioskEnter(b.bid);
      $('bMore').addEventListener('toggle', () => { moreOpen = $('bMore').open; });
      $('skipB').onclick = () => skipPicker(b);
      $('scoreB').onclick = () => T.upd('', { ['boards/' + b.bid + '/noScore']: b.noScore ? null : true }, b.noScore ? '모둠 점수에 넣었어요.' : '모둠 점수에서 뺐어요. (체크·MKL 은 그대로)');
      // 순서 바꾸기: 지금 보이는 순서대로 0,1,2… 를 다시 매겨 저장 (학생 화면 탭도 같은 순서)
      // 🗂️ 묶음이 있으니: 같은 묶음 안에서는 보드끼리 자리를 바꾸고, 묶음 끝에서 더 누르면 묶음째로 옆 묶음과 바꾼다
      const gi = groups.indexOf(curG), gk = curG.boards.indexOf(b);
      const move = (dir) => {
        const gs = groups.map((g) => g.boards.slice());
        const mine = gs[gi], k = gk + dir;
        if (k >= 0 && k < mine.length) { mine[gk] = mine[k]; mine[k] = b; }
        else { const j = gi + dir; if (j < 0 || j >= gs.length) return; gs[gi] = gs[j]; gs[j] = mine; }
        const up = {};
        [].concat.apply([], gs).forEach((x, n) => { up['boards/' + x.bid + '/order'] = n; T.d.boards[x.bid].order = n; });
        T._tabPeek = 1; T.render(); T.upd('', up);
      };
      $('mvL').onclick = () => move(-1); $('mvR').onclick = () => move(1);
      $('mvL').disabled = gk === 0 && gi === 0; $('mvR').disabled = gk === curG.boards.length - 1 && gi === groups.length - 1;
      // 🔓 다시 열기 = 마감 표시와 지난 마감 시각을 함께 없앤다(마감 시각이 아직 안 왔으면 그대로) / 🔒 지금 마감
      $('close').onclick = () => isShut(b)
        ? T.upd('', { ['boards/' + b.bid + '/closed']: false, ['boards/' + b.bid + '/closeAt']: b.closeAt && b.closeAt <= Date.now() ? null : (b.closeAt || null) }, '다시 열었어요. 학생이 체크할 수 있어요.')
        : T.save('boards/' + b.bid + '/closed', true, '마감했어요. 학생은 더 이상 바꿀 수 없어요.');
      $('edit').onclick = () => (b.slot ? T.slot.editor(b) : editor(b));   // 📬 회신서는 자기 창에서(보통 편집 창으로 저장하면 회신 내용 칸이 사라진다)
      $('arch').onclick = () => T.save('boards/' + b.bid + '/archived', !b.archived, b.archived ? '꺼냈어요.' : '보관했어요. 점수 계산에는 그대로 들어가요.');
      $('del').onclick = async () => {
        if (!(await ask('"' + b.title + '" 보드와 체크·증빙 기록을 모두 지울까요?\n모둠 점수에서도 빠져요. 되돌릴 수 없어요.\n(점수에 남기려면 "보관"을 쓰세요)', '지우기', true))) return;
        await T.upd('', { ['boards/' + b.bid]: null, ['checks/' + b.bid]: null, ['days/' + b.bid]: null, ['proofs/' + b.bid]: null, ['proofImg/' + b.bid]: null, ['quizKey/' + b.bid]: null, ['quizTry/' + b.bid]: null, ['quizOk/' + b.bid]: null, ['skip/' + b.bid]: null }, '지웠어요.');
        // 🖼️ 전시판 기록은 따로 (규칙이 옛것이면 조용히 넘어감 — 보드 지우기는 막지 않게)
        if (b.slot) T.FB.set('reply/' + b.bid, null).catch(() => {});
        T.FB.update('', { ['proofThumb/' + b.bid]: null, ['galpos/' + b.bid]: null, ['galhide/' + b.bid]: null, ['gheart/' + b.bid]: null, ['gcmt/' + b.bid]: null }).catch(() => {});
      };
      el.querySelectorAll('.pf-badge').forEach((x) => { x.onclick = (e) => { e.stopPropagation(); proofView(b, x.dataset.pf); }; });
      // 학생 칸 누르기
      el.querySelectorAll('.stu').forEach((card) => {
        card.onclick = (e) => {
          if (e.target.closest('.pill') || e.target.closest('.pf-badge')) return;
          if (card.dataset.skip) return toast('이 보드는 해당 없는 학생이에요. 바꾸려면 🙅 해당 없음 단추를 눌러요.');
          const sid = card.dataset.s, c = chk(b, sid) || {};
          if (items) {
            const all = items.every((k) => (c.i || {})[k]);
            const i = {}; if (!all) items.forEach((k) => { i[k] = true; });
            setChk(b, sid, all ? { at: Date.now(), by: 't' } : { i, at: Date.now(), by: 't' });
            all ? SFX.undo() : SFX.play(b.sound);
          } else if (dual) {
            const v = c.t !== true; confirmT(b, sid, v); v ? SFX.play(b.sound) : SFX.undo();
          } else {
            const v = !(c.d === true);
            setChk(b, sid, { d: v, at: Date.now(), by: 't' }); v ? SFX.play(b.sound) : SFX.undo();
          }
        };
      });
      el.querySelectorAll('.pill').forEach((p) => {
        p.onclick = () => {
          const sid = p.dataset.s, k = p.dataset.k, c = chk(b, sid) || {};
          const i = {}; items.forEach((x) => { if ((c.i || {})[x]) i[x] = true; });
          if (i[k]) { delete i[k]; SFX.undo(); } else { i[k] = true; SFX.play(b.sound); }
          setChk(b, sid, Object.keys(i).length ? { i, at: Date.now(), by: 't' } : { at: Date.now(), by: 't' });
        };
      });
    }
  };

  /** 👀 선생님 확인(t)만 켜고 끈다. 학생 체크(d)는 건드리지 않게 그 칸만 고친다(학생이 막 누른 것과 겹쳐도 지워지지 않게) */
  function confirmT(b, sid, on) {
    const c = Object.assign({}, chk(b, sid) || {}), at = Date.now();
    if (on) c.t = true; else delete c.t;
    c.at = at; c.by = 't';
    setChk(b, sid, c, { t: on ? true : null, at, by: 't' });
  }

  function setChk(b, sid, v, patch) {
    const full = (x) => { const c = cellScore(b, x, b.daily ? day : null); return c.max > 0 && c.got === c.max; };
    const was = full(chk(b, sid));
    // 바로 보이게 먼저 화면 데이터에 넣고, 저장은 뒤에서
    if (b.daily) { const D = T.d.days = T.d.days || {}; D[b.bid] = D[b.bid] || {}; D[b.bid][day] = D[b.bid][day] || {}; D[b.bid][day][sid] = v; }
    else { T.d.checks = T.d.checks || {}; T.d.checks[b.bid] = T.d.checks[b.bid] || {}; T.d.checks[b.bid][sid] = v; }
    T.render();
    (patch ? T.FB.update(chkPath(b, sid), patch) : T.FB.set(chkPath(b, sid), v)).then(() => {
      // 선생님이 대신 체크해도 학생과 똑같이 MKL(같은 하루 상한), 풀면 되돌리기. 매일 보드는 '오늘' 칸일 때만
      const now = full(v);
      if (now === was || (b.daily && day !== todayStr())) return;
      const B = T.d.bank = T.d.bank || {};
      B.ledger = B.ledger || {}; B.ledger[sid] = B.ledger[sid] || {}; B.daily = B.daily || {}; B.daily[sid] = B.daily[sid] || {};
      BANK.boardMKL({ FB: T.FB, sid, apps: B.apps, daily: B.daily[sid], ledger: B.ledger[sid] }, b, now).then((r) => {
        if (r.got) toast(T.name(sid) + ' 💰 +' + r.got + ' MKL');
        else if (r.back) toast(T.name(sid) + ' ↩️ MKL ' + r.back + ' 되돌림');
        else if (r.reason === 'cap') toast(T.name(sid) + ': 오늘 체크보드 MKL 상한이에요');
      }, () => {});
    }, (e) => toast('저장 실패: ' + (e.code || e.message)));
  }

  /* ---------- 증빙 보기 ---------- */
  function proofHtml(pf, src) {
    const list = imgList(src);
    return (pf.img ? (list.length ? '<div class="pf-bigs">' + list.map((u, i) => '<img class="pf-big" src="' + u + '" alt="증빙 사진 ' + (i + 1) + '">').join('') + '</div>' : '<p class="muted small">사진 불러오는 중…</p>') : '') +
      (pf.url ? '<p class="pf-link"><a href="' + esc(normUrl(pf.url)) + '" target="_blank" rel="noopener">🔗 ' + esc(normUrl(pf.url)) + '</a> <button class="btn ghost sm" data-copy="' + esc(normUrl(pf.url)) + '">📋 주소 복사</button></p>' : '') +
      (pf.memo ? '<p class="pf-memo">“' + esc(pf.memo) + '”</p>' : '') +
      '<p class="muted small">' + new Date(pf.at || 0).toLocaleString('ko-KR') + '</p>';
  }
  /** 한 명 증빙 보기. fromGallery 면 ◀ ▶ 로 다음 학생, 닫으면 모아보기로 돌아간다(다시 누르지 않게) */
  function proofView(b, sid, fromGallery) {
    const pf = ((T.d.proofs || {})[b.bid] || {})[sid]; if (!pf) return;
    const P = (T.d.proofs || {})[b.bid] || {}, list = T.students().filter((s) => P[s.sid]).map((s) => s.sid), at = list.indexOf(sid);
    const prev = fromGallery && at > 0 ? list[at - 1] : '', next = fromGallery && at >= 0 && at < list.length - 1 ? list[at + 1] : '';
    const back = fromGallery ? () => proofGallery(b) : null;
    const m = T.modal('<h3>📎 ' + esc(T.name(sid)) + ' · ' + esc(b.title) + (fromGallery ? ' <small class="muted">' + (at + 1) + '/' + list.length + '</small>' : '') + '</h3><div id="pv">' + proofHtml(pf) + '</div>' +
      '<p class="pf-st">' + PF_CHIP[pfState(b, sid)] + (pf.back && pfState(b, sid) === 'back' ? ' <small class="muted">“' + esc(pf.back) + '”</small>' : '') + '</p>' +
      '<div class="row end"><button class="btn ghost sm" id="pfDel">증빙 지우기</button><span class="grow"></span>' +
      (pfState(b, sid) !== 'ok' ? '<button class="btn ok" id="pfOk">✅ 승인</button>' : '') + (pfState(b, sid) !== 'back' ? '<button class="btn ghost" id="pfBack">↩️ 돌려보내기</button>' : '') +
      (fromGallery ? '<button class="btn" id="pfPrev"' + (prev ? '' : ' disabled') + '>◀ 이전</button><button class="btn" id="pfNext"' + (next ? '' : ' disabled') + '>다음 ▶</button>' : '') +
      '<button class="btn primary" data-close>' + (fromGallery ? '← 모아보기' : '닫기') + '</button></div>', 'wide', back);
    if (pf.img) T.FB.get('proofImg/' + b.bid + '/' + sid).then((src) => { if (m.isConnected) m.querySelector('#pv').innerHTML = proofHtml(pf, src); wireCopy(m); });
    wireCopy(m);
    const go = (s2) => { if (!s2) return; m.close(); proofView(b, s2, true); };
    // 승인·돌려보내기 뒤: 모아보기에서 왔으면 다음 학생으로(마지막이면 모아보기로), 아니면 닫기
    const after = () => { m.close(); if (next) proofView(b, next, true); else if (back) back(); };
    if (m.querySelector('#pfOk')) m.querySelector('#pfOk').onclick = () => { pfApprove(b, sid); SFX.play(b.sound); after(); };
    if (m.querySelector('#pfBack')) m.querySelector('#pfBack').onclick = async () => { if (await pfReturn(b, sid)) { SFX.undo(); after(); } };
    if (fromGallery) { m.querySelector('#pfPrev').onclick = () => go(prev); m.querySelector('#pfNext').onclick = () => go(next); }
    m.querySelector('#pfDel').onclick = async () => {
      if (!(await ask(T.name(sid) + ' 학생의 증빙을 지울까요?', '지우기', true))) return;
      await T.upd('', { ['proofs/' + b.bid + '/' + sid]: null, ['proofImg/' + b.bid + '/' + sid]: null }, '지웠어요.'); m.close();
      T.FB.set('proofThumb/' + b.bid + '/' + sid, null).catch(() => {});
      if (back) back();
    };
  }
  /** 링크가 학교 기기에서 막혀 열리지 않을 때를 위해: 주소를 복사해 다른 창·기기에 붙여 넣을 수 있게 */
  function wireCopy(m) {
    m.querySelectorAll('[data-copy]').forEach((x) => { x.onclick = async (e) => {
      e.stopPropagation();
      try { await navigator.clipboard.writeText(x.dataset.copy); toast('주소를 복사했어요.'); }
      catch (er) { window.prompt('주소를 길게 눌러 복사하세요', x.dataset.copy); }
    }; });
  }
  /* ---------- ✅ 증빙 승인 (2026-12-11) ----------
   * 모아보기·한 명 보기에서 바로 [승인]·[돌려보내기].
   *  승인제 보드(👀 선생님 확인 = dual): 학생이 증빙을 내면 🙋 기다림 → 선생님 승인(t)이 있어야 완료(점수·MKL).
   *  승인제가 아닌 보드: 학생이 내면 바로 완료 — [승인]은 아직 체크 안 된 학생을 대신 체크, [돌려보내기]는 체크를 푼다.
   *  돌려보내기 = 체크·확인을 풀고 증빙에 한마디(back)를 남김 → 학생 화면에 '다시 내 주세요: …' */
  const pfState = (b, sid) => { const c = chk(b, sid) || {}, pf = ((T.d.proofs || {})[b.bid] || {})[sid]; return doneOf(b, sid) ? 'ok' : (c.d === true && isDual(b)) ? 'wait' : pf && pf.back ? 'back' : pf ? 'new' : 'none'; };
  function pfApprove(b, sid) {
    if (doneOf(b, sid)) return;
    if (isDual(b)) confirmT(b, sid, true); else setChk(b, sid, { d: true, at: Date.now(), by: 't' });
    const pf = ((T.d.proofs || {})[b.bid] || {})[sid];
    if (pf && pf.back) { delete pf.back; T.FB.remove('proofs/' + b.bid + '/' + sid + '/back').catch(() => {}); }
  }
  async function pfReturn(b, sid) {
    const why = await T.askText(T.name(sid) + ' — 돌려보내는 까닭 (학생 화면에 보여요)', '다시 내 주세요', 60);
    if (why == null) return false;
    setChk(b, sid, { at: Date.now(), by: 't' });   // 체크·선생님 확인을 모두 풂 (MKL 도 되돌림)
    const pf = ((T.d.proofs || {})[b.bid] || {})[sid]; if (pf) pf.back = why || '다시 내 주세요';
    T.FB.set('proofs/' + b.bid + '/' + sid + '/back', why || '다시 내 주세요').catch(() => toast('한마디를 남기지 못했어요. 설정 → 규칙 복사로 보안 규칙을 새로 게시해 주세요. (체크는 풀렸어요)', 5000));
    return true;
  }
  const PF_CHIP = { ok: '<span class="chip ok">✅ 승인</span>', wait: '<span class="chip warn">🙋 승인 기다림</span>', back: '<span class="chip bad">↩️ 돌려보냄</span>', new: '<span class="chip">아직 체크 안 함</span>', none: '' };
  const galleryTop = {};   // 모아보기 창 스크롤 위치 (보드마다)
  /** 📚 학습지 저장소 링크 (2026-12-17): 체크보드와 같은 GitHub 계정의 ../worksheet/ 를 쓴다.
   *  다른 선생님 계정에 저장소가 없으면 목록을 못 불러오고 '직접 입력'만 쓰면 된다 */
  T.wsBase = () => new URL('../worksheet/', location.href).href;
  T.wsUrl = (id) => T.wsBase() + (id ? 'sheet.html?id=' + encodeURIComponent(id) : '');
  T.wsIdOf = (u) => {   // 학습지 저장소 주소면 id('' = 첫 화면), 아니면 null
    u = String(u || ''); const base = T.wsBase();
    if (u.indexOf(base) !== 0) return null;
    const rest = u.slice(base.length);
    if (rest === '' || rest === 'index.html') return '';
    const mm = /^sheet\.html\?id=([a-z0-9-]+)$/i.exec(rest); return mm ? decodeURIComponent(mm[1]) : null;
  };
  let wsCatP = null;
  T.wsCatalog = () => {
    if (wsCatP) return wsCatP;
    const f = window.fetch;
    if (typeof f !== 'function') return Promise.resolve([]);
    wsCatP = f(T.wsBase() + 'sheets/catalog.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).then((c) => (Array.isArray(c) ? c : []).filter((x) => x && x.id)
      .sort((a, b) => String(a.subject).localeCompare(String(b.subject), 'ko') || (a.grade || 0) - (b.grade || 0) || (a.semester || 0) - (b.semester || 0) || String(a.id).localeCompare(String(b.id))), () => []);
    wsCatP.then((c) => { if (!c.length) wsCatP = null; });   // 못 불러왔으면 다음에 다시 시도
    return wsCatP;
  };

  /** 🖼️ 작품 전시판 (js/gallery.js): 사진 증빙이 저절로 '○○의 작품' 카드로 붙고, 공개하면 학생이 ❤️·💬 */
  T.openGallery = (bid) => {
    const bb = () => (T.d.boards || {})[bid] || {};
    if (!window.GAL || !bb().title) return;
    T.galOpen = GAL.open({ role: 't', bid, title: bb().title, FB: T.FB,
      students: () => T.students().map((s) => ({ sid: s.sid, no: s.no, name: T.name(s.sid) })),
      proofs: () => (T.d.proofs || {})[bid] || {},
      isOpen: () => bb().gal === true,
      toggle: (on) => T.FB.set('boards/' + bid + '/gal', on ? true : null),
      onClose: () => { T.galOpen = null; } });
  };

  function proofGallery(b) {
    b = Object.assign({ bid: b.bid }, (T.d.boards || {})[b.bid] || b);   // 승인제를 방금 켰을 수 있으니 최신 보드로
    const st = needOf(b, T.students()); const P = (T.d.proofs || {})[b.bid] || {}, dual = isDual(b);
    const waitL = st.filter((s) => P[s.sid] && pfState(b, s.sid) === 'wait'), okN = st.filter((s) => doneOf(b, s.sid)).length, gotN = st.filter((s) => P[s.sid]).length;
    const m = T.modal('<h3>📎 ' + esc(b.title) + ' 증빙 모아보기 <small class="muted">낸 학생 ' + gotN + ' · 완료 ' + okN + '/' + st.length + '</small></h3>' +
      '<div class="row pf-bar">' + (dual ? '<span class="chip pri">👀 승인제 — 선생님이 승인해야 완료</span>' + (waitL.length ? '<button class="btn sm primary" id="pfOkAll">✅ 기다리는 ' + waitL.length + '명 모두 승인</button>' : '')
        : '<span class="small muted">지금은 학생이 증빙을 내면 바로 완료돼요.</span>' + (b.kind === 'hw' ? '<button class="btn sm" id="pfDual">👀 승인제로 바꾸기</button>' : '')) +
        (gotN ? '<button class="btn sm" id="pfZip">📦 증빙 모두 내려받기 (' + gotN + '명)</button>' : '') + '</div>' +
      '<div class="pf-grid" id="pfGrid">' + st.map((s) => {
      const pf = P[s.sid], stt = pfState(b, s.sid);
      return '<div class="pf-cell' + (pf ? '' : ' none') + ' s-' + stt + '" data-s="' + s.sid + '"><b>' + s.no + ' ' + esc(s.name) + '</b>' +
        (pf ? (pf.img ? '<div class="pf-thumb" data-img="' + s.sid + '">📷</div>' : '') + (pf.url ? '<a href="' + esc(normUrl(pf.url)) + '" target="_blank" rel="noopener">🔗 링크</a>' : '') + (pf.memo ? '<small>' + esc(pf.memo) + '</small>' : '') +
          PF_CHIP[stt] + (stt === 'back' ? '<small class="muted">“' + esc(pf.back) + '”</small>' : '') +
          '<div class="pf-act">' + (stt !== 'ok' ? '<button class="btn sm ok" data-ok="' + s.sid + '">✅ 승인</button>' : '') + (stt === 'ok' || stt === 'wait' || stt === 'new' ? '<button class="btn sm ghost" data-back="' + s.sid + '">↩️ 돌려보내기</button>' : '') + '</div>'
          : (doneOf(b, s.sid) ? '<span class="chip ok">✅ 완료</span><small class="muted">증빙 없이 체크</small>' : '<small class="muted">아직 없음</small>')) + '</div>';
    }).join('') + '</div><div class="row end"><button class="btn primary" data-close>닫기</button></div>', 'wide');
    const again = () => { galleryTop[b.bid] = m.scrollTop; m.close(); proofGallery(b); };
    m.querySelectorAll('[data-ok]').forEach((x) => (x.onclick = (e) => { e.stopPropagation(); pfApprove(b, x.dataset.ok); SFX.play(b.sound); again(); }));
    m.querySelectorAll('[data-back]').forEach((x) => (x.onclick = async (e) => { e.stopPropagation(); if (await pfReturn(b, x.dataset.back)) { SFX.undo(); again(); } }));
    if (m.querySelector('#pfOkAll')) m.querySelector('#pfOkAll').onclick = () => { waitL.forEach((s) => pfApprove(b, s.sid)); SFX.play(b.sound); again(); };
    if (m.querySelector('#pfZip')) m.querySelector('#pfZip').onclick = (e) => proofZip(b, e.currentTarget);
    if (m.querySelector('#pfDual')) m.querySelector('#pfDual').onclick = async () => {
      if (!(await ask('이 보드를 승인제로 바꿀까요?\n지금부터 낸 증빙은 선생님이 [승인]해야 완료(모둠 점수·MKL)돼요. 이미 완료된 학생은 그대로예요.', '승인제로'))) return;
      const o = { dual: true, dualAt: Date.now(), dualFrom: todayStr() }; Object.assign(T.d.boards[b.bid], o);
      await T.upd('boards/' + b.bid, o, '👀 승인제로 바꿨어요.'); again();
    };
    // 사진은 한 번에 불러온다 (교사만 읽을 수 있는 proofImg/{보드})
    if (Object.values(P).some((x) => x && x.img)) T.FB.get('proofImg/' + b.bid).then((imgs) => {
      Object.keys(imgs || {}).forEach((sid) => {
        const el = m.querySelector('[data-img="' + sid + '"]'), list = imgList(imgs[sid]);
        if (el && list.length) el.innerHTML = '<img src="' + list[0] + '" alt="">' + (list.length > 1 ? '<span class="pf-more">+' + (list.length - 1) + '</span>' : '');
      });
    });
    // 한 명 보고 돌아왔을 때 보던 자리 그대로
    const grid = m.querySelector('#pfGrid'), box = m;
    requestAnimationFrame(() => { box.scrollTop = galleryTop[b.bid] || 0; });
    m.querySelectorAll('.pf-cell:not(.none)').forEach((c) => { c.onclick = (e) => { if (e.target.closest('a') || e.target.closest('button')) return; galleryTop[b.bid] = box.scrollTop; m.close(); proofView(b, c.dataset.s, true); }; });
    void grid;
  }

  /**
   * 📦 증빙 모두 내려받기 (2026-12-17): 한 보드의 증빙 사진을 zip 하나로 — '번호_이름_1.jpg' + 증빙목록.csv(상태·사진 수·링크·메모·낸 시각)
   * 사진은 proofImg/{보드} 를 그때 한 번 읽는다(교사만). 아이패드 사파리는 여러 파일을 한꺼번에 못 받아서 zip 하나로 묶는다(받으면 '파일' 앱 → 다운로드).
   * 데이터는 바꾸지 않는다(읽기만). JSZip 은 vendor 에서 필요할 때만 불러옴.
   */
  const loadJs = (src, test) => (test() ? Promise.resolve() : new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = () => res(); s.onerror = () => rej(new Error('압축 도구를 불러오지 못했어요(인터넷 확인)')); document.head.appendChild(s);
  }));
  const fileSafe = (t) => String(t || '').replace(/[\\/:*?"<>|#%&{}$!'@+`=\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || '보드';
  const PF_WORD = { ok: '완료', wait: '승인 기다림', back: '돌려보냄', new: '증빙만 냄', none: '없음' };
  async function proofZip(b, btn) {
    const P = (T.d.proofs || {})[b.bid] || {}, st = needOf(b, T.students()), who = st.filter((s) => P[s.sid]);
    if (!who.length) { toast('아직 낸 증빙이 없어요.'); return; }
    const label = btn ? btn.textContent : '';
    const busy = (t) => { if (btn) { btn.disabled = !!t; btn.textContent = t || label; } };
    try {
      busy('📦 사진 모으는 중…');
      await loadJs('vendor/jszip.min.js', () => !!window.JSZip);
      const imgs = who.some((s) => P[s.sid].img) ? ((await T.FB.get('proofImg/' + b.bid)) || {}) : {};
      const zip = new window.JSZip(), top = fileSafe(b.title) + '_증빙';
      const rows = [['번호', '이름', '상태', '사진 수', '사진 파일', '링크', '메모', '낸 시각']];
      let nImg = 0;
      st.forEach((s) => {
        const pf = P[s.sid], files = [];
        if (pf) imgList(imgs[s.sid]).forEach((src, i) => {
          const mm = /^data:image\/(\w+);base64,(.+)$/.exec(src || ''); if (!mm) return;
          const f = pad2(s.no) + '번_' + fileSafe(s.name) + (i ? '_' + (i + 1) : '') + '.' + (mm[1] === 'jpeg' ? 'jpg' : mm[1]);
          zip.file(top + '/' + f, mm[2], { base64: true }); files.push(f); nImg++;
        });
        rows.push([s.no, s.name, PF_WORD[pfState(b, s.sid)] || '', files.length || '', files.join(' / '), pf && pf.url ? normUrl(pf.url) : '', pf && pf.memo || '', pf && pf.at ? hm(pf.at) : '']);
      });
      zip.file(top + '/증빙목록.csv', toCSV(rows));
      busy('📦 압축하는 중…');
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });   // 사진은 이미 압축돼 있어서 다시 누르지 않음(빠름)
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = top + '_' + todayStr() + '.zip';
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      T.lastZip = { name: a.download, imgs: nImg, rows: rows.length - 1, blob };   // 시험용
      toast('📦 ' + who.length + '명 · 사진 ' + nImg + '장을 내려받았어요.' + (who.length > nImg ? ' 링크·메모는 증빙목록.csv 에 있어요.' : ''));
    } catch (e) { console.warn(e); toast('내려받지 못했어요: ' + (e && e.message || e)); }
    busy('');
  }

  /**
   * 🙅 해당 없는 학생 고르기 (보드 머리 단추) — skip/{bid}/{sid} = true
   * 해당 없는 학생은 이 보드를 안 해도 되고, 채울 칸·모둠 점수·학생 화면 탭에서 빠진다. 다른 학생은 이 목록을 못 본다(교사·본인만)
   */
  T.skipPicker = (b) => skipPicker(b); T.setChk = (b, sid, v) => setChk(b, sid, v);   // 📬 회신서 수납함(t-slot.js)도 같이 쓴다
  function skipPicker(b) {
    const sel0 = Object.assign({}, (T.d.skip || {})[b.bid] || {});
    const m = T.modal('<h3>🙅 해당 없는 학생 <small class="muted">' + esc(b.emoji || '') + ' ' + esc(b.title) + '</small></h3>' +
      '<p class="small muted">고른 학생은 이 보드를 안 해도 돼요. 채울 칸·모둠 점수에서 빠지고, 그 학생 화면에는 이 보드가 안 보여요. (다른 학생은 이 목록을 볼 수 없어요)</p>' +
      skipGridHTML(sel0) +
      (T.skipDenied ? '<p class="small warn-text">⚠️ 보안 규칙을 새로 게시해야 저장돼요. (설정 → 규칙 복사)</p>' : '') +
      '<div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">저장</button></div>', 'wide');
    wireSkipGrid(m, sel0);
    m.querySelector('#ok').onclick = async () => {
      const v = {}; Object.keys(sel0).forEach((k) => { if (sel0[k]) v[k] = true; });
      await T.upd('', { ['skip/' + b.bid]: Object.keys(v).length ? v : null }, Object.keys(v).length ? '해당 없음 ' + Object.keys(v).length + '명 저장했어요.' : '해당 없는 학생이 없어요. 모두 해요.');
      m.close();
    };
  }
  /** 학생 칩 격자 (편집 창·고르는 창 함께 씀) */
  function skipGridHTML(sel0) {
    return '<div class="skip-grid">' + T.students().map((s) => '<button type="button" class="skip-chip' + (sel0[s.sid] ? ' on' : '') + '" data-ks="' + s.sid + '">' + s.no + ' ' + esc(s.name) + '</button>').join('') + '</div>' +
      '<p class="small muted skip-cnt"></p>';
  }
  function wireSkipGrid(m, sel0) {
    const cnt = () => { const n = Object.keys(sel0).filter((k) => sel0[k]).length; m.querySelector('.skip-cnt').textContent = n ? '🙅 해당 없음 ' + n + '명' : '모두 해야 해요'; };
    m.querySelectorAll('[data-ks]').forEach((x) => { x.onclick = () => { const k = x.dataset.ks; sel0[k] = !sel0[k]; x.classList.toggle('on', !!sel0[k]); cnt(); }; });
    cnt();
  }

  /** 아직 안 한 학생을 TV에 크게 */
  function bigTodo(b) {
    const todo = needOf(b, T.students()).filter((s) => !doneOf(b, s.sid));
    T.modal('<div class="big-todo"><h2>' + esc(b.emoji || '📘') + ' ' + esc(b.title) + (b.daily ? ' <small class="muted">' + esc(day) + '</small>' : '') + '</h2>' +
      (todo.length ? '<p class="muted">아직 체크하지 않은 친구 ' + todo.length + '명</p><div class="todo-names">' + todo.map((s) => '<span>' + s.no + ' ' + esc(s.name) + '</span>').join('') + '</div>'
        : '<p class="all-done pop">' + esc(b.done || '🎉') + ' 모두 했어요!</p>') +
      '<div class="row end"><button class="btn primary" data-close>닫기</button></div></div>', 'wide');
    if (!todo.length) { SFX.play(b.sound); FX.confetti(140); }
  }

  /* ---------- 아이콘·소리 고르기 (보드·종류 창 공용) ---------- */
  function iconPicker(m, id, val) {
    const box = m.querySelector('#' + id);
    const draw = () => {
      box.innerHTML = '<div class="emojis">' + ICONS.map((e) => '<button type="button" data-e="' + e + '" class="' + (e === val ? 'on' : '') + '">' + e + '</button>').join('') +
        '<input class="emo-in" maxlength="4" placeholder="직접" value="' + (ICONS.indexOf(val) < 0 ? esc(val || '') : '') + '"></div>';
      box.querySelectorAll('[data-e]').forEach((x) => { x.onclick = () => { val = x.dataset.e; draw(); }; });
      box.querySelector('.emo-in').oninput = (e) => { if (e.target.value.trim()) { val = e.target.value.trim(); box.querySelectorAll('[data-e]').forEach((x) => x.classList.remove('on')); } };
    };
    draw();
    return () => val;
  }
  function soundSelect(val) {
    return '<div class="row"><select class="snd">' + Object.keys(SOUNDS).map((k) => '<option value="' + k + '"' + (k === val ? ' selected' : '') + '>' + SOUNDS[k] + '</option>').join('') + '</select>' +
      '<button type="button" class="btn sm snd-play">▶ 들어 보기</button></div>';
  }
  function wireSound(m) { m.querySelector('.snd-play').onclick = () => { SFX.unlock(); SFX.play(m.querySelector('.snd').value); }; }

  /** 예약 기본값: 알림장 날짜(해당일)의 12:10 — 점심 무렵에 저절로 게시 (2026-12-13, 전에는 오늘 12:30 + 예약은 꺼짐) */
  const PUB_H = 12, PUB_M = 10;
  const DUE_H = 15;   // ⏰ 보드 마감 시각 기본값: 당일 오후 3시
  function defaultPub(date) {
    const d = date ? new Date(date + 'T00:00:00') : new Date(); d.setHours(PUB_H, PUB_M, 0, 0);
    return d.getTime();
  }

  /** 📢 알림장 올리기: 알림장 종류로 새 보드 창을 바로 연다 (내용을 붙여 넣으면 제목·날짜·퀴즈가 자동) */
  function memoPost() {
    const t = types().find((x) => x.kind === 'memo');
    if (t) return editor(null, t.tid);
    editor({ kind: 'memo', title: '', emoji: '📢', done: '📗', sound: 'ding', daily: false, proof: 'none', items: {} });
  }
  T.memoPost = memoPost;

  /* 📊 문구 은행 창(2026-12-31): 부분마다 전체·쓴 것·남은 것 + ＋ 내 문구(portal/cfg/mbank — 새 학년 초기화에도 남고 백업에 들어간다) */
  function bankModal(exceptBid, onChange) {
    const CK = T.ai.cards; if (!CK) return;
    const MC = CK.MC, NAME = { sv: '🙅 학교폭력 예방 (제목 + 3줄)', s1: '⚠️ 안전 ① 계절·건강', s2: '⚠️ 안전 ② 수업·이동', s3: '⚠️ 안전 ③ 등하교·생활' };
    let own = Object.assign({}, (((T.d.portal || {}).cfg || {}).mbank) || {});
    const m = T.modal('<h3>📚 문구 은행</h3><div id="mbSt"></div><h4 class="bk-h">＋ 내 문구 넣기</h4>' +
      '<div class="bk-add"><select id="mbP">' + MC.PARTS.map((p) => '<option value="' + p + '">' + NAME[p] + '</option>').join('') + '</select>' +
      '<input id="mbK" maxlength="20" placeholder="제목 (짧게) 예) 복도 양보하기">' +
      '<input id="mbL1" maxlength="60" placeholder="문구 예) 복도에서 마주치면 한 걸음 비켜 주기">' +
      '<input id="mbL2" maxlength="60" placeholder="둘째 줄"><input id="mbL3" maxlength="60" placeholder="셋째 줄">' +
      '<div class="row"><button type="button" class="btn primary sm" id="mbAdd">＋ 넣기</button><span class="small muted" id="mbMsg">끝의 마침표는 저절로 붙어요.</span></div></div>' +
      '<h4 class="bk-h">내가 넣은 문구</h4><div id="mbOwn"></div><div class="row end"><button class="btn primary" data-close>닫기</button></div>', 'wide');
    const q = (id) => m.querySelector('#' + id);
    const draw = () => {
      const L = MC.lib(Object.keys(own).length ? own : null), used = MC.usedMap(T.d.boards, exceptBid, L), sx = MC.stats(used, L);
      q('mbSt').innerHTML = '<div class="tbl-wrap"><table class="tbl bk-tbl"><tr><th>부분</th><th>전체</th><th>쓴 것</th><th>남은 것</th></tr>' +
        MC.PARTS.map((p) => '<tr><td>' + NAME[p].replace(' (제목 + 3줄)', '') + '</td><td>' + sx[p].total + '</td><td>' + sx[p].used + '</td><td><b>' + (sx[p].total - sx[p].used) + '</b></td></tr>').join('') + '</table></div>' +
        '<p class="small muted">전체에는 행사 때만 쓰는 카드(현장체험학습·방학·운동회 등)와 철에 맞춰 쓰는 카드가 들어 있어요. 올린 알림장을 지우면 그 알림장에 쓴 문구는 다시 쓸 수 있게 돼요.</p>';
      const ids = Object.keys(own);
      q('mbOwn').innerHTML = ids.length ? '<ul class="bk-list">' + ids.map((id) => { const o = own[id] || {}; return '<li><span><b>' + esc(NAME[o.p] ? NAME[o.p].split(' (')[0] : '') + '</b> ' + esc(o.k || '') + '<br>' + [o.l1, o.l2, o.l3].filter(Boolean).map(esc).join(' / ') + (used[id] ? ' <span class="chip">쓴 문구</span>' : '') + '</span><button type="button" class="btn sm ghost" data-del="' + esc(id) + '">🗑</button></li>'; }).join('') + '</ul>' : '<p class="small muted">아직 없어요. 우리 반만의 문구를 넣으면 뽑기에 함께 들어가요.</p>';
      q('mbOwn').querySelectorAll('[data-del]').forEach((x) => { x.onclick = async () => { const id = x.dataset.del; if (!(await ask('이 문구를 은행에서 뺄까요?', '빼기', true))) return; delete own[id]; await T.FB.update('', { ['portal/cfg/mbank/' + id]: null }); draw(); if (onChange) onChange(); }; });
      const sv = q('mbP').value === 'sv'; q('mbL2').classList.toggle('hidden', !sv); q('mbL3').classList.toggle('hidden', !sv);
    };
    q('mbP').onchange = draw;
    q('mbAdd').onclick = async () => {
      const p = q('mbP').value, clean = (id) => q(id).value.trim().replace(/[.。]\s*$/, '').replace(/\|/g, ' ');
      const o = { p, k: clean('mbK'), l1: clean('mbL1'), at: Date.now() };
      if (p === 'sv') { o.l2 = clean('mbL2'); o.l3 = clean('mbL3'); }
      const lines = [o.l1, o.l2, o.l3].filter(Boolean);
      if (!o.k || lines.length < (p === 'sv' ? 3 : 1)) { q('mbMsg').textContent = p === 'sv' ? '⚠️ 제목과 세 줄을 모두 써 주세요.' : '⚠️ 제목과 문구를 써 주세요.'; return; }
      // 은행에 이미 닮은 문구가 있으면 넣지 않는다(겹치는 문구를 만들지 않으려는 것이니까)
      const L = MC.lib(Object.keys(own).length ? own : null); let twin = '';
      lines.forEach((l) => { const g = MC.grams(MC.norm(l)); L.idx.forEach((x) => { if (!twin && !x.title && MC.sim(g, x.g) >= MC.SAME) twin = L.byId[x.id].lines.find((y) => MC.norm(y) === x.n) || ''; }); });
      if (twin) { q('mbMsg').textContent = '⚠️ 은행에 비슷한 문구가 이미 있어요: "' + twin + '"'; return; }
      const id = 'u' + Date.now().toString(36);
      own[id] = o; await T.FB.update('', { ['portal/cfg/mbank/' + id]: o });
      ['mbK', 'mbL1', 'mbL2', 'mbL3'].forEach((x) => { q(x).value = ''; }); q('mbMsg').textContent = '✅ 넣었어요.';
      draw(); if (onChange) onChange();
    };
    draw();
    return m;
  }

  /** 새 보드 / 수정 창. tid를 주면 그 종류로 미리 채운다 */
  function editor(b, tid) {
    const isNew = !b || !b.bid;
    const ty = types();
    const fromType = (t) => ({ kind: t.kind || 'hw', title: t.name, emoji: t.icon, done: t.done, sound: t.sound, daily: !!t.daily, dual: !!t.dual, proof: t.proof || 'none', type: t.tid, noScore: !!t.noScore,
      items: (t.items ? arr(t.items) : []).reduce((o, v, i) => { o['i' + (i + 1)] = v; return o; }, {}) });
    if (isNew) {
      const t = ty.find((x) => x.tid === tid) || ty.find((x) => x.tid === store.get('lastType')) || ty[0];
      b = Object.assign({ kind: 'hw', title: '', emoji: '📘', done: '✅', sound: 'ding', daily: false, proof: 'none', items: {} }, t && !b ? fromType(t) : {}, b || {});
    }
    b = Object.assign({ date: todayStr(), memo: '' }, b);
    let st = { kind: b.kind, daily: !!b.daily, dual: !!b.dual, proof: b.proof || 'none', type: b.type || '' };
    // 🙅 해당 없는 학생: 고치기면 그 보드 것, 새 보드면 같은 종류의 가장 최근 보드 것을 미리 골라 둔다(도움반 아이들은 대개 같아서)
    let skipFrom = '';
    /** 같은 종류의 가장 최근 보드에서 해당 없는 학생 가져오기 */
    const latestSkip = (type) => {
      // 2026-12-18: 예전엔 '해당 없음이 있는 보드 중 가장 최근'을 골라서, 해당 없음이 있던 옛 보드(공익광고)가 계속 따라 나왔다
      //  → 같은 종류의 **바로 앞 보드** 하나만 본다(모둠장 제출 보드는 해당 없음이 저절로 정해지니 빼고). 그 보드에 해당 없음이 없으면 모두 해야 하는 보드로
      const same = Object.keys(T.d.boards || {}).map((k) => Object.assign({ bid: k }, T.d.boards[k])).filter((x) => x.type && x.type === type && !x.lead)
        .sort((a, c) => (c.created || 0) - (a.created || 0))[0];
      const sel = same ? Object.assign({}, (T.d.skip || {})[same.bid] || {}) : {};
      return Object.keys(sel).length ? { from: same.title, sel } : { from: '', sel: {} };
    };
    const skipSel = isNew ? (() => { const x = latestSkip(st.type); skipFrom = x.from; return x.sel; })() : Object.assign({}, (T.d.skip || {})[b.bid] || {});
    const itemKeys = Object.keys(b.items || {});
    const m = T.modal(
      '<h3>' + (isNew ? '새 체크보드' : '체크보드 고치기') + '</h3>' +
      (isNew && ty.length ? '<div class="field"><span>종류</span><div class="row type-chips">' + ty.map((t) => '<button type="button" class="btn sm' + (t.tid === st.type ? ' on' : '') + '" data-t="' + t.tid + '">' + esc(t.icon) + ' ' + esc(t.name) + '</button>').join('') +
        '<button type="button" class="btn sm ghost" id="tmgr">🧩 종류 관리</button></div></div>' : '') +
      '<label class="field"><span>제목</span><input id="bt" maxlength="30" value="' + esc(b.title) + '" placeholder="예) 수학 익힘책 52~53쪽"></label>' +
      '<div class="field"><span>체크 방식</span><div class="seg wide" id="kind"><button data-k="hw">한 번 체크</button><button data-k="notice">항목별 (통신문)</button><button data-k="memo">📢 알림장 (확인 퀴즈)</button></div></div>' +
      '<div class="row" id="optRow"><label class="row small"><input type="checkbox" id="daily"> 📅 매일 새로 체크 (우유·잔반처럼)</label>' +
        '<label class="row small" id="leadBox"><input type="checkbox" id="lead"' + (b.lead ? ' checked' : '') + '> 👑 모둠장만 제출 (그날 모둠장이 모둠을 대표해서)</label>' +
      '<label class="row small"><input type="checkbox" id="dual"> 👀 선생님 확인도 받아야 인정 (학생 체크 + 선생님 확인)</label></div>' +
      '<div class="field" id="proofBox"><span>증빙 (사진·영상 링크·메모)</span><div class="seg" id="proof"><button data-p="none">없음</button><button data-p="opt">선택</button><button data-p="req">필수</button></div></div>' +
      '<label class="field" id="dateBox"><span>검사 날짜 (이날 모둠 점수에 들어가요)</span><input type="date" id="bd" value="' + esc(b.date) + '"></label>' +
      '<div class="field"><span>체크 전 아이콘</span><div id="ic1"></div></div>' +
      '<div class="field"><span>체크 뒤 아이콘</span><div id="ic2"></div></div>' +
      '<div class="field"><span>체크할 때 소리</span>' + soundSelect(b.sound) + '</div>' +
      '<label class="field" id="bmBox"><span>📝 설명 (학생 화면에 크게 보여요 · 여러 줄 쓸 수 있어요 · 선택)</span><textarea id="bm" maxlength="1000" rows="5" style="width:100%" placeholder="예) 수학 익힘책 52~53쪽을 풀고 사진을 찍어 올려요.&#10;내일 아침까지!">' + esc(b.kind === 'memo' ? '' : b.memo || '') + '</textarea></label>' +   // 2026-12-18: 한 줄 칸(80자)이라 설명을 제대로 못 썼다 → 알림장처럼 큰 칸
      // ✨ 알림장 초안 만들기(2026-12-29): 지난 알림장을 예시로 Gemini 가 초안을 써서 아래 내용 칸에 채운다 — 계산·지시문은 t-ai.js
      '<details class="field gen-box" id="genBox"' + (isNew ? ' open' : '') + '><summary>✨ AI로 알림장 초안 만들기 <span class="gen-sub" id="gSub"></span></summary><div class="gen-in">' +
        '<div class="gen-two"><label class="gen-f"><span>📅 알림장 날짜 (쓰는 날)</span><input type="date" id="gDate"></label>' +
        '<label class="gen-f"><span>🗓️ <b id="gNext"></b> 시간표</span><input id="gTT" maxlength="80" placeholder="예) 영어, 체육, 국어, 수학, 음악"></label></div>' +
        '<label class="gen-f"><span>✍️ 오늘 전할 말 (준비물·시간표 변경·행사·단축수업… 적은 것은 🌟로 먼저 넣어요 · 비워도 돼요)</span><textarea id="gNote" rows="3" maxlength="1500" placeholder="예) 5교시 단축수업, 3교시 미술 → 수학으로 바뀜, 리코더 가져오기"></textarea></label>' +
        '<div class="gen-f"><span>저절로 넣을 것</span><div class="gen-chips">' +
          '<label class="gen-chip"><input type="checkbox" id="gEv"> 📅 학사일정 예고 <i id="gEvN"></i></label>' +
          '<label class="gen-chip"><input type="checkbox" id="gHw"> 📝 열려 있는 과제·통신문 <i id="gHwN"></i></label>' +
          '<label class="gen-chip"><input type="checkbox" id="gSv"> 🙅 학교폭력 예방 교육</label>' +
          '<label class="gen-chip"><input type="checkbox" id="gSafe"> ⚠️ 안전 교육</label>' +
          '<label class="gen-chip"><input type="checkbox" id="gBlank"> ▬ 빈칸 4️⃣~6️⃣ 붙이기</label></div>' +
          '<p class="small muted" id="gInfo"></p></div>' +
        '<div class="gen-f" id="gCarryBox"><span>어제 알림장에서 이어 갈 안내 (고른 것만 이어 써요)</span><div class="gen-chips" id="gCarry"></div></div>' +
        // 📚 문구 카드(2026-12-31): 학교폭력 예방·안전 교육은 AI 가 아니라 문구 은행에서 코드가 뽑는다 — 올린 알림장에 쓴 카드는 다시 안 나온다
        '<div class="gen-f" id="gCardBox"><span>📚 오늘의 문구 카드 <i class="gen-sub" id="gCardN"></i></span><div class="gen-cards" id="gCards"></div>' +
          '<div class="row gen-cardrow"><button type="button" class="btn sm" id="gCardPut">📚 카드만 내용 칸에 넣기</button><button type="button" class="btn sm ghost" id="gBank">📊 남은 카드 · ＋ 내 문구</button></div>' +
          '<p class="small muted">학교폭력 예방·안전 교육은 AI 가 쓰지 않고 문구 은행에서 뽑아요. 알림장을 올리면 쓴 문구로 기록되고, 한 번 쓴 문구는 다시 나오지 않아요.</p></div>' +
        '<div class="row ai-row"><button type="button" class="btn primary" id="gGo">✨ 초안 만들기</button><span class="small muted" id="gSt"></span></div>' +
        '<p class="small muted">🔒 AI(Gemini)에 보내는 것: 지난 알림장 글 · 위에 적은 내용 · 학사일정과 보드 제목. 명단의 학생 이름은 ○○로 가려요. 초안은 꼭 읽어 보고 고쳐서 올려 주세요.</p>' +
      '</div></details>' +
      '<label class="field" id="memoBox"><span>📢 알림장 내용 (학생이 읽어요)</span><textarea id="bmL" maxlength="3000" rows="6" placeholder="1. 내일 준비물: 리코더, 색연필&#10;2. 수학 익힘책 52~53쪽&#10;3. 금요일 현장체험학습 동의서 내기">' + esc(b.kind === 'memo' ? b.memo || '' : '') + '</textarea></label>' +
      '<div class="field" id="quizBox"><span>📝 확인 퀴즈 (1~3문제 · 다 맞혀야 "읽었어요"로 인정, 틀리면 맞힐 때까지 다시)</span>' +
        '<div class="row ai-row"><button type="button" class="btn sm primary" id="aiQ">✨ 알림장으로 퀴즈 자동 만들기</button><span class="small muted" id="aiSt">알림장을 붙여 넣으면 자동으로 만들어요. 만든 뒤 고칠 수 있어요.</span></div>' +
        '<div id="qz"></div><button type="button" class="btn sm ghost" id="addQ">＋ 문제 추가</button>' +
        (isNew ? '<label class="row small"><input type="checkbox" id="archOld" checked> 📦 지난 알림장은 보관함으로 (학생 탭이 쌓이지 않게 · 점수는 그대로 · 예약이면 게시될 때)</label>' : '') + '</div>' +
      // ⏰ 예약 게시: 모든 보드(매일 보드만 빼고). 알림장은 그 날짜 12:10 이 기본, 다른 보드는 기본 시각 없이 꺼져 있다
      '<div class="field" id="schBox"><div class="row sched"><label class="row small"><input type="checkbox" id="schOn"' + (waiting(b) ? ' checked' : '') + '> ⏰ 예약 게시</label>' +
        '<input type="datetime-local" id="schAt" value="' + (waiting(b) ? localDT(b.pubAt) : b.kind === 'memo' ? localDT(defaultPub(b.date)) : '') + '"><span class="small muted">이 시각부터 학생에게 보여요</span></div></div>' +
      '<div class="field" id="dueBox"><div class="row sched"><label class="row small"><input type="checkbox" id="dueOn"' + (b.closeAt ? ' checked' : '') + '> ⏰ 마감 시각</label>' +
        '<input type="datetime-local" id="dueAt" value="' + (b.closeAt ? localDT(b.closeAt) : '') + '"><span class="small muted">이 시각이 지나면 학생은 체크·증빙을 못 해요 (선생님은 계속 바꿀 수 있어요)</span></div></div>' +
      '<div class="field" id="linkBox"><span>🔗 링크 (선택 · 최대 3개 · 학생 화면에 단추로 보이고, 누르면 그 페이지가 새 탭으로 열려요)</span><div id="links"></div><button type="button" class="btn sm ghost" id="addL">＋ 링크 추가</button></div>' +
      '<div class="field" id="itemsBox"><span>통신문 항목 (최대 5개)</span><div id="items"></div><button type="button" class="btn sm ghost" id="addI">＋ 항목 추가</button></div>' +
      '<label class="row small"><input type="checkbox" id="inScore"' + (b.noScore ? '' : ' checked') + '> 🏆 모둠 점수에 넣기 (끄면 체크·MKL 만 하고 점수에는 안 들어가요)</label>' +
      '<details class="field skip-box"' + (Object.keys(skipSel).length ? ' open' : '') + '><summary>🙅 해당 없는 학생 (도움반·우유 안 먹는 학생 등)<span class="skip-from">' + (isNew && skipFrom ? ' — 지난 "' + esc(skipFrom) + '" 보드와 같게 골라 놨어요' : '') + '</span></summary><div class="skip-wrap">' + skipGridHTML(skipSel) + '</div></details>' +
      '<div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">' + (isNew ? '만들기' : '저장') + '</button></div>', 'wide');
    wireSkipGrid(m, skipSel);
    // 👑 모둠장만 제출을 켜면 해당 없음은 앱이 정한다 → 고르는 칸은 숨기고 안내만 (켰다 끄면 다시 보임)
    const leadView = () => { const on = m.querySelector('#lead').checked && !m.querySelector('#leadBox').classList.contains('hidden'), bx = m.querySelector('.skip-box');
      if (bx) bx.classList.toggle('hidden', on);
      let n = m.querySelector('#leadNote'); if (!n) { n = document.createElement('p'); n.id = 'leadNote'; n.className = 'muted small'; m.querySelector('#leadBox').after(n); }
      n.textContent = on ? '👑 저장하면 그날 모둠장만 남고 나머지 학생은 모두 해당 없음이 돼요. 모둠장이 결석이면 다음 번호가 모둠장이에요.' : ''; n.hidden = !on; };
    m.querySelector('#lead').addEventListener('change', leadView); leadView();
    let getI1 = iconPicker(m, 'ic1', b.emoji), getI2 = iconPicker(m, 'ic2', b.done);
    wireSound(m);
    let items = itemKeys.length ? itemKeys.map((k) => ({ k, v: b.items[k] })) : [{ k: null, v: '' }];
    // 🔗 링크: [{n: 단추 이름, u: 주소}] 최대 3개
    let links = boardLinks(b).map((x) => ({ n: x.n, u: x.u }));
    if (!links.length) links = [{ n: '', u: '' }];
    // 📚 학습지 저장소(같은 GitHub 계정의 ../worksheet/)에서 고르기 — 링크마다 [직접 입력 | 저장소 첫 화면 | 학습지 하나]
    let wsCat = null;   // null = 불러오는 중, [] = 못 불러옴/비었음
    T.wsCatalog().then((c) => { wsCat = c; if (m.isConnected) drawLinks(); });
    const wsPick = (u) => { const id = T.wsIdOf(u); return id === '' ? 'home' : id ? 's:' + id : ''; };
    const wsSel = (x, n) => {
      const cur = wsPick(x.u), cat = wsCat || [], subj = [];
      cat.forEach((c) => { if (subj.indexOf(c.subject) < 0) subj.push(c.subject); });
      return '<select class="lw" data-n="' + n + '" title="어디로 갈까요?"><option value="">✏️ 직접 입력</option>' +
        '<option value="home"' + (cur === 'home' ? ' selected' : '') + '>📚 학습지 저장소 (첫 화면)</option>' +
        (wsCat == null ? '<option disabled>학습지 목록 불러오는 중…</option>' : !cat.length ? '<option disabled>학습지 목록을 못 불러왔어요</option>' :
          subj.map((sj) => '<optgroup label="📚 ' + esc(sj) + '">' + cat.filter((c) => c.subject === sj).map((c) =>
            '<option value="s:' + esc(c.id) + '"' + (cur === 's:' + c.id ? ' selected' : '') + '>' + esc([c.grade && c.semester ? c.grade + '-' + c.semester : '', c.lesson, c.title].filter(Boolean).join(' · ')) + (c.type === 'app' ? ' (앱)' : '') + '</option>').join('') + '</optgroup>').join('')) +
        (cur.indexOf('s:') === 0 && !cat.some((c) => 's:' + c.id === cur) && wsCat ? '<option value="' + esc(cur) + '" selected>📚 ' + esc(cur.slice(2)) + ' (목록에 없음)</option>' : '') +
        '</select>';
    };
    const drawLinks = () => {
      m.querySelector('#links').innerHTML = links.map((x, n) => { const ws = wsPick(x.u);
        return '<div class="link-row2"><div class="row item-row link-row"><b>🔗</b><input class="ln" data-n="' + n + '" maxlength="20" value="' + esc(x.n) + '" placeholder="단추 이름 (예: 클래스카드 과제)">' +
          wsSel(x, n) + '<button type="button" class="btn sm ghost" data-lx="' + n + '">✕</button></div>' +
          (ws ? '<p class="small muted lw-u">↗ ' + esc(x.u) + '</p>' : '<input class="lu" data-n="' + n + '" inputmode="url" maxlength="500" value="' + esc(x.u) + '" placeholder="https:// 주소를 붙여 넣어요">') + '</div>'; }).join('');
      m.querySelectorAll('#links .ln').forEach((i) => { i.oninput = () => { links[+i.dataset.n].n = i.value; links[+i.dataset.n].auto = false; }; });
      m.querySelectorAll('#links .lu').forEach((i) => { i.oninput = () => { links[+i.dataset.n].u = i.value; }; });
      m.querySelectorAll('#links .lw').forEach((sel) => {
        sel.onchange = () => {
          const L = links[+sel.dataset.n], v = sel.value, wasWs = !!wsPick(L.u);
          if (!v) { if (wasWs) L.u = ''; if (L.auto) L.n = ''; }
          else if (v === 'home') { L.u = T.wsUrl(''); if (!L.n || L.auto) { L.n = '📚 학습지 저장소'; L.auto = true; } }
          else { const c = (wsCat || []).find((x) => 's:' + x.id === v); L.u = T.wsUrl(v.slice(2)); if (c && (!L.n || L.auto)) { L.n = String(c.title || '').slice(0, 20); L.auto = true; } }
          drawLinks();
          if (!v) { const u = m.querySelector('#links .lu[data-n="' + sel.dataset.n + '"]'); if (u) u.focus(); }
        };
      });
      m.querySelectorAll('#links [data-lx]').forEach((x) => { x.onclick = () => { links.splice(+x.dataset.lx, 1); if (!links.length) links = [{ n: '', u: '' }]; drawLinks(); }; });
      m.querySelector('#addL').disabled = links.length >= 3;
    };
    const drawItems = () => {
      m.querySelector('#items').innerHTML = items.map((it, n) => '<div class="row item-row"><b>' + '①②③④⑤'[n] + '</b><input class="grow" data-n="' + n + '" maxlength="20" value="' + esc(it.v) + '" placeholder="예) 현장체험학습 동의서"><button type="button" class="btn sm ghost" data-x="' + n + '">✕</button></div>').join('');
      m.querySelectorAll('#items input').forEach((i) => { i.oninput = () => { items[+i.dataset.n].v = i.value; }; });
      m.querySelectorAll('#items [data-x]').forEach((x) => { x.onclick = () => { if (items.length > 1) { items.splice(+x.dataset.x, 1); drawItems(); } }; });
      m.querySelector('#addI').disabled = items.length >= 5;
    };
    // 📢 알림장 확인 퀴즈: [{q, t:'ox'|'mc', o:[4칸], a:정답 번호}] — 정답은 quizKey/{bid} 에 따로(학생은 못 읽음)
    const oldKey = (!isNew && (T.d.quizKey || {})[b.bid]) || {};
    let qs = memoQuiz(b).map((x) => {
      const isOx = x.o.length === 2 && x.o[0] === OX[0] && x.o[1] === OX[1];
      const o = isOx ? ['', '', '', ''] : x.o.concat(['', '', '', '']).slice(0, 4);
      return { q: x.q, t: isOx ? 'ox' : 'mc', o, a: Number(oldKey[x.k]) || 0 };
    });
    if (!qs.length) qs = [{ q: '', t: 'ox', o: ['', '', '', ''], a: 0 }];
    const drawQuiz = () => {
      m.querySelector('#qz').innerHTML = qs.map((x, n) => '<div class="qz-item" data-n="' + n + '">' +
        '<div class="row"><b>' + '①②③'[n] + '</b><input class="grow qq" maxlength="60" value="' + esc(x.q) + '" placeholder="' + (x.t === 'ox' ? '예) 내일 리코더를 가져와야 한다.' : '예) 수학 익힘책 몇 쪽을 풀어야 할까요?') + '">' +
        '<div class="seg qt"><button type="button" data-t="ox" class="' + (x.t === 'ox' ? 'on' : '') + '">O·X</button><button type="button" data-t="mc" class="' + (x.t === 'mc' ? 'on' : '') + '">고르기</button></div>' +
        '<button type="button" class="btn sm ghost qx">✕</button></div>' +
        (x.t === 'ox'
          // 정답 고르기: 작은 동그라미(라디오) 대신 큰 단추 — 아이패드·폰에서 동그라미가 잘 안 보이고 안 눌렸음(2026-12-10)
          ? '<div class="row qa"><span class="small muted">정답</span>' + OX.map((lb, i) => '<button type="button" class="qa-b' + (x.a === i ? ' on' : '') + '" data-a="' + i + '">' + lb + '</button>').join('') + '</div>'
          : '<div class="qopts">' + x.o.map((v, i) => '<div class="qo-row"><button type="button" class="qa-b' + (x.a === i ? ' on' : '') + '" data-a="' + i + '" title="이 보기를 정답으로">' + (x.a === i ? '✅ 정답' : '정답') + '</button><input class="grow qo" data-i="' + i + '" maxlength="30" value="' + esc(v) + '" placeholder="보기 ' + (i + 1) + (i < 2 ? '' : ' (비워도 돼요)') + '"></div>').join('') + '<p class="small muted">정답인 보기 앞의 [정답] 단추를 눌러 주세요.</p></div>') +
        '</div>').join('');
      m.querySelectorAll('.qz-item').forEach((el) => {
        const x = qs[+el.dataset.n];
        el.querySelector('.qq').oninput = (e) => { x.q = e.target.value; };
        el.querySelectorAll('.qt button').forEach((bt) => { bt.onclick = () => { x.t = bt.dataset.t; x.a = 0; drawQuiz(); }; });
        el.querySelector('.qx').onclick = () => { if (qs.length > 1) { qs.splice(+el.dataset.n, 1); drawQuiz(); } };
        el.querySelectorAll('.qa-b').forEach((r) => { r.onclick = () => {   // 다시 그리지 않고 표시만 바꿈(글 쓰던 칸이 그대로)
          x.a = +r.dataset.a;
          el.querySelectorAll('.qa-b').forEach((o) => { const on = +o.dataset.a === x.a; o.classList.toggle('on', on); if (x.t === 'mc') o.textContent = on ? '✅ 정답' : '정답'; });
        }; });
        el.querySelectorAll('.qo').forEach((o) => { o.oninput = () => { x.o[+o.dataset.i] = o.value; }; });
      });
      m.querySelector('#addQ').disabled = qs.length >= 3;
    };
    m.querySelector('#addQ').onclick = () => { if (qs.length < 3) { qs.push({ q: '', t: 'ox', o: ['', '', '', ''], a: 0 }); drawQuiz(); } };
    // ✨ 알림장 글 → Gemini 가 퀴즈 3문제 (한 번 만들어 저장 → 모든 학생이 같은 문제)
    const quizEmpty = () => !qs.some((x) => String(x.q).trim());
    let aiBusy = null;
    const fillTitle = () => {   // 제목·날짜가 비어 있으면 알림장 첫머리 '12월 4일'에서 가져온다
      const md = T.ai.memoDate(m.querySelector('#bmL').value);
      if (!md) return;
      const cur = m.querySelector('#bt').value.trim();   // 비었거나 종류 이름('알림장')·예전 자동 제목이면 바꾼다
      if (!cur || cur === '알림장' || /^\d{1,2}월 \d{1,2}일 알림장$/.test(cur)) m.querySelector('#bt').value = md.title;
      if (isNew) { m.querySelector('#bd').value = md.date; syncSch(); }
    };
    // ⏰ 새 알림장은 예약 게시가 기본: 그 날짜 12:10. 그 시각이 이미 지났으면 예약을 끄고 바로 올린다. 선생님이 예약 칸을 직접 만진 뒤에는 건드리지 않는다
    let schTouched = !isNew;
    function syncSch() {
      if (schTouched) return;
      if (st.kind !== 'memo') { m.querySelector('#schOn').checked = false; m.querySelector('#schAt').value = ''; return; }   // 다른 보드는 기본 시각 없음
      const t = defaultPub(m.querySelector('#bd').value || todayStr());
      m.querySelector('#schAt').value = localDT(t);
      m.querySelector('#schOn').checked = t > Date.now() + 60000;
    }
    // ⏰ 마감 시각 기본값(2026-12-18): 과제·통신문 새 보드는 보드 날짜(당일) 15:00. 그 시각이 이미 지났으면 꺼 둔다. 선생님이 만진 뒤에는 그대로
    let dueTouched = !isNew;
    function syncDue() {
      if (dueTouched) return;
      if (st.kind === 'memo' || (st.kind === 'hw' && st.daily)) { m.querySelector('#dueOn').checked = false; m.querySelector('#dueAt').value = ''; return; }
      const d = new Date((m.querySelector('#bd').value || todayStr()) + 'T00:00:00'); d.setHours(DUE_H, 0, 0, 0);
      m.querySelector('#dueAt').value = localDT(d.getTime());
      m.querySelector('#dueOn').checked = d.getTime() > Date.now() + 60000;
    }
    m.querySelector('#dueOn').addEventListener('change', () => { dueTouched = true; if (m.querySelector('#dueOn').checked && !m.querySelector('#dueAt').value) { const d = new Date((m.querySelector('#bd').value || todayStr()) + 'T00:00:00'); d.setHours(DUE_H, 0, 0, 0); m.querySelector('#dueAt').value = localDT(d.getTime()); } });
    m.querySelector('#dueAt').addEventListener('change', () => { dueTouched = true; m.querySelector('#dueOn').checked = !!m.querySelector('#dueAt').value; });
    m.querySelector('#bd').addEventListener('change', syncDue);
    m.querySelector('#schOn').addEventListener('change', () => { schTouched = true; });
    m.querySelector('#schAt').addEventListener('change', () => { schTouched = true; });
    m.querySelector('#bd').addEventListener('change', syncSch);
    syncSch();
    const runAi = (quiet) => {
      if (aiBusy) return aiBusy;
      const text = m.querySelector('#bmL').value.trim();
      if (text.length < 10) { if (!quiet) toast('알림장 내용을 먼저 넣어 주세요.'); return Promise.resolve(false); }
      const btn = m.querySelector('#aiQ'), stEl = m.querySelector('#aiSt');
      btn.disabled = true; stEl.textContent = '✨ 퀴즈를 만드는 중… (5~15초)';
      aiBusy = T.ai.quizFromMemo(text).then((list) => {
        qs = list; drawQuiz(); fillTitle();
        stEl.textContent = '✅ ' + list.length + '문제를 만들었어요. 정답(동그라미)을 한 번 확인해 주세요.';
        return true;
      }, (e) => {
        stEl.innerHTML = e.message === 'NOKEY' ? '⚠️ 설정 메뉴에서 <b>Gemini API 키</b>를 넣으면 자동으로 만들어요. 지금은 직접 써 주세요.' : '⚠️ ' + esc(e.message) + ' (직접 써도 돼요)';
        return false;
      }).finally(() => { btn.disabled = false; aiBusy = null; });
      return aiBusy;
    };
    m.querySelector('#aiQ').onclick = async () => {
      if (!quizEmpty() && !(await ask('지금 퀴즈를 지우고 새로 만들까요?', '새로 만들기'))) return;
      runAi(false);
    };
    // 붙여 넣거나 다 쓰고 잠깐 멈추면(1.2초) 퀴즈가 비어 있을 때만 자동으로 만든다
    let aiT = 0;
    m.querySelector('#bmL').addEventListener('input', () => {
      clearTimeout(aiT);
      aiT = setTimeout(() => { fillTitle(); if (st.kind === 'memo' && quizEmpty() && m.querySelector('#bmL').value.trim().length >= 30) runAi(true); }, 1200);
    });
    // ✨ 알림장 초안 만들기 — 날짜를 고르면 다음 등교일·시간표·일정·이어 갈 안내를 다시 계산해 보여 주고, [초안 만들기]가 내용 칸을 채운다
    const G = (id) => m.querySelector('#' + id);
    let gMem = {}; try { gMem = JSON.parse(localStorage.getItem('cc_gen') || '{}') || {}; } catch (e) { gMem = {}; }
    const GK = { gEv: 'ev', gHw: 'hw', gSv: 'sv', gSafe: 'safe', gBlank: 'blank' };
    Object.keys(GK).forEach((id) => { G(id).checked = gMem[GK[id]] != null ? !!gMem[GK[id]] : id !== 'gBlank'; G(id).onchange = () => { gMem[GK[id]] = G(id).checked; try { localStorage.setItem('cc_gen', JSON.stringify(gMem)); } catch (e) { /* 저장 못 해도 그대로 */ } }; });
    let gFacts = null, gTTTouched = false, gCarrySel = null, gBusy = false;
    G('gTT').addEventListener('input', () => { gTTTouched = true; });
    const genSync = () => {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(G('gDate').value) ? G('gDate').value : todayStr();
      const f = gFacts = T.ai.memoFacts(date);
      G('gNext').textContent = f.nextLabel;
      if (!gTTTouched) G('gTT').value = f.tt;
      G('gEvN').textContent = f.events.length ? f.events.length + '개' : '없음';
      G('gHwN').textContent = f.open.length ? f.open.length + '개' : '없음';
      G('gInfo').textContent = [f.events.length ? '📅 ' + f.events.join(' · ') : '', f.open.length ? '📝 ' + f.open.join(' · ') : ''].filter(Boolean).join('  /  ');
      G('gSub').textContent = f.past.length ? '— 지난 알림장 ' + Math.min(f.past.length, 4) + '개의 형식·말투를 따라 써요' : '— 아직 올린 알림장이 없어 기본 틀로 써요';
      // 이어 갈 안내: [고정 안내]는 미리 골라 두고, 나머지는 선생님이 누른 것만. 날짜를 바꿔 목록이 달라지면 다시 고른다
      const sig = f.carry.map((c) => c.line).join('\n');
      if (!gCarrySel || gCarrySel.sig !== sig) gCarrySel = { sig, on: f.carry.map((c) => c.fixed) };
      G('gCarryBox').classList.toggle('hidden', !f.carry.length);
      G('gCarry').innerHTML = f.carry.map((c, i) => '<label class="gen-chip" title="' + esc(c.line) + '"><input type="checkbox" data-c="' + i + '"' + (gCarrySel.on[i] ? ' checked' : '') + '> ' + esc(c.t) + '</label>').join('');
      G('gCarry').querySelectorAll('[data-c]').forEach((x) => { x.onchange = () => { gCarrySel.on[+x.dataset.c] = x.checked; }; });
    };
    // 📚 문구 카드: 날짜·시간표 과목이 바뀔 때만 다시 뽑는다(창을 다시 그릴 때마다 카드가 바뀌면 안 된다). [🔄 다른 카드] = 그 줄만 다시 뽑고, 내용 칸에 이미 들어가 있으면 그 칸도 바꾼다
    const CK = T.ai.cards, editBid = isNew ? null : b.bid;
    let gPicks = {}, gRe = {}, gSkip = {}, gCardSig = '';
    const cardUse = () => ({ sv: G('gSv').checked, safe: G('gSafe').checked });
    const cardDraw = () => {
      if (!CK) { G('gCardBox').classList.add('hidden'); return; }
      const u = cardUse(), rows = [];
      const row = (p, lab) => { const c = gPicks[p]; if (!c) return;
        rows.push('<div class="gen-card" data-part="' + p + '"><div class="gc-t"><b>' + lab + '</b>' + (gRe[p] ? ' <span class="chip">♻️ 다 써서 다시 쓰는 문구</span>' : '') + (c.own ? ' <span class="chip">내 문구</span>' : '') +
          '<div class="gc-b">' + (p === 'sv' ? '<u>' + esc(c.k) + '</u><br>' : '') + c.lines.map(esc).join('<br>') + '</div></div><button type="button" class="btn sm" data-swap="' + p + '">🔄 다른 카드</button></div>'); };
      if (u.sv) row('sv', '🙅 학교폭력 예방');
      if (u.safe) { row('s1', '⚠️ 계절·건강'); row('s2', '⚠️ 수업·이동'); row('s3', '⚠️ 등하교·생활'); }
      G('gCards').innerHTML = rows.join('') || '<p class="small muted">위에서 학교폭력 예방 교육·안전 교육을 켜면 카드를 뽑아요.</p>';
      const sx = CK.stats(editBid), left = (p) => sx[p].total - sx[p].used;
      G('gCardN').textContent = '— 남은 카드: 학교폭력 예방 ' + left('sv') + '장 · 안전 ' + left('s1') + '/' + left('s2') + '/' + left('s3') + '줄';
      const evs = Object.keys((gFacts && gFacts.evKeys) || {}); if (evs.length) G('gCardN').textContent += ' · 🗓️ ' + evs.map((k) => CK.MC.EV_LABEL[k] || k).join('·') + ' 맞춤';
      G('gCards').querySelectorAll('[data-swap]').forEach((x) => { x.onclick = () => cardSwap(x.dataset.swap); });
    };
    const cardSync = (force) => {
      if (!CK || !gFacts) return;
      const sig = gFacts.date + '|' + (CK.MC.subjectsOf(G('gTT').value) || ['?']).join(',');
      if (!force && sig === gCardSig) return cardDraw();
      const first = !gCardSig; gCardSig = sig; gSkip = {}; gPicks = {}; gRe = {};
      if (first && !isNew) {   // 고치는 알림장: 글에 이미 들어 있는 카드를 그대로 보여 준다
        const c0 = CK.ctx(gFacts, G('gTT').value, editBid);
        CK.MC.detect(m.querySelector('#bmL').value, c0.L).forEach((id) => { const c = c0.L.byId[id]; if (c && !gPicks[c.part]) gPicks[c.part] = c; });
      }
      CK.MC.PARTS.forEach((p) => { if (gPicks[p]) return; const r = CK.pick(p, gFacts, G('gTT').value, editBid); gPicks[p] = r.card; gRe[p] = r.reused; });
      cardDraw();
    };
    const cardInText = (kind) => CK.MC.sections(m.querySelector('#bmL').value.split('\n')).some((x) => x.kind === kind);
    const cardSwap = (p) => {
      const old = gPicks[p]; if (old) gSkip[old.id] = true;
      const r = CK.pick(p, gFacts, G('gTT').value, editBid, gSkip);
      if (!r.card) return toast('바꿀 카드가 없어요.');
      gPicks[p] = r.card; gRe[p] = r.reused; cardDraw();
      const kind = p === 'sv' ? 'sv' : 'safe', ta = m.querySelector('#bmL');
      if (cardInText(kind)) { ta.value = CK.put(ta.value, gPicks, gFacts, { sv: kind === 'sv', safe: kind === 'safe' }); ta.dispatchEvent(new Event('input')); }
    };
    G('gCardPut').onclick = () => {   // AI 없이(키가 없어도) 카드 두 칸만 넣는다 — 이미 있으면 그 자리의 것을 바꿈
      const u = cardUse(), ta = m.querySelector('#bmL');
      if (!CK || (!u.sv && !u.safe)) return toast('위에서 학교폭력 예방 교육이나 안전 교육을 켜 주세요.');
      ta.value = CK.put(ta.value, gPicks, gFacts, u); ta.dispatchEvent(new Event('input')); fillTitle();
      toast('문구 카드를 내용 칸에 넣었어요.');
    };
    G('gBank').onclick = () => bankModal(editBid, () => cardSync(true));
    ['gSv', 'gSafe'].forEach((id) => G(id).addEventListener('change', cardDraw));
    G('gTT').addEventListener('change', () => cardSync());
    G('gDate').value = !isNew && /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : todayStr();
    G('gDate').addEventListener('change', () => { genSync(); cardSync(); });
    genSync(); cardSync();
    G('gGo').onclick = async () => {
      if (gBusy) return;
      const ta = m.querySelector('#bmL');
      if (ta.value.trim() && !(await ask('지금 알림장 내용을 지우고 초안을 새로 쓸까요?', '새로 쓰기'))) return;
      genSync(); cardSync();
      const btn = G('gGo'), stEl = G('gSt');
      gBusy = true; btn.disabled = true; stEl.textContent = '✨ 초안을 쓰는 중… (10~30초)';
      try {
        const text = await T.ai.memoDraft({ date: gFacts.date, tt: G('gTT').value, note: G('gNote').value, blanks: G('gBlank').checked,
          use: { ev: G('gEv').checked, hw: G('gHw').checked, sv: G('gSv').checked, safe: G('gSafe').checked }, carry: gFacts.carry.filter((c, i) => gCarrySel.on[i]).map((c) => c.line),
          picks: CK ? gPicks : null, bid: editBid });   // 📚 화면에 보이는 그 카드를 붙인다
        if (!m.isConnected) return;   // 기다리는 동안 창을 닫았으면 그만
        qs = [{ q: '', t: 'ox', o: ['', '', '', ''], a: 0 }]; drawQuiz();   // 옛 글로 만든 퀴즈는 비운다 → 아래 input 이 새 글로 다시 만든다
        ta.value = text; ta.dispatchEvent(new Event('input')); fillTitle();   // 제목·검사 날짜는 바로(퀴즈는 1.2초 뒤)
        stEl.textContent = '✅ 초안을 아래 칸에 넣었어요. 읽어 보고 고쳐 주세요. 퀴즈도 곧 만들어요.';
        G('genBox').open = false; ta.focus(); ta.scrollTop = 0;
      } catch (e) {
        stEl.innerHTML = e.message === 'NOKEY' ? '⚠️ 설정 메뉴에서 <b>Gemini API 키</b>를 넣으면 쓸 수 있어요.' : '⚠️ ' + esc(e.message || '만들지 못했어요') + ' — 잠시 뒤 다시 눌러 주세요.';
      } finally { gBusy = false; btn.disabled = false; }
    };
    const draw = () => {
      m.querySelectorAll('#kind button').forEach((x) => x.classList.toggle('on', x.dataset.k === st.kind));
      m.querySelectorAll('#proof button').forEach((x) => x.classList.toggle('on', x.dataset.p === st.proof));
      m.querySelector('#daily').checked = st.daily;
      m.querySelector('#dual').checked = st.dual;
      const hw = st.kind === 'hw', memo = st.kind === 'memo';
      m.querySelector('#itemsBox').classList.toggle('hidden', st.kind !== 'notice');
      m.querySelector('#bmBox').classList.toggle('hidden', memo);
      m.querySelector('#memoBox').classList.toggle('hidden', !memo);
      m.querySelector('#genBox').classList.toggle('hidden', !memo);
      m.querySelector('#quizBox').classList.toggle('hidden', !memo);
      m.querySelector('#leadBox').classList.toggle('hidden', !hw || !!st.daily); leadView();   // 👑 모둠장 제출은 '한 번 체크' 보드에서만(매일 보드 아님)
      m.querySelector('#schBox').classList.toggle('hidden', !!st.daily);   // 매일 보드는 예약 게시 없음
      syncSch();
      m.querySelector('#dueBox').classList.toggle('hidden', !!st.daily || memo);   // ⏰ 마감 시각: 매일 보드(체크 시간이 따로)·알림장(집에서 읽음)은 없음
      syncDue();
      m.querySelector('#optRow').classList.toggle('hidden', !hw);
      m.querySelector('#proofBox').classList.toggle('hidden', !hw || st.daily);
      m.querySelector('#dateBox').classList.toggle('hidden', hw && st.daily);
      m.querySelectorAll('.type-chips [data-t]').forEach((x) => x.classList.toggle('on', x.dataset.t === st.type));
    };
    m.querySelectorAll('#kind button').forEach((x) => { x.onclick = () => { st.kind = x.dataset.k; if (st.kind !== 'hw') { st.daily = false; st.proof = 'none'; } draw(); }; });
    m.querySelectorAll('#proof button').forEach((x) => { x.onclick = () => { st.proof = x.dataset.p; draw(); }; });
    m.querySelector('#daily').onchange = (e) => { st.daily = e.target.checked; draw(); };
    m.querySelector('#dual').onchange = (e) => { st.dual = e.target.checked; draw(); };
    m.querySelectorAll('.type-chips [data-t]').forEach((x) => {
      x.onclick = () => {   // 종류를 고르면 그 종류 설정으로 다시 채운다
        const t = ty.find((y) => y.tid === x.dataset.t); const f = fromType(t);
        st = { kind: f.kind, daily: f.daily, dual: f.dual, proof: f.proof, type: t.tid };
        m.querySelector('#bt').value = f.title; getI1 = iconPicker(m, 'ic1', f.emoji); getI2 = iconPicker(m, 'ic2', f.done);
        m.querySelector('.snd').value = f.sound || 'ding';
        const its = Object.values(f.items); items = its.length ? its.map((v) => ({ k: null, v })) : [{ k: null, v: '' }]; drawItems(); draw();
        // 🏆 모둠 점수 기본값·🙅 해당 없는 학생도 그 종류 것으로
        m.querySelector('#inScore').checked = !f.noScore;
        const ls = latestSkip(t.tid);
        Object.keys(skipSel).forEach((k) => { delete skipSel[k]; }); Object.assign(skipSel, ls.sel);
        m.querySelector('.skip-wrap').innerHTML = skipGridHTML(skipSel); wireSkipGrid(m, skipSel);
        m.querySelector('.skip-from').textContent = ls.from ? ' — 지난 "' + ls.from + '" 보드와 같게 골라 놨어요' : '';
        m.querySelector('.skip-box').open = !!Object.keys(skipSel).length;
      };
    });
    if (m.querySelector('#tmgr')) m.querySelector('#tmgr').onclick = () => { m.close(); typesManager(); };
    m.querySelector('#addI').onclick = () => { if (items.length < 5) { items.push({ k: null, v: '' }); drawItems(); m.querySelectorAll('#items input')[items.length - 1].focus(); } };
    m.querySelector('#addL').onclick = () => { if (links.length < 3) { links.push({ n: '', u: '' }); drawLinks(); m.querySelectorAll('#links .ln')[links.length - 1].focus(); } };
    drawItems(); drawQuiz(); drawLinks(); draw();
    setTimeout(() => (st.kind === 'memo' ? m.querySelector('#bmL') : m.querySelector('#bt')).focus(), 50);

    m.querySelector('#ok').onclick = async () => {
      const title = m.querySelector('#bt').value.trim();
      if (!title) return toast('제목을 넣어 주세요.');
      const daily = st.kind === 'hw' && st.daily;
      const date = daily ? (b.date || todayStr()) : (m.querySelector('#bd').value || todayStr());
      const nb = { title, kind: st.kind, emoji: getI1() || '📘', done: getI2() || '✅', sound: m.querySelector('.snd').value, daily,
        proof: st.kind === 'hw' && !daily ? st.proof : 'none', type: st.type || '', date, month: date.slice(0, 7), memo: (st.kind === 'memo' ? m.querySelector('#bmL').value : m.querySelector('#bm').value).trim(),
        closed: !!b.closed, archived: !!b.archived, created: b.created || Date.now() };
      // 📚 이 알림장에 쓴 문구 카드 번호(올린 글 기준 — 선생님이 고쳐 쓴 줄도 닮았으면 쓴 것). 다음 알림장은 이 카드를 다시 뽑지 않는다
      if (st.kind === 'memo' && T.ai.cards) nb.cards = T.ai.cards.ids(nb.memo);
      // 🔗 링크: 주소가 있는 칸만, 주소는 다듬어서(https:// 붙이기·공유 글에서 주소만), 이름이 없으면 '링크 열기'
      const lk = links.map((x) => ({ n: String(x.n || '').trim().slice(0, 20), u: String(x.u || '').trim() })).filter((x) => x.u);
      if (lk.length) { nb.links = {}; lk.forEach((x, i) => { nb.links['l' + (i + 1)] = { n: x.n || '링크 열기', u: normUrl(x.u) }; }); }
      // 👀 이중 확인: 켠 때(dualAt)부터만 선생님 확인이 필요 — 그 전에 체크한 기록은 그대로 인정(지난 점수가 바뀌지 않게)
      const lead = st.kind === 'hw' && !daily && m.querySelector('#lead').checked;
      if (lead) nb.lead = true;   // 👑 그날 모둠장만 제출 — 나머지 모둠원은 T.leadSync 가 '해당 없음'으로 맞춘다
      if (st.kind === 'hw' && st.dual) { nb.dual = true; nb.dualAt = b.dual && b.dualAt ? b.dualAt : Date.now(); nb.dualFrom = b.dual && b.dualFrom ? b.dualFrom : todayStr(); }
      // ⏰ 예약 게시 (모든 보드 — 매일 보드만 빼고)
      let pubAt = 0;
      if (!daily && m.querySelector('#schOn').checked) {
        pubAt = new Date(m.querySelector('#schAt').value).getTime();
        if (!pubAt) return toast('예약 시각을 골라 주세요.');
        if (pubAt < Date.now() - 60000) return toast('지난 시각이에요. 지금 바로 올리려면 ⏰ 예약 게시를 꺼 주세요.');
        nb.pubAt = pubAt;
      }
      // ⏰ 마감 시각
      if (!daily && st.kind !== 'memo' && m.querySelector('#dueOn').checked) {
        const due = new Date(m.querySelector('#dueAt').value).getTime();
        if (!due) return toast('마감 시각을 골라 주세요.');
        if (pubAt && due <= pubAt) return toast('마감 시각이 예약 게시 시각보다 뒤여야 해요.');
        if (due < Date.now() - 60000 && !(b.closeAt === due) && !(await ask('마감 시각이 이미 지났어요. 저장하면 바로 마감돼요. 그래도 저장할까요?', '저장'))) return;
        nb.closeAt = due;
      }
      if (!isNew && b.archOld && pubAt) nb.archOld = true;   // 예약 알림장을 고쳐도 '게시될 때 지난 알림장 보관' 약속은 그대로
      // 순서: 고칠 때는 그대로, 새 보드는 맨 앞
      if (b.order != null) nb.order = b.order;
      else if (isNew) nb.order = Math.min(0, ...Object.values(T.d.boards || {}).map((x) => (x.order == null ? 0 : x.order))) - 1;
      if (st.kind === 'notice') {
        const its = items.map((x) => ({ k: x.k, v: String(x.v || '').trim() })).filter((x) => x.v);
        if (!its.length) return toast('통신문 항목을 하나 이상 넣어 주세요.');
        // 원래 있던 항목은 같은 키를 쓴다(학생 체크가 그대로 남게). 새 항목은 빈 번호를 쓴다
        const used = {}; its.forEach((x) => { if (x.k) used[x.k] = 1; });
        let n = 1; nb.items = {};
        its.forEach((x) => { if (!x.k) { while (used['i' + n]) n++; x.k = 'i' + n; used[x.k] = 1; } nb.items[x.k] = x.v; });
      }
      // 📢 알림장: 내용 + 퀴즈(보기만) + 정답(quizKey, 따로)
      let quizKey = null;
      if (st.kind === 'memo') {
        if (!nb.memo) return toast('알림장 내용을 넣어 주세요.');
        if (quizEmpty()) {   // 퀴즈를 안 만들었으면 지금 자동으로 (키가 없으면 안내)
          if (aiBusy) await aiBusy; else await runAi(false);
          if (quizEmpty()) return toast('확인 퀴즈를 만들지 못했어요. 직접 써 주세요.');
        }
        const list = qs.filter((x) => String(x.q).trim());
        if (!list.length) return toast('확인 퀴즈를 한 문제 이상 넣어 주세요.');
        nb.quiz = {}; quizKey = {};
        for (let n = 0; n < list.length; n++) {
          const x = list[n], k = 'q' + (n + 1);
          if (x.t === 'ox') { nb.quiz[k] = { q: x.q.trim(), o: OX.slice() }; quizKey[k] = x.a === 1 ? 1 : 0; continue; }
          const opts = x.o.map((v, i) => ({ v: String(v).trim(), i })).filter((y) => y.v);
          if (opts.length < 2) return toast((n + 1) + '번 문제의 보기를 두 개 이상 넣어 주세요.');
          const ai = opts.findIndex((y) => y.i === x.a);
          if (ai < 0) return toast((n + 1) + '번 문제의 정답(동그라미)을 글이 있는 보기에서 골라 주세요.');
          nb.quiz[k] = { q: x.q.trim(), o: opts.map((y) => y.v) }; quizKey[k] = ai;
        }
      }
      if (!isNew && !!b.daily !== daily && (Object.keys((T.d.checks || {})[b.bid] || {}).length || Object.keys((T.d.days || {})[b.bid] || {}).length)) {
        if (!(await ask('"매일 새로 체크"를 바꾸면 지금까지의 체크 기록이 지워져요. 계속할까요?', '바꾸기', true))) return;
      }
      const bid = isNew ? 'b' + Date.now().toString(36) : b.bid;
      if (!m.querySelector('#inScore').checked) nb.noScore = true;   // 🏆 모둠 점수에서 빼기
      const up = { ['boards/' + bid]: nb };
      // 🙅 해당 없는 학생 (교사만 읽는 따로 경로 — 학생은 자기 것만)
      const sk = {}; Object.keys(skipSel).forEach((k) => { if (skipSel[k]) sk[k] = true; });
      if (lead) {
        // 👑 저장하는 순간 그날 모둠장만 남기고 나머지는 해당 없음 — 편집 창에 미리 골라 둔 해당 없음은 쓰지 않는다(그 뒤 출결이 바뀌면 T.leadSync 가 맞춤)
        const L = leadsOf(Object.assign({ bid: bid }, nb)), isL = {}; Object.keys(L).forEach((g) => { isL[L[g]] = true; });
        if (Object.keys(L).length) { const v = {}; T.students().forEach((x) => { if (!isL[x.sid]) v[x.sid] = true; }); up['skip/' + bid] = Object.keys(v).length ? v : null; }
        else if (!isNew) up['skip/' + bid] = null;
      }
      else if (!isNew && b.lead) up['skip/' + bid] = null;   // 모둠장 제출을 끄면 모두 다시 해야 하는 보드로
      else if (Object.keys(sk).length || !isNew) up['skip/' + bid] = Object.keys(sk).length ? sk : null;
      if (quizKey) up['quizKey/' + bid] = quizKey;
      // 알림장이던 보드를 다른 방식으로 바꿨을 때만 퀴즈 기록을 지운다
      // (예전엔 이 줄이 아래 '지난 알림장 보관' if 에 붙어 있어서, 알림장을 '수정'하면 방금 고른 정답까지 지워졌음 — 2026-12-10 고침)
      else if (!isNew && b.kind === 'memo') { up['quizKey/' + bid] = null; up['quizTry/' + bid] = null; up['quizOk/' + bid] = null; }
      // 새 알림장을 올리면 지난 알림장은 보관함으로 (학생 탭에 하나만 — 점수 계산에는 그대로 들어감)
      if (isNew && st.kind === 'memo' && m.querySelector('#archOld') && m.querySelector('#archOld').checked) {
        if (pubAt) nb.archOld = true;   // 예약이면 게시될 때 정리(memoCleanup) — 그 전까지는 어제 알림장이 학생에게 그대로 보이게
        else Object.keys(T.d.boards || {}).forEach((ob) => { const o = T.d.boards[ob]; if (o && o.kind === 'memo' && !o.archived) up['boards/' + ob + '/archived'] = true; });
      }
      if (!isNew) {
        if (!!b.daily !== daily) { up['checks/' + bid] = null; up['days/' + bid] = null; }
        else if (!daily) {
          // 지운 통신문 항목·방식이 바뀐 경우: 남아 있는 체크 정리 (점수가 틀어지지 않게, 규칙에도 맞게)
          const old = (T.d.checks || {})[bid] || {};
          Object.keys(old).forEach((sid) => {
            const c = old[sid] || {};
            if (st.kind !== 'notice' && c.i) up['checks/' + bid + '/' + sid + '/i'] = null;
            if (st.kind === 'notice') {
              if (c.d != null) up['checks/' + bid + '/' + sid + '/d'] = null;
              Object.keys(c.i || {}).forEach((k) => { if (!nb.items[k]) up['checks/' + bid + '/' + sid + '/i/' + k] = null; });
            }
          });
        }
      }
      if (st.type) store.set('lastType', st.type);
      await T.upd('', up, isNew ? '만들었어요! 학생 화면에 바로 나타나요.' : '고쳤어요.');
      sel = bid; store.set('bsel', sel); m.close(); T.render();
    };
  }
  T.boardEditor = editor;

  /* ---------- 체크 종류 관리 ---------- */
  function typesManager() {
    const draw = () => {
      const ty = types();
      m.querySelector('#tl').innerHTML = ty.map((t) => '<div class="type-row"><span class="t-ico">' + esc(t.icon) + '→' + esc(t.done) + '</span><b class="grow">' + esc(t.name) + '</b>' +
        '<span class="chip">' + kindLabel(t.kind) + '</span>' + (t.daily ? '<span class="chip warn">매일</span>' : '') + (t.dual ? '<span class="chip pri">👀 이중 확인</span>' : '') +
        (t.proof && t.proof !== 'none' ? '<span class="chip">증빙 ' + (t.proof === 'req' ? '필수' : '선택') + '</span>' : '') +
        '<span class="chip">' + esc(SOUNDS[t.sound] || '') + '</span><button class="btn sm ghost" data-ed="' + t.tid + '">✏️</button><button class="btn sm ghost" data-dl="' + t.tid + '">🗑</button></div>').join('') ||
        '<p class="muted">종류가 없어요.</p>';
      m.querySelectorAll('[data-ed]').forEach((x) => { x.onclick = () => typeEditor(T.d.types[x.dataset.ed], x.dataset.ed, draw); });
      m.querySelectorAll('[data-dl]').forEach((x) => {
        x.onclick = async () => {
          if (!(await ask('"' + T.d.types[x.dataset.dl].name + '" 종류를 지울까요?\n이미 만든 보드는 그대로 남아요.', '지우기', true))) return;
          await T.save('types/' + x.dataset.dl, null); draw();
        };
      });
    };
    const m = T.modal('<h3>🧩 체크 종류 관리</h3><p class="small muted">새 보드를 만들 때 고르는 종류예요. 고쳐도 이미 만든 보드는 바뀌지 않아요(보드는 ✏️ 수정에서 따로 고쳐요).</p>' +
      '<div id="tl" class="type-list"></div><div class="row"><button class="btn primary sm" id="addT">＋ 새 종류</button><button class="btn ghost sm" id="rst">기본 종류 다시 넣기</button><span class="grow"></span><button class="btn" data-close>닫기</button></div>', 'wide');
    m.querySelector('#addT').onclick = () => typeEditor(null, null, draw);
    m.querySelector('#rst').onclick = async () => {
      if (!(await ask('우유·잔반 통과·과제 제출·가정통신문·알림장을 기본 설정으로 다시 넣을까요?\n(같은 이름의 기본 종류는 기본값으로 바뀌고, 선생님이 만든 종류는 그대로예요)', '넣기'))) return;
      await T.upd('types', DEFAULT_TYPES); draw();
    };
    draw();
  }
  function typeEditor(t, tid, after) {
    t = Object.assign({ name: '', icon: '⭐', done: '✅', sound: 'ding', kind: 'hw', daily: false, proof: 'none', items: [] }, t || {});
    let st = { kind: t.kind, daily: !!t.daily, dual: !!t.dual, proof: t.proof || 'none' };
    const m = T.modal('<h3>' + (tid ? '종류 고치기' : '새 종류') + '</h3>' +
      '<label class="field"><span>이름</span><input id="tn" maxlength="15" value="' + esc(t.name) + '" placeholder="예) 양치, 줄넘기, 독서록"></label>' +
      '<div class="field"><span>체크 방식</span><div class="seg wide" id="kind"><button data-k="hw">한 번 체크</button><button data-k="notice">항목별 (통신문)</button><button data-k="memo">📢 알림장 (확인 퀴즈)</button></div></div>' +
      '<label class="row small" id="dRow"><input type="checkbox" id="daily"> 📅 매일 새로 체크</label>' +
      '<label class="row small" id="uRow"><input type="checkbox" id="dual"> 👀 선생님 확인도 받아야 인정</label>' +
      '<div class="field" id="pBox"><span>증빙</span><div class="seg" id="proof"><button data-p="none">없음</button><button data-p="opt">선택</button><button data-p="req">필수</button></div></div>' +
      '<label class="field" id="iBox"><span>기본 항목 (쉼표로 나눠요, 최대 5개)</span><input id="ti" value="' + esc(arr(t.items).join(', ')) + '" placeholder="동의서, 설문"></label>' +
      '<div class="field"><span>체크 전 아이콘</span><div id="ic1"></div></div><div class="field"><span>체크 뒤 아이콘</span><div id="ic2"></div></div>' +
      '<div class="field"><span>소리</span>' + soundSelect(t.sound) + '</div>' +
      '<label class="row small"><input type="checkbox" id="tScore"' + (t.noScore ? '' : ' checked') + '> 🏆 이 종류 보드는 모둠 점수에 넣기 (새로 만드는 보드의 기본값)</label>' +
      '<div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">저장</button></div>', 'wide');
    const g1 = iconPicker(m, 'ic1', t.icon), g2 = iconPicker(m, 'ic2', t.done); wireSound(m);
    const draw = () => {
      m.querySelectorAll('#kind button').forEach((x) => x.classList.toggle('on', x.dataset.k === st.kind));
      m.querySelectorAll('#proof button').forEach((x) => x.classList.toggle('on', x.dataset.p === st.proof));
      m.querySelector('#daily').checked = st.daily;
      m.querySelector('#dRow').classList.toggle('hidden', st.kind !== 'hw');
      m.querySelector('#dual').checked = st.dual;
      m.querySelector('#uRow').classList.toggle('hidden', st.kind !== 'hw');
      m.querySelector('#pBox').classList.toggle('hidden', st.kind !== 'hw' || st.daily);
      m.querySelector('#iBox').classList.toggle('hidden', st.kind !== 'notice');
    };
    m.querySelectorAll('#kind button').forEach((x) => { x.onclick = () => { st.kind = x.dataset.k; if (st.kind !== 'hw') { st.daily = false; st.proof = 'none'; } draw(); }; });
    m.querySelectorAll('#proof button').forEach((x) => { x.onclick = () => { st.proof = x.dataset.p; draw(); }; });
    m.querySelector('#daily').onchange = (e) => { st.daily = e.target.checked; draw(); };
    m.querySelector('#dual').onchange = (e) => { st.dual = e.target.checked; draw(); };
    draw();
    m.querySelector('#ok').onclick = async () => {
      const name = m.querySelector('#tn').value.trim(); if (!name) return toast('이름을 넣어 주세요.');
      const nt = { name, icon: g1() || '⭐', done: g2() || '✅', sound: m.querySelector('.snd').value, kind: st.kind,
        daily: st.kind === 'hw' && st.daily, proof: st.kind === 'hw' && !st.daily ? st.proof : 'none', order: t.order || (Object.keys(T.d.types || {}).length + 1) };
      if (st.kind === 'hw' && st.dual) nt.dual = true;
      if (!m.querySelector('#tScore').checked) nt.noScore = true;
      if (st.kind === 'notice') { nt.items = m.querySelector('#ti').value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 5); if (!nt.items.length) nt.items = ['회신서']; }
      await T.save('types/' + (tid || 't' + Date.now().toString(36)), nt, '저장했어요.'); m.close(); if (after) after();
    };
  }
  T.typesManager = typesManager;

  /* =====================================================================================
   * 🖥️ 칠판 모드 (2026-12-11) — 1인 1기기가 아닌 교실: 전자칠판에 '체크보드만' 띄우고 학생이 자기 이름을 직접 누른다
   *  - 화면 전체를 덮어 선생님 메뉴(출석부·명단·MKL·설정)가 안 보이고, 나가려면 교사 비밀번호를 넣어야 한다
   *    (새로고침해도 칠판 모드로 다시 열린다 — cc_kiosk). 비밀번호는 가려서 입력(칠판에 비치니까).
   *  - 보이는 보드: 보관·마감·예약 전·알림장(읽고 퀴즈를 푸는 것)을 뺀 보드. 매일 보드는 늘 '오늘' 칸.
   *  - 누르기: 한 번 체크 = 켜기(끄기는 한 번 물어봄 — 옆 친구 것을 잘못 눌러 지우지 않게) · 통신문 = 항목 고르는 창
   *            👀 이중 확인 보드 = 학생 체크(🙋)만, 선생님 확인은 [👀 선생님 확인] + 비밀번호 (또는 선생님 폰에서)
   *  - 저장은 선생님 화면의 setChk 그대로(by 's' = 스스로) → MKL·모둠 점수·결석·해당 없음 규칙이 모두 같다. 새 경로 없음.
   * ===================================================================================== */
  let ksel = store.get('ksel', null), kEl = null, kRaf = 0;
  const kDone = {};   // 보드별로 '모두 했어요' 축하를 한 번만
  const kBoards = () => list().filter((b) => !b.archived && !isShut(b) && b.kind !== 'memo' && !b.slot && !waiting(b));   // 📬 회신서는 보드마다가 아니라 '수납함' 탭 하나로
  /** 교사 비밀번호 확인 창 (가려서 입력). 맞으면 true */
  function askPw(msg) {
    return new Promise((res) => {
      let done = false;
      const m = T.modal('<h3>🔒 선생님 확인</h3><p class="small muted">' + esc(msg) + '</p><input type="password" id="kPw" autocomplete="off" placeholder="교사 비밀번호" style="width:100%">' +
        '<p class="small warn-text" id="kPwErr"></p><div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="kPwOk">확인</button></div>', 'small', () => { if (!done) res(false); });
      const go = async () => {
        const pw = m.querySelector('#kPw').value;
        const mine = await T.FB.get('hosts/' + T.FB.uid).catch(() => null);   // 이 기기가 로그인할 때 넣은 비밀번호(규칙이 교사로 인정한 값)
        if (pw && pw === mine) { done = true; m.close(); res(true); }
        else { m.querySelector('#kPwErr').textContent = '비밀번호가 달라요.'; m.querySelector('#kPw').select(); }
      };
      m.querySelector('#kPwOk').onclick = go;
      m.querySelector('#kPw').onkeydown = (e) => { if (e.key === 'Enter') go(); };
      setTimeout(() => m.querySelector('#kPw').focus(), 50);
    });
  }
  function kioskEnter(bid) {
    if (bid && ((T.d.boards || {})[bid] || {}).slot) bid = T.slot.KEY;
    if (bid) { ksel = bid; store.set('ksel', ksel); }
    if (!kEl || !kEl.isConnected) { kEl = document.createElement('div'); kEl.id = 'kiosk'; kEl.className = 'kiosk'; document.body.appendChild(kEl); }
    T.kioskOn = true; store.set('kiosk', 1); document.body.classList.add('kiosk-on');
    try { const fs = document.documentElement.requestFullscreen; if (fs) fs.call(document.documentElement).catch(() => {}); } catch (e) {}
    kioskDraw();
  }
  async function kioskExit() {
    if (!(await askPw('칠판 모드에서 나가려면 교사 비밀번호를 넣어 주세요.'))) return;
    T.kioskOn = false; store.del('kiosk'); document.body.classList.remove('kiosk-on');
    if (kEl) { kEl.remove(); kEl = null; }
    try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch (e) {}
    T.render();
  }
  T.kioskEnter = kioskEnter;
  function kioskDraw() {
    if (!T.kioskOn || !kEl) return;
    day = todayStr();   // 칠판 모드에서는 매일 보드가 늘 오늘
    const bs = kBoards(), st = T.students();
    const SL = T.slot && T.slot.slips().length ? T.slot : null, slotOn = !!SL && (ksel === SL.KEY || !bs.length);   // 📬 회신서 수납함 탭
    if (slotOn) ksel = SL.KEY;
    else if (!bs.some((b) => b.bid === ksel)) ksel = bs.length ? (bs.find((b) => needOf(b, st).some((s) => !doneOf(b, s.sid))) || bs[0]).bid : null;
    const top = '<header class="k-top"><b class="jua">' + esc((T.d.meta || {}).name || '우리반 체크보드') + '</b><span>' + esc(PORTAL.dayLabel(day)) + '</span><span class="grow"></span><button class="btn sm ghost" id="kOut">🔒 나가기</button></header>';
    if (!ksel) { kEl.innerHTML = top + '<div class="k-empty"><b>📋</b><p>오늘 체크할 보드가 없어요.</p></div>'; $('kOut').onclick = kioskExit; return; }
    const slotTab = SL ? SL.kioskTab(slotOn) : '';
    const pickTab = () => kEl.querySelectorAll('[data-kb]').forEach((x) => (x.onclick = () => { ksel = x.dataset.kb; store.set('ksel', ksel); kioskDraw(); }));
    if (slotOn) {
      kEl.innerHTML = top + '<nav class="k-tabs">' + slotTab + bs.map((x) => '<button data-kb="' + x.bid + '">' + esc(x.emoji || '📘') + ' ' + esc(x.title) + '</button>').join('') + '</nav>' + SL.kioskBody();
      kioskFit(); $('kOut').onclick = kioskExit; pickTab();
      kEl.querySelectorAll('.k-tile').forEach((x) => (x.onclick = () => SL.kioskTap(x.dataset.ks)));
      const ai = SL.allIn(); if (ai && kDone.__slot === false) { SFX.fanfare(); FX.confetti(160); } kDone.__slot = ai;
      return;
    }
    const b = bs.find((x) => x.bid === ksel), items = boardItems(b), dual = isDual(b);
    const nd = needOf(b, st), done = nd.filter((s) => doneOf(b, s.sid)).length;
    const askL = dual ? nd.filter((s) => { const c = chk(b, s.sid) || {}; return c.d === true && !doneOf(b, s.sid); }) : [];
    const tabs = '<nav class="k-tabs">' + slotTab + bs.map((x) => { const n0 = needOf(x, st), d0 = n0.filter((s) => doneOf(x, s.sid)).length;
      return '<button class="' + (x.bid === ksel ? 'on' : '') + (n0.length && d0 === n0.length ? ' all' : '') + '" data-kb="' + x.bid + '">' + esc(x.emoji || '📘') + ' ' + esc(x.title) + ' <small>' + d0 + '/' + n0.length + '</small></button>'; }).join('') + '</nav>';
    const tiles = nd.map((s) => {
      const c = chk(b, s.sid) || {}, dn = doneOf(b, s.sid), ab = !dn && absentOn(T.d.att, s.sid, b.daily ? day : b.date);
      const sk = 'k|' + b.bid + '|' + day + '|' + s.sid, pop = dn && seenDone[sk] === false; seenDone[sk] = dn;
      const part = items ? items.filter((k) => (c.i || {})[k]).length : 0;
      const st2 = dn ? 'done' : ab ? 'absent' : dual && c.d === true ? 'ask' : part ? 'part' : '';
      const sub = ab ? '🤒 결석' : dn ? (dual ? '통과!' : '') : dual && c.d === true ? '🙋 확인 기다려요' : items ? part + '/' + items.length : '';
      return '<button class="k-tile ' + st2 + '" data-ks="' + s.sid + '"><span class="no">' + s.no + '</span><i class="' + (pop ? 'pop' : '') + '">' + esc(dn ? b.done || '✅' : b.emoji || '⬜') + '</i><b>' + esc(s.name) + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</button>';
    }).join('');
    kEl.innerHTML = top + tabs +
      '<div class="k-head"><h1 class="jua">' + esc(b.emoji || '📘') + ' ' + esc(b.title) + '</h1>' + (askL.length ? '<button class="btn primary" id="kOk">👀 선생님 확인 ' + askL.length + '명</button>' : '') +
      '<div class="k-num"><b>' + done + '</b>/' + nd.length + '</div></div><div class="bar"><i style="width:' + (nd.length ? done / nd.length * 100 : 0) + '%"></i></div>' +
      '<p class="k-hint">' + (dual ? '내 이름을 누르고 선생님 확인을 받아요.' : items ? '내 이름을 누르고 한 것을 골라요.' : '내 이름을 눌러요!') + (b.memo ? ' · <b class="k-memo">' + esc(String(b.memo).split('\n')[0].slice(0, 60)) + (String(b.memo).length > 60 || /\n/.test(b.memo) ? '…' : '') + '</b>' : '') + '</p>' +
      '<div class="k-grid" id="kGrid">' + tiles + '</div>';
    kioskFit();
    $('kOut').onclick = kioskExit;
    pickTab();
    if ($('kOk')) $('kOk').onclick = async () => { if (!(await askPw(askL.map((s) => s.name).join(', ') + ' — 확인(통과)할까요?'))) return; askL.forEach((s) => confirmT(b, s.sid, true)); SFX.play(b.sound); };
    kEl.querySelectorAll('.k-tile').forEach((x) => (x.onclick = () => kioskTap(b, x.dataset.ks)));
    // 🎉 모두 했으면 한 번만 축하
    const key = b.bid + '|' + day, all = nd.length > 0 && done === nd.length;
    if (all && kDone[key] === false) { SFX.fanfare(); FX.confetti(160); }
    kDone[key] = all;
  }
  /** 📐 칸을 화면에 꽉 차게: 학생 수와 남은 자리로 줄 수·칸 높이를 정하고, 그림·이름 크기는 칸 크기(--ku)를 따라간다.
   *  예전에는 칸 크기가 고정(190px)이라 큰 전자칠판에서 그림이 작고, [번호·이름·그림]이 한 줄이라 이름이 '김…'으로 잘렸다. */
  function kioskFit() {
    const g = kEl && kEl.querySelector('#kGrid'); if (!g) return;
    const n = g.children.length, W = g.clientWidth; if (!n || !W) return;   // 화면 크기를 모르면(jsdom) css 기본값
    const gap = W < 700 ? 8 : 12, H = Math.max(120, window.innerHeight - g.getBoundingClientRect().top - (W < 700 ? 22 : 32));
    let best = null;
    for (let c = Math.min(n, 2); c <= Math.min(n, 12); c++) {
      const r = Math.ceil(n / c), w = (W - gap * (c - 1)) / c, h = Math.min((H - gap * (r - 1)) / r, w * 1.05);
      const u = Math.min(h, w / 1.1);   // 칸의 '쓸 수 있는 크기' — 가장 큰 줄 수를 고른다
      if (!best || u > best.u + 0.5) best = { c, w, h, u };
    }
    if (best.h < 104) { best.h = 104; best.u = Math.min(104, best.w / 1.1); }   // 학생이 아주 많으면 줄이지 않고 아래로 밀기
    g.style.gridTemplateColumns = 'repeat(' + best.c + ',1fr)';
    g.style.gridAutoRows = Math.floor(best.h) + 'px';
    g.style.gap = gap + 'px';
    g.style.setProperty('--ku', Math.floor(best.u) + 'px');
    g.style.setProperty('--kw', Math.floor(best.w) + 'px');
  }
  window.addEventListener('resize', () => { if (T.kioskOn) kioskFit(); });
  async function kioskTap(b, sid) {
    SFX.unlock();
    const c = chk(b, sid) || {}, items = boardItems(b), name = T.name(sid);
    if (absentOn(T.d.att, sid, b.daily ? day : b.date) && !doneOf(b, sid)) {
      if (!(await ask(name + ' — 오늘 결석으로 되어 있어요. 그래도 체크할까요?', '체크하기'))) return;
    }
    if (items) return kioskItems(b, sid);
    if (isDual(b)) {
      if (c.t === true) return toast(name + ' — 이미 통과했어요! 👍');
      const v = Object.assign({}, c, { at: Date.now(), by: 's' }); if (c.d === true) delete v.d; else v.d = true;
      if (c.d === true && !(await ask(name + ' — 체크를 취소할까요?', '취소하기'))) return;
      setChk(b, sid, v); c.d === true ? SFX.undo() : SFX.pop();
      return;
    }
    if (c.d === true) {   // 끄기는 한 번 묻는다 (남의 칸을 잘못 눌러 지우지 않게)
      if (!(await ask(name + ' — 체크를 취소할까요?', '취소하기'))) return;
      setChk(b, sid, { d: false, at: Date.now(), by: 's' }); SFX.undo();
    } else { setChk(b, sid, { d: true, at: Date.now(), by: 's' }); SFX.play(b.sound); }
  }
  /** 통신문(항목별) 보드: 그 학생의 항목을 큰 단추로 고르는 창 */
  function kioskItems(b, sid) {
    const items = boardItems(b);
    const cur = () => (chk(b, sid) || {}).i || {};
    const m = T.modal('<h3>' + esc(T.name(sid)) + ' — ' + esc(b.title) + '</h3><div class="k-items">' + items.map((k) => '<button data-ki="' + k + '" class="' + (cur()[k] ? 'on' : '') + '"><i>' + (cur()[k] ? '✅' : '⬜') + '</i>' + esc(b.items[k]) + '</button>').join('') + '</div>' +
      '<div class="row end"><button class="btn" id="kiAll">모두 했어요</button><button class="btn primary" data-close>다 골랐어요</button></div>');
    const write = (i) => { setChk(b, sid, Object.keys(i).length ? { i, at: Date.now(), by: 's' } : { at: Date.now(), by: 's' });
      m.querySelectorAll('[data-ki]').forEach((x) => { const on = !!i[x.dataset.ki]; x.classList.toggle('on', on); x.querySelector('i').textContent = on ? '✅' : '⬜'; }); };
    m.querySelectorAll('[data-ki]').forEach((x) => (x.onclick = () => { const i = Object.assign({}, cur()); if (i[x.dataset.ki]) { delete i[x.dataset.ki]; SFX.undo(); } else { i[x.dataset.ki] = true; SFX.pop(); } write(i); }));
    m.querySelector('#kiAll').onclick = () => { const i = {}; items.forEach((k) => (i[k] = true)); write(i); SFX.play(b.sound); m.close(); };
  }
  // 데이터가 올 때마다(T.render) 칠판 화면도 다시 그린다 · 새로고침 뒤에도 칠판 모드로 돌아온다
  const render0 = T.render;
  T.render = function () {
    render0.apply(T, arguments);
    if (!T.kioskOn && store.get('kiosk', 0) && T.d.boards && T.d.roster && Object.keys(T.d.roster).length) kioskEnter();
    if (T.kioskOn && !kRaf) kRaf = requestAnimationFrame(() => { kRaf = 0; kioskDraw(); });
  };
})();
