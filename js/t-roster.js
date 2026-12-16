/**
 * 교사 화면 ③ 명단·모둠
 *   - 명단 올리기: 엑셀에서 복사해 붙여넣기 / CSV·엑셀 파일 → 미리보기 → 한 번에 반영
 *       열: 번호, 이름, 성별, 모둠 (머리글 이름으로 찾음, 성별·모둠은 없어도 됨)
 *       같은 번호 = 같은 학생(기록 유지). 목록에서 빠진 학생은 '전학' 처리(기록은 남김)
 *   - 학생 PIN(4자리): 학생이 처음 들어올 때 직접 정한다(pinset 표시). 잊으면 교사가 초기화, 또는 교사가 정해 주기
 *   - 기준 달(T.M) 모둠: 표에서 고르기, 모둠 수 정하기, 남녀 섞어 무작위, 지난달 복사
 * 데이터: roster/{sid}={no,name,active} (학생도 읽음) · students/{sid}={g} · pins/{sid} (교사만)
 *         months/{달}/groups/{gid}={name, members:{sid:true}}
 */
(function () {
  'use strict';
  // 이 화면 안에서 먼저 찾는 $ (2026-12-12): 같은 id(add·cp·csv·pw…)가 다른 메뉴 화면에도 있어서, 문서 전체에서 찾으면 먼저 그려진 남의 단추에 동작이 붙었다(상점 [＋ 품목 추가]가 안 눌림)
  const $ = (id) => { const pg = document.getElementById('p-roster'); return (pg && pg.querySelector('[id="' + id + '"]')) || document.getElementById(id); };
  /** 그 달 자리 배치가 있으면 그 달, 없으면 가장 가까운 지난달 (없으면 '') */
  const seatsFor = (M) => Object.keys((T.d && T.d.seats) || {}).filter((m) => m <= M && T.d.seats[m] && arr(T.d.seats[m].pairs).length).sort().pop() || '';
  let showOut = false, showPin = false;   // PIN은 기본으로 가린다 (교실 TV에 명단을 띄워도 안 보이게)
  const newPin = (used) => { let p; do { p = String(Math.floor(Math.random() * 10000)).padStart(4, '0'); } while (used[p] || /^(\d)\1{3}$/.test(p)); used[p] = 1; return p; };
  const grpName = (g) => (/^\d+$/.test(g) ? g + '모둠' : g);
  const studentURL = () => location.origin + location.pathname.replace(/[^/]*$/, '') + (T.FB.fbParam ? '?fb=' + encodeURIComponent(T.FB.fbParam) : '');
  T.studentURL = studentURL;

  T.pages.roster = {
    render(el) {
      const M = T.M, groups = T.groups(M), gids = Object.keys(groups).sort((a, b) => (+a.slice(1) || 0) - (+b.slice(1) || 0));
      const all = T.students(true), st = all.filter((s) => showOut || s.active !== false);
      const gOf = {}; gids.forEach((g) => Object.keys(groups[g].members || {}).forEach((s) => { gOf[s] = g; }));
      const outN = all.length - all.filter((s) => s.active !== false).length;
      const prev = (((T.d.months || {})[addMonth(M, -1)] || {}).groups) || {};

      el.innerHTML =
        '<div class="two-col">' +
        // 명단
        '<div class="card">' +
        '<div class="row"><h2 class="grow">👥 학생 명단 <small class="muted">' + (all.length - outN) + '명</small></h2>' +
        '<button class="btn primary sm" id="up">📤 명단 올리기</button><button class="btn sm" id="add">＋ 한 명</button><button class="btn sm" id="cards">🖨 PIN 카드</button><button class="btn sm" id="rpPick">📄 학생 한 장 요약</button></div>' +
        (st.length ? '<table class="tbl"><thead><tr><th>번호</th><th>이름</th><th>성별</th><th>PIN <button class="btn sm ghost" id="pinT" style="min-height:26px;padding:2px 8px">' + (showPin ? '가리기' : '보기') + '</button></th><th>' + esc(monthLabel(M)) + ' 모둠</th><th></th></tr></thead><tbody>' +
          st.map((s) => '<tr class="' + (s.active === false ? 'out' : '') + '"><td>' + s.no + '</td><td><b>' + esc(s.name) + '</b>' + (s.active === false ? ' <span class="chip">전학</span>' : '') + '</td>' +
            '<td class="g-' + s.g + '">' + genderLabel(s.g) + '</td><td class="mono">' + ((T.d.pinset || {})[s.sid] ? (showPin ? esc((T.d.pins || {})[s.sid] || '-') : '••••') : '<span class="chip warn">아직</span>') + '</td>' +
            '<td>' + (s.active === false ? '' : '<select data-s="' + s.sid + '" class="gsel"><option value="">-</option>' + gids.map((g) => '<option value="' + g + '"' + (gOf[s.sid] === g ? ' selected' : '') + '>' + esc(groups[g].name || g) + '</option>').join('') + '</select>') + '</td>' +
            '<td><button class="btn sm ghost" data-e="' + s.sid + '">✏️</button></td></tr>').join('') + '</tbody></table>'
          : '<div class="empty"><b>📋</b>아직 명단이 없어요. <b>📤 명단 올리기</b>로 한 번에 넣어요.</div>') +
        (outN ? '<p><button class="btn ghost sm" id="so">' + (showOut ? '전학 간 학생 숨기기' : '전학 간 학생 ' + outN + '명 보기') + '</button></p>' : '') +
        '<p class="small muted">학생 접속 주소: <a href="' + esc(studentURL()) + '" target="_blank">' + esc(studentURL()) + '</a> (설정에서 QR도 볼 수 있어요)</p>' +
        '</div>' +
        // 모둠
        '<div class="card">' +
        '<div class="row"><h2 class="grow">🧩 ' + esc(monthLabel(M)) + ' 모둠</h2></div>' +
        '<div class="row tools">' + (gids.length && seatsFor(M) ? '<button class="btn sm primary" id="seatOrd" title="모둠은 그대로 두고, 책상 위치로 모둠 안 번호(모둠장 순서)를 매겨요">🪑 자리대로 번호 매기기</button>' : '') + '<button class="btn sm" id="mk">모둠 수 정하기</button><button class="btn sm" id="rnd">🎲 남녀 섞어 나누기</button>' +
        (Object.keys(prev).length ? '<button class="btn sm" id="cp">📋 지난달 모둠 복사</button>' : '') +
        (gids.length ? '<button class="btn sm ghost" id="clr">비우기</button>' : '') + '</div>' +
        (gids.length ? '<div class="groups">' + gids.map((g, n) => {
          const mem = groupOrd(groups[g], T.d.roster);   // 👑 모둠 안 번호 순서(1번부터)
          return '<div class="grp" style="--gc:var(--g' + (n % 8 + 1) + ')"><div class="row"><b class="grow">' + esc(groups[g].name || g) + '</b><button class="btn sm ghost" data-od="' + g + '" title="모둠 안 번호(모둠장이 돌아가는 순서)">👑 순서</button><button class="btn sm ghost" data-rn="' + g + '">이름</button><button class="btn sm ghost" data-dg="' + g + '">✕</button></div>' +
            '<div class="mem">' + (mem.map((s) => { const x = all.find((y) => y.sid === s); return '<span class="chip g-' + (x ? x.g : '') + (s === leaderOf(groups[g], T.d.roster, todayStr(), T.d.meta, T.d.att) && M === todayStr().slice(0, 7) ? ' lead' : '') + '"><small>' + (mem.indexOf(s) + 1) + '</small> ' + esc(T.name(s)) + '</span>'; }).join('') || '<span class="muted small">비어 있어요</span>') + '</div></div>';
        }).join('') + '</div>' : '<p class="muted">아직 모둠이 없어요. 위 버튼이나, 명단 올릴 때 <b>모둠</b> 열을 넣으면 한 번에 정해져요.<br>자리 배치에서 <b>자리로 모둠 만들기</b>도 돼요.</p>') +
        (gids.length ? '<p class="small muted">👑 이름 앞 숫자 = 모둠 안 번호. 모둠장은 등교일마다 1번부터 번호순으로 돌아가요(결석이면 다음 번호). 테두리가 굵은 학생이 오늘 모둠장이에요. [👑 순서]로 바꿀 수 있어요.</p>' : '') +
        (function () { const no = st.filter((s) => s.active !== false && !gOf[s.sid]); return gids.length && no.length ? '<p class="small warn-text">모둠이 없는 학생: ' + no.map((s) => esc(s.name)).join(', ') + '</p>' : ''; })() +
        '<p class="small muted">모둠은 달마다 따로 저장돼요. 위쪽 <b>기준 달</b>을 바꾸면 그 달 모둠을 정할 수 있어요.</p>' +
        '</div></div>';

      if ($('pinT')) $('pinT').onclick = () => { showPin = !showPin; T.render(); };
      $('up').onclick = uploadModal;
      $('add').onclick = () => editStudent(null);
      $('cards').onclick = printCards;
      if ($('rpPick')) $('rpPick').onclick = () => T.studentReportPick && T.studentReportPick();
      if ($('so')) $('so').onclick = () => { showOut = !showOut; T.render(); };
      el.querySelectorAll('[data-e]').forEach((b) => { b.onclick = () => editStudent(b.dataset.e); });
      el.querySelectorAll('.gsel').forEach((s) => {
        s.onchange = () => {
          const sid = s.dataset.s, up = {};
          gids.forEach((g) => { if ((groups[g].members || {})[sid]) up['months/' + M + '/groups/' + g + '/members/' + sid] = null; });
          if (s.value) up['months/' + M + '/groups/' + s.value + '/members/' + sid] = true;
          T.upd('', up);
        };
      });
      $('mk').onclick = async () => {
        const n = await askNum('모둠을 몇 개로 할까요?', gids.length || Math.max(1, Math.round(st.length / 4)));
        if (!n) return;
        const up = {};
        for (let i = 1; i <= n; i++) if (!groups['g' + i]) up['months/' + M + '/groups/g' + i] = { name: i + '모둠' };
        gids.forEach((g) => { if ((+g.slice(1)) > n) up['months/' + M + '/groups/' + g] = null; });
        T.upd('', up, n + '개 모둠이 있어요. 표에서 학생마다 모둠을 골라 주세요.');
      };
      $('rnd').onclick = async () => {
        const n = await askNum('남녀를 섞어서 몇 개 모둠으로 나눌까요?\n(지금 ' + esc(monthLabel(M)) + ' 모둠은 바뀌어요)', gids.length || Math.max(1, Math.round(st.length / 4)));
        if (!n) return;
        const act = st.filter((s) => s.active !== false);
        const sh = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
        const order = sh(act.filter((s) => s.g === 'M')).concat(sh(act.filter((s) => s.g === 'F')), sh(act.filter((s) => s.g !== 'M' && s.g !== 'F')));
        const gs = {}; for (let i = 1; i <= n; i++) gs['g' + i] = { name: ((groups['g' + i] || {}).name) || i + '모둠', members: {} };
        // 남학생을 먼저 돌아가며 나눈 다음, 여학생은 사람이 적은 모둠부터 채운다 → 인원·성비가 고르게
        order.forEach((s, i) => {
          let k;
          if (i < act.filter((x) => x.g === 'M').length) k = 'g' + (i % n + 1);
          else k = Object.keys(gs).sort((a, b) => Object.keys(gs[a].members).length - Object.keys(gs[b].members).length)[0];
          gs[k].members[s.sid] = true;
        });
        T.save('months/' + M + '/groups', gs, '무작위로 나눴어요! 이름을 바꾸려면 [이름]을 눌러요.');
      };
      if ($('cp')) $('cp').onclick = async () => {
        if (gids.length && !(await ask('지금 ' + monthLabel(M) + ' 모둠을 지우고 지난달 모둠을 복사할까요?', '복사'))) return;
        const gs = {};
        Object.keys(prev).forEach((g) => {
          const mem = {}; Object.keys(prev[g].members || {}).forEach((s) => { if (T.d.roster[s] && T.d.roster[s].active !== false) mem[s] = true; });
          gs[g] = { name: prev[g].name || g, members: mem };
        });
        T.save('months/' + M + '/groups', gs, '지난달 모둠을 복사했어요.');
      };
      if ($('clr')) $('clr').onclick = async () => { if (await ask(monthLabel(M) + ' 모둠을 모두 지울까요?', '비우기', true)) T.save('months/' + M + '/groups', null, '비웠어요.'); };
      el.querySelectorAll('[data-rn]').forEach((b) => {
        b.onclick = async () => {
          const g = b.dataset.rn; const v = await askText('모둠 이름', groups[g].name || '', 12);
          if (v) T.save('months/' + M + '/groups/' + g + '/name', v);
        };
      });
      // 👑 모둠 안 번호 순서: 이름을 1번부터 차례로 눌러 정한다 (자리로 모둠을 만들면 자리대로 저절로 — 칠판을 볼 때 4 3 / 2 1)
      // 🪑 자리대로 번호 매기기: 모둠은 그대로, 그 달(없으면 가장 가까운 지난달) 자리 배치의 책상 위치로 모둠 안 번호를 정한다
      //    칠판을 바라볼 때 뒷줄 오른쪽이 1번 → 4인 4 3 / 2 1, 5인 5 / 4 3 / 2 1 (Seating.ordBySeats)
      if ($('seatOrd')) $('seatOrd').onclick = () => {
        const sm = seatsFor(M), S0 = T.d.seats[sm], pairs = arr(S0.pairs).map((p) => { const x = String(p || '').split('|'); return [x[0] || null, x[1] || null]; });
        const plan = gids.map((g) => { const mem = groupOrd(groups[g], T.d.roster); const r = Seating.ordBySeats(mem, pairs, S0.cols || 3); return { g, ord: r.ord.concat(r.noSeat.sort((a, b) => T.d.roster[a].no - T.d.roster[b].no)), noSeat: r.noSeat }; });
        const lost = [].concat.apply([], plan.map((x) => x.noSeat));
        const m = T.modal('<h3>🪑 자리대로 모둠 안 번호</h3><p class="small muted">' + esc(monthLabel(sm)) + ' 자리 배치를 보고 정했어요. 칠판을 바라볼 때 <b>뒷줄 오른쪽이 1번</b>이에요 (4인 <b>4 3 / 2 1</b>, 5인 <b>5 / 4 3 / 2 1</b>). 모둠원은 바뀌지 않아요.</p>' +
          '<div class="od-plan">' + plan.map((x) => '<div class="od-row"><b>' + esc(groups[x.g].name || x.g) + '</b> ' + x.ord.map((s, i) => '<span class="chip' + (x.noSeat.indexOf(s) >= 0 ? ' bad' : '') + '"><small>' + (i + 1) + '</small> ' + esc(T.name(s)) + '</span>').join(' ') + '</div>').join('') + '</div>' +
          (lost.length ? '<p class="small warn-text">⚠️ 자리 배치에서 못 찾은 학생(빨강)은 맨 뒤 번호로 넣었어요: ' + lost.map((s) => esc(T.name(s))).join(', ') + '</p>' : '') +
          '<div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">이대로 저장</button></div>', 'wide');
        m.querySelector('#ok').onclick = async () => {
          const up = {}; plan.forEach((x) => { up['months/' + M + '/groups/' + x.g + '/ord'] = x.ord.join(','); });
          await T.upd('', up, '자리대로 모둠 안 번호를 매겼어요.'); m.close();
        };
      };
      el.querySelectorAll('[data-od]').forEach((b) => {
        b.onclick = () => {
          const g = b.dataset.od; let pick = [];
          const mem = groupOrd(groups[g], T.d.roster);
          const m = T.modal('<h3>👑 ' + esc(groups[g].name || g) + ' 모둠 안 번호</h3><p class="small muted">1번이 될 학생부터 차례로 눌러요. 모둠장은 등교일마다 이 순서로 돌아가요.<br>자리 기준(칠판을 바라볼 때): 앞줄 <b>4 3</b> / 뒷줄 <b>2 1</b>, 다섯 명이면 맨 앞에 <b>5</b>.</p>' +
            '<div class="od-list" id="odL"></div><div class="row end"><button class="btn ghost" id="odR">처음부터</button><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">저장</button></div>');
          const draw = () => { m.querySelector('#odL').innerHTML = mem.map((s) => { const i = pick.indexOf(s); return '<button class="od-b' + (i >= 0 ? ' on' : '') + '" data-o="' + s + '"><b>' + (i >= 0 ? i + 1 : '·') + '</b> ' + esc(T.name(s)) + '</button>'; }).join('');
            m.querySelectorAll('[data-o]').forEach((x) => { x.onclick = () => { const s = x.dataset.o, i = pick.indexOf(s); if (i >= 0) pick = pick.slice(0, i); else pick.push(s); draw(); }; }); };
          draw();
          m.querySelector('#odR').onclick = () => { pick = []; draw(); };
          m.querySelector('#ok').onclick = async () => {
            if (pick.length !== mem.length) return toast('모둠원을 모두 차례로 눌러 주세요. (' + pick.length + ' / ' + mem.length + ')');
            await T.save('months/' + M + '/groups/' + g + '/ord', pick.join(','), '모둠 안 번호를 저장했어요.'); m.close();
          };
        };
      });
      el.querySelectorAll('[data-dg]').forEach((b) => {
        b.onclick = async () => { if (await ask('"' + (groups[b.dataset.dg].name || '') + '"을(를) 지울까요?\n모둠원은 모둠 없음이 돼요.', '지우기', true)) T.save('months/' + M + '/groups/' + b.dataset.dg, null); };
      });
    }
  };

  /* ---------- 작은 입력 창 ---------- */
  function askText(title, v, max) {
    return new Promise((res) => {
      const m = T.modal('<h3>' + esc(title) + '</h3><input id="v" style="width:100%" maxlength="' + (max || 20) + '" value="' + esc(v || '') + '"><div class="row end" style="margin-top:14px"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">확인</button></div>', 'small');
      const i = m.querySelector('#v'); setTimeout(() => { i.focus(); i.select(); }, 30);
      const done = () => { const x = i.value.trim(); m.close(); res(x); };
      m.querySelector('#ok').onclick = done; i.onkeydown = (e) => { if (e.key === 'Enter') done(); };
    });
  }
  function askNum(title, v) {
    return new Promise((res) => {
      const m = T.modal('<p class="ask-msg">' + esc(title) + '</p><input id="v" type="number" min="1" max="15" value="' + (v || 4) + '" style="width:120px;font-size:22px"> 개<div class="row end" style="margin-top:14px"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">확인</button></div>', 'small');
      const i = m.querySelector('#v'); setTimeout(() => i.select(), 30);
      m.querySelector('#ok').onclick = () => { const n = parseInt(i.value, 10); if (!(n >= 1 && n <= 15)) return toast('1~15 사이로 넣어 주세요.'); m.close(); res(n); };
    });
  }
  T.askText = askText; T.askNum = askNum;

  /* ---------- 명단 올리기 ---------- */
  function uploadModal() {
    const M = T.M;
    const m = T.modal(
      '<h3>📤 명단 올리기</h3>' +
      '<p class="small muted">엑셀에서 <b>번호·이름·성별·모둠</b> 칸을 복사해 붙여 넣거나, 파일(CSV·엑셀)을 골라요. 머리글 줄이 있으면 열 순서는 상관없어요. 성별·모둠은 없어도 돼요.</p>' +
      '<div class="row"><label class="btn sm">📁 파일 고르기<input type="file" id="f" accept=".csv,.txt,.tsv,.xlsx,.xls" hidden></label><button class="btn sm ghost" id="tpl">⬇️ 양식 내려받기</button></div>' +
      '<textarea id="ta" placeholder="번호\t이름\t성별\t모둠&#10;1\t김하늘\t여\t1&#10;2\t박바다\t남\t2"></textarea>' +
      '<div id="pv"></div>' +
      '<label class="row small"><input type="checkbox" id="optG" checked> 모둠 열이 있으면 <b>' + esc(monthLabel(M)) + '</b> 모둠으로 반영 (그 달 모둠을 새로 정함)</label>' +
      '<label class="row small"><input type="checkbox" id="optOut" checked> 이 목록에 없는 학생은 전학 처리 (기록은 남고 학생 화면에서 사라짐)</label>' +
      '<div class="row end"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok" disabled>반영하기</button></div>', 'wide');
    let parsed = null;
    const ta = m.querySelector('#ta');
    const preview = () => {
      parsed = parseRoster(ta.value);
      const r = parsed.rows; const old = T.d.roster || {};
      const nNew = r.filter((x) => !old[sidOf(x.no)]).length;
      const nChg = r.filter((x) => old[sidOf(x.no)] && old[sidOf(x.no)].name !== x.name).length;
      const hasG = r.some((x) => x.grp);
      m.querySelector('#pv').innerHTML = (parsed.errors.length ? '<div class="errbox">' + parsed.errors.map(esc).join('<br>') + '</div>' : '') +
        (r.length ? '<p class="small"><b>' + r.length + '명</b> · 새 학생 ' + nNew + '명' + (nChg ? ' · <b class="warn-text">이름이 바뀌는 번호 ' + nChg + '개</b>' : '') +
          ' · 남 ' + r.filter((x) => x.g === 'M').length + ' / 여 ' + r.filter((x) => x.g === 'F').length + (r.some((x) => !x.g) ? ' / 성별 모름 ' + r.filter((x) => !x.g).length + ' (자리 배치 조건에 성별이 필요해요)' : '') +
          (hasG ? ' · 모둠 ' + Object.keys(r.reduce((o, x) => { if (x.grp) o[x.grp] = 1; return o; }, {})).length + '개' : '') + '</p>' +
          '<div class="pv-list">' + r.map((x) => '<span class="chip g-' + x.g + '">' + x.no + ' ' + esc(x.name) + (x.grp ? ' · ' + esc(grpName(x.grp)) : '') + '</span>').join('') + '</div>' : '');
      m.querySelector('#ok').disabled = !r.length;
    };
    ta.oninput = preview;
    m.querySelector('#tpl').onclick = () => download('명단_양식.csv', toCSV([['번호', '이름', '성별', '모둠'], [1, '김하늘', '여', 1], [2, '박바다', '남', 1], [3, '이구름', '남', 2]]), 'text/csv;charset=utf-8');
    m.querySelector('#f').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        if (/\.xlsx?$/i.test(file.name)) {
          await loadXLSX();
          const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
          ta.value = window.XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]], { FS: '\t' });
        } else {
          let txt = await file.text();
          if (txt.indexOf('�') >= 0) txt = new TextDecoder('euc-kr').decode(await file.arrayBuffer());   // 옛 엑셀 CSV(한글 깨짐) 대비
          ta.value = txt;
        }
        preview();
      } catch (er) { toast('파일을 읽지 못했어요: ' + er.message); }
    };
    m.querySelector('#ok').onclick = async () => {
      if (!parsed || !parsed.rows.length) return;
      if (parsed.errors.length && !(await ask('오류가 있는 줄 ' + parsed.errors.length + '개는 빼고 반영할까요?', '반영'))) return;
      const up = {}, used = {}; const pins = T.d.pins || {};
      Object.values(pins).forEach((p) => { used[p] = 1; });
      const inList = {};
      parsed.rows.forEach((x) => {
        const sid = sidOf(x.no); inList[sid] = 1;
        up['roster/' + sid] = { no: x.no, name: x.name, active: true };
        if (x.g || !(T.d.students || {})[sid]) up['students/' + sid] = { g: x.g || ((T.d.students || {})[sid] || {}).g || '' };
      });
      if (m.querySelector('#optOut').checked) Object.keys(T.d.roster || {}).forEach((sid) => { if (!inList[sid]) up['roster/' + sid + '/active'] = false; });
      if (m.querySelector('#optG').checked && parsed.rows.some((x) => x.grp)) {
        const names = []; parsed.rows.forEach((x) => { if (x.grp && names.indexOf(x.grp) < 0) names.push(x.grp); });
        names.sort((a, b) => (+a || 999) - (+b || 999) || a.localeCompare(b, 'ko'));
        const gs = {};
        names.forEach((nm, i) => { gs['g' + (i + 1)] = { name: grpName(nm), members: {} }; });
        parsed.rows.forEach((x) => { if (x.grp) gs['g' + (names.indexOf(x.grp) + 1)].members[sidOf(x.no)] = true; });
        up['months/' + T.M + '/groups'] = gs;
      }
      await T.upd('', up, parsed.rows.length + '명을 반영했어요!');
      m.close();
    };
  }
  T.loadXLSX = () => loadXLSX();   // 📅 일정 올리기(t-portal.js)도 같이 쓴다
  function loadXLSX() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js';   // SheetJS 0.18.5 (저장소 안 파일)
      s.onload = res; s.onerror = () => rej(new Error('엑셀 도구를 불러오지 못했어요(인터넷 확인)'));
      document.head.appendChild(s);
    });
  }

  /* ---------- 학생 한 명 ---------- */
  function editStudent(sid) {
    const r = sid ? T.d.roster[sid] : null; const g = sid ? ((T.d.students || {})[sid] || {}).g || '' : '';
    const pin = sid && (T.d.pinset || {})[sid] ? (T.d.pins || {})[sid] || '' : '';
    const nextNo = Math.max(0, ...Object.values(T.d.roster || {}).map((x) => x.no)) + 1;
    const m = T.modal('<h3>' + (sid ? '학생 고치기' : '학생 추가') + '</h3>' +
      '<div class="row"><label class="field" style="width:100px"><span>번호</span><input id="no" type="number" min="1" max="999" value="' + (r ? r.no : nextNo) + '"' + (sid ? ' disabled' : '') + '></label>' +
      '<label class="field grow"><span>이름</span><input id="nm" maxlength="20" value="' + esc(r ? r.name : '') + '"></label></div>' +
      '<div class="field"><span>성별 (자리 배치에 써요)</span><div class="seg" id="gg"><button data-g="M">남</button><button data-g="F">여</button></div></div>' +
      (sid ? '<div class="field"><span>PIN</span>' + (pin
        ? '<div class="row"><b class="mono big-pin">' + esc(pin) + '</b><button class="btn sm" id="rp">🔄 초기화 (학생이 다시 정해요)</button></div><span class="small muted">잊어버렸을 때 초기화하면 그 학생은 다음에 들어올 때 새 PIN을 정해요.</span>'
        : '<div class="row"><span class="chip warn">아직 안 정했어요</span><span class="small muted">처음 들어올 때 학생이 직접 정해요.</span><button class="btn sm" id="sp">선생님이 정해 주기</button></div>') + '</div>' : '') +
      '<div class="row end">' + (sid ? '<button class="btn sm ghost" id="del">완전히 지우기</button><button class="btn sm" id="out">' + (r.active === false ? '↩️ 다시 우리 반으로' : '🚚 전학 처리') + '</button><span class="grow"></span>' : '') +
      '<button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">저장</button></div>', 'small');
    let gv = g;
    const dg = () => m.querySelectorAll('#gg button').forEach((b) => b.classList.toggle('on', b.dataset.g === gv));
    m.querySelectorAll('#gg button').forEach((b) => { b.onclick = () => { gv = gv === b.dataset.g ? '' : b.dataset.g; dg(); }; }); dg();
    setTimeout(() => m.querySelector('#nm').focus(), 30);
    m.querySelector('#ok').onclick = async () => {
      const no = parseInt(m.querySelector('#no').value, 10), name = m.querySelector('#nm').value.trim();
      if (!name) return toast('이름을 넣어 주세요.');
      if (!(no >= 1 && no <= 999)) return toast('번호를 확인해 주세요.');
      const id = sid || sidOf(no);
      if (!sid && T.d.roster && T.d.roster[id]) return toast(no + '번은 이미 있어요.');
      const up = { ['roster/' + id + '/no']: no, ['roster/' + id + '/name']: name, ['students/' + id + '/g']: gv };
      if (!sid) up['roster/' + id + '/active'] = true;   // PIN은 학생이 처음 들어올 때 직접 정한다
      await T.upd('', up, '저장했어요.'); m.close();
    };
    if (sid) {
      if (m.querySelector('#rp')) m.querySelector('#rp').onclick = async () => {
        if (!(await ask(r.name + ' 학생의 PIN을 초기화할까요?\n쓰던 기기는 로그아웃되고, 다음에 들어올 때 새 PIN을 정해요.', '초기화'))) return;
        await T.upd('', { ['pins/' + sid]: null, ['pinset/' + sid]: null }, '초기화했어요. 학생이 다시 정하면 돼요.'); m.close(); editStudent(sid);
      };
      if (m.querySelector('#sp')) m.querySelector('#sp').onclick = async () => {
        const used = {}; Object.values(T.d.pins || {}).forEach((p) => { used[p] = 1; });
        const p = newPin(used); await T.upd('', { ['pins/' + sid]: p, ['pinset/' + sid]: true }, 'PIN: ' + p); m.close(); editStudent(sid);
      };
      m.querySelector('#out').onclick = async () => { await T.save('roster/' + sid + '/active', r.active === false, r.active === false ? '다시 우리 반이에요.' : '전학 처리했어요. 기록은 남아 있어요.'); m.close(); };
      m.querySelector('#del').onclick = async () => {
        if (!(await ask(r.name + ' 학생을 완전히 지울까요?\n체크·자리 기록에서 이름이 "?"로 보이게 돼요.\n보통은 "전학 처리"를 권해요.', '완전히 지우기', true))) return;
        await T.upd('', { ['roster/' + sid]: null, ['students/' + sid]: null, ['pins/' + sid]: null, ['pinset/' + sid]: null }, '지웠어요.'); m.close();
      };
    }
  }

  /* ---------- PIN 카드 인쇄 ---------- */
  function printCards() {
    const st = T.students(); if (!st.length) return toast('명단이 없어요.');
    const url = studentURL();
    const w = window.open('', '_blank');
    if (!w) return toast('팝업이 막혔어요. 팝업을 허용해 주세요.');
    w.document.write('<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>PIN 카드</title><style>' +
      'body{font-family:-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;margin:10mm}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:6mm}' +
      '.c{border:1.5px dashed #999;border-radius:4mm;padding:5mm;break-inside:avoid}.n{font-size:13pt}.p{font-size:28pt;font-weight:800;letter-spacing:4px;margin:2mm 0}.u{font-size:7.5pt;color:#666;word-break:break-all}' +
      'h1{font-size:14pt}@media print{button{display:none}}</style></head><body><button onclick="print()" style="font-size:16px;padding:8px 16px">🖨 인쇄</button>' +
      '<h1>✅ ' + esc(T.d.meta.name || '우리반 체크보드') + ' — 내 비밀번호(PIN)</h1><div class="g">' +
      st.map((s) => '<div class="c"><div class="n">' + s.no + '번 <b>' + esc(s.name) + '</b></div><div class="p">' + ((T.d.pinset || {})[s.sid] ? esc((T.d.pins || {})[s.sid] || '----') : '<small style="font-size:11pt">처음 들어올 때 직접 정해요</small>') + '</div><div class="u">' + esc(url) + '</div></div>').join('') +
      '</div></body></html>');
    w.document.close();
  }
})();
