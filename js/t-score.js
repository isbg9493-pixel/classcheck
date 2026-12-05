/**
 * 교사 화면 ② 모둠 점수
 *   - 기준 달(T.M)의 모둠별 달성률을 실시간 계산 (선생님 화면에만 보임)
 *   - [학생에게 공개] → pub/{달}에 그 순간 점수를 올리고 months/{달}/reveal = true
 *     공개 뒤 점수가 바뀌면 "다시 공개" 버튼이 뜬다 (학생 화면은 공개한 순간의 점수를 본다)
 *   - [큰 화면 발표] → 꼴찌부터 한 모둠씩 두구두구 공개
 *   - [엑셀(CSV)] → 학생×보드 체크표 내려받기
 * 점수 = (모둠원이 채운 체크 칸 수) ÷ (채워야 할 칸 수). 과제 1칸, 통신문은 항목 수만큼.
 */
(function () {
  'use strict';
  const pubRows = (rows) => rows.map((r) => ({ gid: r.gid, name: r.name, rate: r.rate, got: r.got, max: r.max, rank: r.rank, members: r.members }));
  const same = (a, b) => JSON.stringify(arr(a).map((r) => [r.gid, r.rate, r.name])) === JSON.stringify(arr(b).map((r) => [r.gid, r.rate, r.name]));

  T.pages.score = {
    render(el) {
      const M = T.M, groups = T.groups(M);
      const boards = Object.keys(T.d.boards || {}).filter((b) => T.d.boards[b].month === M);
      if (!Object.keys(groups).length) {
        el.innerHTML = '<div class="card empty"><b>🧩</b>' + esc(monthLabel(M)) + ' 모둠이 아직 없어요.<br><b>명단·모둠</b>에서 모둠을 정하거나, <b>자리 배치</b>에서 자리로 모둠을 만들 수 있어요.<br><br>' +
          '<button class="btn primary" id="goR">모둠 정하러 가기</button></div>';
        $('goR').onclick = () => T.go('roster'); return;
      }
      const rows = calcScores(T.d.boards, T.d.checks, groups, T.d.roster, M);
      const reveal = ((T.d.months || {})[M] || {}).reveal === true;
      const pub = (T.d.pub || {})[M];
      const changed = reveal && pub && !same(pub.rows, pubRows(rows));
      // 학생 한 명씩
      const stuRate = (sid) => {
        let got = 0, max = 0;
        boards.forEach((b) => { const c = cellScore(T.d.boards[b], ((T.d.checks || {})[b] || {})[sid]); got += c.got; max += c.max; });
        return max ? Math.round(got / max * 100) : 0;
      };

      el.innerHTML =
        '<div class="card">' +
        '<div class="row"><h2 class="grow">🏆 ' + esc(monthLabel(M)) + ' 모둠 점수</h2>' +
        (reveal ? '<span class="chip ok">📣 학생에게 공개 중</span>' : '<span class="chip">🔒 비공개 (선생님만 보여요)</span>') + '</div>' +
        '<p class="muted small">이 달 보드 ' + boards.length + '개 기준 · 점수 = 모둠원이 체크를 다 한 비율' + (boards.length ? '' : ' — 아직 이 달 보드가 없어요') + '</p>' +
        '<div class="row tools noprint">' +
        (reveal ? (changed ? '<button class="btn warn" id="repub">🔄 바뀐 점수로 다시 공개</button>' : '') + '<button class="btn" id="hide">🔒 공개 취소</button>'
          : '<button class="btn primary" id="pubB">📣 학생에게 공개</button>') +
        '<button class="btn" id="show">🖥 큰 화면으로 발표</button><span class="grow"></span><button class="btn ghost sm" id="csv">📥 엑셀(CSV)</button></div>' +
        (changed ? '<p class="small warn-text">공개한 뒤 점수가 바뀌었어요. 학생 화면은 아직 예전 점수예요.</p>' : '') +
        '<div class="score-list">' + rows.map((r) => {
          const mem = Object.keys((groups[r.gid] || {}).members || {}).filter((s) => T.d.roster[s] && T.d.roster[s].active !== false)
            .sort((a, b) => T.d.roster[a].no - T.d.roster[b].no);
          return '<div class="score-row"><span class="rk">' + (r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank + '등') + '</span>' +
            '<div class="grow"><div class="row"><b class="gname">' + esc(r.name) + '</b><span class="muted small">' + r.got + '/' + r.max + '칸</span></div>' +
            '<div class="bar"><i style="width:' + r.rate + '%"></i></div>' +
            '<div class="mem">' + mem.map((s) => { const p = stuRate(s); return '<span class="chip ' + (p === 100 ? 'ok' : p < 50 ? 'bad' : '') + '">' + esc(T.name(s)) + ' ' + p + '%</span>'; }).join('') + '</div></div>' +
            '<b class="rate">' + r.rate + '%</b></div>';
        }).join('') + '</div></div>';

      const publish = () => T.upd('', { ['pub/' + M]: { at: Date.now(), rows: pubRows(rows) }, ['months/' + M + '/reveal']: true }, '학생 화면에 공개했어요! (🏆 우리 모둠 탭)');
      if ($('pubB')) $('pubB').onclick = async () => { if (await ask(monthLabel(M) + ' 모둠 점수를 학생들에게 공개할까요?', '공개')) publish(); };
      if ($('repub')) $('repub').onclick = publish;
      if ($('hide')) $('hide').onclick = () => T.upd('', { ['pub/' + M]: null, ['months/' + M + '/reveal']: false }, '다시 비공개로 바꿨어요.');
      $('show').onclick = () => stage(rows, reveal, publish);
      $('csv').onclick = () => exportCSV(M);
    }
  };

  /** 큰 화면 발표: 꼴찌부터 한 모둠씩 */
  function stage(rows, reveal, publish) {
    const order = rows.slice().reverse();
    let shown = 0;
    const m = T.modal('<div class="stage"><h2 class="jua">🏆 ' + esc(monthLabel(T.M)) + ' 모둠 점수 발표</h2><div class="stage-list" id="sl"></div>' +
      '<div class="row end"><button class="btn ghost" data-close>닫기</button>' + (reveal ? '' : '<button class="btn" id="sp">📣 학생에게도 공개</button>') +
      '<button class="btn primary big" id="nx">두구두구… ▶</button></div></div>', 'wide stage-modal');
    const draw = () => {
      m.querySelector('#sl').innerHTML = rows.map((r) => {
        const i = order.indexOf(r), on = i < shown;
        return '<div class="st-row' + (on ? ' on pop' : '') + '"><span class="rk">' + (on ? (r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank + '등') : '?') + '</span>' +
          '<b class="grow">' + (on ? esc(r.name) : '…') + '</b>' + (on ? '<span class="mem small">' + r.members.map(esc).join(' · ') + '</span>' : '') +
          '<b class="rate">' + (on ? r.rate + '%' : '') + '</b></div>';
      }).join('');
      const nx = m.querySelector('#nx');
      nx.textContent = shown >= order.length ? '🎉 끝!' : shown === order.length - 1 ? '1등 공개! ▶' : '두구두구… ▶';
      nx.disabled = shown >= order.length;
    };
    m.querySelector('#nx').onclick = () => {
      SFX.drum(); m.querySelector('#nx').disabled = true;
      setTimeout(() => { shown++; draw(); if (shown === order.length) { SFX.fanfare(); FX.confetti(180); } else SFX.ding(); }, 950);
    };
    if (m.querySelector('#sp')) m.querySelector('#sp').onclick = () => { publish(); m.querySelector('#sp').remove(); };
    draw();
  }

  /** 기준 달 체크표를 CSV로 (엑셀에서 열림) */
  function exportCSV(M) {
    const bs = Object.keys(T.d.boards || {}).map((k) => Object.assign({ bid: k }, T.d.boards[k])).filter((b) => b.month === M)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const groups = T.groups(M); const gOf = {};
    Object.keys(groups).forEach((g) => Object.keys(groups[g].members || {}).forEach((s) => { gOf[s] = groups[g].name || g; }));
    const head = ['번호', '이름', '모둠'];
    bs.forEach((b) => { const it = boardItems(b); if (it) it.forEach((k) => head.push(b.date + ' ' + b.title + ' - ' + b.items[k])); else head.push(b.date + ' ' + b.title); });
    head.push('달성률(%)');
    const rows = [head];
    T.students().forEach((s) => {
      const r = [s.no, s.name, gOf[s.sid] || '']; let got = 0, max = 0;
      bs.forEach((b) => {
        const c = ((T.d.checks || {})[b.bid] || {})[s.sid] || {}; const it = boardItems(b);
        if (it) it.forEach((k) => r.push((c.i || {})[k] ? 'O' : '')); else r.push(c.d ? 'O' : '');
        const sc = cellScore(b, c); got += sc.got; max += sc.max;
      });
      r.push(max ? Math.round(got / max * 100) : ''); rows.push(r);
    });
    download((T.d.meta.name || '체크보드') + '_' + M + '.csv', toCSV(rows), 'text/csv;charset=utf-8');
  }
  T.exportCSV = exportCSV;
})();
