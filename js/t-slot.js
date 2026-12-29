/**
 * 우리반 체크보드 — 📬 회신서 수납함 (2026-12-30)
 *
 * 왜: 종이 수납함은 '누가 안 냈는지'를 알려 주지 않아서 결국 이름을 하나하나 대조하게 된다.
 *     → 아이가 종이를 바구니에 넣고 화면의 자기 칸을 누르면 봉투가 꽂힌다. 선생님은 ① 빈칸만 보고 ② 종이 장수만 세어 맞춰 본다.
 *
 * 데이터: 회신서 하나 = '한 번 체크' 보드 하나 → 해당 없음·모둠 점수·MKL·학생 화면·알림장 초안이 예전 길 그대로 이어진다.
 *   boards/{bid}  {…보통 보드, slot: true, date: 걷는 기한, opts?: {o1..o4: '참가'}(회신 내용 보기), optT?: true(내용은 선생님만 고름), cnt?: {n, at}(장수 맞춤)}
 *   checks/{bid}/{sid}  {d: true} = 냈음 (예전과 같음)
 *   reply/{bid}/{sid}   {a: 'o1', at} = 회신 내용 — 선생님과 본인만 읽음(친구에게 안 보이게 checks·boards 가 아닌 따로 둔 칸)
 * 마감 시각(closeAt)은 쓰지 않는다: 늦게 가져온 종이도 받아야 하니까. 다 걷으면 [📦 걷기 끝] = 보관.
 * 칠판 모드(t-boards.js)는 T.slot.kiosk* 를 불러 '📬 수납함' 탭 하나로 모든 회신서를 함께 보여 준다.
 */
