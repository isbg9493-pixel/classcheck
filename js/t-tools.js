/**
 * 우리반 체크보드 — 교사 화면 🏫 학급의 '함께 쓰는 도구' (t-portal.js 가 T.portalX 로 불러 쓴다)
 *
 *   🎲 뽑기      : 발표자 뽑기(이 기기에서만, 저장 없음 — 결석생 빼고, 뽑힌 사람 빼고)
 *                  🤝 짝 매칭(학생 기기에 낱말 하나씩 → 같은 낱말끼리 짝, 결과 공개)
 *   💬 채팅방    : 명단 학생끼리 실명 채팅. 선생님이 멤버를 정해 열거나 학생 신청을 승인.
 *                  선생님은 멤버 목록에 없어도 모든 방을 언제나 본다(학생 화면에 그 사실을 알려 둔다).
 *                  닫기(기록은 남음)·메시지 가리기·선생님으로 말하기·지우기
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
      '<hr><h3>🤝 짝 매칭 <small class="muted">같은 낱말을 뽑은 친구가 짝</small></h3>' +
      (on
        ? '<p class="small"><span class="chip ok">진행 중</span> ' + groups.length + '묶음 · ' + Object.keys(D().matchw || {}).length + '명' + (M.res ? ' · <b>결과 공개됨</b>' : ' · 학생 화면 🏠 오늘에 내 낱말이 보여요') + '</p>' +
          '<div class="row wrap tool-row">' + (M.res ? '' : '<button class="btn ok" id="mtRes">📣 결과 공개</button>') + '<button class="btn" id="mtShow">' + (mShow ? '🙈 가리기' : '👀 선생님만 보기') + '</button><button class="btn" id="mtBig">🖥️ 큰 화면에 표로</button><button class="btn ghost" id="mtEnd">끝내기</button></div>' +
          (mShow || M.res ? matchTable(groups) : '<p class="small muted">낱말은 가려 두었어요. 교실 화면에 비치면 재미가 없으니까요.</p>')
        : '<p class="small muted">[시작]을 누르면 출석한 학생 기기(🏠 오늘)에 낱말이 하나씩 떠요. 같은 낱말을 가진 친구를 찾아 짝이 돼요. 남의 낱말은 볼 수 없어요.</p>' +
          '<div class="row wrap tool-row"><span class="small">한 묶음에</span><div class="seg sm" id="mtN">' + [2, 3, 4].map((n) => '<button data-n="' + n + '" class="' + (mSize === n ? 'on' : '') + '">' + n + '명</button>').join('') + '</div>' +
          '<button class="btn primary" id="mtGo"' + (pr.length < 2 ? ' disabled' : '') + '>🤝 시작</button></div>' +
          '<p class="small muted">학생 수가 딱 안 나눠지면 남는 학생은 다른 묶음에 한 명씩 들어가요(혼자 남지 않게).</p>');
    el.querySelectorAll('#pkN [data-n]').forEach((b) => (b.onclick = () => { pickN = Number(b.dataset.n); T.render(); }));
    $('pkSkip').onchange = (e) => { pickSkip = e.target.checked; T.render(); };
    $('pkGo').onclick = () => drawPick(pool);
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
  const posts = () => Object.keys(D().notice || {}).map((k) => Object.assign({ id: k }, D().notice[k])).sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || b.at - a.at);
  const linksOf = (p) => Object.keys(p.links || {}).sort().map((k) => p.links[k]).filter((l) => l && l.u);
  const filesOf = (p) => Object.keys(p.files || {}).sort().map((k) => Object.assign({ k }, p.files[k]));

  function noticeSec(el) {
    const all = posts();
    el.innerHTML = '<div class="row between"><h3>📌 게시판</h3><button class="btn sm primary" id="nAdd">＋ 글쓰기</button></div>' +
      '<p class="small muted">선생님이 글을 올리는 게시판이에요. 학생은 🏫 우리 반 → 📌 게시판에서 읽고 댓글을 달아요(실명, 주소는 링크로). 링크 3개·파일 3개(한 개 ' + PORTAL.fileSize(PORTAL.FILE_MAX) + '까지, 사진은 저절로 줄여요)를 붙일 수 있어요.</p>' +
      (all.length ? '<ul class="pv-list">' + all.map((p) => '<li><div><b>' + (p.pin ? '📌 ' : '') + esc(p.title) + '</b> <small class="muted">' + esc(PORTAL.shortDay(PORTAL.ymd(new Date(p.at)))) + '</small>' + (p.text ? '<p>' + PORTAL.linkify(p.text) + '</p>' : '') +
        '<div class="att-row">' + linksOf(p).map((l) => '<a class="btn sm" target="_blank" rel="noopener" href="' + esc(l.u) + '">🔗 ' + esc(l.n || '링크') + '</a>').join('') +
        filesOf(p).map((f) => '<button class="btn sm" data-nf="' + p.id + '/' + f.k + '">' + (f.img ? '🖼️ ' : '📎 ') + esc(f.n) + ' <small>' + PORTAL.fileSize(f.size || 0) + '</small></button>').join('') + '</div>' + cmtHtml(p) + '</div>' +
        '<div class="row"><button class="btn sm" data-ne="' + p.id + '">고치기</button><button class="btn sm ghost" data-nx="' + p.id + '">🗑</button></div></li>').join('') + '</ul>'
        : '<p class="muted small">아직 글이 없어요.</p>');
    $('nAdd').onclick = () => noticeEdit();
    el.querySelectorAll('[data-ne]').forEach((b) => (b.onclick = () => noticeEdit(Object.assign({ id: b.dataset.ne }, D().notice[b.dataset.ne]))));
    el.querySelectorAll('[data-nx]').forEach((b) => (b.onclick = async () => { if (await ask('이 글을 지울까요? 붙인 파일과 댓글도 함께 지워져요.', '지우기', true)) up({ ['portal/notice/' + b.dataset.nx]: null, ['pfile/' + b.dataset.nx]: null, ['portal/ncmt/' + b.dataset.nx]: null }, '지웠어요.'); }));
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
      '<label class="chk"><input type="checkbox" id="nPin"' + (p && p.pin ? ' checked' : '') + '> 📌 맨 위에 고정</label>' +
      '<label class="chk"><input type="checkbox" id="nCmt"' + (p && p.cmt === false ? '' : ' checked') + '> 💬 학생 댓글 받기 (실명 · 학생은 자기 댓글을 고치거나 지울 수 없어요)</label>' +
      '<div class="row end" style="margin-top:12px"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="nS">' + (p ? '저장' : '올리기') + '</button></div>', 'wide');
    const drawF = () => {
      m.querySelector('#nFiles').innerHTML = keep.map((f, i) => '<span class="chip">' + (f.img ? '🖼️ ' : '📎 ') + esc(f.n) + ' <button class="x" data-fk="' + i + '">✕</button></span>').join('') +
        add.map((f, i) => '<span class="chip pri">' + (f.img ? '🖼️ ' : '📎 ') + esc(f.n) + ' <small>' + PORTAL.fileSize(f.size) + '</small> <button class="x" data-fa="' + i + '">✕</button></span>').join('');
      m.querySelectorAll('[data-fk]').forEach((b) => (b.onclick = () => { keep.splice(Number(b.dataset.fk), 1); drawF(); }));
      m.querySelectorAll('[data-fa]').forEach((b) => (b.onclick = () => { add.splice(Number(b.dataset.fa), 1); drawF(); }));
    };
    drawF();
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
      const id = p ? p.id : PORTAL.newId(), btn = m.querySelector('#nS'); btn.disabled = true; btn.textContent = '올리는 중…';
      // 파일 칸(f1~f3): 남긴 파일은 제 칸 그대로, 새 파일은 빈 칸에. 뺀 파일은 지운다
      const files = {}, o = {}; keep.forEach((f) => (files[f.k] = { n: f.n, size: f.size || 0 }, f.img && (files[f.k].img = true)));
      const free = ['f1', 'f2', 'f3'].filter((k) => !files[k]);
      try {
        for (const f of add) { const k = free.shift(); await T.FB.set('pfile/' + id + '/' + k, f.data); files[k] = { n: f.n, size: f.size }; if (f.img) files[k].img = true; }   // 큰 글자라 하나씩 따로 올린다
        (p ? filesOf(p) : []).filter((f) => !files[f.k]).forEach((f) => (o['pfile/' + id + '/' + f.k] = null));
        const v = { title, at: p ? p.at : T.FB.now() }; if (text) v.text = text; if (Object.keys(links).length) v.links = links; if (Object.keys(files).length) v.files = files; if (m.querySelector('#nPin').checked) v.pin = true; if (!m.querySelector('#nCmt').checked) v.cmt = false;
        if (p) v.edAt = T.FB.now();
        o['portal/notice/' + id] = v;
        await T.upd('', o, p ? '저장했어요.' : '📌 글을 올렸어요.'); m.close();
      } catch (err) { btn.disabled = false; btn.textContent = p ? '저장' : '올리기'; toast('올리지 못했어요. 보안 규칙을 새로 게시했는지 확인해 주세요.'); }
    };
  }

  /** 채팅 글·게시판 파일을 모두 지우기(새 학년 초기화·백업 불러오기 전) — 방·글마다 하나씩(위와 같은 까닭). 실패해도 넘어간다 */
  T.wipeTalk = async () => {
    const o = {};
    for (const rid of Object.keys(D().chat || {})) { const msgs = await T.FB.get('chatmsg/' + rid).catch(() => null); Object.keys(msgs || {}).forEach((mid) => (o['chatmsg/' + rid + '/' + mid] = null)); }
    Object.keys(D().notice || {}).forEach((id) => (o['pfile/' + id] = null));
    if (Object.keys(o).length) await T.FB.update('', o).catch(() => {});
  };

  T.portalX = { secs: [['pick', '🎲 뽑기'], ['chat', '💬 채팅방'], ['notice', '📌 게시판']], render: { pick: pickSec, chat: chatSec, notice: noticeSec } };
})();
