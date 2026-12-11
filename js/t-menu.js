/**
 * 우리반 체크보드 — 교사 화면 메뉴 (2026-12-12 개편: '계기판 + 5묶음')
 *
 * 예전에는 위 메뉴 9개 + 다른 앱 4개 + 🏫 학급 안 9칸이 한꺼번에 보여 조잡했다. →
 *   위 메뉴   : 🏠 홈 + 묶음 5개(매일 · 알림·소통 · 학급 운영 · 수업 도구 · 관리)
 *   둘째 줄   : 지금 묶음의 메뉴들(#subnav) — 홈·메뉴 화면에서는 안 보임
 *   메뉴 화면 : T.pages.menu — 묶음 하나(또는 전체)의 메뉴를 한 줄씩, 지금 상태 한마디와 함께
 *   폰 아래   : 홈 · 체크보드 · 출결 · 메뉴 (#bnav)
 * 화면(페이지)과 기능은 그대로다. 들어가는 길만 바꾼 것 — T.go(p)·T.portalOpen(sec) 은 예전처럼 쓴다.
 *
 * 묶음에 넣는 것 = {k, i(그림), n(이름), p(페이지) | sec(🏫 학급 안 칸) | act(바로 하는 일) | href(다른 앱), st(상태 한마디), nb(빨간 숫자)}
 * 새 메뉴·새 학급 칸을 만들면 아래 GROUPS 에 넣는다(안 넣으면 들어갈 길이 없다).
 */
