/**
 * 우리반 체크보드 — 학생 화면
 *
 * 상태 흐름
 *   boot ─▶ (연결 정보 없음) noConfig
 *        ─▶ 이 기기가 이미 로그인? ─예─▶ main
 *                                 └아니오─▶ pick(이름 고르기) ─▶ PIN 있음? ─예─▶ pin(4자리) ─▶ main
 *                                                                     └아니오─▶ newPin(정하기·한 번 더) ─▶ main
 *   main: [보드 탭들 …] + [🏆 우리 모둠] + [💰 MKL]  ·  로그아웃 → pick
 *   MKL: 보드를 다 채우면 MKL 적립(앱 'check', 하루 상한), 통장·상점(구매 신청 → 선생님 승인)
 *
 * 보드 종류
 *   - 한 번 체크(hw): 큰 버튼. 체크 전 아이콘(icon) → 체크 뒤 아이콘(done) + 보드 소리(sound, 우유는 음메~)
 *   - 매일 보드(daily): 오늘 날짜 칸만 체크 (days/{보드}/{오늘}/{나})
 *   - 항목별(notice): 통신문 항목마다 체크
 *   - 증빙(proof 'opt'|'req'): 사진(작게 줄여 저장)·링크(영상 등)·메모. 필수면 증빙을 내야 체크된다
 *
 * 학생이 읽을 수 있는 것: 반 이름, 명단(번호·이름), PIN을 정했는지(pinset), 보드, 모둠 구성, 공개된 점수(pub), "내" 체크·증빙
 * 학생이 쓸 수 있는 것: 처음 한 번 내 PIN(pins·pinset), bind/{내 uid}, 내 체크·증빙 (마감 안 된 보드만)
 */
