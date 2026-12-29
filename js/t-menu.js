/**
 * 우리반 체크보드 — 교사 화면 메뉴 (2026-12-12 개편: 묶음 5개 + 하위 메뉴)
 *
 * 예전에는 위 메뉴 9개 + 다른 앱 4개 + 🏫 학급 안 9칸이 한꺼번에 보여 조잡했다. →
 *   위 메뉴   : 🏠 홈 + 묶음 5개(매일 · 알림·소통 · 학급 운영 · 수업 도구 · 관리)   #gnav (폰은 화면 아래 #bnav, 같은 6칸)
 *   둘째 줄   : 지금 묶음의 하위 메뉴 #subnav — **묶음을 누르면 첫 하위 메뉴가 바로 열린다**(메뉴 고르는 화면을 따로 두지 않음)
 * 화면(페이지)과 기능은 그대로다. 들어가는 길만 바꾼 것 — T.go(p)·T.portalOpen(sec) 은 예전처럼 쓴다.
 *
 * 묶음에 넣는 것 = {k, i(그림), n(이름), p(페이지) | sec(🏫 학급 안 칸) | act(바로 하는 일) | href(다른 앱), nb(빨간 숫자)}
 * 새 메뉴·새 학급 칸을 만들면 아래 groups() 에 넣는다(안 넣으면 들어갈 길이 없다).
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
    const denied = [T.bankDenied && '💰 MKL', T.attDenied && '📋 출석부', T.moodDenied && '💭 감정 출석', T.workDenied && '🗂️ 내 업무', T.replyDenied && '📬 회신 내용', T.skipDenied && '🙅 해당 없음', T.portalDenied && '🏫 학급', T.arcDenied && '📚 점수 기록'].filter(Boolean);
    return { ask, askBid, waits, praise: pc.praise, box: pc.box, chat: pc.chat || 0, denied };
  };

  /** 묶음 5개. 상태 한마디(st)는 그릴 때마다 계산한다 */
  /** 🧭 메뉴 줄이기(2026-12-16): 설정에서 끈 메뉴(meta/tmenu/{k} = false)는 묶음에서 뺀다. all=true 면 끈 것도(설정 화면의 목록용).
      체크보드·설정은 끌 수 없다(돌아올 길이 없어짐). 끈 화면도 홈의 칸·알림을 누르면 열린다 — 길만 숨기는 것 */
  const KEEP = { boards: 1, settings: 1 };
  T.menuHidden = (k) => !KEEP[k] && ((T.d.meta || {}).tmenu || {})[k] === false;
  /** 🌱 첫 주 모드에 남기는 메뉴: 알림장·체크·점수·출석 + 게시판 + 명단·설정 */
  T.MENU_FIRST = ['boards', 'score', 'att', 'notice', 'roster', 'settings'];
  function groups(all) {
    const td = T.todo(), day = today(), st = T.students(), p = P(), meta = T.d.meta || {};
    const B = T.d.boards || {}, openB = Object.values(B).filter((b) => b && !b.archived && !b.closed).length;
    const att = Object.values((T.d.att || {})[day] || {}), abs = att.filter((a) => a && a.t === 'abs').length;
    const rooms = Object.values(p.chat || {}), votes = Object.values(p.votes || {}).filter((v) => v && v.open === true).length;
    const evs = Object.values(p.events || {}).filter((e) => e && e.date >= day).length;
    const th = meta.thub || {}, hc = (meta.hub || {}).code;
    const ext = [['writing', '✍️', '마음 쑥쑥 글쓰기', '../maeumwriting/?teacher=1'], ['bell', '🔔', '골든벨 진행', '../goldenbell/host.html'], ['island', '🏝️', '몽몽 카드섬 현황판', '../monstudy/teacher.html' + (hc ? '?code=' + encodeURIComponent(hc) : '')], ['team', '🎉', '와글와글 팀게임 진행', '../teamgamewagle/host.html'], ['sheet', '📚', '학습지 저장소 현황판', '../worksheet/teacher.html'], ['run', '🏃', '원리 달리기 현황 (몽몽섬 현황판 · 원정 학습 현황)', '../monstudy/teacher.html' + (hc ? '?code=' + encodeURIComponent(hc) : '') + '#progBox'], ['relay', '🔗', '이어하기 놀이 진행 (이어달리기·그리기·말하기)', '../relay/host.html'], ['lantern', '🏮', '열두 등불 교사 화면 (학급 협동 게임)', '../lantern/teacher.html']]
      .filter((a) => th[a[0]] !== false).map((a) => ({ k: 'x-' + a[0], i: a[1], n: a[2], href: a[3], st: '새 탭으로 열려요' }));
    return [
      { g: 'daily', i: '✅', n: '매일', items: [
        { k: 'boards', i: '✅', n: '체크보드', p: 'boards', st: '열린 보드 ' + openB + '개' + (td.ask ? ' · 확인 기다림 ' + td.ask : ''), nb: td.ask },
        { k: 'slot', i: '📬', n: '회신서 수납함', p: 'slot', st: T.slot && T.slot.slips().length ? '걷는 회신서 ' + T.slot.slips().length + '개' : '종이 회신서 걷기', nb: T.slot ? T.slot.dueCount() : 0 },
        { k: 'score', i: '🏆', n: '모둠 점수', p: 'score', st: (T.d.pub || {})[day] ? '오늘 점수 발표함 ✓' : '점수·보너스·발표' },
        { k: 'att', i: '📋', n: '출석부', p: 'att', st: att.length ? '결석 ' + abs + ' · 그 밖 ' + (att.length - abs) : '오늘 모두 출석' },
        { k: 'work', i: '🗂️', n: '내 업무', p: 'work', st: T.workCount ? T.workCount().label : '할 일 · 일정', nb: T.workCount ? T.workCount().due : 0 }] },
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
        { k: 'ins', i: '🫶', n: '우리 반 살펴보기', sec: 'ins', st: (T.insightCount && T.insightCount()) ? '살펴볼 친구 ' + T.insightCount() + '명 · 지난주 한눈에' : '살펴볼 친구 · 지난주 한눈에' },
        { k: 'seats', i: '🪑', n: '자리 배치', p: 'seats', st: (T.d.seats || {})[T.M] ? '이 달 자리 저장됨' : '이 달 자리를 아직 안 정했어요' }] },
      { g: 'tools', i: '🎲', n: '수업 도구', items: [
        { k: 'pick', i: '🎲', n: '발표자 뽑기 · 짝 매칭', sec: 'pick', st: (p.match && p.match.at) ? '짝 매칭 진행 중' : '발표자·순서를 뽑아요' },
        { k: 'mani', i: '🎁', n: '마니또', sec: 'mani', st: T.maniInfo ? T.maniInfo() : '한 바퀴 원으로 뽑아요' },
        { k: 'kiosk', i: '🖥️', n: '칠판 모드', act: 'kiosk', st: '전자칠판에 체크보드만 띄워요' }].concat(ext) },
      { g: 'admin', i: '⚙️', n: '관리', items: [
        { k: 'roster', i: '👥', n: '명단·모둠', p: 'roster', st: '학생 ' + st.length + '명' },
        { k: 'bank', i: '💰', n: 'MKL', p: 'bank', st: td.waits.length ? '구매 신청 ' + td.waits.length + '건' : '통장 · 상점 · 반 목표', nb: td.waits.length },
        { k: 'settings', i: '⚙️', n: '설정', p: 'settings', st: td.denied.length ? '⚠️ 보안 규칙을 새로 게시해 주세요' : '반 이름 · QR · 백업 · 보안 규칙', nb: td.denied.length ? 1 : 0 }] },
    ].map((g) => Object.assign(g, { items: all ? g.items : g.items.filter((x) => !T.menuHidden(x.k)) }))
      .filter((g) => g.items.length)
      .map((g) => Object.assign(g, { nb: g.items.reduce((a, x) => a + (x.nb || 0), 0) }));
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
    if (!it) return;
    if (it.act === 'kiosk') { T.go('boards'); T.kioskEnter(); return; }
    if (it.sec) T.portalOpen(it.sec); else if (it.p) T.go(it.p);
  }
  const findItem = (k) => { for (const g of groups()) { const it = g.items.find((x) => x.k === k); if (it) return it; } return null; };
  /** 묶음을 누르면 그 묶음의 **첫 메뉴가 바로 열린다**(둘째 줄에 나머지 메뉴). 사이에 '메뉴 고르는 화면'을 두지 않는다 */
  T.openGroup = (g) => { const x = groups().find((y) => y.g === g); if (!x) { T.go('home'); return; } open(x.items.find((it) => it.p || it.sec)); };

  /* ---------- 위 메뉴 · 둘째 줄(하위 메뉴) · 폰 아래 메뉴 (바뀐 때만 다시 그린다 — 데이터가 올 때마다 불린다) ---------- */
  const last = {};
  function put(id, html) { const el = $(id); if (!el || last[id] === html) return false; last[id] = html; el.innerHTML = html; return true; }
  const SHORT = { daily: '매일', talk: '소통', class: '학급', tools: '도구', admin: '관리' };   // 폰 아래 칸은 좁아서 짧게
  T.drawNav = () => {
    if (!$('gnav')) return;
    const gs = groups(), w = where(), curG = T.page === 'home' ? 'home' : w ? w.g.g : '';
    const cells = (short) => '<button data-g="home" class="' + (curG === 'home' ? 'on' : '') + '"><i>🏠</i><span>홈</span></button>' +
      gs.map((g) => '<button data-g="' + g.g + '" class="' + (curG === g.g ? 'on' : '') + '"><i>' + g.i + '</i><span>' + (short ? SHORT[g.g] : g.n) + '</span>' + badge(g.nb) + '</button>').join('');
    const bind = (id) => $(id).querySelectorAll('[data-g]').forEach((b) => (b.onclick = () => (b.dataset.g === 'home' ? T.go('home') : T.openGroup(b.dataset.g))));
    if (put('gnav', cells(false))) bind('gnav');
    if ($('bnav') && put('bnav', cells(true))) bind('bnav');   // 📱 폰 아래: 위 메뉴와 같은 6칸
    // 둘째 줄: 지금 묶음의 하위 메뉴 (홈에서는 숨김). 칠판 모드·다른 앱처럼 '화면이 아닌 것'도 여기 단추로
    const sub = $('subnav'); if (!sub) return;
    sub.classList.toggle('hidden', !w);
    if (!w) return;
    const rail = subRail(sub);
    const html = w.g.items.map((x) => (x.href
      ? '<a class="sn-x" href="' + x.href + '" target="_blank" rel="noopener">' + x.i + ' ' + esc(x.n) + ' ↗</a>'
      : '<button data-sk="' + x.k + '" class="' + (x.k === w.it.k ? 'on' : '') + (x.act ? ' sn-x' : '') + '">' + x.i + ' ' + esc(x.n) + badge(x.nb) + '</button>')).join('');
    const key = w.g.g + '|' + w.it.k;          // 묶음·고른 메뉴가 바뀔 때만 고른 칸으로 민다
    if (last.subRail !== html) {
      const keep = rail.scrollLeft;            // 빨간 숫자만 바뀌어 다시 그릴 때는 밀어 둔 자리 그대로(되감기 없음)
      last.subRail = html; rail.innerHTML = html; rail.scrollLeft = keep;
      rail.querySelectorAll('[data-sk]').forEach((b) => (b.onclick = () => open(findItem(b.dataset.sk))));
    }
    if (last.subKey !== key) {
      const sameGroup = last.subKey && last.subKey.split('|')[0] === w.g.g;
      last.subKey = key;
      if (!sameGroup) rail.scrollLeft = 0;     // 다른 묶음으로 오면 처음부터
      const on = rail.querySelector('.on');
      if (on && !sameGroup) { const r = on.offsetLeft + on.offsetWidth - rail.clientWidth; if (r > 0) rail.scrollLeft = r + 40; }
    }
    subArrows(sub);
  };
  /* ◀ ▶ 하위 메뉴 넘기기 (2026-12-21, PC 는 옆으로 밀 수 없어서) — 단추는 한 번만 만들고, 안쪽 줄(.sn-rail)만 바꾼다 */
  function subRail(sub) {
    let rail = sub.querySelector('.sn-rail');
    if (rail) return rail;
    sub.innerHTML = '<button class="sn-arr l" type="button" aria-label="앞 메뉴 보기" hidden>‹</button><div class="sn-rail"></div><button class="sn-arr r" type="button" aria-label="뒤 메뉴 보기" hidden>›</button>';
    rail = sub.querySelector('.sn-rail');
    const step = (d) => rail.scrollBy({ left: d * Math.max(200, rail.clientWidth * 0.7), behavior: 'smooth' });
    sub.querySelector('.sn-arr.l').onclick = () => step(-1);
    sub.querySelector('.sn-arr.r').onclick = () => step(1);
    rail.addEventListener('scroll', () => subArrows(sub), { passive: true });
    // 마우스 휠(위아래)로도 옆으로 넘어가게 — 넘칠 때만, 끝에 닿으면 화면이 내려가게 둔다
    rail.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || rail.scrollWidth <= rail.clientWidth) return;
      const max = rail.scrollWidth - rail.clientWidth, at = rail.scrollLeft;
      if ((e.deltaY > 0 && at >= max - 1) || (e.deltaY < 0 && at <= 0)) return;
      e.preventDefault(); rail.scrollLeft = at + e.deltaY;
    }, { passive: false });
    addEventListener('resize', () => subArrows(sub));
    return rail;
  }
  function subArrows(sub) {
    const rail = sub.querySelector('.sn-rail'); if (!rail) return;
    const max = rail.scrollWidth - rail.clientWidth, over = max > 2;
    const L = sub.querySelector('.sn-arr.l'), R = sub.querySelector('.sn-arr.r');
    L.hidden = !over || rail.scrollLeft <= 2; R.hidden = !over || rail.scrollLeft >= max - 2;
    sub.classList.toggle('sn-over', over);
  }
  // 화면을 다시 그릴 때마다 메뉴(고른 칸·빨간 숫자)도 맞춘다
  const render0 = T.render;
  T.render = function () { render0.apply(T, arguments); requestAnimationFrame(T.drawNav); };
  T.menuOpenItem = (k) => open(findItem(k));
})();
