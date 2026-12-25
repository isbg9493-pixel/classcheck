/**
 * MKL 학급 은행 — 학생·교사 화면이 같이 쓰는 도구 (window.BANK)
 *
 * MKL = MKL WORLD 의 학급 코인. 체크보드·원리 원정·마음 쑥쑥·골든벨·팀게임에서 벌고, 실물 상점에서 쓴다.
 * 잔액 칸은 없다. 잔액 = 내 장부(bank/ledger/{sid}) 합계.  (자세한 설계: wonri-engine/PLAN.md §5)
 *
 *   bank/apps/{app}            {name, cap(하루 상한), max(한 번 최대), on}       누구나 읽기, 교사만 쓰기
 *   bank/ledger/{sid}/{eid}    {app, amt, why, at, day, dn, ref?}                학생: 자기 것만 읽기 + '적립 한 줄 추가'만
 *   bank/ledger/{sid}/u_{eid}  {…, amt: −(그 줄의 amt), undo: eid}  되돌리기 줄 — 체크를 풀면 그 보드로 받은 MKL을 되돌린다(줄마다 한 번)
 *   bank/daily/{sid}/{dn}/{app}  그날 그 앱에서 받은 합                          학생: 자기 것만, 늘리기만(상한까지)
 *       dn = 날 번호 = floor((서버 시각 + 9시간) / 하루). 규칙이 서버 시각(now)과 대조해서, 날짜를 지어내 상한을 피할 수 없다.
 *   bank/shop/{item}           {name, icon, price, stock(0=무제한), period, effect, order, on}   누구나 읽기
 *   bank/sold/{item}/{기간키}   승인된 개수                                       누구나 읽기, 교사만 쓰기
 *   bank/orders/{sid}/{oid}    {item, name, price, at, state:'wait'|'ok'|'no', pk}  학생: 자기 신청 추가·대기 중 취소
 *   bank/goal                  {title, target, from, now, at}  반 목표 게이지         누구나 읽기
 *   bank/perks/{sid}           {seatPick: 'YYYY-MM'}  상점 효과(자리선택 우선권)       교사만
 *   bank/season                {last, start}  지난 시즌 이름·뉴 시즌 시작 시각               누구나 읽기
 */