(function () {
  'use strict';
  let FB = null;
  const S = {
    sid: null, meta: {}, roster: {}, boards: null, mine: {}, proof: {}, proofImg: {}, months: {}, pub: {},
    tab: null,   /* 들어올 때는 늘 🏠 오늘부터(포털) — 예전에는 마지막에 보던 탭 */ offs: [], chkOffs: {}, today: todayStr(),
    bank: { apps: {}, shop: {}, sold: {}, goal: null, ledger: {}, daily: {}, orders: {}, season: {} }
  };
  const app = () => $('app');
  const month = () => (S.meta && S.meta.month) || monthKey();
  const iconOf = (b, done) => (done ? b.done || '✅' : b.emoji || (b.kind === 'notice' ? '📄' : '📘'));

  /* ---------- 시작 ---------- */
  window.fbReady.then(async (fb) => {
    FB = fb;
    document.addEventListener('pointerdown', () => SFX.unlock(), { once: true });
    const b = await FB.get('bind/' + FB.uid).catch(() => null);
    if (b && b.s && (await probe(b.s))) { S.sid = b.s; startMain(); }
    else pickScreen();
  }, (e) => {
    app().innerHTML = '<div class="fail"><b style="font-size:54px">🔌</b><h2>연결 정보가 없어요</h2>' +
      '<p class="muted">선생님께 받은 주소(QR)로 다시 들어와 주세요.</p><p class="small muted">' + esc(e && (e.code || e.message)) + '</p></div>';
  });
  // 자정이 지나면 매일 보드의 '오늘' 칸을 바꾼다
  setInterval(() => { if (S.today !== todayStr()) { S.today = todayStr(); if (S.sid) { Object.values(S.chkOffs).forEach((f) => f()); S.chkOffs = {}; S.mine = {}; syncChecks(); } } }, 60000);

  /** 이 기기의 로그인이 아직 유효한지 (PIN이 바뀌거나 지워지면 규칙이 막는다) */
  function probe(sid) { return FB.get('checks/_probe/' + sid).then(() => true, () => false); }

  /* ---------- 이름 고르기 ---------- */
  async function pickScreen() {
    stopAll();
    const [meta, roster] = await Promise.all([FB.get('meta').catch(() => null), FB.get('roster').catch(() => null)]);
    S.meta = meta || {};
    const list = Object.keys(roster || {}).map((k) => Object.assign({ sid: k }, roster[k])).filter((x) => x.active !== false).sort((a, b) => a.no - b.no);
    if (!list.length) {
      app().innerHTML = '<div class="fail"><b style="font-size:54px">📋</b><h2>아직 명단이 없어요</h2><p class="muted">선생님이 명단을 올리면 여기에 이름이 나와요.</p>' +
        '<button class="btn primary" id="re">다시 보기</button></div>';
      $('re').onclick = pickScreen; return;
    }
    app().innerHTML =
      '<header class="s-top"><h1 class="jua">✅ ' + esc(S.meta.name || '우리반 체크보드') + '</h1><p class="muted">내 이름을 눌러 주세요</p></header>' +
      '<div class="name-grid">' + list.map((x) => '<button class="name-btn" data-s="' + x.sid + '"><b>' + x.no + '</b>' + esc(x.name) + '</button>').join('') + '</div>';
    app().querySelectorAll('.name-btn').forEach((b) => {
      b.onclick = async () => {
        const st = list.find((x) => x.sid === b.dataset.s);
        let has;
        try { has = await FB.get('pinset/' + st.sid); }
        catch (e) { return toast('연결이 불안정해요. 잠시 뒤 다시 눌러 주세요.'); }   // 못 읽었는데 '처음' 화면으로 보내지 않는다
        has ? pinScreen(st) : newPinScreen(st);
      };
    });
  }

  /** 숫자 패드 화면 (PIN 입력·만들기 공용). onFull(v)가 false를 돌려주면 흔들고 지운다 */
  function padScreen(st, title, sub, onFull) {
    let v = '';
    app().innerHTML =
      '<div class="pin-wrap fadein"><button class="btn ghost sm back" id="back">← 이름 다시 고르기</button>' +
      '<h2 class="jua">' + st.no + '번 ' + esc(st.name) + '</h2><p class="pin-title">' + title + '</p><p class="muted small">' + sub + '</p>' +
      '<div class="dots" id="dots">' + '<i></i>'.repeat(4) + '</div><p class="pin-msg" id="msg"></p>' +
      '<div class="pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map((k) => k === '' ? '<span></span>' : '<button data-k="' + k + '">' + k + '</button>').join('') + '</div></div>';
    $('back').onclick = pickScreen;
    const draw = () => $('dots').querySelectorAll('i').forEach((d, i) => d.classList.toggle('on', i < v.length));
    const fail = (m) => { v = ''; draw(); $('msg').textContent = m; $('dots').classList.remove('shake'); void $('dots').offsetWidth; $('dots').classList.add('shake'); };
    app().querySelectorAll('.pad button').forEach((b) => {
      b.onclick = async () => {
        const k = b.dataset.k;
        if (k === '⌫') v = v.slice(0, -1); else if (v.length < 4) v += k;
        draw(); $('msg').textContent = '';
        if (v.length === 4) { const r = await onFull(v); if (typeof r === 'string') fail(r); }
      };
    });
  }

  function pinScreen(st) {
    padScreen(st, '내 비밀번호 4자리', '잊어버렸으면 선생님께 말씀드려요.', async (v) => {
      try { await FB.set('bind/' + FB.uid, { s: st.sid, p: v }); S.sid = st.sid; SFX.ding(); startMain(); }
      catch (e) { return '비밀번호가 달라요. 다시 눌러 주세요.'; }
    });
  }

  /** 처음 들어온 학생: PIN을 직접 정한다 (두 번 넣어 확인) */
  function newPinScreen(st) {
    padScreen(st, '🎉 처음이네요! 비밀번호 4자리를 정해요', '다음부터 이 숫자로 들어와요. 친구에게 알려 주지 마세요.', (v) => {
      if (/^(\d)\1{3}$/.test(v) || '0123456789'.indexOf(v) >= 0 || '9876543210'.indexOf(v) >= 0) return '1111, 1234처럼 쉬운 숫자는 안 돼요.';
      padScreen(st, '한 번 더 눌러 주세요', '방금 정한 비밀번호를 똑같이', async (v2) => {
        if (v2 !== v) { setTimeout(() => newPinScreen(st), 900); return '처음과 달라요. 다시 정해요.'; }
        try {
          // PIN·PIN 정함 표시·로그인을 한 번에 (규칙: PIN이 아직 없을 때만)
          await FB.update('', { ['pins/' + st.sid]: v, ['pinset/' + st.sid]: true, ['bind/' + FB.uid]: { s: st.sid, p: v } });
          S.sid = st.sid; SFX.fanfare(); FX.confetti(80); toast('비밀번호를 정했어요! 꼭 기억해요.'); startMain();
        } catch (e) {
          // 거절된 까닭 나누기: 다른 기기가 방금 정했으면 PIN 입력으로, 아니면(예전에 선생님이 미리 만든 PIN 등) 선생님께
          const set = await FB.get('pinset/' + st.sid).catch(() => null);
          if (set) { toast('이미 비밀번호가 정해져 있어요. 비밀번호를 넣어 주세요.'); pinScreen(st); }
          else { toast('지금은 비밀번호를 정할 수 없어요. 선생님이 선생님 화면을 한 번 열면 바로 정할 수 있어요. 🙋', 6000); pickScreen(); }
        }
      });
    });
  }

  /* ---------- 메인 ---------- */
  function stopAll() {
    S.offs.forEach((f) => f && f()); S.offs = [];
    Object.values(S.chkOffs).forEach((f) => f && f()); S.chkOffs = {};
    S.mine = {}; S.skip = {}; S.proof = {}; S.proofImg = {}; S.boards = null; S.qtry = {}; S.qa = {}; S.qres = {}; S.qBusy = false;
    S.bank = { apps: {}, shop: {}, sold: {}, goal: null, ledger: {}, daily: {}, orders: {}, season: {} };
  }

  function startMain() {
    stopAll();
    app().innerHTML =
      '<header class="s-bar"><div class="who" id="who"></div><button class="btn ghost sm" id="out">로그아웃</button></header>' +
      '<nav class="hub" id="hub"></nav><div class="tabs-wrap stu"><button type="button" class="tabs-arrow" id="tabL" title="앞쪽">◀</button><nav class="tabs" id="tabs"></nav><button type="button" class="tabs-arrow" id="tabR" title="뒤쪽">▶</button></div><nav class="tabs sub" id="subtabs" hidden></nav><section id="view"></section><nav class="s-bnav" id="bnav" aria-label="메뉴"></nav>';
    // 🖱 PC(마우스): 탭 줄 양 끝 ◀ ▶ 로 한 화면씩 넘기기 (아이패드·휴대폰은 CSS 가 숨기고 손가락 밀기 그대로)
    {
      const x = $('tabs'), w = x.parentNode, L = $('tabL'), Rb = $('tabR');
      const go = (d) => x.scrollBy({ left: d * Math.max(140, x.clientWidth * 0.8), behavior: 'smooth' });
      L.onclick = () => go(-1); Rb.onclick = () => go(1);
      S.tabUpd = () => { const ov = x.scrollWidth > x.clientWidth + 2; w.classList.toggle('ovf', ov); L.disabled = !ov || x.scrollLeft < 4; Rb.disabled = !ov || x.scrollLeft + x.clientWidth > x.scrollWidth - 4; };
      x.addEventListener('scroll', S.tabUpd, { passive: true });
      window.addEventListener('resize', S.tabUpd);
      // 마우스 휠을 옆으로
      x.addEventListener('wheel', (e) => { if (x.scrollWidth <= x.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; x.scrollLeft += e.deltaY; e.preventDefault(); }, { passive: false });
    }
    $('out').onclick = async () => {
      if (!(await ask('로그아웃할까요?\n다시 들어올 때 비밀번호가 필요해요.', '로그아웃'))) return;
      await FB.remove('bind/' + FB.uid).catch(() => {});
      S.sid = null; store.del('tab'); pickScreen();
    };
    S.offs.push(FB.on('meta', (v) => { S.meta = v || {}; renderAll(); }));
    S.offs.push(FB.on('roster', (v) => {
      S.roster = v || {};
      if (!S.roster[S.sid] || S.roster[S.sid].active === false) { toast('명단이 바뀌었어요. 이름을 다시 골라 주세요.'); FB.remove('bind/' + FB.uid).catch(() => {}); pickScreen(); return; }
      renderAll();
    }));
    S.offs.push(FB.on('boards', (v) => { S.boards = v || {}; syncChecks(); renderAll(); }));
    S.offs.push(FB.on('types', (v) => { S.types = v || {}; renderAll(); }, () => {}));   // 묶음 탭 이름(체크 종류) — 못 읽어도 보드 이름으로 대신
    S.offs.push(FB.on('months', (v) => { S.months = v || {}; renderAll(); }));
    S.offs.push(FB.on('pub', (v) => { S.pub = v || {}; renderAll(); }));
    // MKL 학급 은행: 앱 상한·상점·재고·반 목표 + 내 장부·내 오늘 적립·내 구매 신청
    S.bankGot = {}; S.bankErr = false;
    const bk = (k, p) => S.offs.push(FB.on(p, (v) => {
      S.bank[k] = v || (k === 'goal' ? null : {}); S.bankGot[k] = true;
      if (S.tab === 'mkl' || k === 'ledger') renderAll();
      syncEarn();
    }, () => {
      // 시즌(bank/season)은 없어도 되는 칸 — 옛 규칙이라 못 읽으면 '시즌 시작 없음'으로 보고 넘어간다
      if (k === 'season') { S.bank.season = {}; S.bankGot.season = true; syncEarn(); return; }
      if (k === 'games') { S.bank.games = {}; return; }
      if (k === 'cafe') { S.bank.cafe = {}; return; }   // ☕ 카페 시간대 — 옛 규칙이면 없는 것으로
      S.bankErr = true; if (S.tab === 'mkl') renderAll();
    }));
    bk('apps', 'bank/apps'); bk('shop', 'bank/shop'); bk('sold', 'bank/sold'); bk('goal', 'bank/goal'); bk('season', 'bank/season');
    // 🎲 반 보드게임 목록 — 못 읽어도(옛 규칙) MKL 은 그대로 (아래 bkErr 에서 넘김)
    bk('games', 'bank/games');
    bk('cafe', 'bank/cafe');   // ☕ 보드게임 카페 이용권의 시간대·카페 번호
    bk('ledger', 'bank/ledger/' + S.sid); bk('daily', 'bank/daily/' + S.sid); bk('orders', 'bank/orders/' + S.sid);
    // 🏫 학급 포털(오늘·우리 반·내 기록) — js/s-portal.js. 못 불러와도 체크보드는 그대로
    if (window.SP) SP.start({ FB, S, render: renderAll, badges: clsBadge, bankCtx: () => bankCtx(),
      go: (t) => { S.tab = t; S.memoPick = null; store.set('tab', S.tab); syncChecks(); renderAll(); },
      boards: () => visibleBoards().map((b) => ({ b, done: isDone(b), icon: iconOf(b, isDone(b)) })) });
    // ⚔️ 골든벨 1대1 대결 신청 알림 — js/s-duel.js. 친구가 골든벨에서 나에게 신청하면 이 화면 위에 알림 창(받으면 골든벨이 새 창으로)
    if (window.SDuel) S.offs.push(SDuel.start({ FB, S }));
  }

  const chkPath = (b) => (b.daily ? 'days/' + b.bid + '/' + S.today + '/' + S.sid : 'checks/' + b.bid + '/' + S.sid);

  /** 보이는 보드마다 '내 체크'(+ 증빙)를 따로 듣는다 (보드 전체는 못 읽으니까) */
  function syncChecks() {
    const want = {};
    // 🙅 이 보드가 나에게 해당 없는지 (skip/{bid}/{내 sid} — 선생님이 정함, 남의 것은 못 읽음). 보이는지가 여기에 달려 있어 모든 보드를 듣는다
    // 규칙이 옛것이라 못 읽으면 해당 있음으로 본다(로그아웃하지 않음)
    allBoards().filter((b) => !b.archived).forEach((b) => {
      want['k:' + b.bid] = () => FB.on('skip/' + b.bid + '/' + S.sid, (v) => { const was = !!S.skip[b.bid]; S.skip[b.bid] = v === true; if (was !== S.skip[b.bid]) { syncChecks(); renderAll(); } }, () => {});
    });
    const shown = visibleBoards().concat(memoList().filter((b) => b.bid === S.memoPick));
    shown.forEach((b) => {
      want['c:' + b.bid] = () => FB.on(chkPath(b), (v) => { S.mine[b.bid] = v || null; renderAll(); syncEarn(); }, lost);
      // 📢 알림장: 내 퀴즈 도전 기록(몇 번째인지)
      if (b.kind === 'memo') want['q:' + b.bid] = () => FB.on('quizTry/' + b.bid + '/' + S.sid, (v) => { S.qtry[b.bid] = v || null; renderAll(); }, lost);
      if (b.proof && b.proof !== 'none') want['p:' + b.bid] = () => FB.on('proofs/' + b.bid + '/' + S.sid, (v) => { S.proof[b.bid] = v || null; renderAll(); }, lost);
    });
    Object.keys(S.chkOffs).forEach((k) => { if (!want[k]) { S.chkOffs[k](); delete S.chkOffs[k]; } });
    Object.keys(want).forEach((k) => { if (!S.chkOffs[k]) S.chkOffs[k] = want[k](); });
  }
  function lost() { toast('로그인이 풀렸어요. 다시 들어와 주세요.'); pickScreen(); }

  // ⏰ 예약 게시: pubAt 이 지나야 보인다 / 📢 알림장은 가장 최근 것 하나만 탭으로, 지난 것은 알림장 안의 목록(드롭다운)으로
  const published = (b) => !(b.pubAt > Date.now());
  const memoTime = (b) => b.pubAt || b.created || 0;
  // ⏰ 마감 시각이 지난 보드는 마감(closed)과 똑같이 다룬다 — 단추 잠금·'아직 할 보드' 수에서 빠짐
  const allBoards = () => Object.keys(S.boards || {}).map((k) => { const b = Object.assign({ bid: k }, S.boards[k]); b.closed = isShut(b); return b; });
  /** 학생이 볼 수 있는 알림장 전체(보관 포함), 최근 것부터 */
  function memoList() {
    return allBoards().filter((b) => b.kind === 'memo' && published(b) && !S.skip[b.bid]).sort((a, b) => memoTime(b) - memoTime(a) || String(b.date).localeCompare(String(a.date)));
  }
  function visibleBoards() {
    // 📢 알림장은 최신 하나만, 그것도 그날(또는 다음 날 것을 미리 올린) 것만 탭으로 — 날짜가 지나면 탭에서 빠지고 '📅 지난 알림장'으로 본다
    const latest = memoList().find((b) => !b.archived && memoDay(b) >= S.today);
    return allBoards().filter((b) => !b.archived && published(b) && !S.skip[b.bid] && (b.kind !== 'memo' || (latest && b.bid === latest.bid))).sort(boardSort);   // 🙅 해당 없는 보드는 안 보임   // 선생님이 정한 순서
  }
  /** 알림장 탭에서 지금 보여 줄 알림장(드롭다운으로 고른 지난 알림장, 없으면 최신) */
  function memoShown(b) {
    if (!b || b.kind !== 'memo' || !S.memoPick || S.memoPick === b.bid) return b;
    const p = memoList().find((x) => x.bid === S.memoPick);
    return p || b;
  }
  const isDone = (b) => { const c = cellScore(b, S.mine[b.bid], b.daily ? S.today : null); return c.max > 0 && c.got === c.max; };

  /** 🏫 우리 반 새 소식 숫자만 고치기 (위 탭 줄 + 폰 아래 메뉴) — 보고 있는 보드 화면은 다시 그리지 않는다 */
  function clsBadge() {
    const n = window.SP && SP.badge ? SP.badge() : 0;
    [document.querySelector('#tabs .tab[data-t="cls"]'), document.querySelector('#bnav [data-n="cls"]')].forEach((el) => {
      if (!el) return;
      let c = el.querySelector('.cnt');
      if (!n) { if (c) c.remove(); return; }
      if (!c) { c = document.createElement('span'); c.className = 'cnt left'; el.appendChild(c); }
      c.textContent = n;
    });
  }
  function renderAll() {
    if (!S.sid || !$('tabs') || S.boards === null) return;   // 보드를 아직 못 받았으면 기다린다
    if (document.querySelector('.modal-bg')) return;          // 증빙 창을 쓰는 중이면 다시 그리지 않는다
    const me = S.roster[S.sid]; if (!me) return;
    hubView();
    $('who').innerHTML = '<span class="no">' + me.no + '</span><b>' + esc(me.name) + '</b><span class="muted small">' + esc(S.meta.name || '') + '</span>';
    const bs = visibleBoards();
    const oldMemos = !bs.some((b) => b.kind === 'memo') && memoList().length > 0;   // 오늘 알림장 탭이 없으면 지난 알림장 보기 탭
    if (S.tab === 'memos' && !oldMemos) S.tab = null;
    const sp = window.SP ? SP : null;   // 🏫 학급 포털 탭(오늘·우리 반·내 기록)
    // 🔀 탭 순서는 선생님이 설정에서 정한다(meta/nav/s). 맨 앞 탭이 들어왔을 때 처음 보이는 화면 (체크보드가 맨 앞이면 아직 안 한 첫 보드)
    const navS = navOrder(((S.meta || {}).nav || {}).s, NAV_S).filter((k) => sp || (k !== 'home' && k !== 'cls' && k !== 'me'));
    const firstBoard = () => (bs.length ? (bs.find((b) => !isDone(b) && !b.closed) || bs[0]).bid : null);
    if (!S.tab || (S.tab !== 'team' && S.tab !== 'mkl' && S.tab !== 'memos' && !(sp && sp.isTab(S.tab)) && !bs.some((b) => b.bid === S.tab))) {
      const k0 = navS.find((k) => k !== 'boards' || bs.length) || 'team';
      S.tab = k0 === 'boards' ? firstBoard() : k0;
    }
    const spT = sp ? sp.tabsHtml(S.tab) : {};
    const left = bs.filter((b) => !isDone(b) && !b.closed).length;
    // 🗂️ 2단 탭: 윗줄 = 묶음(체크 종류), 같은 종류 보드가 여럿이면 아랫줄에 그 보드들
    const boardTab = (b, cls) => '<button class="tab bt' + (cls || '') + (S.tab === b.bid ? ' on' : '') + (isDone(b) ? ' done' : '') + '" data-t="' + b.bid + '">' + esc(iconOf(b, isDone(b))) + ' ' + esc(b.title) + '</button>';
    const groups = boardGroups(bs, S.types);
    const curG = groups.find((g) => g.boards.some((b) => b.bid === S.tab));
    S.catSel = S.catSel || {};
    if (curG) S.catSel[curG.key] = S.tab;
    const boardsHtml = groups.map((g) => {
      if (g.boards.length === 1) return boardTab(g.boards[0]);
      const n = g.boards.filter((b) => !isDone(b) && !b.closed).length;   // 아직 할 보드 수
      return '<button class="tab bt cat' + (g === curG ? ' on' : '') + (n ? '' : ' done') + '" data-c="' + esc(g.key) + '">' + esc(g.icon) + ' ' + esc(g.name) +
        (n ? '<span class="cnt left">' + n + '</span>' : '') + '<span class="caret">▾</span></button>';
    }).join('');
    const part = { boards: boardsHtml, home: spT.home || '', cls: spT.cls || '', me: spT.me || '',
      team: '<button class="tab' + (S.tab === 'team' ? ' on' : '') + '" data-t="team">🏆 우리 모둠</button>',
      mkl: '<button class="tab' + (S.tab === 'mkl' ? ' on' : '') + '" data-t="mkl">💰 MKL ' + BANK.balance(S.bank.ledger) + '</button>' };
    $('tabs').innerHTML = navS.map((k) => part[k]).join('') +
      (oldMemos ? '<button class="tab bt old' + (S.tab === 'memos' ? ' on' : '') + '" data-t="memos">📅 지난 알림장</button>' : '');
    // 📱 폰: 탭 줄이 옆으로 길어 보드 탭이 화면 밖으로 밀렸다(밀어야 보임) → 화면 아래에 큰 메뉴(오늘·우리 반·✅ 체크보드·모둠·MKL·내 기록)를 두고,
    //    위 탭 줄에는 보드만 남긴다(체크보드를 골랐을 때만 보임). 넓은 화면(아이패드·PC)에서는 CSS 가 이 메뉴를 숨긴다. 순서는 위 탭과 같이 선생님 설정대로.
    const onBoard = S.tab === 'memos' || bs.some((b) => b.bid === S.tab);
    if (onBoard) S.lastBoard = S.tab;
    document.body.classList.toggle('on-board', onBoard);
    const bn = $('bnav');
    if (bn) {
      const cnt = (n) => (n ? '<span class="cnt left">' + n + '</span>' : '');
      const cell = { home: ['🏠', '오늘', ''], cls: ['🏫', '우리 반', cnt(sp && sp.badge ? sp.badge() : 0)], boards: ['✅', '체크보드', cnt(left)], team: ['🏆', '우리 모둠', ''], mkl: ['💰', 'MKL', ''], me: ['📒', '내 기록', ''] };
      const ks = navS.filter((k) => k !== 'boards' || bs.length || oldMemos);
      bn.style.setProperty('--n', ks.length);
      bn.innerHTML = ks.map((k) => '<button data-n="' + k + '" class="' + ((k === 'boards' ? onBoard : S.tab === k) ? 'on' : '') + '"><i>' + cell[k][0] + '</i><span>' + cell[k][1] + '</span>' + cell[k][2] + '</button>').join('');
      bn.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => {
        const k = b.dataset.n;
        // 체크보드: 마지막에 보던 보드 → 없으면 아직 안 한 첫 보드 (보드가 없고 지난 알림장만 있으면 그리로)
        const t = k !== 'boards' ? k : (bs.some((x) => x.bid === S.lastBoard) ? S.lastBoard : (firstBoard() || 'memos'));
        S.tab = t; S.memoPick = null; store.set('tab', S.tab); syncChecks(); renderAll(); window.scrollTo(0, 0);
      }));
    }
    const sub = $('subtabs');
    if (sub) {
      const many = curG && curG.boards.length > 1;
      sub.hidden = !many;
      sub.innerHTML = many ? curG.boards.map((b) => boardTab(b, ' subt')).join('') : '';
    }
    const pick = (t) => { S.tab = t; S.memoPick = null; store.set('tab', S.tab); syncChecks(); renderAll(); };
    document.querySelectorAll('#tabs .tab[data-t], #subtabs .tab[data-t]').forEach((t) => { t.onclick = () => pick(t.dataset.t); });
    // 묶음을 누르면: 그 묶음에서 마지막에 본 보드 → 없으면 아직 안 한 첫 보드 → 첫 보드
    $('tabs').querySelectorAll('.tab[data-c]').forEach((t) => { t.onclick = () => {
      const g = groups.find((x) => x.key === t.dataset.c); if (!g) return;
      const b = g.boards.find((x) => x.bid === S.catSel[g.key]) || g.boards.find((x) => !isDone(x) && !x.closed) || g.boards[0];
      pick(b.bid);
    }; });
    // 고른 탭이 보이게 '탭 줄만' 옆으로 민다 (scrollIntoView 는 화면 전체를 위로 끌어올려서 퀴즈를 풀다가 맨 위로 튀었음)
    const tabsEl = $('tabs'), on = tabsEl.querySelector('.tab.on');
    if (on && S.lastTab !== S.tab) tabsEl.scrollLeft = Math.max(0, on.offsetLeft - tabsEl.offsetLeft - (tabsEl.clientWidth - on.offsetWidth) / 2);
    if (S.tabUpd) S.tabUpd();   // ◀ ▶ 상태는 그린 그 순간에 (깜빡이지 않게)
    const sameTab = S.lastTab === S.tab;
    S.lastTab = S.tab;
    // 같은 탭을 다시 그릴 때(답 고르기·저장 알림 등)는 보던 자리를 그대로 둔다
    const y = window.scrollY;
    S.anim = !sameTab;   // 탭을 바꿀 때만 스르륵 나타나기(같은 탭을 다시 그릴 때 깜빡이지 않게)
    if (sp && sp.view(S.tab)) { /* 포털 화면이 그림 */ }
    else if (S.tab === 'team') teamView();
    else if (S.tab === 'mkl') mklView();
    else if (S.tab === 'memos') boardView(memoShown(memoList()[0]), left);
    else boardView(memoShown(bs.find((x) => x.bid === S.tab)), left);
    // 다음 예약 시각이 되면 다시 그리기(새 알림장이 저절로 나타나게)
    const next = allBoards().filter((b) => !b.archived).map((b) => [!published(b) ? b.pubAt : 0, b.closeAt && b.closeAt > Date.now() ? b.closeAt : 0]).reduce((a, x) => a.concat(x), []).filter(Boolean).sort((a, c) => a - c)[0];   // 예약 게시·마감 시각
    clearTimeout(S.pubT);
    if (next) S.pubT = setTimeout(() => { syncChecks(); renderAll(); }, Math.min(next - Date.now() + 1000, 2147483000));
    // ⏰ 매일 보드가 열리거나 닫히는 시각에 다시 그리기 (아침 8시·오후 3시) — 자정(날짜 바뀜·지난 알림장 빼기)도 함께
    clearTimeout(S.dayT);
    const nd = new Date(); nd.setHours(24, 0, 3, 0);
    const flip = Math.min(dayNextFlip(S.meta) || Infinity, nd - Date.now());
    if (flip > 0) S.dayT = setTimeout(() => { S.today = todayStr(); syncChecks(); renderAll(); }, Math.min(flip, 2147483000));
    if (sameTab && Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
  }

  /* ---------- 🚀 바로가기 (MKL WORLD 접속 허브) ----------
   * 체크보드가 아이들의 '첫 화면'이 되게: 글쓰기·몽몽 카드섬·골든벨 혼자 연습·팀게임 참가로 바로 간다.
   * 같은 GitHub Pages 주소 아래 형제 저장소라서 '../저장소/' 로 잇는다. 선생님이 설정에서 끄고 켠다(meta.hub). */
  const HUB_APPS = [
    { k: 'writing', icon: '✍️', name: '마음 쑥쑥 글쓰기', path: '../maeumwriting/' },
    { k: 'island', icon: '🏝️', name: '몽몽 카드섬', path: '../monstudy/' },
    { k: 'bell', icon: '🔔', name: '골든벨 혼자 연습', path: '../goldenbell/practice.html' },
    { k: 'team', icon: '🎉', name: '팀게임 참가', path: '../teamgamewagle/' },   // 방 번호를 넣는 참가 화면(마지막 방은 기기가 기억)
    { k: 'sheet', icon: '📚', name: '학습지 저장소', path: '../worksheet/' },
    { k: 'run', icon: '🏃', name: '원리 달리기', path: '../mathrun/' },
    { k: 'relay', icon: '🔗', name: '이어하기 놀이', path: '../relay/' },        // 이어달리기·이어그리기·이어말하기 — 놀이를 골라 방 번호로 들어감, 🎮 봇이랑 혼자 연습도(2026-12-20)          // 달려라! 원리 원정대(수학 드릴 달리기 게임, 체크보드 로그인·MKL, 2026-12-17)      // 웹학습지 책꽂이(학생 열쇠로 들어감, 2026-12-16)
    { k: 'lantern', icon: '🏮', name: '열두 등불', path: '../lantern/', opt: true },   // 학급 협동 게임(2026-12-25). opt = 설정에서 켠 반만 보인다(meta.hub.lantern === true) — 스테이지를 열기 전에 아이들이 먼저 들어가지 않게
  ];
  function hubView() {
    const el = $('hub'); if (!el) return;
    const h = S.meta.hub || {};
    const on = HUB_APPS.filter((a) => (a.opt ? h[a.k] === true : h[a.k] !== false));
    el.hidden = !on.length;
    el.innerHTML = on.map((a) => {
      let url = new URL(a.path, location.href).href;
      if (a.k === 'island' && h.code) url += '?code=' + encodeURIComponent(h.code);
      return '<a class="hub-btn" href="' + esc(url) + '" target="_blank" rel="noopener"><i>' + a.icon + '</i><span>' + esc(a.name) + '</span></a>';
    }).join('');
  }

  /* ---------- 보드 한 장 ---------- */
  function boardView(b, left) {
    const c = S.mine[b.bid] || {};
    const done = isDone(b);
    const dual = isDual(b);
    // ✨ 완료 아이콘 '톡' 효과는 방금 다 된 순간에만. 화면은 데이터가 올 때마다 다시 그려져서, 늘 붙이면 계속 깜빡인다
    const seenKey = b.bid + '|' + (b.daily ? S.today : '');
    S.doneSeen = S.doneSeen || {};
    const P = done && S.doneSeen[seenKey] === false ? ' pop' : '';
    S.doneSeen[seenKey] = done;
    const pf = S.proof[b.bid];
    const useProof = b.proof && b.proof !== 'none';
    // 주말·공휴일·선생님이 정한 쉬는 날은 체크를 막는다(마감과 같이 단추를 잠금)
    const off = offDay(S.today, S.meta);
    // 📢 알림장은 집에서 읽는 것이라 쉬는 날에도 확인할 수 있다 (우유·과제 같은 체크만 잠금)
    const memoOk = b.kind === 'memo';
    // ⏰ 매일 보드(우유·잔반)는 정해진 시간에만 (기본 아침 8시 ~ 오후 3시)
    const shut = b.daily ? dayClosed(S.meta) : '';
    const lock = b.closed || (!!off && !memoOk) || !!shut;
    // 📅 지난 알림장 고르기 (알림장이 둘 이상일 때)
    const ml = memoOk ? memoList() : [];
    const picker = ml.length > 1 ? '<label class="memo-pick"><span>📅 지난 알림장</span><select id="memoSel">' +
      ml.map((x, i) => '<option value="' + x.bid + '"' + (x.bid === b.bid ? ' selected' : '') + '>' + esc(x.title) + (i === 0 ? ' (최신)' : '') + (isDone(x) ? ' ✓' : '') + '</option>').join('') + '</select></label>' : '';
    const head = picker + '<div class="b-head"><span class="b-emoji' + P + '">' + esc(iconOf(b, done)) + '</span><div><h2>' + esc(b.title) + '</h2>' +
      '<p class="muted small">' + (b.daily ? '📅 오늘 ' + esc(S.today.slice(5).replace('-', '월 ')) + '일' : esc(b.date || '') + (b.slot ? '까지' : '')) +
      (useProof ? ' · 증빙 ' + (b.proof === 'req' ? '<b>필수</b>' : '선택') : '') + (b.closed ? ' · <b class="closed">마감</b>' : '') + '</p></div></div>' +
      (!b.closed && b.closeAt && !b.daily ? '<p class="b-due">⏰ <b>' + esc(dueLabel(b.closeAt)) + '</b>까지 내요</p>' : '') +
      (off && !b.closed && !memoOk ? '<p class="b-memo">🌙 오늘은 <b>' + esc(off) + '</b>' + iraOf(off) + ' 쉬는 날이에요. 체크는 학교 오는 날에 해요!</p>' : '') +
      (shut && !off && !b.closed ? '<p class="b-memo">⏰ ' + esc(shut) + '</p>' : '') +
      (b.lead ? '<p class="b-memo lead-note">👑 <b>모둠장 제출</b> — 오늘은 내가 우리 모둠 모둠장이에요. 모둠을 대표해서 내 주세요!</p>' : '') +
      (b.memo && b.kind !== 'memo' ? '<p class="b-memo b-desc">' + esc(b.memo) + '</p>' : '') +   // 선생님 설명은 알림장처럼 크게(2026-12-18 — 작아서 안 읽혔다)
      // 🔗 선생님이 붙인 링크: 누르면 새 탭으로 그 페이지 (쉬는 날·마감이어도 열 수 있음)
      (boardLinks(b).length ? '<div class="b-links"><p class="bl-cap">👇 여기를 눌러서 열어요</p>' + boardLinks(b).map((x) => '<a class="link-btn" href="' + esc(normUrl(x.u)) + '" target="_blank" rel="noopener"><i>🔗</i><b>' + esc(x.n || '링크 열기') + '</b><span>열기 ↗</span></a>').join('') + '</div>' : '');
    let body = '';
    if (b.kind === 'memo') {
      // 📢 알림장: 읽고 → 확인 퀴즈를 다 맞혀야 체크. 틀린 문제는 다시 골라 맞힐 때까지
      const qz = memoQuiz(b), tr = S.qtry[b.bid] || {}, pick = S.qa[b.bid] || {}, res = S.qres[b.bid] || {};
      body = '<div class="memo-text">' + esc(b.memo || '') + '</div>';
      if (done) {
        body += '<div class="quiz-pass' + P + '">' + (c.by === 's' && c.n ? '<b>🎉 ' + c.n + '번 만에 통과!</b><small>알림장을 꼼꼼히 읽었어요.</small>' : '<b>✅ 확인했어요</b><small>선생님이 확인해 주셨어요.</small>') + '</div>';
      } else if (!qz.length) {
        body += '<p class="b-foot">선생님이 확인 퀴즈를 준비하고 있어요.</p>';
      } else {
        body += '<div class="quiz"><h3 class="sec">📝 확인 퀴즈' + (tr.n ? ' <small class="muted">· 지금까지 ' + tr.n + '번 도전</small>' : '') + '</h3>' +
          '<p class="muted small">알림장을 읽고 답을 골라요. 모두 맞혀야 "읽었어요"로 체크돼요.</p>' +
          qz.map((q, n) => {
            const r = res[q.k];
            return '<div class="qz-q' + (r === 'ok' ? ' ok' : r === 'no' ? ' no' : '') + '" data-q="' + q.k + '"><p class="qz-t"><b>' + (n + 1) + '.</b> ' + esc(q.q) +
              (r === 'ok' ? ' <span class="qz-mark">⭕ 맞았어요</span>' : r === 'no' ? ' <span class="qz-mark">🔎 다시 읽어 보고 골라요</span>' : '') + '</p>' +
              '<div class="qz-opts">' + q.o.map((o, i) => '<button class="qz-o' + (pick[q.k] === i ? ' on' : '') + '" data-i="' + i + '"' + (lock || r === 'ok' || S.qBusy ? ' disabled' : '') + '>' + esc(o) + '</button>').join('') + '</div></div>';
          }).join('') +
          '<button class="btn primary big qz-go" id="qzGo"' + (lock || S.qBusy ? ' disabled' : '') + '>' + (S.qBusy ? '확인하는 중…' : tr.n ? '고쳐서 다시 내기' : '다 골랐어요') + '</button></div>';
      }
    } else if (b.slot && !done && b.opts && !b.optT) {
      // 📬 회신서 + 회신 내용: 종이를 내고 내용을 고르면 '냈어요'까지 한 번에 (내용은 선생님과 나만 읽는 reply/ 에)
      body = '<p class="sl-ask">종이를 선생님 바구니에 넣고, 회신서에 표시한 것을 골라요.</p><div class="sl-pick">' + Object.keys(b.opts).sort().map((k) => '<button class="btn big" data-sa="' + k + '"' + (lock ? ' disabled' : '') + '>' + esc(b.opts[k]) + '</button>').join('') + '</div><p class="muted small center">고른 것은 선생님만 볼 수 있어요.</p>';
    } else if (b.kind === 'notice') {
      const items = Object.keys(b.items || {});
      const i = c.i || {};
      body = '<div class="items">' + items.map((k) => '<button class="item' + (i[k] ? ' on' : '') + '" data-k="' + k + '"' + (lock ? ' disabled' : '') + '>' +
        '<span class="box">' + (i[k] ? esc(b.done || '✓') : '') + '</span><span class="lbl">' + esc(b.items[k]) + '</span><span class="st">' + (i[k] ? '냈어요' : '아직') + '</span></button>').join('') + '</div>';
    } else if (dual) {
      // 👀 이중 확인: 내가 체크(d)하고 선생님께 확인(t)받으면 통과. 선생님 확인이 우선이라 선생님이 확인하면 바로 통과,
      //    통과한 뒤에는 내가 풀 수 없다(선생님이 확인한 것이라)
      const mine = c.d === true;
      body = '<button class="big-check' + (done ? ' on' : mine ? ' wait' : '') + '" id="bc"' + (lock || done ? ' disabled' : '') + '>' +
        (done ? '<span class="big-ico' + P + '">' + esc(b.done || '✅') + '</span><b>통과!</b><small>선생님이 확인해 주셨어요</small>'
          : mine ? '<span class="big-ico">⏳</span><b>선생님 확인을 기다려요</b><small>선생님이 확인하면 통과예요 · 다시 누르면 취소돼요</small>'
          : '<span class="big-ico dim">' + esc(b.emoji || '📘') + '</span><b>다 했어요!</b><small>눌러서 체크하고 선생님께 확인받아요</small>') + '</button>';
    } else {
      body = '<button class="big-check' + (done ? ' on' : '') + '" id="bc"' + (lock ? ' disabled' : '') + '>' +
        (done ? '<span class="big-ico' + P + '">' + esc(b.done || '✅') + '</span><b>' + (b.daily ? '오늘 했어요!' : b.slot ? '회신서를 냈어요!' : '참 잘했어요!') + '</b><small>다시 누르면 취소돼요</small>'
          : '<span class="big-ico dim">' + esc(b.emoji || '📘') + '</span><b>' + (b.slot ? '냈어요' : b.proof === 'req' ? '증빙 내고 체크하기' : '다 했어요!') + '</b><small>' + (b.slot ? '종이를 선생님 바구니에 넣고 눌러요' : b.proof === 'req' ? '사진이나 링크를 올려요' : '눌러서 체크해요') + '</small>') + '</button>';
    }
    let proofHtml = '';
    if (useProof) {
      proofHtml = '<div class="proof-box"><div class="row"><b class="grow">📎 내 증빙</b>' + (lock ? '' : '<button class="btn sm" id="pfBtn">' + (pf ? '고치기' : '올리기') + '</button>') + '</div>' +
        (pf ? '<div class="proof-view">' + (pf.img ? '<div class="pf-img" id="pfImg">사진 불러오는 중…</div>' : '') +
          (pf.url ? '<a href="' + esc(normUrl(pf.url)) + '" target="_blank" rel="noopener">🔗 ' + esc(normUrl(pf.url)) + '</a>' : '') +
          (pf.memo ? '<p>' + esc(pf.memo) + '</p>' : '') + '</div>' : '<p class="muted small">아직 올린 증빙이 없어요.</p>') +
        // ↩️ 선생님이 돌려보낸 증빙: 까닭을 보여 주고 다시 내게 한다 (다시 내면 지워짐)
        (pf && pf.back && !done ? '<p class="b-foot pf-back">↩️ 선생님이 돌려보냈어요: <b>' + esc(pf.back) + '</b><br>[고치기]로 다시 내 주세요.</p>' : '') +
        // 🖼️ 선생님이 전시판을 공개했으면 친구 작품 보기 (하트·댓글)
        (b.gal === true && window.GAL ? '<button class="btn gal-open" id="galBtn">🖼️ 👆 친구 작품 보기 · ❤️ 💬</button>' : '') + '</div>';
    }
    const foot = done ? '<p class="b-foot ok">🎉 ' + (b.daily ? '오늘 것은 다 했어요' : '이 보드는 다 했어요') + (left ? ' · 남은 보드 ' + left + '개' : '') + '</p>'
      : b.closed ? '<p class="b-foot">' + (S.boards[b.bid] && !S.boards[b.bid].closed && S.boards[b.bid].closeAt ? '⏰ ' + esc(dueLabel(S.boards[b.bid].closeAt)) + '에 마감됐어요. ' : '마감된 보드예요. ') + '바꾸려면 선생님께 말씀드려요.</p>'
      : off && !memoOk ? '<p class="b-foot">🌙 쉬는 날에는 체크하지 않아요.</p>'
      : dual ? (c.d === true ? '<p class="b-foot">👀 선생님께 보여 드리고 확인받아요.</p>' : '<p class="b-foot">👀 이 보드는 <b>선생님이 확인해야</b> 통과예요.</p>')
      : (c.by === 't' ? '<p class="b-foot">선생님이 체크해 주셨어요.</p>' : '');
    $('view').innerHTML = '<div class="card b-card' + (S.anim ? ' fadein' : '') + '">' + head + body + proofHtml + foot + '</div>';

    $('view').querySelectorAll('[data-sa]').forEach((x) => { x.onclick = () => {
      // 규칙이 옛것이라 내용 저장이 막혀도 '냈어요'는 그대로 된다(내용은 선생님이 나눔)
      FB.set('reply/' + b.bid + '/' + S.sid, { a: x.dataset.sa, at: FB.now() }).catch(() => {});
      SFX.play(b.sound || 'paper'); FX.confetti(70); write(b, { d: true, at: FB.now(), by: 's' });
    }; });
    if (pf && pf.img) loadImg(b.bid);
    if ($('pfBtn')) $('pfBtn').onclick = () => proofModal(b, false);
    if ($('galBtn')) $('galBtn').onclick = () => openGallery(b);
    if (b.kind === 'memo') {
      if ($('memoSel')) $('memoSel').onchange = (e) => { S.memoPick = e.target.value; S.anim = true; syncChecks(); renderAll(); window.scrollTo(0, 0); };
      $('view').querySelectorAll('.qz-o').forEach((el) => {
        el.onclick = () => {
          const k = el.closest('.qz-q').dataset.q;
          S.qa[b.bid] = Object.assign({}, S.qa[b.bid], { [k]: +el.dataset.i });
          if (S.qres[b.bid] && S.qres[b.bid][k] === 'no') delete S.qres[b.bid][k];
          SFX.play('pop'); renderAll();
        };
      });
      if ($('qzGo')) $('qzGo').onclick = () => submitQuiz(b);
    } else if (b.kind === 'notice') {
      $('view').querySelectorAll('.item').forEach((el) => {
        el.onclick = () => {
          const k = el.dataset.k;
          // 지금 보드에 있는 항목만 남긴다 (선생님이 지운 항목이 섞이면 규칙이 저장을 거절한다)
          const i = {}; Object.keys(b.items || {}).forEach((x) => { if ((c.i || {})[x]) i[x] = true; });
          i[k] = !i[k]; if (!i[k]) delete i[k];
          const all = Object.keys(b.items || {}).every((x) => i[x]);
          if (i[k]) { SFX.play(b.sound || 'paper'); if (all) FX.confetti(90); } else SFX.undo();
          write(b, Object.keys(i).length ? { i, at: FB.now(), by: 's' } : { at: FB.now(), by: 's' });
        };
      });
    } else if ($('bc')) {
      $('bc').onclick = () => {
        const mine = c.d === true;   // 이중 확인 보드에서는 '내 체크'와 '통과'가 다를 수 있다
        if (dual && done) return;    // 선생님이 확인한 뒤에는 내가 풀 수 없다
        if (!mine && b.proof === 'req' && !pf) return proofModal(b, true);   // 증빙 필수: 먼저 증빙
        if (!mine) { SFX.play(b.sound || 'ding'); if (!dual || c.t === true) FX.confetti(70); } else SFX.undo();
        const v = { d: !mine, at: FB.now(), by: 's' };
        if (b.slot && mine) FB.set('reply/' + b.bid + '/' + S.sid, null).catch(() => {});   // 📬 낸 것을 취소하면 고른 내용도 지움
        if (c.t === true) v.t = true;   // 선생님 확인은 그대로 둔다 (규칙도 학생이 t 를 바꾸지 못하게 막음)
        write(b, v);
      };
    }
  }

  /* ---------- MKL 적립 (체크보드) ----------
   * 보드를 다 채우면 +1. 매일 보드(우유·잔반)는 하루 한 번, 나머지(과제·통신문)는 그 보드에 평생 한 번.
   * 체크보드 하루 상한(보통 3)까지만 들어온다(보안 규칙이 막음). */
  const bankCtx = () => ({ FB, sid: S.sid, apps: S.bank.apps, daily: S.bank.daily, ledger: S.bank.ledger });
  function revokeBoard(b) {
    return BANK.boardMKL(bankCtx(), b, false).then((r) => { if (r.back) { toast('↩️ 체크를 풀어서 MKL ' + r.back + '을 돌려놨어요'); renderAll(); } return r; }, () => ({ back: 0 }));
  }
  function earnBoard(b, loud) {
    return BANK.boardMKL(bankCtx(), b, true)
      .then((r) => {
        if (r.got) { toast('💰 +' + r.got + ' MKL'); renderAll(); }
        else if (loud && r.reason === 'cap') toast('오늘 체크보드 MKL은 다 모았어요!');
        else if (loud && r.reason === 'denied') toast('MKL을 저장하지 못했어요. 선생님께 말씀드려요.');
        return r;
      }, () => ({ got: 0 }));
  }
  /** 오늘 다 채운 보드인데 MKL을 아직 못 받았으면(예: MKL이 켜지기 전·규칙 게시 전에 체크) 조용히 소급 적립.
   *  - 장부·오늘 합계·앱 상한·시즌을 다 받은 뒤에만
   *  - '오늘' 채운 것만, 그리고 이번 시즌 시작(bank/season/start) 뒤에 채운 것만 (장부를 비운 뒤 예전 보드로 다시 받지 않게) */
  let syncing = false, syncT = 0;
  // 여러 경로(장부·시즌·체크)가 한꺼번에 바뀔 때 순서가 섞여 들어올 수 있어서, 잠깐(0.8초) 모았다가 한 번만 확인한다
  function syncEarn() { clearTimeout(syncT); syncT = setTimeout(syncEarnNow, 800); }
  async function syncEarnNow() {
    if (syncing || !S.sid || !S.boards || !S.bankGot || !S.bankGot.apps || !S.bankGot.ledger || !S.bankGot.daily || !S.bankGot.season) return;
    if (!S.bank.apps.check || S.bank.apps.check.on !== true) return;
    syncing = true;
    try {
      const start = Number((S.bank.season || {}).start) || 0, today = BANK.dayOf(new Date(FB.now()));
      for (const b of visibleBoards()) {
        const c = S.mine[b.bid];
        if (!isDone(b) || !c || !c.at || c.at <= start || BANK.dayOf(new Date(c.at)) !== today) continue;
        const r = await earnBoard(b, false);
        if (r.reason === 'cap' || r.reason === 'denied' || r.reason === 'off') break;
      }
    } finally { syncing = false; }
  }

  function loadImg(bid) {
    const show = (src) => { const el = $('pfImg'); if (el) el.innerHTML = imgList(src).map((u, i) => '<img src="' + u + '" alt="증빙 사진 ' + (i + 1) + '">').join(''); };
    if (S.proofImg[bid] && S.proofImg[bid].at === (S.proof[bid] || {}).at) return show(S.proofImg[bid].src);
    FB.get('proofImg/' + bid + '/' + S.sid).then((src) => { S.proofImg[bid] = { src, at: (S.proof[bid] || {}).at }; show(src); }, () => show(''));
  }

  // '추석 연휴' → '라', '신정' → '이라' (받침에 맞는 말)
  function iraOf(w) { const c = String(w).charCodeAt(String(w).length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 ? '이라' : '라'; }
  function write(b, val) {
    const off = offDay(S.today, S.meta);
    if (off && b.kind !== 'memo') { toast('오늘은 ' + off + iraOf(off) + ' 체크하지 않아요 🌙'); return; }
    const shut = b.daily ? dayClosed(S.meta) : '';
    if (shut) { toast('⏰ ' + shut); return; }
    const was = isDone(b);
    S.mine[b.bid] = val; renderAll();   // 바로 화면에 보이게 (저장은 뒤에서)
    FB.set(chkPath(b), val).then(() => {
      // 다 채우면 MKL 적립, 다 채운 걸 풀면(잘못 체크) 그 MKL을 되돌린다
      const now = isDone(b);
      if (now && !was) earnBoard(b, true);
      else if (!now && was) revokeBoard(b);
    }, (e) => {
      toast(/permission/i.test(String(e && e.code)) ? '마감됐거나 로그인이 풀렸어요. 선생님께 말씀드려요.' : '저장하지 못했어요. 다시 눌러 주세요.');
    });
  }

  /* ---------- 📢 알림장 확인 퀴즈 ----------
   * 1) quizTry/{bid}/{sid} = {n: 몇 번째, ans} 를 쓴다 (규칙: n 은 앞 기록 + 1 만 — 도전 횟수를 줄여 쓸 수 없음)
   * 2) 문제마다 quizOk/{bid}/{sid}/{q} = true 를 써 본다 → 규칙이 방금 낸 답과 정답(quizKey, 학생은 못 읽음)이 같을 때만 받아 줌 = 채점
   * 3) 모두 맞으면 checks/{bid}/{sid} = {d:true, n} (규칙이 다시 한 번 모든 답과 n 을 확인) → MKL 적립은 보통 보드와 같다 */
  async function submitQuiz(b) {
    const qz = memoQuiz(b), pick = S.qa[b.bid] || {};
    if (qz.some((q) => pick[q.k] == null)) return toast('모든 문제에 답을 골라 주세요.');
    if (S.qBusy) return;
    S.qBusy = true; renderAll();
    try {
      const n = ((S.qtry[b.bid] || {}).n || 0) + 1, ans = {};
      qz.forEach((q) => { ans[q.k] = pick[q.k]; });
      await FB.set('quizTry/' + b.bid + '/' + S.sid, { n, ans, at: FB.now() });
      S.qtry[b.bid] = { n, ans };
      const res = {};
      for (const q of qz) res[q.k] = await FB.set('quizOk/' + b.bid + '/' + S.sid + '/' + q.k, true).then(() => 'ok', () => 'no');
      S.qres[b.bid] = res;
      if (qz.every((q) => res[q.k] === 'ok')) {
        SFX.play(b.sound || 'ding'); FX.confetti(90);
        S.qBusy = false;
        write(b, { d: true, n, at: FB.now(), by: 's' });
        toast('🎉 ' + n + '번 만에 통과! 알림장을 잘 읽었어요.');
      } else {
        SFX.undo();
        qz.forEach((q) => { if (res[q.k] === 'no') delete S.qa[b.bid][q.k]; });
        toast('틀린 문제가 있어요. 알림장을 다시 읽고 골라 봐요! 📖');
      }
    } catch (e) {
      toast(/permission/i.test(String(e && (e.code || e.message))) ? '마감됐거나 로그인이 풀렸어요. 선생님께 말씀드려요.' : '저장하지 못했어요. 다시 눌러 주세요.');
    } finally { S.qBusy = false; renderAll(); }
  }

  /* ---------- 증빙 올리기 ---------- */
  function proofModal(b, andCheck) {
    const pf = S.proof[b.bid] || {};
    // 📷 사진은 최대 PF_MAX(5)장. imgs = 지금 올릴 사진들(이미 올린 것 + 새로 고른 것), 하나씩 ✕ 로 뺄 수 있다
    let imgs = [], loading = !!pf.img;
    const d = document.createElement('div'); d.className = 'modal-bg';
    d.innerHTML = '<div class="modal"><h3>📎 ' + esc(b.title) + ' 증빙</h3>' +
      '<p class="small muted">사진은 ' + PF_MAX + '장까지 올릴 수 있어요. 영상은 링크(유튜브·패들렛·드라이브 등)로 올려요.' + (b.proof === 'req' ? ' 사진이나 링크 중 하나는 꼭 필요해요.' : '') + '</p>' +
      '<div class="row"><label class="btn" id="pfAdd">📷 사진 찍기·고르기<input type="file" id="pfFile" accept="image/*" multiple hidden></label><span class="small muted" id="pfCnt"></span></div>' +
      '<div id="pfPrev" class="pf-prev pf-many"></div>' +
      '<label class="field"><span>🔗 링크 (영상·작품 주소)</span><input id="pfUrl" inputmode="url" placeholder="https://" value="' + esc(pf.url || '') + '"></label>' +
      '<label class="field"><span>✏️ 한마디 (선택)</span><input id="pfMemo" maxlength="100" value="' + esc(pf.memo || '') + '"></label>' +
      '<div class="row end">' + (S.proof[b.bid] && !andCheck ? '<button class="btn ghost pf-delall" id="pfDel">🗑 증빙 지우기</button>' : '') + '<button class="btn ghost" id="pfNo">취소</button><button class="btn primary" id="pfOk">' + (andCheck ? '내고 체크하기' : '저장') + '</button></div></div>';
    document.body.appendChild(d);
    const close = () => { d.remove(); renderAll(); };
    const draw = (msg) => {
      d.querySelector('#pfPrev').innerHTML = (loading ? '<span class="muted small">올린 사진 불러오는 중…</span>' : '') +
        imgs.map((u, i) => '<div class="pf-th"><img src="' + u + '" alt="사진 ' + (i + 1) + '"><button type="button" class="pf-x" data-i="' + i + '" title="빼기">✕</button></div>').join('') +
        (msg ? '<span class="muted small">' + esc(msg) + '</span>' : '');
      d.querySelector('#pfCnt').textContent = imgs.length ? imgs.length + ' / ' + PF_MAX + '장' : '';
      d.querySelector('#pfAdd').classList.toggle('disabled', imgs.length >= PF_MAX);
      d.querySelector('#pfFile').disabled = imgs.length >= PF_MAX;
      d.querySelectorAll('.pf-x').forEach((x) => { x.onclick = () => { imgs.splice(+x.dataset.i, 1); draw(); }; });
    };
    // 이미 올린 사진 불러오기 (고칠 때 그대로 두거나 몇 장만 뺄 수 있게)
    if (pf.img) {
      const cached = S.proofImg[b.bid] && S.proofImg[b.bid].at === pf.at ? Promise.resolve(S.proofImg[b.bid].src) : FB.get('proofImg/' + b.bid + '/' + S.sid);
      cached.then((v) => { imgs = imgList(v).concat(imgs).slice(0, PF_MAX); }, () => {}).finally(() => { loading = false; draw(); });
    }
    draw();
    d.querySelector('#pfNo').onclick = close;
    if (d.querySelector('#pfDel')) d.querySelector('#pfDel').onclick = () => delProof();
    d.querySelector('#pfFile').onchange = async (e) => {
      const files = Array.from(e.target.files || []); e.target.value = '';
      if (!files.length) return;
      const room = PF_MAX - imgs.length;
      if (room <= 0) return toast('사진은 ' + PF_MAX + '장까지예요.');
      if (files.length > room) toast('사진은 ' + PF_MAX + '장까지라 ' + room + '장만 넣을게요.');
      for (let i = 0; i < Math.min(room, files.length); i++) {
        draw('사진 줄이는 중… (' + (i + 1) + '/' + Math.min(room, files.length) + ')');
        try { imgs.push(await shrinkImage(files[i])); } catch (er) { toast(er.message); }
      }
      draw();
    };
    /** 내 증빙 지우기 — 사진 필수 보드에서 내가 한 체크는 함께 푼다(선생님이 확인한 체크는 그대로) */
    async function delProof(asked) {
      if (!asked && !(await ask('올린 증빙을 모두 지울까요?', '지우기', true))) return;
      const c = S.mine[b.bid] || {}, undo = b.proof === 'req' && c.d === true && c.t !== true && !b.daily;
      const up = { ['proofs/' + b.bid + '/' + S.sid]: null, ['proofImg/' + b.bid + '/' + S.sid]: null };
      if (undo) up[chkPath(b)] = { d: false, at: FB.now(), by: 's' };
      try {
        await FB.update('', up);
        S.proof[b.bid] = null; S.proofImg[b.bid] = null;
        if (undo) { S.mine[b.bid] = up[chkPath(b)]; revokeBoard(b); }
        FB.set('proofThumb/' + b.bid + '/' + S.sid, null).catch(() => {});
        SFX.undo(); toast(undo ? '증빙을 지우고 체크를 풀었어요. 다시 올려 주세요.' : '증빙을 지웠어요.'); close();
      } catch (er) { toast('지우지 못했어요. 마감됐으면 선생님께 말씀드려요.'); }
    }
    d.querySelector('#pfOk').onclick = async () => {
      if (loading) return toast('올린 사진을 불러오는 중이에요. 잠깐만요!');
      const url = normUrl(d.querySelector('#pfUrl').value), memo = d.querySelector('#pfMemo').value.trim().slice(0, 100);
      const hasImg = imgs.length > 0;
      // 🗑 이미 낸 증빙을 다 비우고 저장 = 증빙 지우기 (예전엔 '넣어 주세요'만 떠서 잘못 올린 사진을 못 지웠다)
      if (!hasImg && !url && !memo) return S.proof[b.bid] ? delProof() : toast('올릴 내용이 없어요.');
      if (b.proof === 'req' && !hasImg && !url) {
        if (!S.proof[b.bid]) return toast('사진이나 링크를 넣어 주세요.');
        if (!(await ask('이 보드는 사진이나 링크가 꼭 필요해요.\n사진·링크를 모두 빼면 증빙을 지우고 체크도 풀려요. 지울까요?', '지우기', true))) return;
        return delProof(true);
      }
      const meta = { at: FB.now() }; if (hasImg) { meta.img = true; meta.n = imgs.length; } if (url) meta.url = url; if (memo) meta.memo = memo;
      const pics = {}; imgs.forEach((u, i) => { pics['p' + (i + 1)] = u; });
      const up = { ['proofs/' + b.bid + '/' + S.sid]: meta, ['proofImg/' + b.bid + '/' + S.sid]: hasImg ? pics : null };
      if (andCheck) up[chkPath(b)] = Object.assign({ d: true, at: FB.now(), by: 's' }, (S.mine[b.bid] || {}).t === true ? { t: true } : {});
      const btn = d.querySelector('#pfOk'); btn.disabled = true; btn.textContent = '올리는 중…';
      try {
        await FB.update('', up);
        S.proofImg[b.bid] = hasImg ? { src: pics, at: meta.at } : null;
        S.proof[b.bid] = meta;
        if (andCheck) {
          S.mine[b.bid] = up[chkPath(b)]; SFX.play(b.sound || 'ding'); FX.confetti(70);
          earnBoard(b, true);
        } else SFX.pop();
        toast('증빙을 올렸어요!'); close();
        // 🖼️ 전시판용 작은 사진은 따로 (실패해도 증빙은 그대로 — 규칙이 옛것이어도 괜찮게)
        if (hasImg && window.GAL) GAL.thumbsOf(pics, meta.at).then((t) => t && FB.set('proofThumb/' + b.bid + '/' + S.sid, t)).catch(() => {});
        else if (!hasImg) FB.set('proofThumb/' + b.bid + '/' + S.sid, null).catch(() => {});
      } catch (er) { btn.disabled = false; btn.textContent = '다시 시도'; toast('올리지 못했어요. 마감됐거나 사진이 너무 커요.'); }
    };
  }

  /** 🖼️ 작품 전시판 (js/gallery.js) — 선생님이 공개한 보드만 */
  function openGallery(b) {
    if (!window.GAL) return toast('전시판을 불러오지 못했어요. 새로 고침해 주세요.');
    S.galOpen = true;
    GAL.open({ role: 's', bid: b.bid, title: b.title, FB, me: S.sid,
      students: () => Object.keys(S.roster || {}).filter((sid) => S.roster[sid] && S.roster[sid].active !== false).map((sid) => ({ sid, no: S.roster[sid].no, name: S.roster[sid].name })),
      isOpen: () => true, onClose: () => { S.galOpen = false; } });
  }

  /* ---------- 우리 모둠 ---------- */
  function teamView() {
    const m = month();
    const groups = ((S.months[m] || {}).groups) || {};
    const gid = Object.keys(groups).find((g) => groups[g] && groups[g].members && groups[g].members[S.sid]);
    const g = gid && groups[gid];
    // 👑 모둠 안 번호 순서로 보여 주고(1번부터), 오늘의 모둠장에 왕관 — 이번 달 모둠을 볼 때만
    const lead = g && m === todayStr().slice(0, 7) ? shownLeader(S.months, S.roster, S.meta, gid, todayStr()) : null;
    const mates = g ? groupOrd(g, S.roster).map((s, i) => '<span class="mate' + (s === S.sid ? ' me' : '') + (s === lead ? ' lead' : '') + '"><small>' + (i + 1) + '</small> ' + (s === lead ? '👑 ' : '') + esc(S.roster[s].name) + '</span>').join('') : '';
    // 선생님이 발표한 점수: 가장 최근 '하루' 발표(오늘까지) + 이 달 누적 발표
    const today = todayStr();
    const dk = Object.keys(S.pub || {}).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && k <= today).sort().pop();
    const list = (title, p) => '<h3 class="sec">' + title + '</h3><ol class="rank">' + arr(p.rows).map((r) =>
      '<li class="' + (r.gid === gid ? 'mine' : '') + '"><span class="rk">' + (r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank + '등') + '</span>' +
      '<div class="grow"><b class="gn">' + esc(r.name) + '</b>' + (r.bonus ? '<div class="small muted">🎁 ' + arr(r.bonus).map(esc).join(' · ') + '</div>' : '') + '</div>' +
      '<b class="pts">' + r.total + '점</b></li>').join('') + '</ol>';
    let res = '';
    if (dk) res += list('📣 ' + (dk === today ? '오늘' : Number(dk.slice(5, 7)) + '월 ' + Number(dk.slice(8)) + '일') + ' 모둠 점수', S.pub[dk]);
    if (S.pub[m]) res += list('🗓️ ' + esc(monthLabel(m)) + ' 누적', S.pub[m]);
    if (res) res += '<p class="muted small">체크 점수(만점 10점) + 선생님 보너스예요.</p>';
    else res = '<div class="secret"><b>🔒</b><p>모둠 점수는 <b>선생님이 발표할 때</b> 볼 수 있어요.<br>모둠 친구들과 함께 오늘 체크를 모두 채워 봐요!</p></div>';
    // 🎯 반 전체 목표를 맨 위에 — 모둠끼리 겨루기보다 '우리 반이 함께' 채우는 것을 먼저 보여 준다
    const gl = (S.bank || {}).goal;
    const goalTop = gl && gl.title ? '<div class="team-goal"><b>🎯 우리 반 목표: ' + esc(gl.title) + '</b><div class="gauge"><i style="width:' + Math.min(100, Math.round(((gl.now || 0) / (gl.target || 1)) * 100)) + '%"></i></div><span class="small muted">모두 함께 ' + (gl.now || 0) + ' / ' + gl.target + ' MKL · 체크를 채우면 반 목표도 올라가요</span></div>' : '';
    $('view').innerHTML = '<div class="card' + (S.anim ? ' fadein' : '') + '">' + goalTop +
      (g ? '<h2 class="jua team-name">' + esc(g.name || '우리 모둠') + '</h2>' + (lead ? '<p class="lead-today" id="leadToday">👑 오늘의 모둠장은 <b>' + esc(S.roster[lead].name) + '</b>' + (lead === S.sid ? ' — 바로 나예요!' : '예요.') + '</p>' : '') + '<div class="mates">' + mates + '</div>'
        : '<p class="muted">' + esc(monthLabel(m)) + ' 모둠이 아직 정해지지 않았어요.</p>') +
      res + '</div>';
  }

  /* ---------- 💰 MKL 통장·상점 ---------- */
  function mklView() {
    const K = S.bank, bal = BANK.balance(K.ledger);
    const pend = Object.values(K.orders || {}).filter((o) => o.state === 'wait').reduce((s, o) => s + o.price, 0);
    const today = BANK.todayByApp(K.daily, FB.now());
    const appsHtml = Object.keys(K.apps || {}).filter((a) => K.apps[a].on).sort((a, b) => (K.apps[a].order || 0) - (K.apps[b].order || 0))
      .map((a) => '<span class="chip">' + esc(K.apps[a].name) + ' ' + (today[a] || 0) + '/' + K.apps[a].cap + '</span>').join('');
    const g = K.goal;
    const goalHtml = g && g.title ? '<h3 class="sec">🎯 ' + esc(g.title) + '</h3><div class="gauge"><i style="width:' + Math.min(100, Math.round(((g.now || 0) / (g.target || 1)) * 100)) + '%"></i></div><p class="small muted">반 전체 ' + (g.now || 0) + ' / ' + g.target + ' MKL</p>' : '';
    const shop = BANK.shopList(K.shop).filter((it) => it.on);
    const left = (it) => (it.stock ? it.stock - (Number(((K.sold[it.id] || {})[BANK.periodKey(it.period)])) || 0) : Infinity);
    const shopHtml = shop.map((it) => {
      const l = left(it), can = bal - pend >= it.price && l > 0;
      const mk = S.meta.market && S.meta.market.on && it.base;   // 📈 물가: 지난주 인기에 따라 오르내림
      return '<div class="shop-card' + (can ? '' : ' cant') + '"><div class="ico">' + esc(it.icon || '🎁') + '</div><b>' + esc(it.name) + '</b><div class="price">' + it.price + ' MKL' +
        (mk && it.chg > 0 ? ' <span class="mk-chg up">▲ 인기!</span>' : mk && it.chg < 0 ? ' <span class="mk-chg dn">▼ 내렸어요</span>' : '') + '</div>' +
        (mk && it.price !== it.base ? '<div class="small muted">처음 값 ' + it.base + ' MKL</div>' : '') +
        '<div class="small muted">' + (it.stock ? (l > 0 ? '남은 ' + l + '개' : '이번 ' + (it.period === 'week' ? '주' : '달') + ' 다 팔렸어요') : '') + '</div>' +
        '<button class="btn sm' + (can ? ' primary' : '') + '" data-buy="' + it.id + '"' + (can ? '' : ' disabled') + '>' + (l > 0 ? (bal - pend >= it.price ? '사기' : (it.price - (bal - pend)) + ' MKL 더 모으기') : '품절') + '</button></div>';
    }).join('');
    const myOrders = Object.keys(K.orders || {}).map((k) => Object.assign({ oid: k }, K.orders[k])).sort((a, b) => b.at - a.at).slice(0, 8);
    const late = (o) => ((o.bg && o.bg.day < todayStr()) || (o.cf && o.cf.day < todayStr())) && o.state === 'wait';   // 🎲 대여권은 신청한 날만 — 날짜가 지나면 못 씀
    const ordHtml = myOrders.map((o) => '<li><span>' + (o.state === 'wait' ? '⏳' : o.state === 'ok' ? '✅' : '↩️') + ' ' + esc(o.name) + (o.bg ? bgLine(o.bg) : '') + (o.cf ? cfLine(o) : '') + (o.song ? '<small class="bg-line"> · 🎵 ' + esc(o.song) + (o.played ? ' · 틀었어요!' : '') + '</small>' : '') + '</span><span class="small muted">' + (late(o) ? '⌛ 날짜가 지나서 못 써요 — 취소해 주세요' : o.state === 'wait' ? '선생님 확인 기다리는 중' : o.state === 'ok' ? '받았어요' : '돌려받았어요') + '</span>' +
      (o.state === 'wait' ? '<button class="btn sm ghost" data-cancel="' + o.oid + '">취소</button>' : '') + '<b>' + o.price + '</b></li>').join('');
    const led = BANK.entries(K.ledger).slice(0, 10).map((e) => '<li><span>' + esc(e.why) + '</span><span class="small muted">' + esc((e.day || '').slice(5).replace('-', '/')) + '</span><b class="' + (e.amt < 0 ? 'neg' : '') + '">' + (e.amt > 0 ? '+' : '') + e.amt + '</b></li>').join('');
    const notice = S.bankErr ? '<p class="b-foot">🔐 MKL을 아직 쓸 수 없어요. 선생님께 "보안 규칙 게시"를 부탁드려요.</p>'
      : !Object.keys(K.apps || {}).length ? '<p class="b-foot">⏳ 선생님이 MKL을 준비하고 있어요. 선생님 화면이 한 번 열리면 시작돼요.</p>' : '';
    $('view').innerHTML = '<div class="card' + (S.anim ? ' fadein' : '') + '">' + notice + '<div class="mkl-bal">💰 ' + bal + ' <small>MKL</small></div>' + (pend ? '<p class="small muted">신청 중 ' + pend + ' MKL (선생님이 승인하면 빠져요)</p>' : '') +
      '<p class="small muted">오늘 모은 MKL (앱마다 하루 상한이 있어요)</p><div class="mkl-apps">' + (appsHtml || '<span class="muted small">아직 설정 전이에요.</span>') + '</div>' + goalHtml +
      '<h3 class="sec">🏪 상점</h3>' + (S.meta.market && S.meta.market.on ? '<p class="small muted mk-note">📈 <b>물가가 움직여요!</b> 지난주에 많이 찾은 물건은 값이 오르고, 덜 찾은 물건은 내려요. 처음 값보다 싸지지는 않고, 처음 값의 3배를 넘지는 않아요. 월요일마다 바뀌어요.</p>' : '') + (shopHtml ? '<div class="shop-grid">' + shopHtml + '</div>' : '<p class="muted small">상점이 아직 열리지 않았어요.</p>') +
      (ordHtml ? '<h3 class="sec">🧾 내 구매 신청</h3><ul class="mkl-led">' + ordHtml + '</ul>' : '') +
      '<h3 class="sec">📒 최근 기록</h3>' + (led ? '<ul class="mkl-led">' + led + '</ul>' : '<p class="muted small">체크보드를 다 채우거나 원정·글쓰기를 하면 MKL이 쌓여요!</p>') + '</div>';
    $('view').querySelectorAll('[data-buy]').forEach((x) => (x.onclick = async () => {
      const it = K.shop[x.dataset.buy];
      // 🎲 보드게임 대여권: 게임과 함께할 친구를 먼저 고른다 (정리·분실 책임을 함께 지는 기록)
      const bg = it.effect === 'boardgame' ? await pickBoardgame(it) : null;
      if (it.effect === 'boardgame' && !bg) return;
      // 🎵 DJ권: 듣고 싶은 노래를 적는다(제목·가수)
      const song = it.effect === 'dj' ? await askSong(it) : null;
      if (it.effect === 'dj' && !song) return;
      // ☕ 보드게임 카페 이용권: 게임·시간·함께할 친구를 고른다 (선생님이 승인하면 그 시간에 카페가 열림)
      const cf = it.effect === 'cafe' ? await pickCafe(it) : null;
      if (it.effect === 'cafe' && !cf) return;
      if (!bg && !song && !cf && !(await ask(it.icon + ' ' + it.name + '\n' + it.price + ' MKL로 살까요?\n선생님이 승인하면 MKL이 빠져요.', '사기'))) return;
      const o = { item: x.dataset.buy, name: it.name, price: it.price, at: FB.now(), state: 'wait', pk: BANK.periodKey(it.period) };
      if (bg) o.bg = bg;
      if (song) o.song = song;
      if (cf) o.cf = cf;
      FB.set('bank/orders/' + S.sid + '/' + BANK.newId(), o).then(() => { SFX.pop(); toast('신청했어요! 선생님이 확인해 주실 거예요.'); }, () => toast('신청하지 못했어요. 가격이 바뀌었거나 판매가 끝났어요.'));
    }));
    $('view').querySelectorAll('[data-cancel]').forEach((x) => (x.onclick = async () => {
      if (!(await ask('구매 신청을 취소할까요?', '취소하기'))) return;
      FB.remove('bank/orders/' + S.sid + '/' + x.dataset.cancel).then(() => toast('취소했어요.'), () => toast('이미 선생님이 처리했어요.'));
    }));
  }

  /* ---------- 🎵 DJ권 신청곡 (2026-12-13) ---------- */
  function askSong(it) {
    return new Promise((res) => {
      const d = document.createElement('div'); d.className = 'modal-bg';
      d.innerHTML = '<div class="modal small"><h3>' + esc((it.icon || '🎵') + ' ' + it.name) + '</h3>' +
        '<label class="field"><span>듣고 싶은 노래 (제목 - 가수)</span><input id="sgT" maxlength="60" placeholder="예) 노래 제목 - 가수"></label>' +
        '<p class="small muted">교실에서 다 같이 들어도 괜찮은 노래로 골라요. 선생님이 확인하고 틀어 주세요.</p><p class="small warn-text" id="sgMsg"></p>' +
        '<div class="row end"><button class="btn ghost" id="sgNo">취소</button><button class="btn primary" id="sgOk">' + it.price + ' MKL로 신청</button></div></div>';
      document.body.appendChild(d);
      const done = (v) => { d.remove(); res(v); };
      d.querySelector('#sgNo').onclick = () => done(null);
      d.querySelector('#sgOk').onclick = () => { const v = d.querySelector('#sgT').value.trim(); if (!v) { d.querySelector('#sgMsg').textContent = '노래 제목을 적어 주세요.'; return; } done(v.slice(0, 60)); };
      setTimeout(() => { try { d.querySelector('#sgT').focus(); } catch (e) {} }, 50);
    });
  }

  /* ---------- 🎲 보드게임 대여 (2026-12-13) ---------- */
  /** 주문에 붙는 한 줄: '· 🦅 독수리 눈치싸움 · 함께: 김가람, 박솔' */
  function bgLine(bg) {
    const g = ((S.bank || {}).games || {})[bg.g] || {};
    const w = Object.keys(bg.w || {}).map((f) => (S.roster[f] || {}).name || '?');
    return '<small class="bg-line"> · ' + esc((g.icon || '🎲') + ' ' + (g.name || '보드게임')) + (w.length ? ' · 함께: ' + esc(w.join(', ')) : '') + (bg.day !== todayStr() ? ' · ' + esc(bg.day.slice(5).replace('-', '/')) : '') + '</small>';
  }
  /** 게임과 함께할 친구 고르기 → {g, w:{sid:true}, day} 또는 null(취소) */
  /* ☕ 보드게임 카페 이용권 (2026-12-24): 내 신청 줄에 게임·날짜·시간·친구를 보여 주고, 승인된 표는 그날까지 [카페 가기] */
  function cfLine(o) {
    const c = o.cf, g = BANK.cafeGame(c.g) || { icon: '☕', name: '보드게임' };
    const w = Object.keys(c.w || {}).map((f) => (S.roster[f] || {}).name || '?');
    const code = String(((S.bank || {}).cafe || {}).code || '').replace(/\D/g, '').slice(0, 4);
    const go = o.state === 'ok' && c.day >= todayStr() ? ' · <a class="cf-go" href="../boardcafe/' + (code.length === 4 ? '?c=' + code : '') + '" target="_blank" rel="noopener">☕ 카페 가기</a>' : '';
    return '<small class="bg-line"> · ' + esc(g.icon + ' ' + g.name) + ' · ' + esc(c.day === todayStr() ? '오늘' : c.day.slice(5).replace('-', '/')) + ' ' + esc(c.from + '~' + c.to) + (w.length ? ' · 함께: ' + esc(w.join(', ')) : '') + go + '</small>';
  }
  function pickCafe(it) {
    return new Promise((res) => {
      const slots = BANK.cafeSlots((S.bank || {}).cafe).filter((x) => x.on !== false);
      if (!slots.length) { toast('아직 카페를 쓸 수 있는 시간이 없어요. 선생님께 여쭤 보세요.'); return res(null); }
      const games = BANK.CAFE_GAMES;
      const mates = Object.keys(S.roster).filter((x) => x !== S.sid && S.roster[x] && S.roster[x].active !== false).sort((a, b) => S.roster[a].no - S.roster[b].no);
      // 날짜: 오늘(학교 가는 날이고 아직 안 끝난 시간이 있을 때) 또는 다음 학교 가는 날
      const today = todayStr(), nowHm = BANK.hm();
      let nx = new Date(); do { nx.setDate(nx.getDate() + 1); } while (offDay(todayStr(nx), S.meta));
      const days = []; if (!offDay(today, S.meta) && slots.some((x) => x.to > nowHm)) days.push([today, '오늘']);
      days.push([todayStr(nx), todayStr(nx).slice(5).replace('-', '/') + ' (다음 학교 가는 날)']);
      let g = '', day = days[0][0], slot = '', w = {};
      const d = document.createElement('div'); d.className = 'modal-bg';
      d.innerHTML = '<div class="modal bg-pick cf-pick"><h3>' + esc((it.icon || '☕') + ' ' + it.name) + '</h3>' +
        '<p class="bg-rule">☕ 고른 <b>게임</b>을 고른 <b>시간</b>에만 할 수 있어요. 선생님이 <b>승인</b>하면 켜져요. 함께할 친구도 같이 들어갈 수 있어요.</p>' +
        '<h4>1. 어떤 게임을 할까요?</h4><div class="bg-games" id="cfG"></div>' +
        '<h4>2. 언제 할까요?</h4><div class="bg-mates" id="cfD"></div><div class="bg-mates" id="cfS" style="margin-top:8px"></div>' +
        '<h4>3. 함께할 친구 <small class="muted" id="cfN"></small></h4><div class="bg-mates" id="cfW"></div>' +
        '<p class="small warn-text" id="cfMsg"></p>' +
        '<div class="row end"><button class="btn ghost" id="cfNo">취소</button><button class="btn primary" id="cfOk">' + it.price + ' MKL로 신청</button></div></div>';
      document.body.appendChild(d);
      const msg = (t) => { d.querySelector('#cfMsg').textContent = t || ''; };
      const need = () => (g ? BANK.cafeNeed(g) : 1);
      const gone = (x) => day === today && x.to <= nowHm;   // 오늘 이미 끝난 시간
      const draw = () => {
        d.querySelector('#cfG').innerHTML = games.map((x) => '<button type="button" class="bg-game' + (x.id === g ? ' on' : '') + '" data-g="' + x.id + '"><span class="bg-ico">' + esc(x.icon) + '</span><b>' + esc(x.name) + '</b><small>' + x.min + '명부터</small></button>').join('');
        d.querySelector('#cfD').innerHTML = days.map(([v, n]) => '<button type="button" class="bg-mate' + (v === day ? ' on' : '') + '" data-d="' + v + '">📅 ' + esc(n) + '</button>').join('');
        d.querySelector('#cfS').innerHTML = slots.map((x) => '<button type="button" class="bg-mate' + (x.id === slot ? ' on' : '') + '" data-s="' + x.id + '"' + (gone(x) ? ' disabled' : '') + '>⏰ ' + esc(x.name) + ' <small>' + esc(x.from + '~' + x.to) + '</small></button>').join('');
        const n = Object.keys(w).length;
        d.querySelector('#cfN').textContent = g ? '꼭 ' + need() + '명 (지금 ' + n + '명 골랐어요)' : '게임을 먼저 골라요';
        d.querySelector('#cfW').innerHTML = mates.map((x) => '<button type="button" class="bg-mate' + (w[x] ? ' on' : '') + '" data-w="' + x + '"><small>' + S.roster[x].no + '</small> ' + esc(S.roster[x].name) + '</button>').join('');
        d.querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => { g = b.dataset.g; Object.keys(w).slice(need()).forEach((k) => delete w[k]); msg(); draw(); }; });
        d.querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => { day = b.dataset.d; const sx = slots.find((x) => x.id === slot); if (sx && gone(sx)) slot = ''; msg(); draw(); }; });
        d.querySelectorAll('[data-s]').forEach((b) => { b.onclick = () => { slot = b.dataset.s; msg(); draw(); }; });
        d.querySelectorAll('[data-w]').forEach((b) => { b.onclick = () => {
          const k = b.dataset.w; if (w[k]) delete w[k]; else if (Object.keys(w).length >= need()) return msg(g ? '이 게임은 친구 ' + need() + '명만 고를 수 있어요.' : '게임을 먼저 골라요.'); else w[k] = true;
          msg(); draw(); }; });
      };
      draw();
      const done = (v) => { d.remove(); res(v); };
      d.querySelector('#cfNo').onclick = () => done(null);
      d.querySelector('#cfOk').onclick = () => {
        const sx = slots.find((x) => x.id === slot);
        if (!g) return msg('게임을 골라 주세요.');
        if (!sx || gone(sx)) return msg('시간을 골라 주세요.');
        if (Object.keys(w).length !== need()) return msg('함께할 친구를 ' + need() + '명 골라 주세요.');
        done({ g, day, slot: sx.id, from: sx.from, to: sx.to, w: Object.assign({}, w) });
      };
    });
  }
  function pickBoardgame(it) {
    return new Promise((res) => {
      const games = BANK.gameList((S.bank || {}).games).filter((g) => g.on !== false);
      if (!games.length) { toast('아직 빌릴 수 있는 보드게임이 없어요. 선생님께 여쭤 보세요.'); return res(null); }
      const mates = Object.keys(S.roster).filter((x) => x !== S.sid && S.roster[x] && S.roster[x].active !== false).sort((a, b) => S.roster[a].no - S.roster[b].no);
      let g = games[0].id, w = {};
      const d = document.createElement('div'); d.className = 'modal-bg';
      d.innerHTML = '<div class="modal bg-pick"><h3>' + esc((it.icon || '🎲') + ' ' + it.name) + '</h3>' +
        '<p class="bg-rule">📅 <b>오늘만</b> 쓸 수 있어요. 함께한 친구도 <b>정리와 분실 책임</b>을 같이 져요. 누가 무엇을 누구와 했는지 선생님께 기록이 남아요.</p>' +
        '<h4>1. 어떤 게임을 할까요?</h4><div class="bg-games" id="bgG"></div>' +
        '<h4>2. 함께할 친구 <small class="muted" id="bgN"></small></h4><div class="bg-mates" id="bgW"></div>' +
        '<p class="small warn-text" id="bgMsg"></p>' +
        '<div class="row end"><button class="btn ghost" id="bgNo">취소</button><button class="btn primary" id="bgOk">' + it.price + ' MKL로 신청</button></div></div>';
      document.body.appendChild(d);
      const maxOf = () => Math.max(1, ((games.find((x) => x.id === g) || {}).max || 6) - 1);
      const draw = () => {
        d.querySelector('#bgG').innerHTML = games.map((x) => '<button type="button" class="bg-game' + (x.id === g ? ' on' : '') + '" data-g="' + x.id + '">' +
          (x.img ? '<img src="' + x.img + '" alt="">' : '<span class="bg-ico">' + esc(x.icon || '🎲') + '</span>') + '<b>' + esc(x.name) + '</b>' + (x.max ? '<small>' + x.max + '명까지</small>' : '') + '</button>').join('');
        const n = Object.keys(w).length;
        d.querySelector('#bgN').textContent = n + '명 골랐어요 (나까지 ' + (n + 1) + '명, 최대 ' + (maxOf() + 1) + '명)';
        d.querySelector('#bgW').innerHTML = mates.map((x) => '<button type="button" class="bg-mate' + (w[x] ? ' on' : '') + '" data-w="' + x + '"><small>' + S.roster[x].no + '</small> ' + esc(S.roster[x].name) + '</button>').join('');
        d.querySelectorAll('[data-g]').forEach((b) => { b.onclick = () => { g = b.dataset.g; const ks = Object.keys(w); if (ks.length > maxOf()) ks.slice(maxOf()).forEach((k) => delete w[k]); draw(); }; });
        d.querySelectorAll('[data-w]').forEach((b) => { b.onclick = () => {
          const k = b.dataset.w; if (w[k]) delete w[k]; else if (Object.keys(w).length >= maxOf()) { d.querySelector('#bgMsg').textContent = '이 게임은 ' + (maxOf() + 1) + '명까지 할 수 있어요.'; return; } else w[k] = true;
          d.querySelector('#bgMsg').textContent = ''; draw(); }; });
      };
      draw();
      const done = (v) => { d.remove(); res(v); };
      d.querySelector('#bgNo').onclick = () => done(null);
      d.querySelector('#bgOk').onclick = () => {
        if (!Object.keys(w).length) { d.querySelector('#bgMsg').textContent = '함께할 친구를 한 명 이상 골라 주세요.'; return; }
        done({ g, w: Object.assign({}, w), day: todayStr() });
      };
    });
  }
})();
