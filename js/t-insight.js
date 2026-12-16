/**
 * 우리반 체크보드 — 🫶 살펴볼 친구 · 📊 지난주 한눈에 (2026-12-16, 교사 홈)
 *
 * 이미 쌓여 있는 기록(체크·출결·알림장 퀴즈·감정 출석·칭찬·주간 목표)을 선생님 기기에서 세기만 한다.
 *   - AI·서버를 쓰지 않는다. 새 Firebase 경로도 없다(주간 목표 portal/wgoal 만 s-portal 이 씀).
 *   - **평가 문장을 만들지 않는다** — "사흘째 체크가 없어요"처럼 사실만. 까닭은 선생님이 아이에게 직접 묻는다.
 *   - 홈은 교실 TV 에 비칠 수 있으므로 홈에는 **몇 명인지만** 보이고, 이름·까닭은 눌러야 뜨는 창에만 나온다.
 *   - 학생 화면에는 아무것도 보이지 않는다.
 */
(function () {
  'use strict';
  const P = () => T.d.portal || {};
  const DAYMS = 86400000;
  const sd = (d) => PORTAL.shortDay ? PORTAL.shortDay(d) : d.slice(5);
  /** day 앞의(그날은 빼고) 학교 가는 날 n개 — 최근 것부터 */
  function schoolDaysBefore(day, n, meta) {
    const out = []; let d = day;
    for (let i = 0; i < 40 && out.length < n; i++) { d = PORTAL.addDays(d, -1); if (!offDay(d, { off: (meta || {}).off })) out.push(d); }
    return out;
  }
  /** 그 주(월~금)의 학교 가는 날 */
  function weekDays(mon, meta) {
    return [0, 1, 2, 3, 4].map((i) => PORTAL.addDays(mon, i)).filter((d) => !offDay(d, { off: (meta || {}).off }));
  }
  const boardsArr = () => Object.keys(T.d.boards || {}).map((k) => Object.assign({ bid: k }, T.d.boards[k]));
  const published = (b) => !(b.pubAt && b.pubAt > Date.now());
  const chkOf = (b, sid) => ((T.d.checks || {})[b.bid] || {})[sid];

  /* ---------- 🫶 살펴볼 친구 ---------- */
  /** [{s, why: ['사흘째 체크가 없어요', …]}] — 까닭이 있는 학생만, 까닭 많은 순 */
  function signals() {
    const day = todayStr(), meta = T.d.meta || {}, st = T.students();
    const last3 = schoolDaysBefore(day, 3, meta), last5 = schoolDaysBefore(day, 5, meta), from7 = PORTAL.addDays(day, -7), from14 = PORTAL.addDays(day, -14);
    const bs = boardsArr();
    const hw = bs.filter((b) => !b.daily && b.kind !== 'memo' && published(b) && b.date && b.date >= from7 && b.date < day);
    const memos = bs.filter((b) => b.kind === 'memo' && published(b) && last5.indexOf(memoDay(b)) >= 0);
    const out = [];
    st.forEach((s) => {
      const why = [];
      // ① 사흘 연속: 학교에 왔는데 그날 할 일을 하나도 체크하지 않음
      if (last3.length === 3 && last3.every((d) => { const x = studentDay(T.d.boards, T.d.checks, T.d.days, s.sid, d, T.d.att, T.d.skip); return !x.abs && x.max > 0 && x.got === 0; })) why.push('최근 사흘(' + sd(last3[2]) + '~' + sd(last3[0]) + ') 체크가 하나도 없어요');
      // ② 지난 7일 과제·통신문을 2개 이상 안 냄(그날 결석·해당 없음은 빼고)
      const miss = hw.filter((b) => !isSkip(T.d.skip, b.bid, s.sid) && !absentOn(T.d.att, s.sid, b.date) && (() => { const c = cellScore(b, chkOf(b, s.sid)); return c.max > 0 && c.got < c.max; })());
      if (miss.length >= 2) why.push('지난 7일 과제·통신문 ' + miss.length + '개를 아직 안 냈어요 (' + miss.slice(0, 3).map((b) => b.title).join(', ') + (miss.length > 3 ? ' …' : '') + ')');
      // ③ 알림장 확인 퀴즈를 4번 넘게 도전(읽기가 어려웠을 수 있음) 또는 아직 통과 못 함
      memos.forEach((b) => {
        const t = ((T.d.quizTry || {})[b.bid] || {})[s.sid], c = chkOf(b, s.sid), pass = !!(c && c.d === true);
        if (t && Number(t.n) >= 4) why.push('알림장 퀴즈(' + sd(memoDay(b)) + ')를 ' + t.n + '번 도전했어요' + (pass ? '' : ' · 아직 통과 전'));
      });
      // ④ 감정 출석: 최근 기록 세 번이 모두 화남·슬픔 계열
      const moods = Object.keys(T.d.mood || {}).filter((d) => d >= from14 && d <= day).sort().reverse().map((d) => moodOf(T.d.mood, s.sid, d)).filter(Boolean).slice(0, 3);
      if (moods.length === 3 && moods.every((m) => m.c === 'red' || m.c === 'blue')) why.push('감정 출석: 최근 세 번이 모두 화남·슬픔 쪽이에요');
      // ⑤ 최근 2주 결석 3일 이상
      const abs = Object.keys(T.d.att || {}).filter((d) => d >= from14 && d <= day && absentOn(T.d.att, s.sid, d)).length;
      if (abs >= 3) why.push('최근 2주 동안 결석 ' + abs + '일');
      if (why.length) out.push({ s, why });
    });
    return out.sort((a, b) => b.why.length - a.why.length || a.s.no - b.s.no);
  }

  /* ---------- 📊 지난주 한눈에 ---------- */
  function rateOf(days) {
    let got = 0, max = 0;
    T.students().forEach((s) => days.forEach((d) => { const x = studentDay(T.d.boards, T.d.checks, T.d.days, s.sid, d, T.d.att, T.d.skip); got += x.got; max += x.max; }));
    return max ? Math.round((got / max) * 100) : null;
  }
  function weekSummary(mon) {
    const meta = T.d.meta || {}, st = T.students(), days = weekDays(mon, meta), prev = weekDays(PORTAL.addDays(mon, -7), meta);
    const fri = PORTAL.addDays(mon, 4), a = new Date(mon + 'T00:00:00').getTime(), z = a + 7 * DAYMS;
    // 출결
    let absDays = 0; const absWho = {}, etc = { late: 0, early: 0, out: 0 };
    days.forEach((d) => st.forEach((s) => { const x = attOf(T.d.att, s.sid, d); if (!x) return; if (x.t === 'abs') { absDays++; absWho[s.sid] = (absWho[s.sid] || 0) + 1; } else etc[x.t] = (etc[x.t] || 0) + 1; }));
    // 알림장 퀴즈: 그 주 알림장마다 평균 몇 번째 통과 · 아직 통과 못 한 학생
    const memos = boardsArr().filter((b) => b.kind === 'memo' && published(b) && memoDay(b) >= mon && memoDay(b) <= fri).map((b) => {
      const need = st.filter((s) => !isSkip(T.d.skip, b.bid, s.sid));
      const tries = need.map((s) => { const c = chkOf(b, s.sid); return c && c.d === true && c.n ? Number(c.n) : 0; }).filter(Boolean);
      const not = need.filter((s) => { const c = chkOf(b, s.sid); return !(c && c.d === true); });
      return { b, avg: tries.length ? Math.round((tries.reduce((x, y) => x + y, 0) / tries.length) * 10) / 10 : 0, first: tries.filter((n) => n === 1).length, pass: tries.length, need: need.length, not };
    }).sort((x, y) => y.avg - x.avg);
    // 칭찬: 그 주에 오고 간 편지 · 한 통도 못 받은 학생
    const pr = Object.values(P().praise || {}).filter((p) => p && p.at >= a && p.at < z), got = {};
    pr.forEach((p) => { got[p.to] = 1; });
    const noPraise = st.filter((s) => !got[s.sid]);
    // 주간 목표
    const goals = st.map((s) => ({ s, g: ((P().wgoal || {})[s.sid] || {})[mon] })).filter((x) => x.g && x.g.t);
    // MKL: 그 주에 반이 모은 것(되돌린 줄·상점은 빼고)
    let mkl = 0; const L = (T.d.bank || {}).ledger || {};
    Object.keys(L).forEach((sid) => Object.keys(L[sid] || {}).forEach((id) => { const e = L[sid][id]; if (e && e.amt > 0 && e.app !== 'shop' && !L[sid]['u_' + id] && e.day >= mon && e.day <= PORTAL.addDays(mon, 6)) mkl += e.amt; }));
    return { mon, fri, days, rate: rateOf(days), prevRate: rateOf(prev), absDays, absWho, etc, memos, praise: pr.length, noPraise, goals, mkl, n: st.length };
  }

  /* ---------- 홈 카드 · 창 ---------- */
  const name = (s) => esc(s.no + '번 ' + s.name);
  T.insight = { signals, weekSummary, schoolDaysBefore, weekDays };
  /** 홈에 넣을 두 칸(이름 없이 숫자만 — 교실 TV 에 비쳐도 되게) */
  T.insightHome = () => {
    const st = T.students(); if (!st.length) return '';
    const day = todayStr(), mon = PORTAL.addDays(PORTAL.mondayOf(day), -7), W = weekSummary(mon), sg = signals();
    if (!W.days.length && !sg.length) return '';
    const diff = W.rate != null && W.prevRate != null ? W.rate - W.prevRate : null;
    const hard = W.memos[0] && W.memos[0].avg >= 1.5 ? W.memos[0] : null;
    const bits = [
      W.rate != null ? '<span><b>' + W.rate + '%</b> 체크' + (diff ? ' <em class="' + (diff > 0 ? 'up' : 'down') + '">' + (diff > 0 ? '▲' : '▼') + Math.abs(diff) + '</em>' : '') + '</span>' : '',
      '<span><b>' + Object.keys(W.absWho).length + '명</b> 결석' + (W.absDays ? ' ' + W.absDays + '일' : '') + '</span>',
      '<span><b>' + W.praise + '통</b> 칭찬</span>',
      W.goals.length ? '<span><b>' + W.goals.length + '명</b> 목표</span>' : '',
      '<span><b>' + W.mkl + '</b> MKL</span>'].filter(Boolean).join('');
    return '<div class="h-ins">' +
      (sg.length ? '<button class="h-alert care" data-ins="care"><i>🫶</i><span><b>살펴볼 친구 ' + sg.length + '명</b><small>최근 기록에서 눈에 띄는 점이 있어요 · 눌러서 보기(이름은 창에만 나와요)</small></span><em>›</em></button>' : '') +
      (W.days.length ? '<button class="h-alert week" data-ins="week"><i>📊</i><span><b>지난주 한눈에 <small class="wk-range">' + sd(W.mon) + '~' + sd(W.fri) + '</small></b><span class="wk-bits">' + bits + '</span>' +
        (hard ? '<small>알림장 퀴즈가 가장 어려웠던 날: ' + sd(memoDay(hard.b)) + ' (평균 ' + hard.avg + '번째 통과)</small>' : '') + '</span><em>›</em></button>' : '') +
      '</div>';
  };
  T.insightBind = (el) => {
    el.querySelectorAll('[data-ins]').forEach((b) => (b.onclick = () => (b.dataset.ins === 'care' ? careModal() : weekModal(PORTAL.addDays(PORTAL.mondayOf(todayStr()), -7)))));
  };
  function careModal() {
    const sg = signals();
    T.modal('<h3>🫶 살펴볼 친구 ' + sg.length + '명</h3>' +
      '<p class="small muted">최근 기록에서 센 <b>사실</b>이에요. 까닭은 기록에 없으니 아이에게 살짝 물어봐 주세요. 학생 화면에는 보이지 않아요.</p>' +
      (sg.length ? '<ul class="ins-list">' + sg.map((x) => '<li><b>' + name(x.s) + '</b><ul>' + x.why.map((w) => '<li>' + esc(w) + '</li>').join('') + '</ul></li>').join('') + '</ul>' : '<p class="muted">지금은 눈에 띄는 기록이 없어요.</p>') +
      '<p class="small muted">기준: 사흘 연속 체크 없음 · 지난 7일 과제 2개 이상 미제출 · 알림장 퀴즈 4번 넘게 도전 · 감정 출석 세 번 연속 화남·슬픔 · 2주 결석 3일 이상</p>' +
      '<div class="row end"><button class="btn" data-close>닫기</button></div>', 'wide');
  }
  function weekModal(mon) {
    const W = weekSummary(mon), has = W.days.length > 0;
    const names = (arr) => arr.map((s) => name(s)).join(', ');
    const res = { yes: '😀 해냈어요', half: '🙂 절반쯤', no: '😅 아쉬워요' };
    const m = T.modal('<div class="row between"><h3>📊 ' + sd(W.mon) + '~' + sd(W.fri) + ' 한 주</h3><span class="row"><button class="btn sm" id="wkPrev">◀ 앞 주</button>' + (PORTAL.addDays(mon, 7) < PORTAL.mondayOf(todayStr()) ? '<button class="btn sm" id="wkNext">다음 주 ▶</button>' : '') + '</span></div>' +
      (!has ? '<p class="muted">이 주에는 학교 가는 날이 없었어요.</p>' :
        '<div class="wk-grid">' +
        '<section><h4>✅ 체크</h4><p><b class="big">' + (W.rate == null ? '–' : W.rate + '%') + '</b> ' + (W.prevRate != null && W.rate != null ? '<span class="muted small">앞 주 ' + W.prevRate + '%</span>' : '') + '</p><p class="small muted">학교 온 학생이 채울 칸 가운데 채운 비율 (' + W.days.length + '일)</p></section>' +
        '<section><h4>📋 출결</h4><p>결석 <b>' + Object.keys(W.absWho).length + '명 · ' + W.absDays + '일</b> · 지각 ' + (W.etc.late || 0) + ' · 조퇴 ' + (W.etc.early || 0) + ' · 결과 ' + (W.etc.out || 0) + '</p>' +
          (W.absDays ? '<p class="small">' + T.students().filter((s) => W.absWho[s.sid]).map((s) => name(s) + ' ' + W.absWho[s.sid] + '일').join(', ') + '</p>' : '') + '</section>' +
        '<section><h4>📢 알림장 퀴즈</h4>' + (W.memos.length ? '<ul class="ins-plain">' + W.memos.map((x) => '<li><b>' + sd(memoDay(x.b)) + '</b> ' + esc(x.b.title || '') + ' — 통과 ' + x.pass + '/' + x.need + (x.pass ? ' · 평균 ' + x.avg + '번째 · 한 번에 ' + x.first + '명' : '') + (x.not.length ? '<br><span class="small muted">아직: ' + names(x.not) + '</span>' : '') + '</li>').join('') + '</ul>' : '<p class="muted small">이 주에 올린 알림장이 없어요.</p>') + '</section>' +
        '<section><h4>💌 칭찬</h4><p>오고 간 편지 <b>' + W.praise + '통</b></p>' + (W.noPraise.length && W.praise ? '<p class="small">이 주에 못 받은 친구 ' + W.noPraise.length + '명: <span class="muted">' + names(W.noPraise) + '</span></p>' : '') + '</section>' +
        '<section><h4>🎯 주간 목표</h4>' + (W.goals.length ? '<ul class="ins-plain">' + W.goals.map((x) => '<li><b>' + name(x.s) + '</b> ' + esc(x.g.t) + (x.g.done ? ' → ' + (res[x.g.done] || '') + (x.g.memo ? ' <span class="muted">“' + esc(x.g.memo) + '”</span>' : '') : ' <span class="muted small">(되돌아보기 전)</span>') + '</li>').join('') + '</ul>' : '<p class="muted small">이 주에 목표를 세운 학생이 없어요. (학생 화면 📒 내 기록 → 🎯 이번 주 목표)</p>') + '</section>' +
        '<section><h4>💰 MKL</h4><p>반이 모은 MKL <b>' + W.mkl + '</b></p></section>' +
        '</div>') +
      '<p class="small muted">숫자와 기록만 모은 것이에요(평가 문장 없음). 학생 화면에는 보이지 않아요.</p>' +
      '<div class="row end"><button class="btn" data-close>닫기</button></div>', 'wide');
    const go = (n) => { m.close(); weekModal(PORTAL.addDays(mon, n)); };
    const q = (id) => m.querySelector('#' + id);
    if (q('wkPrev')) q('wkPrev').onclick = () => go(-7);
    if (q('wkNext')) q('wkNext').onclick = () => go(7);
  }
  T.insightWeek = weekModal; T.insightCare = careModal;
})();
