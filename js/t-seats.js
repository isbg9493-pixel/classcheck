/**
 * 교사 화면 ④ 자리 배치 (짝 기준)
 *   - 🎲 자동 배치: seating.js가 조건을 지키는 짝을 찾는다
 *       ① 동성 짝: 지금까지 짝이었던 동성 친구와는 다시 안 됨
 *       ② 이성 짝: 다시 돼도 되지만 바로 지난번과 같은 짝은 안 됨 (연달아 금지)
 *       (+ 홀수면 한 명 혼자, 지난번 혼자였던 학생은 제외 / 남녀 짝 우선 선택)
 *   - 두 자리를 차례로 누르면 서로 바뀜 → 조건을 어긴 짝은 빨갛게 표시
 *   - 책상 수 −/＋: 학생 수보다 여유 있게 (빈 책상은 뒤쪽에 생기고, 빈자리로 옮겨 혼자 앉힐 수도 있다)
 *   - 💾 저장하면 그 달 기록이 되고, 다음 달 배치의 조건으로 쓰인다 (지난 달 기록을 나중에 넣어도 됨)
 *   - 🧩 자리로 모둠 만들기: 앞뒤 두 짝(4명) = 한 모둠 → 그 달 모둠으로
 * 데이터: seats/{달} = {cols, pairs:['s01|s02', 's05|', …], at}   (Firebase가 배열 속 null을 지워서 글자로 저장)
 * '지난 기록'은 기준 달보다 앞선 달만 본다.
 */
