/**
 * 교사 화면 ② 점수 (매일 발표)
 *   - [하루] 고른 날짜의 모둠 점수 = 체크 점수(만점 10점: 모둠원이 그날 채운 칸 비율 × 10) + 선생님 보너스
 *       · 🤒 📋 출석부에서 결석한 학생은 그날 채울 칸에서 빠진다(결석자가 있는 모둠도 불리하지 않게) — 지각·조퇴·결과는 그대로
 *       · 그날 보드 = 검사 날짜가 그날인 보드 + 그날 기록이 있는 매일 보드(우유·잔반)
 *       · 🎁 보너스: 모둠 또는 학생에게 정리정돈·착한 일·발표 참여 등 +점 (학생 보너스는 그 학생 모둠에 더함)
 *       · [📣 학생에게 발표] → pub/{날짜}에 그 순간 점수를 올림 (학생 화면 🏆 우리 모둠)
 *       · [🖥 큰 화면 발표] → 꼴찌부터 한 모둠씩 두구두구
 *   - [누적] 그 달 하루 점수의 합 → [📣 누적 발표] pub/{YYYY-MM}
 *   - [📥 CSV] 학생×보드 체크표 + 날짜별 모둠 점수
 *   - 📚 지난 점수 기록(scoreArc/{날짜}, 교사만): 교사 화면이 열려 있을 때 점수가 있는 날(오늘까지)을 저절로 찍어 둔다.
 *       점수가 바뀌면 기록도 따라 바뀌지만, 보드·기록이 지워져(새 학년 초기화 등) 점수가 사라진 날은 기록을 지우지 않는다.
 *       → 머리 줄 드롭다운에서 날짜를 고르면 그날 기록(읽기 전용)을 본다.
 * 학생은 남의 체크를 못 읽으므로, 점수는 이 화면(교사 기기)이 계산해서 pub에 올려야만 학생이 본다.
 */
