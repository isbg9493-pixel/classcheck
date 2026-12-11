/**
 * 우리반 체크보드 — 학생 화면의 🏫 학급 포털 (student.js 가 불러 쓴다: window.SP)
 *
 * 탭 세 개를 더한다
 *   🏠 오늘      : 날짜·D-day → 오늘 할 일(안 한 보드·내 1인 1역·열린 투표·새 칭찬·선생님 답장) → 시간표 · 급식
 *   🏫 우리 반   : 1인 1역 표 / 💌 칭찬 우체통(바로 전달, 선생님은 전체 열람) / 📅 달력 / 📮 건의함 / 🗳️ 투표
 *   📒 내 기록   : 이번 달 내가 한 것(체크·역할·칭찬·MKL) — 남과 견주는 숫자는 넣지 않는다
 *
 * 학생이 읽는 것: portal/tt·meal·events·jobs·votes(반 전체 공개) + 내 것(jobdone·inbox·suggest·cast)
 * 학생이 쓰는 것: 내 역할 했어요(jobdone) · 칭찬 보내기(praise, 선생님이 읽고 전달) · 건의(suggest) · 투표(cast) · 읽음 표시(seen)
 * 글을 쓰는 곳은 모두 '창'으로 띄운다 — student.js 는 창이 떠 있는 동안 화면을 다시 그리지 않아서 쓰던 글이 안 지워진다.
 */
