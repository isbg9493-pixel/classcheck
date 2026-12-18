/**
 * 우리반 체크보드 — ⚔️ 골든벨 1대1 대결 신청 알림 (학생 화면, 2026-12-18)
 *
 * 골든벨 '혼자 연습 → 1대1 대결'에서 친구가 나에게 대결을 신청하면, 내가 골든벨을 안 열고 체크보드만 보고 있어도
 * 화면 위에 알림 창이 뜬다. [⚔️ 받기] → 골든벨 혼자 연습이 새 탭으로 열리며 그 대결 방에 바로 들어간다.
 *
 * Firebase (체크보드)
 *   duelcall/{받는 sid}  {from: 보낸 sid, n: 보낸 친구 이름, code: 골든벨 대결 방 4자리, at, w, l, d, p(친구 전적·대결 점수), g?, rg?(문제 범위 글), st?: ok|no|busy}
 *   보내기·취소 = 보낸 학생(골든벨이 wonri-engine bank-client 의 callSend 로 씀) · 답(st)·지우기 = 받는 학생(여기)
 *   규칙: database.rules.json 의 duelcall
 *
 * 선생님이 설정에서 '골든벨 혼자 연습' 바로가기를 끄면(meta.hub.bell === false) 알림도 띄우지 않는다.
 * student.js 가 로그인 뒤 SDuel.start({FB, S}) 를 부르고, 돌려받은 함수로 끈다(로그아웃·이름 다시 고르기).
 */
(function () {
  'use strict';
  const MS = 30000;   // 신청 유효 시간 (골든벨 INV_MS 와 같게)
  const GRADES = [[0, '🌱', '새싹'], [10, '🥉', '도전자'], [30, '🥈', '실력자'], [60, '🥇', '고수'], [100, '💎', '달인'], [160, '👑', '골든벨 왕']];
  const gradeOf = (p) => { let g = GRADES[0]; GRADES.forEach((x) => { if ((p || 0) >= x[0]) g = x; }); return g; };
  const recText = (v) => (v.w || 0) + '승 ' + (v.l || 0) + '패' + (v.d ? ' ' + v.d + '무' : '');
  let off = null, el = null, t = 0, key = '', title = '';

  function close() {
    clearInterval(t); t = 0;
    if (el) { el.remove(); el = null; }
    if (title) { document.title = title; title = ''; }
    key = '';
  }
  function stop() { if (off) { off(); off = null; } close(); }
  function bellUrl(code) { return new URL('../goldenbell/practice.html?duel=' + encodeURIComponent(code), location.href).href; }

  function onCall(ctx, v) {
    const { FB, S } = ctx;
    if (!v || !v.code || v.st) return close();                     // 없음 · 이미 답함
    if (FB.now() - (Number(v.at) || 0) > MS) return close();        // 시간이 지난 신청
    if (S.meta && S.meta.hub && S.meta.hub.bell === false) return close();
    const k = v.code + ':' + v.at;
    if (key === k) return;
    show(ctx, v, k);
  }
  function show(ctx, v, k) {
    const { FB, S } = ctx;
    close(); key = k;
    const g = gradeOf(v.p), path = 'duelcall/' + S.sid;
    el = document.createElement('div');
    el.id = 'duelPop'; el.className = 'duel-pop';
    el.innerHTML = '<div class="duel-box" role="alertdialog" aria-label="대결 신청">' +
      '<div class="duel-ic">⚔️</div><h2>골든벨 대결 신청!</h2>' +
      '<p class="duel-who"><b>' + esc(v.n || '친구') + '</b> 님이 1대1 대결을 하자고 해요</p>' +
      '<p class="duel-rec"><span class="duel-g">' + g[1] + ' ' + g[2] + '</span> ' + recText(v) + ' · ' + (Number(v.p) || 0) + '점</p>' +
      (v.rg ? '<p class="duel-rg">📚 문제: ' + esc(String(v.rg).slice(0, 40)) + ' · 7문제</p>' : '') +
      '<div class="duel-bar"><i id="duelBar"></i></div>' +
      '<div class="duel-btns"><button class="btn primary" id="duelOk">⚔️ 받기</button><button class="btn ghost" id="duelNo">다음에</button></div>' +
      '<p class="small muted">받으면 골든벨이 새 창으로 열리고 바로 시작해요.</p></div>';
    document.body.appendChild(el);
    title = document.title; document.title = '⚔️ 대결 신청! — ' + title;
    try { SFX.ding && SFX.ding(); setTimeout(() => SFX.ding && SFX.ding(), 450); } catch (e) {}
    try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {}
    t = setInterval(() => {
      const left = MS - (FB.now() - (Number(v.at) || 0)), bar = document.getElementById('duelBar');
      if (bar) bar.style.width = Math.max(0, left / MS * 100) + '%';
      if (left <= 0) { close(); toast('대결 신청 시간이 지났어요.'); }
    }, 200);
    document.getElementById('duelOk').onclick = () => {
      const url = bellUrl(v.code);
      // 아이패드 사파리는 누른 그 순간에만 새 창을 열어 준다 → 먼저 열고, 막히면 이 창에서 이동
      const w = window.open(url, '_blank', 'noopener');
      FB.set(path + '/st', 'ok').catch(() => {});
      close();
      if (!w && !window.__duelNoNav) location.href = url;
      ctx.opened = url;
    };
    document.getElementById('duelNo').onclick = () => { FB.set(path + '/st', 'no').catch(() => {}); close(); };
  }

  window.SDuel = {
    start(ctx) {
      stop();
      if (!ctx || !ctx.FB || !ctx.S || !ctx.S.sid) return () => {};
      off = ctx.FB.on('duelcall/' + ctx.S.sid, (v) => onCall(ctx, v), () => {});   // 규칙이 옛것이면 조용히 쉰다
      return stop;
    },
    stop, _bellUrl: bellUrl
  };
})();
