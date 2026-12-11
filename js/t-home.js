/**
 * 우리반 체크보드 — 🏠 홈 (교사 첫 화면. 2026-12-10 '오늘 한눈에' → 2026-12-12 '계기판'으로 줄임)
 *
 *  자동차 계기판처럼 꼭 볼 것만:
 *   ① 계기판 4칸: 출석 · 오늘 체크 % · 👀 확인 기다림(있으면 노랗게) · 반 목표
 *   ② 바로 가기: 체크보드 · 출결 · 알림장 올리기 (늘 같은 자리)
 *   ③ 지금 처리할 일: 구매 신청·채팅방 신청·건의함·규칙 게시… 있을 때만 보인다
 *   ④ 오늘 체크: 한 줄(접힘) → 누르면 보드별 카드(아직 안 한 학생 이름)
 *   ⑤ 메뉴 5묶음(t-menu.js) — 나머지는 모두 여기로 들어간다
 *  읽기만 한다(새 Firebase 경로 없음). 계산은 common.js 의 cellScore·dayScores·absentOn·isSkip 그대로.
 */
(function () {
  'use strict';
  const WD = ['일', '월', '화', '수', '목', '금', '토'];

  T.pages.home = {
    render(el) {
      const day = todayStr(), now = new Date(), meta = T.d.meta || {};
      const st = T.students(), B = T.d.boards || {}, bank = T.d.bank || {};
      const off = typeof offDay === 'function' ? offDay(day, meta) : null;
      const chk = (b, sid) => (b.daily ? ((((T.d.days || {})[b.bid] || {})[day] || {})[sid]) : (((T.d.checks || {})[b.bid] || {})[sid])) || null;

      // ----- 출결 -----
      const attDay = (T.d.att || {})[day] || {};
      const attList = st.map((s) => ({ s, a: attOf(T.d.att, s.sid, day) })).filter((x) => x.a);
      const absent = attList.filter((x) => x.a.t === 'abs');
      const here = st.filter((s) => !absentOn(T.d.att, s.sid, day));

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
      const denied = [T.bankDenied && '💰 MKL', T.attDenied && '📋 출석부', T.skipDenied && '🙅 해당 없음', T.portalDenied && '🏫 학급 포털', T.arcDenied && '📚 점수 기록'].filter(Boolean);

      // ----- ① 계기판 4칸: 출석 · 오늘 체크 · 확인 기다림 · 반 목표 (누르면 그 화면으로) -----
      const attTxt = attList.length ? attList.slice(0, 4).map((x) => esc(x.s.name) + ' ' + attShort(x.a)).join(' · ') + (attList.length > 4 ? ' …' : '') : '모두 출석';
      const gp = goal ? Math.min(100, Math.round(((goal.now || 0) / (goal.target || 1)) * 100)) : 0;
      const askRow = rows.find((r) => r.ask.length);
      const tiles =
        '<button class="h-tile" data-go="att"><small>📋 출석</small><b>' + (st.length - absent.length) + '<em>/' + st.length + '</em></b><span>' + attTxt + '</span></button>' +
        '<button class="h-tile" data-go="boards"><small>✅ 오늘 체크</small><b>' + rate + '<em>%</em></b><div class="bar"><i style="width:' + rate + '%"></i></div><span>' + gotAll + ' / ' + needAll + '칸</span></button>' +
        '<button class="h-tile' + (askAll ? ' hot' : '') + '" ' + (askRow ? 'data-b="' + askRow.b.bid + '"' : 'data-go="boards"') + '><small>👀 확인 기다림</small><b>' + askAll + '<em>명</em></b><span>' + (askAll ? rows.filter((r) => r.ask.length).map((r) => esc(r.b.title) + ' ' + r.ask.length).join(' · ') : '기다리는 학생이 없어요') + '</span></button>' +
        '<button class="h-tile" data-go="bank"><small>🎯 반 목표</small>' + (goal ? '<b>' + (goal.now || 0) + '<em>/' + goal.target + '</em></b><div class="bar"><i style="width:' + gp + '%"></i></div><span>' + esc(goal.title) + '</span>' : '<b class="txt">–</b><span>MKL › 목표·시즌에서 정해요</span>') + '</button>';

      // ----- ② 지금 처리할 일: 선생님이 눌러 줘야 하는 것만. 없으면 이 줄이 통째로 안 보인다 -----
      const alerts = [];
      if (denied.length) alerts.push('<button class="h-alert bad" data-go="settings"><i>⚠️</i><span><b>Firebase 보안 규칙을 새로 게시해 주세요</b><small>' + denied.join(' · ') + ' 기능이 막혀 있어요 → 설정에서 규칙 복사</small></span><em>›</em></button>');
      if (waits.length) alerts.push('<button class="h-alert warn" data-go="bank"><i>🛒</i><span><b>구매 신청 ' + waits.length + '건</b><small>' + [...new Set(waits)].map((s) => esc(T.name(s))).slice(0, 6).join(', ') + '</small></span><em>›</em></button>');
      const pc = T.portalCount ? T.portalCount() : { praise: 0, box: 0 };
      if (pc.chat) alerts.push('<button class="h-alert warn" data-pv="chat"><i>💬</i><span><b>채팅방 신청 ' + pc.chat + '개</b><small>학생이 방을 열어 달라고 했어요 → 승인·거절</small></span><em>›</em></button>');
      if (pc.box) alerts.push('<button class="h-alert warn" data-pv="box"><i>📮</i><span><b>건의함 새 글 ' + pc.box + '개</b><small>답장을 기다리고 있어요</small></span><em>›</em></button>');
      if (pc.praise) alerts.push('<button class="h-alert" data-pv="praise"><i>💌</i><span><b>새 칭찬 ' + pc.praise + '통</b><small>누가 누구에게 보냈는지 볼 수 있어요</small></span><em>›</em></button>');
      if (scored && !pubToday && !off) alerts.push('<button class="h-alert" data-go="score"><i>📣</i><span><b>오늘 모둠 점수를 아직 발표하지 않았어요</b><small>발표해야 학생 화면 🏆 우리 모둠에 보여요</small></span><em>›</em></button>');
      if (noPin.length && noPin.length < st.length) alerts.push('<button class="h-alert" data-go="roster"><i>🔑</i><span><b>비밀번호를 아직 안 정한 학생 ' + noPin.length + '명</b><small>' + noPin.slice(0, 8).map((s) => esc(s.name)).join(', ') + (noPin.length > 8 ? ' …' : '') + '</small></span><em>›</em></button>');

      // ----- ③ 바로 가기: 매일 여는 것 세 개 -----
      const late = attList.length - absent.length;
      const memoToday = boards.some((b) => b.kind === 'memo' && memoDay(b) >= day);
      const quick =
        '<button class="h-go" data-go="boards"><i>✅</i><span>체크보드<small>오늘 보드 ' + rows.length + '개</small></span></button>' +
        '<button class="h-go" data-go="att"><i>📋</i><span>출결<small>결석 ' + absent.length + ' · 그 밖 ' + late + '</small></span></button>' +
        '<button class="h-go light" id="hMemo"><i>📢</i><span>알림장 올리기<small>' + (memoToday ? '오늘 알림장 올림 ✓' : '오늘 것 아직 안 올림') + '</small></span></button>';

      // ----- ④ 오늘 체크: 한 줄로 접어 두고, 누르면 보드별로 펼친다 -----
      const bcards = rows.map((r) => {
        const p = r.need.length ? Math.round((r.done.length / r.need.length) * 100) : 100, all = r.need.length && !r.todo.length;
        const names = r.todo.length ? r.todo.slice(0, 14).map((s) => '<span class="' + (r.ask.includes(s) ? 'ask' : '') + '">' + (r.ask.includes(s) ? '🙋 ' : '') + esc(s.name) + '</span>').join('') + (r.todo.length > 14 ? '<span class="more">+' + (r.todo.length - 14) + '</span>' : '') : '';
        return '<button class="h-board' + (all ? ' all' : '') + '" data-b="' + r.b.bid + '">' +
          '<div class="hb-top"><i>' + esc(all ? (r.b.done || '✅') : (r.b.emoji || '📝')) + '</i><b>' + esc(r.b.title || '') + '</b>' + (r.b.daily ? '<span class="chip">매일</span>' : r.b.date ? '<span class="chip">' + esc(r.b.date.slice(5).replace('-', '/')) + '</span>' : '') + '<em>' + r.done.length + '/' + r.need.length + '</em></div>' +
          '<div class="bar"><i style="width:' + p + '%"></i></div>' +
          '<div class="hb-names">' + (all ? '<span class="okk">모두 했어요 🎉</span>' : r.need.length ? '<small>아직:</small>' + names : '<small>해당 학생이 없어요</small>') + '</div></button>';
      }).join('');
      const allDone = rows.filter((r) => r.need.length && !r.todo.length).length;
      const fold = rows.length
        ? '<details class="h-fold" id="hFold"><summary><b>오늘 보드 ' + rows.length + '개</b><div class="bar"><i style="width:' + rate + '%"></i></div><span>다 한 보드 ' + allDone + '개</span></summary>' +
          '<p class="muted small h-foldnote">누르면 그 보드가 열려요' + (absent.length ? ' · 결석 ' + absent.length + '명은 빼고 셌어요' : '') + '</p><div class="h-boards">' + bcards + '</div></details>'
        : '<div class="card empty"><b>📭</b>지금 열려 있는 보드가 없어요.<br><button class="btn primary" id="hNew2" style="margin-top:10px">＋ 새 보드 만들기</button></div>';

      // ----- ⑤ 메뉴 5묶음 (t-menu.js) — 처리할 것이 있는 묶음에는 빨간 숫자 -----
      const gs = T.menuGroups ? T.menuGroups() : [];
      const menu = gs.map((g) => '<button class="h-menu" data-g="' + g.g + '">' + (g.nb ? '<em class="nb">' + g.nb + '</em>' : '') + '<i>' + g.i + '</i><b>' + esc(g.n) + '</b><small>' + g.items.map((x) => esc(x.n)).slice(0, 5).join(' · ') + '</small></button>').join('');

      el.innerHTML =
        '<div class="h-hello"><h2 class="jua">' + (now.getMonth() + 1) + '월 ' + now.getDate() + '일 ' + WD[now.getDay()] + '요일</h2>' +
        '<p class="muted small">' + esc(meta.name || '우리반') + ' · 학생 ' + st.length + '명' + (off ? ' · <b class="warn-text">오늘은 쉬는 날(' + esc(typeof off === 'string' ? off : '휴일') + ')</b>' : '') + '</p></div>' +
        '<div class="h-tiles">' + tiles + '</div>' +
        '<h3 class="h-cap">바로 가기</h3><div class="h-gos">' + quick + '</div>' +   // 늘 같은 자리에(처리할 일이 많아도 아래로 밀리지 않게)
        (alerts.length ? '<h3 class="h-cap">지금 처리할 일</h3><div class="h-alerts">' + alerts.join('') + '</div>' : '') +
        '<h3 class="h-cap">오늘 체크</h3>' + fold +
        (menu ? '<h3 class="h-cap">메뉴</h3><div class="h-menus">' + menu + '</div>' : '');

      el.querySelectorAll('[data-go]').forEach((x) => (x.onclick = () => T.go(x.dataset.go)));
      el.querySelectorAll('[data-pv]').forEach((x) => (x.onclick = () => T.portalOpen(x.dataset.pv)));
      el.querySelectorAll('[data-b]').forEach((x) => (x.onclick = () => { T.go('boards'); T.openBoard(x.dataset.b); }));
      el.querySelectorAll('[data-g]').forEach((x) => (x.onclick = () => T.openGroup(x.dataset.g)));
      if ($('hMemo')) $('hMemo').onclick = () => { T.go('boards'); T.memoPost(); };
      if ($('hNew2')) $('hNew2').onclick = () => { T.go('boards'); T.boardEditor(); };
    },
  };
})();
