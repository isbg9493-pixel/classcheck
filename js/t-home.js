/**
 * 우리반 체크보드 — 🏠 오늘 한눈에 (교사 첫 화면, 2026-12-10)
 *
 *  메뉴를 돌아다니지 않고 '지금 손봐야 할 것'을 한 장에:
 *   ① 알림 줄: 👀 확인 기다리는 체크 · 🛒 구매 신청 · 📣 점수 발표 안 함 · 🔑 비밀번호 안 정한 학생 · ⚠️ 규칙 새로 게시
 *   ② 숫자 4칸: 출석 · 오늘 체크 달성률 · 오늘 1등 모둠 · 반 목표
 *   ③ 보드마다: 한 학생/해야 하는 학생 막대 + 아직 안 한 학생 이름 (누르면 그 보드로)
 *   ④ 빠른 단추(알림장 올리기·새 보드·출결·보너스) · 다른 앱 바로가기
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

      // ----- ① 알림 줄 -----
      const alerts = [];
      if (denied.length) alerts.push('<button class="h-alert bad" data-go="settings"><i>⚠️</i><span><b>Firebase 보안 규칙을 새로 게시해 주세요</b><small>' + denied.join(' · ') + ' 기능이 막혀 있어요 → 설정에서 규칙 복사</small></span><em>›</em></button>');
      if (askAll) { const r0 = rows.find((r) => r.ask.length); alerts.push('<button class="h-alert pri" data-b="' + r0.b.bid + '"><i>👀</i><span><b>확인을 기다리는 체크 ' + askAll + '개</b><small>' + rows.filter((r) => r.ask.length).map((r) => esc(r.b.title) + ' ' + r.ask.length + '명').join(' · ') + '</small></span><em>›</em></button>'); }
      if (waits.length) alerts.push('<button class="h-alert warn" data-go="bank"><i>🛒</i><span><b>구매 신청 ' + waits.length + '건</b><small>' + [...new Set(waits)].map((s) => esc(T.name(s))).slice(0, 6).join(', ') + '</small></span><em>›</em></button>');
      const pc = T.portalCount ? T.portalCount() : { praise: 0, box: 0 };   // 🏫 학급 포털: 전달을 기다리는 칭찬·답장을 기다리는 건의
      if (pc.praise) alerts.push('<button class="h-alert pri" data-pv="praise"><i>💌</i><span><b>새 칭찬 ' + pc.praise + '통</b><small>누가 누구에게 보냈는지 볼 수 있어요</small></span><em>›</em></button>');
      if (pc.chat) alerts.push('<button class="h-alert pri" data-pv="chat"><i>💬</i><span><b>채팅방 신청 ' + pc.chat + '개</b><small>학생이 방을 열어 달라고 했어요 → 승인·거절</small></span><em>›</em></button>');
      if (pc.box) alerts.push('<button class="h-alert warn" data-pv="box"><i>📮</i><span><b>건의함 새 글 ' + pc.box + '개</b><small>답장을 기다리고 있어요</small></span><em>›</em></button>');
      if (scored && !pubToday && !off) alerts.push('<button class="h-alert" data-go="score"><i>📣</i><span><b>오늘 모둠 점수를 아직 발표하지 않았어요</b><small>발표해야 학생 화면 🏆 우리 모둠에 보여요</small></span><em>›</em></button>');
      if (noPin.length && noPin.length < st.length) alerts.push('<button class="h-alert" data-go="roster"><i>🔑</i><span><b>비밀번호를 아직 안 정한 학생 ' + noPin.length + '명</b><small>' + noPin.slice(0, 8).map((s) => esc(s.name)).join(', ') + (noPin.length > 8 ? ' …' : '') + '</small></span><em>›</em></button>');

      // ----- ② 숫자 4칸 -----
      const attTxt = attList.length ? attList.slice(0, 5).map((x) => esc(x.s.name) + ' ' + attShort(x.a)).join(' · ') + (attList.length > 5 ? ' …' : '') : '모두 출석';
      const tiles =
        '<button class="h-tile" data-go="att"><small>📋 출석</small><b>' + (st.length - absent.length) + '<em>/' + st.length + '</em></b><span>' + attTxt + '</span></button>' +
        '<button class="h-tile" data-go="boards"><small>✅ 오늘 체크</small><b>' + rate + '<em>%</em></b><div class="bar"><i style="width:' + rate + '%"></i></div><span>' + gotAll + ' / ' + needAll + '칸</span></button>' +
        '<button class="h-tile" data-go="score"><small>🏆 오늘 1등</small><b class="txt">' + (top ? esc(top.name) : '–') + '</b><span>' + (top ? top.total + '점 · ' + (pubToday ? '발표함 ✓' : '아직 발표 전') : Object.keys(groups).length ? '아직 점수가 없어요' : '이 달 모둠을 먼저 정해 주세요') + '</span></button>' +
        '<button class="h-tile" data-go="bank"><small>🎯 반 목표</small>' + (goal ? '<b>' + Math.min(100, Math.round(((goal.now || 0) / (goal.target || 1)) * 100)) + '<em>%</em></b><div class="bar"><i style="width:' + Math.min(100, Math.round(((goal.now || 0) / (goal.target || 1)) * 100)) + '%"></i></div><span>' + esc(goal.title) + ' · ' + (goal.now || 0) + '/' + goal.target + ' MKL</span>' : '<b class="txt">–</b><span>💰 MKL › 목표·시즌에서 반 목표를 정해 보세요</span>') + '</button>';

      // ----- ③ 보드 -----
      const bcards = rows.map((r) => {
        const p = r.need.length ? Math.round((r.done.length / r.need.length) * 100) : 100, all = r.need.length && !r.todo.length;
        const names = r.todo.length ? r.todo.slice(0, 14).map((s) => '<span class="' + (r.ask.includes(s) ? 'ask' : '') + '">' + (r.ask.includes(s) ? '🙋 ' : '') + esc(s.name) + '</span>').join('') + (r.todo.length > 14 ? '<span class="more">+' + (r.todo.length - 14) + '</span>' : '') : '';
        return '<button class="h-board' + (all ? ' all' : '') + '" data-b="' + r.b.bid + '">' +
          '<div class="hb-top"><i>' + esc(all ? (r.b.done || '✅') : (r.b.emoji || '📝')) + '</i><b>' + esc(r.b.title || '') + '</b>' + (r.b.daily ? '<span class="chip">매일</span>' : r.b.date ? '<span class="chip">' + esc(r.b.date.slice(5).replace('-', '/')) + '</span>' : '') + '<em>' + r.done.length + '/' + r.need.length + '</em></div>' +
          '<div class="bar"><i style="width:' + p + '%"></i></div>' +
          '<div class="hb-names">' + (all ? '<span class="okk">모두 했어요 🎉</span>' : r.need.length ? '<small>아직:</small>' + names : '<small>해당 학생이 없어요</small>') + '</div></button>';
      }).join('');

      // ----- ④ 다른 앱 -----
      const th = meta.thub || {}, hc = (meta.hub || {}).code;
      const apps = [['writing', '✍️', '글쓰기', '../mindwriting/?teacher=1'], ['bell', '🔔', '골든벨', '../goldenbell/host.html'], ['island', '🏝️', '몽몽섬', '../monstudy/teacher.html' + (hc ? '?code=' + encodeURIComponent(hc) : '')], ['team', '🎉', '팀게임', '../teamgamewagle/host.html']]
        .filter((a) => th[a[0]] !== false).map((a) => '<a class="h-app" href="' + a[3] + '" target="_blank" rel="noopener"><i>' + a[1] + '</i>' + a[2] + '</a>').join('');

      el.innerHTML =
        '<div class="h-hello"><div><h2 class="jua">' + (now.getMonth() + 1) + '월 ' + now.getDate() + '일 ' + WD[now.getDay()] + '요일</h2>' +
        '<p class="muted small">' + esc(meta.name || '우리반') + ' · 학생 ' + st.length + '명' + (off ? ' · <b class="warn-text">오늘은 쉬는 날(' + esc(typeof off === 'string' ? off : '휴일') + ')</b>' : '') + '</p></div>' +
        '<div class="h-quick"><button class="btn primary" id="hMemo">📢 알림장 올리기</button><button class="btn" id="hNew">＋ 새 보드</button><button class="btn" id="hKiosk" title="전자칠판에 체크보드만 띄워 학생이 직접 눌러요">🖥️ 칠판 모드</button><button class="btn" data-go="att">📋 출결 넣기</button><button class="btn" data-go="score">🎁 보너스·점수</button></div></div>' +
        (alerts.length ? '<div class="h-alerts">' + alerts.join('') + '</div>' : '') +
        '<div class="h-tiles">' + tiles + '</div>' +
        '<h3 class="sub h-sub">오늘 할 체크 <span class="muted small">— 누르면 그 보드가 열려요' + (absent.length ? ' · 결석 ' + absent.length + '명은 빼고 셌어요' : '') + '</span></h3>' +
        (rows.length ? '<div class="h-boards">' + bcards + '</div>' : '<div class="card empty"><b>📭</b>지금 열려 있는 보드가 없어요.<br><button class="btn primary" id="hNew2" style="margin-top:10px">＋ 새 보드 만들기</button></div>') +
        (apps ? '<h3 class="sub h-sub">다른 앱 열기 <span class="muted small">— 새 탭</span></h3><div class="h-apps">' + apps + '</div>' : '');

      el.querySelectorAll('[data-go]').forEach((x) => (x.onclick = () => T.go(x.dataset.go)));
      el.querySelectorAll('[data-pv]').forEach((x) => (x.onclick = () => T.portalOpen(x.dataset.pv)));
      el.querySelectorAll('[data-b]').forEach((x) => (x.onclick = () => { T.go('boards'); T.openBoard(x.dataset.b); }));
      const nb = () => { T.go('boards'); T.boardEditor(); };
      if ($('hMemo')) $('hMemo').onclick = () => { T.go('boards'); T.memoPost(); };
      if ($('hKiosk')) $('hKiosk').onclick = () => T.kioskEnter();
      if ($('hNew')) $('hNew').onclick = nb; if ($('hNew2')) $('hNew2').onclick = nb;
    },
  };

  /** 📱 휴대폰 아래 메뉴의 [더보기]: 명단·자리·MKL·설정 + 다른 앱 */
  T.moreMenu = () => {
    const ord = navOrder(((T.d.meta || {}).nav || {}).t, NAV_T);   // 🔀 설정에서 정한 메뉴 순서대로
    const items = [['portal', '🏫', '학급'], ['roster', '👥', '명단·모둠'], ['seats', '🪑', '자리 배치'], ['bank', '💰', 'MKL'], ['settings', '⚙️', '설정']].sort((a, b) => ord.indexOf(a[0]) - ord.indexOf(b[0]));
    const ext = Array.from(document.querySelectorAll('#nav a.ext')).filter((a) => !a.hidden).map((a) => '<a class="m-item" href="' + a.getAttribute('href') + '" target="_blank" rel="noopener"><i>' + a.querySelector('i').textContent + '</i>' + esc(a.querySelector('span').textContent) + ' ↗</a>').join('');
    const m = T.modal('<h2>더보기</h2><div class="m-grid">' + items.map((x) => '<button class="m-item' + (T.page === x[0] ? ' on' : '') + '" data-mp="' + x[0] + '"><i>' + x[1] + '</i>' + x[2] + '</button>').join('') + '</div>' +
      (ext ? '<h3 class="sub">다른 앱 (새 탭)</h3><div class="m-grid">' + ext + '</div>' : '') + '<div class="row end" style="margin-top:12px"><button class="btn" data-close>닫기</button></div>', 'more-menu');
    m.querySelectorAll('[data-mp]').forEach((b) => (b.onclick = () => { m.close(); T.go(b.dataset.mp); }));
  };
})();
