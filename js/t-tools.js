/**
 * 우리반 체크보드 — 교사 화면 🏫 학급의 '함께 쓰는 도구' (t-portal.js 가 T.portalX 로 불러 쓴다)
 *
 *   🎲 뽑기      : 발표자 뽑기(이 기기에서만, 저장 없음 — 결석생 빼고, 뽑힌 사람 빼고)
 *                  🎡 순서 뽑기(2026-12-25: 구슬이 코스를 굴러 도착한 순서 — 엔진 js/roulette.js, 이 기기에서만·저장 없음)
 *                  🤝 짝 매칭(학생 기기에 낱말 하나씩 → 같은 낱말끼리 짝, 결과 공개)
 *   💬 채팅방    : 명단 학생끼리 실명 채팅. 선생님이 멤버를 정해 열거나 학생 신청을 승인.
 *                  선생님은 멤버 목록에 없어도 모든 방을 언제나 본다(학생 화면에 그 사실을 알려 둔다).
 *                  닫기(기록은 남음)·메시지 가리기·선생님으로 말하기·지우기
 *   🎁 마니또    : 한 바퀴 원으로 뽑기(참여 제외·금지 짝) → 활동 기록·사진·비밀 쪽지 → 추리 → 공개 세리머니 (아래 '마니또' 설명)
 *   📌 게시판    : 공지 글(제목·내용·링크 3·파일 3). 파일은 한 개 1MB 까지 — 무료 Firebase 에는 파일 저장소가 없어 DB(pfile)에 넣는다
 *
 * 데이터: portal/match · portal/matchw/{sid} · portal/chat/{rid} · portal/chatIdx/{sid}/{rid} · chatmsg/{rid}/{mid}
 *         portal/notice/{id} · pfile/{id}/{f1..f3}        (CLAUDE.md §3 '함께 쓰는 도구')
 * 채팅 글(chatmsg)·파일(pfile)은 크기 때문에 portal 밖에 두고, 열어 볼 때만 읽는다.
 */