(function () {
  'use strict';
  let C = null;   // student.js 가 건네준 것 { FB, S, render, go, boards, bankCtx }
  const P = { tt: {}, meal: {}, events: {}, jobs: {}, votes: {}, jobdone: {}, inbox: {}, suggest: {}, cast: {}, err: false, sec: 'jobs' };
  const TABS = { home: '🏠 오늘', cls: '🏫 우리 반', me: '📒 내 기록' };
  const today = () => C.S.today;

  function start(ctx) {
    C = ctx; P.err = false;
    const S = C.S;
    const on = (k, p, mine) => S.offs.push(C.FB.on(p, (v) => { P[k] = v || {}; if (TABS[S.tab]) C.render(); },
      () => { if (!mine) { P.err = true; if (TABS[S.tab]) C.render(); } }));
    on('tt', 'portal/tt'); on('meal', 'portal/meal'); on('events', 'portal/events'); on('jobs', 'portal/jobs'); on('votes', 'portal/votes');
    on('jobdone', 'portal/jobdone/' + S.sid, 1); on('inbox', 'portal/inbox/' + S.sid, 1); on('suggest', 'portal/suggest/' + S.sid, 1); on('cast', 'portal/cast/' + S.sid, 1);
  }

  /* ---------- 작은 도구 ---------- */
  function modal(html, cls) {
    const bg = document.createElement('div'); bg.className = 'modal-bg';
    bg.innerHTML = '<div class="modal ' + (cls || '') + '">' + html + '</div>';
    const m = bg.firstChild; m.close = () => { bg.remove(); C.render(); };
    bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-close]')) m.close(); });
    document.body.appendChild(bg);
    return m;
  }
  const view = () => $('view');
  const card = (html) => { view().innerHTML = '<div class="card portal' + (C.S.anim ? ' fadein' : '') + '">' + html + '</div>'; };
  const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const myJob = () => PORTAL.jobOf(C.S.sid, C.S.roster, P.jobs, today());
  const openVotes = () => Object.keys(P.votes).map((k) => Object.assign({ vid: k }, P.votes[k])).filter((v) => v.open === true).sort((a, b) => b.at - a.at);
  const newPraise = () => Object.keys(P.inbox).filter((k) => P.inbox[k] && !P.inbox[k].seen);
  const newReply = () => Object.keys(P.suggest).filter((k) => P.suggest[k] && P.suggest[k].re && !P.suggest[k].seen);
  /** 학교 가는 날이 아니면 다음 학교 가는 날 (시간표·급식을 그날 것으로 보여 주려고) */
  function schoolDay() {
    let d = today();
    for (let i = 0; i < 14 && offDay(d, C.S.meta); i++) d = PORTAL.addDays(d, 1);
    return d;
  }
  /** 탭에 붙일 숫자(새 소식) */
  const badge = () => newPraise().length + newReply().length + openVotes().filter((v) => !P.cast[v.vid]).length;

  function tabsHtml(cur) {
    const b = badge();
    const t = (k, extra) => '<button class="tab' + (cur === k ? ' on' : '') + '" data-t="' + k + '">' + TABS[k] + (extra || '') + '</button>';
    // 탭 하나씩 돌려준다 — 놓는 순서는 student.js 가 선생님 설정(meta/nav/s)대로 정한다
    return { home: t('home'), cls: t('cls', b ? '<span class="cnt left">' + b + '</span>' : ''), me: t('me') };
  }

  /* ---------- 🏠 오늘 ---------- */
  function homeView() {
    const S = C.S, me = S.roster[S.sid] || {};
    const off = offDay(today(), S.meta), sd = schoolDay();
    const dd = PORTAL.eventList(P.events, today()).filter((e) => e.dd !== false).slice(0, 3)
      .map((e) => '<span class="dd"><b>' + PORTAL.dday(e.date, today()) + '</b>' + esc((e.icon || '📌') + ' ' + e.title) + '</span>').join('');
    // 오늘 할 일
    const bs = C.boards(), left = bs.filter((x) => !x.done && !x.b.closed), did = bs.filter((x) => x.done);
    let todo = left.map((x) => '<button class="todo" data-go="' + x.b.bid + '"><i>' + esc(x.icon) + '</i><span><b>' + esc(x.b.title) + '</b><small>' + (x.b.kind === 'memo' ? '읽고 확인 퀴즈 풀기' : '눌러서 체크하러 가기') + '</small></span><em>›</em></button>').join('');
    const job = myJob(), jd = !!P.jobdone[today()];
    if (job) todo += '<div class="todo job' + (jd ? ' done' : '') + '"><i>' + esc(job.icon || '🧹') + '</i><span><b>내 역할: ' + esc(job.name) + '</b><small>' + (off ? '오늘은 쉬는 날이에요' : jd ? '오늘 역할을 했어요!' : '하고 나서 눌러요') + '</small></span>' +
      (off ? '' : '<button class="btn sm ' + (jd ? 'ghost' : 'ok') + '" id="jobDone">' + (jd ? '취소' : '했어요') + '</button>') + '</div>';
    openVotes().filter((v) => !P.cast[v.vid]).forEach((v) => { todo += '<button class="todo" data-sec="vote"><i>🗳️</i><span><b>투표: ' + esc(v.title) + '</b><small>내 생각을 골라요</small></span><em>›</em></button>'; });
    if (newPraise().length) todo += '<button class="todo new" data-sec="praise"><i>💌</i><span><b>칭찬 편지가 ' + newPraise().length + '통 왔어요</b><small>눌러서 읽어 봐요</small></span><em>›</em></button>';
    if (newReply().length) todo += '<button class="todo new" data-sec="box"><i>💬</i><span><b>선생님 답장이 왔어요</b><small>건의함에서 볼 수 있어요</small></span><em>›</em></button>';
    const allDone = !left.length && (!job || jd || off);
    const doneLine = did.length ? '<p class="small muted did">다 한 것: ' + did.map((x) => esc(x.icon + ' ' + x.b.title)).join(' · ') + '</p>' : '';
    // 시간표·급식 (쉬는 날이면 다음 학교 가는 날 것)
    const tt = PORTAL.ttOf(P.tt, sd), meal = lines(P.meal[sd]);
    const when = sd === today() ? '오늘' : PORTAL.shortDay(sd);
    // 🚶 전담·강사 수업은 표시하고, 가는 곳이 있으면 '→ 영어실'
    const ttHtml = tt.length ? '<ol class="tt-list">' + tt.map((x) => {
      const si = x ? PORTAL.subOf(P.tt, x) : null;
      return '<li class="' + (x ? '' : 'none') + (si ? ' move' : '') + '"><span>' + esc(x || '–') + '</span>' + (si ? '<em>' + (si.kind ? '<b>' + si.kind + '</b>' : '') + (si.room ? '🚶 ' + esc(si.room) : '') + '</em>' : '') + '</li>';
    }).join('') + '</ol>' : '<p class="muted small">선생님이 시간표를 넣으면 여기에 보여요.</p>';
    const mealHtml = meal.length ? '<ul class="meal-list">' + meal.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<p class="muted small">급식 정보가 아직 없어요.</p>';
    card(
      (P.err ? '<p class="b-foot">🔐 학급 포털을 아직 쓸 수 없어요. 선생님께 "보안 규칙 게시"를 부탁드려요.</p>' : '') +
      '<div class="hm-top"><h2 class="jua">' + esc(PORTAL.dayLabel(today())) + '</h2><p class="muted">' + esc(me.name || '') + (off ? ', 오늘은 쉬는 날이에요 (' + esc(off) + ')' : ', 오늘도 반가워요!') + '</p>' + (dd ? '<div class="dd-row">' + dd + '</div>' : '') + '</div>' +
      '<h3 class="sec">오늘 할 일</h3>' + (todo ? '<div class="todo-list">' + todo + '</div>' : '') +
      (allDone ? '<p class="b-foot ok">🎉 오늘 할 일을 모두 했어요!</p>' : '') + doneLine +
      '<div class="hm-two"><section><h3 class="sec">🗓️ ' + when + ' 시간표</h3>' + ttHtml + '</section><section><h3 class="sec">🍚 ' + when + ' 급식</h3>' + mealHtml + '</section></div>');
    view().querySelectorAll('[data-go]').forEach((x) => (x.onclick = () => C.go(x.dataset.go)));
    view().querySelectorAll('[data-sec]').forEach((x) => (x.onclick = () => { P.sec = x.dataset.sec; C.go('cls'); }));
    const jb = $('jobDone'); if (jb) jb.onclick = () => toggleJob(job, !jd);
  }

  /** 내 역할 했어요/취소 → MKL(앱 'class', 하루 한 번). 풀면 되돌린다 */
  async function toggleJob(job, on) {
    const p = 'portal/jobdone/' + C.S.sid + '/' + today();
    try { if (on) await C.FB.set(p, true); else await C.FB.remove(p); }
    catch (e) { toast('저장하지 못했어요. 선생님께 "보안 규칙 게시"를 부탁드려요.'); return; }
    if (on) { P.jobdone[today()] = true; SFX.ding && SFX.ding(); } else delete P.jobdone[today()];
    const ctx = C.bankCtx();
    const r = on ? await BANK.earn(ctx, 'class', 1, (job.icon || '🧹') + ' 1인 1역: ' + job.name, 'job', { perDay: true }) : await BANK.revoke(ctx, 'job', { perDay: true });
    if (r.got) toast('💰 +' + r.got + ' MKL'); else if (r.back) toast('↩️ MKL ' + r.back + '을 돌려놨어요');
    C.render();
  }

  /* ---------- 🏫 우리 반 ---------- */
  const SECS = [['jobs', '🧹 1인 1역'], ['praise', '💌 칭찬 우체통'], ['cal', '📅 달력'], ['box', '📮 건의함'], ['vote', '🗳️ 투표']];
  function clsView() {
    const nb = { praise: newPraise().length, box: newReply().length, vote: openVotes().filter((v) => !P.cast[v.vid]).length };
    const nav = '<div class="p-nav">' + SECS.map((s) => '<button class="' + (P.sec === s[0] ? 'on' : '') + '" data-s="' + s[0] + '">' + s[1] + (nb[s[0]] ? '<span class="cnt left">' + nb[s[0]] + '</span>' : '') + '</button>').join('') + '</div>';
    const body = { jobs: jobsSec, praise: praiseSec, cal: calSec, box: boxSec, vote: voteSec }[P.sec] || jobsSec;
    card(nav + '<div id="psec">' + body() + '</div>');
    view().querySelectorAll('.p-nav [data-s]').forEach((x) => (x.onclick = () => { P.sec = x.dataset.s; C.S.anim = false; clsView(); }));
    bind[P.sec] && bind[P.sec]();
  }
  const bind = {};

  function jobsSec() {
    const S = C.S, t = PORTAL.jobTable(S.roster, P.jobs, today());
    if (!t.rows.length) return '<div class="secret"><b>🧹</b><p>선생님이 1인 1역을 정하면 여기에 보여요.</p></div>';
    const nm = (s) => '<span class="mate' + (s === S.sid ? ' me' : '') + '">' + esc((S.roster[s] || {}).name || '?') + '</span>';
    const rot = (P.jobs.cfg || {}).mode !== 'fix';
    return '<h3 class="sec">이번 주 우리 반 역할</h3><ul class="job-list">' + t.rows.map((r) => '<li><i>' + esc(r.job.icon || '🧹') + '</i><b>' + esc(r.job.name) + '</b><div class="mates">' + (r.sids.map(nm).join('') || '<span class="muted small">–</span>') + '</div></li>').join('') + '</ul>' +
      (t.rest.length ? '<p class="small muted">이번 주 쉬는 친구: ' + t.rest.map((s) => esc((S.roster[s] || {}).name)).join(', ') + '</p>' : '') +
      (rot ? '<p class="small muted">역할은 주마다 한 칸씩 돌아가요.</p>' : '');
  }

  // 💌 내 우체통: 우체통 하나만 보이고, 누르면 열려서 받은 칭찬이 나온다. 새 편지가 있으면 깃발이 서 있다(열어야 읽음 처리)
  function praiseSec() {
    const list = Object.keys(P.inbox).map((k) => Object.assign({ pid: k }, P.inbox[k])).sort((a, b) => b.at - a.at);
    const nw = newPraise().length, op = !!P.boxOpen && list.length > 0;
    return '<div class="row between"><h3 class="sec">내 우체통</h3><button class="btn primary sm" id="prNew">💌 칭찬 보내기</button></div>' +
      '<button class="mybox' + (list.length ? ' has' : '') + (nw ? ' fresh' : '') + (op ? ' open' : '') + '" id="myBox"' + (list.length ? ' aria-expanded="' + op + '"' : '') + '>' +
      '<span class="mybox-body"><i class="mybox-flag" aria-hidden="true"></i><span class="mybox-slot" aria-hidden="true"></span><b>' + esc((C.S.roster[C.S.sid] || {}).name || '') + '</b></span>' +
      '<span class="mybox-tx">' + (!list.length ? '<b>아직 받은 칭찬이 없어요</b><small>먼저 친구의 좋은 점을 찾아 칭찬을 보내 볼까요?</small>'
        : nw ? '<b>새 칭찬 ' + nw + '통이 왔어요!</b><small>우체통을 눌러 열어 봐요 · 모두 ' + list.length + '통</small>'
          : '<b>받은 칭찬 ' + list.length + '통</b><small>' + (op ? '눌러서 닫기' : '우체통을 눌러 열어 봐요') + '</small>') + '</span></button>' +
      (op ? '<ul class="letter-list">' + list.map((l, i) => '<li class="' + (l.seen ? '' : 'new') + '" style="--i:' + i + '"><p>' + esc(l.text) + '</p><small>' + esc(l.from || '비밀 친구') + ' · ' + esc(PORTAL.shortDay(PORTAL.ymd(new Date(l.at)))) + '</small></li>').join('') + '</ul>' : '') +
      '<p class="small muted">칭찬·고마움 편지는 친구에게 바로 전해져요. 선생님은 모든 편지를 볼 수 있어요(비밀 친구로 보낸 것도).</p>';
  }
  bind.praise = () => {
    $('prNew').onclick = praiseForm;
    $('myBox').onclick = () => {
      if (!Object.keys(P.inbox).length) { praiseForm(); return; }   // 빈 우체통을 누르면 보내기부터
      P.boxOpen = !P.boxOpen; C.render();
    };
    // 읽은 표시: 우체통을 열어 본 뒤에 (새 편지 표시는 한 번 보여 주고)
    if (P.boxOpen) { const up = {}; newPraise().forEach((k) => (up['portal/inbox/' + C.S.sid + '/' + k + '/seen'] = true));
      if (Object.keys(up).length) setTimeout(() => C.FB.update('', up).catch(() => {}), 1500); }
  };
  function praiseForm() {
    const S = C.S, day = today(), sent = store.get('pr_sent', {});
    if ((sent[day] || 0) >= 3) { toast('칭찬 편지는 하루에 3통까지 보낼 수 있어요.'); return; }
    const friends = Object.keys(S.roster).filter((s) => s !== S.sid && S.roster[s].active !== false).sort((a, b) => S.roster[a].no - S.roster[b].no);
    const m = modal('<h3>💌 칭찬·고마움 보내기</h3>' +
      '<label class="field"><span>누구에게</span><select id="prTo"><option value="">친구를 골라요</option>' + friends.map((s) => '<option value="' + s + '">' + esc(S.roster[s].name) + '</option>').join('') + '</select></label>' +
      '<label class="field"><span>어떤 점이 좋았나요? 무엇이 고마웠나요?</span><textarea id="prText" rows="4" maxlength="200" placeholder="예) 체육 시간에 넘어졌을 때 같이 보건실에 가 줘서 고마웠어."></textarea></label>' +
      '<label class="chk"><input type="checkbox" id="prAnon"> 내 이름을 숨기고 \'비밀 친구\'로 보내기</label>' +
      '<p class="small muted">보내면 친구에게 바로 전해져요. 친구들에게는 비밀이어도 <b>선생님은 누가 보냈는지 볼 수 있어요.</b> 고운 말만 써요.</p>' +
      '<div class="row end"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="prSend">보내기</button></div>');
    m.querySelector('#prSend').onclick = () => {
      const to = m.querySelector('#prTo').value, text = m.querySelector('#prText').value.trim();
      if (!to) { toast('친구를 골라 주세요.'); return; }
      if (text.replace(/\s/g, '').length < 5) { toast('조금 더 자세히 써 볼까요? (5글자 이상)'); return; }
      // 💌 바로 전달: 기록(praise — 선생님만 읽음, 누가 보냈는지 남음)과 친구 편지함(inbox)을 한 번에 쓴다. 규칙이 둘의 짝(보낸 사람·받는 사람·글)을 확인한다
      const pid = PORTAL.newId(), now = C.FB.now(), anon = m.querySelector('#prAnon').checked;
      const v = { from: S.sid, to, text: text.slice(0, 200), at: now, st: 'sent' }; if (anon) v.anon = true;
      C.FB.update('', { ['portal/praise/' + pid]: v, ['portal/inbox/' + to + '/' + pid]: { text: v.text, from: anon ? '비밀 친구' : (S.roster[S.sid] || {}).name, at: now } }).then(() => {
        sent[day] = (sent[day] || 0) + 1; store.set('pr_sent', { [day]: sent[day] });
        m.close(); toast('💌 ' + S.roster[to].name + '에게 보냈어요!');
      }, () => toast('보내지 못했어요. 선생님께 "보안 규칙 게시"를 부탁드려요.'));
    };
  }

  /** 📅 달력: 위에 한 달 달력(◀ ▶, 날짜를 누르면 그날 일정), 아래에 다가오는 일정 목록 */
  function calSec() {
    const m = P.calM || today().slice(0, 7);
    const all = PORTAL.eventList(P.events), ev = all.filter((e) => e.date >= today());
    const dayEv = P.calDay ? all.filter((e) => e.date === P.calDay) : [];
    const off = P.calDay ? offDay(P.calDay, { off: (C.S.meta || {}).off }) : null;
    const grid = '<div class="cal-bar"><button class="btn sm" id="calPrev" aria-label="앞 달">◀</button><h3 class="jua">' + PORTAL.monthTitle(m) + '</h3><button class="btn sm" id="calNext" aria-label="다음 달">▶</button>' +
      (m !== today().slice(0, 7) ? '<button class="btn sm ghost" id="calNow">이번 달</button>' : '') + '</div>' +
      PORTAL.calHtml(m, P.events, { today: today(), sel: P.calDay, off: (d) => offDay(d, { off: (C.S.meta || {}).off }) })   /* 빨간 날은 '쉬는 날에도 체크 받기' 설정과 상관없이 */ +
      (P.calDay ? '<div class="cal-day"><b>' + esc(PORTAL.dayLabel(P.calDay)) + '</b>' + (off && !/요일$/.test(off) ? ' <span class="chip bad">' + esc(off) + '</span>' : '') +
        (dayEv.length ? dayEv.map((e) => '<p>' + esc((e.icon || '📌') + ' ' + e.title) + (PORTAL.dday(e.date, today()) ? ' <em>' + PORTAL.dday(e.date, today()) + '</em>' : '') + '</p>').join('') : '<p class="muted small">이날은 일정이 없어요.</p>') + '</div>' : '');
    if (!ev.length) return grid + '<p class="muted small" style="margin-top:12px">다가오는 일정이 아직 없어요.</p>';
    let mon = '';
    return grid + '<h3 class="sec" style="margin-top:18px">다가오는 일정</h3><ul class="cal-list">' + ev.map((e) => {
      const m = e.date.slice(0, 7); const head = m !== mon ? '<li class="mon">' + Number(m.slice(5)) + '월</li>' : ''; mon = m;
      return head + '<li><span class="d">' + esc(PORTAL.shortDay(e.date)) + '</span><b>' + esc((e.icon || '📌') + ' ' + e.title) + '</b><em>' + PORTAL.dday(e.date, today()) + '</em></li>';
    }).join('') + '</ul>';
  }

  bind.cal = () => {
    const re = () => { C.S.anim = false; clsView(); };
    const mv = (n) => { P.calM = PORTAL.addMonth(P.calM || today().slice(0, 7), n); P.calDay = null; re(); };
    $('calPrev').onclick = () => mv(-1); $('calNext').onclick = () => mv(1);
    if ($('calNow')) $('calNow').onclick = () => { P.calM = null; P.calDay = null; re(); };
    view().querySelectorAll('.cal-cell[data-day]').forEach((b) => (b.onclick = () => { P.calDay = P.calDay === b.dataset.day ? null : b.dataset.day; re(); }));
  };

  const KINDS = { class: '🏫 학급 건의', agenda: '🙋 회의 안건', me: '🤫 선생님께만' };
  function boxSec() {
    const list = Object.keys(P.suggest).map((k) => Object.assign({ id: k }, P.suggest[k])).sort((a, b) => b.at - a.at);
    return '<div class="row between"><h3 class="sec">건의함</h3><button class="btn primary sm" id="bxNew">✏️ 글 쓰기</button></div>' +
      '<p class="small muted">우리 반이 더 좋아질 생각, 학급 회의에서 이야기하고 싶은 것을 써요. 내가 쓴 글은 선생님만 볼 수 있어요.</p>' +
      (list.length ? '<ul class="box-list">' + list.map((s) => '<li><small>' + esc(KINDS[s.kind] || KINDS.class) + ' · ' + esc(PORTAL.shortDay(PORTAL.ymd(new Date(s.at)))) + '</small><p>' + esc(s.text) + '</p>' +
        (s.re ? '<div class="re' + (s.seen ? '' : ' new') + '"><b>선생님</b> ' + esc(s.re) + '</div>' : '<span class="chip">선생님이 읽기 전이에요</span>') + '</li>').join('') + '</ul>' : '') +
      '<p class="small warn-note">🚨 급하거나 많이 힘든 일은 글로 기다리지 말고 선생님께 바로 말해요.</p>';
  }
  bind.box = () => {
    $('bxNew').onclick = () => {
      const m = modal('<h3>📮 건의함에 쓰기</h3><div class="p-nav kind">' + Object.keys(KINDS).map((k, i) => '<button class="' + (i ? '' : 'on') + '" data-k="' + k + '">' + KINDS[k] + '</button>').join('') + '</div>' +
        '<label class="field"><span>하고 싶은 말</span><textarea id="bxText" rows="5" maxlength="300" placeholder="예) 점심시간에 교실 보드게임을 할 수 있으면 좋겠어요."></textarea></label>' +
        '<div class="row end"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="bxSend">보내기</button></div>');
      let kind = 'class';
      m.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { kind = b.dataset.k; m.querySelectorAll('[data-k]').forEach((x) => x.classList.toggle('on', x === b)); }));
      m.querySelector('#bxSend').onclick = () => {
        const text = m.querySelector('#bxText').value.trim();
        if (text.replace(/\s/g, '').length < 5) { toast('조금 더 자세히 써 주세요. (5글자 이상)'); return; }
        C.FB.set('portal/suggest/' + C.S.sid + '/' + PORTAL.newId(), { text: text.slice(0, 300), at: C.FB.now(), kind })
          .then(() => { m.close(); toast('📮 선생님께 전했어요.'); }, () => toast('보내지 못했어요. 선생님께 "보안 규칙 게시"를 부탁드려요.'));
      };
    };
    const up = {}; newReply().forEach((k) => (up['portal/suggest/' + C.S.sid + '/' + k + '/seen'] = true));
    if (Object.keys(up).length) setTimeout(() => C.FB.update('', up).catch(() => {}), 1500);
  };

  function voteSec() {
    const all = Object.keys(P.votes).map((k) => Object.assign({ vid: k }, P.votes[k])).sort((a, b) => b.at - a.at);
    const open = all.filter((v) => v.open === true), closed = all.filter((v) => v.open !== true && v.res).slice(0, 5);
    if (!all.length) return '<div class="secret"><b>🗳️</b><p>열린 투표가 없어요.<br>회의에서 정하고 싶은 것이 있으면 📮 건의함에 \'회의 안건\'으로 써 봐요.</p></div>';
    const optKeys = (v) => Object.keys(v.opts || {}).sort();
    return open.map((v) => '<div class="vote"><h3 class="sec">' + esc(v.title) + '</h3>' + (v.memo ? '<p class="small muted">' + esc(v.memo) + '</p>' : '') +
      '<div class="vote-opts">' + optKeys(v).map((o) => '<button class="vopt' + (P.cast[v.vid] === o ? ' on' : '') + '" data-v="' + v.vid + '" data-o="' + o + '">' + esc(v.opts[o]) + '</button>').join('') + '</div>' +
      '<p class="small muted">' + (P.cast[v.vid] ? '골랐어요. 마감 전에는 바꿀 수 있어요.' : '하나를 골라요. 누가 무엇을 골랐는지 친구들은 몰라요.') + '</p></div>').join('') +
      (closed.length ? '<h3 class="sec">끝난 투표</h3>' + closed.map((v) => {
        const tot = Object.values(v.res).reduce((a, b) => a + b, 0) || 1, top = Math.max.apply(null, Object.values(v.res));
        return '<div class="vote done"><b>' + esc(v.title) + '</b>' + optKeys(v).map((o) => '<div class="vres' + (v.res[o] === top && top > 0 ? ' top' : '') + '"><span>' + esc(v.opts[o]) + '</span><div class="bar"><i style="width:' + Math.round(((v.res[o] || 0) / tot) * 100) + '%"></i></div><em>' + (v.res[o] || 0) + '</em></div>').join('') + '</div>';
      }).join('') : '');
  }
  bind.vote = () => {
    view().querySelectorAll('.vopt').forEach((b) => (b.onclick = () => {
      const p = 'portal/cast/' + C.S.sid + '/' + b.dataset.v;
      C.FB.set(p, b.dataset.o).then(() => { P.cast[b.dataset.v] = b.dataset.o; SFX.pop && SFX.pop(); C.S.anim = false; clsView(); }, () => toast('투표가 끝났거나 저장하지 못했어요.'));
    }));
  };

  /* ---------- 📒 내 기록 ---------- */
  function meView() {
    const S = C.S, mk = today().slice(0, 7), L = S.bank.ledger || {}, apps = S.bank.apps || {};
    const ent = Object.keys(L).map((k) => Object.assign({ id: k }, L[k])).filter((e) => e && (e.day || '').slice(0, 7) === mk);
    // 되돌린 줄과 그 대상은 빼고, 받은 것만 센다(상점에서 쓴 것은 '모은 것'이 아니니 뺀다)
    const live = ent.filter((e) => e.amt > 0 && !L['u_' + e.id]);
    const byApp = {}; live.forEach((e) => (byApp[e.app] = (byApp[e.app] || 0) + e.amt));
    const sum = Object.values(byApp).reduce((a, b) => a + b, 0), max = Math.max.apply(null, Object.values(byApp).concat([1]));
    const days = new Set(live.map((e) => e.day)).size;
    const checks = live.filter((e) => e.app === 'check').length;
    const jobs = Object.keys(P.jobdone).filter((d) => d.slice(0, 7) === mk).length;
    const letters = Object.keys(P.inbox).length;
    const tile = (i, n, t) => '<div class="me-tile"><i>' + i + '</i><b>' + n + '</b><span>' + t + '</span></div>';
    const bars = Object.keys(byApp).sort((a, b) => byApp[b] - byApp[a]).map((a) => '<div class="vres"><span>' + esc(BANK.appName(apps, a)) + '</span><div class="bar"><i style="width:' + Math.round((byApp[a] / max) * 100) + '%"></i></div><em>' + byApp[a] + '</em></div>').join('');
    const last = Object.keys(P.inbox).map((k) => P.inbox[k]).sort((a, b) => b.at - a.at)[0];
    card('<h2 class="jua">' + Number(mk.slice(5)) + '월의 나</h2><p class="muted small">이번 달에 내가 해낸 것들이에요. 지난달의 나보다 한 걸음만 더!</p>' +
      '<div class="me-grid">' + tile('✅', checks, '체크보드 완료') + tile('🧹', jobs, '역할을 한 날') + tile('💌', letters, '받은 칭찬') + tile('📆', days, '함께한 날') + '</div>' +
      '<h3 class="sec">이번 달 모은 MKL <b class="me-sum">' + sum + '</b></h3>' + (bars || '<p class="muted small">아직 기록이 없어요. 오늘 할 일부터 시작해 봐요!</p>') +
      (last ? '<h3 class="sec">가장 최근에 받은 칭찬</h3><ul class="letter-list"><li><p>' + esc(last.text) + '</p><small>' + esc(last.from || '비밀 친구') + '</small></li></ul>' : ''));
  }

  window.SP = {
    start, tabsHtml, P, badge,   // badge = 🏫 우리 반 새 소식 수 (폰 아래 메뉴 숫자)
    isTab: (t) => !!TABS[t],
    view(tab) { if (!C || !TABS[tab]) return false; ({ home: homeView, cls: clsView, me: meView })[tab](); return true; },
  };
})();