(function (root) {
  'use strict';
  const APPS = {
    check: { name: '✅ 체크보드', cap: 3, max: 1, on: true, order: 1 },
    wonri: { name: '🧭 원리 원정', cap: 10, max: 5, on: true, order: 2 },
    writing: { name: '✍️ 마음 쑥쑥', cap: 5, max: 3, on: true, order: 3 },
    goldenbell: { name: '🔔 골든벨', cap: 5, max: 5, on: true, order: 4 },
    study: { name: '📚 몽몽 공부', cap: 7, max: 1, on: true, order: 5 },  // 몽몽 카드섬: 과목마다 그날 30개를 다 모으면 +1 (과목 7개)
    class: { name: '🏫 학급 생활', cap: 2, max: 1, on: true, order: 7 },   // 학급 포털: 1인 1역 [했어요] 하루 한 번 +1 (s-portal.js)
    mathrun: { name: '🏃 원리 달리기', cap: 3, max: 1, on: true, order: 8 },   // 달려라! 원리 원정대(mathrun): 단원 드릴 통과(한 번에 8/10 + 완주) +1, 같은 단원은 하루 한 번
    teamgame: { name: '🎉 팀게임', cap: 5, max: 5, on: true, order: 6 },   // 와글와글 팀게임: 진행 기기가 게임방마다 참가 1 + 최종 순위 보너스(1등 +3·2등 +2·3등 +1)
    relay: { name: '🪜 이어달리기', cap: 5, max: 5, on: true, order: 9 },   // 수학 이어달리기(relay): 진행 기기가 경기마다 참가 1 + 모둠 순위 보너스(1등 +3·2등 +2·3등 +1)
    lantern: { name: '🏮 열두 등불', cap: 3, max: 1, on: false, order: 10 }   // 열두 등불(lantern): 퀘스트 완수 +1. 기본은 꺼 둠 — 켜면 하루 최대 MKL 이 늘어 '🔗 물가 연동' 값이 따라 바뀌므로 선생님이 💰 MKL → 앱 상한에서 켠다(2026-12-25)
  };
  // 'teacher'(선생님 보너스·취소)와 'shop'(구매)은 교사만 쓰는 특별 항목이라 apps 에 넣지 않는다
  const SPECIAL = { teacher: '🎁 선생님', shop: '🛒 상점' };
  const SHOP = {
    snack: { icon: '🍬', name: '간식(하리보)', price: 30, stock: 5, period: 'week', effect: '', order: 1, on: true },
    group_point: { icon: '👥', name: '모둠점수 1점', price: 25, stock: 5, period: 'week', effect: 'groupPoint', order: 2, on: true },
    game_choice: { icon: '🎮', name: '교실놀이 선정권', price: 120, stock: 1, period: 'week', effect: '', order: 3, on: true },
    seat_choice: { icon: '🪑', name: '자리선택 우선권', price: 150, stock: 4, period: 'month', effect: 'seatPick', order: 4, on: true },
    pe_time: { icon: '⚽', name: '선생님과 체육시간(목 4교시)', price: 300, stock: 1, period: 'month', effect: '', order: 5, on: true },
    dj: { icon: '🎵', name: 'DJ권 (신청곡 1곡)', price: 20, stock: 5, period: 'week', effect: 'dj', order: 6, on: true },
    boardgame: { icon: '🎲', name: '보드게임 대여권 (점심시간)', price: 50, stock: 3, period: 'week', effect: 'boardgame', order: 7, on: true },
    cafe: { icon: '☕', name: '보드게임 카페 이용권', price: 50, stock: 3, period: 'week', effect: 'cafe', order: 8, on: true }
  };
  /** 나중에 더한 기본 품목(2026-12-12): 이미 쓰던 반에도 교사 화면이 열릴 때 **한 번만** 넣어 준다(meta/seed/shop2 — 선생님이 지우면 다시 안 넣음) */
  const SHOP_ADD = ['dj', 'boardgame'];
  /* 🔗 하루 MKL 과 물가 연동(2026-12-20): 처음 값은 '학생이 한 주에 보통 50 MKL 번다'를 기준으로 정했는데,
   * 앱이 늘면서 하루에 받을 수 있는 MKL(앱 하루 상한의 합)이 크게 늘었다(4개 23 → 9개 45). 그래서 품목 값을
   * '한 주 벌이의 몇 배'(w)로 들고, 한 주 벌이 = 하루 최대 × 학교 5일 × 보통 버는 비율(rate, 기본 45%)로 다시 계산한다.
   * 앱 상한을 바꾸거나 앱을 켜고 끄면 값이 저절로 따라간다(선생님 화면이 열릴 때, T.linkSync). */
  const LINK = { days: 5, rate: 0.45, ref: 50 };
  const W_DEF = { snack: 0.6, group_point: 0.5, game_choice: 2.4, seat_choice: 3, pe_time: 6, dj: 0.4, boardgame: 1, cafe: 1 };   // 기본 품목: 예전 값 ÷ 50
  const dailyMax = (apps) => Object.values(apps || {}).reduce((s, a) => s + (a && a.on !== false ? Math.max(0, Number(a.cap) || 0) : 0), 0);
  const weekRef = (apps, rate) => Math.max(1, Math.round(dailyMax(apps) * LINK.days * (rate > 0 ? rate : LINK.rate)));
  const linkPrice = (w, W) => Math.max(1, Math.round(w * W));
  /** 연동할 때 품목의 '한 주 벌이의 몇 배': 이미 있으면 그것, 기본 품목이면 정한 값, 그 밖은 지금 값 ÷ 50(예전 기준) */
  const wOf = (id, it) => (it && it.w > 0) ? it.w : (W_DEF[id] || Math.max(0.02, Math.round(((Number(it && it.base) || Number(it && it.price) || 50) / LINK.ref) * 100) / 100));
  const EFFECTS = { '': '없음 (선생님이 직접 줘요)', groupPoint: '👥 승인하면 모둠 보너스 +1 자동', seatPick: '🪑 승인하면 다음 달 자리 우선권 표시', dj: '🎵 신청곡 — 살 때 듣고 싶은 노래(제목·가수)를 적어요', boardgame: '🎲 보드게임 대여 — 살 때 게임·함께할 친구를 고르고, 산 날만 써요(대여 기록이 남아요)', cafe: '☕ 보드게임 카페 이용권 — 살 때 게임·시간·함께할 친구를 고르고, 승인하면 그 시간에 웹 보드게임 카페가 열려요' };
  /* ☕ 보드게임 카페 이용권(2026-12-24, 상점 효과 'cafe') — 웹 보드게임 카페(저장소 boardcafe)의 '자율 카페'를 여는 표.
   * CAFE_GAMES = [id, 그림, 이름, 최소 인원] — **boardcafe/js/core.js 의 GAMES(id·min)와 같게** 둔다(게임을 얹으면 여기도 한 줄).
   * 함께할 친구 수 = 그 게임의 최소 인원 − 1 (나까지 최소 인원, 많아도 8명). 시간대는 선생님이 정한다(bank/cafe/slots). */
  const CAFE_GAMES = [['four', '🔴', '사목', 2], ['baseball', '⚾', '숫자 야구', 2], ['dobble', '🎯', '도블', 2], ['davinci', '🕵️', '다빈치 코드', 2], ['blocks', '🟦', '블로커스', 2], ['bluff', '🪳', '바퀴벌레 포커', 2], ['rummy', '🔢', '루미큐브', 2], ['quest', '⚔️', '아발론', 5],
    ['alkkagi', '⚪', '알까기', 2], ['halli', '🔔', '할리갈리', 2], ['quoridor', '🧱', '쿼리도', 2], ['setg', '🔺', '세트', 2], ['dixit', '🎨', '딕싯', 3], ['uno', '🟥', '우노', 2], ['lobo', '🤖', '로보 77', 2], ['pharaoh', '🏜️', '파라오 코드', 2],
    ['yut', '🎋', '윷놀이', 2], ['bingo', '🔤', '주제 빙고', 2], ['seven', '🃏', '플립 7', 2], ['six', '🐮', '젝스님트', 2], ['mask', '🎭', '에메랄드 스컬', 2], ['marble', '🌍', '부루마블', 2]].map(([id, icon, name, min]) => ({ id, icon, name, min }));
  const cafeGame = (g) => CAFE_GAMES.find((x) => x.id === g) || null;
  const cafeNeed = (g) => { const x = cafeGame(g); return x ? Math.min(7, Math.max(1, x.min - 1)) : 1; };   // 함께할 친구 수(나 빼고)
  const CAFE_SLOTS = { lunch: { name: '점심시간', from: '12:40', to: '13:10', order: 1, on: true } };
  const cafeSlots = (c) => Object.keys((c && c.slots) || {}).map((k) => Object.assign({ id: k }, c.slots[k])).filter((x) => x && x.name && /^\d\d:\d\d$/.test(x.from || '') && /^\d\d:\d\d$/.test(x.to || '')).sort((a, b) => (a.order || 0) - (b.order || 0) || a.from.localeCompare(b.from));
  const hm = (d) => { const t = d || new Date(); return String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'); };
  /** 🎲 반에 있는 보드게임 (bank/games/{gid}) — 선생님 화면이 처음 한 번 넣는다(meta/seed/bg1). img 는 선생님이 찍은 상자 사진(data:), 없으면 icon. max = 최대 인원 */
  const GAMES = {
    eagle: { icon: '🦅', name: '독수리 눈치싸움', max: 5, order: 0, on: true },
    roach: { icon: '🪳', name: '바퀴벌레 포커', max: 6, order: 1, on: true },
    smith: { icon: '🏔️', name: '스위스 사는 스미스씨', max: 6, order: 2, on: true }
  };
  const PERIODS = { none: '제한 없음', week: '매주(월요일에 다시)', month: '매달(1일에 다시)' };

  const pad2 = (n) => String(n).padStart(2, '0');
  const KST = 9 * 3600000, DAY = 86400000;
  /** 날 번호(한국 시간 기준 날짜 하나 = 숫자 하나) */
  const dayNo = (ms) => Math.floor((ms + KST) / DAY);
  const dayOf = (d) => { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  /** 재고가 다시 차는 기간 키: week = 그 주 월요일, month = 'YYYY-MM', none = 'all' */
  function periodKey(period, d) {
    d = d ? new Date(d) : new Date();
    if (period === 'week') { const k = d.getDay(), back = k === 0 ? 6 : k - 1; d.setDate(d.getDate() - back); return dayOf(d); }
    if (period === 'month') return d.getFullYear() + '-' + pad2(d.getMonth() + 1);
    return 'all';
  }
  const list = (o) => Object.keys(o || {}).map((k) => Object.assign({ id: k }, o[k]));
  const entries = (ledger) => list(ledger).sort((a, b) => (b.at || 0) - (a.at || 0));
  const balance = (ledger) => Object.values(ledger || {}).reduce((s, e) => s + (Number(e.amt) || 0), 0);
  /** 기간 안에 번 MKL(+만, 상점·취소 제외) */
  const earnedSince = (ledger, fromDay) => Object.values(ledger || {}).filter((e) => e.amt > 0 && e.day >= fromDay).reduce((s, e) => s + e.amt, 0);
  const appName = (apps, a) => (apps && apps[a] && apps[a].name) || SPECIAL[a] || a;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const shopList = (shop) => list(shop).sort((a, b) => (a.order || 0) - (b.order || 0));

  /**
   * 학생 기기에서 MKL 적립. 상한을 넘으면 남은 만큼만 주고, 0이면 주지 않는다.
   *  ctx = { FB, sid, apps, daily(bank/daily/{sid}), ledger(bank/ledger/{sid}) }
   *  ref: 같은 ref 로는 한 번만 준다. opts.perDay=true 면 '하루에 한 번'(우유·잔반 같은 매일 보드), 아니면 '평생 한 번'(과제·통신문)
   *  성공하면 ctx.ledger·ctx.daily 에도 바로 반영한다(듣기 결과가 늦게 와도 연달아 적립할 때 틀리지 않게)
   *  돌려줌: { got: 실제 받은 수, reason: 'ok'|'cap'|'dup'|'off'|'denied' }
   */
  /** ref 로 받은 적립 중 아직 되돌리지 않은 줄 [id, 줄] (perDay 면 오늘 것만) */
  function activeEntry(ledger, ref, perDay, day) {
    const L = ledger || {};
    const hit = Object.keys(L).filter((id) => { const e = L[id]; return e && e.ref === ref && e.amt > 0 && !L['u_' + id] && (!perDay || e.day === day); })
      .sort((a, b) => (L[b].at || 0) - (L[a].at || 0))[0];
    return hit ? [hit, L[hit]] : null;
  }
  async function earn(ctx, app, amt, why, ref, opts) {
    opts = opts || {};
    const a = (ctx.apps || {})[app];
    if (!a || a.on !== true) return { got: 0, reason: 'off' };
    const now = ctx.FB.now(), day = dayOf(new Date(now)), dn = dayNo(now);
    if (ref && activeEntry(ctx.ledger, ref, opts.perDay, day)) return { got: 0, reason: 'dup' };
    const cur = Number((((ctx.daily || {})[dn]) || {})[app]) || 0;
    const give = Math.min(Number(amt) || 0, a.max, a.cap - cur);
    if (give <= 0) return { got: 0, reason: 'cap' };
    const e = { app, amt: give, why: String(why || '').slice(0, 40), at: now, day, dn };
    if (ref) e.ref = String(ref).slice(0, 60);
    const id = newId();
    try {
      await ctx.FB.update('', { ['bank/ledger/' + ctx.sid + '/' + id]: e, ['bank/daily/' + ctx.sid + '/' + dn + '/' + app]: cur + give });
    } catch (er) { return { got: 0, reason: 'denied', error: er }; }
    if (ctx.ledger) ctx.ledger[id] = e;
    if (ctx.daily) { ctx.daily[dn] = Object.assign({}, ctx.daily[dn], { [app]: cur + give }); }
    return { got: give, reason: 'ok' };
  }
  /**
   * 되돌리기: ref 로 받은 (아직 안 되돌린) 적립 한 줄을 반대 줄 u_{eid} 로 지운다. 잘못 체크했다가 풀 때.
   * 하루 합계(daily)는 줄이지 않는다 → 껐다 켰다 해도 하루 상한을 넘어 받을 수 없다.
   * 돌려줌: { back: 되돌린 수, reason: 'ok'|'none'|'denied' }
   */
  async function revoke(ctx, ref, opts) {
    opts = opts || {};
    const now = ctx.FB.now(), day = dayOf(new Date(now));
    const hit = activeEntry(ctx.ledger, ref, opts.perDay, day);
    if (!hit) return { back: 0, reason: 'none' };
    const [id, e0] = hit;
    const e = { app: e0.app, amt: -e0.amt, why: ('↩️ 취소: ' + e0.why).slice(0, 40), at: now, day, dn: dayNo(now), ref: e0.ref, undo: id };
    try { await ctx.FB.update('', { ['bank/ledger/' + ctx.sid + '/u_' + id]: e }); }
    catch (er) { return { back: 0, reason: 'denied', error: er }; }
    if (ctx.ledger) ctx.ledger['u_' + id] = e;
    return { back: e0.amt, reason: 'ok' };
  }
  /** 체크보드 한 장의 MKL: 다 채우면 적립, 다 채운 게 풀리면 되돌리기.
   *  매일 보드(우유·잔반)는 하루 한 번, 한 번짜리 보드(과제·통신문)는 평생 한 번(되돌린 뒤 다시 채우면 다시 받음) */
  function boardRef(b) { return 'board:' + b.bid + (b.daily ? '' : ':once'); }
  function boardMKL(ctx, b, done) {
    return done ? earn(ctx, 'check', 1, (b.emoji || '✅') + ' ' + b.title, boardRef(b), { perDay: !!b.daily })
      : revoke(ctx, boardRef(b), { perDay: !!b.daily });
  }

  /** 오늘 앱별로 받은 합 */
  const todayByApp = (daily, ms) => (daily || {})[dayNo(ms || Date.now())] || {};
  /* 📈 수요에 따른 물가(2026-12-18): 지난주 신청 수 ÷ 한 주 재고 = 수요.
   * 2배 넘게 몰리면 +20% · 재고만큼 이상 +10% · 재고의 절반도 안 되면 −10% · 그 사이면 그대로.
   * 값은 기준 가격(base = 선생님이 정한 값)보다 내려가지 않고, 기준 가격의 3배를 넘지 않는다.
   * 재고 제한이 없는 품목은 한 주 3개를 '보통'으로 본다. 매달·없음 기간 재고는 4로 나눠 한 주 몫으로 */
  const MARKET = { up2: 2, up1: 1, down: 0.5, k2: 0.2, k1: 0.1, kd: 0.1, max: 3, free: 3 };
  function marketCap(it) { if (!(it.stock > 0)) return MARKET.free; return it.period === 'week' ? it.stock : Math.max(1, it.stock / 4); }
  function marketNext(it, req) {
    const base = Number(it.base) || Number(it.price) || 1, now = Number(it.price) || base, r = (req || 0) / marketCap(it);
    const k = r >= MARKET.up2 ? MARKET.k2 : r >= MARKET.up1 ? MARKET.k1 : r < MARKET.down ? -MARKET.kd : 0;
    let p = now;
    if (k) { let d = Math.round(now * k); if (!d) d = k > 0 ? 1 : -1; p = now + d; }
    p = Math.max(base, Math.min(Math.round(base * MARKET.max), p));
    return { price: p, base, chg: p > now ? 1 : p < now ? -1 : 0, r };
  }
  root.BANK = { CAFE_GAMES, cafeGame, cafeNeed, CAFE_SLOTS, cafeSlots, hm, LINK, W_DEF, dailyMax, weekRef, linkPrice, wOf, MARKET, marketCap, marketNext, GAMES, gameList: (g) => Object.keys(g || {}).map((k) => Object.assign({ id: k }, g[k])).filter((x) => x && x.name).sort((a, b) => (a.order || 0) - (b.order || 0)), APPS, SPECIAL, SHOP, SHOP_ADD, EFFECTS, PERIODS, periodKey, dayOf, dayNo, todayByApp, entries, balance, earnedSince, appName, newId, shopList, earn, revoke, activeEntry, boardRef, boardMKL };
})(typeof window !== 'undefined' ? window : globalThis);