(function () {
  'use strict';
  // 이 화면 안에서 먼저 찾는 $ (2026-12-12): 같은 id(add·cp·csv·pw…)가 다른 메뉴 화면에도 있어서, 문서 전체에서 찾으면 먼저 그려진 남의 단추에 동작이 붙었다(상점 [＋ 품목 추가]가 안 눌림)
  const $ = (id) => { const pg = document.getElementById('p-portal'); return (pg && pg.querySelector('[id="' + id + '"]')) || document.getElementById(id); };
  const D = () => T.d.portal || {};
  const today = () => todayStr();
  const up = (obj, msg) => { const p = T.upd('', obj, msg); p.catch(() => {}); return p; };
  const nm = (sid) => (sid === 't' ? '선생님' : T.name(sid));
  /** 창을 닫을 때(단추·바깥 누르기 어느 쪽이든) 할 일을 꼭 하게 */
  function modalX(html, cls, onClose) {
    let done = false; const fin = () => { if (!done) { done = true; if (onClose) onClose(); } };
    const m = T.modal(html, cls, fin), close0 = m.close;
    m.close = () => { close0(); fin(); };
    return m;
  }
  /** 학생 고르기 칸(체크 단추들). sel = {sid:true} */
  const pickHtml = (sel) => '<div class="mem-pick">' + T.students().map((s) => '<label class="' + (sel[s.sid] ? 'on' : '') + '"><input type="checkbox" value="' + s.sid + '"' + (sel[s.sid] ? ' checked' : '') + '><span>' + s.no + ' ' + esc(s.name) + '</span></label>').join('') + '</div>';
  const pickBind = (m) => m.querySelectorAll('.mem-pick input').forEach((x) => (x.onchange = () => x.parentNode.classList.toggle('on', x.checked)));
  const picked = (m) => [...m.querySelectorAll('.mem-pick input:checked')].map((x) => x.value);

  /* ================= 🎲 발표자 뽑기 · 🤝 짝 매칭 ================= */
  let pickN = 1, pickSkip = true, lastPick = [], mSize = 2, mShow = false;
  const usedKey = () => 'pick_' + today();
  const used = () => store.get(usedKey(), []);
  const present = () => T.students().filter((s) => !absentOn(T.d.att, s.sid, today()));
  const matchGroups = () => {   // matchw({sid:{w}}) → [{w, sids}]
    const g = {}; Object.entries(D().matchw || {}).forEach(([sid, o]) => { if (o && o.w) (g[o.w] = g[o.w] || []).push(sid); });
    return Object.keys(g).map((w) => ({ w, sids: g[w].sort() })).sort((a, b) => T.students().findIndex((s) => s.sid === a.sids[0]) - T.students().findIndex((s) => s.sid === b.sids[0]));
  };

  function pickSec(el) {
    const pr = present(), u = used().filter((s) => pr.some((x) => x.sid === s)), pool = pickSkip ? pr.filter((s) => u.indexOf(s.sid) < 0) : pr;
    const abs = T.students().length - pr.length;
    const M = D().match, groups = matchGroups(), on = !!(M && M.at);
    el.innerHTML =
      '<h3>🎲 발표자 뽑기</h3><p class="small muted">출석한 학생 ' + pr.length + '명 가운데 뽑아요' + (abs ? ' (🤒 결석 ' + abs + '명 빼고)' : '') + '. 이 기기에서만 뽑고, 기록은 오늘만 남아요.</p>' +
      '<div class="row wrap tool-row"><span class="small">한 번에</span><div class="seg sm" id="pkN">' + [1, 2, 3, 4, 5].map((n) => '<button data-n="' + n + '" class="' + (pickN === n ? 'on' : '') + '">' + n + '명</button>').join('') + '</div>' +
      '<label class="chk"><input type="checkbox" id="pkSkip"' + (pickSkip ? ' checked' : '') + '> 뽑힌 사람은 빼고</label>' +
      '<button class="btn primary" id="pkGo"' + (pool.length ? '' : ' disabled') + '>🎲 뽑기</button>' + (u.length ? '<button class="btn sm ghost" id="pkReset">처음부터 (' + u.length + '명 뽑힘)</button>' : '') + '</div>' +
      (lastPick.length ? '<div class="pick-res">' + lastPick.map((s) => '<b>' + esc(T.name(s)) + '</b>').join('') + '</div>' : '') +
      (pickSkip && !pool.length && pr.length ? '<p class="small warn-text">모두 한 번씩 뽑혔어요. [처음부터]를 눌러 주세요.</p>' : pickSkip && u.length ? '<p class="small muted">아직 안 뽑힌 학생 ' + pool.length + '명</p>' : '') +
      '<hr><h3>🎡 순서 뽑기 <small class="muted">구슬이 굴러 도착한 순서대로</small></h3>' +
      '<p class="small muted">출석한 학생 ' + pr.length + '명의 구슬이 코스를 굴러 내려와요. 파란 워프는 지름길, 보라 워프는 되돌이예요. 이 기기에서만 뽑고, 저장하지 않아요.</p>' +
      '<div class="row wrap tool-row"><button class="btn primary" id="roGo">🎡 순서 뽑기 열기</button></div>' +
      '<hr><h3>🤝 짝 매칭 <small class="muted">같은 낱말을 뽑은 친구가 짝</small></h3>' +
      (on
        ? '<p class="small"><span class="chip ok">진행 중</span> ' + groups.length + '묶음 · ' + Object.keys(D().matchw || {}).length + '명' + (M.res ? ' · <b>결과 공개됨</b>' : ' · 학생 화면 🏠 오늘에 내 낱말이 보여요') + '</p>' +
          '<div class="row wrap tool-row">' + (M.res ? '' : '<button class="btn ok" id="mtRes">📣 결과 공개</button>') + '<button class="btn" id="mtShow">' + (mShow ? '🙈 가리기' : '👀 선생님만 보기') + '</button><button class="btn" id="mtBig">🖥️ 큰 화면에 표로</button><button class="btn ghost" id="mtEnd">끝내기</button></div>' +
          (mShow || M.res ? matchTable(groups) : '<p class="small muted">낱말은 가려 두었어요. 교실 화면에 비치면 재미가 없으니까요.</p>')
        : '<p class="small muted">[시작]을 누르면 출석한 학생 기기(🏠 오늘)에 낱말이 하나씩 떠요. 같은 낱말을 가진 친구를 찾아 짝이 돼요. 남의 낱말은 볼 수 없어요.</p>' +
          '<div class="row wrap tool-row"><span class="small">한 묶음에</span><div class="seg sm" id="mtN">' + [2, 3, 4].map((n) => '<button data-n="' + n + '" class="' + (mSize === n ? 'on' : '') + '">' + n + '명</button>').join('') + '</div>' +
          '<button class="btn primary" id="mtGo"' + (pr.length < 2 ? ' disabled' : '') + '>🤝 시작</button></div>' +
          '<p class="small muted">학생 수가 딱 안 나눠지면 남는 학생은 다른 묶음에 한 명씩 들어가요(혼자 남지 않게).</p>') +
      '<hr><div class="row between"><h3>🎁 마니또 <small class="muted">' + esc(T.maniInfo()) + '</small></h3><button class="btn sm primary" id="toMani">🎁 마니또 열기</button></div>';
    el.querySelectorAll('#pkN [data-n]').forEach((b) => (b.onclick = () => { pickN = Number(b.dataset.n); T.render(); }));
    $('pkSkip').onchange = (e) => { pickSkip = e.target.checked; T.render(); };
    $('pkGo').onclick = () => drawPick(pool);
    $('toMani').onclick = () => T.portalOpen('mani');
    $('roGo').onclick = () => orderOpen();
    if ($('pkReset')) $('pkReset').onclick = () => { store.del(usedKey()); lastPick = []; T.render(); };
    if (!on) {
      el.querySelectorAll('#mtN [data-n]').forEach((b) => (b.onclick = () => { mSize = Number(b.dataset.n); T.render(); }));
      $('mtGo').onclick = () => matchStart(pr);
    } else {
      if ($('mtRes')) $('mtRes').onclick = () => { const res = {}; groups.forEach((g, i) => { const m = {}; g.sids.forEach((s) => (m[s] = true)); res['g' + (i + 1)] = { w: g.w, m }; }); up({ 'portal/match/res': res }, '📣 짝을 공개했어요.'); };
      $('mtShow').onclick = () => { mShow = !mShow; T.render(); };
      $('mtBig').onclick = () => T.modal('<h3>🤝 오늘의 짝</h3>' + matchTable(groups, true) + '<div class="row end"><button class="btn primary" data-close>닫기</button></div>', 'wide');
      $('mtEnd').onclick = async () => { if (await ask('짝 매칭을 끝낼까요? 학생 화면에서 낱말이 사라져요.', '끝내기')) { mShow = false; up({ 'portal/match': null, 'portal/matchw': null }, '끝냈어요.'); } };
    }
  }
  const matchTable = (groups, big) => '<div class="match-tbl' + (big ? ' big' : '') + '">' + groups.map((g) => '<div><i>' + esc(g.w) + '</i><span>' + g.sids.map((s) => esc(T.name(s))).join(' · ') + '</span></div>').join('') + '</div>';

  /** 뽑기 연출: 이름이 빠르게 바뀌다가 멈춘다(창 안에서 — 페이지는 데이터가 오면 다시 그려지니까) */
  function drawPick(pool) {
    if (!pool.length) return;
    const a = pool.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    const win = a.slice(0, Math.min(pickN, a.length)).map((s) => s.sid);
    lastPick = win;
    if (pickSkip) store.set(usedKey(), used().concat(win));
    const m = T.modal('<div class="pick-stage"><p class="muted">두구두구…</p><div class="pick-roll" id="pkRoll"></div></div><div class="row end"><button class="btn primary" data-close>닫기</button></div>', 'wide', () => clearInterval(tm));
    const roll = m.querySelector('#pkRoll'); let n = 0;
    const show = (ids, fin) => { roll.innerHTML = ids.map((s) => '<b class="' + (fin ? 'fin' : '') + '">' + esc(T.name(s)) + '</b>').join(''); };
    const tm = setInterval(() => {
      n++;
      if (n >= 14 || window.__fastPick) { clearInterval(tm); show(win, true); m.querySelector('.pick-stage p').textContent = win.length > 1 ? '발표할 친구들!' : '발표할 친구!'; if (window.SFX && SFX.fanfare) SFX.fanfare(); T.render(); return; }
      show(win.map(() => pool[Math.floor(Math.random() * pool.length)].sid)); if (window.SFX && SFX.pop) SFX.pop();
    }, 90);
    show(win.map(() => pool[Math.floor(Math.random() * pool.length)].sid));
  }
  /* ================= 🎡 순서 뽑기 (2026-12-25) =================
   * 구슬(이름 하나에 하나)이 코스를 굴러 내려와 도착한 순서 = 뽑힌 순서. 계산·그림은 js/roulette.js(window.ROULETTE).
   * 화면 전체를 덮는 판(.roul — 칠판 모드처럼 body 바로 아래, 창(.modal-bg)보다는 아래): 왼쪽 놀이판 · 오른쪽 도착 순서 + 이름 칸.
   * 이름 칸에는 출석한 학생이 미리 들어가고, 고쳐 쓰면 구슬이 바로 바뀐다(쉼표·줄바꿈, 80명까지). 끝나면 결과 요약 창.
   * 🙅 뺄 사람 고르기(같은 날): 이름 칩을 누르면 빠지고 다시 누르면 들어온다. 모둠 이름을 누르면 그 모둠이 통째로. 결석 학생은 빠진 채로 시작(눌러서 넣을 수 있음).
   *    [학생 | 모둠 이름] = 학생 순서를 뽑을지, 모둠 순서를 뽑을지. 고른 것은 화면을 닫았다 열어도 새로 고침 전까지 기억(roOut·roMode).
   * 🔀 자리 섞기: 출발 전에 구슬의 출발 자리를 다시 무작위로(출발 자리는 열 때·이름이 바뀔 때마다 이미 섞여 있다 — 아이들이 '자리 탓'을 할 때 한 번 더).
   * 이 기기에서만 — Firebase 에 아무것도 쓰지 않는다. window.__fastPick = 시험용 바로 끝내기.
   */
  let roOut = {}, roMode = 'st';   // roOut[sid 또는 'g:'+gid] = true 뺌 · false 일부러 넣음 · 없음 = 기본(출석이면 넣고 결석이면 뺌)
  function orderOpen() {
    const R = window.ROULETTE;
    if (!R) { toast('순서 뽑기를 불러오지 못했어요. 새로 고침 해 주세요.'); return; }
    if (document.querySelector('.roul')) return;
    const box = document.createElement('div'); box.className = 'roul noprint';
    box.innerHTML =
      '<div class="ro-stage"><div class="ro-view"><canvas aria-label="구슬 코스"></canvas><div class="ro-status" role="status"></div></div>' +
      '<div class="row wrap ro-bar"><button class="btn primary ro-go">🎡 출발!</button><button class="btn ro-mix">🔀 자리 섞기</button><button class="btn ro-fast" aria-pressed="false">2배속</button><button class="btn ghost ro-x">✕ 닫기</button></div></div>' +
      '<div class="ro-side">' +
      '<div class="card ro-res"><div class="row between wrap"><h3>🏁 도착 순서</h3><span class="row"><button class="btn sm ro-sum" disabled>요약 보기</button><button class="btn sm ro-copy" disabled>결과 복사</button></span></div>' +
      '<p class="small muted ro-empty">출발하면 도착한 순서대로 여기에 쌓여요.</p><ol class="ro-list"></ol></div>' +
      '<div class="card ro-entry"><div class="row between wrap"><h3>이름 <span class="chip ro-cnt"></span></h3><div class="seg sm ro-mode"><button data-m="st">학생</button><button data-m="grp">모둠 이름</button></div></div>' +
      '<div class="row between wrap"><span class="small muted ro-tip"></span><span class="row"><button class="btn sm ro-all">모두 넣기</button><button class="btn sm ro-none">모두 빼기</button></span></div>' +
      '<div class="ro-pick"></div>' +
      '<textarea class="ro-names" spellcheck="false" aria-label="이름"></textarea>' +
      '<p class="small muted">이름 칸을 직접 고쳐 써도 돼요(쉼표·줄바꿈, 80명까지).</p><p class="small warn-text ro-warn"></p></div>' +
      '</div>';
    document.body.appendChild(box);
    const q = (c) => box.querySelector(c), ta = q('.ro-names'), list = q('.ro-list'), go = q('.ro-go'), stat = q('.ro-status');
    let sumT = 0;
    const face = (m) => { const u = R.iconOf(m.i); return u ? '<img src="' + u + '" alt="">' : ''; };
    const text = () => game.order().map((m) => m.rank + '. ' + m.name).join('\n');
    const copy = () => navigator.clipboard.writeText(text()).then(() => toast('결과를 복사했어요!'), () => toast('복사가 막혔어요. 요약 창의 글을 길게 눌러 복사해 주세요.'));
    function summary() {
      const o = game.order(); if (!o.length) return;
      const m = T.modal('<h3>🎡 순서 뽑기 결과 <small class="muted">' + o.length + '명</small></h3>' +
        '<div class="ro-pod">' + [1, 0, 2].map((k) => (o[k] ? '<div class="p' + o[k].rank + '"><b>' + o[k].rank + '번째</b>' + face(o[k]) + '<span>' + esc(o[k].name) + '</span></div>' : '')).join('') + '</div>' +
        (o.length > 3 ? '<ol class="ro-sumlist">' + o.slice(3).map((x) => '<li><b>' + x.rank + '</b><span>' + esc(x.name) + '</span></li>').join('') + '</ol>' : '') +
        '<div class="row end wrap"><button class="btn" id="roCp">결과 복사</button><button class="btn" id="roAgain">다시 하기</button><button class="btn primary" data-close>닫기</button></div>', 'wide');
      m.querySelector('#roCp').onclick = copy;
      m.querySelector('#roAgain').onclick = () => { m.close(); setNames(); };
    }
    const game = R.createGame(q('canvas'), q('.ro-view'), {
      onStart: () => { if (window.SFX && SFX.pop) SFX.pop(); },
      onArrive: (m) => {
        const li = document.createElement('li'); if (m.rank <= 3) li.className = 'top';
        li.innerHTML = '<span class="no">' + m.rank + '</span>' + face(m) + '<span class="nm">' + esc(m.name) + '</span>';
        list.appendChild(li); stat.textContent = m.rank + ' / ' + game.count() + ' 도착';
        if (window.SFX && SFX.pop && !window.__fastPick) SFX.pop();
      },
      onDone: () => {
        stat.textContent = '다 도착했어요!'; go.textContent = '다시 하기'; ta.disabled = false; q('.ro-sum').disabled = false; q('.ro-copy').disabled = false;
        if (window.SFX && SFX.fanfare) SFX.fanfare();
        if (window.__fastPick) summary(); else sumT = setTimeout(summary, 1300);
      }
    });
    /** 이름 칸 글대로 구슬을 다시 놓는다(준비 상태로) */
    function setNames() {
      clearTimeout(sumT);
      const all = R.parseNames(ta.value), names = all.slice(0, 80);
      game.setNames(names);
      q('.ro-cnt').textContent = names.length + '명';
      q('.ro-warn').textContent = all.length > 80 ? '80명까지만 달릴 수 있어요. 뒤의 ' + (all.length - 80) + '명은 빠졌어요.' : '';
      list.innerHTML = ''; q('.ro-empty').classList.remove('hidden'); q('.ro-sum').disabled = true; q('.ro-copy').disabled = true;
      go.textContent = '🎡 출발!'; go.disabled = !names.length; ta.disabled = false;
      stat.textContent = names.length ? names.length + '명 준비 완료' : '이름을 적어 주세요';
    }
    /* ----- 🙅 뺄 사람 고르기 ----- */
    const groups = () => { const g = (T.grpFor ? T.grpFor(T.M) : {}) || {}; return Object.keys(g).map((k) => ({ gid: k, name: (g[k] && g[k].name) || k, m: (g[k] && g[k].members) || {} })).sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true })); };
    const presMap = () => { const p = {}; present().forEach((s) => (p[s.sid] = true)); return p; };
    const isOn = (key, dflt) => (roOut[key] === undefined ? dflt : !roOut[key]);
    /** 학생 보기의 줄들: 모둠마다 한 줄(모둠이 없는 학생은 따로 한 줄) */
    const rowsOf = () => {
      const sts = T.students(), gs = groups(), rows = gs.map((g) => ({ key: g.gid, name: g.name, sts: sts.filter((x) => g.m[x.sid]) })).filter((r) => r.sts.length);
      const rest = sts.filter((x) => !gs.some((g) => g.m[x.sid]));
      if (rest.length) rows.push({ key: '_', name: rows.length ? '모둠 없음' : '우리 반', sts: rest });
      return rows;
    };
    function pickDraw() {
      const pm = presMap(), pk = q('.ro-pick');
      box.querySelectorAll('.ro-mode [data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === roMode));
      q('.ro-tip').textContent = roMode === 'grp' ? '뺄 모둠을 눌러요' : '뺄 사람을 눌러요 · 모둠 이름을 누르면 통째로';
      pk.innerHTML = roMode === 'grp'
        ? '<div class="ro-grow"><div>' + groups().map((g) => '<button class="ro-chip' + (isOn('g:' + g.gid, true) ? ' on' : '') + '" data-gk="' + esc(g.gid) + '">' + esc(g.name) + '</button>').join('') + '</div></div>'
        : rowsOf().map((r) => '<div class="ro-grow"><button class="ro-gh" data-g="' + esc(r.key) + '" title="이 모둠을 통째로 넣기·빼기">' + esc(r.name) + '</button><div>' +
          r.sts.map((x) => '<button class="ro-chip' + (isOn(x.sid, !!pm[x.sid]) ? ' on' : '') + (pm[x.sid] ? '' : ' abs') + '" data-s="' + x.sid + '">' + esc(x.name) + (pm[x.sid] ? '' : ' 🤒') + '</button>').join('') + '</div></div>').join('');
    }
    /** 고른 대로 이름 칸을 채우고 구슬을 다시 놓는다 */
    function apply() {
      const pm = presMap();
      const names = roMode === 'grp' ? groups().filter((g) => isOn('g:' + g.gid, true)).map((g) => g.name) : T.students().filter((x) => isOn(x.sid, !!pm[x.sid])).map((x) => x.name);
      ta.value = names.join(', '); setNames(); pickDraw();
    }
    const busy = () => { if (game.mode() !== 'running') return false; toast('달리는 중에는 바꿀 수 없어요.'); return true; };
    q('.ro-pick').onclick = (e) => {
      const c = e.target.closest('button'); if (!c || busy()) return;
      const pm = presMap();
      if (c.dataset.s) roOut[c.dataset.s] = isOn(c.dataset.s, !!pm[c.dataset.s]);                 // 켜져 있었으면 뺌(true), 빠져 있었으면 넣음(false)
      else if (c.dataset.gk) roOut['g:' + c.dataset.gk] = isOn('g:' + c.dataset.gk, true);
      else if (c.dataset.g) {                                                                  // 모둠 통째로: 한 명이라도 들어 있으면 모두 빼고, 아니면 출석한 모둠원을 모두 넣는다
        const row = rowsOf().find((r) => r.key === c.dataset.g); if (!row) return;
        const any = row.sts.some((x) => isOn(x.sid, !!pm[x.sid]));
        row.sts.forEach((x) => { if (any) roOut[x.sid] = true; else if (pm[x.sid]) roOut[x.sid] = false; });
      }
      apply();
    };
    box.querySelectorAll('.ro-mode [data-m]').forEach((b) => (b.onclick = () => {
      if (busy()) return;
      if (b.dataset.m === 'grp' && !groups().length) { toast('이 달 모둠이 아직 없어요. 명단·모둠에서 먼저 만들어 주세요.'); return; }
      roMode = b.dataset.m; apply();
    }));
    q('.ro-all').onclick = () => { if (busy()) return; if (roMode === 'grp') groups().forEach((g) => delete roOut['g:' + g.gid]); else T.students().forEach((x) => delete roOut[x.sid]); apply(); };
    q('.ro-none').onclick = () => { if (busy()) return; if (roMode === 'grp') groups().forEach((g) => (roOut['g:' + g.gid] = true)); else T.students().forEach((x) => (roOut[x.sid] = true)); apply(); };
    q('.ro-mix').onclick = () => { if (busy()) return; setNames(); if (game.count()) toast('🔀 출발 자리를 섞었어요.'); };
    ta.oninput = setNames;
    go.onclick = () => {
      if (game.mode() !== 'ready') { setNames(); return; }
      if (!game.start()) return;
      go.textContent = '다시 준비'; ta.disabled = true; q('.ro-empty').classList.add('hidden'); stat.textContent = '0 / ' + game.count() + ' 도착';
      if (window.__fastPick) game.finishNow();
    };
    q('.ro-fast').onclick = (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; game.setSpeed(on ? 2 : 1); e.currentTarget.setAttribute('aria-pressed', on); e.currentTarget.classList.toggle('on', on); };
    q('.ro-sum').onclick = summary; q('.ro-copy').onclick = copy;
    q('.ro-x').onclick = () => { clearTimeout(sumT); game.destroy(); box.remove(); };
    if (roMode === 'grp' && !groups().length) roMode = 'st';
    apply();
  }
  function matchStart(pr) {
    const g = PORTAL.makeMatch(pr.map((s) => s.sid), mSize), at = T.FB.now(), w = {};
    g.forEach((x) => x.sids.forEach((s) => (w[s] = { w: x.w, at })));
    mShow = false;
    // 예전 판을 통째로 지우고 새로 쓴다(한 update 안에서 부모·자식을 같이 쓰면 안 되니 통째로)
    up({ 'portal/match': { at, size: mSize, n: pr.length }, 'portal/matchw': w }, '🤝 낱말을 나눠 줬어요. 학생 화면 🏠 오늘에 보여요.');
  }

  /* ================= 💬 채팅방 ================= */
  const rooms = () => Object.keys(D().chat || {}).map((k) => Object.assign({ rid: k }, D().chat[k])).sort((a, b) => (b.lastAt || b.at) - (a.lastAt || a.at));
  const memOf = (r) => Object.keys(r.m || {}).sort((a, b) => T.students().findIndex((s) => s.sid === a) - T.students().findIndex((s) => s.sid === b));
  const memNames = (r) => memOf(r).map((s) => esc(T.name(s))).join(', ');
  T.chatWait = () => rooms().filter((r) => r.st === 'wait').length;

  function chatSec(el) {
    const all = rooms(), wait = all.filter((r) => r.st === 'wait'), open = all.filter((r) => r.st === 'open'), closed = all.filter((r) => r.st === 'closed');
    const seen = (r) => store.get('tch_' + r.rid, 0);
    const li = (r) => '<li><div><b>' + esc(r.name) + '</b> <span class="chip">' + memOf(r).length + '명</span>' + (r.st === 'open' && r.lastAt > seen(r) ? ' <span class="chip warn">새 글</span>' : '') +
      ' <small class="muted">' + (r.by === 't' ? '선생님이 엶' : esc(T.name(r.by)) + ' 신청') + (r.lastAt ? ' · 마지막 글 ' + esc(PORTAL.chatTime(r.lastAt, today())) : '') + '</small><p class="small">' + memNames(r) + '</p></div><div class="row">' +
      (r.st === 'wait' ? '<button class="btn sm ok" data-cok="' + r.rid + '">✅ 승인</button><button class="btn sm" data-cmem="' + r.rid + '">멤버 고치기</button><button class="btn sm ghost" data-cno="' + r.rid + '">거절</button>'
        : '<button class="btn sm primary" data-cv="' + r.rid + '">👻 들여다보기</button><button class="btn sm" data-cmem="' + r.rid + '">멤버</button>' +
          (r.st === 'open' ? '<button class="btn sm" data-ccl="' + r.rid + '">닫기</button>' : '<button class="btn sm" data-cop="' + r.rid + '">다시 열기</button>') + '<button class="btn sm ghost" data-cx="' + r.rid + '">🗑</button>') + '</div></li>';
    el.innerHTML = '<div class="row between"><h3>💬 채팅방</h3><button class="btn sm primary" id="cAdd">＋ 방 만들기</button></div>' +
      '<p class="small muted">명단 학생끼리 실명으로 이야기하는 방이에요. 선생님은 멤버 목록에 보이지 않지만 모든 방을 언제나 볼 수 있고, 학생 화면에도 "선생님이 모든 대화를 볼 수 있어요"라고 적혀 있어요. 학생은 자기 글을 지우거나 고칠 수 없어요.</p>' +
      (wait.length ? '<h3>🙋 승인을 기다리는 방 ' + wait.length + '개</h3><ul class="pv-list">' + wait.map(li).join('') + '</ul>' : '') +
      (open.length ? '<h3>열린 방 ' + open.length + '개</h3><ul class="pv-list">' + open.map(li).join('') + '</ul>' : (wait.length ? '' : '<p class="muted small">아직 방이 없어요. [방 만들기]로 모둠·프로젝트 방을 열어 주세요. 학생도 🏫 우리 반 → 💬 채팅에서 방을 신청할 수 있어요.</p>')) +
      (closed.length ? '<details><summary class="small">닫은 방 ' + closed.length + '개 (기록은 남아 있어요)</summary><ul class="pv-list done">' + closed.map(li).join('') + '</ul></details>' : '');
    $('cAdd').onclick = () => roomEdit();
    const R = (rid) => Object.assign({ rid }, (D().chat || {})[rid]);
    const idx = (r, v) => { const o = {}; memOf(r).forEach((s) => (o['portal/chatIdx/' + s + '/' + r.rid] = v)); return o; };
    el.querySelectorAll('[data-cok]').forEach((b) => (b.onclick = () => { const r = R(b.dataset.cok); up(Object.assign({ ['portal/chat/' + r.rid + '/st']: 'open' }, idx(r, true)), '방을 열었어요.'); }));
    el.querySelectorAll('[data-cno]').forEach((b) => (b.onclick = async () => { const r = R(b.dataset.cno); if (await ask('"' + r.name + '" 방 신청을 거절할까요?', '거절')) up(Object.assign({ ['portal/chat/' + r.rid]: null }, idx(r, null)), '거절했어요.'); }));
    el.querySelectorAll('[data-ccl]').forEach((b) => (b.onclick = () => up({ ['portal/chat/' + b.dataset.ccl + '/st']: 'closed' }, '방을 닫았어요. 기록은 남아 있고 학생은 읽기만 할 수 있어요.')));
    el.querySelectorAll('[data-cop]').forEach((b) => (b.onclick = () => up({ ['portal/chat/' + b.dataset.cop + '/st']: 'open' }, '다시 열었어요.')));
    el.querySelectorAll('[data-cx]').forEach((b) => (b.onclick = async () => {
      const r = R(b.dataset.cx);
      if (!(await ask('"' + r.name + '" 방을 지울까요?\n대화 기록도 모두 지워져요. 남겨 두려면 [닫기]를 쓰세요.', '지우기', true))) return;
      // 글은 한 줄씩 지운다 — 규칙이 글 하나하나에만 쓰기를 허락해서, 방째로(chatmsg/{rid}) 지우면 '권한 없음'으로 통째로 실패했다(2026-12-11)
      const msgs = await T.FB.get('chatmsg/' + r.rid).catch(() => null), o = Object.assign({ ['portal/chat/' + r.rid]: null }, idx(r, null));
      Object.keys(msgs || {}).forEach((mid) => (o['chatmsg/' + r.rid + '/' + mid] = null));
      up(o, '지웠어요.');
    }));
    el.querySelectorAll('[data-cmem]').forEach((b) => (b.onclick = () => roomEdit(R(b.dataset.cmem))));
    el.querySelectorAll('[data-cv]').forEach((b) => (b.onclick = () => roomView(b.dataset.cv)));
  }
  /** 방 만들기 / 멤버 고치기 */
  function roomEdit(r) {
    const sel = r ? Object.assign({}, r.m) : {};
    const m = T.modal('<h3>' + (r ? '👥 "' + esc(r.name) + '" 방 고치기' : '＋ 채팅방 만들기') + '</h3>' +
      '<label class="field"><span>방 이름</span><input id="cName" maxlength="20" style="width:100%" value="' + esc(r ? r.name : '') + '" placeholder="예) 2모둠 역사신문"></label>' +
      '<div class="row between"><span class="small"><b>멤버</b> (2명 이상)</span><span class="row"><button class="btn sm ghost" id="cAll">모두</button><button class="btn sm ghost" id="cNone">모두 빼기</button></span></div>' + pickHtml(sel) +
      '<div class="row end" style="margin-top:12px"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="cSave">' + (r ? '저장' : '방 열기') + '</button></div>', 'wide');
    pickBind(m);
    const setAll = (v) => m.querySelectorAll('.mem-pick input').forEach((x) => { x.checked = v; x.parentNode.classList.toggle('on', v); });
    m.querySelector('#cAll').onclick = () => setAll(true); m.querySelector('#cNone').onclick = () => setAll(false);
    m.querySelector('#cSave').onclick = () => {
      const name = m.querySelector('#cName').value.trim().slice(0, 20), ids = picked(m);
      if (!name) { toast('방 이름을 써 주세요.'); return; }
      if (ids.length < 2) { toast('멤버를 두 명 이상 골라 주세요.'); return; }
      const rid = r ? r.rid : PORTAL.newId(), mm = {}, o = {}; ids.forEach((s) => (mm[s] = true));
      const live = !r || r.st !== 'wait';   // 승인 전 방은 신청한 학생에게만 보인다
      if (r) {
        o['portal/chat/' + rid + '/name'] = name; o['portal/chat/' + rid + '/m'] = mm;
        memOf(r).filter((s) => !mm[s]).forEach((s) => (o['portal/chatIdx/' + s + '/' + rid] = null));
        if (r.st === 'wait' && !mm[r.by]) { toast('신청한 학생(' + T.name(r.by) + ')은 뺄 수 없어요. 거절하려면 [거절]을 눌러 주세요.'); return; }
      } else o['portal/chat/' + rid] = { name, m: mm, st: 'open', by: 't', at: T.FB.now() };
      if (live) ids.forEach((s) => (o['portal/chatIdx/' + s + '/' + rid] = true));
      up(o, r ? '저장했어요.' : '💬 방을 열었어요.').then(() => m.close(), () => {});
    };
  }
  /** 👻 들여다보기: 그 방의 글을 실시간으로. 선생님으로 말하기·메시지 가리기 */
  function roomView(rid) {
    let off = null, msgs = {};
    const r0 = Object.assign({ rid }, (D().chat || {})[rid]);
    const m = modalX('<h3>👻 ' + esc(r0.name) + ' <small class="muted">' + memNames(r0) + '</small></h3>' +
      '<p class="small muted">학생들에게는 선생님이 멤버로 보이지 않아요. 아래 칸에 쓰면 "선생님"으로 글이 올라가요.</p>' +
      '<div class="chat-log t" id="cLog"><p class="muted small">불러오는 중…</p></div>' +
      '<div class="chat-in"><input id="cTxt" maxlength="300" placeholder="선생님으로 말하기 (선택)"><button class="btn primary" id="cSend">보내기</button></div>' +
      '<div class="row end" style="margin-top:8px"><button class="btn ghost" data-close>닫기</button></div>', 'wide', () => { if (off) off(); });
    const log = m.querySelector('#cLog');
    const draw = () => {
      const list = Object.keys(msgs).map((k) => Object.assign({ mid: k }, msgs[k])).sort((a, b) => a.at - b.at);
      store.set('tch_' + rid, T.FB.now());
      log.innerHTML = list.length ? list.map((x) => '<div class="msg' + (x.s === 't' ? ' tch' : '') + (x.hid ? ' hid' : '') + '"><b>' + esc(nm(x.s)) + '</b><p>' + PORTAL.linkify(x.t) + '</p><small>' + esc(PORTAL.chatTime(x.at, today())) + (x.hid ? ' · 가림' : '') +
        ' <button class="x" data-hid="' + x.mid + '">' + (x.hid ? '다시 보이기' : '가리기') + '</button></small></div>').join('') : '<p class="muted small">아직 글이 없어요.</p>';
      log.scrollTop = log.scrollHeight;
      log.querySelectorAll('[data-hid]').forEach((b) => (b.onclick = () => T.FB.update('chatmsg/' + rid + '/' + b.dataset.hid, { hid: msgs[b.dataset.hid].hid ? null : true }).catch(() => toast('바꾸지 못했어요. 보안 규칙을 새로 게시해 주세요.'))));
    };
    off = T.FB.on('chatmsg/' + rid, (v) => { msgs = v || {}; draw(); }, () => { log.innerHTML = '<p class="warn-text">⚠️ 대화를 읽지 못했어요. 설정 → 보안 규칙을 새로 게시해 주세요.</p>'; });
    const send = () => {
      const t = m.querySelector('#cTxt').value.trim().slice(0, 300); if (!t) return;
      const at = T.FB.now(); m.querySelector('#cTxt').value = '';
      T.FB.update('', { ['chatmsg/' + rid + '/' + PORTAL.newId()]: { s: 't', t, at }, ['portal/chat/' + rid + '/lastAt']: at }).catch(() => toast('보내지 못했어요.'));
    };
    m.querySelector('#cSend').onclick = send;
    m.querySelector('#cTxt').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) send(); };
  }

  /* ================= 📌 게시판 ================= */
  // 2026-12-16: 📌 공지(pin)는 맨 위에 펼친 카드(선생님이 ▲▼ 로 순서, 기본은 최신순), 나머지는 제목 줄 목록(누르면 펼침).
  // 글마다 [👀 읽음 n/m] → 누르면 읽은 학생(시각)·아직 안 읽은 학생. 읽음 = portal/nread/{sid}/{글} (학생 기기가 씀)
  const posts = () => { const o = PORTAL.noticeOrder(D().notice); return o.pins.concat(o.rest); };
  const linksOf = (p) => Object.keys(p.links || {}).sort().map((k) => p.links[k]).filter((l) => l && l.u);
  const filesOf = (p) => Object.keys(p.files || {}).sort().map((k) => Object.assign({ k }, p.files[k]));
  const tPostOpen = {}, rdOpen = {};   // 펼친 글·펼친 읽음 목록 (다시 그려도 그대로)
  /** 이 글을 읽은 학생 / 안 읽은 학생 (지금 반 학생만) */
  function readers(id) {
    const R = D().nread || {}, st = T.students();
    return { yes: st.filter((s) => (R[s.sid] || {})[id]).map((s) => ({ s, at: R[s.sid][id] })).sort((a, b) => a.at - b.at), no: st.filter((s) => !(R[s.sid] || {})[id]), n: st.length };
  }
  function readHtml(p) {
    const r = readers(p.id), open = !!rdOpen[p.id];
    const tm = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
    return '<div class="rd"><button class="rd-tog" data-rd="' + p.id + '">👀 읽음 <b>' + r.yes.length + '</b>/' + r.n + '명 ' + (open ? '▴' : '▾') + '</button>' +
      (open ? '<div class="rd-box"><div class="rd-y"><b>읽음 ' + r.yes.length + '</b> ' + (r.yes.map((x) => '<span>' + x.s.no + ' ' + esc(x.s.name) + ' <small>' + tm(x.at) + '</small></span>').join('') || '<small>아직 없어요</small>') + '</div>' +
        '<div class="rd-n"><b>아직 ' + r.no.length + '</b> ' + (r.no.map((s) => '<span>' + s.no + ' ' + esc(s.name) + '</span>').join('') || '<small>모두 읽었어요 🎉</small>') + '</div>' +
        '<small>공지는 학생이 게시판을 열면, 다른 글은 학생이 눌러 펼치면 읽음이에요.</small></div>' : '') + '</div>';
  }
  function tBody(p, ord) {
    return (p.text ? '<p>' + PORTAL.linkify(p.text) + '</p>' : '') +
      '<div class="att-row">' + linksOf(p).map((l) => '<a class="btn sm" target="_blank" rel="noopener" href="' + esc(l.u) + '">🔗 ' + esc(l.n || '링크') + '</a>').join('') +
      filesOf(p).map((f) => '<button class="btn sm" data-nf="' + p.id + '/' + f.k + '">' + (f.img ? '🖼️ ' : '📎 ') + esc(f.n) + ' <small>' + PORTAL.fileSize(f.size || 0) + '</small></button>').join('') + '</div>' +
      readHtml(p) + cmtHtml(p) +
      '<div class="t-act">' + (ord || '') + '<button class="btn sm" data-ne="' + p.id + '">고치기</button><button class="btn sm ghost" data-nx="' + p.id + '">🗑</button></div>';
  }
  /** 공지 순서 바꾸기: 지금 보이는 순서에서 한 칸 옮기고 모든 공지에 pord 0,1,2… 를 다시 매김 */
  function movePin(id, dir) {
    const ids = PORTAL.noticeOrder(D().notice).pins.map((p) => p.id), i = ids.indexOf(id), j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    const u = {}; ids.forEach((k, n) => (u['portal/notice/' + k + '/pord'] = n)); up(u);
  }

  function noticeSec(el) {
    const o = PORTAL.noticeOrder(D().notice), pins = o.pins, rest = o.rest;
    const hasOrd = pins.some((p) => typeof p.pord === 'number');
    const day = (p) => esc(PORTAL.shortDay(PORTAL.ymd(new Date(p.at))));
    const marks = (p) => (filesOf(p).length ? ' 📎' : '') + (linksOf(p).length ? ' 🔗' : '') + (Object.keys((D().ncmt || {})[p.id] || {}).length ? ' 💬' + Object.keys(D().ncmt[p.id]).length : '');
    el.innerHTML = '<div class="row between"><h3>📌 게시판</h3><button class="btn sm primary" id="nAdd">＋ 글쓰기</button></div>' +
      '<p class="small muted">선생님이 글을 올리는 게시판이에요. <b>📌 공지로 고정한 글</b>은 학생 화면 맨 위에 펼쳐 두고, 나머지는 제목 목록으로 보여요(누르면 펼침). 학생은 🏫 우리 반 → 📌 게시판에서 읽고 댓글을 달아요(실명). 링크 3개·파일 3개(한 개 ' + PORTAL.fileSize(PORTAL.FILE_MAX) + '까지)를 붙일 수 있어요.</p>' +
      (!pins.length && !rest.length ? '<p class="muted small">아직 글이 없어요.</p>' : '') +
      (pins.length ? '<div class="row between"><h4 class="post-sec">📌 공지 ' + pins.length + '개 <small class="muted">' + (hasOrd ? '· 선생님이 정한 순서' : '· 최신순') + '</small></h4>' + (hasOrd ? '<button class="btn sm ghost" id="pinReset">↺ 최신순으로</button>' : '') + '</div>' +
        '<ul class="post-list">' + pins.map((p, i) => '<li class="pin' + (PORTAL.live(p) ? '' : ' wait') + '"><div class="post-h"><b>📌 ' + esc(p.title) + '</b><small>' + (PORTAL.live(p) ? day(p) : '<span class="chip warn">' + PORTAL.waitLabel(p.pubAt) + '</span>') + '</small></div>' +
          tBody(p, pins.length > 1 ? '<span class="pin-ord"><button class="btn sm ghost" data-pm="' + p.id + '/-1"' + (i ? '' : ' disabled') + ' title="위로">▲</button><button class="btn sm ghost" data-pm="' + p.id + '/1"' + (i < pins.length - 1 ? '' : ' disabled') + ' title="아래로">▼</button></span>' : '') + '</li>').join('') + '</ul>' : '') +
      (rest.length ? '<h4 class="post-sec">게시판 ' + rest.length + '개</h4><ul class="post-list rows">' + rest.map((p) => {
        const r = readers(p.id), op = !!tPostOpen[p.id];
        return '<li class="row-post' + (op ? ' open' : '') + (PORTAL.live(p) ? '' : ' wait') + '"><button class="post-h post-tog" data-po="' + p.id + '"><b>' + esc(p.title) + '<span class="pm">' + marks(p) + '</span></b><small>' + (PORTAL.live(p) ? '👀 ' + r.yes.length + '/' + r.n + ' · ' + day(p) : '<span class="chip warn">' + PORTAL.waitLabel(p.pubAt) + '</span>') + ' ' + (op ? '▴' : '▾') + '</small></button>' + (op ? tBody(p) : '') + '</li>';
      }).join('') + '</ul>' : '');
    el.querySelectorAll('[data-po]').forEach((b) => (b.onclick = () => { tPostOpen[b.dataset.po] = !tPostOpen[b.dataset.po]; noticeSec(el); }));
    el.querySelectorAll('[data-rd]').forEach((b) => (b.onclick = () => { rdOpen[b.dataset.rd] = !rdOpen[b.dataset.rd]; noticeSec(el); }));
    el.querySelectorAll('[data-pm]').forEach((b) => (b.onclick = () => { const [id, d] = b.dataset.pm.split('/'); movePin(id, Number(d)); }));
    if ($('pinReset')) $('pinReset').onclick = () => { const u = {}; pins.forEach((p) => (u['portal/notice/' + p.id + '/pord'] = null)); up(u, '공지를 최신순으로 돌렸어요.'); };
    $('nAdd').onclick = () => noticeEdit();
    el.querySelectorAll('[data-ne]').forEach((b) => (b.onclick = () => noticeEdit(Object.assign({ id: b.dataset.ne }, D().notice[b.dataset.ne]))));
    el.querySelectorAll('[data-nx]').forEach((b) => (b.onclick = async () => { if (!(await ask('이 글을 지울까요? 붙인 파일과 댓글·읽음 기록도 함께 지워져요.', '지우기', true))) return;
      const id = b.dataset.nx, u = { ['portal/notice/' + id]: null, ['pfile/' + id]: null, ['portal/ncmt/' + id]: null }, R = D().nread || {};
      Object.keys(R).forEach((sid) => { if ((R[sid] || {})[id]) u['portal/nread/' + sid + '/' + id] = null; });
      up(u, '지웠어요.'); }));
    el.querySelectorAll('[data-nf]').forEach((b) => (b.onclick = () => { const [id, k] = b.dataset.nf.split('/'); T.fileOpen(id, k, ((D().notice[id] || {}).files || {})[k] || {}); }));
    // 💬 댓글: 가리기(학생에게는 '선생님이 가린 댓글' — 원문은 남음)·지우기·선생님 댓글
    el.querySelectorAll('[data-ch]').forEach((b) => (b.onclick = () => { const [id, cid] = b.dataset.ch.split('/'), c = ((D().ncmt || {})[id] || {})[cid]; if (c) up({ ['portal/ncmt/' + id + '/' + cid + '/hid']: c.hid ? null : true }); }));
    el.querySelectorAll('[data-cx2]').forEach((b) => (b.onclick = async () => {
      // 댓글을 지우면 거기 달린 답글도 함께(맨 위 댓글이 없는 답글만 남지 않게)
      const [id, cid] = b.dataset.cx2.split('/'), all = (D().ncmt || {})[id] || {}, kids = Object.keys(all).filter((k) => all[k] && all[k].r === cid);
      if (!(await ask(kids.length ? '이 댓글과 달린 답글 ' + kids.length + '개를 지울까요?' : '이 댓글을 지울까요?', '지우기', true))) return;
      const u = { ['portal/ncmt/' + id + '/' + cid]: null }; kids.forEach((k) => (u['portal/ncmt/' + id + '/' + k] = null)); up(u, '지웠어요.');
    }));
    el.querySelectorAll('[data-ctog]').forEach((b) => (b.onclick = () => { cOpen[b.dataset.ctog] = !cOpen[b.dataset.ctog]; noticeSec(el); }));
    const tWrite = (id, rid, to) => {
      const m = T.modal('<h3>' + (rid ? '↪ ' + esc(nm(to)) + '에게 답글' : '💬 선생님 댓글') + '</h3><textarea id="tcT" rows="3" maxlength="300" style="width:100%" placeholder="주소를 쓰면 누를 수 있는 링크가 돼요"></textarea><div class="row end" style="margin-top:10px"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="tcS">올리기</button></div>');
      m.querySelector('#tcS').onclick = () => { const t = m.querySelector('#tcT').value.trim().slice(0, 300); if (!t) return; const v = { s: 't', t, at: T.FB.now() }; if (rid) v.r = rid; cOpen[id] = true; up({ ['portal/ncmt/' + id + '/' + PORTAL.newId()]: v }); m.close(); };
    };
    el.querySelectorAll('[data-cw]').forEach((b) => (b.onclick = () => tWrite(b.dataset.cw)));
    el.querySelectorAll('[data-cr]').forEach((b) => (b.onclick = () => { const [id, rid, to] = b.dataset.cr.split('/'); tWrite(id, rid, to); }));
  }
  const cOpen = {};   // 펼쳐 둔 글의 댓글 (다시 그려도 그대로)
  /** 글 아래 댓글 (교사용: 가리기·지우기·답글). 학생 화면처럼 접어 두고 [💬 댓글 n개 보기]로 펼침 */
  function cmtHtml(p) {
    const all = (D().ncmt || {})[p.id] || {}, cs = PORTAL.cmtTree(all), n = cs.length, open = !!cOpen[p.id];
    const one = (c) => '<div class="cmt' + (c.re ? ' re' : '') + (c.s === 't' ? ' tch' : '') + (c.hid ? ' hid' : '') + '">' + (c.re ? '<i>↪</i>' : '') + '<b>' + esc(nm(c.s)) + '</b><span>' + PORTAL.linkify(c.t) + '</span><small>' + esc(PORTAL.chatTime(c.at, today())) + (c.hid ? ' · 가림' : '') +
      ' <button class="x" data-cr="' + p.id + '/' + c.root + '/' + c.s + '">답글</button><button class="x" data-ch="' + p.id + '/' + c.cid + '">' + (c.hid ? '다시 보이기' : '가리기') + '</button><button class="x" data-cx2="' + p.id + '/' + c.cid + '">지우기</button></small></div>';
    return '<div class="cmts">' + (p.cmt === false ? '<span class="chip">댓글 받지 않음</span>' : '') +
      (n ? '<button class="cmt-tog" data-ctog="' + p.id + '">💬 댓글 ' + n + '개 ' + (open ? '접기 ▴' : '보기 ▾') + '</button>' : '') +
      (open ? cs.map(one).join('') : '') + '<button class="btn sm ghost" data-cw="' + p.id + '">💬 선생님 댓글</button></div>';
  }
  /** 붙인 파일 열기: 사진은 창으로, 그 밖은 내려받기 (학생 화면도 같은 방식 — s-portal.js) */
  T.fileOpen = (id, k, meta) => T.FB.get('pfile/' + id + '/' + k).then((d) => {
    if (!d) { toast('파일을 찾지 못했어요.'); return; }
    if (meta.img) T.modal('<img class="att-img" src="' + d + '" alt=""><div class="row end"><button class="btn primary" data-close>닫기</button></div>', 'wide');
    else PORTAL.saveData(d, meta.n || '파일');
  }, () => toast('파일을 읽지 못했어요. 보안 규칙을 새로 게시해 주세요.'));

  function noticeEdit(p) {
    const ln = p ? linksOf(p) : [];
    let keep = p ? filesOf(p) : [], add = [];   // keep = 이미 올린 파일 중 남길 것, add = 새로 붙일 것 [{n,size,img,data}]
    const m = T.modal('<h3>' + (p ? '📌 글 고치기' : '📌 글쓰기') + '</h3>' +
      '<label class="field"><span>제목</span><input id="nT" maxlength="40" style="width:100%" value="' + esc(p ? p.title : '') + '"></label>' +
      '<label class="field"><span>내용</span><textarea id="nX" rows="5" maxlength="2000" style="width:100%">' + esc(p ? p.text || '' : '') + '</textarea></label>' +
      '<div class="field"><span>🔗 링크 (최대 3개)</span>' + [0, 1, 2].map((i) => '<div class="link-row"><input class="nLn" maxlength="14" placeholder="단추 이름" value="' + esc((ln[i] || {}).n || '') + '"><input class="nLu" maxlength="500" placeholder="https://…" value="' + esc((ln[i] || {}).u || '') + '"></div>').join('') + '</div>' +
      '<div class="field"><span>📎 파일 (최대 ' + PORTAL.FILE_N + '개 · 한 개 ' + PORTAL.fileSize(PORTAL.FILE_MAX) + '까지 · 사진은 저절로 줄여요)</span><div id="nFiles" class="att-row"></div><input type="file" id="nF" multiple></div>' +
      '<p class="small muted">큰 파일(영상·긴 PDF)은 구글 드라이브 등에 올리고 링크로 붙여 주세요.</p>' +
      PORTAL.schHtml(p && p.pubAt) +
      '<label class="chk"><input type="checkbox" id="nPin"' + (p && p.pin ? ' checked' : '') + '> 📌 공지로 고정 (학생 화면 맨 위에 펼쳐 둠)</label>' +
      '<label class="chk"><input type="checkbox" id="nCmt"' + (p && p.cmt === false ? '' : ' checked') + '> 💬 학생 댓글 받기 (실명 · 학생은 자기 댓글을 고치거나 지울 수 없어요)</label>' +
      '<div class="row end" style="margin-top:12px"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="nS">' + (p ? '저장' : '올리기') + '</button></div>', 'wide');
    const drawF = () => {
      m.querySelector('#nFiles').innerHTML = keep.map((f, i) => '<span class="chip">' + (f.img ? '🖼️ ' : '📎 ') + esc(f.n) + ' <button class="x" data-fk="' + i + '">✕</button></span>').join('') +
        add.map((f, i) => '<span class="chip pri">' + (f.img ? '🖼️ ' : '📎 ') + esc(f.n) + ' <small>' + PORTAL.fileSize(f.size) + '</small> <button class="x" data-fa="' + i + '">✕</button></span>').join('');
      m.querySelectorAll('[data-fk]').forEach((b) => (b.onclick = () => { keep.splice(Number(b.dataset.fk), 1); drawF(); }));
      m.querySelectorAll('[data-fa]').forEach((b) => (b.onclick = () => { add.splice(Number(b.dataset.fa), 1); drawF(); }));
    };
    drawF(); PORTAL.schBind(m);
    const readData = (file) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = () => rej(new Error('읽지 못했어요')); fr.readAsDataURL(file); });
    m.querySelector('#nF').onchange = async (e) => {
      for (const f of [...e.target.files]) {
        if (keep.length + add.length >= PORTAL.FILE_N) { toast('파일은 ' + PORTAL.FILE_N + '개까지 붙일 수 있어요.'); break; }
        try {
          if (/^image\//.test(f.type) && f.type !== 'image/gif') { const d = await shrinkImage(f, 1280, 0.8); add.push({ n: f.name.slice(0, 60), size: Math.round(d.length * 0.75), img: true, data: d }); }
          else if (f.size > PORTAL.FILE_MAX) toast('"' + f.name + '" 은(는) ' + PORTAL.fileSize(f.size) + '라서 못 붙여요. ' + PORTAL.fileSize(PORTAL.FILE_MAX) + '까지예요 — 드라이브에 올리고 링크로 붙여 주세요.');
          else add.push({ n: f.name.slice(0, 60), size: f.size, data: await readData(f) });
        } catch (err) { toast('"' + f.name + '" 을(를) 읽지 못했어요.'); }
      }
      e.target.value = ''; drawF();
    };
    m.querySelector('#nS').onclick = async () => {
      const title = m.querySelector('#nT').value.trim().slice(0, 40), text = m.querySelector('#nX').value.trim().slice(0, 2000);
      if (!title) { toast('제목을 써 주세요.'); return; }
      const names = [...m.querySelectorAll('.nLn')].map((x) => x.value.trim()), urls = [...m.querySelectorAll('.nLu')].map((x) => x.value.trim());
      const links = {}; let bad = '';
      urls.forEach((u, i) => { if (!u) return; const c = PORTAL.cleanUrl(u); if (!c) { bad = u; return; } links['l' + (Object.keys(links).length + 1)] = { n: names[i].slice(0, 14) || '링크', u: c }; });
      if (bad) { toast('주소를 확인해 주세요: ' + bad.slice(0, 30)); return; }
      const sch = PORTAL.schRead(m); if (sch.err) { toast(sch.err); return; }
      const id = p ? p.id : PORTAL.newId(), btn = m.querySelector('#nS'); btn.disabled = true; btn.textContent = '올리는 중…';
      // 파일 칸(f1~f3): 남긴 파일은 제 칸 그대로, 새 파일은 빈 칸에. 뺀 파일은 지운다
      const files = {}, o = {}; keep.forEach((f) => (files[f.k] = { n: f.n, size: f.size || 0 }, f.img && (files[f.k].img = true)));
      const free = ['f1', 'f2', 'f3'].filter((k) => !files[k]);
      try {
        for (const f of add) { const k = free.shift(); await T.FB.set('pfile/' + id + '/' + k, f.data); files[k] = { n: f.n, size: f.size }; if (f.img) files[k].img = true; }   // 큰 글자라 하나씩 따로 올린다
        (p ? filesOf(p) : []).filter((f) => !files[f.k]).forEach((f) => (o['pfile/' + id + '/' + f.k] = null));
        const v = { title, at: p ? p.at : T.FB.now() }; if (text) v.text = text; if (Object.keys(links).length) v.links = links; if (Object.keys(files).length) v.files = files; if (m.querySelector('#nPin').checked) { v.pin = true; if (p && p.pin && typeof p.pord === 'number') v.pord = p.pord; } if (!m.querySelector('#nCmt').checked) v.cmt = false;
        if (p) v.edAt = T.FB.now();
        // ⏰ 예약: pubAt 전에는 학생 화면에 없다. 글 시각(at)도 게시 시각으로 → 게시되는 순간 '새 글'로 맨 위에
        if (sch.at) { v.pubAt = sch.at; v.at = sch.at; } else if (p && p.pubAt && p.pubAt > Date.now()) v.at = T.FB.now();   // 예약을 끄면 지금 올린 글로
        o['portal/notice/' + id] = v;
        await T.upd('', o, sch.at ? PORTAL.waitLabel(sch.at).replace('게시 예정', '에 학생에게 보여요') : p ? '저장했어요.' : '📌 글을 올렸어요.'); m.close();
      } catch (err) { btn.disabled = false; btn.textContent = p ? '저장' : '올리기'; toast('올리지 못했어요. 보안 규칙을 새로 게시했는지 확인해 주세요.'); }
    };
  }

  /* ================= 🎁 마니또 (2026-12-15) =================
   * 한 바퀴 원(A→B→C→…→A)으로 뽑는다 — 서로가 서로의 마니또가 되지 않고, 한 명이 빠져도 앞뒤만 이으면 된다(PORTAL.makeMani).
   *   준비: 공개 날짜 · 🙅 참여 제외 · 🚫 짝 금지(양쪽 다) · 📝 오늘의 미션 목록 → portal/manix (선생님만)
   *   진행(st on): 학생 기기에 '내가 몰래 챙길 친구'(portal/maniw/{sid} — 자기 것만 읽힘) → 활동 기록·사진·비밀 쪽지
   *   🔍 추리(st guess): 학생이 '내 마니또는 누구일까?'를 고름(maniguess)
   *   🎉 공개(st open): 세리머니(원을 따라 한 명씩) → mani/res {받은 친구: 마니또} 를 올리면 학생 화면에도 공개 + 내 마니또가 해 준 일 타임라인
   * 짝은 교실 TV 에 비칠 수 있어 기본으로 가려 둔다([👀 선생님만 보기]).
   */
  let maniShow = false;
  const MX = () => D().manix || {};
  const defRev = () => { const t = today(), y = Number(t.slice(0, 4)); return t <= y + '-12-24' ? y + '-12-24' : (y + 1) + '-12-24'; };
  const maniOrder = () => { const w = D().maniw || {}, first = T.students(true).map((s) => s.sid).find((s) => w[s]); return PORTAL.maniChain(w, first); };
  const logsOf = (sid) => Object.keys((D().manilog || {})[sid] || {}).map((k) => Object.assign({ id: k }, D().manilog[sid][k])).sort((a, b) => a.at - b.at);
  const maniStat = { on: ['ok', '진행 중'], guess: ['warn', '🔍 추리 중'], open: ['pri', '🎉 공개함'] };
  T.maniInfo = () => { const M = D().mani; return M && M.at ? (maniStat[M.st] || maniStat.on)[1] + ' · 공개 ' + PORTAL.shortDay(M.rev || defRev()) : '한 바퀴 원으로 뽑아요'; };

  function maniSec(el) {
    const M = D().mani, X = MX();
    if (!M || !M.at) return maniSetup(el, X);
    const w = D().maniw || {}, parts = T.students(true).filter((s) => w[s.sid]), ch = maniOrder(), st = M.st || 'on';
    const G = D().maniguess || {}, res = M.res || {}, gone = parts.filter((s) => s.active === false);
    const mis = PORTAL.maniMission(PORTAL.maniMissions(M.miss), PORTAL.ymd(new Date(M.at)), today());
    const cnt = (sid) => { const L = logsOf(sid); return { act: L.filter((x) => x.k !== 'note').length, note: L.filter((x) => x.k === 'note').length, img: L.filter((x) => x.img).length, last: L.length ? L[L.length - 1].at : 0 }; };
    const none = parts.filter((s) => s.active !== false && !logsOf(s.sid).length);
    const guessN = parts.filter((s) => G[s.sid]).length, right = parts.filter((s) => G[s.sid] && G[s.sid] === PORTAL.maniGiverOf(w, s.sid));
    const dd = PORTAL.dday(M.rev || defRev(), today());
    el.innerHTML = '<div class="row between"><h3>🎁 마니또 <span class="chip ' + (maniStat[st] || maniStat.on)[0] + '">' + (maniStat[st] || maniStat.on)[1] + '</span></h3><small class="muted">' + parts.length + '명 · 공개 ' + esc(PORTAL.shortDay(M.rev || defRev())) + (dd && st !== 'open' ? ' (' + dd + ')' : '') + '</small></div>' +
      (st !== 'open' ? '<p class="mani-mis"><b>📝 오늘의 미션</b> ' + esc(mis) + '</p>' : '') +
      (!ch.ok ? '<p class="small warn-text">⚠️ 원이 이어지지 않았어요. [모두 지우기] 뒤 다시 뽑아 주세요.</p>' : '') +
      (gone.length ? '<p class="small warn-text">⚠️ 전학 처리된 학생이 원에 있어요: ' + gone.map((s) => esc(s.name) + ' <button class="btn sm" data-mdrop="' + s.sid + '">원에서 빼기</button>').join(' ') + '</p>' : '') +
      '<div class="row wrap tool-row">' +
      (st === 'on' ? '<button class="btn warn" id="mnGuess">🔍 추리 시작</button>' : '') +
      (st === 'guess' ? '<button class="btn ghost" id="mnBack">추리 멈추기</button>' : '') +
      '<button class="btn ok" id="mnCer">🎉 ' + (st === 'open' ? '세리머니 다시 보기' : '공개 세리머니') + '</button>' +
      (st !== 'open' ? '<button class="btn" id="mnShow">' + (maniShow ? '🙈 가리기' : '👀 선생님만 보기') + '</button><button class="btn" id="mnMis">📝 미션 고치기</button>' : '') +
      (st === 'open' && right.length && !M.gb ? '<button class="btn primary" id="mnGb">💰 추리 성공 ' + right.length + '명 +2씩</button>' : '') +
      (st === 'on' && !Object.keys(D().manilog || {}).length ? '<button class="btn ghost" id="mnRe">다시 뽑기</button>' : '') +
      '<button class="btn ghost" id="mnEnd">모두 지우기</button></div>' +
      (st === 'guess' || (st === 'open' && guessN) ? '<p class="small">🔍 추리한 학생 ' + guessN + ' / ' + parts.length + '명' + (st === 'open' ? ' · 맞힌 학생 ' + right.length + '명' + (M.gb ? ' (💰 MKL 줌)' : '') : ' · 정답은 공개할 때 알려 줘요') + '</p>' : '') +
      (none.length && st !== 'open' ? '<p class="small muted">아직 기록이 없는 학생: ' + none.map((s) => esc(s.name)).join(', ') + '</p>' : '') +
      '<div class="mani-tbl">' + parts.map((s) => {
        const c = cnt(s.sid), to = w[s.sid].to, gs = G[s.sid];
        return '<button class="mani-row' + (s.active === false ? ' gone' : '') + '" data-mv="' + s.sid + '"><b>' + s.no + ' ' + esc(s.name) + '</b>' +
          (maniShow || st === 'open' ? '<span class="to">→ ' + esc(T.name(to)) + '</span>' : '<span class="to muted">→ 🤫</span>') +
          '<small>✏️ ' + c.act + ' · 💌 ' + c.note + (c.img ? ' · 📷 ' + c.img : '') + (c.last ? ' · ' + esc(PORTAL.shortDay(PORTAL.ymd(new Date(c.last)))) : '') + '</small>' +
          (st === 'open' && gs ? '<small>' + (gs === PORTAL.maniGiverOf(w, s.sid) ? '🎯 추리 성공' : '🔍 ' + esc(T.name(gs)) + '라고 추리') + '</small>' : '') + '</button>';
      }).join('') + '</div>' +
      '<p class="small muted">줄을 누르면 그 학생의 활동 기록(사진·쪽지)을 봐요. 학생은 기록을 남기면 하루 한 번 🏫 학급 생활 MKL +1 을 받아요.</p>';
    const go = (o, msg) => up(o, msg);
    if ($('mnGuess')) $('mnGuess').onclick = async () => { if (await ask('추리를 시작할까요?\n학생 화면에 "내 마니또는 누구일까?"가 열려요. 활동 기록·쪽지는 계속할 수 있어요.', '추리 시작')) go({ 'portal/mani/st': 'guess' }, '🔍 추리를 열었어요.'); };
    if ($('mnBack')) $('mnBack').onclick = () => go({ 'portal/mani/st': 'on' }, '추리를 멈췄어요. 고른 답은 남아 있어요.');
    $('mnCer').onclick = maniCeremony;
    if ($('mnShow')) $('mnShow').onclick = () => { maniShow = !maniShow; T.render(); };
    if ($('mnMis')) $('mnMis').onclick = maniMisEdit;
    if ($('mnGb')) $('mnGb').onclick = async () => {
      if (!(await ask('내 마니또를 맞힌 ' + right.length + '명에게 MKL +2씩 줄까요?\n' + right.map((s) => s.name).join(', '), '주기'))) return;
      const now = T.FB.now(), o = { 'portal/mani/gb': true };
      right.forEach((s) => (o['bank/ledger/' + s.sid + '/' + BANK.newId()] = { app: 'teacher', amt: 2, why: '🎁 내 마니또를 맞혔어요', at: now, day: BANK.dayOf(new Date(now)), dn: BANK.dayNo(now), ref: 'mani:guess' }));
      go(o, '💰 MKL 을 줬어요.');
    };
    if ($('mnRe')) $('mnRe').onclick = async () => { if (await ask('다시 뽑을까요? 학생들의 짝이 모두 바뀌어요.', '다시 뽑기')) go({ 'portal/mani': null, 'portal/maniw': null, 'portal/maniin': null, 'portal/maniguess': null }, '처음으로 돌아왔어요. 조건을 확인하고 다시 뽑아 주세요.'); };
    $('mnEnd').onclick = async () => {
      if (!(await ask('마니또를 모두 지울까요?\n짝·활동 기록·사진·쪽지·추리가 모두 사라져요. (참여 제외·금지 짝·미션 목록은 남아요)', '모두 지우기', true))) return;
      maniShow = false;
      go({ 'portal/mani': null, 'portal/maniw': null, 'portal/manilog': null, 'portal/maniin': null, 'portal/maniguess': null, maniImg: null }, '지웠어요.');
    };
    el.querySelectorAll('[data-mdrop]').forEach((b) => (b.onclick = async () => {
      const sid = b.dataset.mdrop, o = PORTAL.maniDrop(D().maniw, sid, T.FB.now());
      if (!o) { toast('원에 남는 학생이 3명보다 적어져서 뺄 수 없어요.'); return; }
      const g = PORTAL.maniGiverOf(D().maniw, sid);
      o['portal/mani/who/' + sid] = null; o['portal/mani/n'] = Object.keys(D().maniw || {}).length - 1;
      if (await ask(T.name(sid) + ' 학생을 원에서 뺄까요?\n' + T.name(g) + ' 학생이 이제 ' + T.name(o['portal/maniw/' + g].to) + ' 학생을 챙겨요. (다른 학생 짝은 그대로)', '빼기')) go(o, '원에서 뺐어요.');
    }));
    el.querySelectorAll('[data-mv]').forEach((b) => (b.onclick = () => maniView(b.dataset.mv)));
  }

  /** 규칙 확인: 새 규칙(2026-12-15)에만 maniImg 가 있다 — 옛 규칙이면 학생이 짝을 못 읽으므로 뽑기 전에 알린다 (한 번만 물어봄) */
  let maniRule = null;
  const maniRuleCheck = () => { if (maniRule !== null) return; maniRule = 'wait'; T.FB.get('maniImg/_check').then(() => { maniRule = true; }, () => { maniRule = false; }).then(() => T.render()); };
  /** 뽑기 전: 공개 날짜 · 참여 제외 · 금지 짝 · 미션 → [🎁 마니또 뽑기] */
  function maniSetup(el, X) {
    maniRuleCheck();
    const st = T.students(), out = X.out || {}, inS = st.filter((s) => !out[s.sid]);
    const bans = Object.keys(X.ban || {}).map((k) => ({ k, p: String(X.ban[k]).split('|') })).filter((b) => b.p[0] && b.p[1]);
    const opt = '<option value="">학생</option>' + st.map((s) => '<option value="' + s.sid + '">' + s.no + ' ' + esc(s.name) + '</option>').join('');
    el.innerHTML = '<h3>🎁 마니또 뽑기 <small class="muted">한 바퀴 원으로 — 서로가 서로의 마니또가 되지 않아요</small></h3>' +
      (maniRule === false ? '<p class="warn-text small">🔐 마니또를 쓰려면 먼저 ⚙️ 설정 → 🔐 보안 규칙 [📋 규칙 복사] → Firebase 에 새로 게시해 주세요. (지금 규칙으로는 학생이 자기 짝을 못 봐요)</p>' : '') +
      '<p class="small muted">뽑으면 학생 기기 🏫 우리 반 → 🎁 마니또에 "내가 몰래 챙길 친구"가 떠요. 남의 짝은 볼 수 없어요. 매일 미션을 하고 기록(사진)·비밀 쪽지를 남기고, 공개 날 세리머니로 원을 따라 한 명씩 밝혀요.</p>' +
      '<label class="field"><span>📅 공개 날짜</span><input type="date" id="mnRev" value="' + esc(X.rev || defRev()) + '"></label>' +
      '<div class="row between"><span class="small"><b>🙅 참여할 학생</b> ' + inS.length + '명 (누르면 빠져요 — 오래 결석하는 학생 등)</span></div>' +
      '<div class="mem-pick" id="mnIn">' + st.map((s) => '<label class="' + (out[s.sid] ? '' : 'on') + '"><input type="checkbox" value="' + s.sid + '"' + (out[s.sid] ? '' : ' checked') + '><span>' + s.no + ' ' + esc(s.name) + '</span></label>').join('') + '</div>' +
      '<div class="field"><span>🚫 짝 금지 (서로 상대를 뽑지 않아요)</span><div class="att-row">' + (bans.length ? bans.map((b) => '<span class="chip">' + esc(T.name(b.p[0])) + ' ✕ ' + esc(T.name(b.p[1])) + ' <button class="x" data-mbx="' + b.k + '">✕</button></span>').join('') : '<span class="small muted">없음</span>') + '</div>' +
      '<div class="row wrap tool-row"><select id="mnB1">' + opt + '</select><span>✕</span><select id="mnB2">' + opt + '</select><button class="btn sm" id="mnBAdd">＋ 금지 짝</button></div></div>' +
      '<div class="row wrap tool-row"><button class="btn sm ghost" id="mnMis">📝 오늘의 미션 목록 (' + PORTAL.maniMissions(X.miss).length + '개)</button></div>' +
      '<div class="row wrap tool-row"><button class="btn primary" id="mnGo"' + (inS.length < 3 ? ' disabled' : '') + '>🎁 마니또 뽑기</button>' + (inS.length < 3 ? '<span class="small warn-text">3명 이상이어야 해요.</span>' : '') + '</div>';
    $('mnRev').onchange = (e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) up({ 'portal/manix/rev': e.target.value }); };
    el.querySelectorAll('#mnIn input').forEach((x) => (x.onchange = () => { x.parentNode.classList.toggle('on', x.checked); up({ ['portal/manix/out/' + x.value]: x.checked ? null : true }); }));
    el.querySelectorAll('[data-mbx]').forEach((b) => (b.onclick = () => up({ ['portal/manix/ban/' + b.dataset.mbx]: null })));
    $('mnBAdd').onclick = () => {
      const a = $('mnB1').value, b = $('mnB2').value;
      if (!a || !b || a === b) { toast('서로 다른 두 학생을 골라 주세요.'); return; }
      if (bans.some((x) => (x.p[0] === a && x.p[1] === b) || (x.p[0] === b && x.p[1] === a))) { toast('이미 있는 금지 짝이에요.'); return; }
      up({ ['portal/manix/ban/' + PORTAL.newId()]: a + '|' + b });
    };
    $('mnMis').onclick = maniMisEdit;
    $('mnGo').onclick = async () => {
      const ids = inS.map((s) => s.sid), order = PORTAL.makeMani(ids, X.ban);
      if (!order) { toast('조건이 너무 많아서 원을 만들 수 없어요. 금지 짝을 줄여 주세요.'); return; }
      const rev = /^\d{4}-\d{2}-\d{2}$/.test($('mnRev').value) ? $('mnRev').value : defRev();
      if (!(await ask(ids.length + '명으로 마니또를 뽑을까요?\n공개 날짜: ' + PORTAL.dayLabel(rev) + '\n뽑은 뒤에는 학생 기기에 바로 떠요.', '뽑기'))) return;
      const at = T.FB.now(), v = { at, st: 'on', rev, n: ids.length, who: {} };
      ids.forEach((x) => (v.who[x] = true));   // 누가 참여하는지만(짝은 아님) — 학생 추리 목록용
      if (X.miss) v.miss = X.miss;
      maniShow = false;
      up({ 'portal/mani': v, 'portal/maniw': PORTAL.maniPairs(order, at), 'portal/maniin': null, 'portal/maniguess': null }, '🎁 마니또를 뽑았어요! 학생 화면에 "내가 몰래 챙길 친구"가 떠요.');
    };
  }

  /** 📝 오늘의 미션 목록 고치기 (한 줄에 하나, 비우면 기본 목록) — 시작한 날부터 하루에 하나씩 차례로 */
  function maniMisEdit() {
    const X = MX(), M = D().mani;
    const cur = (M && M.at ? M.miss : X.miss) || PORTAL.MANI_MISSIONS.join('\n');
    const m = T.modal('<h3>📝 오늘의 미션 목록</h3><p class="small muted">한 줄에 하나씩. 시작한 날부터 하루에 하나씩 차례로 나와요(끝까지 가면 처음부터). 비우면 기본 목록.</p>' +
      '<textarea id="mmT" rows="12" style="width:100%">' + esc(cur) + '</textarea>' +
      '<div class="row end" style="margin-top:10px"><button class="btn ghost" id="mmDef">기본 목록으로</button><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="mmS">저장</button></div>', 'wide');
    m.querySelector('#mmDef').onclick = () => { m.querySelector('#mmT').value = PORTAL.MANI_MISSIONS.join('\n'); };
    m.querySelector('#mmS').onclick = () => {
      const l = m.querySelector('#mmT').value.split('\n').map((x) => x.trim().slice(0, 60)).filter(Boolean).slice(0, 60), t = l.join('\n');
      const v = l.length && t !== PORTAL.MANI_MISSIONS.join('\n') ? t : null, o = { 'portal/manix/miss': v };
      if (D().mani && D().mani.at) o['portal/mani/miss'] = v;
      up(o, '저장했어요.').then(() => m.close(), () => {});
    };
  }

  /** 한 학생의 활동 기록 보기 (사진은 누를 때 불러옴, 알맞지 않은 기록은 지우기) */
  function maniView(sid) {
    const w = D().maniw || {}, to = (w[sid] || {}).to, inN = Object.keys((D().maniin || {})[sid] || {}).length;
    const m = T.modal('<h3>🎁 ' + esc(T.name(sid)) + '의 마니또 활동</h3><p class="small">몰래 챙기는 친구: <b>' + esc(T.name(to)) + '</b> · 이 학생이 받은 비밀 쪽지 ' + inN + '통</p><div id="mvL"></div><div class="row end" style="margin-top:10px"><button class="btn primary" data-close>닫기</button></div>', 'wide');
    const draw = () => {
      const L = logsOf(sid);
      m.querySelector('#mvL').innerHTML = L.length ? '<ul class="mani-log">' + L.map((x) => '<li' + (x.k === 'note' ? ' class="note"' : '') + '><small>' + esc(PORTAL.chatTime(x.at, today())) + (x.k === 'note' ? ' · 💌 비밀 쪽지' : '') + (x.ms ? ' · 📝 ' + esc(x.ms) : '') + '</small><p>' + esc(x.t) + '</p>' +
        '<div class="row">' + (x.img ? '<button class="btn sm" data-mi="' + x.id + '">📷 사진 보기</button>' : '') + '<button class="btn sm ghost" data-mx="' + x.id + '">🗑</button></div><div class="mi" id="mi_' + x.id + '"></div></li>').join('') + '</ul>' : '<p class="muted small">아직 기록이 없어요.</p>';
      m.querySelectorAll('[data-mi]').forEach((b) => (b.onclick = () => T.FB.get('maniImg/' + sid + '/' + b.dataset.mi).then((d) => { m.querySelector('#mi_' + b.dataset.mi).innerHTML = d ? '<img class="att-img" src="' + d + '" alt="">' : '<p class="small muted">사진을 찾지 못했어요.</p>'; b.remove(); }, () => toast('사진을 읽지 못했어요. 보안 규칙을 새로 게시해 주세요.'))));
      m.querySelectorAll('[data-mx]').forEach((b) => (b.onclick = async () => { if (await ask('이 기록을 지울까요? (사진도 함께)', '지우기', true)) up({ ['portal/manilog/' + sid + '/' + b.dataset.mx]: null, ['maniImg/' + sid + '/' + b.dataset.mx]: null }, '지웠어요.').then(draw, () => {}); }));
    };
    draw();
  }

  /** 🎉 공개 세리머니: 원을 따라 한 명씩 — "철수의 마니또는…?" → 두구두구 → 마니또 이름(추리가 맞았는지·해 준 일 수) → "그럼 영희의 마니또는?" */
  function maniCeremony() {
    const M = D().mani || {}, w = D().maniw || {}, ch = maniOrder();
    if (!ch.order.length) return;
    // 받은 친구 차례: 첫 학생 → 그 학생의 마니또 → 그 마니또의 마니또 … (원을 거꾸로 돈다 — 방금 밝혀진 마니또가 다음 주인공)
    const rec = [ch.order[0]]; for (let i = ch.order.length - 1; i > 0; i--) rec.push(ch.order[i]);
    const G = D().maniguess || {};
    let i = 0, shown = false, tm = 0;
    const m = T.modal('<div class="mani-cer" id="mcS"></div>', 'wide mani-cer-m', () => clearInterval(tm));
    const S = m.querySelector('#mcS');
    const draw = () => {
      if (i >= rec.length) {
        S.innerHTML = '<p class="muted">우리 반 마니또 원</p><div class="mani-ring">' + ch.order.concat(ch.order[0]).map((s) => '<b>' + esc(T.name(s)) + '</b>').join('<i>→</i>') + '</div>' +
          '<p>' + rec.length + '명이 서로를 몰래 챙겼어요. 고마운 마음을 전해 볼까요? 🎄</p>' +
          '<div class="row center">' + ((D().mani || {}).st === 'open' ? '<span class="chip ok">학생 화면에도 공개됨</span>' : '<button class="btn ok" id="mcPub">📣 학생 화면에도 공개</button>') + '<button class="btn primary" data-close>닫기</button></div>';
        if (m.querySelector('#mcPub')) m.querySelector('#mcPub').onclick = () => {
          const res = {}; Object.keys(w).forEach((g) => { if (w[g] && w[g].to) res[w[g].to] = g; });
          up({ 'portal/mani/st': 'open', 'portal/mani/res': res, 'portal/mani/openAt': T.FB.now() }, '🎉 학생 화면에도 공개했어요. 학생은 "내 마니또가 해 준 일"을 볼 수 있어요.').then(draw, () => {});
        };
        if (window.SFX && SFX.fanfare) SFX.fanfare();
        return;
      }
      const r = rec[i], g = PORTAL.maniGiverOf(w, r), gs = G[r], acts = logsOf(g).filter((x) => x.k !== 'note').length, notes = logsOf(g).filter((x) => x.k === 'note').length;
      S.innerHTML = '<p class="muted">' + (i + 1) + ' / ' + rec.length + '</p><h2 class="jua">🎁 <b>' + esc(T.name(r)) + '</b>의 마니또는…?</h2>' +
        (gs ? '<p class="small">' + esc(T.name(r)) + '의 추리: <b>' + esc(T.name(gs)) + '</b></p>' : '') +
        '<div class="pick-roll" id="mcR">' + (shown ? '<b class="fin">' + esc(T.name(g)) + '</b>' : '<b>?</b>') + '</div>' +
        (shown ? (gs ? '<p class="mani-hit">' + (gs === g ? '🎯 추리 성공!' : '아쉬워요! 정답은 ' + esc(T.name(g))) + '</p>' : '') + '<p class="small">' + esc(T.name(g)) + '이(가) 몰래 한 일 ' + acts + '가지' + (notes ? ' · 비밀 쪽지 ' + notes + '통' : '') + '</p>' : '') +
        '<div class="row center">' + (shown ? '<button class="btn primary" id="mcN">' + (i + 1 < rec.length ? '▶ 그럼 ' + esc(T.name(g)) + '의 마니또는?' : '▶ 마무리') + '</button>' : '<button class="btn ok" id="mcGo">🥁 두구두구 공개!</button>') + '<button class="btn ghost" data-close>닫기</button></div>';
      if (m.querySelector('#mcN')) m.querySelector('#mcN').onclick = () => { i++; shown = false; draw(); };
      if (m.querySelector('#mcGo')) m.querySelector('#mcGo').onclick = () => {
        const roll = m.querySelector('#mcR'), pool = ch.order.filter((s) => s !== r); let n = 0;
        m.querySelector('#mcGo').disabled = true;
        tm = setInterval(() => {
          n++;
          if (n >= 16 || window.__fastPick) { clearInterval(tm); shown = true; if (window.SFX && SFX.fanfare) SFX.fanfare(); draw(); return; }
          roll.innerHTML = '<b>' + esc(T.name(pool[Math.floor(Math.random() * pool.length)])) + '</b>'; if (window.SFX && SFX.pop) SFX.pop();
        }, 90);
      };
    };
    draw();
  }

  /** 채팅 글·게시판 파일을 모두 지우기(새 학년 초기화·백업 불러오기 전) — 방·글마다 하나씩(위와 같은 까닭). 실패해도 넘어간다 */
  T.wipeTalk = async () => {
    const o = {};
    for (const rid of Object.keys(D().chat || {})) { const msgs = await T.FB.get('chatmsg/' + rid).catch(() => null); Object.keys(msgs || {}).forEach((mid) => (o['chatmsg/' + rid + '/' + mid] = null)); }
    Object.keys(D().notice || {}).forEach((id) => (o['pfile/' + id] = null));
    if (Object.keys(o).length) await T.FB.update('', o).catch(() => {});
  };

  T.portalX = { secs: [['pick', '🎲 뽑기'], ['mani', '🎁 마니또'], ['chat', '💬 채팅방'], ['notice', '📌 게시판']], render: { pick: pickSec, mani: maniSec, chat: chatSec, notice: noticeSec } };
})();
