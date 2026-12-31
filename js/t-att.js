/**
 * 교사 화면 ③ 📋 출석부 (2026-12-09)
 *
 *   - 아무 기록이 없는 날 = 출석(등교). 결석·지각·조퇴·결과인 학생만 눌러서 적는다.
 *   - 기록: att/{YYYY-MM-DD}/{sid} = {t: abs|late|early|out, r: sick|unexc|etc|ok, why?: 사유 글, g?: 기간 묶음 id, at}
 *       t 종류: 결석·지각·조퇴·결과 / r 사유: 질병·미인정·기타·출석인정 → '질병결석', '출석인정결석', '미인정지각' …
 *   - 결석은 '며칠부터 며칠까지' 기간으로(교외체험학습 등): 주말·공휴일·쉬는 날은 빼고 넣고 같은 g 로 묶는다.
 *     묶인 날을 다시 열면 기간이 그대로 나와서 기간째 고치기(빠진 날은 지움)·기간 모두 지우기가 된다.
 *   - 🗑 지우기: 창의 [기록 지우기]/[이날만 지우기]/[기간 n일 모두 지우기], 목록 줄마다 🗑 (= 출석으로)
 *   - 🤒 결석한 날은 모둠 점수 계산에서 그 학생 칸을 뺀다(common.js dayScores) → 결석자가 있는 모둠도 불리하지 않음.
 *   - [📅 하루] 학생 칸 격자 / [🗓️ 월별] 학생 × 학교 가는 날 표 + 종류별 합계, 사유 목록, CSV, 인쇄
 *   - 교사만 읽고 쓴다(사유에 건강 정보가 들어갈 수 있어서). 학생에게는 모둠 점수 발표에 '결석 n명'만 간다.
 */
