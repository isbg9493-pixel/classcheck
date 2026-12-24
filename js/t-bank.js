/**
 * 교사 화면 ⑥ 💰 MKL 학급 은행
 *   [학생 통장]  잔액·이번 주 적립·오늘 앱별 적립, 선생님 보너스 주기/빼기, 장부 보기(취소는 반대 줄을 더해서 — 기록은 지우지 않는다)
 *   [구매 신청]  대기 중 신청 승인(잔액·재고 확인 → 장부 차감 + 효과)/반려, 최근 처리 내역
 *   [상점]      품목 추가·수정·켜고 끄기·삭제·◀▶ 순서 (가격·재고·주기·효과)
 *   [앱 상한]    앱마다 한 번 최대·하루 상한·켜기
 *   [목표·시즌]  반 목표 게이지, 시즌 종료(장부를 archive 로 옮기고 비우기)
 *
 * 처음 열 때 bank/apps·bank/shop 이 비어 있으면 기본값(BANK.APPS·BANK.SHOP)을 넣는다.
 */
(function () {
  'use strict';
  // 이 화면 안에서 먼저 찾는 $ (2026-12-12): 같은 id(add·cp·csv·pw…)가 다른 메뉴 화면에도 있어서, 문서 전체에서 찾으면 먼저 그려진 남의 단추에 동작이 붙었다(상점 [＋ 품목 추가]가 안 눌림)
  const $ = (id) => { const pg = document.getElementById('p-bank'); return (pg && pg.querySelector('[id="' + id + '"]')) || document.getElementById(id); };
  let tab = store.get('btab', 'acct');
  const B = () => T.d.bank || {};
  const nowDay = () => todayStr();

  T.pages.bank = {
    render(el) {
      if (el.querySelector('input:focus, select:focus')) return;   // 입력 중이면 다시 그리지 않는다
      const b = B();
      if (T.bankDenied) {
        el.innerHTML = '<div class="card"><h2>🔐 보안 규칙을 새로 게시해 주세요</h2><p>MKL 장부를 읽을 수 없어요. Firebase 프로젝트의 보안 규칙이 MKL이 생기기 전 것이에요.</p>' +
          '<ol><li>Firebase 콘솔 → 이 프로젝트 → <b>Realtime Database</b> → <b>규칙</b> 탭</li><li>아래 [규칙 복사]를 눌러 규칙 칸을 통째로 바꾸고 <b>게시</b></li><li>이 화면을 새로고침</li></ol>' +
          '<div class="row"><button class="btn primary" id="cpR">📋 규칙 복사</button><a class="btn ghost" href="https://console.firebase.google.com/" target="_blank" rel="noopener">Firebase 콘솔 열기</a></div>' +
          '<p class="small muted">규칙을 게시하기 전에 학생이 채운 보드는, 게시 뒤 학생 화면을 다시 열면 MKL이 소급해서 들어와요(하루 상한까지).</p></div>';
        $('cpR').onclick = () => fetch('database.rules.json?v=' + Date.now()).then((r) => r.text()).then((t) => navigator.clipboard.writeText(t)).then(() => toast('규칙을 복사했어요!'), () => toast('복사가 막혔어요. 저장소의 database.rules.json 을 열어 복사해 주세요.'));
        return;
      }
      const waits = waiting();
      const seg = [['acct', '👛 학생 통장'], ['orders', '🛒 구매 신청' + (waits.length ? ' (' + waits.length + ')' : '')], ['shop', '🏪 상점'], ['apps', '⚖️ 앱 상한'], ['goal', '🎯 목표·시즌'], ['bg', '🎲 보드게임' + (bgOpen().length ? ' (' + bgOpen().length + ')' : '')]];
      el.innerHTML = '<div class="row" style="margin-bottom:12px"><div class="seg" id="bseg">' + seg.map(([k, n]) => '<button data-v="' + k + '" class="' + (tab === k ? 'on' : '') + '">' + n + '</button>').join('') + '</div></div><div id="bbody"></div>';
      el.querySelectorAll('#bseg button').forEach((x) => { x.onclick = () => { tab = x.dataset.v; store.set('btab', tab); T.render(); }; });
      (({ acct, orders, shop, apps, goal, bg: bgPage })[tab] || acct)($('bbody'));
    }
  };

  /* ---------- 공통 ---------- */
  const ledgerOf = (sid) => (B().ledger || {})[sid] || {};
  function waiting() {
    const out = [];
    Object.entries(B().orders || {}).forEach(([sid, os]) => Object.entries(os || {}).forEach(([oid, o]) => { if (o.state === 'wait') out.push(Object.assign({ sid, oid }, o)); }));
    return out.sort((a, b) => a.at - b.at);
  }
  /** 선생님이 장부에 한 줄 쓰기 (보너스·취소·구매 차감) */
  function teacherEntry(sid, amt, why, app, ref) {
    const now = T.FB.now();
    const e = { app: app || 'teacher', amt: Number(amt), why: String(why).slice(0, 40), at: now, day: BANK.dayOf(new Date(now)), dn: BANK.dayNo(now) };
    if (ref) e.ref = String(ref).slice(0, 60);
    return ['bank/ledger/' + sid + '/' + BANK.newId(), e];
  }

  /**
   * 🧮 이번 기간(주·달·전체)에 팔린 개수를 장부에서 다시 센다 → {품목: 개수}
   * 장부의 상점 줄(app 'shop', ref = 신청 번호) 가운데 환불(취소)되지 않은 것을, 승인한 날이 속한 기간으로 묶는다.
   * 예전에는 '신청한 때의 기간'에만 더해서, 지난주에 신청한 것을 이번 주에 승인하거나 품목의 기간(매주↔매달↔없음)을 바꾸면
   * 학생 화면 재고가 줄지 않았다(2026-12-10). 이제 이 값으로 bank/sold 를 맞춘다(T.soldSync).
   */
  function soldCount() {
    const shop = B().shop || {}, orders = B().orders || {}, out = {};
    Object.keys(B().ledger || {}).forEach((sid) => {
      const L = B().ledger[sid] || {}, undone = {};
      Object.values(L).forEach((e) => { if (e && e.app === 'teacher' && e.ref && /^(취소|환불):/.test(e.why || '')) undone[e.ref] = 1; });
      Object.keys(L).forEach((id) => {
        const e = L[id]; if (!e || e.app !== 'shop' || !e.ref || undone[id]) return;
        const o = (orders[sid] || {})[e.ref], it = o && shop[o.item]; if (!it) return;
        if (BANK.periodKey(it.period, new Date(e.at)) !== BANK.periodKey(it.period, new Date(T.FB.now()))) return;   // 지난 기간에 판 것 (장부 시각끼리 견줌)
        out[o.item] = (out[o.item] || 0) + 1;
      });
    });
    return out;
  }
  const usedNow = (id) => soldCount()[id] || 0;
  let soldTimer = null;
  T.soldSync = () => {   // 듣기가 섞여 오므로 1초 모았다가, 다른 것만 올림
    clearTimeout(soldTimer);
    soldTimer = setTimeout(() => {
      if (!T.d.bank || T.bankDenied || !T.d.bank.shop) return;
      const cnt = soldCount(), sold = B().sold || {}, up = {};
      Object.keys(B().shop).forEach((id) => {
        const k = BANK.periodKey(B().shop[id].period), want = cnt[id] || 0, have = Number((sold[id] || {})[k]) || 0;
        if (want !== have) up['bank/sold/' + id + '/' + k] = want || null;
      });
      if (Object.keys(up).length) T.FB.update('', up).catch(() => {});
    }, 1000);
  };

  /* 📈 수요에 따른 물가 (2026-12-18, meta/market = {on, wk}) — 주가 바뀐 뒤 선생님 화면이 처음 열릴 때 한 번,
   * 지난주 신청 수(대기·승인·반려 모두 = 사고 싶어 한 수)로 품목마다 BANK.marketNext → bank/shop/{품목}/price·base·chg.
   * 이미 들어온 신청은 신청할 때 값 그대로 승인된다(주문에 가격이 들어 있음). 규칙 변경 없음(상점 칸은 더 넣을 수 있음) */
  const MK = () => (T.d.meta || {}).market || {};
  function lastWeekReq() {
    const prev = BANK.periodKey('week', new Date(T.FB.now() - 7 * 864e5)), out = {};
    Object.values(B().orders || {}).forEach((os) => Object.values(os || {}).forEach((o) => { if (o && o.item && BANK.periodKey('week', new Date(o.at)) === prev) out[o.item] = (out[o.item] || 0) + 1; }));
    return out;
  }
  let mkTimer = null;
  T.marketSync = () => {
    clearTimeout(mkTimer);
    mkTimer = setTimeout(() => {
      const m = MK(); if (!m.on || !T.d.bank || T.bankDenied || !B().shop) return;
      const wk = BANK.periodKey('week', new Date(T.FB.now()));
      if (m.wk === wk) return;
      const req = lastWeekReq(), up = { 'meta/market/wk': wk, 'meta/market/at': T.FB.now() }, log = [];
      Object.keys(B().shop).forEach((id) => {
        const it = B().shop[id]; if (!it || !it.name) return;
        const n = BANK.marketNext(it, req[id] || 0);
        up['bank/shop/' + id + '/base'] = n.base; up['bank/shop/' + id + '/chg'] = n.chg;
        if (n.price !== it.price) { up['bank/shop/' + id + '/price'] = n.price; log.push((it.icon || '') + it.name + ' ' + it.price + '→' + n.price); }
      });
      up['meta/market/log'] = log.join(' · ').slice(0, 400) || '바뀐 값 없음';
      T.FB.update('', up).catch(() => {});
    }, 1200);
  };
  // 켜기: 지금 값을 기준 가격으로 · 이번 주부터 세기 / 끄기: 모든 값을 기준 가격으로 되돌림
  async function marketToggle() {
    const on = !MK().on, up = { 'meta/market/on': on || null, 'meta/market/wk': on ? BANK.periodKey('week', new Date(T.FB.now())) : null, 'meta/market/log': null };
    if (!on && !(await ask('📈 물가 자동 조정을 끌까요?\n모든 품목 값이 처음 정한 기준 가격으로 돌아가요.', '끄기'))) return;
    Object.keys(B().shop || {}).forEach((id) => {
      const it = B().shop[id]; if (!it || !it.name) return;
      if (on) { if (!it.base) up['bank/shop/' + id + '/base'] = it.price; up['bank/shop/' + id + '/chg'] = 0; }
      else { if (it.base) up['bank/shop/' + id + '/price'] = it.base; up['bank/shop/' + id + '/chg'] = null; up['bank/shop/' + id + '/base'] = null; }
    });
    await T.FB.update('', up).then(() => toast(on ? '물가 자동 조정을 켰어요. 다음 주 월요일부터 지난주 인기에 따라 값이 바뀌어요.' : '껐어요. 값이 기준 가격으로 돌아갔어요.')).catch(() => toast('저장하지 못했어요.'));
  }

  /* 🔗 하루 MKL 과 물가 연동 (2026-12-20, meta/shopLink = {on, rate, W(마지막으로 맞춘 한 주 벌이), log}) —
   * 품목마다 w(한 주 벌이의 몇 배)를 들고, 기준 값 = w × 한 주 벌이(하루 최대 × 5일 × rate).
   * 앱 상한·켜기를 바꿔 한 주 벌이가 달라지면 선생님 화면이 열릴 때 값을 다시 맞춘다. 물가 자동 조정이 켜져 있으면
   * 기준 가격(base)을 바꾸고 지금 값은 같은 비율로 옮긴다. 이미 들어온 신청은 신청한 값 그대로. 규칙 변경 없음 */
  const LK = () => (T.d.meta || {}).shopLink || {};
  const weekNow = () => BANK.weekRef(B().apps || BANK.APPS, LK().rate);
  /** 한 품목을 새 한 주 벌이 W 에 맞춘 값 → update 칸에 넣고 바뀐 내용 글을 돌려줌(안 바뀌면 '') */
  function relink(up, id, it, W) {
    const w = BANK.wOf(id, it), nb = BANK.linkPrice(w, W), mk = MK().on && it.base;
    const ob = mk ? Number(it.base) : Number(it.price);
    if (!(it.w > 0)) up['bank/shop/' + id + '/w'] = w;
    if (nb === ob) return '';
    if (mk) {
      const np = Math.max(nb, Math.min(Math.round(nb * BANK.MARKET.max), Math.round(Number(it.price) * nb / ob)));
      up['bank/shop/' + id + '/base'] = nb; up['bank/shop/' + id + '/price'] = np;
      return (it.icon || '') + it.name + ' ' + it.price + '→' + np;
    }
    up['bank/shop/' + id + '/price'] = nb;
    return (it.icon || '') + it.name + ' ' + it.price + '→' + nb;
  }
  let lkTimer = null;
  T.linkSync = () => {
    clearTimeout(lkTimer);
    lkTimer = setTimeout(() => {
      const l = LK(); if (!l.on || !T.d.bank || T.bankDenied || !B().shop || !B().apps) return;
      const W = weekNow(); if (l.W === W) return;
      const up = { 'meta/shopLink/W': W, 'meta/shopLink/at': T.FB.now() }, log = [];
      Object.keys(B().shop).forEach((id) => { const it = B().shop[id]; if (it && it.name) { const t = relink(up, id, it, W); if (t) log.push(t); } });
      up['meta/shopLink/log'] = ('한 주 벌이 ' + (l.W || '?') + ' → ' + W + ' MKL' + (log.length ? ' · ' + log.join(' · ') : '')).slice(0, 400);
      T.FB.update('', up).catch(() => {});
    }, 1300);
  };
  async function linkToggle() {
    const on = !LK().on;
    if (!on) {
      if (!(await ask('🔗 하루 MKL 과 물가 연동을 끌까요?\n지금 값은 그대로 남고, 앞으로 앱 상한을 바꿔도 값이 따라 바뀌지 않아요.', '끄기'))) return;
      return T.FB.update('', { 'meta/shopLink/on': null, 'meta/shopLink/W': null, 'meta/shopLink/log': null }).then(() => toast('연동을 껐어요.')).catch(() => toast('저장하지 못했어요.'));
    }
    const W = weekNow(), up = { 'meta/shopLink/on': true, 'meta/shopLink/W': W, 'meta/shopLink/at': T.FB.now() }, log = [];
    Object.keys(B().shop || {}).forEach((id) => { const it = B().shop[id]; if (it && it.name) { const t = relink(up, id, it, W); if (t) log.push(t); } });
    if (!(await ask('🔗 하루 MKL 과 물가를 연동할까요?\n\n지금 하루 최대 ' + BANK.dailyMax(B().apps) + ' MKL → 한 주 보통 약 ' + W + ' MKL 로 보고 값을 맞춰요.\n\n' + (log.length ? log.join('\n') : '바뀌는 값이 없어요.') + '\n\n이미 들어온 신청은 신청한 값 그대로 승인돼요.', '연동하기'))) return;
    up['meta/shopLink/log'] = ('켬 · 한 주 벌이 ' + W + ' MKL' + (log.length ? ' · ' + log.join(' · ') : '')).slice(0, 400);
    await T.FB.update('', up).then(() => toast('연동했어요. 앞으로 앱 상한을 바꾸면 값이 저절로 따라가요.')).catch(() => toast('저장하지 못했어요.'));
  }
  async function linkRate() {
    const cur = Math.round((LK().rate || BANK.LINK.rate) * 100);
    const v = await (window.AK ? AK.prompt : (m) => Promise.resolve(prompt(m)))('학생이 하루 최대 MKL 의 몇 %쯤 번다고 볼까요? (10~100)\n지금 ' + cur + '%', { value: String(cur) });
    if (v == null) return;
    const n = Math.round(Number(v)); if (!(n >= 10 && n <= 100)) return toast('10에서 100 사이 숫자로 넣어 주세요.');
    T.FB.update('', { 'meta/shopLink/rate': n / 100 }).then(() => toast(LK().on ? '바꿨어요. 값을 다시 맞춰요.' : '바꿨어요.')).catch(() => toast('저장하지 못했어요.'));
  }

  /* ---------- 학생 통장 ---------- */
  function acct(el) {
    const weekFrom = BANK.periodKey('week');
    const today = BANK.todayByApp;
    const rows = T.students().map((s) => {
      const L = ledgerOf(s.sid), bal = BANK.balance(L), wk = BANK.earnedSince(L, weekFrom);
      const t = today(((B().daily || {})[s.sid]), T.FB.now());
      const recent = Object.values(L).filter((e) => e.at > T.FB.now() - 10 * 60000 && e.amt > 0 && e.app !== 'teacher').length;
      const chips = Object.keys(t).map((a) => '<span class="chip' + (t[a] >= ((B().apps || {})[a] || {}).cap ? ' warn' : '') + '">' + esc(BANK.appName(B().apps, a)) + ' ' + t[a] + '</span>').join('');
      return '<tr><td>' + s.no + '</td><td><button class="link" data-h="' + s.sid + '">' + esc(s.name) + '</button>' + (recent >= 6 ? ' <span class="chip warn" title="10분 안에 적립이 많아요">⚠️ 몰림</span>' : '') + '</td>' +
        '<td class="num"><b>' + bal + '</b></td><td class="num">' + (wk ? '+' + wk : '') + '</td><td>' + chips + '</td>' +
        '<td><button class="btn sm" data-g="' + s.sid + '">± 주기</button></td></tr>';
    }).join('');
    el.innerHTML = '<div class="card"><div class="row"><h2 class="grow">👛 학생 통장 (MKL)</h2><button class="btn" id="gAll">🎁 반 전체에 주기</button><button class="btn ghost" id="csvB">📥 CSV</button></div>' +
      '<p class="small muted">잔액 = 장부 합계. 적립은 앱마다 하루 상한까지만 들어와요(⚖️ 앱 상한). 노란 칩 = 오늘 상한 도달.</p>' +
      '<table class="tbl"><thead><tr><th>번호</th><th>이름</th><th>잔액</th><th>이번 주</th><th>오늘 적립</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
    el.querySelectorAll('[data-g]').forEach((x) => (x.onclick = () => giveModal([x.dataset.g])));
    el.querySelectorAll('[data-h]').forEach((x) => (x.onclick = () => history(x.dataset.h)));
    $('gAll').onclick = () => giveModal(T.students().map((s) => s.sid));
    $('csvB').onclick = () => download('MKL_통장_' + nowDay() + '.csv', toCSV([['번호', '이름', '잔액', '이번 주 적립']].concat(T.students().map((s) => [s.no, s.name, BANK.balance(ledgerOf(s.sid)), BANK.earnedSince(ledgerOf(s.sid), weekFrom)]))), 'text/csv');
  }
  function giveModal(sids) {
    const who = sids.length === 1 ? T.name(sids[0]) : '반 전체 ' + sids.length + '명';
    const reasons = ['🙋 발표 참여', '🤝 친구 도움', '🧹 정리정돈', '💯 과제 우수', '📚 독서', '🌟 반 목표 달성'];
    let pts = 2, why = reasons[0];
    const m = T.modal('<h3>🎁 ' + esc(who) + '에게 MKL</h3>' +
      '<div class="row" id="pt">' + [-5, -3, -1, 1, 2, 3, 5, 10].map((p) => '<button class="btn sm' + (p === pts ? ' primary' : '') + '" data-p="' + p + '">' + (p > 0 ? '+' : '') + p + '</button>').join('') + '</div>' +
      '<div class="row" id="ws" style="margin-top:8px">' + reasons.map((w) => '<button class="btn sm ghost' + (w === why ? ' on' : '') + '" data-w="' + esc(w) + '">' + esc(w) + '</button>').join('') + '</div>' +
      '<input id="wt" maxlength="30" placeholder="직접 쓰기 (선택)" style="width:100%;margin-top:8px">' +
      '<div class="row end" style="margin-top:12px"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="ok">주기</button></div>', 'small');
    m.querySelectorAll('#pt button').forEach((x) => (x.onclick = () => { pts = Number(x.dataset.p); m.querySelectorAll('#pt button').forEach((y) => y.classList.toggle('primary', y === x)); }));
    m.querySelectorAll('#ws button').forEach((x) => (x.onclick = () => { why = x.dataset.w; m.querySelectorAll('#ws button').forEach((y) => y.classList.toggle('on', y === x)); }));
    m.querySelector('#ok').onclick = async () => {
      const w = m.querySelector('#wt').value.trim() || why;
      const up = {}; sids.forEach((sid) => { const [p, e] = teacherEntry(sid, pts, w); up[p] = e; });
      await T.upd('', up, who + ' ' + (pts > 0 ? '+' : '') + pts + ' MKL').catch(() => {});
      m.close();
    };
  }
  function history(sid) {
    const L = ledgerOf(sid), list = BANK.entries(L), undone = {};
    list.forEach((e) => { if (e.app === 'teacher' && e.ref && /^(취소|환불):/.test(e.why || '')) undone[e.ref] = 1; });   // 이미 되돌린 줄은 다시 못 누르게
    const m = T.modal('<h3>📒 ' + esc(T.name(sid)) + ' 장부 · 잔액 ' + BANK.balance(L) + ' MKL</h3>' +
      '<div style="max-height:60vh;overflow:auto"><table class="tbl"><thead><tr><th>날짜</th><th>어디서</th><th>내용</th><th>MKL</th><th></th></tr></thead><tbody>' +
      (list.map((e) => '<tr><td>' + esc((e.day || '').slice(5)) + '</td><td>' + esc(BANK.appName(B().apps, e.app)) + '</td><td>' + esc(e.why) + '</td><td class="num ' + (e.amt < 0 ? 'neg' : '') + '">' + (e.amt > 0 ? '+' : '') + e.amt + '</td>' +
        '<td>' + (undone[e.id] ? '<span class="small muted">취소됨</span>' : !/^(취소|환불):/.test(e.why) ? '<button class="btn sm ghost" data-x="' + e.id + '">' + (e.app === 'shop' ? '환불' : '취소') + '</button>' : '') + '</td></tr>').join('') || '<tr><td colspan="5" class="muted">아직 기록이 없어요.</td></tr>') +
      '</tbody></table></div><div class="row end"><button class="btn primary" data-close>닫기</button></div>', 'wide');
    m.querySelectorAll('[data-x]').forEach((x) => (x.onclick = async () => {
      const e = L[x.dataset.x];
      if (!(await ask('"' + e.why + '" ' + (e.amt > 0 ? '+' : '') + e.amt + ' MKL 을 취소할까요?\n(지우지 않고 반대 기록을 더해요)', '취소하기'))) return;
      const shopBuy = e.app === 'shop';   // 🛒 구매 환불: MKL 을 돌려주고, 재고도 다시 채워짐(soldSync), 학생 화면엔 '돌려받았어요'
      const [p, v] = teacherEntry(sid, -e.amt, (shopBuy ? '환불: ' : '취소: ') + e.why, 'teacher', x.dataset.x);
      const up = { [p]: v };
      const od = shopBuy && e.ref ? ((B().orders || {})[sid] || {})[e.ref] : null;
      if (od) up['bank/orders/' + sid + '/' + e.ref + '/state'] = 'no';
      if (od && od.cf) up['bank/cafepass/' + od.cf.day + '/' + e.ref] = null;   // ☕ 환불하면 카페 이용권도 꺼진다
      await T.upd('', up, shopBuy ? '환불했어요. 재고도 다시 채워져요.' : '취소했어요.').catch(() => {}); m.close(); history(sid);
    }));
  }

  /* ---------- 구매 신청 ---------- */
  function orders(el) {
    const shopD = B().shop || {}, sold = B().sold || {};
    const w = waiting();
    const done = [];
    Object.entries(B().orders || {}).forEach(([sid, os]) => Object.entries(os || {}).forEach(([oid, o]) => { if (o.state !== 'wait') done.push(Object.assign({ sid, oid }, o)); }));
    done.sort((a, b) => b.at - a.at);
    const perks = B().perks || {};
    const pk = Object.keys(perks).filter((s) => perks[s] && perks[s].seatPick).map((s) => esc(T.name(s)) + '(' + esc(perks[s].seatPick) + ')');
    const djW = w.filter((o) => o.song);
    el.innerHTML = '<div class="card"><div class="row"><h2 class="grow">🛒 대기 중인 구매 신청</h2>' + (djW.length > 1 ? '<button class="btn sm primary" id="djAll">🎵 신청곡 ' + djW.length + '곡 모두 승인</button>' : '') + '</div>' +
      (w.length ? '<table class="tbl"><thead><tr><th>신청</th><th>이름</th><th>품목</th><th>가격</th><th>잔액 → 승인 뒤</th><th>재고</th><th></th></tr></thead><tbody>' + w.map((o) => {
        const bal = BANK.balance(ledgerOf(o.sid)), it = shopD[o.item] || {}, used = usedNow(o.item);
        const stockTxt = it.stock ? (it.stock - used) + '/' + it.stock : '∞';
        return '<tr><td>' + new Date(o.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '</td><td>' + esc(T.name(o.sid)) + '</td><td>' + esc((it.icon || '') + ' ' + o.name) + (o.bg ? bgCell(o) : '') + (o.cf ? cfCell(o) : '') + (o.song ? '<div class="small">🎵 <b>' + esc(o.song) + '</b></div>' : '') + '</td><td class="num">' + o.price + '</td>' +
          '<td class="num ' + (bal < o.price ? 'neg' : '') + '">' + bal + ' → ' + (bal - o.price) + '</td><td>' + stockTxt + '</td>' +
          '<td><button class="btn sm primary" data-ok="' + o.sid + '|' + o.oid + '">승인</button> <button class="btn sm ghost" data-no="' + o.sid + '|' + o.oid + '">반려</button></td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted">대기 중인 신청이 없어요.</p>') +
      (pk.length ? '<p class="small">🪑 자리선택 우선권: ' + pk.join(', ') + '</p>' : '') + '</div>' +
      (function () {   // 🎵 승인한 신청곡 — 아직 안 튼 곡만 보이고, 튼 곡은 접어 둔다(2026-12-17: 쌓여서 보기 싫었음)
        const songs = done.filter((o) => o.song && o.state === 'ok');
        if (!songs.length) return '';
        const li = (o) => '<li class="' + (o.played ? 'played' : '') + '"><span class="grow"><b>' + esc(o.song) + '</b> <small class="muted">' + esc(T.name(o.sid)) + ' · ' + new Date(o.at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) + '</small></span>' +
          '<a class="btn sm ghost" target="_blank" rel="noopener noreferrer" href="https://music.youtube.com/search?q=' + encodeURIComponent(o.song) + '"' + (o.played ? '' : ' data-ym="' + o.sid + '|' + o.oid + '"') + '>🎧 유튜브 뮤직</a>' +
          (o.played ? '<span class="chip ok">✓ 틀었어요</span>' : '<button class="btn sm primary" data-pl="' + o.sid + '|' + o.oid + '">✓ 틀었어요</button>') + '</li>';
        const todo = songs.filter((o) => !o.played).sort((a, b) => a.at - b.at), played = songs.filter((o) => o.played);   // 틀 곡은 신청한 차례대로
        return '<div class="card"><h3>🎵 신청곡' + (todo.length ? ' <small class="muted">틀 곡 ' + todo.length + '개 · 🎧 를 누르면 유튜브 뮤직에서 열리고 목록에서 빠져요</small>' : '') + '</h3>' + (todo.length ? '<ul class="song-list">' + todo.map(li).join('') + '</ul>' : '<p class="muted small">틀 곡이 없어요.</p>') +
          (played.length ? '<details class="fold" id="odSongs"><summary>✓ 튼 곡 ' + played.length + '개 보기</summary><ul class="song-list">' + played.map(li).join('') + '</ul></details>' : '') + '</div>';
      })() +
      // 📜 처리한 내역 — 접어 두고, 펼치면 전부(예전엔 최근 15건이 늘 보였다)
      (done.length ? '<details class="card fold" id="odDone"><summary>📜 처리한 내역 ' + done.length + '건 보기</summary>' + done.map((o) => '<div class="small od-row">' + (o.state === 'ok' ? '✅' : '↩️') + ' <span class="muted">' + new Date(o.at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) + '</span> ' + esc(T.name(o.sid)) + ' · ' + esc(o.name) + (o.bg ? bgCell(o) : '') + (o.song ? ' · 🎵 ' + esc(o.song) : '') + ' · ' + o.price + ' MKL</div>').join('') + '</details>' : '');
    el.querySelectorAll('[data-ok]').forEach((x) => (x.onclick = () => approve(...x.dataset.ok.split('|'))));
    // 🎵 신청곡 한꺼번에 승인(2026-12-17): 신청한 차례대로 하나씩(잔액·재고가 모자라면 그 곡에서 묻는다) → 아래 🎵 신청곡 목록에 차례로 들어감
    if ($('djAll')) $('djAll').onclick = async () => { const list = waiting().filter((o) => o.song).sort((a, b) => a.at - b.at); for (const o of list) await approve(o.sid, o.oid); };
    // 🎧 유튜브 뮤직으로 열면 '틀었어요'로 — 목록에서 빠져 접힌 '튼 곡'으로(링크가 먼저 열리게 조금 뒤에)
    el.querySelectorAll('[data-ym]').forEach((x) => x.addEventListener('click', () => { const [sid, oid] = x.dataset.ym.split('|'); setTimeout(() => T.upd('', { ['bank/orders/' + sid + '/' + oid + '/played']: true }).catch(() => {}), 600); }));
    el.querySelectorAll('[data-pl]').forEach((x) => (x.onclick = () => { const [sid, oid] = x.dataset.pl.split('|'); T.upd('', { ['bank/orders/' + sid + '/' + oid + '/played']: true }, '틀었어요 ✓').catch(() => {}); }));
    el.querySelectorAll('[data-no]').forEach((x) => (x.onclick = async () => { const [sid, oid] = x.dataset.no.split('|'); await T.upd('', { ['bank/orders/' + sid + '/' + oid + '/state']: 'no' }, '반려했어요.').catch(() => {}); }));
  }
  async function approve(sid, oid) {
    const o = ((B().orders || {})[sid] || {})[oid]; if (!o || o.state !== 'wait') return;
    const it = (B().shop || {})[o.item] || {}, bal = BANK.balance(ledgerOf(sid));
    const used = usedNow(o.item);   // 지금 기간에 이미 승인한 개수 (장부에서 셈)
    if (bal < o.price && !(await ask(T.name(sid) + ' 잔액이 ' + bal + ' MKL 이라 모자라요(' + o.price + ').\n그래도 승인할까요? 잔액이 마이너스가 돼요.', '그래도 승인', true))) return;
    if (it.stock && used >= it.stock && !(await ask('이번 ' + (it.period === 'week' ? '주' : it.period === 'month' ? '달' : '') + ' 재고(' + it.stock + '개)를 다 썼어요. 그래도 승인할까요?', '그래도 승인', true))) return;
    // 🎲 보드게임 대여권: 신청한 날만 쓸 수 있다 — 날짜가 지난 신청은 승인하지 않고 반려를 권한다. 같은 게임을 오늘 이미 빌려 가 정리 확인 전이면 한 번 묻는다
    if (o.bg) {
      if (o.bg.day !== todayStr()) {
        if (await ask(T.name(sid) + ' 학생의 ' + o.bg.day + ' 보드게임 대여 신청이에요.\n대여권은 신청한 날만 쓸 수 있어서 승인할 수 없어요. 반려할까요? (MKL 은 빠지지 않아요)', '반려하기')) await T.upd('', { ['bank/orders/' + sid + '/' + oid + '/state']: 'no' }, '반려했어요.').catch(() => {});
        return;
      }
      const busy = bgOpen().filter((r) => r.g === o.bg.g && r.day === todayStr());
      if (busy.length && !(await ask(gameName(o.bg.g) + ' 은(는) 오늘 ' + busy.map((r) => T.name(r.sid)).join(', ') + ' 학생이 빌려 가서 아직 정리 확인 전이에요. 그래도 승인할까요?', '그래도 승인'))) return;
    }
    // ☕ 보드게임 카페 이용권: 날짜가 지난 신청은 반려를 권하고, 함께할 친구 수(게임 최소 인원 − 1)가 맞는지 본다
    if (o.cf) {
      if (o.cf.day < todayStr()) {
        if (await ask(T.name(sid) + ' 학생의 ' + o.cf.day + ' 카페 이용권 신청이에요.\n날짜가 지나서 승인할 수 없어요. 반려할까요? (MKL 은 빠지지 않아요)', '반려하기')) await T.upd('', { ['bank/orders/' + sid + '/' + oid + '/state']: 'no' }, '반려했어요.').catch(() => {});
        return;
      }
      const nw = Object.keys(o.cf.w || {}).length, need = BANK.cafeNeed(o.cf.g);
      if (!BANK.cafeGame(o.cf.g) || nw !== need) { toast('게임이나 함께할 친구 수(' + need + '명)가 맞지 않는 신청이에요. 반려해 주세요.'); return; }
    }
    const [p, e] = teacherEntry(sid, -o.price, (it.icon || '🛒') + ' ' + o.name + (o.bg ? ' — ' + gameName(o.bg.g) : '') + (o.cf ? ' — ' + cafeName(o.cf.g) : ''), 'shop', oid);
    const up = { [p]: e, ['bank/orders/' + sid + '/' + oid + '/state']: 'ok', ['bank/sold/' + o.item + '/' + BANK.periodKey(it.period)]: used + 1 };   // 승인하는 지금의 기간에 더함
    // 상점 효과
    if (it.effect === 'groupPoint') up['bonus/' + todayStr() + '/' + BANK.newId()] = { s: sid, pts: 1, why: '🛒 MKL 모둠점수', at: T.FB.now() };
    if (it.effect === 'seatPick') up['bank/perks/' + sid + '/seatPick'] = addMonth(monthKey(), 1);
    if (o.cf) {   // ☕ 이용권 켜기: 웹 보드게임 카페(boardcafe)가 읽는 표 — 게임·시간·들어갈 수 있는 학생(산 학생 + 친구). 일주일 넘은 표는 이때 치운다
      up['bank/cafepass/' + o.cf.day + '/' + oid] = { g: o.cf.g, sn: (cafeSlot(o.cf.slot) || {}).name || '', from: o.cf.from, to: o.cf.to, o: sid, m: Object.assign({ [sid]: true }, o.cf.w || {}), at: T.FB.now() };
      const old = new Date(); old.setDate(old.getDate() - 7); Object.keys(B().cafepass || {}).forEach((d) => { if (d < todayStr(old)) up['bank/cafepass/' + d] = null; });
    }
    if (o.bg) up['bank/rentals/' + oid] = { sid, g: o.bg.g, gname: gameName(o.bg.g), w: o.bg.w || {}, day: o.bg.day, at: T.FB.now() };   // 🎲 대여 기록(누가·무엇을·누구와) — 정리·분실 책임 확인용
    await T.upd('', up, T.name(sid) + ' · ' + o.name + ' 승인' + (it.effect === 'groupPoint' ? ' (모둠 보너스 +1)' : '')).catch(() => {});
  }

  /* ---------- 🎲 보드게임 대여 (2026-12-13) ----------
   * 학생이 대여권을 살 때 게임·함께할 친구를 고르고(bank/orders/…/bg), 선생님이 그날 승인하면 bank/rentals/{주문 id} 에 기록이 남는다.
   * 정리·분실 책임을 따질 때 '누가 · 무엇을 · 누구와 · 언제' 를 보고, 다 쓰면 [✅ 정리 잘함] / [⚠️ 문제 있음 + 메모]로 확인(ret)한다.
   */
  const gameName = (g) => { const x = (B().games || {})[g]; return x ? (x.icon && !x.img ? x.icon + ' ' : '') + x.name : '(지운 게임)'; };
  const rentals = () => Object.keys(B().rentals || {}).map((k) => Object.assign({ id: k }, B().rentals[k])).sort((a, b) => (b.day || '').localeCompare(a.day || '') || b.at - a.at);
  function bgOpen() { return rentals().filter((r) => !r.ret); }
  const withNames = (w) => Object.keys(w || {}).map((f) => T.name(f)).join(', ');
  function bgCell(o) { return '<div class="small muted">' + esc(gameName(o.bg.g)) + ' · 함께: ' + esc(withNames(o.bg.w) || '없음') + (o.bg.day !== todayStr() ? ' · <b class="neg">' + esc(o.bg.day) + ' 신청(날짜 지남)</b>' : '') + '</div>'; }
  /* ---------- ☕ 보드게임 카페 이용권 (2026-12-24) ----------
   * 웹 보드게임 카페(저장소 boardcafe)의 '자율 카페'를 여는 표. 학생이 살 때 게임·시간대·함께할 친구(게임 최소 인원 − 1)를 고르고(bank/orders/…/cf),
   * 선생님이 승인하면 bank/cafepass/{날짜}/{주문 id} 가 생긴다 → 카페가 이 표를 읽어 그 게임·그 시간에만 연다. 시간대는 bank/cafe/slots.
   */
  const cafeName = (g) => { const x = BANK.cafeGame(g); return x ? x.icon + ' ' + x.name : '(모르는 게임)'; };
  const cafeSlot = (id) => ((B().cafe || {}).slots || {})[id];
  const passList = () => Object.keys(B().cafepass || {}).flatMap((d) => Object.keys(B().cafepass[d] || {}).map((k) => Object.assign({ day: d, id: k }, B().cafepass[d][k]))).sort((a, b) => a.day.localeCompare(b.day) || a.from.localeCompare(b.from));
  function cfCell(o) { const c = o.cf; return '<div class="small muted">' + esc(cafeName(c.g)) + ' · ' + esc(c.day === todayStr() ? '오늘' : c.day.slice(5).replace('-', '/')) + ' ' + esc(c.from + '~' + c.to) + ' · 함께: ' + esc(withNames(c.w) || '없음') + (c.day < todayStr() ? ' · <b class="neg">날짜 지남</b>' : '') + '</div>'; }
  function cafeCard() {
    const slots = BANK.cafeSlots(B().cafe), today = todayStr(), ps = passList().filter((x) => x.day >= today);
    return '<div class="card" id="cafeCard"><div class="row"><h2 class="grow">☕ 보드게임 카페 이용권</h2><a class="btn sm ghost" href="../boardcafe/host.html" target="_blank" rel="noopener">카페 진행 화면 ↗</a></div>' +
      '<p class="small muted">상점의 <b>☕ 보드게임 카페 이용권</b>을 승인하면, 그 학생과 함께할 친구가 <b>고른 게임을 고른 시간에만</b> 웹 보드게임 카페에서 할 수 있어요. 카페 진행 화면에서 <b>🔓 열어 두기 + 🎟️ 이용권 있어야</b>를 켜 두면 선생님이 화면을 꺼도 이용권이 있는 학생만 들어가요.</p>' +
      '<label class="field"><span>카페 번호 4자리 (학생 화면의 [☕ 카페 가기]가 이 번호로 열려요 · 비워도 돼요)</span><input id="cfCode" inputmode="numeric" maxlength="4" style="width:7em" value="' + esc(String((B().cafe || {}).code || '')) + '"></label>' +
      '<h3 class="sec">⏰ 쓸 수 있는 시간</h3><div class="bg-list">' + (slots.length ? slots.map((x) => '<div class="bg-item' + (x.on === false ? ' off' : '') + '"><span class="bg-th ico">⏰</span><div class="grow"><b>' + esc(x.name) + '</b><div class="small muted">' + esc(x.from + ' ~ ' + x.to) + (x.on === false ? ' · 꺼짐(학생이 못 골라요)' : '') + '</div></div>' +
        '<button class="btn sm" data-sed="' + x.id + '">수정</button><button class="btn sm ghost" data-son="' + x.id + '">' + (x.on === false ? '켜기' : '끄기') + '</button><button class="btn sm ghost" data-sdel="' + x.id + '">지우기</button></div>').join('') : '<p class="muted">시간이 없어요. 하나 더해 주세요.</p>') + '</div>' +
      '<div class="row"><button class="btn sm primary" id="slAdd">＋ 시간 추가</button></div>' +
      '<h3 class="sec">🎟️ 켜진 이용권 (오늘부터)</h3>' + (ps.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>날짜</th><th>시간</th><th>게임</th><th>들어갈 수 있는 학생</th><th></th></tr></thead><tbody>' +
        ps.map((x) => '<tr class="' + (x.day === today ? 'today' : '') + '"><td>' + esc(x.day.slice(5).replace('-', '/')) + (x.day === today ? ' <b>오늘</b>' : '') + '</td><td>' + esc((x.sn ? x.sn + ' ' : '') + x.from + '~' + x.to) + '</td><td>' + esc(cafeName(x.g)) + '</td><td><b>' + esc(T.name(x.o)) + '</b>' + esc(Object.keys(x.m || {}).filter((f) => f !== x.o).map((f) => ', ' + T.name(f)).join('')) + '</td><td><button class="btn sm ghost" data-poff="' + x.day + '|' + x.id + '">끄기</button></td></tr>').join('') +
        '</tbody></table></div><p class="small muted">[끄기]는 이용권만 꺼요. MKL 을 돌려주려면 👛 학생 통장의 장부에서 [환불]을 눌러 주세요(환불하면 이용권도 꺼져요).</p>' : '<p class="muted">켜진 이용권이 없어요.</p>') + '</div>';
  }
  function cafeBind(el) {
    const upd = (o, msg) => T.upd('', o, msg).catch(() => {});
    const q = (s) => el.querySelector(s);
    q('#cfCode').onchange = () => { const v = q('#cfCode').value.replace(/\D/g, '').slice(0, 4); if (v && v.length !== 4) return toast('카페 번호는 4자리예요.'); upd({ 'bank/cafe/code': v || null }, v ? '카페 번호를 저장했어요.' : '카페 번호를 지웠어요.'); };
    const edit = (id) => {
      const x = id ? cafeSlot(id) : { name: '', from: '12:40', to: '13:10' };
      const m = T.modal('<h3>⏰ ' + (id ? '시간 수정' : '시간 추가') + '</h3><label class="field"><span>이름 (예: 점심시간)</span><input id="sn" maxlength="20" value="' + esc(x.name || '') + '"></label>' +
        '<div class="row"><label class="field"><span>시작</span><input id="sf" type="time" value="' + esc(x.from) + '"></label><label class="field"><span>끝</span><input id="st" type="time" value="' + esc(x.to) + '"></label></div>' +
        '<div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">저장</button></div>');
      m.querySelector('#ok').onclick = async () => {
        const name = m.querySelector('#sn').value.trim(), from = m.querySelector('#sf').value.slice(0, 5), to = m.querySelector('#st').value.slice(0, 5);
        if (!name) return toast('이름을 적어 주세요.');
        if (!/^\d\d:\d\d$/.test(from) || !/^\d\d:\d\d$/.test(to) || from >= to) return toast('시작 시각이 끝 시각보다 앞이어야 해요.');
        const k = id || 's' + Date.now().toString(36);
        await upd({ ['bank/cafe/slots/' + k]: Object.assign({}, id ? x : { on: true, order: BANK.cafeSlots(B().cafe).length + 1 }, { name, from, to }) }, id ? '고쳤어요. 이미 승인한 이용권은 예전 시간 그대로예요.' : '더했어요.');
        m.close();
      };
    };
    q('#slAdd').onclick = () => edit(null);
    el.querySelectorAll('[data-sed]').forEach((x) => (x.onclick = () => edit(x.dataset.sed)));
    el.querySelectorAll('[data-son]').forEach((x) => (x.onclick = () => upd({ ['bank/cafe/slots/' + x.dataset.son + '/on']: cafeSlot(x.dataset.son).on === false })));
    el.querySelectorAll('[data-sdel]').forEach((x) => (x.onclick = async () => { if (await ask('"' + cafeSlot(x.dataset.sdel).name + '" 시간을 지울까요?\n이미 승인한 이용권은 그대로 남아요.', '지우기', true)) upd({ ['bank/cafe/slots/' + x.dataset.sdel]: null }, '지웠어요.'); }));
    el.querySelectorAll('[data-poff]').forEach((x) => (x.onclick = async () => { const [d, k] = x.dataset.poff.split('|'); if (await ask('이 이용권을 끌까요?\nMKL 은 돌려주지 않아요(돌려주려면 학생 통장에서 환불).', '끄기', true)) upd({ ['bank/cafepass/' + d + '/' + k]: null }, '이용권을 껐어요.'); }));
  }
  function bgPage(el) {
    const games = BANK.gameList(B().games), list = rentals(), today = todayStr();
    const thumb = (g) => g.img ? '<img class="bg-th" src="' + g.img + '" alt="">' : '<span class="bg-th ico">' + esc(g.icon || '🎲') + '</span>';
    const retCell = (r) => r.ret ? (r.ret.ok ? '<span class="chip ok">✅ 정리 잘함</span>' : '<span class="chip bad">⚠️ ' + esc(r.ret.memo || '문제 있음') + '</span>') + ' <button class="btn sm ghost" data-rx="' + r.id + '" title="확인 되돌리기">↺</button>'
      : '<button class="btn sm primary" data-rok="' + r.id + '">✅ 정리 잘함</button> <button class="btn sm" data-rbad="' + r.id + '">⚠️ 문제 있음</button>';
    el.innerHTML = cafeCard() + '<div class="card"><div class="row"><h2 class="grow">🎲 보드게임 대여 기록</h2>' + (list.length ? '<button class="btn sm" id="bgCsv">⬇️ CSV</button>' : '') + '</div>' +
      '<p class="small muted">대여권을 승인하면 기록이 남아요. 다 쓰고 나면 정리 상태를 확인해 주세요 — 빠진 카드·망가짐이 있으면 [⚠️ 문제 있음]에 적어 두면 함께한 친구까지 기록으로 남아요.</p>' +
      (list.length ? '<div class="tbl-wrap"><table class="tbl bg-tbl"><thead><tr><th>날짜</th><th>빌린 학생</th><th>게임</th><th>함께한 친구</th><th>정리 확인</th></tr></thead><tbody>' +
        list.slice(0, 80).map((r) => '<tr class="' + (r.day === today ? 'today' : '') + '"><td>' + esc((r.day || '').slice(5).replace('-', '/')) + (r.day === today ? ' <b>오늘</b>' : '') + '</td><td><b>' + esc(T.name(r.sid)) + '</b></td><td>' + esc(r.gname || gameName(r.g)) + '</td><td>' + esc(withNames(r.w) || '-') + '</td><td>' + retCell(r) + '</td></tr>').join('') +
        '</tbody></table></div>' : '<p class="muted">아직 대여 기록이 없어요.</p>') + '</div>' +
      '<div class="card"><div class="row"><h2 class="grow">📦 우리 반 보드게임</h2><button class="btn sm primary" id="bgAdd">＋ 게임 추가</button></div>' +
      '<p class="small muted">학생이 대여권을 살 때 여기 있는 게임 중에서 골라요. <b>📷 사진</b>으로 우리 반 상자를 찍어 두면 학생 화면에 그 사진이 보여요(없으면 그림 글자).</p>' +
      '<div class="bg-list">' + games.map((g) => '<div class="bg-item' + (g.on === false ? ' off' : '') + '">' + thumb(g) + '<div class="grow"><b>' + esc(g.name) + '</b><div class="small muted">' + (g.max ? g.max + '명까지' : '') + (g.on === false ? ' · 꺼짐(학생이 못 골라요)' : '') + '</div></div>' +
        '<label class="btn sm">📷 사진<input type="file" accept="image/*" data-gimg="' + g.id + '" hidden></label>' + (g.img ? '<button class="btn sm ghost" data-gnoimg="' + g.id + '">사진 빼기</button>' : '') +
        '<button class="btn sm" data-ged="' + g.id + '">수정</button><button class="btn sm ghost" data-gon="' + g.id + '">' + (g.on === false ? '켜기' : '끄기') + '</button><button class="btn sm ghost" data-gdel="' + g.id + '">지우기</button></div>').join('') + '</div></div>';
    const upd = (o, msg) => T.upd('', o, msg).catch(() => {});
    el.querySelectorAll('[data-rok]').forEach((x) => (x.onclick = () => upd({ ['bank/rentals/' + x.dataset.rok + '/ret']: { ok: true, at: T.FB.now() } }, '정리 확인했어요.')));
    el.querySelectorAll('[data-rx]').forEach((x) => (x.onclick = () => upd({ ['bank/rentals/' + x.dataset.rx + '/ret']: null }, '확인을 되돌렸어요.')));
    el.querySelectorAll('[data-rbad]').forEach((x) => (x.onclick = () => {
      const r = B().rentals[x.dataset.rbad];
      const m = T.modal('<h3>⚠️ 정리·분실 문제</h3><p class="small">' + esc(T.name(r.sid)) + ' · ' + esc(r.gname || gameName(r.g)) + ' · 함께: ' + esc(withNames(r.w) || '-') + '</p>' +
        '<label class="field"><span>무슨 문제인가요? (예: 독수리 카드 2장 없음, 상자 찢어짐)</span><input id="rm" maxlength="60"></label>' +
        '<div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">기록하기</button></div>');
      m.querySelector('#ok').onclick = async () => { const v = m.querySelector('#rm').value.trim(); if (!v) return toast('무슨 문제인지 적어 주세요.'); await upd({ ['bank/rentals/' + x.dataset.rbad + '/ret']: { ok: false, memo: v, at: T.FB.now() } }, '기록했어요.'); m.close(); };
    }));
    if ($('bgCsv')) $('bgCsv').onclick = () => download('보드게임_대여기록.csv', '﻿날짜,빌린 학생,게임,함께한 친구,정리 확인,메모\n' + list.map((r) => [r.day, T.name(r.sid), r.gname || gameName(r.g), withNames(r.w), r.ret ? (r.ret.ok ? '정리 잘함' : '문제 있음') : '확인 전', r.ret && r.ret.memo || ''].map((v) => '"' + String(v || '').replace(/"/g, '""') + '"').join(',')).join('\n'), 'text/csv;charset=utf-8');
    // 게임 관리
    el.querySelectorAll('[data-gimg]').forEach((x) => (x.onchange = async () => {
      const f = x.files && x.files[0]; if (!f) return;
      try { const img = await shrinkImage(f, 360, 0.8); upd({ ['bank/games/' + x.dataset.gimg + '/img']: img }, '사진을 바꿨어요.'); } catch (e) { toast('사진을 열 수 없어요.'); }
    }));
    el.querySelectorAll('[data-gnoimg]').forEach((x) => (x.onclick = () => upd({ ['bank/games/' + x.dataset.gnoimg + '/img']: null }, '사진을 뺐어요.')));
    el.querySelectorAll('[data-gon]').forEach((x) => (x.onclick = () => { const g = B().games[x.dataset.gon]; upd({ ['bank/games/' + x.dataset.gon + '/on']: g.on === false }); }));
    el.querySelectorAll('[data-gdel]').forEach((x) => (x.onclick = async () => { if (await ask('"' + B().games[x.dataset.gdel].name + '" 을(를) 지울까요?\n지난 대여 기록은 남아요.', '지우기', true)) upd({ ['bank/games/' + x.dataset.gdel]: null }, '지웠어요.'); }));
    const edit = (id) => {
      const g = id ? B().games[id] : { icon: '🎲', name: '', max: 4 };
      const m = T.modal('<h3>🎲 ' + (id ? '게임 수정' : '게임 추가') + '</h3>' +
        '<label class="field"><span>이름</span><input id="gn" maxlength="20" value="' + esc(g.name || '') + '"></label>' +
        '<div class="row"><label class="field"><span>그림 글자</span><input id="gi" maxlength="4" value="' + esc(g.icon || '🎲') + '" style="width:5em"></label><label class="field"><span>최대 인원</span><input id="gm" type="number" min="2" max="12" value="' + (g.max || 4) + '" style="width:6em"></label></div>' +
        '<div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">저장</button></div>');
      m.querySelector('#ok').onclick = async () => {
        const name = m.querySelector('#gn').value.trim(); if (!name) return toast('이름을 적어 주세요.');
        const v = { name, icon: m.querySelector('#gi').value.trim() || '🎲', max: Math.max(2, Math.min(12, Math.round(Number(m.querySelector('#gm').value)) || 4)) };
        if (id) await upd({ ['bank/games/' + id + '/name']: v.name, ['bank/games/' + id + '/icon']: v.icon, ['bank/games/' + id + '/max']: v.max }, '고쳤어요.');
        else await upd({ ['bank/games/g' + Date.now().toString(36)]: Object.assign(v, { on: true, order: games.length }) }, '더했어요.');
        m.close();
      };
    };
    el.querySelectorAll('[data-ged]').forEach((x) => (x.onclick = () => edit(x.dataset.ged)));
    $('bgAdd').onclick = () => edit(null);
    cafeBind(el.querySelector('#cafeCard'));
  }

  /* ---------- 상점 ---------- */
  function shop(el) {
    const list = BANK.shopList(B().shop);
    const cnt = soldCount(), wait = {};   // 남은 재고 = 재고 − 이번 기간에 승인한 수, ⏳ = 아직 승인 안 한 신청
    Object.values(B().orders || {}).forEach((os) => Object.values(os || {}).forEach((o) => { if (o && o.state === 'wait') wait[o.item] = (wait[o.item] || 0) + 1; }));
    el.innerHTML = '<div class="card"><div class="row"><h2 class="grow">🏪 MKL 상점</h2><button class="btn primary" id="add">＋ 품목 추가</button></div>' +
      '<p class="small muted">지운 품목의 지난 구매 기록은 남아요.</p>' +
      (() => { const dm = BANK.dailyMax(B().apps || BANK.APPS), W = weekNow(), rt = Math.round((LK().rate || BANK.LINK.rate) * 100);
        return '<div class="mk-box' + (LK().on ? ' on' : '') + '" id="lkBox"><div class="grow"><b>🔗 하루 MKL 과 물가 연동</b> ' + (LK().on ? '<span class="chip ok">켜짐</span>' : '<span class="chip">꺼짐</span>') +
          '<div class="small muted">하루에 받을 수 있는 MKL(켠 앱 하루 상한 합) <b>' + dm + '</b> × 학교 5일 × 보통 <b>' + rt + '%</b> = 한 주 약 <b>' + W + ' MKL</b>. 품목 값을 이 한 주 벌이의 몇 배로 정해서, ⚖️ 앱 상한을 바꾸거나 앱을 켜고 끄면 값이 저절로 따라가요.' + (LK().on ? '' : ' <b>지금 값은 예전 기준(한 주 50 MKL)이에요.</b>') + '</div>' +
          (LK().on && LK().log ? '<div class="small">지난 맞춤: ' + esc(LK().log) + '</div>' : '') + '</div>' +
          '<div class="mk-acts"><button class="btn sm' + (LK().on ? ' ghost' : ' primary') + '" id="lkT">' + (LK().on ? '끄기' : '연동하기') + '</button><button class="btn sm ghost" id="lkR">' + rt + '% 바꾸기</button></div></div>'; })() +
      '<div class="mk-box' + (MK().on ? ' on' : '') + '"><div class="grow"><b>📈 수요에 따라 물가 자동 조정</b> ' + (MK().on ? '<span class="chip ok">켜짐</span>' : '<span class="chip">꺼짐</span>') +
        '<div class="small muted">매주 월요일, 지난주 신청이 재고의 2배 넘으면 +20% · 재고만큼 넘으면 +10% · 절반도 안 되면 −10%. <b>기준 가격 밑으로는 안 내려가고, 기준의 3배(300%)를 넘지 않아요.</b> 재고 제한이 없는 품목은 한 주 3개를 보통으로 봐요.</div>' +
        (MK().on && MK().log ? '<div class="small">지난 조정(' + esc(MK().wk || '') + '): ' + esc(MK().log) + '</div>' : '') + '</div>' +
        '<button class="btn sm' + (MK().on ? ' ghost' : ' primary') + '" id="mkT">' + (MK().on ? '끄기' : '켜기') + '</button></div>' +
      '<div class="shop-grid">' + list.map((it, i) => '<div class="shop-card' + (it.on ? '' : ' off') + '"><div class="ico">' + esc(it.icon || '🎁') + '</div><b>' + esc(it.name) + '</b>' +
        (LK().on ? '<div class="small muted">🔗 한 주 벌이 × ' + BANK.wOf(it.id, it) + '</div>' : '') +
        '<div class="price">' + it.price + ' MKL' + (MK().on && it.base ? ' <span class="mk-chg ' + (it.chg > 0 ? 'up' : it.chg < 0 ? 'dn' : '') + '">' + (it.chg > 0 ? '▲' : it.chg < 0 ? '▼' : '') + '</span><div class="small muted">기준 ' + it.base + ' · 최고 ' + Math.round(it.base * BANK.MARKET.max) + (it.price !== it.base ? ' · 지금 ' + Math.round(it.price / it.base * 100) + '%' : '') + '</div>' : '') + '</div><div class="small muted">' + (it.stock ? '<b class="' + (it.stock - (cnt[it.id] || 0) <= 0 ? 'neg' : '') + '">남은 ' + Math.max(0, it.stock - (cnt[it.id] || 0)) + ' / ' + it.stock + '개</b> · ' + esc(BANK.PERIODS[it.period]) + (wait[it.id] ? ' · ⏳ 신청 ' + wait[it.id] : '') : '재고 제한 없음' + (cnt[it.id] ? ' · 팔린 ' + cnt[it.id] : '')) + (it.effect ? '<br>' + esc(BANK.EFFECTS[it.effect]) : '') + '</div>' +
        '<div class="row"><button class="btn sm" data-l="' + i + '"' + (i ? '' : ' disabled') + '>◀</button><button class="btn sm" data-r="' + i + '"' + (i < list.length - 1 ? '' : ' disabled') + '>▶</button>' +
        '<button class="btn sm" data-e="' + it.id + '">수정</button><button class="btn sm ghost" data-t="' + it.id + '">' + (it.on ? '끄기' : '켜기') + '</button><button class="btn sm ghost" data-d="' + it.id + '">삭제</button></div></div>').join('') + '</div></div>';
    const move = (i, j) => { const a = list.slice(); [a[i], a[j]] = [a[j], a[i]]; const up = {}; a.forEach((x, k) => { up['bank/shop/' + x.id + '/order'] = k; }); T.upd('', up).catch(() => {}); };
    el.querySelectorAll('[data-l]').forEach((x) => (x.onclick = () => move(+x.dataset.l, +x.dataset.l - 1)));
    el.querySelectorAll('[data-r]').forEach((x) => (x.onclick = () => move(+x.dataset.r, +x.dataset.r + 1)));
    el.querySelectorAll('[data-e]').forEach((x) => (x.onclick = () => editItem(x.dataset.e)));
    el.querySelectorAll('[data-t]').forEach((x) => (x.onclick = () => T.save('bank/shop/' + x.dataset.t + '/on', !B().shop[x.dataset.t].on)));
    el.querySelectorAll('[data-d]').forEach((x) => (x.onclick = async () => { if (await ask('"' + B().shop[x.dataset.d].name + '" 품목을 지울까요?', '지우기', true)) T.save('bank/shop/' + x.dataset.d, null, '지웠어요.'); }));
    $('add').onclick = () => editItem(null);
    $('mkT').onclick = marketToggle;
    $('lkT').onclick = linkToggle; $('lkR').onclick = linkRate;
  }
  function editItem(id) {
    const it = id ? B().shop[id] : { icon: '🎁', name: '', price: 50, stock: 0, period: 'none', effect: '', on: true, order: 99 };
    const m = T.modal('<h3>' + (id ? '품목 수정' : '품목 추가') + '</h3>' +
      '<div class="row"><input id="ic" value="' + esc(it.icon || '') + '" maxlength="4" style="width:64px;font-size:24px;text-align:center"><input id="nm" class="grow" maxlength="30" placeholder="품목 이름" value="' + esc(it.name) + '"></div>' +
      (LK().on ? '<p class="small muted">🔗 연동 중이에요. 지금 한 주 벌이는 약 ' + weekNow() + ' MKL — 넣은 값을 그 몇 배인지로 기억해서, 앱 상한이 바뀌면 같은 비율로 따라가요.</p>' : '') +
      (MK().on && it.base ? '<p class="small muted">📈 물가 조정 중이에요. 여기 넣는 값이 새 <b>기준 가격</b>이 되고, 지금 값도 이 값으로 돌아가요.</p>' : '') + '<label class="field"><span>가격 (MKL)</span><input id="pr" type="number" min="1" max="100000" value="' + (MK().on && it.base ? it.base : it.price) + '"></label>' +
      '<label class="field"><span>재고 (0 = 제한 없음)</span><input id="st" type="number" min="0" max="999" value="' + it.stock + '"></label>' +
      '<label class="field"><span>재고가 다시 차는 때</span><select id="pe">' + Object.entries(BANK.PERIODS).map(([k, v]) => '<option value="' + k + '"' + (it.period === k ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label>' +
      '<label class="field"><span>승인했을 때 자동 효과</span><select id="ef">' + Object.entries(BANK.EFFECTS).map(([k, v]) => '<option value="' + k + '"' + ((it.effect || '') === k ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label>' +
      '<div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">저장</button></div>', 'small');
    m.querySelector('#ok').onclick = async () => {
      const v = { icon: m.querySelector('#ic').value.trim() || '🎁', name: m.querySelector('#nm').value.trim(), price: Math.round(Number(m.querySelector('#pr').value)), stock: Math.max(0, Math.round(Number(m.querySelector('#st').value) || 0)), period: m.querySelector('#pe').value, effect: m.querySelector('#ef').value, on: it.on !== false, order: it.order == null ? 99 : it.order };
      if (!v.name) return toast('품목 이름을 써 주세요.');
      if (!(v.price >= 1)) return toast('가격은 1 이상이에요.');
      if (MK().on) { v.base = v.price; v.chg = 0; }   // 📈 물가 조정 중: 선생님이 넣은 값이 새 기준 가격(지금 값도 그 값으로)
      if (LK().on) v.w = Math.max(0.02, Math.round(v.price / weekNow() * 100) / 100);   // 🔗 연동 중: 넣은 값을 '한 주 벌이의 몇 배'로 기억 → 앱 상한이 바뀌면 같은 비율로 따라감
      await T.save('bank/shop/' + (id || 'i' + BANK.newId().slice(-8)), v, '저장했어요.').catch(() => {});
      m.close();
    };
  }

  /* ---------- 앱 상한 ---------- */
  function apps(el) {
    const a = B().apps || {};
    const keys = Object.keys(a).sort((x, y) => (a[x].order || 0) - (a[y].order || 0));
    el.innerHTML = '<div class="card"><h2>⚖️ 앱별 MKL 상한</h2><p class="small muted">학생 기기에서 들어오는 MKL은 앱마다 <b>한 번 최대</b>·<b>하루 상한</b>까지만 받아요(보안 규칙이 막아요). 선생님 보너스는 제한이 없어요.</p>' +
      '<p class="small">하루에 받을 수 있는 MKL(켠 앱 하루 상한 합): <b>' + BANK.dailyMax(a) + '</b>' + (LK().on ? ' · 🔗 상점 값이 이 숫자를 따라가요' : ' · 🏪 상점에서 [🔗 연동하기]를 켜면 상점 값이 이 숫자를 따라가요') + '</p>' +
      '<table class="tbl"><thead><tr><th>앱</th><th>한 번 최대</th><th>하루 상한</th><th>켜기</th></tr></thead><tbody>' + keys.map((k) =>
        '<tr><td>' + esc(a[k].name) + '</td><td><input type="number" min="1" max="100" data-m="' + k + '" value="' + a[k].max + '" style="width:72px"></td><td><input type="number" min="0" max="100" data-c="' + k + '" value="' + a[k].cap + '" style="width:72px"></td>' +
        '<td><input type="checkbox" data-o="' + k + '"' + (a[k].on ? ' checked' : '') + '></td></tr>').join('') + '</tbody></table>' +
      '<div class="row end"><button class="btn ghost" id="def">기본값으로</button><button class="btn primary" id="sv">저장</button></div></div>';
    $('sv').onclick = () => {
      const up = {};
      keys.forEach((k) => {
        const mx = Math.max(1, Math.round(Number(el.querySelector('[data-m="' + k + '"]').value) || 1)), cp = Math.max(0, Math.round(Number(el.querySelector('[data-c="' + k + '"]').value) || 0));
        up['bank/apps/' + k] = Object.assign({}, a[k], { max: Math.min(mx, 100), cap: Math.min(cp, 100), on: el.querySelector('[data-o="' + k + '"]').checked });
      });
      T.upd('', up, '상한을 저장했어요.').catch(() => {});
    };
    $('def').onclick = () => T.save('bank/apps', BANK.APPS, '기본값으로 되돌렸어요.');
  }

  /* ---------- 목표·시즌 ---------- */
  const goalSum = (from) => T.students().reduce((s, x) => s + BANK.earnedSince(ledgerOf(x.sid), from), 0);
  /** 🎯 반 목표 합계(bank/goal/now) 맞추기 — 교사 화면이 열려 있으면 어느 메뉴에 있든(t-core 가 장부·명단이 바뀔 때마다 부름).
   *  예전에는 💰 MKL → 반 목표 탭을 열어야만 올라가서, 그 탭을 안 열면 학생 화면 목표 막대가 며칠씩 멈춰 있었다(2026-12-10) */
  let goalTimer = null;
  T.goalSync = () => {
    clearTimeout(goalTimer);
    goalTimer = setTimeout(() => {
      const g = (T.d.bank || {}).goal;
      if (!g || !g.title || T.bankDenied || !T._bankLoaded || !T.d.roster) return;
      const sum = goalSum(g.from || BANK.periodKey('month'));
      if ((Number(g.now) || 0) !== sum) T.FB.update('bank/goal', { now: sum, at: T.FB.now() }).catch(() => {});
    }, 1000);
  };
  function goal(el) {
    const g = B().goal || {};
    const from = g.from || BANK.periodKey('month');
    const sum = goalSum(from);
    T.goalSync();   // 학생은 남의 장부를 못 읽으니, 교사 기기가 반 전체 합을 계산해서 올려 준다
    const pct = g.target ? Math.min(100, Math.round((sum / g.target) * 100)) : 0;
    const on = !!(g && g.title);   // 켜짐 = bank/goal 이 있음(학생 '우리 모둠'·MKL 탭에 막대가 보임)
    el.innerHTML = '<div class="two-col"><div class="card"><h2>🎯 반 목표 <span class="g-st' + (on ? ' on' : '') + '" id="gst">' + (on ? '● 켜짐 · 학생 화면에 보여요' : '○ 꺼짐 · 학생 화면에 안 보여요') + '</span></h2>' +
      (on ? '' : '<p class="small muted">목표를 켜면 학생 🏆 우리 모둠·💰 MKL 탭 맨 위에 반 전체 막대가 생겨요. 아래 칸을 채우고 [🎯 목표 켜기]를 눌러요.</p>') +
      '<label class="field"><span>목표 이름</span><input id="gt" maxlength="30" value="' + esc(g.title || '') + '" placeholder="예) 반 전체 MKL 1000 모으면 영화 보기"></label>' +
      '<label class="field"><span>목표 MKL (반 전체 합)</span><input id="gn" type="number" min="1" value="' + (g.target || 1000) + '"></label>' +
      '<label class="field"><span>세기 시작한 날</span><input id="gf" type="date" value="' + esc(from) + '"></label>' +
      (on ? '<div class="gauge"><i style="width:' + pct + '%"></i></div><p><b>' + sum + '</b> / ' + g.target + ' MKL (' + pct + '%)</p>'
          : '<p class="small muted">지금 켜면 이 날부터 반 전체가 모은 MKL: <b>' + sum + '</b></p>') +
      '<div class="row end">' + (on ? '<button class="btn ghost" id="gx">목표 끄기</button><button class="btn primary" id="gs">저장</button>'
                                    : '<button class="btn primary" id="gs">🎯 목표 켜기</button>') + '</div></div>' +
      '<div class="card"><h2>🏁 시즌 종료</h2><p class="small muted">새 학년이 되면 "시즌 종료 → 뉴 시즌". 장부·구매·목표를 <b>archive</b>로 옮겨 보관하고 비워요. 상점 품목과 앱 상한은 그대로 남아요.</p>' +
      '<label class="field"><span>보관 이름</span><input id="sk" value="S' + (new Date().getMonth() < 2 ? new Date().getFullYear() - 1 : new Date().getFullYear()) + '"></label>' +
      '<button class="btn red" id="end">시즌 종료하기</button></div></div>';
    $('gs').onclick = () => {
      if (!$('gt').value.trim()) { toast('목표 이름을 써 주세요.'); $('gt').focus(); return; }
      const f = $('gf').value || from;
      T.save('bank/goal', { title: $('gt').value.trim(), target: Math.max(1, Number($('gn').value) || 1), from: f, now: goalSum(f), at: T.FB.now() }, on ? '목표를 저장했어요.' : '🎯 목표를 켰어요. 학생 화면에 보여요.');
    };
    if ($('gx')) $('gx').onclick = async () => { if (await ask('반 목표를 끌까요? 학생 화면에서 막대가 사라져요. (MKL 장부는 그대로)', '끄기')) T.save('bank/goal', null, '목표를 껐어요. 다시 켤 수 있어요.'); };
    $('end').onclick = async () => {
      const key = $('sk').value.trim().replace(/[.#$\[\]\/]/g, '');
      if (!key) return toast('보관 이름을 써 주세요.');
      if (!(await ask('시즌 "' + key + '"을(를) 끝낼까요?\n모든 학생의 MKL 장부·구매 기록이 보관함으로 옮겨지고 0부터 다시 시작해요.', '다음 단계', true))) return;
      const v = await T.askText('확인을 위해 "시즌 종료"라고 써 주세요', '', 10);
      if (v !== '시즌 종료') return toast('취소했어요.');
      const b = B();
      await T.upd('', {
        ['archive/' + key + '/bank']: { ledger: b.ledger || null, daily: b.daily || null, orders: b.orders || null, sold: b.sold || null, goal: b.goal || null, perks: b.perks || null, at: T.FB.now() },
        'bank/ledger': null, 'bank/daily': null, 'bank/orders': null, 'bank/sold': null, 'bank/goal': null, 'bank/perks': null,
        // 뉴 시즌 시작 시각: 학생 화면의 '소급 적립'은 이 시각 뒤에 채운 보드만 센다(예전에 채운 보드로 다시 받지 않게)
        'bank/season': { last: key, start: T.FB.now() }
      }, '시즌 ' + key + ' 보관 완료! 뉴 시즌 시작 🎉').catch(() => {});
    };
  }
})();