(function () {
  'use strict';
  const P = () => T.d.portal || {};
  const today = () => todayStr();
  const cnt = (o) => Object.keys(o || {}).length;

  /** 지금 손봐야 할 것 세기 — 홈 계기판·묶음 빨간 숫자가 같이 쓴다 */
  T.todo = () => {
    const day = today(), st = T.students(), B = T.d.boards || {};
    const here = st.filter((s) => !absentOn(T.d.att, s.sid, day));
    let ask = 0, askBid = null;
    Object.keys(B).forEach((bid) => {
      const b = Object.assign({ bid }, B[bid]);
      if (b.archived || b.closed || !isDual(b)) return;
      here.forEach((s) => {
        if (isSkip(T.d.skip, bid, s.sid)) return;
        const c = b.daily ? ((((T.d.days || {})[bid] || {})[day] || {})[s.sid]) : (((T.d.checks || {})[bid] || {})[s.sid]);
        if (c && c.d === true && c.t !== true) { ask++; askBid = askBid || bid; }
      });
    });
    const waits = [];
    Object.entries((T.d.bank || {}).orders || {}).forEach(([sid, os]) => Object.values(os || {}).forEach((o) => { if (o && o.state === 'wait') waits.push(sid); }));
    const pc = T.portalCount ? T.portalCount() : { praise: 0, box: 0, chat: 0 };
    const denied = [T.bankDenied && '💰 MKL', T.attDenied && '📋 출석부', T.skipDenied && '🙅 해당 없음', T.portalDenied && '🏫 학급', T.arcDenied && '📚 점수 기록'].filter(Boolean);
    return { ask, askBid, waits, praise: pc.praise, box: pc.box, chat: pc.chat || 0, denied };
  };

  /** 묶음 5개. 상태 한마디(st)는 그릴 때마다 계산한다 */
  function groups() {
    const td = T.todo(), day = today(), st = T.students(), p = P(), meta = T.d.meta || {};
    const B = T.d.boards || {}, openB = Object.values(B).filter((b) => b && !b.archived && !b.closed).length;
    const att = Object.values((T.d.att || {})[day] || {}), abs = att.filter((a) => a && a.t === 'abs').length;
    const rooms = Object.values(p.chat || {}), votes = Object.values(p.votes || {}).filter((v) => v && v.open === true).length;
    const evs = Object.values(p.events || {}).filter((e) => e && e.date >= day).length;
    const th = meta.thub || {}, hc = (meta.hub || {}).code;
    const ext = [['writing', '✍️', '마음 쑥쑥 글쓰기', '../mindwriting/?teacher=1'], ['bell', '🔔', '골든벨 진행', '../goldenbell/host.html'], ['island', '🏝️', '몽몽 카드섬 현황판', '../monstudy/teacher.html' + (hc ? '?code=' + encodeURIComponent(hc) : '')], ['team', '🎉', '와글와글 팀게임 진행', '../teamgamewagle/host.html']]
      .filter((a) => th[a[0]] !== false).map((a) => ({ k: 'x-' + a[0], i: a[1], n: a[2], href: a[3], st: '새 탭으로 열려요' }));
    return [
      { g: 'daily', i: '✅', n: '매일', items: [
        { k: 'boards', i: '✅', n: '체크보드', p: 'boards', st: '열린 보드 ' + openB + '개' + (td.ask ? ' · 확인 기다림 ' + td.ask : ''), nb: td.ask },
        { k: 'score', i: '🏆', n: '모둠 점수', p: 'score', st: (T.d.pub || {})[day] ? '오늘 점수 발표함 ✓' : '점수·보너스·발표' },
        { k: 'att', i: '📋', n: '출석부', p: 'att', st: att.length ? '결석 ' + abs + ' · 그 밖 ' + (att.length - abs) : '오늘 모두 출석' }] },
      { g: 'talk', i: '📣', n: '알림·소통', items: [
        { k: 'notice', i: '📌', n: '게시판', sec: 'notice', st: '공지 글 ' + cnt(p.notice) + '개' },
        { k: 'praise', i: '💌', n: '칭찬 우체통', sec: 'praise', st: td.praise ? '새 칭찬 ' + td.praise + '통' : '오고 간 칭찬 ' + cnt(p.praise) + '통' },
        { k: 'box', i: '📮', n: '건의함', sec: 'box', st: td.box ? '답장을 기다리는 글 ' + td.box + '개' : '새 글 없음', nb: td.box },
        { k: 'chat', i: '💬', n: '채팅방', sec: 'chat', st: '열린 방 ' + rooms.filter((r) => r && r.st === 'open').length + '개' + (td.chat ? ' · 신청 ' + td.chat : ''), nb: td.chat },
        { k: 'vote', i: '🗳️', n: '투표', sec: 'vote', st: votes ? '진행 중 ' + votes + '개' : '진행 중인 투표 없음' }] },
      { g: 'class', i: '🏫', n: '학급 운영', items: [
        { k: 'tt', i: '🗓️', n: '시간표·급식', sec: 'tt', st: '요일 시간표 · 전담 수업 · 급식' },
        { k: 'jobs', i: '🧹', n: '1인 1역', sec: 'jobs', st: '역할 ' + cnt((p.jobs || {}).list) + '개' },
        { k: 'cal', i: '📅', n: '달력', sec: 'cal', st: '다가오는 일정 ' + evs + '개' },
        { k: 'seats', i: '🪑', n: '자리 배치', p: 'seats', st: (T.d.seats || {})[T.M] ? '이 달 자리 저장됨' : '이 달 자리를 아직 안 정했어요' }] },
      { g: 'tools', i: '🎲', n: '수업 도구', items: [
        { k: 'pick', i: '🎲', n: '발표자 뽑기 · 짝 매칭', sec: 'pick', st: (p.match && p.match.at) ? '짝 매칭 진행 중' : '출석한 학생 중에서 뽑아요' },
        { k: 'kiosk', i: '🖥️', n: '칠판 모드', act: 'kiosk', st: '전자칠판에 체크보드만 띄워요' }].concat(ext) },
      { g: 'admin', i: '⚙️', n: '관리', items: [
        { k: 'roster', i: '👥', n: '명단·모둠', p: 'roster', st: '학생 ' + st.length + '명' },
        { k: 'bank', i: '💰', n: 'MKL', p: 'bank', st: td.waits.length ? '구매 신청 ' + td.waits.length + '건' : '통장 · 상점 · 반 목표', nb: td.waits.length },
        { k: 'settings', i: '⚙️', n: '설정', p: 'settings', st: td.denied.length ? '⚠️ 보안 규칙을 새로 게시해 주세요' : '반 이름 · QR · 백업 · 보안 규칙', nb: td.denied.length ? 1 : 0 }] },
    ].map((g) => Object.assign(g, { nb: g.items.reduce((a, x) => a + (x.nb || 0), 0) }));
  }
  T.menuGroups = groups;

  /** 지금 화면이 어느 묶음의 어느 메뉴인지 */
  function where() {
    const pg = T.page, sec = pg === 'portal' && T.portalSec ? T.portalSec() : null;
    for (const g of groups()) for (const it of g.items) if ((it.p && it.p === pg) || (it.sec && sec && it.sec === sec)) return { g, it };
    return null;
  }
  const badge = (n) => (n ? '<em class="nb">' + n + '</em>' : '');
  function open(it) {
    if (it.act === 'kiosk') { T.go('boards'); T.kioskEnter(); return; }
    if (it.sec) T.portalOpen(it.sec); else if (it.p) T.go(it.p);
  }
  const findItem = (k) => { for (const g of groups()) { const it = g.items.find((x) => x.k === k); if (it) return it; } return null; };
  let menuG = null;   // 메뉴 화면에서 보는 묶음(null = 전체)
  T.openGroup = (g) => { menuG = g || null; T.go('menu'); };

  /* ---------- 위 메뉴 · 둘째 줄 · 폰 아래 메뉴 (바뀐 때만 다시 그린다 — 데이터가 올 때마다 불린다) ---------- */
  const last = {};
  function put(id, html) { const el = $(id); if (!el || last[id] === html) return el; last[id] = html; el.innerHTML = html; return null; }
  T.drawNav = () => {
    if (!$('gnav')) return;
    const gs = groups(), w = where(), curG = T.page === 'home' ? 'home' : T.page === 'menu' ? (menuG || 'menu') : w ? w.g.g : '';
    if (!put('gnav', '<button data-g="home" class="' + (curG === 'home' ? 'on' : '') + '"><i>🏠</i><span>홈</span></button>' +
      gs.map((g) => '<button data-g="' + g.g + '" class="' + (curG === g.g ? 'on' : '') + '"><i>' + g.i + '</i><span>' + g.n + '</span>' + badge(g.nb) + '</button>').join('')))
      $('gnav').querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => (b.dataset.g === 'home' ? T.go('home') : T.openGroup(b.dataset.g))));
    // 둘째 줄: 지금 묶음의 메뉴들 (홈·메뉴 화면에서는 숨김)
    const sub = $('subnav');
    if (sub) {
      sub.classList.toggle('hidden', !w);
      if (w && !put('subnav', '<button class="sn-back" data-sg="' + w.g.g + '" title="' + esc(w.g.n) + ' 메뉴">‹ ' + w.g.i + ' ' + esc(w.g.n) + '</button>' +
        w.g.items.filter((x) => x.p || x.sec).map((x) => '<button data-sk="' + x.k + '" class="' + (x.k === w.it.k ? 'on' : '') + '">' + x.i + ' ' + esc(x.n) + badge(x.nb) + '</button>').join(''))) {
        sub.querySelector('[data-sg]').onclick = () => T.openGroup(w.g.g);
        sub.querySelectorAll('[data-sk]').forEach((b) => (b.onclick = () => open(findItem(b.dataset.sk))));
        const on = sub.querySelector('.on'); if (on && sub.scrollWidth > sub.clientWidth) sub.scrollLeft = Math.max(0, on.offsetLeft - sub.offsetLeft - (sub.clientWidth - on.offsetWidth) / 2);
      }
    }
    // 📱 폰 아래: 홈 · 체크보드 · 출결 · 메뉴
    const all = gs.reduce((a, g) => a + g.nb, 0), td = T.todo();
    const cur = T.page === 'home' ? 'home' : T.page === 'boards' ? 'boards' : T.page === 'att' ? 'att' : 'menu';
    if ($('bnav') && !put('bnav', [['home', '🏠', '홈', 0], ['boards', '✅', '체크보드', td.ask], ['att', '📋', '출결', 0], ['menu', '☰', '메뉴', all - td.ask]]
      .map((x) => '<button data-bn="' + x[0] + '" class="' + (cur === x[0] ? 'on' : '') + '"><i>' + x[1] + '</i><span>' + x[2] + '</span>' + badge(x[3]) + '</button>').join('')))
      $('bnav').querySelectorAll('[data-bn]').forEach((b) => (b.onclick = () => (b.dataset.bn === 'menu' ? T.openGroup(null) : T.go(b.dataset.bn))));
  };
  // 화면을 다시 그릴 때마다 메뉴(고른 칸·빨간 숫자)도 맞춘다
  const render0 = T.render;
  T.render = function () { render0.apply(T, arguments); requestAnimationFrame(T.drawNav); };

  /* ---------- 메뉴 화면: 묶음 하나(또는 전체)를 한 줄씩 ---------- */
  const row = (it) => {
    const inner = '<i>' + it.i + '</i><span><b>' + esc(it.n) + '</b><small>' + esc(it.st || '') + '</small></span>' + badge(it.nb) + '<em>' + (it.href ? '↗' : '›') + '</em>';
    return it.href ? '<a class="mn-row" href="' + it.href + '" target="_blank" rel="noopener">' + inner + '</a>' : '<button class="mn-row" data-mk="' + it.k + '">' + inner + '</button>';
  };
  T.pages.menu = {
    render(el) {
      const gs = groups(), one = gs.find((g) => g.g === menuG);
      el.innerHTML = one
        ? '<button class="mn-back" id="mnBack">‹ 홈</button><h2 class="jua mn-h">' + one.i + ' ' + esc(one.n) + '</h2><div class="mn-list">' + one.items.map(row).join('') + '</div>'
        : '<h2 class="jua mn-h">☰ 메뉴</h2>' + gs.map((g) => '<h3 class="mn-g">' + g.i + ' ' + esc(g.n) + '</h3><div class="mn-list">' + g.items.map(row).join('') + '</div>').join('');
      if ($('mnBack')) $('mnBack').onclick = () => T.go('home');
      el.querySelectorAll('[data-mk]').forEach((b) => (b.onclick = () => open(findItem(b.dataset.mk))));
    },
  };
  T.menuOpenItem = (k) => { const it = findItem(k); if (it) open(it); };
})();