(function () {
  'use strict';
  // 이 화면 안에서 먼저 찾는 $ (2026-12-12): 같은 id(add·cp·csv·pw…)가 다른 메뉴 화면에도 있어서, 문서 전체에서 찾으면 먼저 그려진 남의 단추에 동작이 붙었다(상점 [＋ 품목 추가]가 안 눌림)
  const $ = (id) => { const pg = document.getElementById('p-seats'); return (pg && pg.querySelector('[id="' + id + '"]')) || document.getElementById(id); };
  const drafts = {};          // 달 → 아직 저장 안 한 배치 {pairs:[[a,b]], cols}
  let pick = null;            // 처음 누른 자리 {i, j}
  const opt = { cols: store.get('scols', 3), mixed: store.get('smixed', true), flip: store.get('sflip', false), desks: store.get('sdesks', 0) };
  /** 책상 수를 맞춘다: 모자라면 빈 책상을 뒤에 붙인다 (학생 수보다 여유 있게 쓰는 반) */
  const pad = (pairs, n) => { const out = pairs.slice(); while (out.length < n) out.push([null, null]); return out; };
  const need = (n) => Math.ceil(n / 2);

  const dec = (p) => { const x = String(p || '').split('|'); return [x[0] || null, x[1] || null]; };
  const enc = (p) => (p[0] || '') + '|' + (p[1] || '');
  const saved = (m) => (T.d.seats || {})[m];
  const history = (m) => Object.keys(T.d.seats || {}).filter((k) => k < m).map((k) => ({ month: k, pairs: arr(T.d.seats[k].pairs).map(dec) }));
  const stuList = () => T.students().map((s) => ({ sid: s.sid, g: s.g }));

  function current(M) {
    if (drafts[M]) return drafts[M];
    const s = saved(M);
    if (!s) return null;
    const act = {}; T.students().forEach((x) => { act[x.sid] = 1; });
    // 전학 간 학생 자리는 비운다
    return { pairs: arr(s.pairs).map(dec).map((p) => p.map((x) => (x && act[x] ? x : null))), cols: s.cols || opt.cols, fromSaved: true };
  }
  function toDraft(M) { const c = current(M); if (c && !drafts[M]) drafts[M] = { pairs: c.pairs.map((p) => p.slice()), cols: c.cols }; return drafts[M]; }

  T.pages.seats = {
    render(el) {
      const M = T.M, st = T.students(), cur = current(M);
      const isDraft = !!drafts[M], sv = saved(M);
      const hist = history(M);
      const gOf = {}; st.forEach((s) => { gOf[s.sid] = s.g; });
      const months = Object.keys(T.d.seats || {}).sort().reverse();
      if (cur) opt.cols = cur.cols || opt.cols;

      let body = '';
      if (!st.length) body = '<div class="empty"><b>👥</b>먼저 명단을 올려 주세요.</div>';
      else if (!cur) body = '<div class="empty"><b>🪑</b>' + esc(monthLabel(M)) + ' 자리가 아직 없어요.<br><b>🎲 자동 배치</b>를 누르거나, 지난 자리를 기록하려면 <b>🔢 번호순으로 채우기</b> 뒤 자리를 바꿔 저장해요.</div>';
      else {
        const chk = Seating.checkPairs(cur.pairs, stuList(), hist);
        const placed = {}; cur.pairs.forEach((p) => p.forEach((x) => { if (x) placed[x] = 1; }));
        const missing = st.filter((s) => !placed[s.sid]);
        const bad = chk.filter((c) => c.why).length, same = chk.filter((c) => c.same).length;
        const cols = cur.cols || 3;
        let order = cur.pairs.map((p, i) => i);
        if (opt.flip) order = order.slice().reverse();
        const desk = (i) => {
          const p = cur.pairs[i], c = chk[i] || {};
          const seat = (j) => {
            const sid = p[j]; const s = sid && st.find((x) => x.sid === sid);
            const on = pick && pick.i === i && pick.j === j;
            return '<button class="seat ' + (s ? 'g-' + (s.g || 'U') : 'empty') + (on ? ' picked' : '') + '" data-i="' + i + '" data-j="' + j + '">' +
              (s ? '<small>' + s.no + '</small>' + esc(s.name) : '빈자리') + '</button>';
          };
          const sides = opt.flip ? [1, 0] : [0, 1];
          return '<div class="desk' + (c.why ? ' bad' : '') + '">' + sides.map(seat).join('') + (c.why ? '<p class="why">⚠️ ' + esc(c.why) + '</p>' : '') + '</div>';
        };
        body = '<div class="room' + (opt.flip ? ' flip' : '') + '">' + (opt.flip ? '' : '<div class="board-bar">칠판</div>') +
          '<div class="desks" style="grid-template-columns:repeat(' + cols + ',1fr)">' + order.map(desk).join('') + '</div>' +
          (opt.flip ? '<div class="board-bar">칠판</div>' : '') + '</div>' +
          '<div class="row seat-stat">' +
          (bad ? '<span class="chip bad">조건 어김 ' + bad + '곳</span>' : '<span class="chip ok">✓ 조건을 모두 지켜요</span>') +
          '<span class="chip">동성 짝 ' + same + '쌍</span>' +
          (hist.length ? '<span class="chip">비교한 지난 기록 ' + hist.length + '번 (바로 전: ' + esc(monthLabel(hist.sort((a, b) => a.month.localeCompare(b.month))[hist.length - 1].month)) + ')</span>' : '<span class="chip">지난 기록 없음 — 첫 배치</span>') +
          '</div>' +
          (missing.length ? '<p class="small warn-text">자리가 없는 학생: ' + missing.map((s) => esc(s.name)).join(', ') + ' → <button class="btn sm" id="fill">빈자리에 넣기</button></p>' : '') +
          '<p class="small muted noprint">두 자리를 차례로 누르면 서로 바뀌어요. 빈자리와도 바꿀 수 있어요.</p>';
      }

      el.innerHTML = '<div class="card">' +
        '<div class="row"><h2 class="grow">🪑 ' + esc(monthLabel(M)) + ' 자리 배치</h2>' +
        (isDraft ? '<span class="chip warn">저장 안 됨</span>' : sv ? '<span class="chip ok">저장됨 ' + new Date(sv.at || 0).toLocaleDateString('ko-KR') + '</span>' : '') + '</div>' +
        '<div class="row tools noprint">' +
        '<label class="row small">한 줄에 짝 <select id="cols">' + [2, 3, 4, 5].map((n) => '<option' + (n === opt.cols ? ' selected' : '') + '>' + n + '</option>').join('') + '</select>개</label>' +
        '<label class="row small"><input type="checkbox" id="mixed"' + (opt.mixed ? ' checked' : '') + '> 남녀 짝 우선</label>' +
        '<label class="row small"><input type="checkbox" id="flip"' + (opt.flip ? ' checked' : '') + '> 교탁에서 보기</label>' +
        '<span class="row small desk-ctl">책상 <button class="btn sm" id="dMinus">−</button><b id="dN">' + (cur ? cur.pairs.length : Math.max(opt.desks, need(st.length))) + '</b><button class="btn sm" id="dPlus">＋</button>개 <span class="muted">(최소 ' + need(st.length) + ')</span></span>' +
        '<span class="grow"></span>' +
        '<button class="btn primary" id="auto">🎲 자동 배치</button><button class="btn sm" id="seq">🔢 번호순으로 채우기</button></div>' +
        body +
        (cur ? '<div class="row tools noprint">' +
          '<button class="btn ok" id="save"' + (isDraft ? '' : ' disabled') + '>💾 ' + esc(monthLabel(M)) + ' 자리로 저장</button>' +
          (isDraft && sv ? '<button class="btn sm" id="undo">↩️ 저장한 자리로 되돌리기</button>' : '') +
          (isDraft && !sv ? '<button class="btn sm ghost" id="undo">지우기</button>' : '') +
          '<span class="grow"></span><button class="btn sm" id="grp">🧩 자리로 모둠 만들기</button><button class="btn sm" id="prt">🖨 인쇄</button>' +
          (sv ? '<button class="btn sm ghost" id="delS">🗑 이 달 기록 지우기</button>' : '') + '</div>' : '') +
        '</div>' +
        '<div class="card noprint"><div class="row"><h3 class="grow">📜 자리 기록</h3>' + (months.length ? '<button class="btn sm" id="hist">짝 기록표 보기</button>' : '') + '</div>' +
        (months.length ? '<div class="row">' + months.map((k) => '<button class="tab' + (k === M ? ' on' : '') + '" data-m="' + k + '">' + esc(monthLabel(k)) + '</button>').join('') + '</div>' : '<p class="muted small">저장한 자리가 아직 없어요.</p>') +
        '<p class="small muted">달을 누르면 그 달 자리를 볼 수 있어요 (위쪽 기준 달도 함께 바뀌어요).</p></div>';

      // 설정
      $('cols').onchange = () => { opt.cols = +$('cols').value; store.set('scols', opt.cols); const d = cur ? toDraft(M) : null; if (d) d.cols = opt.cols; T.render(); };
      $('mixed').onchange = () => { opt.mixed = $('mixed').checked; store.set('smixed', opt.mixed); };
      $('flip').onchange = () => { opt.flip = $('flip').checked; store.set('sflip', opt.flip); T.render(); };
      const setDesks = (n) => {
        n = Math.max(need(st.length), Math.min(40, n));
        opt.desks = n; store.set('sdesks', n);
        if (cur) {
          const d = toDraft(M);
          if (n > d.pairs.length) d.pairs = pad(d.pairs, n);
          else {   // 줄일 때는 뒤에서부터 빈 책상만 뺀다
            for (let i = d.pairs.length - 1; i >= 0 && d.pairs.length > n; i--) if (!d.pairs[i][0] && !d.pairs[i][1]) d.pairs.splice(i, 1);
            if (d.pairs.length > n) toast('학생이 앉은 책상은 뺄 수 없어요. 먼저 자리를 옮겨 주세요.');
          }
          pick = null;
        }
        T.render();
      };
      $('dMinus').onclick = () => setDesks((cur ? cur.pairs.length : Math.max(opt.desks, need(st.length))) - 1);
      $('dPlus').onclick = () => setDesks((cur ? cur.pairs.length : Math.max(opt.desks, need(st.length))) + 1);
      $('auto').onclick = async () => {
        if (!st.length) return toast('명단이 없어요.');
        if (sv && !isDraft && !(await ask(monthLabel(M) + ' 자리가 이미 저장돼 있어요.\n새로 배치해 볼까요? (저장을 눌러야 바뀌어요)', '새로 배치'))) return;
        const r = Seating.makeSeating(stuList(), hist, { preferMixed: opt.mixed });
        drafts[M] = { pairs: pad(r.pairs, Math.max(opt.desks, need(st.length))), cols: opt.cols }; pick = null;
        T.render();
        SFX.ding();
        toast(r.perfect ? '조건을 모두 지키는 자리를 찾았어요! 마음에 들면 저장해요.' : '조건을 모두 지키는 자리가 없어서, 가장 적게 어긴 자리를 골랐어요. 빨간 짝을 확인해 주세요.', 3500);
      };
      $('seq').onclick = async () => {
        if (cur && !(await ask('지금 자리를 지우고 번호순으로 채울까요?', '채우기'))) return;
        const ids = st.map((s) => s.sid), pairs = [];
        for (let i = 0; i < ids.length; i += 2) pairs.push([ids[i], ids[i + 1] || null]);
        drafts[M] = { pairs: pad(pairs, Math.max(opt.desks, need(st.length))), cols: opt.cols }; pick = null; T.render();
      };
      if (!cur) return;
      // 자리 바꾸기
      el.querySelectorAll('.seat').forEach((b) => {
        b.onclick = () => {
          const i = +b.dataset.i, j = +b.dataset.j;
          if (!pick) { pick = { i, j }; T.render(); return; }
          if (pick.i === i && pick.j === j) { pick = null; T.render(); return; }
          const d = toDraft(M);
          const a = d.pairs[pick.i][pick.j]; d.pairs[pick.i][pick.j] = d.pairs[i][j]; d.pairs[i][j] = a;
          pick = null; SFX.ding(); T.render();
        };
      });
      if ($('fill')) $('fill').onclick = () => {
        const d = toDraft(M); const placed = {}; d.pairs.forEach((p) => p.forEach((x) => { if (x) placed[x] = 1; }));
        const miss = st.filter((s) => !placed[s.sid]).map((s) => s.sid);
        d.pairs.forEach((p) => { for (let j = 0; j < 2; j++) if (!p[j] && miss.length) p[j] = miss.shift(); });
        while (miss.length) d.pairs.push([miss.shift(), miss.shift() || null]);
        T.render();
      };
      if ($('save')) $('save').onclick = async () => {
        const d = drafts[M]; if (!d) return;
        const pairs = d.pairs.map((p) => (p[0] ? p : [p[1], null])).map(enc);   // 빈 책상('|')도 그대로 남겨 교실 모양을 기억한다
        const bad = Seating.checkPairs(d.pairs, stuList(), hist).filter((c) => c.why).length;
        if (bad && !(await ask('조건을 어긴 짝이 ' + bad + '곳 있어요. 그래도 저장할까요?', '저장'))) return;
        await T.save('seats/' + M, { cols: d.cols, pairs, at: Date.now() }, monthLabel(M) + ' 자리를 저장했어요.');
        delete drafts[M]; T.render();
      };
      if ($('undo')) $('undo').onclick = () => { delete drafts[M]; pick = null; T.render(); };
      if ($('delS')) $('delS').onclick = async () => {
        if (await ask(monthLabel(M) + ' 자리 기록을 지울까요?\n다음 배치 조건에서도 빠져요.', '지우기', true)) { await T.save('seats/' + M, null, '지웠어요.'); delete drafts[M]; T.render(); }
      };
      $('grp').onclick = async () => {
        const groups = Seating.seatsToGroups(cur.pairs, cur.cols || 3);
        const has = Object.keys(T.groups(M)).length;
        if (!(await ask('앞뒤 두 짝(4명)을 한 모둠으로 ' + groups.length + '개 모둠을 만들까요?' + (has ? '\n지금 ' + monthLabel(M) + ' 모둠은 바뀌어요.' : ''), '모둠 만들기'))) return;
        const gs = {}; groups.forEach((m, i) => { const mem = {}; m.forEach((s) => { mem[s] = true; }); gs['g' + (i + 1)] = { name: (i + 1) + '모둠', members: mem, ord: m.join(',') /* 모둠 안 번호 순서(👑 모둠장 돌아가기) */ }; });
        T.save('months/' + M + '/groups', gs, groups.length + '개 모둠을 만들었어요. 모둠 점수에 바로 쓰여요.');
      };
      $('prt').onclick = () => window.print();
      el.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => { T.M = b.dataset.m; $('month').value = T.M; pick = null; T.render(); }; });
      if ($('hist')) $('hist').onclick = () => pairTable(months.slice().reverse());
    }
  };

  /** 학생별 짝 기록표 */
  function pairTable(months) {
    const st = T.students();
    const partner = {};   // sid → {month: 짝 sid|'혼자'}
    months.forEach((m) => arr(T.d.seats[m].pairs).map(dec).forEach(([a, b]) => {
      if (a) (partner[a] = partner[a] || {})[m] = b || '';
      if (b) (partner[b] = partner[b] || {})[m] = a;
    }));
    const gOf = {}; st.forEach((s) => { gOf[s.sid] = s.g; });
    T.modal('<h3>📜 짝 기록표</h3><p class="small muted"><span class="chip bad">빨강</span> 같은 동성 짝이 두 번 이상 · 이름 색: 파랑 남 / 분홍 여</p>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>학생</th>' + months.map((m) => '<th>' + esc(monthLabel(m).replace(/^\d+년 /, '')) + '</th>').join('') + '</tr></thead><tbody>' +
      st.map((s) => {
        const cnt = {};
        Object.values(partner[s.sid] || {}).forEach((p) => { if (p) cnt[p] = (cnt[p] || 0) + 1; });
        return '<tr><td class="g-' + s.g + '"><b>' + s.no + ' ' + esc(s.name) + '</b></td>' + months.map((m) => {
          const p = (partner[s.sid] || {})[m];
          if (p === undefined) return '<td class="muted">-</td>';
          if (!p) return '<td class="muted">혼자</td>';
          const twice = cnt[p] > 1 && gOf[p] && gOf[p] === s.g;
          return '<td class="g-' + (gOf[p] || '') + (twice ? ' twice' : '') + '">' + esc(T.name(p)) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div><div class="row end"><button class="btn primary" data-close>닫기</button></div>', 'wide');
  }
})();
