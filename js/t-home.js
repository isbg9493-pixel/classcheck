/**
 * 우리반 체크보드 — 🏠 홈 (교사 첫 화면. 2026-12-12: 꼭 볼 것만)
 *
 *   ✅ 오늘 할 일(2026-12-13, t-work.js T.workHome): 출석 다음 가로 칸 — 기한 지남·오늘·이번 주 교사 할 일 + 오늘 교사 일정
 *   ① 오늘 네 가지: 📋 출석(가로로 길게: 오늘 + 이번 주 특이사항만, 없으면 '없음') → 📅 학사일정(가로로 길게) → 🍚 급식 | 🗓️ 오늘 시간표 반반
 *      넓은 화면에서는 아래 줄(급식·시간표)이 남는 높이를 채운다(아이패드에서 아래가 비어 보였음). 누르면 그 화면으로
 *   ② 지금 처리할 일: 규칙 게시·확인 기다리는 체크·구매 신청·채팅방 신청·건의함·새 칭찬·점수 발표 안 함·비밀번호 — **있을 때만** 보인다
 *  나머지(체크보드·점수·MKL …)는 위 메뉴로 들어간다. 읽기만 한다(새 Firebase 경로 없음).
 */
(function () {
  'use strict';
  const WD = ['일', '월', '화', '수', '목', '금', '토'];

  /** 홈·알림 단추가 함께 쓰는 계산: 오늘 출결·보드·점수·MKL 을 보고 '지금 처리할 일' 줄을 만든다 */
  function gather() {
      const day = todayStr(), now = new Date(), meta = T.d.meta || {};
      const st = T.students(), B = T.d.boards || {}, bank = T.d.bank || {};
      const off = typeof offDay === 'function' ? offDay(day, meta) : null;
      const chk = (b, sid) => (b.daily ? ((((T.d.days || {})[b.bid] || {})[day] || {})[sid]) : (((T.d.checks || {})[b.bid] || {})[sid])) || null;

      // ----- 출결 -----
      const attDay = (T.d.att || {})[day] || {};
      const attList = st.map((s) => ({ s, a: attOf(T.d.att, s.sid, day) })).filter((x) => x.a);
      const absent = attList.filter((x) => x.a.t === 'abs');
      const here = st.filter((s) => !absentOn(T.d.att, s.sid, day));
      // 💭 감정 출석(마음 쑥쑥 글쓰기 → mood): 기록한 수 · 마음 살피기(화남·슬픔 강하게 이상)
      const md = st.map((s) => ({ s, m: moodOf(T.d.mood, s.sid, day) })), mdN = md.filter((x) => x.m).length, mdCare = md.filter((x) => moodCare(x.m));

      // ----- 보드: 보관·마감·예약 전·날짜 지난 알림장은 빼고 -----
      const boards = Object.keys(B).map((k) => Object.assign({ bid: k }, B[k]))
        .filter((b) => !b.archived && !b.closed && !(b.pubAt && b.pubAt > Date.now()) && !(b.kind === 'memo' && memoDay(b) < day))
        .sort(boardSort);
      let needAll = 0, gotAll = 0, askAll = 0;
      const rows = boards.map((b) => {
        const need = here.filter((s) => !isSkip(T.d.skip, b.bid, s.sid));
        const dual = isDual(b);
        const done = [], todo = [], ask = [];
        need.forEach((s) => {
          const c = chk(b, s.sid), sc = cellScore(b, c, b.daily ? day : null);
          if (sc.max > 0 && sc.got === sc.max) done.push(s);
          else { todo.push(s); if (dual && c && c.d === true && c.t !== true) ask.push(s); }
        });
        needAll += need.length; gotAll += done.length; askAll += ask.length;
        return { b, need, done, todo, ask };
      });
      const rate = needAll ? Math.round((gotAll / needAll) * 100) : 0;

      // ----- 점수·발표 -----
      const groups = T.groups(monthKey());
      let top = null, scored = false;
      if (Object.keys(groups).length) {
        const sr = dayScores(T.d.boards, T.d.checks, T.d.days, groups, T.d.roster, (T.d.bonus || {})[day] || {}, day, T.d.att, T.d.skip) || [];
        scored = sr.some((r) => r.total > 0);
        top = sr.filter((r) => r.rank === 1 && r.total > 0)[0] || null;
      }
      const pubToday = !!(T.d.pub || {})[day];

      // ----- MKL -----
      const waits = [];
      Object.entries(bank.orders || {}).forEach(([sid, os]) => Object.values(os || {}).forEach((o) => { if (o && o.state === 'wait') waits.push(sid); }));
      const goal = bank.goal && bank.goal.title ? bank.goal : null;
      const noPin = T.d.pinset ? st.filter((s) => !(T.d.pinset || {})[s.sid]) : [];
      const denied = [T.bankDenied && '💰 MKL', T.attDenied && '📋 출석부', T.moodDenied && '💭 감정 출석', T.workDenied && '🗂️ 내 업무', T.skipDenied && '🙅 해당 없음', T.portalDenied && '🏫 학급 포털', T.arcDenied && '📚 점수 기록'].filter(Boolean);

      // ----- ① 지금 처리할 일: 선생님이 눌러 줘야 하는 것만. 없으면 이 줄이 통째로 안 보인다 -----
      const alerts = [];
      if (T.rulesOld && !denied.length) alerts.push('<button class="h-alert bad" data-go="settings"><i>🛡️</i><span><b>Firebase 보안 규칙을 새로 게시해 주세요</b><small>앱이 새 버전(' + T.RULES_VER + ')으로 바뀌었어요 — 게시 전에는 새 기능이 저장되지 않을 수 있어요 → 설정에서 규칙 복사</small></span><em>›</em></button>');
      if (denied.length) alerts.push('<button class="h-alert bad" data-go="settings"><i>⚠️</i><span><b>Firebase 보안 규칙을 새로 게시해 주세요</b><small>' + denied.join(' · ') + ' 기능이 막혀 있어요 → 설정에서 규칙 복사</small></span><em>›</em></button>');
      if (askAll) { const r0 = rows.find((r) => r.ask.length); alerts.push('<button class="h-alert warn" data-b="' + r0.b.bid + '"><i>👀</i><span><b>확인을 기다리는 체크 ' + askAll + '개</b><small>' + rows.filter((r) => r.ask.length).map((r) => esc(r.b.title) + ' ' + r.ask.length + '명').join(' · ') + '</small></span><em>›</em></button>'); }
      if (waits.length) alerts.push('<button class="h-alert warn" data-go="bank"><i>🛒</i><span><b>구매 신청 ' + waits.length + '건</b><small>' + [...new Set(waits)].map((s) => esc(T.name(s))).slice(0, 6).join(', ') + '</small></span><em>›</em></button>');
      const pc = T.portalCount ? T.portalCount() : { praise: 0, box: 0 };
      if (pc.chat) alerts.push('<button class="h-alert warn" data-pv="chat"><i>💬</i><span><b>채팅방 신청 ' + pc.chat + '개</b><small>학생이 방을 열어 달라고 했어요 → 승인·거절</small></span><em>›</em></button>');
      if (pc.box) alerts.push('<button class="h-alert warn" data-pv="box"><i>📮</i><span><b>건의함 새 글 ' + pc.box + '개</b><small>답장을 기다리고 있어요</small></span><em>›</em></button>');
      if (pc.praise) alerts.push('<button class="h-alert" data-pv="praise"><i>💌</i><span><b>새 칭찬 ' + pc.praise + '통</b><small>누가 누구에게 보냈는지 볼 수 있어요</small></span><em>›</em></button>');
      if (scored && !pubToday && !off) alerts.push('<button class="h-alert" data-go="score"><i>📣</i><span><b>오늘 모둠 점수를 아직 발표하지 않았어요</b><small>발표해야 학생 화면 🏆 우리 모둠에 보여요</small></span><em>›</em></button>');
      // 💾 백업 알림(2026-12-16): 백업이 손으로 하는 일이라 잊기 쉽다 → 2주 넘게 안 했으면(또는 한 번도) 여기서 바로 받게
      const bkAge = T.backupAge ? T.backupAge() : 0;
      if (st.length && (bkAge < 0 || bkAge >= 14)) alerts.push('<button class="h-alert" data-bk="1"><i>💾</i><span><b>' + (bkAge < 0 ? '아직 백업을 받은 적이 없어요' : '백업한 지 ' + bkAge + '일 지났어요') + '</b><small>누르면 지금 백업 파일을 내려받아요 (명단·체크·사진·MKL 모두)</small></span><em>⬇</em></button>');
      if (noPin.length && noPin.length < st.length) alerts.push('<button class="h-alert" data-go="roster"><i>🔑</i><span><b>비밀번호를 아직 안 정한 학생 ' + noPin.length + '명</b><small>' + noPin.slice(0, 8).map((s) => esc(s.name)).join(', ') + (noPin.length > 8 ? ' …' : '') + '</small></span><em>›</em></button>');

      return { day, now, meta, st, off, attList, absent, mdN, mdCare, alerts };
  }

  T.pages.home = {
    render(el) {
      const { day, now, meta, st, off, attList, absent, mdN, mdCare, alerts } = gather();
      const urgent = alerts.filter((h) => h.indexOf('h-alert bad') >= 0);   // 규칙 게시 같은 급한 것만 홈에도 그대로 둔다(나머지는 알림 단추)
      // ----- ② 오늘 네 가지: 출석 · 시간표 · 급식 · 학사일정 (쉬는 날이면 시간표·급식은 다음 학교 가는 날 것) -----
      const P = T.d.portal || {};
      let sd = day; for (let i = 0; i < 14 && offDay(sd, meta); i++) sd = PORTAL.addDays(sd, 1);
      const when = sd === day ? '오늘' : PORTAL.shortDay(sd);
      // 📋 출석: 가로로 긴 칸 — 왼쪽 오늘, 오른쪽 이번 주(월~금) 특이사항만. 없으면 '없음'
      const attRows = attList.map((x) => '<span class="h-who' + (x.a.t === 'abs' ? ' abs' : '') + '"><b>' + esc(x.s.name) + '</b> ' + esc(attLabel(x.a)) + '</span>').join('');
      const mon = PORTAL.mondayOf(day), WK = ['월', '화', '수', '목', '금'], cntW = { abs: 0, late: 0, early: 0, out: 0 };
      let anyW = false;
      const weekCols = WK.map((w, i) => {
        const d = PORTAL.addDays(mon, i), offD = offDay(d, { off: meta.off });
        const list = st.map((x) => ({ s: x, a: attOf(T.d.att, x.sid, d) })).filter((x) => x.a);
        list.forEach((x) => { cntW[x.a.t] = (cntW[x.a.t] || 0) + 1; anyW = true; });
        return '<div class="h-wd' + (d === day ? ' today' : '') + (d > day ? ' later' : '') + '"><b>' + w + ' <small>' + Number(d.slice(8)) + '</small></b>' +
          (list.length ? list.map((x) => '<span class="h-who' + (x.a.t === 'abs' ? ' abs' : '') + '">' + esc(x.s.name) + ' <em>' + esc(attShort(x.a)) + '</em></span>').join('') : '<span class="h-none">' + (offD ? '쉬는 날' : d > day ? '' : '–') + '</span>') + '</div>';
      }).join('');
      const sumW = [['abs', '결석'], ['late', '지각'], ['early', '조퇴'], ['out', '결과']].filter((x) => cntW[x[0]]).map((x) => x[1] + ' ' + cntW[x[0]]).join(' · ');
      const cAtt = '<button class="h-card h-att" data-go="att"><div class="h-att-l"><h3>📋 출석</h3><div class="h-big">' + (st.length - absent.length) + '<em>/' + st.length + '명</em></div>' +
        (attList.length ? '<div class="h-whos">' + attRows + '</div>' : '<p class="h-ok">오늘 모두 출석했어요</p>') +
        (mdN ? '<p class="h-mood" id="hMood">💭 감정 출석 <b>' + mdN + '</b>/' + st.length + (mdCare.length ? ' · <span class="md-care">🫂 ' + mdCare.map((x) => esc(x.s.name) + ' ' + esc(moodLabel(x.m))).join(', ') + '</span>' : '') + '</p>' : '') + '</div>' +
        '<div class="h-att-r"><h3>이번 주 특이사항 <small>' + (anyW ? esc(sumW) : '') + '</small></h3>' + (anyW ? '<div class="h-week">' + weekCols + '</div>' : '<p class="h-ok" id="hWeekNone">이번 주 특이사항 없음</p>') + '</div></button>';
      const tt = PORTAL.ttOf(P.tt, sd);
      const cTt = '<button class="h-card" data-pv="tt"><h3>🗓️ ' + when + ' 시간표</h3>' + (tt.length ? '<ol class="h-tt">' + tt.map((x) => {
        const si = x ? PORTAL.subOf(P.tt, x) : null;
        return '<li class="' + (x ? '' : 'none') + '"><span>' + esc(x || '–') + '</span>' + (si ? '<em>' + esc([si.kind, si.room].filter(Boolean).join(' · ')) + '</em>' : '') + '</li>';
      }).join('') + '</ol>' : '<p class="muted small">아직 시간표가 없어요. 눌러서 넣어 주세요.</p>') + '</button>';
      const meal = String((P.meal || {})[sd] || '').split('\n').map((x) => x.trim()).filter(Boolean);
      const cMeal = '<button class="h-card" data-pv="tt"><h3>🍚 ' + when + ' 급식</h3>' + (meal.length ? '<ul class="h-meal">' + meal.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<p class="muted small">급식 정보가 아직 없어요.</p>') + '</button>';
      const evs = PORTAL.eventList(P.events, day).slice(0, 8);
      const cCal = '<button class="h-card h-cal" data-pv="cal"><h3>📅 학사일정</h3>' + (evs.length ? '<div class="h-evs">' + evs.map((e) => '<div class="h-ev"><b class="dd">' + esc(PORTAL.dday(e.date, day) || '') + '</b><span>' + esc((e.icon || '📌') + ' ' + e.title) + '</span><em>' + esc(PORTAL.shortDay(e.date)) + '</em></div>').join('') + '</div>' : '<p class="muted small">다가오는 일정이 없어요. 눌러서 넣어 주세요.</p>') + '</button>';

      el.innerHTML =
        '<div class="h-hello"><h2 class="jua">' + (now.getMonth() + 1) + '월 ' + now.getDate() + '일 ' + WD[now.getDay()] + '요일</h2>' +
        '<p class="muted small">' + esc(meta.name || '우리반') + ' · 학생 ' + st.length + '명' + (off ? ' · <b class="warn-text">오늘은 쉬는 날(' + esc(typeof off === 'string' ? off : '휴일') + ')</b>' : '') + '</p></div>' +
        '<div class="h-four">' + cAtt + (T.workHome ? T.workHome() : '') + cCal + cMeal + cTt + '</div>' +   // 출석 → ✅ 오늘 할 일(내 업무) → 학사일정(모두 가로로 길게) → 급식 | 시간표 반반
        (urgent.length ? '<div class="h-alerts">' + urgent.join('') + '</div>' : '');   // 🔔 처리할 일 · 🫶 살펴볼 친구 · 📊 지난주 한눈에는 화면 옆 알림 단추(#tdock)로 옮겼다(2026-12-18 — 홈에 길게 늘어져 자리만 차지했다)
      T.dockRender();

      if (T.workBind) T.workBind(el);   // ✅ 오늘 할 일: 체크(끝냄)·자세히·업무 넣기 (t-work.js)
      bindGo(el);
    },
  };

  /** 알림 줄·홈 칸의 단추 잇기(data-go 메뉴 · data-pv 학급 칸 · data-b 보드 · data-bk 백업). after = 누른 뒤 할 일(창 닫기) */
  function bindGo(el, after) {
      const fin = () => { if (after) after(); };
      el.querySelectorAll('[data-go]').forEach((x) => (x.onclick = () => { fin(); T.go(x.dataset.go); }));
      el.querySelectorAll('[data-bk]').forEach((x) => (x.onclick = () => { x.disabled = true; fin(); toast('백업 파일을 만드는 중이에요…'); T.backup().then(() => toast('백업 파일을 내려받았어요. 안전한 곳에 보관해 주세요.'), () => toast('백업하지 못했어요. 설정 → 💾 데이터에서 다시 해 주세요.')); }));
      el.querySelectorAll('[data-pv]').forEach((x) => (x.onclick = () => { fin(); T.portalOpen(x.dataset.pv); }));
      el.querySelectorAll('[data-b]').forEach((x) => (x.onclick = () => { fin(); T.go('boards'); T.openBoard(x.dataset.b); }));
  }

  /* ---------- 🔔 화면 옆 알림 단추 (#tdock, 2026-12-18) ----------
   * 홈 아래에 길게 늘어져 있던 '지금 처리할 일'·'살펴볼 친구'·'지난주 한눈에'를 화면 오른쪽에 늘 떠 있는 단추 셋으로 옮겼다.
   *  - 어느 메뉴에 있든 보인다. 누르면 창(이름·내용은 창 안에만 — 교실 TV 대비는 그대로).
   *  - 새 내용이 있으면 불(.lit), 한 번 열어 보면 반투명(.seen). '봤다'는 이 기기에 기억(dock_seen) — 내용이 달라지면 다시 불.
   *  - 폰(560px 이하)은 단추 하나(🔔)로 모아 아래 메뉴 위에 띄우고, 누르면 세 가지를 한 창에. */
  const strip = (h) => String(h).replace(/<small>[\s\S]*?<\/small>/g, '').replace(/<[^>]+>/g, '').trim();
  function dockState() {
    const G = gather(), sg = T.insight ? T.insight.signals() : [];
    const mon = PORTAL.addDays(PORTAL.mondayOf(G.day), -7), W = T.insight ? T.insight.weekSummary(mon) : { days: [] };
    const seen = store.get('dock_seen') || {};
    const sig = { todo: G.alerts.map(strip).join('|'), care: sg.map((x) => x.s.sid + ':' + x.why.join(',')).join('|'), week: W.days.length ? mon : '' };
    const lit = { todo: !!sig.todo && sig.todo !== seen.todo, care: !!sig.care && sig.care !== seen.care, week: !!sig.week && sig.week !== seen.week };
    return { G, sg, W, mon, sig, lit, n: { todo: G.alerts.length, care: sg.length, week: 0 } };
  }
  function markSeen(D, keys) { const seen = store.get('dock_seen') || {}; keys.forEach((k) => (seen[k] = D.sig[k])); store.set('dock_seen', seen); }
  const todoHtml = (D) => (D.G.alerts.length ? '<div class="h-alerts">' + D.G.alerts.join('') + '</div>' : '<p class="muted">지금 처리할 일이 없어요 👍</p>');
  function dockOpen(k) {
    const D = dockState();
    if (k === 'care') { markSeen(D, ['care']); T.dockRender(); return T.insightCare(); }
    if (k === 'week') { markSeen(D, ['week']); T.dockRender(); return T.insightWeek(D.mon); }
    const all = k === 'all';
    const m = T.modal('<h3>🔔 지금 처리할 일' + (D.G.alerts.length ? ' ' + D.G.alerts.length + '개' : '') + '</h3>' + todoHtml(D) +
      (all && T.insightHome ? '<h3 class="h-cap">우리 반 살펴보기</h3>' + (T.insightHome() || '<p class="muted small">아직 모인 기록이 없어요.</p>') : '') +
      '<div class="row end"><button class="btn" data-close>닫기</button></div>', 'wide dock-pop');
    bindGo(m, () => m.close());
    m.querySelectorAll('[data-ins]').forEach((b) => (b.onclick = () => { m.close(); dockOpen(b.dataset.ins); }));
    markSeen(D, all ? ['todo', 'care', 'week'] : ['todo']); T.dockRender();
  }
  T.dockOpen = dockOpen;
  T.dockRender = () => {
    const shell = document.getElementById('shell'); if (!shell || !T.students) return;
    let el = document.getElementById('tdock');
    if (!el) { el = document.createElement('div'); el.id = 'tdock'; el.className = 'noprint'; shell.appendChild(el); document.body.classList.add('has-dock'); }
    if (!T.students().length) { el.innerHTML = ''; return; }
    const D = dockState();
    const btn = (k, ico, label, n, lit) => '<button class="dk ' + (lit ? 'lit' : 'seen') + '" data-dk="' + k + '" title="' + label + '"><i>' + ico + '</i><span>' + label + '</span>' + (n ? '<b>' + n + '</b>' : '') + (lit ? '<u></u>' : '') + '</button>';
    const anyLit = D.lit.todo || D.lit.care || D.lit.week;
    const html = btn('todo', '🔔', '처리할 일', D.n.todo, D.lit.todo) + btn('care', '🫶', '살펴보기', D.n.care, D.lit.care) + btn('week', '📊', '지난주', 0, D.lit.week) +
      btn('all', '🔔', '알림', D.n.todo + D.n.care, anyLit);
    if (el._html === html) return;   // 같으면 다시 안 그린다(깜빡임·누르는 중 사라짐 방지)
    el._html = html; el.innerHTML = html;
    el.querySelectorAll('[data-dk]').forEach((b) => (b.onclick = () => dockOpen(b.dataset.dk)));
  };
  // 어느 메뉴에 있든 데이터가 바뀌면 맞춘다(계산이 가볍지 않아 0.6초 모아서)
  let dkT = 0; T.dockSync = () => { clearTimeout(dkT); dkT = setTimeout(() => { try { T.dockRender(); } catch (e) {} }, 600); };
})();
