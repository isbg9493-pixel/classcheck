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
      // ④ 감정 출석: 최근 기록 세 번이 모두 화남·슬픔 계열 (이유가 요일·졸림·숙제처럼 날마다 있는 일인 기록이 두 번 이상이면 빼고)
      const moods = Object.keys(T.d.mood || {}).filter((d) => d >= from14 && d <= day).sort().reverse().map((d) => moodOf(T.d.mood, s.sid, d)).filter(Boolean).slice(0, 3);
      if (moods.length === 3 && moods.every((m) => m.c === 'red' || m.c === 'blue') && moods.filter((m) => moodWhy(m) !== 'light').length >= 2) why.push('감정 출석: 최근 세 번이 모두 화남·슬픔 쪽이에요');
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
      (sg.length ? '<ul class="ins-list">' + sg.map((x) => '<li><b>' + name(x.s) + '</b> <button class="btn sm ghost" data-rp="' + x.s.sid + '">📄 한 장 요약</button><ul>' + x.why.map((w) => '<li>' + esc(w) + '</li>').join('') + '</ul></li>').join('') + '</ul>' : '<p class="muted">지금은 눈에 띄는 기록이 없어요.</p>') +
      '<p class="small muted">기준: 사흘 연속 체크 없음 · 지난 7일 과제 2개 이상 미제출 · 알림장 퀴즈 4번 넘게 도전 · 감정 출석 세 번 연속 화남·슬픔(요일·졸림·숙제 같은 까닭은 빼고) · 2주 결석 3일 이상</p>' +
      '<div class="row end"><button class="btn" data-close>닫기</button></div>', 'wide')
      .querySelectorAll('[data-rp]').forEach((b) => (b.onclick = () => T.studentReport(b.dataset.rp)));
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
  /** 🫶 우리 반 살펴보기 화면(2026-12-18, 🏫 학급 운영 메뉴): 살펴볼 친구·지난주 한눈에 두 줄 — 화면에는 수만, 이름은 눌러야 뜨는 창에(교실 TV 대비) */
  T.insightSec = (el) => {
    const h = T.insightHome();
    el.innerHTML = '<div class="row"><h3 class="grow">🫶 우리 반 살펴보기</h3></div>' +
      '<p class="muted small">이미 있는 기록을 선생님 기기에서 세어 보여 줘요. 이름과 까닭은 줄을 눌러야 창에 떠요.</p>' +
      (h || '<p class="muted">아직 모인 기록이 없어요. 체크·출석 기록이 쌓이면 여기에 보여요.</p>');
    T.insightBind(el);
  };
  T.insightCount = () => { try { return T.students().length ? signals().length : 0; } catch (e) { return 0; } };

  /* ---------- 📄 학생 한 장 요약 (2026-12-16) ----------
     상담·생활기록부 자료를 볼 때 한 학생의 기록을 한 장에: 출결 · 달마다 체크율 · 알림장 퀴즈 · 감정 출석 · 칭찬 · 1인 1역 · 주간 목표 · MKL(앱마다).
     다른 앱(글쓰기·몽몽섬·골든벨·팀게임)의 활동은 그 앱이 체크보드 장부(bank/ledger)에 남긴 적립 줄로 '몇 번 했는지'만 센다 —
     글 내용·정답률 같은 속 자료는 그 앱의 선생님 화면에 있다(아래 링크). **숫자와 원문만, 평가 문장은 만들지 않는다.** 선생님 기기에서만 만든다. */
  const MC = { red: '😠 화남', yellow: '😆 신남', blue: '😢 슬픔', green: '😌 평온' };
  const AT = { abs: '결석', late: '지각', early: '조퇴', out: '결과' }, AR = { sick: '질병', unexc: '미인정', etc: '기타', ok: '출석인정' };
  const W_REF = { mood: '마음 기록', vocab: '오늘의 어휘', reading: '오늘의 독해', writing: '글 제출' };
  function reportData(sid) {
    const day = todayStr(), meta = T.d.meta || {}, s = T.students().find((x) => x.sid === sid) || Object.assign({ sid }, (T.d.roster || {})[sid]);
    // 출결
    const att = {}; let attN = 0;
    Object.keys(T.d.att || {}).sort().forEach((d) => { const x = attOf(T.d.att, sid, d); if (!x) return; const k = AR[x.r] + AT[x.t]; att[k] = (att[k] || 0) + 1; attN++; });
    // 달마다 체크율: 기록이 있는 첫날부터 오늘까지 학교 가는 날
    const dates = Object.keys(T.d.att || {}).concat(boardsArr().map((b) => b.date).filter(Boolean));
    Object.values(T.d.days || {}).forEach((o) => Object.keys(o || {}).forEach((d) => dates.push(d)));
    const first = dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= day).sort()[0] || day, months = {};
    for (let d = first, i = 0; d <= day && i < 400; d = PORTAL.addDays(d, 1), i++) {
      if (offDay(d, { off: meta.off })) continue;
      const x = studentDay(T.d.boards, T.d.checks, T.d.days, sid, d, T.d.att, T.d.skip); if (!x.max) continue;
      const m = months[d.slice(0, 7)] || (months[d.slice(0, 7)] = { got: 0, max: 0, days: 0 }); m.got += x.got; m.max += x.max; m.days++;
    }
    // 알림장 퀴즈
    const memos = boardsArr().filter((b) => b.kind === 'memo' && published(b) && !isSkip(T.d.skip, b.bid, sid));
    const tries = memos.map((b) => { const c = chkOf(b, sid); return c && c.d === true ? Number(c.n) || 0 : -1; });
    const passed = tries.filter((n) => n >= 0), counted = tries.filter((n) => n > 0);
    // 감정 출석
    const mood = {}; let moodN = 0;
    Object.keys(T.d.mood || {}).forEach((d) => { const m = moodOf(T.d.mood, sid, d); if (m) { mood[m.c] = (mood[m.c] || 0) + 1; moodN++; } });
    // 칭찬 · 역할 · 목표 · 건의
    const pr = Object.values(P().praise || {}).filter(Boolean), inbox = Object.values((P().inbox || {})[sid] || {}).filter(Boolean).sort((a, b) => b.at - a.at);
    const goals = Object.keys((P().wgoal || {})[sid] || {}).sort().map((k) => Object.assign({ wk: k }, P().wgoal[sid][k]));
    // MKL: 앱마다 합계·횟수 + 다른 앱 활동 횟수
    const L = ((T.d.bank || {}).ledger || {})[sid] || {}, apps = (T.d.bank || {}).apps || {}, byApp = {}, act = {};
    let bal = 0;
    Object.keys(L).forEach((id) => {
      const e = L[id]; if (!e) return; bal += Number(e.amt) || 0;
      if (!(e.amt > 0) || L['u_' + id]) return;
      const a = byApp[e.app] || (byApp[e.app] = { sum: 0, n: 0 }); a.sum += e.amt; a.n++;
      const m = String(e.ref || '').match(/^writing:(mood|vocab|reading|writing):/); if (m) act['✍️ ' + W_REF[m[1]]] = (act['✍️ ' + W_REF[m[1]]] || 0) + 1;
      if (/^wonri:.*:use/.test(e.ref || '')) act['🧭 원정 응용 통과'] = (act['🧭 원정 응용 통과'] || 0) + 1;
      if (/^wonri:.*:deep/.test(e.ref || '')) act['🧭 원정 고난도 + 설명'] = (act['🧭 원정 고난도 + 설명'] || 0) + 1;
      if (/^study:/.test(e.ref || '')) act['📚 몽몽 과목 하루 30개 완료'] = (act['📚 몽몽 과목 하루 30개 완료'] || 0) + 1;
      if (e.app === 'goldenbell') act['🔔 골든벨 참가'] = (act['🔔 골든벨 참가'] || 0) + 1;
      if (e.app === 'teamgame') act['🎉 팀게임 참가'] = (act['🎉 팀게임 참가'] || 0) + 1;
    });
    return { s, day, first, att, attN, months, memo: { all: memos.length, pass: passed.length, first: counted.filter((n) => n === 1).length, avg: counted.length ? Math.round((counted.reduce((a, b) => a + b, 0) / counted.length) * 10) / 10 : 0 },
      mood, moodN, praise: { got: inbox.length, sent: pr.filter((p) => p.from === sid).length, texts: inbox.slice(0, 8) }, jobs: Object.keys((P().jobdone || {})[sid] || {}).length,
      goals, suggest: Object.keys((P().suggest || {})[sid] || {}).length, byApp, act, bal, apps };
  }
  function reportHtml(sid) {
    const R = reportData(sid), meta = T.d.meta || {}, e = esc;
    const rows = (o, f) => Object.keys(o).map((k) => '<tr><th>' + e(k) + '</th><td>' + f(o[k], k) + '</td></tr>').join('');
    const mon = Object.keys(R.months).sort();
    const res = { yes: '😀 해냈어요', half: '🙂 절반쯤', no: '😅 아쉬웠어요' };
    const hub = meta.hub || {};
    return '<div class="rp"><header><h1>' + e((R.s.no || '') + '번 ' + (R.s.name || '')) + '</h1><p>' + e(meta.name || '우리 반') + ' · ' + e(R.first) + ' ~ ' + e(R.day) + ' 기록 · 뽑은 날 ' + e(R.day) + '</p>' +
      '<p class="warn">선생님만 보는 자료예요. 기록에서 센 숫자와 원문만 담았고, 평가 문장은 넣지 않았어요.</p></header>' +
      '<section><h2>📋 출결</h2>' + (R.attN ? '<table>' + rows(R.att, (v) => v + '번') + '</table>' : '<p>기록 없음(모두 출석)</p>') + '</section>' +
      '<section><h2>✅ 체크 (달마다)</h2>' + (mon.length ? '<table><tr><th>달</th><th>채운 칸 / 채울 칸</th><th>비율</th><th>날 수</th></tr>' + mon.map((m) => { const x = R.months[m]; return '<tr><th>' + e(m) + '</th><td>' + x.got + ' / ' + x.max + '</td><td><span class="bar"><i style="width:' + Math.round((x.got / x.max) * 100) + '%"></i></span> ' + Math.round((x.got / x.max) * 100) + '%</td><td>' + x.days + '일</td></tr>'; }).join('') + '</table><p class="note">학교에 온 날, 이 학생이 채워야 할 칸 가운데 채운 칸(모둠 점수와 같은 계산 — 결석·해당 없음 제외)</p>' : '<p>기록 없음</p>') + '</section>' +
      '<section><h2>📢 알림장 확인 퀴즈</h2><p>' + (R.memo.all ? '알림장 ' + R.memo.all + '개 가운데 통과 <b>' + R.memo.pass + '개</b>' + (R.memo.avg ? ' · 한 번에 통과 ' + R.memo.first + '개 · 평균 ' + R.memo.avg + '번째에 통과' : '') : '기록 없음') + '</p></section>' +
      '<section><h2>💭 감정 출석</h2>' + (R.moodN ? '<p>기록 ' + R.moodN + '일 — ' + Object.keys(MC).filter((k) => R.mood[k]).map((k) => MC[k] + ' ' + R.mood[k] + '일').join(' · ') + '</p>' : '<p>기록 없음</p>') + '</section>' +
      '<section><h2>💌 칭찬 · 🧹 역할 · 📮 건의</h2><p>받은 칭찬 <b>' + R.praise.got + '통</b> · 보낸 칭찬 <b>' + R.praise.sent + '통</b> · 역할을 한 날 ' + R.jobs + '일 · 건의함 글 ' + R.suggest + '개</p>' +
        (R.praise.texts.length ? '<ul>' + R.praise.texts.map((x) => '<li>“' + e(x.text) + '” <small>— ' + e(x.from || '비밀 친구') + '</small></li>').join('') + '</ul>' : '') + '</section>' +
      '<section><h2>🎯 주간 목표</h2>' + (R.goals.length ? '<ul>' + R.goals.map((g) => '<li><small>' + e(g.wk) + ' 주</small> ' + e(g.t) + (g.done ? ' → ' + res[g.done] + (g.memo ? ' “' + e(g.memo) + '”' : '') : '') + '</li>').join('') + '</ul>' : '<p>기록 없음</p>') + '</section>' +
      '<section><h2>💰 MKL · 다른 앱 활동</h2><p>지금 잔액 <b>' + R.bal + '</b></p>' +
        (Object.keys(R.byApp).length ? '<table><tr><th>어디서</th><th>모은 MKL</th><th>횟수</th></tr>' + Object.keys(R.byApp).sort((a, b) => R.byApp[b].sum - R.byApp[a].sum).map((a) => '<tr><th>' + e(BANK.appName(R.apps, a)) + '</th><td>' + R.byApp[a].sum + '</td><td>' + R.byApp[a].n + '번</td></tr>').join('') + '</table>' : '<p>기록 없음</p>') +
        (Object.keys(R.act).length ? '<p class="note">장부로 센 활동 횟수: ' + Object.keys(R.act).map((k) => e(k) + ' ' + R.act[k] + '번').join(' · ') + '</p>' : '') +
        '<p class="note">글 내용·문해력 영역·유형별 정답률은 각 앱 선생님 화면에 있어요: ' +
        (hub.writing !== false ? '<a href="' + e(new URL('../maeumwriting/?teacher=1', location.href).href) + '" target="_blank" rel="noopener">✍️ 글쓰기(학생 요약 한 장)</a> · ' : '') +
        '<a href="' + e(new URL('../monstudy/teacher.html' + (hub.code ? '?code=' + encodeURIComponent(hub.code) : ''), location.href).href) + '" target="_blank" rel="noopener">🏝️ 몽몽섬 현황판(유형별 정답률)</a></p></section></div>';
  }
  const RP_CSS = 'body{font-family:Pretendard,system-ui,sans-serif;color:#1b1f3b;margin:0;padding:24px;line-height:1.55}.rp{max-width:760px;margin:0 auto}h1{font-size:26px;margin:0}header p{margin:4px 0;color:#555}' +
    '.warn{background:#fff4d6;border-radius:8px;padding:6px 10px;color:#7a5600!important;font-size:13px}section{margin-top:16px;break-inside:avoid}h2{font-size:17px;margin:0 0 6px;border-bottom:2px solid #e3e6ee;padding-bottom:3px}' +
    'table{border-collapse:collapse;font-size:14px}th,td{border:1px solid #d5d9e4;padding:4px 10px;text-align:left}th{background:#f5f6fa;font-weight:600}ul{margin:4px 0;padding-left:20px;font-size:14px}p{margin:4px 0}' +
    '.note{font-size:12.5px;color:#666}.bar{display:inline-block;width:90px;height:9px;background:#e9ecf3;border-radius:5px;vertical-align:middle;overflow:hidden}.bar i{display:block;height:100%;background:#2f6fed}' +
    '.top{display:flex;gap:8px;justify-content:flex-end;max-width:760px;margin:0 auto 10px}.top button{font:inherit;padding:8px 14px;border-radius:8px;border:1px solid #999;background:#fff;cursor:pointer}@media print{.top{display:none}body{padding:0}a{color:inherit;text-decoration:none}}';
  /** 새 창(인쇄·PDF 로 저장)으로 연다. 팝업이 막히면 창 안에 보여 준다 */
  function openReport(sid) {
    const html = reportHtml(sid), s = (T.d.roster || {})[sid] || {};
    let w = null; try { w = window.open('', '_blank'); } catch (e) { w = null; }
    if (w && w.document) {
      w.document.write('<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc((s.no || '') + '번 ' + (s.name || '') + ' 한 장 요약') + '</title><style>' + RP_CSS + '</style></head><body><div class="top"><button onclick="print()">🖨️ 인쇄 · PDF로 저장</button><button onclick="close()">닫기</button></div>' + html + '</body></html>');
      w.document.close();
    } else T.modal('<style>' + RP_CSS.replace(/body\{[^}]*\}/, '') + '</style>' + html + '<div class="row end"><button class="btn" data-close>닫기</button></div>', 'wide');
  }
  /** 학생 고르기 창 → 한 장 요약 */
  function pickReport() {
    const st = T.students();
    const m = T.modal('<h3>📄 학생 한 장 요약</h3><p class="small muted">학생을 고르면 새 창에 한 장으로 열려요(인쇄·PDF 저장). 출결·체크율·알림장 퀴즈·감정 출석·칭찬·주간 목표·MKL — 숫자와 원문만 담아요.</p>' +
      '<div class="rp-pick">' + st.map((s) => '<button class="btn" data-rp="' + s.sid + '">' + esc(s.no + ' ' + s.name) + '</button>').join('') + '</div><div class="row end"><button class="btn" data-close>닫기</button></div>', 'wide');
    m.querySelectorAll('[data-rp]').forEach((b) => (b.onclick = () => openReport(b.dataset.rp)));
  }
  T.insight.reportData = reportData; T.insight.reportHtml = reportHtml;
  T.studentReport = openReport; T.studentReportPick = pickReport;
})();
