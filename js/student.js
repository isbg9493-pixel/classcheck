/**
 * 우리반 체크보드 — 학생 화면
 *
 * 상태 흐름
 *   boot ─▶ (연결 정보 없음) noConfig
 *        ─▶ 이 기기가 이미 로그인? ─예─▶ main
 *                                 └아니오─▶ pick(이름 고르기) ─▶ pin(4자리) ─▶ main
 *   main: [보드 탭들 …] + [🏆 우리 모둠]  ·  로그아웃 → pick
 *
 * 학생이 읽을 수 있는 것: 반 이름, 명단(번호·이름), 보드, 모둠 구성, 공개된 모둠 점수(pub), "내" 체크
 * 학생이 쓸 수 있는 것: bind/{내 uid}(로그인), checks/{보드}/{내 번호} (마감 안 된 보드만)
 * → 다른 친구 체크는 규칙이 막아서 못 읽는다. 그래서 점수는 선생님이 공개해야만 보인다.
 */
(function () {
  'use strict';
  let FB = null;
  const S = {
    sid: null, meta: {}, roster: {}, boards: null, mine: {}, months: {}, pub: {},
    tab: store.get('tab', null), offs: [], chkOffs: {}
  };
  const app = () => $('app');
  const month = () => (S.meta && S.meta.month) || monthKey();

  /* ---------- 시작 ---------- */
  window.fbReady.then(async (fb) => {
    FB = fb;
    document.addEventListener('pointerdown', () => SFX.unlock(), { once: true });
    const b = await FB.get('bind/' + FB.uid).catch(() => null);
    if (b && b.s && (await probe(b.s))) { S.sid = b.s; startMain(); }
    else pickScreen();
  }, (e) => {
    app().innerHTML = '<div class="fail"><b style="font-size:54px">🔌</b><h2>연결 정보가 없어요</h2>' +
      '<p class="muted">선생님께 받은 주소(QR)로 다시 들어와 주세요.</p><p class="small muted">' + esc(e && (e.code || e.message)) + '</p></div>';
  });

  /** 이 기기의 로그인이 아직 유효한지 (PIN이 바뀌면 규칙이 막는다) */
  function probe(sid) {
    return FB.get('checks/_probe/' + sid).then(() => true, () => false);
  }

  /* ---------- 이름 고르기 ---------- */
  async function pickScreen() {
    stopAll();
    const [meta, roster] = await Promise.all([FB.get('meta').catch(() => null), FB.get('roster').catch(() => null)]);
    S.meta = meta || {};
    const list = Object.keys(roster || {}).map((k) => Object.assign({ sid: k }, roster[k])).filter((x) => x.active !== false).sort((a, b) => a.no - b.no);
    if (!list.length) {
      app().innerHTML = '<div class="fail"><b style="font-size:54px">📋</b><h2>아직 명단이 없어요</h2><p class="muted">선생님이 명단을 올리면 여기에 이름이 나와요.</p>' +
        '<button class="btn primary" id="re">다시 보기</button></div>';
      $('re').onclick = pickScreen; return;
    }
    app().innerHTML =
      '<header class="s-top"><h1 class="jua">✅ ' + esc(S.meta.name || '우리반 체크보드') + '</h1><p class="muted">내 이름을 눌러 주세요</p></header>' +
      '<div class="name-grid">' + list.map((x) => '<button class="name-btn" data-s="' + x.sid + '"><b>' + x.no + '</b>' + esc(x.name) + '</button>').join('') + '</div>';
    app().querySelectorAll('.name-btn').forEach((b) => { b.onclick = () => pinScreen(list.find((x) => x.sid === b.dataset.s)); });
  }

  /* ---------- PIN 입력 ---------- */
  function pinScreen(st) {
    let v = '';
    app().innerHTML =
      '<div class="pin-wrap fadein"><button class="btn ghost sm back" id="back">← 이름 다시 고르기</button>' +
      '<h2 class="jua">' + st.no + '번 ' + esc(st.name) + '</h2><p class="muted">선생님께 받은 비밀번호 4자리</p>' +
      '<div class="dots" id="dots">' + '<i></i>'.repeat(4) + '</div><p class="pin-msg" id="msg"></p>' +
      '<div class="pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map((k) => k === '' ? '<span></span>' : '<button data-k="' + k + '">' + k + '</button>').join('') + '</div></div>';
    $('back').onclick = pickScreen;
    const draw = () => $('dots').querySelectorAll('i').forEach((d, i) => d.classList.toggle('on', i < v.length));
    app().querySelectorAll('.pad button').forEach((b) => {
      b.onclick = async () => {
        const k = b.dataset.k;
        if (k === '⌫') v = v.slice(0, -1); else if (v.length < 4) v += k;
        draw(); $('msg').textContent = '';
        if (v.length === 4) {
          try {
            await FB.set('bind/' + FB.uid, { s: st.sid, p: v });
            S.sid = st.sid; SFX.ding(); startMain();
          } catch (e) {
            v = ''; draw(); $('msg').textContent = '비밀번호가 달라요. 다시 눌러 주세요.';
            $('dots').classList.remove('shake'); void $('dots').offsetWidth; $('dots').classList.add('shake');
          }
        }
      };
    });
  }

  /* ---------- 메인 ---------- */
  function stopAll() { S.offs.forEach((f) => f && f()); S.offs = []; Object.values(S.chkOffs).forEach((f) => f && f()); S.chkOffs = {}; S.mine = {}; S.boards = null; }

  function startMain() {
    stopAll();
    app().innerHTML =
      '<header class="s-bar"><div class="who" id="who"></div><button class="btn ghost sm" id="out">로그아웃</button></header>' +
      '<nav class="tabs" id="tabs"></nav><section id="view"></section>';
    $('out').onclick = async () => {
      if (!(await ask('로그아웃할까요?\n다시 들어올 때 비밀번호가 필요해요.', '로그아웃'))) return;
      await FB.remove('bind/' + FB.uid).catch(() => {});
      S.sid = null; store.del('tab'); pickScreen();
    };
    S.offs.push(FB.on('meta', (v) => { S.meta = v || {}; renderAll(); }));
    S.offs.push(FB.on('roster', (v) => {
      S.roster = v || {};
      if (!S.roster[S.sid] || S.roster[S.sid].active === false) { toast('명단이 바뀌었어요. 이름을 다시 골라 주세요.'); FB.remove('bind/' + FB.uid).catch(() => {}); pickScreen(); return; }
      renderAll();
    }));
    S.offs.push(FB.on('boards', (v) => { S.boards = v || {}; syncChecks(); renderAll(); }));
    S.offs.push(FB.on('months', (v) => { S.months = v || {}; renderAll(); }));
    S.offs.push(FB.on('pub', (v) => { S.pub = v || {}; renderAll(); }));
  }

  /** 보이는 보드마다 '내 체크'를 따로 듣는다 (보드 전체는 못 읽으니까) */
  function syncChecks() {
    const want = visibleBoards().map((b) => b.bid);
    Object.keys(S.chkOffs).forEach((bid) => { if (want.indexOf(bid) < 0) { S.chkOffs[bid](); delete S.chkOffs[bid]; delete S.mine[bid]; } });
    want.forEach((bid) => {
      if (S.chkOffs[bid]) return;
      S.chkOffs[bid] = FB.on('checks/' + bid + '/' + S.sid, (v) => { S.mine[bid] = v || null; renderAll(); },
        () => { toast('로그인이 풀렸어요. 다시 들어와 주세요.'); pickScreen(); });
    });
  }

  function visibleBoards() {
    return Object.keys(S.boards || {}).map((k) => Object.assign({ bid: k }, S.boards[k]))
      .filter((b) => !b.archived)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.created || 0) - (a.created || 0));
  }
  const isDone = (b) => { const c = cellScore(b, S.mine[b.bid]); return c.max > 0 && c.got === c.max; };

  function renderAll() {
    if (!S.sid || !$('tabs') || S.boards === null) return;   // 보드를 아직 못 받았으면 기다린다 (탭이 '우리 모둠'으로 잘못 정해지지 않게)
    const me = S.roster[S.sid]; if (!me) return;
    $('who').innerHTML = '<span class="no">' + me.no + '</span><b>' + esc(me.name) + '</b><span class="muted small">' + esc(S.meta.name || '') + '</span>';
    const bs = visibleBoards();
    if (!S.tab || (S.tab !== 'team' && !bs.some((b) => b.bid === S.tab))) S.tab = bs.length ? (bs.find((b) => !isDone(b) && !b.closed) || bs[0]).bid : 'team';
    const left = bs.filter((b) => !isDone(b) && !b.closed).length;
    $('tabs').innerHTML = bs.map((b) => '<button class="tab' + (S.tab === b.bid ? ' on' : '') + (isDone(b) ? ' done' : '') + '" data-t="' + b.bid + '">' +
      esc(b.emoji || (b.kind === 'notice' ? '📄' : '📘')) + ' ' + esc(b.title) + '</button>').join('') +
      '<button class="tab' + (S.tab === 'team' ? ' on' : '') + '" data-t="team">🏆 우리 모둠</button>';
    $('tabs').querySelectorAll('.tab').forEach((t) => { t.onclick = () => { S.tab = t.dataset.t; store.set('tab', S.tab); renderAll(); }; });
    const on = $('tabs').querySelector('.tab.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'center' });

    if (S.tab === 'team') return teamView();
    const b = bs.find((x) => x.bid === S.tab);
    boardView(b, left);
  }

  /* ---------- 보드 한 장 ---------- */
  function boardView(b, left) {
    const c = S.mine[b.bid] || {};
    const done = isDone(b);
    const head = '<div class="b-head"><span class="b-emoji">' + esc(b.emoji || (b.kind === 'notice' ? '📄' : '📘')) + '</span><div><h2>' + esc(b.title) + '</h2>' +
      '<p class="muted small">' + esc(b.date || '') + (b.kind === 'notice' ? ' · 가정통신문' : ' · 과제') + (b.closed ? ' · <b class="closed">마감</b>' : '') + '</p></div></div>' +
      (b.memo ? '<p class="b-memo">' + esc(b.memo) + '</p>' : '');
    let body = '';
    if (b.kind === 'notice') {
      const items = Object.keys(b.items || {});
      const i = c.i || {};
      body = '<div class="items">' + items.map((k, n) => '<button class="item' + (i[k] ? ' on' : '') + '" data-k="' + k + '"' + (b.closed ? ' disabled' : '') + '>' +
        '<span class="box">' + (i[k] ? '✓' : '') + '</span><span class="lbl">' + esc(b.items[k]) + '</span><span class="st">' + (i[k] ? '냈어요' : '아직') + '</span></button>').join('') + '</div>';
    } else {
      body = '<button class="big-check' + (done ? ' on' : '') + '" id="bc"' + (b.closed ? ' disabled' : '') + '>' +
        (done ? '<span class="stamp pop">참 잘했어요!</span><small>다시 누르면 취소돼요</small>' : '<span class="ring"></span><b>다 했어요!</b><small>눌러서 체크해요</small>') + '</button>';
    }
    const foot = done ? '<p class="b-foot ok">🎉 이 보드는 다 했어요' + (left ? ' · 남은 보드 ' + left + '개' : '') + '</p>'
      : b.closed ? '<p class="b-foot">마감된 보드예요. 바꾸려면 선생님께 말씀드려요.</p>'
      : (c.by === 't' ? '<p class="b-foot">선생님이 체크해 주셨어요.</p>' : '');
    $('view').innerHTML = '<div class="card b-card fadein">' + head + body + foot + '</div>';

    if (b.kind === 'notice') {
      $('view').querySelectorAll('.item').forEach((el) => {
        el.onclick = () => {
          const k = el.dataset.k;
          // 지금 보드에 있는 항목만 남긴다 (선생님이 지운 항목이 섞이면 규칙이 저장을 거절한다)
          const i = {}; Object.keys(b.items || {}).forEach((x) => { if ((c.i || {})[x]) i[x] = true; });
          i[k] = !i[k]; if (!i[k]) delete i[k];
          const all = Object.keys(b.items || {}).every((x) => i[x]);
          i[k] ? (all ? (SFX.fanfare(), FX.confetti(90)) : SFX.ding()) : SFX.undo();
          write(b.bid, Object.keys(i).length ? { i, at: FB.now(), by: 's' } : { at: FB.now(), by: 's' });
        };
      });
    } else if ($('bc')) {
      $('bc').onclick = () => {
        const v = !done;
        if (v) { SFX.ding(); FX.confetti(70); } else SFX.undo();
        write(b.bid, { d: v, at: FB.now(), by: 's' });
      };
    }
  }

  function write(bid, val) {
    S.mine[bid] = val; renderAll();   // 바로 화면에 보이게 (저장은 뒤에서)
    FB.set('checks/' + bid + '/' + S.sid, val).catch((e) => {
      toast(/permission/i.test(String(e && e.code)) ? '마감됐거나 로그인이 풀렸어요. 선생님께 말씀드려요.' : '저장하지 못했어요. 다시 눌러 주세요.');
    });
  }

  /* ---------- 우리 모둠 ---------- */
  function teamView() {
    const m = month();
    const groups = ((S.months[m] || {}).groups) || {};
    const gid = Object.keys(groups).find((g) => groups[g] && groups[g].members && groups[g].members[S.sid]);
    const g = gid && groups[gid];
    const mates = g ? Object.keys(g.members).filter((s) => S.roster[s] && S.roster[s].active !== false)
      .sort((a, b) => S.roster[a].no - S.roster[b].no).map((s) => '<span class="mate' + (s === S.sid ? ' me' : '') + '">' + esc(S.roster[s].name) + '</span>').join('') : '';
    const reveal = (S.months[m] || {}).reveal === true;
    const pub = S.pub[m];
    let res = '';
    if (reveal && pub && pub.rows) {
      const rows = arr(pub.rows);
      res = '<h3 class="sec">📣 ' + esc(monthLabel(m)) + ' 모둠 점수</h3><ol class="rank">' + rows.map((r) =>
        '<li class="' + (r.gid === gid ? 'mine' : '') + '"><span class="rk">' + (r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank + '등') + '</span>' +
        '<span class="gn">' + esc(r.name) + '</span><span class="bar grow"><i style="width:' + r.rate + '%"></i></span><b>' + r.rate + '%</b></li>').join('') + '</ol>' +
        '<p class="muted small">점수 = 모둠원이 체크를 다 한 비율이에요.</p>';
    } else {
      res = '<div class="secret"><b>🔒</b><p>모둠 점수는 <b>선생님이 공개할 때</b> 볼 수 있어요.<br>모둠 친구들과 함께 체크를 모두 채워 봐요!</p></div>';
    }
    $('view').innerHTML = '<div class="card fadein">' +
      (g ? '<h2 class="jua team-name">' + esc(g.name || '우리 모둠') + '</h2><div class="mates">' + mates + '</div>'
        : '<p class="muted">' + esc(monthLabel(m)) + ' 모둠이 아직 정해지지 않았어요.</p>') +
      res + '</div>';
  }
})();
