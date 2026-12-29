/**
 * 우리반 체크보드 — 교사 화면 뼈대
 *
 *  - 교사 비밀번호 로그인 (처음이면 비밀번호 정하기)
 *  - 데이터 듣기: tasks(🗂️ 내 업무), meta, roster, students, pins, boards, checks, months, pub, seats, bank(MKL), att(📋 출석부), skip(🙅 해당 없는 학생) → T.d
 *  - 위쪽 메뉴(페이지) 전환, 기준 달(T.M) 고르기 — 첫 화면은 🏠 오늘 한눈에(t-home.js). 휴대폰은 메뉴가 아래 5칸(오늘·체크보드·점수·출석·더보기)
 *  - 각 페이지 파일(t-boards.js …)은 T.pages[이름] = { render(el) } 만 만들면 된다.
 *    데이터가 바뀌면 지금 보이는 페이지의 render가 다시 불린다.
 *
 * 교사 확인 방법: hosts/{내 uid}에 비밀번호를 적으면 규칙이 secret/pin과 비교해 교사로 인정한다.
 * (secret/pin은 아무도 읽을 수 없다)
 */
(function () {
  'use strict';
  const T = window.T = {
    FB: null, d: {}, M: monthKey(), page: 'home', pages: {},   // 들어오면 늘 🏠 오늘 한눈에부터
    /** 바뀐 데이터를 Firebase에 쓸 때 쓰는 도우미 (실패하면 알림) */
    save(p, v, okMsg) {
      return T.FB.set(p, v).then(() => { if (okMsg) toast(okMsg); }, (e) => { console.error(e); toast('저장하지 못했어요: ' + (e.code || e.message)); throw e; });
    },
    upd(p, v, okMsg) {
      return T.FB.update(p, v).then(() => { if (okMsg) toast(okMsg); }, (e) => { console.error(e); toast('저장하지 못했어요: ' + (e.code || e.message)); throw e; });
    },
    /** 학생 목록 (번호순). all=true면 전학 간 학생도 */
    students(all) {
      const r = T.d.roster || {}, st = T.d.students || {};
      return Object.keys(r).map((sid) => Object.assign({ sid, g: (st[sid] || {}).g || '' }, r[sid]))
        .filter((x) => all || x.active !== false).sort((a, b) => a.no - b.no);
    },
    name(sid) { const r = (T.d.roster || {})[sid]; return r ? r.name : '?'; },
    groups(m) { return (((T.d.months || {})[m || T.M] || {}).groups) || {}; },
    /** 창 띄우기. 돌려받은 요소의 close()로 닫는다.
     *  onClose: 사용자가 닫을 때(바깥 누르기·[data-close])만 불린다 — 예) 증빙 한 명 보기 → 닫으면 모아보기로 돌아가기 */
    /** 🔀 위 메뉴 순서(meta/nav/t)를 입힌다 — 단추를 옮기지 않고 flex order 만 바꾼다. 다른 앱 바로가기는 늘 ⚙️ 설정 바로 앞 */
    applyNav() {
      const nav = $('nav'); if (!nav) return;
      const ord = navOrder(((T.d.meta || {}).nav || {}).t, NAV_T), si = ord.indexOf('settings');
      nav.querySelectorAll('button[data-p]').forEach((b) => { const i = ord.indexOf(b.dataset.p); b.style.order = String((i < 0 ? 50 : i) * 2); });
      nav.querySelectorAll('.ext, .ext-sep, #navMore').forEach((x) => { x.style.order = x.id === 'navMore' ? '99' : String(si * 2 - 1); });
    },
    modal(html, cls, onClose) {
      const bg = document.createElement('div'); bg.className = 'modal-bg';
      bg.innerHTML = '<div class="modal ' + (cls || '') + '">' + html + '</div>';
      const m = bg.firstChild;
      m.close = () => bg.remove();
      bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-close]')) { bg.remove(); if (onClose) onClose(); } });
      document.body.appendChild(bg);
      return m;
    },
    render() {
      if (T._raf) return;
      T._raf = requestAnimationFrame(() => {
        T._raf = 0;
        const p = T.pages[T.page]; const el = $('p-' + T.page);
        // 드롭다운(select)·날짜 칸을 열어 둔 동안 다시 그리면 그 칸이 새로 만들어져 펼친 목록이 바로 닫힌다
        // → 고르기가 끝날 때(change·blur)까지 미뤘다가 그린다
        const a = document.activeElement;
        const fresh = Date.now() - (T._changedAt || 0) < 600;   // 방금 골랐으면(change) 바로 그린다
        if (!fresh && el && a && el.contains(a) && (a.tagName === 'SELECT' || /^(date|month)$/.test(a.type || ''))) {
          if (!a._waitRender) {
            a._waitRender = true;
            const go = () => { a._waitRender = false; a.removeEventListener('blur', go); a.removeEventListener('change', go); setTimeout(() => T.render(), 0); };
            a.addEventListener('blur', go); a.addEventListener('change', go);
          }
          return;
        }
        if (p && el && !T.hold) {
          // 페이지를 다시 그리면 옆으로 미는 줄(보드 탭·안쪽 탭·표·교실)이 새로 만들어져 맨 왼쪽으로 돌아간다(휴대폰에서 탭을 누를 때마다 튐)
          // → 다시 그리기 전 가로 위치를 적어 두었다가 돌려놓고, 고른 탭이 화면 밖이면 그 탭이 보이게 줄만 민다
          const SEL = '.tabs, .seg, .tbl, .room, .tbl-wrap, .ev-scroll, .mem-pick, div.pv-list';
          const keep = Array.from(el.querySelectorAll(SEL)).map((x) => x.scrollLeft);
          // 세로로 미는 상자(월별 출석표·명렬표처럼 높이가 정해진 표)와 펼쳐 둔 칸(details)도 적어 둔다 — 데이터가 올 때마다 맨 위로 돌아가고 접혔다(휴대폰에서 '스크롤이 되돌아감')
          const keepTop = Array.from(el.querySelectorAll(SEL)).map((x) => x.scrollTop);
          const dKey = (d) => (d.id || (d.querySelector('summary') || {}).textContent || '').replace(/\d+/g, '#');
          const keepOpen = {}; el.querySelectorAll('details').forEach((d) => { keepOpen[dKey(d)] = d.open; });
          // 고른 칸(.on)이 무엇이었는지도 적어 둔다 → 고른 칸이 '바뀐' 때만 그 칸 쪽으로 민다
          // (데이터가 들어와 다시 그릴 때마다 고른 칸으로 끌어당기면, 옆으로 밀어 둔 줄이 계속 왼쪽으로 튀었다)
          const onKey = (x) => { const o = x.querySelector('.on'); return o ? (o.dataset.b || o.dataset.c || o.dataset.p || o.dataset.v || o.dataset.f || o.textContent) : ''; };
          const keepOn = Array.from(el.querySelectorAll(SEL)).map(onKey);
          const y = window.scrollY;
          try { p.render(el); } catch (e) { console.error(e); el.innerHTML = '<div class="empty"><b>⚠️</b>화면을 그리다 문제가 생겼어요: ' + esc(e.message) + '</div>'; }
          Array.from(el.querySelectorAll(SEL)).forEach((x, i) => {
            if (keep[i]) x.scrollLeft = keep[i];
            if (keepTop[i]) x.scrollTop = keepTop[i];
            const on = x.matches('.tabs, .seg') && x.querySelector('.on');
            if (on && keepOn[i] !== undefined && keepOn[i] === onKey(x)) return;   // 고른 칸이 그대로면 손대지 않음
            if (on && x.scrollWidth > x.clientWidth) {
              const l = on.offsetLeft - x.offsetLeft, r = l + on.offsetWidth;
              if (l < x.scrollLeft || r > x.scrollLeft + x.clientWidth) x.scrollLeft = Math.max(0, l - (x.clientWidth - on.offsetWidth) / 2);
            }
          });
          el.querySelectorAll('details').forEach((d) => { const k = dKey(d); if (k in keepOpen && d.open !== keepOpen[k]) d.open = keepOpen[k]; });
          if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
          el.querySelectorAll('.tabs').forEach(T.tabArrows);
        }
      });
    },
    /**
     * PC·아이패드: 보드 탭 줄은 한 줄 그대로, 손으로 밀지 않고 양 끝 ◀ ▶ 단추로만 넘긴다(한 화면씩).
     * 단추는 다시 그릴 때 곧바로(같은 순간에) 상태를 정해서 깜빡이지 않게 하고, 끝에 닿으면 흐리게(사라지지 않음).
     * 휴대폰(560px 이하)은 CSS 가 단추를 숨기고 손가락 밀기 그대로.
     */
    tabArrows(x) {
      if (x.parentNode.classList.contains('tabs-wrap')) return;
      const w = document.createElement('div'); w.className = 'tabs-wrap';
      x.parentNode.insertBefore(w, x);
      const mk = (dir) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'tabs-arrow'; b.textContent = dir < 0 ? '◀' : '▶'; b.title = dir < 0 ? '앞쪽 보드' : '뒤쪽 보드';
        b.onclick = () => { x.scrollBy({ left: dir * Math.max(160, x.clientWidth * 0.8), behavior: 'smooth' }); }; return b; };
      const L = mk(-1), Rb = mk(1), sl = x.scrollLeft;
      w.appendChild(L); w.appendChild(x); w.appendChild(Rb);
      x.scrollLeft = sl;   // 옮겨 담으면 가로 위치가 0으로 돌아가는 브라우저가 있어 다시 맞춤
      const upd = () => {
        const ov = x.scrollWidth > x.clientWidth + 2;
        w.classList.toggle('ovf', ov);
        L.disabled = !ov || x.scrollLeft < 4; Rb.disabled = !ov || x.scrollLeft + x.clientWidth > x.scrollWidth - 4;
      };
      upd();   // 바로 (rAF 를 기다리면 한 번 없었다가 생겨서 깜빡였다)
      x.addEventListener('scroll', upd, { passive: true });
    },
    /** 옆으로 긴 줄(위 메뉴)을 PC 마우스로도 넘기기: 휠을 옆으로 + 마우스로 끌기. 손가락 밀기는 원래대로.
     *  (보드 탭 줄은 PC·아이패드에서 여러 줄로 감싸서 넘길 필요가 없다 — base.css) */
    scrollable(x, noArrows) {
      if (x._scr) return; x._scr = true;
      // 마우스 휠(세로)을 옆으로
      x.addEventListener('wheel', (e) => { if (x.scrollWidth <= x.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; x.scrollLeft += e.deltaY; e.preventDefault(); }, { passive: false });
      // 마우스로 끌기 (끌었으면 그 클릭은 탭 고르기로 치지 않음)
      let sx = 0, sl = 0, drag = false, moved = false;
      x.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || x.scrollWidth <= x.clientWidth) return; drag = true; moved = false; sx = e.clientX; sl = x.scrollLeft; });
      window.addEventListener('pointermove', (e) => { if (!drag) return; const d = e.clientX - sx; if (Math.abs(d) > 5) moved = true; if (moved) x.scrollLeft = sl - d; });
      window.addEventListener('pointerup', () => { drag = false; });
      x.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
    },
  };

  /* ---------- 시작 ---------- */
  window.fbReady.then(async (FB) => {
    T.FB = FB;
    document.addEventListener('pointerdown', () => SFX.unlock(), { once: true });
    document.addEventListener('change', () => { T._changedAt = Date.now(); }, true);   // 드롭다운에서 고른 순간 (render 미루기 풀기)
    const ok = await FB.get('students').then(() => true, () => false);
    if (ok) start(); else loginScreen();
  }, (e) => {
    $('login').classList.remove('hidden');
    $('login').innerHTML = '<div class="card login-card"><h2>🔌 연결 정보가 없어요</h2><p class="muted">처음 쓰는 거라면 <a href="setup.html">연결 안내(setup)</a>를 먼저 해 주세요.<br>이미 했다면 setup이 알려 준 <b>선생님 주소</b>로 들어와 주세요.</p><p class="small muted">' + esc(e && (e.code || e.message)) + '</p></div>';
  });

  function loginScreen(first) {
    const el = $('login'); el.classList.remove('hidden');
    el.innerHTML = '<form class="card login-card" id="lf"><div class="logo-big">✅</div><h2 class="jua">우리반 체크보드</h2>' +
      '<p class="muted">' + (first ? '앞으로 쓸 <b>교사 비밀번호</b>를 정해 주세요 (4자 이상).<br>학생 PIN과는 다른, 선생님만 아는 비밀번호예요.' : '선생님 비밀번호를 넣어 주세요.') + '</p>' +
      '<input type="password" id="pw" placeholder="비밀번호" autocomplete="current-password" required minlength="4" maxlength="30">' +
      (first ? '<input type="password" id="pw2" placeholder="한 번 더" required minlength="4" maxlength="30">' : '') +
      '<button class="btn primary big" type="submit">' + (first ? '비밀번호 정하고 시작' : '들어가기') + '</button>' +
      '<button class="btn ghost sm" type="button" id="sw">' + (first ? '← 이미 비밀번호가 있어요' : '처음이에요 (비밀번호 정하기)') + '</button><p class="err" id="err"></p></form>';
    $('sw').onclick = () => loginScreen(!first);
    $('pw').focus();
    $('lf').onsubmit = async (e) => {
      e.preventDefault();
      const pw = $('pw').value.trim();
      if (pw.length < 4) return ($('err').textContent = '4자 이상으로 정해 주세요.');
      if (first && pw !== $('pw2').value.trim()) return ($('err').textContent = '두 번 넣은 비밀번호가 달라요.');
      $('err').textContent = '확인하는 중…';
      try {
        await T.FB.set('hosts/' + T.FB.uid, pw);
        if (first) {
          try { await T.FB.set('secret/pin', pw); }
          catch (er) { $('err').textContent = '이미 비밀번호가 정해져 있어요. "이미 비밀번호가 있어요"를 눌러 로그인해 주세요.'; return; }
        }
        const ok = await T.FB.get('students').then(() => true, () => false);
        if (!ok) { await T.FB.remove('hosts/' + T.FB.uid).catch(() => {}); $('err').textContent = '비밀번호가 달라요.'; $('pw').select(); return; }
        el.classList.add('hidden'); start();
      } catch (er) { $('err').textContent = '연결 문제: ' + (er.code || er.message); }
    };
  }
  /* 🛡️ 규칙 버전 확인 (2026-12-16): database.rules.json 맨 끝 _rv/{버전} 은 그 판 규칙이 게시돼 있을 때만 읽힌다.
     → 읽히면 최신(false), 거절이면 옛 규칙(true), 인터넷 문제 등은 모름(null). 규칙을 고치면 RULES_VER 와 _rv 를 **같이** 올린다.
     막힌 기능 목록(bankDenied…)은 새 경로를 '통째로 못 읽을 때'만 알 수 있어서, 필드 하나·쓰기 규칙만 바뀐 것은 이것으로 잡는다 */
  T.RULES_VER = 'r20261229a';
  T.rulesOld = null;
  T.rulesCheck = () => T.FB.get('_rv/' + T.RULES_VER).then(() => false, (e) => (/permission|denied/i.test(String((e && (e.code || e.message)) || e)) ? true : null))
    .then((v) => { const ch = T.rulesOld !== v; T.rulesOld = v; if (ch && T.render) T.render(); return v; });

  T.logout = async () => {
    if (!(await ask('이 기기에서 로그아웃할까요?', '로그아웃'))) return;
    await T.FB.remove('hosts/' + T.FB.uid).catch(() => {});
    location.reload();
  };

  /** 📢 알림장(확인 퀴즈) 종류가 없는 반(예전부터 쓰던 반)에 한 번만 넣어 준다. 선생님이 지우면 다시 넣지 않는다(meta/seed/memo) */
  function seedMemoType() {
    if (T._memoSeeded || !T.d.types || !T.d.meta || !Object.keys(T.d.types).length) return;
    if ((T.d.meta.seed || {}).memo || Object.values(T.d.types).some((t) => t && t.kind === 'memo')) return;
    T._memoSeeded = true;
    const order = Math.max(0, ...Object.values(T.d.types).map((t) => Number(t && t.order) || 0)) + 1;
    const key = T.d.types.memo ? 'memo_' + Date.now().toString(36) : 'memo';
    T.FB.update('', { ['types/' + key]: Object.assign({}, DEFAULT_TYPES.memo, { order }), 'meta/seed/memo': true }).catch(() => {});
  }

  /** 👀 잔반 통과 이중 확인(2026-12-07): 예전 반의 '잔반' 종류·보드에 한 번만 dual 을 켠다(meta/seed/dual).
   *  dualAt = 켠 시각 → 그 전에 체크한 기록은 예전처럼 인정(지난 점수·점수 기록이 바뀌지 않음). 선생님이 끄면 다시 켜지 않는다. */
  /** ⏰ 매일 보드 체크 시간(2026-12-08): 예전 반에도 한 번 기본값(아침 8시~오후 3시)을 넣는다. 선생님이 끄면 다시 안 켬 */
  function seedDayHours() {
    if (T._dhSeeded || !T.d.meta || (T.d.meta.seed || {}).dayHours || T.d.meta.dayHours) return;
    T._dhSeeded = true;
    T.FB.update('', { 'meta/dayHours': { on: true, open: 8, close: 15 }, 'meta/seed/dayHours': true }).catch(() => {});
  }
  function seedDual() {
    if (T._dualSeeded || !T.d.types || !T.d.meta || !T.d.boards || !Object.keys(T.d.types).length) return;
    if ((T.d.meta.seed || {}).dual) return;
    T._dualSeeded = true;
    const up = { 'meta/seed/dual': true }, now = Date.now(), hw = (x) => x && x.kind !== 'notice' && x.kind !== 'memo';
    let n = 0;
    Object.keys(T.d.types).forEach((k) => { const t = T.d.types[k]; if (hw(t) && !t.dual && (k === 'lunch' || /잔반/.test(t.name || ''))) up['types/' + k + '/dual'] = true; });
    Object.keys(T.d.boards).forEach((k) => {
      const b = T.d.boards[k];
      if (hw(b) && !b.dual && (b.type === 'lunch' || /잔반/.test(b.title || ''))) { up['boards/' + k + '/dual'] = true; up['boards/' + k + '/dualAt'] = now; up['boards/' + k + '/dualFrom'] = todayStr(); n++; }
    });
    T.FB.update('', up).then(() => { if (n) toast('🍱 잔반 통과는 이제 선생님이 확인해야 인정돼요 (학생 체크 → 선생님 확인). (보드 ✏️ 수정에서 끌 수 있어요)', 6000); }, () => {});
  }

  /** 예전 판(2026-12-05 저녁 전)은 명단을 올릴 때 PIN 을 미리 만들어 두었다(pinset 표시 없이).
   *  그러면 학생은 '처음이에요(정하기)' 화면이 뜨는데, 규칙이 "PIN 이 이미 있음"으로 거절해 "이미 정해져 있어요"가 뜬다.
   *  → 선생님 화면이 처음 열릴 때 한 번만, pinset 이 없는 PIN 을 지워 학생이 직접 정할 수 있게 한다.
   *  (한 번만: 나중에 pins·pinset 이 따로 도착하는 순간을 '짝 없음'으로 잘못 보지 않게) */
  function fixOrphanPins() {
    if (T._pinFixed || !T._got || !T._got.pins || !T._got.pinset) return;
    T._pinFixed = true;
    const set = T.d.pinset || {}, up = {};
    Object.keys(T.d.pins || {}).forEach((sid) => { if (!set[sid]) up['pins/' + sid] = null; });
    const n = Object.keys(up).length;
    if (n) return T.FB.update('', up).then(() => toast('예전 방식으로 미리 만들어진 학생 PIN ' + n + '개를 정리했어요. 이제 학생이 처음 들어올 때 직접 정할 수 있어요.', 6000), () => {});
  }

  T._fixPins = () => { T._pinFixed = false; return fixOrphanPins(); };   // 시험용

  function start() {
    T.rulesCheck();   // 🛡️ 게시된 규칙이 이 앱 버전과 같은지
    $('shell').classList.remove('hidden');
    ['meta', 'types', 'roster', 'students', 'pins', 'pinset', 'boards', 'checks', 'days', 'proofs', 'months', 'pub', 'bonus', 'seats', 'bank', 'quizKey', 'quizTry', 'scoreArc', 'att', 'skip', 'portal', 'mood', 'tasks', 'reply'].forEach((k) => {
      T.FB.on(k, (v) => {
        T.d[k] = v || {};
        if (k === 'bank') {
          // MKL 은행: 처음 받았을 때 앱 상한·상점이 비어 있으면 기본값을 넣는다(💰 MKL 메뉴를 안 열어도 학생 적립이 되게)
          T._bankLoaded = true; T.bankDenied = false;
          if (!T.d.bank.apps && !T._bankSeeded) { T._bankSeeded = true; T.FB.set('bank/apps', BANK.APPS).catch(() => {}); }
          // 새로 생긴 앱(예: 📚 몽몽 공부)이 예전 반에 없으면 그 앱만 기본값으로 더한다 (선생님이 고친 다른 앱 설정은 그대로)
          if (T.d.bank.apps && !T._appsTopped) { T._appsTopped = true; const up = {}; Object.keys(BANK.APPS).forEach((k) => { if (!T.d.bank.apps[k]) up['bank/apps/' + k] = BANK.APPS[k]; }); if (Object.keys(up).length) T.FB.update('', up).catch(() => {}); }
          if (!T.d.bank.shop && !T._shopSeeded) { T._shopSeeded = true; T.FB.set('bank/shop', BANK.SHOP).catch(() => {}); }
        }
        // 🎵🎲 나중에 더한 기본 품목(DJ권·보드게임 대여권): 쓰던 반 상점에 한 번만(없을 때만) 더한다 — bank 와 meta 가 둘 다 온 뒤에. 선생님이 지우면 다시 안 넣는다(meta/seed/shop2)
        if ((k === 'bank' || k === 'meta') && T._bankLoaded && T.d.bank && T.d.bank.shop && T.d.meta && !(T.d.meta.seed || {}).shop2 && !T._shop2) {
          T._shop2 = true; const up2 = { 'meta/seed/shop2': true }, n0 = Object.keys(T.d.bank.shop).length;
          BANK.SHOP_ADD.forEach((id, i) => { if (!T.d.bank.shop[id]) up2['bank/shop/' + id] = Object.assign({}, BANK.SHOP[id], { order: n0 + i + 1 }); });
          T.FB.update('', up2).catch(() => { T._shop2 = false; });
        }
        // 🎲 보드게임 대여(2026-12-13): 반에 있는 게임 3가지를 한 번 넣고, 기본 '보드게임 대여권'에 대여 효과를 붙인다(meta/seed/bg1 — 지우거나 바꾸면 다시 안 함)
        if ((k === 'bank' || k === 'meta') && T._bankLoaded && T.d.bank && T.d.meta && !(T.d.meta.seed || {}).bg1 && !T._bg1) {
          T._bg1 = true; const up3 = { 'meta/seed/bg1': true };
          if (!T.d.bank.games) up3['bank/games'] = BANK.GAMES;
          const bgi = (T.d.bank.shop || {}).boardgame; if (bgi && !bgi.effect) up3['bank/shop/boardgame/effect'] = 'boardgame';
          const dji = (T.d.bank.shop || {}).dj; if (dji && !dji.effect) up3['bank/shop/dj/effect'] = 'dj';   // 🎵 DJ권: 살 때 신청곡을 적게
          T.FB.update('', up3).catch(() => { T._bg1 = false; });
        }
        // ☕ 보드게임 카페 이용권(2026-12-24): 쓰던 반 상점에 한 번만 더하고 기본 시간대(점심시간)를 넣는다(meta/seed/shop3 — 지우면 다시 안 넣음). hide1220 뒤에 — 대여권을 끄는 정리와 섞이지 않게
        if ((k === 'bank' || k === 'meta') && T._bankLoaded && T.d.bank && T.d.bank.shop && T.d.meta && (T.d.meta.seed || {}).hide1220 && !(T.d.meta.seed || {}).shop3 && !T._shop3) {
          T._shop3 = true; const up5 = { 'meta/seed/shop3': true };
          if (!T.d.bank.shop.cafe) up5['bank/shop/cafe'] = Object.assign({}, BANK.SHOP.cafe, { order: Object.keys(T.d.bank.shop).length + 1 });
          if (!(T.d.bank.cafe || {}).slots) up5['bank/cafe/slots'] = BANK.CAFE_SLOTS;
          T.FB.update('', up5).catch(() => { T._shop3 = false; });
        }
        // 🙈 2026-12-20 앱 정리: 발표자 뽑기·짝 매칭 메뉴와 상점의 DJ권·보드게임 대여권을 한 번만 숨긴다(meta/seed/hide1220).
        //    지우지 않고 끄기만 한다 — 설정 › 메뉴, MKL › 상점에서 언제든 다시 켤 수 있다
        if ((k === 'bank' || k === 'meta') && T._bankLoaded && T.d.bank && T.d.meta && !(T.d.meta.seed || {}).hide1220 && !T._hide1220) {
          T._hide1220 = true; const up4 = { 'meta/seed/hide1220': true, 'meta/tmenu/pick': false };
          ['dj', 'boardgame'].forEach((id) => { if ((T.d.bank.shop || {})[id]) up4['bank/shop/' + id + '/on'] = false; });
          T.FB.update('', up4).catch(() => { T._hide1220 = false; });
        }
        // 체크 종류가 하나도 없으면(처음 쓰는 반) 기본 4가지(우유·잔반 통과·과제 제출·가정통신문)를 넣어 준다
        if (k === 'types' && !v && !T._seeded) { T._seeded = true; T.FB.set('types', DEFAULT_TYPES).catch(() => {}); }
        if (k === 'types' || k === 'meta') seedMemoType();
        if (k === 'types' || k === 'meta' || k === 'boards') seedDual();
        if (k === 'meta') seedDayHours();
        if (k === 'pins' || k === 'pinset') { (T._got = T._got || {})[k] = true; fixOrphanPins(); }
        if (k === 'meta') {
          $('className').textContent = T.d.meta.name || '우리반 체크보드';
          const hc = (T.d.meta.hub || {}).code;   // 몽몽 카드섬 반 코드 → 현황판에 반 코드를 채워서 연다
          if ($('extIsland')) $('extIsland').href = '../monstudy/teacher.html' + (hc ? '?code=' + encodeURIComponent(hc) : '');
          // 🧑‍🏫 선생님 메뉴 바로가기: 설정에서 끈 앱은 숨긴다(meta.thub/{키} = false)
          const th = T.d.meta.thub || {};
          [['writing', 'extWriting'], ['island', 'extIsland'], ['bell', 'extBell'], ['team', 'extTeam'], ['sheet', 'extSheet'], ['run', 'extRun'], ['relay', 'extRelay'], ['lantern', 'extLantern']].forEach(([k, id]) => { if ($(id)) $(id).hidden = th[k] === false; });
          document.title = (T.d.meta.name || '우리반 체크보드') + ' · 선생님';
          if (T.d.meta.month && !T._monthSet) { T.M = T.d.meta.month; $('month').value = T.M; }
          T._monthSet = true;
        }
        T.render();
        if (T.dockSync) T.dockSync();   // 🔔 화면 옆 알림 단추 — 어느 메뉴에 있든 (t-home.js)
        if (T.arcSync) T.arcSync();   // 📚 점수 기록 맞추기 (t-score.js, 1초 모아서)
        if (k === 'bank' && T.soldSync) T.soldSync();
        if ((k === 'bank' || k === 'meta') && T.marketSync) T.marketSync();
        if ((k === 'bank' || k === 'meta') && T.linkSync) T.linkSync();     // 🔗 앱 상한이 바뀌면 상점 값 다시 맞춤   // 📈 주가 바뀌면 물가 한 번 조정
        if ((k === 'bank' || k === 'roster') && T.goalSync) T.goalSync();   // 🎯 반 목표 합계 — 어느 메뉴에 있든 맞춤
        if (k === 'meta') T.applyNav();   // 🔀 설정에서 정한 메뉴 순서
        if (k === 'reply') T.replyDenied = false;
        if (k === 'portal') { T.portalDenied = false; if (T.mealSync) T.mealSync(); }   // 🍚 급식 자동 채우기(나이스) — 어느 메뉴에 있든 (t-portal.js)
        if (T.leadSync && /^(boards|months|att|roster|skip|checks|meta)$/.test(k)) T.leadSync();   // 👑 모둠장 제출 보드: 그날 모둠장만 남기기 (t-boards.js)
        if (k === 'boards' && T.memoCleanup) T.memoCleanup();   // 📢 지난·예약 알림장 정리 — 체크보드 메뉴를 안 열어도   // 🧮 상점 재고(팔린 수)를 장부에 맞추기 (t-bank.js)
      }, (e) => {
        // 📚 점수 기록이 막히면 = 보안 규칙이 옛것. 기록만 쉬고 다른 기능은 그대로
        if (k === 'scoreArc') { T.d.scoreArc = undefined; T.arcDenied = true; return; }
        // 📋 출석부가 막히면 = 보안 규칙이 옛것(att 경로 없음). 출석부만 안내하고 점수는 결석 없이 계산
        if (k === 'att') { T.d.att = {}; T.attDenied = true; T.render(); if (T.arcSync) T.arcSync(); return; }
        // 💭 감정 출석이 막히면 = 규칙이 옛것(mood 경로 없음). 출석부는 그대로, 감정만 안 보임
        if (k === 'mood') { T.d.mood = {}; T.moodDenied = true; T.render(); return; }
        // 📬 회신 내용이 막히면 = 규칙이 옛것(reply 경로 없음). 냈는지 걷기는 그대로 되고 내용 나누기만 쉼
        if (k === 'reply') { T.d.reply = {}; T.replyDenied = true; T.render(); return; }
        // 🗂️ 내 업무(교사 할 일·일정)가 막히면 = 규칙이 옛것(tasks 경로 없음). 업무 메뉴만 안내
        if (k === 'tasks') { T.d.tasks = {}; T.workDenied = true; T.render(); return; }
        // 🙅 해당 없는 학생 목록이 막히면 = 규칙이 옛것. 해당 없음 없이 계산(모두 채울 칸에 들어감)
        // 🏫 학급 포털이 막히면 = 규칙이 옛것(portal 경로 없음). 포털만 안내하고 나머지는 그대로
        if (k === 'portal') { T.d.portal = {}; T.portalDenied = true; T.render(); return; }
        if (k === 'skip') { T.d.skip = {}; T.skipDenied = true; T.render(); if (T.arcSync) T.arcSync(); return; }
        // bank 만 막히면 = Firebase 콘솔의 보안 규칙이 옛날 것(MKL 경로 없음)
        // 알림장 퀴즈 경로만 막히면 = 보안 규칙이 옛것(퀴즈 경로 없음). 다른 기능은 그대로 쓴다
        if (k === 'quizKey' || k === 'quizTry') { T.d[k] = {}; if (!T._quizWarned) { T._quizWarned = true; toast('📢 알림장 확인 퀴즈를 쓰려면 Firebase 보안 규칙을 새로 게시해야 해요. (설정 → 규칙 복사)', 6000); } return; }
        if (k === 'bank') { T.bankDenied = true; T.render(); toast('💰 MKL을 쓰려면 Firebase 보안 규칙을 새로 게시해야 해요. (💰 MKL 메뉴 안내 참고)', 6000); return; }
        toast('읽기 권한이 없어요. 다시 로그인해 주세요.');
      });
    });
    $('month').value = T.M;
    $('month').onchange = () => {
      const v = $('month').value; if (!/^\d{4}-\d{2}$/.test(v)) return;
      T.M = v; T.FB.set('meta/month', v).catch(() => {});
      T.render();
    };
    $('nav').querySelectorAll('button[data-p]').forEach((b) => { b.onclick = () => go(b.dataset.p); });
    if ($('navMore')) $('navMore').onclick = () => T.moreMenu && T.moreMenu();
    go(T.pages[T.page] ? T.page : 'boards');
  }
  function go(p) {
    T.page = p; store.set('tpage', p);
    T.scrollable($('nav'), true);   // 위 메뉴 줄도 PC 에서 휠·끌기로 넘기기 (한 번만 붙음)
    $('nav').querySelectorAll('button[data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === p));
    if ($('navMore')) $('navMore').classList.toggle('on', ['portal', 'roster', 'seats', 'bank', 'settings'].includes(p));   // 휴대폰: 더보기 안의 메뉴를 보고 있으면 더보기에 불
    if (window.scrollY) window.scrollTo(0, 0);
    // 휴대폰: 고른 메뉴가 보이게 메뉴 줄만 옆으로 민다(화면 전체는 움직이지 않게)
    const nav = $('nav'), on = nav.querySelector('button.on');
    if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = Math.max(0, on.offsetLeft - nav.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2);
    document.querySelectorAll('.page').forEach((s) => s.classList.toggle('hidden', s.id !== 'p-' + p));
    T.render();
  }
  T.go = go;
})();