(function () {
  'use strict';
  const $ = (id) => { const pg = document.getElementById('p-slot'); return (pg && pg.querySelector('[id="' + id + '"]')) || document.getElementById(id); };
  const today = () => todayStr();
  let showEnd = false;
  const openSum = {};   // 펼쳐 둔 '내용별 명단' (다시 그려도 그대로)

  /* ---------- 계산 ---------- */
  const all = () => Object.keys(T.d.boards || {}).map((k) => Object.assign({ bid: k }, T.d.boards[k])).filter((b) => b.slot === true && b.title)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.created || 0) - (b.created || 0)));
  const slips = () => all().filter((b) => !b.archived);
  const need = (b) => T.students().filter((s) => !isSkip(T.d.skip, b.bid, s.sid));
  const chk = (b, sid) => ((T.d.checks || {})[b.bid] || {})[sid] || {};
  const has = (b, sid) => chk(b, sid).d === true;
  const got = (b) => need(b).filter((s) => has(b, s.sid));
  const left = (b) => need(b).filter((s) => !has(b, s.sid));
  const optKeys = (b) => Object.keys(b.opts || {}).sort();
  const ans = (b, sid) => { const a = (((T.d.reply || {})[b.bid] || {})[sid] || {}).a; return a && (b.opts || {})[a] ? a : null; };
  const absent = (sid) => absentOn(T.d.att, sid, today());
  /** 장수를 맞춘 뒤로 바뀐 것이 없으면 true (그 뒤에 더 들어오거나 빠지면 다시 세야 한다) */
  const counted = (b) => { const c = b.cnt; if (!c || !c.at) return false; const g = got(b); return g.length === c.n && g.every((s) => (chk(b, s.sid).at || 0) <= c.at); };
  function due(b) {
    const n = Math.round((PORTAL.toDate(b.date) - PORTAL.toDate(today())) / 86400000);
    return { n, t: n < 0 ? -n + '일 지남' : n === 0 ? '오늘까지' : n === 1 ? '내일까지' : PORTAL.shortDay(b.date) + '까지', cls: n < 0 ? 'bad' : n === 0 ? 'warn' : '' };
  }
  /** 회신서마다 정해진 봉투 색 (열려 있는 순서대로 6가지) */
  const colorOf = (b) => 'ev' + ((slips().findIndex((x) => x.bid === b.bid) + 6) % 6);
  const env = (b, on) => '<span class="sl-env ' + colorOf(b) + (on ? '' : ' off') + '" title="' + esc(b.title) + '"></span>';
  /** 메뉴 빨간 숫자: 기한이 됐는데 덜 걷힌 회신서 수 */
  const dueCount = () => slips().filter((b) => b.date <= today() && left(b).length).length;

  /* ---------- 저장 ---------- */
  const setAns = (b, sid, a) => {
    T.d.reply = T.d.reply || {}; const R = T.d.reply[b.bid] = T.d.reply[b.bid] || {};
    if (a) R[sid] = { a, at: Date.now() }; else delete R[sid];
    return T.FB.set('reply/' + b.bid + '/' + sid, a ? { a, at: Date.now() } : null).catch(() => {
      if (a) { delete R[sid]; T.replyDenied = true; T.render(); toast('냈다는 표시는 됐는데 내용은 저장하지 못했어요. 설정에서 보안 규칙을 새로 게시해 주세요.', 5000); }
    });
  };
  /** 냈음/안 냄. by = 's'(아이가 칠판에서) | 't'(선생님). 안 냄으로 바꾸면 고른 내용도 지운다 */
  const put = (b, sid, on, by) => {
    if (has(b, sid) !== on) T.setChk(b, sid, { d: on, at: Date.now(), by });
    if (!on && ((T.d.reply || {})[b.bid] || {})[sid]) setAns(b, sid, null);
  };

  /* ---------- 회신서 만들기·고치기 ---------- */
  const PRESET = [['없음', []], ['참가 / 불참', ['참가', '불참']], ['신청 / 미신청', ['신청', '미신청']], ['동의 / 미동의', ['동의', '미동의']]];
  function editor(b) {
    const isNew = !b; b = b || { title: '', date: PORTAL.addDays(today(), 1), noScore: true };
    if (isNew) { let g = 0; while (offDay(b.date, { off: (T.d.meta || {}).off }) && g++ < 60) b.date = PORTAL.addDays(b.date, 1); }   // 기한 기본 = 다음 등교일
    const keys = optKeys(b);
    let rows = keys.map((k) => ({ k, v: b.opts[k] }));
    const m = T.modal('<h3>📬 ' + (isNew ? '회신서 걷기' : '회신서 고치기') + '</h3>' +
      '<label class="field"><span>회신서 이름</span><input id="slT" maxlength="30" value="' + esc(b.title) + '" placeholder="예) 현장체험학습 참가 동의서"></label>' +
      '<label class="field"><span>언제까지 (지나도 계속 받아요)</span><input type="date" id="slD" value="' + esc(b.date) + '"></label>' +
      '<div class="field"><span>회신 내용 나누기 (선택 · 고르면 "참가 14 · 불참 2"처럼 저절로 세요)</span><div class="gen-chips" id="slP">' + PRESET.map((p, i) => '<button type="button" class="btn sm ghost" data-p="' + i + '">' + p[0] + '</button>').join('') + '<button type="button" class="btn sm ghost" id="slAdd">＋ 직접 쓰기</button></div><div id="slO"></div></div>' +
      '<label class="row small" id="slOTb"><input type="checkbox" id="slOT"' + (b.optT ? ' checked' : '') + '> 🙈 내용은 선생님만 고르기 (지원 신청처럼 친구가 보면 곤란한 회신서 — 아이는 "냈어요"만 눌러요)</label>' +
      '<label class="row small"><input type="checkbox" id="slS"' + (b.noScore ? '' : ' checked') + '> 🏆 모둠 점수에 넣기 (보호자가 늦게 써 줄 수도 있어서 기본은 꺼져 있어요)</label>' +
      '<div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="slOk">' + (isNew ? '걷기 시작' : '저장') + '</button></div>');
    const q = (id) => m.querySelector('#' + id);
    const draw = () => {
      q('slO').innerHTML = rows.map((r, i) => '<div class="row sl-opt"><input class="grow" data-o="' + i + '" maxlength="12" value="' + esc(r.v) + '" placeholder="예) 참가"><button type="button" class="btn sm ghost" data-x="' + i + '" title="빼기">✕</button></div>').join('');
      q('slOTb').classList.toggle('hidden', !rows.length); q('slAdd').disabled = rows.length >= 4;
      q('slO').querySelectorAll('[data-o]').forEach((x) => { x.oninput = () => { rows[+x.dataset.o].v = x.value; }; });
      q('slO').querySelectorAll('[data-x]').forEach((x) => { x.onclick = () => { rows.splice(+x.dataset.x, 1); draw(); }; });
    };
    m.querySelectorAll('[data-p]').forEach((x) => { x.onclick = () => { rows = PRESET[+x.dataset.p][1].map((v, i) => ({ k: (rows[i] || {}).k || null, v })); draw(); }; });
    q('slAdd').onclick = () => { if (rows.length < 4) { rows.push({ k: null, v: '' }); draw(); q('slO').querySelectorAll('input')[rows.length - 1].focus(); } };
    draw(); if (isNew) setTimeout(() => q('slT').focus(), 50);
    q('slOk').onclick = async () => {
      const title = q('slT').value.trim(), date = q('slD').value;
      if (!title) return toast('회신서 이름을 넣어 주세요.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast('언제까지 걷을지 골라 주세요.');
      const rs = rows.map((r) => ({ k: r.k, v: r.v.trim() })).filter((r) => r.v);
      if (rs.length === 1) return toast('회신 내용은 두 가지 이상이어야 나눌 수 있어요.');
      if (rs.some((r, i) => rs.findIndex((x) => x.v === r.v) !== i)) return toast('같은 내용이 두 번 있어요.');
      // 원래 있던 보기는 같은 키를 쓴다(이미 고른 학생 것이 그대로 남게)
      const used = {}, opts = {}; rs.forEach((r) => { if (r.k) used[r.k] = 1; });
      let n = 1; rs.forEach((r) => { if (!r.k) { while (used['o' + n]) n++; r.k = 'o' + n; used[r.k] = 1; } opts[r.k] = r.v; });
      const bid = isNew ? 'b' + Date.now().toString(36) : b.bid, p = 'boards/' + bid + '/', up = {};
      const v = { title, date, month: date.slice(0, 7), opts: rs.length ? opts : null, optT: rs.length && q('slOT').checked ? true : null, noScore: q('slS').checked ? null : true };
      if (isNew) {
        const nb = { slot: true, kind: 'hw', emoji: '📬', done: '📨', sound: 'paper', daily: false, proof: 'none', type: '', closed: false, archived: false, created: Date.now(),
          order: Math.min(0, ...Object.values(T.d.boards || {}).map((x) => (x.order == null ? 0 : x.order))) - 1 };
        Object.keys(v).forEach((k) => { if (v[k] != null) nb[k] = v[k]; });
        up['boards/' + bid] = nb;
      } else Object.keys(v).forEach((k) => { up[p + k] = v[k]; });   // 고칠 때는 바뀐 칸만(장수·해당 없음·체크는 그대로)
      if (!(await T.upd('', up, isNew ? '걷기 시작! 학생 화면과 칠판 수납함에 나타나요.' : '고쳤어요.').then(() => true, () => false))) return;
      if (!isNew) {   // 뺀 보기를 골랐던 학생은 '아직 안 나눔'으로 (규칙이 옛것이어도 고치기는 막지 않게 따로)
        const R = (T.d.reply || {})[bid] || {}, rm = {}; Object.keys(R).forEach((s) => { if (!opts[R[s].a]) rm['reply/' + bid + '/' + s] = null; });
        if (Object.keys(rm).length) T.FB.update('', rm).catch(() => {});
      }
      m.close(); T.render();
    };
  }

  /* ---------- 🗂️ 종이 넘기며 맞추기: 번호순 명단에서 냄/내용을 한 번에 ---------- */
  function sortModal(bid) {
    const get = () => Object.assign({ bid }, (T.d.boards || {})[bid]);
    const b0 = get(), ks = T.replyDenied ? [] : optKeys(b0);
    const m = T.modal('<h3>🗂️ ' + esc(b0.title) + '</h3><p class="small muted">종이를 한 장씩 넘기며 ' + (ks.length ? '내용을 누르면 "냈음"까지 한 번에 돼요.' : '눌러요.') + ' 다시 누르면 안 낸 것으로 돌아가요.</p>' +
      '<div class="sl-num" id="slNum"></div><div class="sl-sort" id="slL"></div><div class="row end"><button class="btn primary" data-close>다 했어요</button></div>', 'wide', () => T.render());
    const draw = () => {
      const b = get(), nd = need(b);
      m.querySelector('#slNum').innerHTML = '낸 사람 <b>' + got(b).length + '</b> / ' + nd.length + (ks.length ? ' · 아직 안 나눔 <b>' + got(b).filter((s) => !ans(b, s.sid)).length + '</b>' : '');
      m.querySelector('#slL').innerHTML = nd.map((s) => {
        const h = has(b, s.sid), a = ans(b, s.sid);
        return '<div class="sl-row' + (h ? ' on' : '') + '"><b>' + s.no + '</b><span class="grow">' + esc(s.name) + (!h && absent(s.sid) ? ' <small>🤒 결석</small>' : '') + '</span>' +
          (ks.length ? ks.map((k) => '<button class="btn sm' + (h && a === k ? ' on' : '') + '" data-s="' + s.sid + '" data-a="' + k + '">' + esc(b.opts[k]) + '</button>').join('') : '') +
          '<button class="btn sm' + (h && !a ? ' on' : '') + '" data-s="' + s.sid + '" data-a="">' + (h ? '📨 냈음' : '냈음') + '</button></div>';
      }).join('');
      m.querySelectorAll('[data-s]').forEach((x) => { x.onclick = () => {
        const sid = x.dataset.s, a = x.dataset.a || null, h = has(b, sid), cur = ans(b, sid);
        if (h && cur === a) { put(b, sid, false, 't'); SFX.undo(); }          // 같은 것을 다시 = 안 냄
        else { put(b, sid, true, 't'); if (cur !== a) setAns(b, sid, a); SFX.pop(); }
        draw();
      }; });
    };
    draw();
  }

  /* ---------- 📮 한 아이 칸 (교사 화면·칠판 함께). kid = 칠판에서 아이가 누름 ---------- */
  function kidModal(sid, kid) {
    const mine = () => slips().filter((b) => !isSkip(T.d.skip, b.bid, sid));
    const m = T.modal('<h3>📬 ' + esc(T.name(sid)) + '</h3><p class="muted small">' + (kid ? '종이를 바구니에 넣고 눌러요.' : '누르면 냈음/안 냄이 바뀌어요.') + '</p><div id="slK" class="sl-kid"></div><div class="row end"><button class="btn primary" data-close>닫기</button></div>', kid ? 'wide' : '');
    const draw = () => {
      m.querySelector('#slK').innerHTML = mine().map((b) => {
        const h = has(b, sid), pick = optKeys(b).length && !T.replyDenied && !(kid && b.optT), a = ans(b, sid);
        // 칠판에서는 이미 고른 내용을 다시 보여 주지 않는다(뒤에 선 친구가 볼 수 있어서)
        return '<div class="sl-item' + (h ? ' on' : '') + '">' + env(b, true) + '<b class="grow">' + esc(b.title) + (h && a && !kid ? ' <small class="chip">' + esc(b.opts[a]) + '</small>' : '') + '</b><div class="sl-btns">' +
          (h ? '<span class="sl-ok">📨 냈어요</span><button class="btn sm ghost" data-off="' + b.bid + '">취소</button>'
            : pick ? optKeys(b).map((k) => '<button class="btn" data-in="' + b.bid + '" data-a="' + k + '">' + esc(b.opts[k]) + '</button>').join('')
            : '<button class="btn primary" data-in="' + b.bid + '">냈어요</button>') + '</div></div>';
      }).join('') || '<p class="muted">걷는 회신서가 없어요.</p>';
      m.querySelectorAll('[data-in]').forEach((x) => { x.onclick = () => {
        const b = slips().find((y) => y.bid === x.dataset.in); if (!b) return m.close();
        put(b, sid, true, kid ? 's' : 't'); if (x.dataset.a) setAns(b, sid, x.dataset.a);
        SFX.play('paper');
        if (kid && mine().every((y) => has(y, sid))) { m.close(); toast(T.name(sid) + ' — 모두 냈어요! 👍'); } else draw();
      }; });
      m.querySelectorAll('[data-off]').forEach((x) => { x.onclick = async () => {
        const b = slips().find((y) => y.bid === x.dataset.off); if (!b) return m.close();
        if (kid && !(await ask(T.name(sid) + ' — "' + b.title + '" 낸 것을 취소할까요?', '취소하기'))) return;
        put(b, sid, false, kid ? 's' : 't'); SFX.undo(); draw();
      }; });
    };
    draw();
  }

  /** 수납함 칸들: 번호 칸마다 회신서 색 봉투. 낸 것은 꽂힌 봉투, 안 낸 것은 점선 자리 */
  const cells = (bs, cls) => T.students().map((s) => {
    const my = bs.filter((b) => !isSkip(T.d.skip, b.bid, s.sid)), n = my.filter((b) => has(b, s.sid)).length, full = my.length > 0 && n === my.length;
    const ab = !full && my.length && absent(s.sid);
    return '<button class="' + cls + ' slot' + (!my.length ? ' none' : full ? ' done' : ab ? ' absent' : n ? ' part' : '') + '" data-ks="' + s.sid + '"><span class="no">' + s.no + '</span><span class="sl-hole">' + my.map((b) => env(b, has(b, s.sid))).join('') + '</span><b>' + esc(s.name) + '</b>' +
      '<small>' + (!my.length ? '없음' : ab ? '🤒 결석' : full ? '모두 냈어요' : n ? n + '/' + my.length : '&nbsp;') + '</small></button>';
  }).join('');
  const legend = (bs) => '<div class="sl-legend">' + bs.map((b) => '<span>' + env(b, true) + esc(b.title) + ' <small>' + got(b).length + '/' + need(b).length + '</small></span>').join('') + '</div>';

  /* ---------- 결과 내보내기 ---------- */
  const names = (l) => l.map((s) => s.no + ' ' + s.name).join(', ');
  function summaryText(b) {
    const ks = optKeys(b), L = ['📬 ' + b.title + ' (' + PORTAL.shortDay(b.date) + '까지) — ' + got(b).length + '/' + need(b).length + '명 냄'];
    ks.forEach((k) => { const l = got(b).filter((s) => ans(b, s.sid) === k); L.push('· ' + b.opts[k] + ' ' + l.length + '명' + (l.length ? ': ' + names(l) : '')); });
    if (ks.length) { const l = got(b).filter((s) => !ans(b, s.sid)); if (l.length) L.push('· 아직 안 나눔 ' + l.length + '명: ' + names(l)); }
    const l = left(b); L.push(l.length ? '· 안 낸 사람 ' + l.length + '명: ' + names(l) : '· 모두 냈어요');
    return L.join('\n');
  }
  function exportCsv(b) {
    const rows = [['번호', '이름', '제출', '내용', '낸 날']];
    T.students().forEach((s) => {
      const sk = isSkip(T.d.skip, b.bid, s.sid), h = !sk && has(b, s.sid), a = h && ans(b, s.sid), at = h && chk(b, s.sid).at;
      rows.push([s.no, s.name, sk ? '해당 없음' : h ? '냄' : '안 냄', a ? b.opts[a] : '', at ? PORTAL.ymd(new Date(at)) : '']);
    });
    const q = (v) => { v = String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    download(b.title.replace(/[^\p{L}\p{N} _.-]/gu, '') + '_회신.csv', rows.map((r) => r.map(q).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  }

  /* ---------- 교사 화면 ---------- */
  function slipCard(b) {
    const g = got(b), nd = need(b), l = left(b), d = due(b), ks = optKeys(b), ok = counted(b);
    const byOpt = ks.map((k) => ({ t: b.opts[k], l: g.filter((s) => ans(b, s.sid) === k) })), un = g.filter((s) => !ans(b, s.sid));
    return '<div class="card sl-card" data-bid="' + b.bid + '"><div class="sl-head">' + env(b, true) + '<h3 class="grow">' + esc(b.title) + ' <span class="chip ' + d.cls + '">' + (b.archived ? '📦 걷기 끝' : '⏰ ' + d.t) + '</span>' + (b.optT ? ' <span class="chip">🙈 내용은 선생님만</span>' : '') + '</h3><div class="sl-big"><b>' + g.length + '</b>/' + nd.length + '</div></div>' +
      '<div class="sl-left">' + (l.length ? '<span class="small muted">아직 ' + l.length + '명</span>' + l.map((s) => '<button class="sl-name" data-put="' + s.sid + '" title="누르면 냈음">' + s.no + ' ' + esc(s.name) + (absent(s.sid) ? ' 🤒' : '') + '</button>').join('') : '<b class="sl-all">🎉 모두 냈어요</b>') + '</div>' +
      (ks.length ? '<details class="sl-sum" data-sum="' + b.bid + '"' + (openSum[b.bid] ? ' open' : '') + '><summary>' + byOpt.map((o) => '<span class="chip pri">' + esc(o.t) + ' ' + o.l.length + '</span>').join('') + (un.length ? '<span class="chip warn">아직 안 나눔 ' + un.length + '</span>' : '') + '<small class="muted">누르면 명단</small></summary>' +
        byOpt.concat(un.length ? [{ t: '아직 안 나눔', l: un }] : []).map((o) => '<p><b>' + esc(o.t) + '</b> ' + (o.l.length ? esc(names(o.l)) : '없음') + '</p>').join('') + '</details>' : '') +
      (g.length && !b.archived ? '<div class="sl-count' + (ok ? ' ok' : '') + '">' + (ok ? '✅ 종이 ' + b.cnt.n + '장과 맞아요' : '🧮 종이를 세어 보세요. 화면은 <b>' + g.length + '장</b>' + (b.cnt ? ' <small class="muted">(지난번에 ' + b.cnt.n + '장 맞춤)</small>' : '') + ' <button class="btn sm primary" data-act="cnt">맞아요</button><button class="btn sm" data-act="sort">안 맞아요</button>') + '</div>' : '') +
      '<div class="row sl-tools"><button class="btn sm" data-act="sort">🗂️ 종이 넘기며 ' + (ks.length ? '나누기' : '맞추기') + '</button><button class="btn sm" data-act="copy">📋 결과 복사</button><button class="btn sm" data-act="csv">📥 CSV</button><span class="grow"></span>' +
      '<button class="btn sm ghost" data-act="skip">🙅 해당 없음</button><button class="btn sm ghost" data-act="edit">✏️ 수정</button><button class="btn sm ghost" data-act="end">' + (b.archived ? '📤 다시 걷기' : '📦 걷기 끝') + '</button><button class="btn sm ghost" data-act="del">🗑</button></div></div>';
  }
  T.pages.slot = { render(el) {
    const bs = slips(), end = all().filter((b) => b.archived).reverse();
    if (!T.students().length) { el.innerHTML = '<div class="card empty"><b>👥</b>먼저 <b>명단·모둠</b>에서 학생 명단을 올려 주세요.</div>'; return; }
    el.innerHTML = '<div class="card"><div class="row sl-top"><h2 class="grow">📬 회신서 수납함</h2>' + (bs.length ? '<button class="btn" id="slKi">🖥️ 칠판에 띄우기</button>' : '') + '<button class="btn primary" id="slNew">＋ 회신서 걷기</button></div>' +
      (T.replyDenied ? '<p class="small warn-text">⚠️ 냈는지는 지금도 걷을 수 있어요. 참가/불참 같은 <b>내용 나누기</b>는 보안 규칙을 새로 게시해야 돼요. (설정 → 규칙 복사)</p>' : '') +
      (bs.length ? legend(bs) + '<div class="sl-grid">' + cells(bs, 'sl-cell') + '</div>'
        : '<div class="empty"><b>📬</b>지금 걷는 회신서가 없어요.<br><span class="small muted">이름과 기한만 넣으면 번호 칸이 생겨요. 아이가 종이를 바구니에 넣고 칠판에서 자기 칸을 누르면 봉투가 꽂혀요.</span></div>') + '</div>' +
      bs.map(slipCard).join('') +
      (end.length ? '<p class="center"><button class="btn ghost sm" id="slEnd">' + (showEnd ? '걷기 끝난 것 숨기기' : '📦 걷기 끝난 회신서 ' + end.length + '개') + '</button></p>' + (showEnd ? end.slice(0, 30).map(slipCard).join('') : '') : '');
    $('slNew').onclick = () => editor();
    if ($('slKi')) $('slKi').onclick = () => { T.go('boards'); T.kioskEnter(T.slot.KEY); };
    if ($('slEnd')) $('slEnd').onclick = () => { showEnd = !showEnd; T.render(); };
    el.querySelectorAll('.sl-cell').forEach((x) => { x.onclick = () => (x.classList.contains('none') ? toast('지금 낼 회신서가 없는 학생이에요.') : kidModal(x.dataset.ks, false)); });
    el.querySelectorAll('[data-sum]').forEach((x) => x.addEventListener('toggle', () => { openSum[x.dataset.sum] = x.open; }));
    el.querySelectorAll('.sl-card').forEach((c) => {
      const b = Object.assign({ bid: c.dataset.bid }, T.d.boards[c.dataset.bid]);
      c.querySelectorAll('[data-put]').forEach((x) => { x.onclick = () => { put(b, x.dataset.put, true, 't'); SFX.play('paper'); }; });
      const act = {
        cnt: () => T.save('boards/' + b.bid + '/cnt', { n: got(b).length, at: Date.now() }, '맞춰 봤어요. 이제 빈칸만 챙기면 돼요!'),
        sort: () => sortModal(b.bid), csv: () => exportCsv(b), skip: () => T.skipPicker(b), edit: () => editor(b),
        copy: () => { const t = summaryText(b); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('복사했어요.'), () => T.modal('<h3>📋 결과</h3><textarea rows="8" style="width:100%" readonly>' + esc(t) + '</textarea><div class="row end"><button class="btn" data-close>닫기</button></div>')); },
        end: async () => {
          if (!b.archived && left(b).length && !(await ask('아직 ' + left(b).length + '명이 안 냈어요. 그래도 걷기를 끝낼까요?\n(기록은 남고, 다시 걷을 수도 있어요)', '걷기 끝'))) return;
          T.save('boards/' + b.bid + '/archived', !b.archived, b.archived ? '다시 걷어요.' : '걷기를 끝냈어요. 학생 화면과 칠판에서 사라져요.');
        },
        del: async () => {
          if (!(await ask('"' + b.title + '" 회신서와 낸 기록을 모두 지울까요? 되돌릴 수 없어요.\n(기록을 남기려면 "걷기 끝"을 쓰세요)', '지우기', true))) return;
          await T.upd('', { ['boards/' + b.bid]: null, ['checks/' + b.bid]: null, ['skip/' + b.bid]: null }, '지웠어요.');
          T.FB.set('reply/' + b.bid, null).catch(() => {});   // 규칙이 옛것이어도 지우기는 막지 않게 따로
        },
      };
      c.querySelectorAll('[data-act]').forEach((x) => { x.onclick = act[x.dataset.act]; });
    });
  } };

  /* ---------- 🖥️ 칠판 모드 (t-boards.js 의 kioskDraw 가 부름) ---------- */
  function kioskTap(sid) {
    SFX.unlock();
    const my = slips().filter((b) => !isSkip(T.d.skip, b.bid, sid)); if (!my.length) return;
    // 회신서가 하나뿐이고 고를 내용도 없으면 한 번 누르기로 끝
    if (my.length === 1 && !has(my[0], sid) && (!optKeys(my[0]).length || my[0].optT || T.replyDenied)) { put(my[0], sid, true, 's'); SFX.play('paper'); return; }
    kidModal(sid, true);
  }
  T.slot = {
    KEY: '__slot', slips, need, got, left, counted, dueCount, editor, kioskTap,
    kioskTab: (on) => { const bs = slips(), n = bs.reduce((t, b) => t + need(b).length, 0), g = bs.reduce((t, b) => t + got(b).length, 0); return '<button class="' + (on ? 'on' : '') + (n && g === n ? ' all' : '') + '" data-kb="__slot">📬 회신서 수납함 <small>' + g + '/' + n + '</small></button>'; },
    kioskBody: () => { const bs = slips(); return '<div class="k-head"><h1 class="jua">📬 회신서 수납함</h1></div>' + legend(bs) + '<p class="k-hint">종이를 바구니에 넣고 내 칸을 눌러요!</p><div class="k-grid" id="kGrid">' + cells(bs, 'k-tile') + '</div>'; },
    allIn: () => slips().length > 0 && slips().every((b) => !left(b).length),
  };
})();