(function () {
  'use strict';
  // 이 화면 안에서 먼저 찾는 $ (2026-12-12): 같은 id(add·cp·csv·pw…)가 다른 메뉴 화면에도 있어서, 문서 전체에서 찾으면 먼저 그려진 남의 단추에 동작이 붙었다(상점 [＋ 품목 추가]가 안 눌림)
  const $ = (id) => { const pg = document.getElementById('p-att'); return (pg && pg.querySelector('[id="' + id + '"]')) || document.getElementById(id); };
  let view = 'day', day = todayStr();
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const TK = ['abs', 'late', 'early', 'out'];        // 종류 순서
  const RK = ['sick', 'unexc', 'etc', 'ok'];         // 사유 순서
  const T_ICON = { abs: '🤒', late: '⏰', early: '🏃', out: '🚪' };
  // 자주 쓰는 사유 — 누르면 사유 글과 사유 종류를 함께 채운다(선생님이 고칠 수 있음)
  const QUICK = [['감기·발열', 'sick'], ['병원 진료', 'sick'], ['교외체험학습', 'ok'], ['가족 경조사', 'ok'], ['가정 사정', 'etc']];
  const att = () => T.d.att || {};
  const mood = () => T.d.mood || {};
  const dLabel = (d) => Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일(' + WD[new Date(d + 'T00:00:00').getDay()] + ')';
  /** 주말·공휴일·선생님이 정한 쉬는 날 (meta.allowOff 와 상관없이 '학교 안 가는 날'인지만 본다) */
  const offOf = (d) => offDay(d, Object.assign({}, T.d.meta || {}, { allowOff: false }));
  const addDay = (d, n) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate()); };

  T.pages.att = {
    render(el) {
      const head = '<div class="row"><h2 class="grow">📋 출석부</h2>' +
        '<div class="seg"><button data-v="day" class="' + (view === 'day' ? 'on' : '') + '">📅 하루</button><button data-v="month" class="' + (view === 'month' ? 'on' : '') + '">🗓️ ' + esc(monthLabel(day.slice(0, 7)).replace(/^\d+년 /, '')) + ' 월별</button></div>' +
        '<input type="date" id="aday" value="' + day + '"></div>' +
        (T.attDenied ? '<p class="small warn-text">⚠️ 출석부를 쓰려면 Firebase 보안 규칙을 새로 게시해야 해요. (설정 → 규칙 복사 → Firebase 콘솔 Realtime Database 규칙에 붙여 넣고 게시)</p>' : '');
      if (!T.students().length) {
        el.innerHTML = '<div class="card">' + head + '<div class="empty"><b>👥</b>명단이 아직 없어요. <b>명단·모둠</b>에서 먼저 올려 주세요.</div></div>';
        return wireHead();
      }
      if (view === 'month') return monthView(el, head);
      dayView(el, head);
    }
  };

  function wireHead() {
    document.querySelectorAll('#p-att .seg button[data-v]').forEach((b) => { b.onclick = () => { view = b.dataset.v; T.render(); }; });
    $('aday').onchange = () => { day = $('aday').value || todayStr(); T.render(); };
  }

  /* ---------- 📅 하루 ---------- */
  function dayView(el, head) {
    const st = T.students(), off = offOf(day);
    const cnt = { abs: 0, late: 0, early: 0, out: 0 };
    st.forEach((s) => { const x = attOf(att(), s.sid, day); if (x) cnt[x.t]++; });
    const present = st.length - cnt.abs;
    const cards = st.map((s) => {
      const x = attOf(att(), s.sid, day);
      return '<button class="att-stu' + (x ? ' t-' + x.t + (x.r === 'ok' ? ' r-ok' : '') : '') + '" data-s="' + s.sid + '">' +
        '<span class="no">' + s.no + '</span><span class="nm">' + esc(s.name) + '</span>' +
        '<span class="st">' + (x ? T_ICON[x.t] + ' ' + esc(attLabel(x)) : '✅ 출석') + '</span>' +
        (x && x.why ? '<small class="why">' + esc(x.why) + '</small>' : '') +
        moodTag(s.sid, day) + '</button>';
    }).join('');
    const list = st.filter((s) => attOf(att(), s.sid, day));
    const moodN = st.filter((s) => moodOf(mood(), s.sid, day)).length, care = st.filter((s) => moodCare(moodOf(mood(), s.sid, day))), ask = st.filter((s) => moodWhy(moodOf(mood(), s.sid, day)) === 'ask');
    el.innerHTML = '<div class="card">' + head +
      '<p class="muted small">' + esc(dLabel(day)) + (day === todayStr() ? ' (오늘)' : '') + (off ? ' · 🌙 <b>' + esc(off) + '</b> (학교 안 가는 날)' : '') + '</p>' +
      '<div class="row att-sum"><span class="chip">재적 ' + st.length + '명</span><span class="chip ok">출석 ' + present + '명</span>' +
      TK.map((k) => (cnt[k] ? '<span class="chip att-' + k + '">' + T_ICON[k] + ' ' + ATT_T[k][0] + ' ' + cnt[k] + '</span>' : '')).join('') +
      (moodN || care.length ? '<span class="chip md-chip" title="마음 쑥쑥 글쓰기에서 오늘 마음을 기록한 학생">💭 감정 출석 ' + moodN + '/' + st.length + '</span>' : '') +
      (care.length ? '<span class="chip md-care" title="이유 글까지 보고 골랐어요(친구·가족·아픔·혼남 같은 일)">🫂 마음 살피기 ' + care.map((s) => esc(s.name)).join(', ') + '</span>' : '') +
      (ask.length ? '<span class="chip md-ask" title="화남·슬픔이 강한데 이유가 없거나, 글만으로는 알기 어려워요">❔ 이유 확인 ' + ask.map((s) => esc(s.name)).join(', ') + '</span>' : '') +
      '<span class="grow"></span><button class="btn sm ghost" id="aToday"' + (day === todayStr() ? ' disabled' : '') + '>오늘로</button></div>' +
      '<p class="hint small muted">아무것도 안 누르면 <b>출석</b>이에요. 결석·지각·조퇴·결과인 학생만 눌러서 종류와 사유를 적어 주세요. 🤒 결석한 학생은 그날 <b>모둠 점수 계산에서 빠져요</b>(지각·조퇴는 그대로).</p>' +
      '<div class="att-grid">' + cards + '</div>' +
      (list.length ? '<h3 class="sub">이날 기록</h3><table class="tbl"><thead><tr><th>번호</th><th>이름</th><th>구분</th><th>사유</th><th class="noprint"></th></tr></thead><tbody>' +
        list.map((s) => { const x = attOf(att(), s.sid, day); return '<tr data-s="' + s.sid + '" class="att-row"><td>' + s.no + '</td><td>' + esc(s.name) + '</td><td><span class="chip att-' + x.t + '">' + T_ICON[x.t] + ' ' + esc(attLabel(x)) + '</span></td><td>' + esc(x.why || '') + '</td><td class="noprint"><button class="btn sm ghost x-del" data-del="' + s.sid + '|' + day + '" title="이 기록 지우기">🗑</button>' + docBtn(s.sid, day, x) + '</td></tr>'; }).join('') + '</tbody></table>' : '') +
      '</div>';
    wireHead();
    $('aToday').onclick = () => { day = todayStr(); T.render(); };
    el.querySelectorAll('.att-stu[data-s], .att-row[data-s]').forEach((b) => { b.onclick = () => attModal(b.dataset.s, day); });
    wireDel(el);
  }

  /** 💭 칸 아래 감정 한 줄 (감정 출석 안 했으면 흐리게 '💭 –') */
  function moodTag(sid, d) {
    if (T.moodDenied) return '';
    const m = moodOf(mood(), sid, d);
    if (!m) return Object.keys(mood()[d] || {}).length ? '<small class="md none">💭 아직</small>' : '';
    return '<small class="md md-' + m.c + (moodCare(m) ? ' care' : '') + '" title="' + esc(moodLevel(m) + (m.r ? ' · ' + m.r : '')) + '">' + esc(moodLabel(m)) + (m.r ? ' · ' + esc(m.r) : '') + '</small>';
  }
  /** 학생 창 맨 위: 오늘 마음 (강도·이유 모두 — 선생님만 봄) */
  function moodBox(sid, d) {
    const m = moodOf(mood(), sid, d); if (!m) return '';
    const t = m.at ? new Date(m.at) : null;
    return '<div class="md-box md-' + m.c + '"><b>💭 ' + esc(moodLabel(m)) + '</b>' + (moodLevel(m) ? ' <span class="muted small">' + esc(moodLevel(m)) + '</span>' : '') +
      (t ? ' <span class="muted small">' + pad2(t.getHours()) + ':' + pad2(t.getMinutes()) + ' 기록</span>' : '') +
      (m.r ? '<p>' + esc(m.r) + '</p>' : '<p class="muted small">이유는 적지 않았어요.</p>') + '<small class="muted">마음 쑥쑥 글쓰기에서 학생이 기록 · 선생님만 봐요</small></div>';
  }

  /* ---------- 한 학생 · 한 날 적기 ---------- */
  /** 기록 지우기(= 출석으로). days 의 그 학생 칸을 한 번에 */
  async function delDays(sid, days, msg) {
    const up = {}; days.forEach((x) => { up['att/' + x + '/' + sid] = null; });
    await T.upd('', up, msg);
  }

  function attModal(sid, d) {
    const s = T.students(true).find((x) => x.sid === sid); if (!s) return;
    const old = attOf(att(), sid, d);
    let t = old ? old.t : 'abs', r = old ? old.r : 'sick';   // 기록이 없는 학생을 누르면 대개 결석이라 결석부터 골라 둔다
    // 같이 넣은 기간(g)의 날들 — 기간 고치기·한 번에 지우기용
    const grp = old && old.g ? Object.keys(att()).filter((x) => ((att()[x] || {})[sid] || {}).g === old.g).sort() : [];
    const from0 = grp.length > 1 ? grp[0] : d, until0 = grp.length > 1 ? grp[grp.length - 1] : d;
    const m = T.modal('<h3>' + s.no + '번 ' + esc(s.name) + ' <small class="muted">' + esc(dLabel(d)) + '</small></h3>' + moodBox(sid, d) +
      '<div class="field"><span>구분</span><div class="seg wide" id="at"><button data-t="">✅ 출석</button>' + TK.map((k) => '<button data-t="' + k + '">' + T_ICON[k] + ' ' + ATT_T[k][0] + '</button>').join('') + '</div></div>' +
      '<div id="more">' +
      '<div class="field"><span>사유</span><div class="seg wide" id="ar">' + RK.map((k) => '<button data-r="' + k + '">' + ATT_R[k][0] + '</button>').join('') + '</div></div>' +
      '<div class="field"><span>사유 적기 (선택 · 선생님만 봐요)</span><div class="row rs">' + QUICK.map(([w, rk]) => '<button type="button" class="btn sm" data-q="' + esc(w) + '" data-qr="' + rk + '">' + esc(w) + '</button>').join('') + '</div>' +
      '<input id="aw" maxlength="40" value="' + esc(old && old.why || '') + '" placeholder="예) 감기로 병원 진료" style="margin-top:6px;width:100%"></div>' +
      '<div class="field" id="rangeBox"><span>📅 결석 기간 — 며칠부터 며칠까지 (하루면 시작·끝을 같게)</span>' +
        '<div class="att-range"><label class="ar-f"><span>시작</span><input type="date" id="af" value="' + from0 + '"></label><b class="ar-sep">~</b><label class="ar-f"><span>끝</span><input type="date" id="au" value="' + until0 + '"></label></div>' +
        '<p class="small muted" id="aCnt" style="margin:4px 0 0"></p></div>' +
      '</div>' +
      '<p class="small muted" id="aNote"></p>' +
      '<div class="row end att-foot">' +
        (old ? '<button type="button" class="btn sm red" id="aDel">🗑 ' + (grp.length > 1 ? '이날만 지우기' : '기록 지우기') + '</button>' : '') +
        (grp.length > 1 ? '<button type="button" class="btn sm red" id="aDelG">🗑 기간 ' + grp.length + '일 모두 지우기</button>' : '') +
        '<span class="grow"></span><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="aok">저장</button></div>', 'wide');
    /** 기간 안에서 실제로 넣을 날: 학교 가는 날만 (하루만 고른 경우는 그날 그대로) */
    const rangeDays = () => {
      const f = m.querySelector('#af').value || d, u = m.querySelector('#au').value || f;
      if (u < f) return { err: '끝나는 날이 시작하는 날보다 앞이에요.' };
      const out = [];
      for (let x = f, n = 0; x <= u; x = addDay(x, 1), n++) { if (n > 60) return { err: '기간은 두 달(60일) 안으로 골라 주세요.' }; if (f === u || !offOf(x)) out.push(x); }
      return { days: out };
    };
    const draw = () => {
      m.querySelectorAll('#at button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
      m.querySelectorAll('#ar button').forEach((b) => b.classList.toggle('on', b.dataset.r === r));
      m.querySelector('#more').classList.toggle('hidden', !t);
      m.querySelector('#rangeBox').classList.toggle('hidden', t !== 'abs');
      const rd = rangeDays();
      m.querySelector('#aCnt').textContent = rd.err ? '⚠️ ' + rd.err : '→ 학교 가는 날 ' + rd.days.length + '일 (주말·공휴일·쉬는 날은 빼고 넣어요)';
      m.querySelector('#aNote').textContent = !t ? '출석으로 저장하면 이날 기록이 지워져요.' : t === 'abs' ? '🤒 결석한 날은 모둠 점수 계산에서 이 학생 칸이 빠져요.' : '지각·조퇴·결과는 이날 하루만 적고, 모둠 점수 계산에 그대로 들어가요.';
    };
    m.querySelectorAll('#at button').forEach((b) => { b.onclick = () => { t = b.dataset.t; draw(); }; });
    m.querySelectorAll('#ar button').forEach((b) => { b.onclick = () => { r = b.dataset.r; draw(); }; });
    m.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { m.querySelector('#aw').value = b.dataset.q; r = b.dataset.qr; if (!t) t = 'abs'; draw(); }; });
    // 시작을 끝보다 뒤로 옮기면 끝도 따라오게
    m.querySelector('#af').onchange = () => { const f = m.querySelector('#af').value; if (f && m.querySelector('#au').value < f) m.querySelector('#au').value = f; draw(); };
    m.querySelector('#au').onchange = draw;
    draw();
    if (m.querySelector('#aDel')) m.querySelector('#aDel').onclick = async () => {
      await delDays(sid, [d], s.name + ' ' + dLabel(d) + ' 기록을 지웠어요. (출석)'); m.close();
    };
    if (m.querySelector('#aDelG')) m.querySelector('#aDelG').onclick = async () => {
      if (!(await ask(esc(s.name) + ' 학생의 ' + esc(dLabel(grp[0])) + '~' + esc(dLabel(grp[grp.length - 1])) + ' ' + grp.length + '일 기록을 모두 지울까요? (모두 출석으로)', '모두 지우기', true))) return;
      await delDays(sid, grp, grp.length + '일 기록을 지웠어요. (출석)'); m.close();
    };
    m.querySelector('#aok').onclick = async () => {
      const up = {};
      if (!t) {
        up['att/' + d + '/' + sid] = null;
      } else {
        const why = m.querySelector('#aw').value.trim().slice(0, 40);
        let ds = [d];
        if (t === 'abs') {
          const rd = rangeDays();
          if (rd.err) return toast(rd.err);
          if (!rd.days.length) return toast('그 기간에는 학교 가는 날이 없어요.');
          ds = rd.days;
          // 기간을 고치면: 예전 기간에서 빠진 날은 지운다 (이 칸의 날도 기간 밖으로 옮겼으면 지움)
          (grp.length > 1 ? grp : old ? [d] : []).forEach((x) => { if (ds.indexOf(x) < 0) up['att/' + x + '/' + sid] = null; });
        }
        // 여러 날이면 같은 g 로 묶는다(나중에 기간째 고치기·지우기). 하루면 g 를 뗀다
        const g = ds.length > 1 ? 'g' + Date.now().toString(36) : '';
        ds.forEach((x) => {
          const v = { t, r, at: Date.now() };
          if (why) v.why = why;
          if (g) v.g = g;
          up['att/' + x + '/' + sid] = v;
        });
      }
      const n = Object.keys(up).filter((k) => up[k]).length;
      await T.upd('', up, !t ? s.name + ' 출석으로 바꿨어요.' : s.name + ' ' + attLabel({ t, r }) + (n > 1 ? ' ' + n + '일' : '') + ' 저장했어요.');
      m.close();
    };
  }
  T.attModal = attModal;

  /** 결석 줄의 📄: 그 결석(이어진 날 모두) 신고서 한 장 — js/t-attdoc.js */
  const docBtn = (sid, d, x) => (x.t === 'abs' ? '<button class="btn sm ghost" data-doc="' + sid + '|' + d + '" title="이 결석의 신고서 뽑기">📄 신고서</button>' : '');

  /** 목록의 🗑: 그 한 날 기록만 지움(확인 한 번) · 📄: 신고서 */
  function wireDel(el) {
    el.querySelectorAll('[data-doc]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); const [sid, d] = b.dataset.doc.split('|'); T.attDoc({ sid, day: d }); }; });
    el.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async (e) => {
        e.stopPropagation();
        const [sid, d] = b.dataset.del.split('|'), x = attOf(att(), sid, d);
        if (!x || !(await ask(esc(T.name(sid)) + ' · ' + esc(dLabel(d)) + ' ' + esc(attLabel(x)) + ' 기록을 지울까요? (출석으로)', '지우기', true))) return;
        await delDays(sid, [d], '기록을 지웠어요. (출석)');
      };
    });
  }

  /* ---------- 🗓️ 월별 ---------- */
  /** 그 달의 학교 가는 날 + (쉬는 날이라도) 기록이 있는 날 */
  function monthDays(M) {
    const out = [], A = att();
    for (let x = M + '-01'; x.slice(0, 7) === M; x = addDay(x, 1)) if (!offOf(x) || Object.keys(A[x] || {}).length) out.push(x);
    return out;
  }
  /** 학생 한 명의 그 달 합계 */
  function tally(sid, ds) {
    const c = { abs_sick: 0, abs_unexc: 0, abs_etc: 0, abs_ok: 0, late: 0, early: 0, out: 0 };
    ds.forEach((d) => { const x = attOf(att(), sid, d); if (!x) return; if (x.t === 'abs') c['abs_' + x.r]++; else c[x.t]++; });
    return c;
  }
  const SUM_COLS = [['abs_sick', '질병결석'], ['abs_unexc', '미인정결석'], ['abs_etc', '기타결석'], ['abs_ok', '출석인정결석'], ['late', '지각'], ['early', '조퇴'], ['out', '결과']];

  /** 그 날이 속한 주의 월요일 (주 묶음의 열쇠) */
  const monOf = (d) => addDay(d, -((new Date(d + 'T00:00:00').getDay() + 6) % 7));
  /** 날짜들을 주(월~금)마다 묶는다 → [{mon, ds:[…]}] — 쉬는 날이 낀 주는 칸이 5개보다 적다 */
  function weeksOf(ds) {
    const out = [];
    ds.forEach((d) => { const m = monOf(d), last = out[out.length - 1]; if (last && last.mon === m) last.ds.push(d); else out.push({ mon: m, ds: [d] }); });
    return out;
  }
  /** '12/1~5' (달이 같으면 뒤쪽은 날만) */
  const wkRange = (a) => { const f = a[0], l = a[a.length - 1], md = (d) => Number(d.slice(5, 7)) + '/' + Number(d.slice(8)); return f === l ? md(f) : md(f) + '~' + (f.slice(5, 7) === l.slice(5, 7) ? Number(l.slice(8)) : md(l)); };

  /* 🖱️ 월별 표 말풍선: 칸에 마우스를 올리면 '3번 김○○ · 12월 15일(화)'가 바로 뜬다.
     body 바로 아래에 하나만 둔다(.t-main 의 통째 배율 zoom 밖 — 마우스 좌표 그대로 쓰려고). 손가락 화면에서는 안 뜬다. */
  let tipEl = null, tipCell = null, tipCol = null;
  function tipHide() {
    if (tipEl) tipEl.hidden = true;
    if (tipCol) tipCol.classList.remove('hc');
    tipCell = tipCol = null;
  }
  function tipShow(td, e) {
    if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'att-tip'; tipEl.setAttribute('aria-hidden', 'true'); document.body.appendChild(tipEl); }
    if (td !== tipCell) {
      const p = td.dataset.tip.split('|');
      tipEl.innerHTML = '<b>' + esc(p[0]) + '</b><span>' + esc(p[1]) + '</span>' + (p[2] ? '<em>' + esc(p.slice(2).join('|')) + '</em>' : '');
      if (tipCol) tipCol.classList.remove('hc');
      tipCol = td.closest('table').querySelector('th[data-d="' + td.dataset.c.split('|')[1] + '"]');
      if (tipCol) tipCol.classList.add('hc');
      tipCell = td; tipEl.hidden = false;
    }
    // 마우스 오른쪽 위에, 화면 밖으로 나가면 안쪽으로
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight, W = window.innerWidth;
    let x = e.clientX + 14, y = e.clientY - h - 12;
    if (x + w > W - 8) x = e.clientX - w - 14;
    if (y < 8) y = e.clientY + 18;
    tipEl.style.left = Math.max(8, x) + 'px'; tipEl.style.top = y + 'px';
  }
  function wireTip(tbl) {
    tipHide();
    if (!tbl) return;
    tbl.addEventListener('mousemove', (e) => { const td = e.target.closest && e.target.closest('td[data-tip]'); if (td) tipShow(td, e); else tipHide(); });
    tbl.addEventListener('mouseleave', tipHide);
    tbl.addEventListener('click', tipHide);   // 칸을 누르면 창이 뜨니 말풍선은 치운다
  }

  function monthView(el, head) {
    const M = day.slice(0, 7), ds = monthDays(M), st = T.students();
    const wks = weeksOf(ds), wkCls = {};
    wks.forEach((w, i) => w.ds.forEach((d, j) => { wkCls[d] = (j ? '' : ' wk') + (i % 2 ? ' wk2' : ''); }));
    const recs = [];
    ds.forEach((d) => st.forEach((s) => { const x = attOf(att(), s.sid, d); if (x) recs.push({ d, s, x }); }));
    el.innerHTML = '<div class="card">' + head +
      '<p class="muted small">' + esc(monthLabel(M)) + ' · 학교 가는 날 ' + ds.filter((d) => !offOf(d)).length + '일 · 칸을 누르면 그날 기록을 고쳐요 · 기호: 사유 한 글자(질병·미인정·기타·출석<b>인</b>정) + 종류 한 글자(<b>결</b>석·<b>지</b>각·<b>조</b>퇴·결<b>과</b>)</p>' +
      '<div class="row tools noprint"><span class="grow"></span><button class="btn sm primary" id="aDoc">📄 결석신고서 뽑기</button><button class="btn sm" id="aPrint">🖨 인쇄</button><button class="btn sm ghost" id="aCsv">📥 CSV</button></div>' +
      // 머리 두 줄: 윗줄 = 주 묶음(1주 · 12/1~5), 아랫줄 = 날짜·요일. 주가 바뀌는 칸(wk)에 굵은 세로줄
      '<div class="tbl-wrap att-wrap"><table class="tbl att-tbl"><thead><tr><th class="sticky" rowspan="2">번호</th><th class="sticky n" rowspan="2">이름</th>' +
      wks.map((w, i) => '<th class="wkh wk' + (i % 2 ? ' wk2' : '') + '" colspan="' + w.ds.length + '" title="' + esc(wkRange(w.ds)) + '">' + (i + 1) + '주' + (w.ds.length > 2 ? '<small> · ' + esc(wkRange(w.ds)) + '</small>' : '') + '</th>').join('') +
      SUM_COLS.map(([, n], i) => '<th class="sum' + (i ? '' : ' wk') + '" rowspan="2">' + n.replace('결석', '<br>결석') + '</th>').join('') + '</tr><tr>' +
      ds.map((d) => '<th class="dcol' + wkCls[d] + (offOf(d) ? ' offd' : '') + (d === todayStr() ? ' today' : '') + '" data-d="' + d + '">' + Number(d.slice(8)) + '<br><small>' + WD[new Date(d + 'T00:00:00').getDay()] + '</small></th>').join('') +
      '</tr></thead><tbody>' +
      st.map((s) => {
        const c = tally(s.sid, ds);
        return '<tr><td class="sticky">' + s.no + '</td><td class="sticky n">' + esc(s.name) + '</td>' +
          ds.map((d) => { const x = attOf(att(), s.sid, d);
            // data-tip = 마우스를 올리면 바로 뜨는 말풍선 글(몇 번 누구 · 날짜 · 기록). 브라우저 기본 title 은 1초쯤 늦게 떠서 안 쓴다
            return '<td class="ac' + wkCls[d] + (x ? ' att-' + x.t + (x.r === 'ok' ? ' r-ok' : '') : '') + (offOf(d) ? ' offd' : '') + '" data-c="' + s.sid + '|' + d + '" data-tip="' + esc(s.no + '번 ' + s.name + '|' + dLabel(d) + '|' + (x ? attLabel(x) + (x.why ? ' · ' + x.why : '') : '')) + '">' + (x ? attShort(x) : '') + '</td>'; }).join('') +
          SUM_COLS.map(([k], i) => '<td class="sum' + (i ? '' : ' wk') + '">' + (c[k] || '') + '</td>').join('') + '</tr>';
      }).join('') + '</tbody></table></div>' +
      '<h3 class="sub">사유 목록 (' + recs.length + '건)</h3>' +
      (recs.length ? '<table class="tbl"><thead><tr><th>날짜</th><th>번호</th><th>이름</th><th>구분</th><th>사유</th><th class="noprint"></th></tr></thead><tbody>' +
        recs.map((o) => '<tr class="att-row" data-c="' + o.s.sid + '|' + o.d + '"><td>' + esc(dLabel(o.d)) + '</td><td>' + o.s.no + '</td><td>' + esc(o.s.name) + '</td><td><span class="chip att-' + o.x.t + '">' + esc(attLabel(o.x)) + '</span></td><td>' + esc(o.x.why || '') + '</td><td class="noprint"><button class="btn sm ghost x-del" data-del="' + o.s.sid + '|' + o.d + '" title="이 기록 지우기">🗑</button>' + docBtn(o.s.sid, o.d, o.x) + '</td></tr>').join('') + '</tbody></table>'
        : '<p class="muted small">이 달은 모두 출석이에요. 🎉</p>') +
      '</div>';
    wireHead();
    el.querySelectorAll('[data-c]').forEach((c) => { c.onclick = () => { const [sid, d] = c.dataset.c.split('|'); attModal(sid, d); }; });
    wireDel(el);
    wireTip(el.querySelector('.att-tbl'));
    $('aDoc').onclick = () => T.attDoc({ M });
    $('aPrint').onclick = () => window.print();
    $('aCsv').onclick = () => {
      const rows = [['번호', '이름'].concat(ds.map((d) => d.slice(5).replace('-', '/')), SUM_COLS.map(([, n]) => n))];
      st.forEach((s) => { const c = tally(s.sid, ds); rows.push([s.no, s.name].concat(ds.map((d) => attShort(attOf(att(), s.sid, d))), SUM_COLS.map(([k]) => c[k]))); });
      rows.push([]); rows.push(['날짜', '번호', '이름', '구분', '사유']);
      recs.forEach((o) => rows.push([o.d, o.s.no, o.s.name, attLabel(o.x), o.x.why || '']));
      download((T.d.meta.name || '체크보드') + '_출석부_' + M + '.csv', toCSV(rows), 'text/csv;charset=utf-8');
    };
  }
})();