(function () {
  'use strict';
  // 이 화면 안에서 먼저 찾는 $ (2026-12-12): 같은 id(add·cp·csv·pw…)가 다른 메뉴 화면에도 있어서, 문서 전체에서 찾으면 먼저 그려진 남의 단추에 동작이 붙었다(상점 [＋ 품목 추가]가 안 눌림)
  const $ = (id) => { const pg = document.getElementById('p-score'); return (pg && pg.querySelector('[id="' + id + '"]')) || document.getElementById(id); };
  let view = 'day', day = todayStr(), arcDay = '';
  const REASONS = [['🧹', '정리정돈'], ['😇', '착한 일'], ['🙋', '발표 참여'], ['🤝', '협동'], ['🧘', '바른 자세'], ['📚', '독서']];
  const medal = (r) => (r <= 3 ? ['🥇', '🥈', '🥉'][r - 1] : r + '등');
  const bonusTxt = (x) => (x.s ? T.name(x.s) + ' ' : '') + x.why + ' ' + (x.pts > 0 ? '+' : '') + x.pts;
  /** 학생에게 보낼 모양 (이름·점수·보너스 이유만) */
  const pubRows = (rows) => rows.map((r) => {
    const o = { gid: r.gid, name: r.name, total: r.total, rank: r.rank, members: r.members };
    if (r.check != null) o.check = r.check;
    if (r.bonusPts) o.bonusPts = r.bonusPts;
    if (r.bonus && r.bonus.length) o.bonus = r.bonus.map(bonusTxt);
    if (r.days != null) o.days = r.days;
    if (r.abs) o.abs = r.abs;   // 🤒 결석한 모둠원 수만 (누가·왜는 학생에게 보내지 않음)
    return o;
  });
  const same = (a, b) => JSON.stringify(arr(a).map((r) => [r.gid, r.total])) === JSON.stringify(arr(b).map((r) => [r.gid, r.total]));

  T.pages.score = {
    render(el) {
      const M = day.slice(0, 7), groups = T.groups(M);
      const head = '<div class="row"><h2 class="grow">🏆 점수</h2>' +
        '<div class="seg"><button data-v="day" class="' + (view === 'day' ? 'on' : '') + '">📅 하루</button><button data-v="month" class="' + (view === 'month' ? 'on' : '') + '">🗓️ ' + esc(monthLabel(M).replace(/^\d+년 /, '')) + ' 누적</button></div>' +
        '<input type="date" id="sday" value="' + day + '">' + arcSelect() + '</div>';
      if (view === 'arc' && arc()[arcDay]) return arcView(el, head);
      if (view === 'arc') view = 'day';
      if (!Object.keys(groups).length) {
        el.innerHTML = '<div class="card">' + head + '<div class="empty"><b>🧩</b>' + esc(monthLabel(M)) + ' 모둠이 아직 없어요.<br><b>명단·모둠</b>에서 모둠을 정하거나, <b>자리 배치</b>에서 자리로 모둠을 만들 수 있어요.<br><br>' +
          '<button class="btn primary" id="goR">모둠 정하러 가기</button></div></div>';
        wireHead(); $('goR').onclick = () => T.go('roster'); return;
      }
      if (view === 'month') return monthView(el, head, groups, M);

      const bonusDay = (T.d.bonus || {})[day] || {};
      const rows = dayScores(T.d.boards, T.d.checks, T.d.days, groups, T.d.roster, bonusDay, day, T.d.att, T.d.skip);
      const bids = dayBoards(T.d.boards, T.d.days, day);
      const pub = (T.d.pub || {})[day];
      const changed = pub && !same(pub.rows, rows);
      const isToday = day === todayStr();
      el.innerHTML = '<div class="card">' + head +
        '<p class="muted small">' + esc(day) + (isToday ? ' (오늘)' : '') + ' · 체크 점수 만점 10점 + 선생님 보너스 · 📋 출석부의 결석 학생·🙅 해당 없는 학생은 빼고 계산</p>' +
        // 🏆 이날 보드: 누르면 모둠 점수에 넣기/빼기 (보드의 noScore — 체크·MKL 은 그대로)
        '<div class="row score-bds"><span class="small muted">🏆 모둠 점수에 넣을 보드 (눌러서 넣기·빼기):</span>' +
        (bids.length ? bids.map((b) => { const x = T.d.boards[b]; return '<button class="chip sb' + (x.noScore ? ' off' : ' on') + '" data-sb="' + b + '" title="' + (x.noScore ? '지금은 모둠 점수에서 빠져 있어요' : '모둠 점수에 들어가요') + '">' + (x.noScore ? '⬜ ' : '✅ ') + esc(x.emoji || '') + ' ' + esc(x.title) + '</button>'; }).join(' ') : '<span class="small muted">없음 (보드의 검사 날짜가 이날이어야 들어가요)</span>') + '</div>' +
        '<div class="row tools noprint">' +
        '<button class="btn warn" id="bon">🎁 보너스 주기</button>' +
        (pub ? (changed ? '<button class="btn primary" id="pubB">🔄 바뀐 점수로 다시 발표</button>' : '<span class="chip ok">📣 학생에게 발표됨</span>') + '<button class="btn sm" id="hide">발표 취소</button>'
          : '<button class="btn primary" id="pubB">📣 학생에게 발표</button>') +
        '<button class="btn" id="show">🖥 큰 화면 발표</button><span class="grow"></span><button class="btn ghost sm" id="csv">📥 CSV</button></div>' +
        (changed ? '<p class="small warn-text">발표한 뒤 점수가 바뀌었어요. 학생 화면은 아직 예전 점수예요.</p>' : '') +
        '<div class="score-list">' + rows.map((r) => {
          const mem = Object.keys((groups[r.gid] || {}).members || {}).filter((s) => T.d.roster[s] && T.d.roster[s].active !== false)
            .sort((a, b) => T.d.roster[a].no - T.d.roster[b].no);
          return '<div class="score-row"><span class="rk">' + medal(r.rank) + '</span>' +
            '<div class="grow"><div class="row"><b class="gname">' + esc(r.name) + '</b><span class="muted small">체크 ' + r.got + '/' + r.max + '칸 → <b>' + r.check + '점</b>' + (r.abs ? ' · 🤒 결석 ' + r.abs + '명 빼고 계산' : '') + (r.bonusPts ? ' · 보너스 <b>' + (r.bonusPts > 0 ? '+' : '') + r.bonusPts + '</b>' : '') + '</span>' +
            '<button class="btn sm ghost noprint" data-bg="' + r.gid + '">🎁 +</button></div>' +
            '<div class="bar"><i style="width:' + (r.max ? r.got / r.max * 100 : 0) + '%"></i></div>' +
            '<div class="mem">' + mem.map((s) => { const c = studentDay(T.d.boards, T.d.checks, T.d.days, s, day, T.d.att, T.d.skip); const p = c.max ? Math.round(c.got / c.max * 100) : null;
              if (c.abs) return '<span class="chip abs" title="' + esc(attLabel(attOf(T.d.att, s, day))) + ' — 이날 점수 계산에서 빠져요">🤒 ' + esc(T.name(s)) + ' 결석</span>';
              return '<span class="chip ' + (p === 100 ? 'ok' : p != null && p < 50 ? 'bad' : '') + '">' + esc(T.name(s)) + (p == null ? '' : ' ' + p + '%') + '</span>'; }).join('') + '</div>' +
            (r.bonus.length ? '<div class="mem bon">' + r.bonus.map((x) => '<span class="chip warn">' + esc(bonusTxt(x)) + '<button class="x noprint" data-del="' + x.id + '" title="지우기">✕</button></span>').join('') + '</div>' : '') +
            '</div><b class="rate">' + r.total + '<small>점</small></b></div>';
        }).join('') + '</div></div>';

      wireHead();
      el.querySelectorAll('[data-sb]').forEach((x) => {
        x.onclick = () => { const b = T.d.boards[x.dataset.sb]; if (!b) return;
          T.upd('', { ['boards/' + x.dataset.sb + '/noScore']: b.noScore ? null : true }, b.noScore ? '"' + b.title + '" 를 모둠 점수에 넣었어요.' : '"' + b.title + '" 를 모둠 점수에서 뺐어요. (체크·MKL 은 그대로)'); };
      });
      $('bon').onclick = () => bonusModal(null);
      el.querySelectorAll('[data-bg]').forEach((b) => { b.onclick = () => bonusModal(b.dataset.bg); });
      el.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => T.save('bonus/' + day + '/' + b.dataset.del, null, '보너스를 지웠어요.'); });
      const publish = () => T.save('pub/' + day, { at: Date.now(), kind: 'day', rows: pubRows(rows) }, '학생 화면에 발표했어요! (🏆 우리 모둠)');
      if ($('pubB')) $('pubB').onclick = publish;
      if ($('hide')) $('hide').onclick = () => T.save('pub/' + day, null, '발표를 취소했어요.');
      $('show').onclick = () => stage(rows, esc(Number(day.slice(5, 7)) + '월 ' + Number(day.slice(8)) + '일'), !pub, publish);
      $('csv').onclick = () => exportCSV(M);
    }
  };

  function wireHead() {
    document.querySelectorAll('#p-score .seg button').forEach((b) => { b.onclick = () => { view = b.dataset.v; T.render(); }; });
    $('sday').onchange = () => { day = $('sday').value || todayStr(); if (view === 'arc') view = 'day'; T.render(); };
    if ($('sarc')) $('sarc').onchange = () => { const v = $('sarc').value; if (!v) return; arcDay = v; view = 'arc'; T.render(); };
  }

  /* ---------- 📚 지난 점수 기록 ---------- */
  const arc = () => T.d.scoreArc || {};
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const dLabel = (d) => Number(d.slice(5, 7)) + '/' + Number(d.slice(8)) + '(' + WD[new Date(d + 'T00:00:00').getDay()] + ')';
  /** 기록에 남길 모양: 발표 모양 + 채운 칸 수 */
  const arcRows = (rows) => pubRows(rows).map((o, i) => Object.assign(o, { got: rows[i].got, max: rows[i].max }));

  /** 드롭다운: 해마다 묶고 최신 날짜가 위로. 이름표에 그날 1등 */
  function arcSelect() {
    const A = arc(), ds = Object.keys(A).sort().reverse();
    if (!ds.length) return '';
    const byY = {};
    ds.forEach((d) => { (byY[d.slice(0, 4)] = byY[d.slice(0, 4)] || []).push(d); });
    return '<select id="sarc" class="sarc" title="지난 점수 기록"><option value="">📚 지난 점수 (' + ds.length + '일)</option>' +
      Object.keys(byY).sort().reverse().map((y) => '<optgroup label="' + y + '년">' + byY[y].map((d) => {
        const top = arr(A[d].rows).filter((r) => r.rank === 1).map((r) => r.name).join('·');
        return '<option value="' + d + '"' + (view === 'arc' && arcDay === d ? ' selected' : '') + '>' + esc(dLabel(d) + (top ? ' · 🥇 ' + top : '')) + '</option>';
      }).join('') + '</optgroup>').join('') + '</select>';
  }

  /** 기록 한 날 보기 (읽기 전용) */
  function arcView(el, head) {
    const a = arc()[arcDay], rows = arr(a.rows);
    const live = !!Object.keys(T.groups(arcDay.slice(0, 7))).length && scoreDays(T.d.boards, T.d.days, T.d.bonus, arcDay.slice(0, 7)).indexOf(arcDay) >= 0;
    el.innerHTML = '<div class="card">' + head +
      '<p class="muted small">📚 <b>' + esc(arcDay.slice(0, 4) + '년 ' + dLabel(arcDay)) + '</b> 점수 기록 · ' + (a.pub ? '📣 학생에게 발표한 날 · ' : '') +
      '마지막으로 맞춘 때 ' + esc(new Date(a.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })) + '</p>' +
      '<div class="row tools noprint">' + (live ? '<button class="btn" id="goLive">📅 이날 점수 화면으로 (보너스 고치기)</button>' : '<span class="chip">기록만 남은 날 (보드·체크 기록은 지워졌어요)</span>') +
      '<button class="btn" id="showA">🖥 큰 화면으로 다시 보기</button><span class="grow"></span><button class="btn ghost sm" id="back">닫기</button></div>' +
      '<div class="score-list">' + rows.map((r) => '<div class="score-row"><span class="rk">' + medal(r.rank) + '</span>' +
        '<div class="grow"><div class="row"><b class="gname">' + esc(r.name) + '</b><span class="muted small">' +
        (r.max != null ? '체크 ' + r.got + '/' + r.max + '칸 → ' : '체크 ') + '<b>' + (r.check || 0) + '점</b>' + (r.abs ? ' · 🤒 결석 ' + r.abs + '명' : '') + (r.bonusPts ? ' · 보너스 <b>' + (r.bonusPts > 0 ? '+' : '') + r.bonusPts + '</b>' : '') + '</span></div>' +
        (r.max ? '<div class="bar"><i style="width:' + (r.got / r.max * 100) + '%"></i></div>' : '') +
        '<div class="mem">' + arr(r.members).map((n) => '<span class="chip">' + esc(n) + '</span>').join('') + '</div>' +
        (arr(r.bonus).length ? '<div class="mem bon">' + arr(r.bonus).map((x) => '<span class="chip warn">' + esc(x) + '</span>').join('') + '</div>' : '') +
        '</div><b class="rate">' + r.total + '<small>점</small></b></div>').join('') + '</div></div>';
    wireHead();
    $('back').onclick = () => { view = 'day'; T.render(); };
    if ($('goLive')) $('goLive').onclick = () => { day = arcDay; view = 'day'; T.render(); };
    $('showA').onclick = () => stage(rows.map((r) => Object.assign({}, r, { members: arr(r.members), bonus: [] })), esc(dLabel(arcDay)), false, null);
  }

  /**
   * 점수 기록 맞추기: 점수가 있는 날(오늘까지) 중 기록이 없거나 달라진 날만 한 번에 올린다.
   * 여러 듣기가 연달아 오므로 1초 모았다가 한 번. 규칙이 옛것(scoreArc 막힘)이면 조용히 쉰다.
   */
  let arcT = 0, arcBusy = false;
  // Firebase 는 빈 배열·빈 칸을 저장하지 않는다 → 비교할 때도 빼야 '같은 기록'을 계속 다시 쓰지 않는다(다시 그리기가 이어져 드롭다운이 닫혔음)
  const canon = (x) => JSON.stringify(x, (k, v) => (Array.isArray(v) && !v.length) || v === '' || v == null ? undefined : (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((n) => /^\d+$/.test(n)) && Object.keys(v).length ? arr(v) : v));
  T.arcSync = () => { clearTimeout(arcT); arcT = setTimeout(arcRun, 1000); };
  function arcRun() {
    if (arcBusy || T.arcDenied || !T.d.att || !T.d.skip || !T.d.scoreArc || !T.d.boards || !T.d.bonus || !T.d.days || !T.d.checks || !T.d.months || !T.d.roster) return;
    const today = todayStr(), A = arc(), up = {}, ms = {};
    Object.keys(T.d.bonus).forEach((d) => { ms[d.slice(0, 7)] = 1; });
    Object.keys(T.d.boards).forEach((b) => { const B = T.d.boards[b] || {}; if (B.date) ms[String(B.date).slice(0, 7)] = 1; if (B.month) ms[B.month] = 1; });
    Object.keys(T.d.days).forEach((b) => Object.keys(T.d.days[b] || {}).forEach((d) => { ms[d.slice(0, 7)] = 1; }));
    Object.keys(ms).filter((M) => /^\d{4}-\d{2}$/.test(M)).forEach((M) => {
      const groups = T.groups(M); if (!Object.keys(groups).length) return;
      scoreDays(T.d.boards, T.d.days, T.d.bonus, M).filter((d) => d <= today).forEach((d) => {
        const rows = dayScores(T.d.boards, T.d.checks, T.d.days, groups, T.d.roster, T.d.bonus[d], d, T.d.att, T.d.skip);
        if (!rows.length) return;
        const v = { rows: arcRows(rows) }, pub = (T.d.pub || {})[d];
        if (pub) v.pub = true;
        const old = A[d] || {};
        if (canon(arr(old.rows)) === canon(v.rows) && !!old.pub === !!v.pub) return;
        up['scoreArc/' + d] = Object.assign(v, { at: Date.now() });
      });
    });
    if (!Object.keys(up).length) return;
    arcBusy = true;
    T.FB.update('', up).catch(() => {}).then(() => { arcBusy = false; });
  }

  function monthView(el, head, groups, M) {
    const r = monthScores(T.d.boards, T.d.checks, T.d.days, groups, T.d.roster, T.d.bonus, M, T.d.att, T.d.skip);
    const pub = (T.d.pub || {})[M];
    const changed = pub && !same(pub.rows, r.rows);
    el.innerHTML = '<div class="card">' + head +
      '<p class="muted small">' + esc(monthLabel(M)) + ' 하루 점수의 합 · 점수가 있는 날 ' + r.days.length + '일</p>' +
      '<div class="row tools noprint">' +
      (pub ? (changed ? '<button class="btn primary" id="pubM">🔄 바뀐 누적 다시 발표</button>' : '<span class="chip ok">📣 누적 발표됨</span>') + '<button class="btn sm" id="hideM">발표 취소</button>'
        : '<button class="btn primary" id="pubM">📣 누적 점수 학생에게 발표</button>') +
      '<button class="btn" id="showM">🖥 큰 화면 발표</button><span class="grow"></span><button class="btn ghost sm" id="csv">📥 CSV</button></div>' +
      '<div class="score-list">' + r.rows.map((x) => '<div class="score-row"><span class="rk">' + medal(x.rank) + '</span><div class="grow"><b class="gname">' + esc(x.name) + '</b>' +
        '<p class="muted small" style="margin:4px 0 0">체크 ' + x.check + '점 + 보너스 ' + x.bonusPts + '점 · ' + x.days + '일</p></div><b class="rate">' + x.total + '<small>점</small></b></div>').join('') + '</div>' +
      (r.days.length ? '<h3 class="sub">날짜별</h3><div class="row">' + r.days.map((d) => '<button class="tab' + ((T.d.pub || {})[d] ? ' done' : '') + '" data-d="' + d + '">' + esc(d.slice(5).replace('-', '/')) + '</button>').join('') + '</div><p class="small muted">✓ = 학생에게 발표한 날 · 누르면 그날 점수로 가요</p>' : '') +
      '</div>';
    wireHead();
    el.querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => { day = b.dataset.d; view = 'day'; T.render(); }; });
    const publish = () => T.save('pub/' + M, { at: Date.now(), kind: 'month', rows: pubRows(r.rows) }, monthLabel(M) + ' 누적 점수를 발표했어요!');
    if ($('pubM')) $('pubM').onclick = publish;
    if ($('hideM')) $('hideM').onclick = () => T.save('pub/' + M, null, '누적 발표를 취소했어요.');
    $('showM').onclick = () => stage(r.rows, esc(monthLabel(M)) + ' 누적', !pub, publish);
    $('csv').onclick = () => exportCSV(M);
  }

  /* ---------- 보너스 주기 ---------- */
  function bonusModal(gid) {
    const M = day.slice(0, 7), groups = T.groups(M);
    const gids = Object.keys(groups).sort((a, b) => (+a.slice(1) || 0) - (+b.slice(1) || 0));
    let tgt = gid ? { g: gid } : null, why = '', pts = 1;
    const st = T.students();
    const m = T.modal('<h3>🎁 보너스 주기 <small class="muted">' + esc(day) + '</small></h3>' +
      '<div class="field"><span>누구에게? (모둠 전체 또는 학생 — 학생 보너스는 그 학생 모둠 점수에 더해져요)</span>' +
      '<div class="row tg">' + gids.map((g) => '<button class="btn sm" data-g="' + g + '">🧩 ' + esc(groups[g].name || g) + '</button>').join('') + '</div>' +
      '<div class="row tg" style="margin-top:6px">' + st.map((s) => '<button class="btn sm ghost" data-s="' + s.sid + '">' + s.no + ' ' + esc(s.name) + '</button>').join('') + '</div></div>' +
      '<div class="field"><span>이유</span><div class="row rs">' + REASONS.map(([e, t]) => '<button class="btn sm" data-w="' + e + ' ' + t + '">' + e + ' ' + t + '</button>').join('') +
      '<input id="wc" maxlength="16" placeholder="직접 쓰기" style="width:140px"></div></div>' +
      '<div class="field"><span>점수</span><div class="seg" id="pt">' + [-1, 1, 2, 3, 5].map((n) => '<button data-p="' + n + '">' + (n > 0 ? '+' : '') + n + '</button>').join('') + '</div></div>' +
      '<div class="row end"><button class="btn ghost" data-close>닫기</button><button class="btn warn" id="ok">주기</button></div>', 'wide');
    const draw = () => {
      m.querySelectorAll('[data-g]').forEach((b) => b.classList.toggle('on', !!tgt && tgt.g === b.dataset.g));
      m.querySelectorAll('[data-s]').forEach((b) => b.classList.toggle('on', !!tgt && tgt.s === b.dataset.s));
      m.querySelectorAll('[data-w]').forEach((b) => b.classList.toggle('on', b.dataset.w === why));
      m.querySelectorAll('#pt button').forEach((b) => b.classList.toggle('on', +b.dataset.p === pts));
    };
    m.querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => { tgt = { g: b.dataset.g }; draw(); }; });
    m.querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => { tgt = { s: b.dataset.s }; draw(); }; });
    m.querySelectorAll('[data-w]').forEach((b) => { b.onclick = () => { why = b.dataset.w; m.querySelector('#wc').value = ''; draw(); }; });
    m.querySelector('#wc').oninput = (e) => { why = e.target.value.trim(); draw(); };
    m.querySelectorAll('#pt button').forEach((b) => { b.onclick = () => { pts = +b.dataset.p; draw(); }; });
    draw();
    m.querySelector('#ok').onclick = async () => {
      if (!tgt) return toast('모둠이나 학생을 골라 주세요.');
      if (!why) return toast('이유를 골라 주세요.');
      if (tgt.s && !gids.some((g) => ((groups[g] || {}).members || {})[tgt.s])) return toast(T.name(tgt.s) + ' 학생은 이 달 모둠이 없어서 점수에 안 들어가요. 모둠을 먼저 정해 주세요.');
      const v = Object.assign({ pts, why: why.slice(0, 20), at: Date.now() }, tgt);
      await T.save('bonus/' + day + '/x' + Date.now().toString(36), v, (tgt.g ? (groups[tgt.g].name || '') : T.name(tgt.s)) + ' ' + why + ' ' + (pts > 0 ? '+' : '') + pts + '점!');
      SFX.play(pts > 0 ? 'fanfare' : 'none'); if (pts < 0) SFX.undo();
      tgt = gid ? { g: gid } : null; draw();   // 창은 열어 둔다 (여러 명에게 연달아 줄 수 있게)
    };
  }

  /** 큰 화면 발표: 꼴찌부터 한 모둠씩 */
  function stage(rows, label, canPub, publish) {
    const order = rows.slice().reverse();
    let shown = 0;
    const m = T.modal('<div class="stage"><h2 class="jua">🏆 ' + label + ' 모둠 점수</h2><div class="stage-list" id="sl"></div>' +
      '<div class="row end"><button class="btn ghost" data-close>닫기</button>' + (canPub ? '<button class="btn" id="sp">📣 학생에게도 발표</button>' : '') +
      '<button class="btn primary big" id="nx">두구두구… ▶</button></div></div>', 'wide stage-modal');
    const draw = () => {
      m.querySelector('#sl').innerHTML = rows.map((r) => {
        const on = order.indexOf(r) < shown;
        return '<div class="st-row' + (on ? ' on pop' : '') + '"><span class="rk">' + (on ? medal(r.rank) : '?') + '</span>' +
          '<div class="grow"><b>' + (on ? esc(r.name) : '…') + '</b>' + (on ? '<div class="mem small">' + r.members.map(esc).join(' · ') + '</div>' +
          (r.bonus && r.bonus.length ? '<div class="mem small">🎁 ' + r.bonus.map((x) => esc(bonusTxt(x))).join(' · ') + '</div>' : '') : '') + '</div>' +
          '<b class="rate">' + (on ? r.total + '점' : '') + '</b></div>';
      }).join('');
      const nx = m.querySelector('#nx');
      nx.textContent = shown >= order.length ? '🎉 끝!' : shown === order.length - 1 ? '1등 공개! ▶' : '두구두구… ▶';
      nx.disabled = shown >= order.length;
    };
    m.querySelector('#nx').onclick = () => {
      SFX.drum(); m.querySelector('#nx').disabled = true;
      setTimeout(() => { shown++; draw(); if (shown === order.length) { SFX.fanfare(); FX.confetti(180); } else SFX.ding(); }, 950);
    };
    if (m.querySelector('#sp')) m.querySelector('#sp').onclick = () => { publish(); m.querySelector('#sp').remove(); };
    draw();
  }

  /** 그 달 체크표 + 날짜별 모둠 점수를 CSV로 (엑셀에서 열림) */
  function exportCSV(M) {
    const all = Object.keys(T.d.boards || {}).map((k) => Object.assign({ bid: k }, T.d.boards[k]));
    const cols = [];   // {head, get(sid)}
    all.filter((b) => !b.daily && b.month === M).sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach((b) => {
      const c = (sid) => ((T.d.checks || {})[b.bid] || {})[sid] || {};
      const it = boardItems(b);
      if (it) it.forEach((k) => cols.push({ head: b.date + ' ' + b.title + ' - ' + b.items[k], get: (sid) => ((c(sid).i || {})[k] ? 'O' : '') }));
      else cols.push({ head: b.date + ' ' + b.title, get: (sid) => (c(sid).d ? 'O' : '') });
      if (b.proof && b.proof !== 'none') cols.push({ head: b.title + ' 증빙', get: (sid) => { const p = ((T.d.proofs || {})[b.bid] || {})[sid]; return p ? [p.img ? '사진' : '', p.url || '', p.memo || ''].filter(Boolean).join(' / ') : ''; } });
    });
    all.filter((b) => b.daily).forEach((b) => {
      Object.keys(((T.d.days || {})[b.bid]) || {}).filter((d) => d.slice(0, 7) === M).sort().forEach((d) => {
        cols.push({ head: d + ' ' + b.title, get: (sid) => ((((T.d.days[b.bid] || {})[d] || {})[sid] || {}).d ? 'O' : '') });
      });
    });
    const groups = T.groups(M); const gOf = {};
    Object.keys(groups).forEach((g) => Object.keys(groups[g].members || {}).forEach((s) => { gOf[s] = groups[g].name || g; }));
    const rows = [['번호', '이름', '모둠'].concat(cols.map((c) => c.head), ['달성률(%)'])];
    T.students().forEach((s) => {
      const r = studentRate(T.d.boards, T.d.checks, T.d.days, s.sid, M, T.d.skip);
      rows.push([s.no, s.name, gOf[s.sid] || ''].concat(cols.map((c) => c.get(s.sid)), [r == null ? '' : r]));
    });
    // 아래에 날짜별 모둠 점수
    rows.push([]); rows.push(['날짜', '모둠', '체크 점수', '보너스', '합계', '결석(명)', '보너스 내역']);
    scoreDays(T.d.boards, T.d.days, T.d.bonus, M).forEach((d) => {
      dayScores(T.d.boards, T.d.checks, T.d.days, groups, T.d.roster, (T.d.bonus || {})[d], d, T.d.att, T.d.skip).forEach((x) =>
        rows.push([d, x.name, x.check, x.bonusPts, x.total, x.abs || '', x.bonus.map(bonusTxt).join(' / ')]));
    });
    download((T.d.meta.name || '체크보드') + '_' + M + '.csv', toCSV(rows), 'text/csv;charset=utf-8');
  }
  T.exportCSV = exportCSV;
})();
