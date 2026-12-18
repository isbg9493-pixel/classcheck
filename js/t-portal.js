/**
 * 우리반 체크보드 — 교사 화면 🏫 학급 (학급 포털 관리)
 *
 * 학생 화면의 🏠 오늘 · 🏫 우리 반 · 📒 내 기록에 보이는 것을 여기서 넣고 살핀다.
 *   🗓️ 시간표·급식 : 요일 기본 시간표 + 하루만 바꾸기 / 급식은 나이스(NEIS)에서 주 단위로 가져오거나 직접 쓰기
 *   🧹 1인 1역     : 역할 목록(아이콘·이름·인원) · 주마다 돌아가기 또는 고정 · 오늘 '했어요' 현황
 *   💌 칭찬 우체통  : 오고 간 칭찬 전체 보기(누가 → 누구 · 비밀 친구도)·지우기·+1 MKL · 아직 칭찬을 못 받은 학생
 *   📅 달력        : 일정·D-day
 *   📮 건의함      : 학급 건의·회의 안건·선생님께만 → 답장 · 안건은 투표로 만들기
 *   🗳️ 투표        : 만들기 · 실시간 수(누가 무엇을 골랐는지는 보여 주지 않음) · 마감하면 결과 발표
 *
 * 고치는 칸은 모두 창(T.modal)으로 — 페이지는 데이터가 올 때마다 다시 그려져서 쓰던 글이 지워지기 때문.
 * 데이터: portal/… (CLAUDE.md §3-1). 급식 자동 채우기(T.mealSync)는 t-core 가 portal 을 받을 때마다 부른다(어느 메뉴에 있든).
 */
(function () {
  'use strict';
  // 이 화면 안에서 먼저 찾는 $ (2026-12-12): 같은 id(add·cp·csv·pw…)가 다른 메뉴 화면에도 있어서, 문서 전체에서 찾으면 먼저 그려진 남의 단추에 동작이 붙었다(상점 [＋ 품목 추가]가 안 눌림)
  const $ = (id) => { const pg = document.getElementById('p-portal'); return (pg && pg.querySelector('[id="' + id + '"]')) || document.getElementById(id); };
  const D = () => T.d.portal || {};
  const today = () => todayStr();
  const SEC = [['tt', '🗓️ 시간표·급식'], ['jobs', '🧹 1인 1역'], ['praise', '💌 칭찬'], ['cal', '📅 달력'], ['box', '📮 건의함'], ['vote', '🗳️ 투표']];
  const X = () => T.portalX || { secs: [], render: {} };   // 🎲 뽑기 · 💬 채팅방 · 📌 게시판 (t-tools.js — 못 불러와도 나머지는 그대로)
  let sec = 'tt', week = null, calM = null, calView = store.get('pcal', 'cal');   // calView: 달력 | 목록   // week = 급식을 보는 주의 월요일
  const up = (obj, msg) => { const p = T.upd('', obj, msg); p.catch(() => {}); return p; };   // 그냥 부른 곳에서 실패해도(안내는 T.upd 가 함) 오류로 남지 않게
  const WD5 = ['월', '화', '수', '목', '금'];

  /* ----- 세는 것 (🏠 오늘 화면 알림에도 씀) ----- */
  const praiseWait = () => Object.keys(D().praise || {}).map((k) => Object.assign({ pid: k }, D().praise[k])).filter((p) => p.st !== 'sent').sort((a, b) => a.at - b.at);
  const suggAll = () => { const out = []; Object.entries(D().suggest || {}).forEach(([sid, o]) => Object.entries(o || {}).forEach(([id, s]) => out.push(Object.assign({ sid, id }, s)))); return out.sort((a, b) => b.at - a.at); };
  /** praise = 아직 안 본 칭찬(이 기기에서 💌 칭찬을 마지막으로 연 뒤에 온 것 + 예전 방식으로 기다리는 것) */
  T.portalCount = () => { const seen = store.get('pr_seen', 0); return { praise: Object.values(D().praise || {}).filter((p) => p && (p.st !== 'sent' || p.at > seen)).length, box: suggAll().filter((s) => !s.re).length, chat: T.chatWait ? T.chatWait() : 0 }; };
  T.portalOpen = (s) => { sec = s; T._changedAt = Date.now(); T.go('portal'); };
  T.portalSec = () => sec;   // 지금 보는 칸 (t-menu.js 가 메뉴에 불을 켤 때)

  T.pages.portal = {
    render(el) {
      // 칸 사이 이동은 위 둘째 줄 메뉴(t-menu.js #subnav)가 한다 — 예전의 9칸 줄(pvSeg)은 없앴다
      el.innerHTML =
        (T.portalDenied ? '<p class="warn-text">⚠️ 이 기능을 쓰려면 Firebase 보안 규칙을 새로 게시해야 해요. (관리 → 설정 → 규칙 복사)</p>' : '') +
        '<div class="card pv" id="pv"></div>';
      (Object.assign({ tt: ttSec, jobs: jobsSec, praise: praiseSec, cal: calSec, box: boxSec, vote: voteSec, ins: (e) => (T.insightSec ? T.insightSec(e) : ttSec(e)) }, X().render)[sec] || ttSec)($('pv'));
    }
  };

  /* ================= 🗓️ 시간표·급식 ================= */
  function ttSec(el) {
    const tt = D().tt || {}, base = tt.base || {};
    const rows = Math.max(6, ...[1, 2, 3, 4, 5].map((w) => PORTAL.splitTT(base[w]).length));
    const mon = week || PORTAL.mondayOf(today());
    const days = [0, 1, 2, 3, 4].map((i) => PORTAL.addDays(mon, i));
    const ov = Object.keys(tt.day || {}).filter((d) => d >= today()).sort();
    const sch = (D().cfg || {}).school;
    let h = '<div class="row between"><h3>요일 시간표</h3><div class="row"><button class="btn sm" id="ttSub">🚶 전담·강사 수업</button><button class="btn sm" id="ttDay">📅 하루만 바꾸기</button><button class="btn sm primary" id="ttEdit">✏️ 시간표 고치기</button></div></div>' +
      '<div class="tbl-wrap"><table class="tbl tt"><tr><th></th>' + WD5.map((w) => '<th>' + w + '</th>').join('') + '</tr>';
    for (let r = 0; r < rows; r++) h += '<tr><th>' + (r + 1) + '</th>' + [1, 2, 3, 4, 5].map((w) => { const x = PORTAL.splitTT(base[w])[r] || '', si = PORTAL.subOf(tt, x); return '<td' + (si ? ' class="mv"' : '') + '>' + esc(x) + (si ? '<small>' + esc([si.kind, si.room].filter(Boolean).join(' · ')) + '</small>' : '') + '</td>'; }).join('') + '</tr>';
    h += '</table></div>' + (Object.keys(base).length ? '' : '<p class="muted small">아직 시간표가 없어요. [시간표 고치기]로 넣어 주세요.</p>') +
      (ov.length ? '<p class="small"><b>하루만 바꾼 날</b> ' + ov.map((d) => '<span class="chip">' + esc(PORTAL.shortDay(d)) + ' ' + esc(PORTAL.splitTT(tt.day[d]).join('·')) + ' <button class="x" data-ttx="' + d + '" title="지우기">✕</button></span>').join(' ') + '</p>' : '');
    h += '<hr><div class="row between"><h3>🍚 급식 <small class="muted">' + esc(PORTAL.shortDay(days[0])) + ' ~ ' + esc(PORTAL.shortDay(days[4])) + '</small></h3><div class="row">' +
      '<button class="btn sm" id="mPrev">◀</button><button class="btn sm" id="mNext">▶</button><button class="btn sm" id="mEdit">✏️ 직접 쓰기</button><button class="btn sm primary" id="mNeis">🔄 나이스에서 가져오기</button></div></div>' +
      '<p class="small muted">' + (sch ? '🏫 ' + esc(sch.n) + ' · 선생님 화면이 열리면 이번 주·다음 주 급식을 저절로 채워요. ' : '학교를 정하면 나이스(NEIS)에서 급식을 저절로 가져와요. ') + '<button class="btn sm ghost" id="mSchool">' + (sch ? '학교 바꾸기' : '🏫 학교 정하기') + '</button></p>' +
      '<div class="meal-week">' + days.map((d, i) => '<div class="meal-day' + (d === today() ? ' today' : '') + '"><b>' + WD5[i] + ' <small>' + Number(d.slice(8)) + '일</small></b>' + (((D().meal || {})[d]) ? '<ul>' + D().meal[d].split('\n').map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '<span class="muted small">없음</span>') + '</div>').join('') + '</div>';
    el.innerHTML = h;
    $('ttEdit').onclick = ttEdit; $('ttDay').onclick = () => ttDayEdit(); $('ttSub').onclick = ttSubEdit;
    el.querySelectorAll('[data-ttx]').forEach((b) => (b.onclick = () => up({ ['portal/tt/day/' + b.dataset.ttx]: null }, '지웠어요.')));
    $('mPrev').onclick = () => { week = PORTAL.addDays(mon, -7); T.render(); };
    $('mNext').onclick = () => { week = PORTAL.addDays(mon, 7); T.render(); };
    $('mEdit').onclick = () => mealEdit(days);
    $('mSchool').onclick = schoolPick;
    $('mNeis').onclick = () => { if (!sch) { schoolPick(); return; } fetchMeals(mon, true).then((n) => toast(n ? '🍚 급식 ' + n + '일치를 가져왔어요.' : '나이스에 이 주 급식 정보가 없어요.'), (e) => toast('가져오지 못했어요: ' + (e.message || e) + ' — 직접 쓰기를 써 주세요.', 5000)); };
  }
  function ttEdit() {
    const base = (D().tt || {}).base || {}, R = 7;
    let g = '<table class="tbl tt edit"><tr><th></th>' + WD5.map((w) => '<th>' + w + '</th>').join('') + '</tr>';
    for (let r = 0; r < R; r++) g += '<tr><th>' + (r + 1) + '</th>' + [1, 2, 3, 4, 5].map((w) => '<td><input data-w="' + w + '" data-r="' + r + '" maxlength="8" value="' + esc(PORTAL.splitTT(base[w])[r] || '') + '"></td>').join('') + '</tr>';
    const m = T.modal('<h3>✏️ 요일 시간표</h3><p class="small muted">과목 이름을 짧게 써요(국어·수학·창체…). 빈칸은 그 교시 없음.</p><div class="tbl-wrap">' + g + '</table></div>' +
      '<div class="row end" style="margin-top:12px"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="ttSave">저장</button></div>', 'wide');
    m.querySelector('#ttSave').onclick = () => {
      const v = {};
      [1, 2, 3, 4, 5].forEach((w) => { const a = []; m.querySelectorAll('input[data-w="' + w + '"]').forEach((i) => (a[Number(i.dataset.r)] = i.value.replace(/,/g, ' ').trim())); const s = PORTAL.splitTT(a.join(',')).join(','); if (s) v[w] = s; });
      up({ 'portal/tt/base': Object.keys(v).length ? v : null }, '시간표를 저장했어요.').then(() => m.close(), () => {});
    };
  }
  /** 🚶 전담·강사 수업: 과목마다 담임/전담/강사 + 가는 곳. 학생 🏠 오늘 시간표에 '전담 · 🚶 영어실'로 보인다 */
  function ttSubEdit() {
    const tt = D().tt || {}, names = PORTAL.subjectsOf(tt);
    PORTAL.subList(tt).forEach((s) => { if (names.indexOf(s.n) < 0) names.push(s.n); });
    const row = (n) => { const s = PORTAL.subList(tt).find((x) => x.n === n) || {};
      return '<tr><td><input class="sbN" maxlength="8" value="' + esc(n) + '" placeholder="과목"></td><td><select class="sbK"><option value="">담임</option><option value="sp"' + (s.k === 'sp' ? ' selected' : '') + '>전담</option><option value="in"' + (s.k === 'in' ? ' selected' : '') + '>강사</option></select></td>' +
        '<td><input class="sbR" maxlength="12" value="' + esc(s.room || '') + '" placeholder="예) 영어실, 강당"></td></tr>'; };
    const m = T.modal('<h3>🚶 전담·강사 수업</h3><p class="small muted">전담·강사 선생님 수업을 표시하고, 다른 곳으로 가야 하면 가는 곳을 써요. 학생 🏠 오늘 시간표에 보여요.<br>과목 이름은 시간표 칸의 글과 같아야 해요. 같은 과목인데 어떤 날만 전담이면 시간표에 \'체육(전담)\'처럼 이름을 나눠 써 주세요.</p>' +
      '<div class="tbl-wrap"><table class="tbl sub-edit"><tr><th>과목</th><th>누가</th><th>가는 곳 (교실이면 비워요)</th></tr><tbody id="sbB">' + (names.length ? names.map(row).join('') : row('')) + '</tbody></table></div>' +
      '<div class="row" style="margin-top:8px"><button class="btn sm ghost" id="sbAdd">＋ 과목 줄 더하기</button></div>' +
      '<div class="row end" style="margin-top:12px"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="sbS">저장</button></div>', 'wide');
    m.querySelector('#sbAdd').onclick = () => m.querySelector('#sbB').insertAdjacentHTML('beforeend', row(''));
    m.querySelector('#sbS').onclick = () => {
      const v = {}; let i = 0;
      m.querySelectorAll('#sbB tr').forEach((tr) => {
        const n = tr.querySelector('.sbN').value.replace(/,/g, ' ').trim(), k = tr.querySelector('.sbK').value, room = tr.querySelector('.sbR').value.trim();
        if (n && (k || room)) { const o = { n }; if (k) o.k = k; if (room) o.room = room; v['s' + (++i)] = o; }   // 담임 수업·장소 없음은 저장하지 않는다
      });
      up({ 'portal/tt/sub': i ? v : null }, '저장했어요.').then(() => m.close(), () => {});
    };
  }
  function ttDayEdit() {
    const m = T.modal('<h3>📅 하루만 바꾸기</h3><p class="small muted">행사·시간표 변경이 있는 날만 따로 넣어요. 그날이 지나면 요일 시간표로 돌아가요.</p>' +
      '<label class="field"><span>날짜</span><input type="date" id="tdD" value="' + today() + '"></label>' +
      '<label class="field"><span>그날 시간표 (쉼표로 나눠요)</span><input id="tdV" style="width:100%" maxlength="80"></label>' +
      '<div class="row end"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="tdS">저장</button></div>');
    const fill = () => { m.querySelector('#tdV').value = PORTAL.ttOf(D().tt, m.querySelector('#tdD').value).join(', '); };
    fill(); m.querySelector('#tdD').onchange = fill;
    m.querySelector('#tdS').onclick = () => {
      const d = m.querySelector('#tdD').value, s = PORTAL.splitTT(m.querySelector('#tdV').value).join(',');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !s) { toast('날짜와 시간표를 넣어 주세요.'); return; }
      up({ ['portal/tt/day/' + d]: s.slice(0, 120) }, '저장했어요.').then(() => m.close(), () => {});
    };
  }
  function mealEdit(days) {
    const m = T.modal('<h3>🍚 급식 직접 쓰기</h3><p class="small muted">한 줄에 하나씩. 비우면 그날 급식 정보를 지워요.</p><div class="meal-edit">' +
      days.map((d, i) => '<label class="field"><span>' + WD5[i] + ' ' + esc(PORTAL.shortDay(d)) + '</span><textarea rows="6" data-d="' + d + '">' + esc((D().meal || {})[d] || '') + '</textarea></label>').join('') + '</div>' +
      '<div class="row end"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="meS">저장</button></div>', 'wide');
    m.querySelector('#meS').onclick = () => {
      const o = {}; m.querySelectorAll('textarea[data-d]').forEach((t) => { const v = PORTAL.cleanMeal(t.value).slice(0, 400); o['portal/meal/' + t.dataset.d] = v || null; });
      up(o, '급식을 저장했어요.').then(() => m.close(), () => {});
    };
  }

  /* ----- 나이스(NEIS) 열린 데이터: 선생님 브라우저가 직접 부른다(서버 없음). 키가 없으면 한 번에 5줄까지 → 급식 한 주(5일)는 된다 ----- */
  async function neis(svc, params) {
    const key = await T.FB.get('tsecret/neis').catch(() => null);
    const q = Object.assign({ Type: 'json', pIndex: 1, pSize: key ? 100 : 5 }, params); if (key) q.KEY = key;
    const url = 'https://open.neis.go.kr/hub/' + svc + '?' + Object.keys(q).map((k) => k + '=' + encodeURIComponent(q[k])).join('&');
    const r = await fetch(url); if (!r.ok) throw new Error('나이스 응답 ' + r.status);
    const j = await r.json();
    if (j[svc]) return (j[svc][1] || {}).row || [];
    const code = (j.RESULT || {}).CODE || '';
    if (code === 'INFO-200') return [];   // 해당 자료 없음
    throw new Error((j.RESULT || {}).MESSAGE || '알 수 없는 응답');
  }
  T._neis = neis;
  /** 그 주(월~금) 중식을 가져와 저장. overwrite=false 면 비어 있는 날만 채운다(직접 고친 급식을 덮지 않게). 돌려줌: 저장한 날 수 */
  async function fetchMeals(mon, overwrite) {
    const sch = (D().cfg || {}).school; if (!sch) return 0;
    const ymd8 = (d) => d.replace(/-/g, '');
    const rows = await neis('mealServiceDietInfo', { ATPT_OFCDC_SC_CODE: sch.o, SD_SCHUL_CODE: sch.c, MMEAL_SC_CODE: 2, MLSV_FROM_YMD: ymd8(mon), MLSV_TO_YMD: ymd8(PORTAL.addDays(mon, 4)) });
    const o = {};
    rows.forEach((r) => {
      const y = String(r.MLSV_YMD || ''), d = y.slice(0, 4) + '-' + y.slice(4, 6) + '-' + y.slice(6, 8), v = PORTAL.cleanMeal(r.DDISH_NM).slice(0, 400);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && v && (overwrite || !(D().meal || {})[d])) o['portal/meal/' + d] = v;
    });
    if (Object.keys(o).length) await T.FB.update('', o);
    return Object.keys(o).length;
  }
  /** 🔁 급식 자동 채우기: 학교가 정해져 있고 이번 주·다음 주에 빈 날이 있으면 한 번씩만 가져온다(이 화면이 열려 있는 동안 주마다 한 번) */
  const tried = {};
  T.mealSync = () => {
    if (!(D().cfg || {}).school || T.portalDenied) return;
    const m0 = PORTAL.mondayOf(today());
    [m0, PORTAL.addDays(m0, 7)].forEach((mon) => {
      if (tried[mon]) return;
      const miss = [0, 1, 2, 3, 4].some((i) => { const d = PORTAL.addDays(mon, i); return d >= today() && !(D().meal || {})[d] && !offDay(d, T.d.meta); });
      if (!miss) return;
      tried[mon] = true;
      fetchMeals(mon, false).catch(() => {});   // 못 가져오면 조용히 — 직접 쓰기·[가져오기] 단추가 있음
    });
  };
  function schoolPick() {
    const sch = (D().cfg || {}).school;
    const m = T.modal('<h3>🏫 우리 학교 정하기</h3><p class="small muted">나이스(NEIS) 열린 데이터에서 학교를 찾아요. 한 번만 정하면 급식을 저절로 가져와요.</p>' +
      '<div class="row"><input id="scQ" placeholder="학교 이름 (예: 한려초)" value="' + esc(sch ? sch.n : '') + '" style="flex:1"><button class="btn primary" id="scGo">찾기</button></div><div id="scR" class="sc-list"></div>' +
      '<details style="margin-top:12px"><summary class="small">나이스 인증키 (선택)</summary><p class="small muted">키가 없어도 급식 한 주는 가져올 수 있어요. 안 될 때만 open.neis.go.kr 에서 무료 인증키를 받아 넣어 주세요. 선생님만 읽을 수 있는 곳에 저장돼요.</p>' +
      '<div class="row"><input id="scK" placeholder="인증키" style="flex:1"><button class="btn sm" id="scKS">키 저장</button></div></details>' +
      '<div class="row end" style="margin-top:12px">' + (sch ? '<button class="btn ghost" id="scX">학교 지우기</button>' : '') + '<button class="btn" data-close>닫기</button></div>');
    m.querySelector('#scGo').onclick = async () => {
      const q = m.querySelector('#scQ').value.trim(); if (q.length < 2) { toast('학교 이름을 두 글자 이상 써 주세요.'); return; }
      const box = m.querySelector('#scR'); box.innerHTML = '<p class="muted small">찾는 중…</p>';
      try {
        const rows = await neis('schoolInfo', { SCHUL_NM: q });
        box.innerHTML = rows.length ? rows.map((r, i) => '<button class="sc-item" data-i="' + i + '"><b>' + esc(r.SCHUL_NM) + '</b><small>' + esc(r.ORG_RDNMA || r.ATPT_OFCDC_SC_NM || '') + '</small></button>').join('') : '<p class="muted small">찾지 못했어요. 이름을 더 정확히 써 보세요.</p>';
        box.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => {
          const r = rows[Number(b.dataset.i)];
          up({ 'portal/cfg/school': { o: String(r.ATPT_OFCDC_SC_CODE), c: String(r.SD_SCHUL_CODE), n: String(r.SCHUL_NM).slice(0, 30) } }, '🏫 ' + r.SCHUL_NM + ' 로 정했어요.').then(() => { m.close(); Object.keys(tried).forEach((k) => delete tried[k]); T.mealSync(); }, () => {});
        }));
      } catch (e) { box.innerHTML = '<p class="warn-text small">나이스에 연결하지 못했어요 (' + esc(e.message || e) + '). 잠시 뒤 다시 하거나 급식을 직접 써 주세요.</p>'; }
    };
    m.querySelector('#scKS').onclick = () => { const k = m.querySelector('#scK').value.trim(); T.FB.set('tsecret/neis', k || null).then(() => toast(k ? '키를 저장했어요.' : '키를 지웠어요.'), () => toast('저장하지 못했어요.')); };
    if (sch) m.querySelector('#scX').onclick = () => up({ 'portal/cfg/school': null }, '학교를 지웠어요.').then(() => m.close(), () => {});
  }

  /* ================= 🧹 1인 1역 ================= */
  const JOB_PRESET = [['🧽', '칠판 정리'], ['🥛', '우유 당번'], ['🍚', '급식 도우미'], ['♻️', '분리배출'], ['🪴', '식물 물 주기'], ['📚', '학급 문고 정리'], ['💡', '전등·창문'], ['📄', '학습지 나눔'], ['🧹', '바닥 정리'], ['🧺', '사물함·신발장'], ['📱', '아이패드 충전함'], ['🚪', '줄 서기 안내']];
  function jobsSec(el) {
    const J = D().jobs || {}, list = PORTAL.jobList(J), cfg = J.cfg || {}, fix = cfg.mode === 'fix';
    const t = PORTAL.jobTable(T.d.roster, J, today()), jd = D().jobdone || {}, day = today();
    const nm = (s) => '<span class="chip' + ((jd[s] || {})[day] ? ' ok' : '') + '">' + esc(T.name(s)) + ((jd[s] || {})[day] ? ' ✓' : '') + '</span>';
    const slots = list.reduce((a, j) => a + (Number(j.n) || 1), 0), stN = T.students().length;
    el.innerHTML = '<div class="row between"><h3>이번 주 역할 <small class="muted">✓ = 오늘 \'했어요\'</small></h3><div class="row">' +
      '<div class="seg" id="jMode"><button data-m="rot" class="' + (fix ? '' : 'on') + '">🔄 주마다 돌아가기</button><button data-m="fix" class="' + (fix ? 'on' : '') + '">📌 고정</button></div>' +
      '<button class="btn sm primary" id="jAdd">＋ 역할</button></div></div>' +
      (list.length ? '<table class="tbl jobs"><tr><th>역할</th><th>인원</th><th>이번 주</th><th></th></tr>' + t.rows.map((r) => '<tr><td><b>' + esc((r.job.icon || '🧹') + ' ' + r.job.name) + '</b></td><td>' + (Number(r.job.n) || 1) + '</td><td>' + (r.sids.map(nm).join(' ') || '<span class="muted small">–</span>') + '</td><td><button class="btn sm ghost" data-je="' + r.job.jid + '">✏️</button></td></tr>').join('') + '</table>' +
        (t.rest.length ? '<p class="small muted">' + (fix ? '역할이 없는 학생' : '이번 주 쉬는 학생') + ': ' + t.rest.map((s) => esc(T.name(s))).join(', ') + '</p>' : '') +
        '<p class="small muted">역할 자리 ' + slots + '개 · 학생 ' + stN + '명' + (fix ? '' : slots < stN ? ' → 주마다 ' + (stN - slots) + '명이 쉬어요(다음 주에 밀려서 역할이 생겨요).' : slots > stN ? ' → 주마다 ' + (slots - stN) + '자리가 비어요.' : ' → 모두 하나씩 맡아요.') + '</p>' +
        '<div class="row">' + (fix ? '<button class="btn sm" id="jFix">📌 학생별 역할 정하기</button>' : '<label class="small">바뀌는 간격 <select id="jEvery">' + [1, 2, 4].map((n) => '<option value="' + n + '"' + ((Number(cfg.every) || 1) === n ? ' selected' : '') + '>' + n + '주마다</option>').join('') + '</select></label><button class="btn sm" id="jShift">⏭ 지금 한 칸 밀기</button>') + '</div>' +
        '<p class="small muted">학생이 🏠 오늘에서 [했어요]를 누르면 MKL +1 (💰 MKL → 앱 상한 \'🏫 학급 생활\'에서 끄거나 바꿀 수 있어요).</p>'
        : '<div class="empty"><b>🧹</b><p>아직 역할이 없어요.</p><button class="btn primary" id="jPre">기본 역할 12개 넣기</button></div>');
    $('jAdd').onclick = () => jobEdit();
    el.querySelectorAll('[data-je]').forEach((b) => (b.onclick = () => jobEdit(b.dataset.je)));
    el.querySelectorAll('#jMode [data-m]').forEach((b) => (b.onclick = () => up({ 'portal/jobs/cfg/mode': b.dataset.m, 'portal/jobs/cfg/start': cfg.start || PORTAL.mondayOf(today()) })));
    if ($('jPre')) $('jPre').onclick = () => { const o = {}; JOB_PRESET.forEach((p, i) => (o['j' + (i + 1)] = { icon: p[0], name: p[1], n: 1, order: i })); up({ 'portal/jobs/list': o, 'portal/jobs/cfg': { mode: 'rot', start: PORTAL.mondayOf(today()), every: 1 } }, '기본 역할을 넣었어요. 이름·인원을 고쳐 쓰세요.'); };
    if ($('jEvery')) $('jEvery').onchange = (e) => up({ 'portal/jobs/cfg/every': Number(e.target.value), 'portal/jobs/cfg/start': PORTAL.mondayOf(today()) }, '오늘 주부터 다시 세요.');
    // 한 칸 밀기 = 시작 주를 한 간격만큼 앞당긴다
    if ($('jShift')) $('jShift').onclick = () => up({ 'portal/jobs/cfg/start': PORTAL.addDays(PORTAL.mondayOf(cfg.start || today()), -7 * (Number(cfg.every) || 1)), 'portal/jobs/cfg/mode': 'rot' }, '한 칸 밀었어요.');
    if ($('jFix')) $('jFix').onclick = fixEdit;
  }
  function jobEdit(jid) {
    const j = jid ? ((D().jobs || {}).list || {})[jid] : null;
    const m = T.modal('<h3>' + (j ? '✏️ 역할 고치기' : '＋ 역할 더하기') + '</h3>' +
      '<div class="row"><label class="field" style="width:84px"><span>아이콘</span><input id="jI" maxlength="4" value="' + esc(j ? j.icon || '🧹' : '🧹') + '"></label><label class="field" style="flex:1"><span>이름</span><input id="jN" maxlength="16" value="' + esc(j ? j.name : '') + '" style="width:100%"></label>' +
      '<label class="field" style="width:84px"><span>인원</span><input id="jC" type="number" min="1" max="10" value="' + (j ? Number(j.n) || 1 : 1) + '"></label></div>' +
      '<div class="row end">' + (j ? '<button class="btn red" id="jDel">지우기</button>' : '') + '<button class="btn ghost" data-close>닫기</button><button class="btn primary" id="jS">저장</button></div>');
    m.querySelector('#jS').onclick = () => {
      const name = m.querySelector('#jN').value.trim(); if (!name) { toast('역할 이름을 써 주세요.'); return; }
      const list = PORTAL.jobList(D().jobs);
      const v = { icon: m.querySelector('#jI').value.trim() || '🧹', name, n: Math.max(1, Math.min(10, Number(m.querySelector('#jC').value) || 1)), order: j ? j.order || 0 : (list.length ? Math.max(...list.map((x) => x.order || 0)) + 1 : 0) };
      const o = { ['portal/jobs/list/' + (jid || PORTAL.newId())]: v };
      if (!(D().jobs || {}).cfg) o['portal/jobs/cfg'] = { mode: 'rot', start: PORTAL.mondayOf(today()), every: 1 };
      up(o, '저장했어요.').then(() => m.close(), () => {});
    };
    if (j) m.querySelector('#jDel').onclick = async () => {
      if (!(await ask('\'' + j.name + '\' 역할을 지울까요?', '지우기', true))) return;
      const o = { ['portal/jobs/list/' + jid]: null };
      Object.entries((D().jobs || {}).fix || {}).forEach(([s, v]) => { if (v === jid) o['portal/jobs/fix/' + s] = null; });   // 고정으로 맡은 학생도 풀기
      up(o, '지웠어요.').then(() => m.close(), () => {});
    };
  }
  function fixEdit() {
    const list = PORTAL.jobList(D().jobs), fix = (D().jobs || {}).fix || {};
    const m = T.modal('<h3>📌 학생별 역할</h3><div class="fix-grid">' + T.students().map((s) => '<label><span>' + s.no + ' ' + esc(s.name) + '</span><select data-s="' + s.sid + '"><option value="">–</option>' +
      list.map((j) => '<option value="' + j.jid + '"' + (fix[s.sid] === j.jid ? ' selected' : '') + '>' + esc((j.icon || '') + ' ' + j.name) + '</option>').join('') + '</select></label>').join('') + '</div>' +
      '<div class="row end" style="margin-top:12px"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="fxS">저장</button></div>', 'wide');
    m.querySelector('#fxS').onclick = () => { const v = {}; m.querySelectorAll('select[data-s]').forEach((x) => { if (x.value) v[x.dataset.s] = x.value; }); up({ 'portal/jobs/fix': Object.keys(v).length ? v : null }, '저장했어요.').then(() => m.close(), () => {}); };
  }

  /* ================= 💌 칭찬 우체통 =================
   * 2026-12-11: 학생이 보내면 바로 친구 편지함으로 간다(st 'sent'). 선생님은 여기서 '누가 → 누구에게 · 무슨 말'을 모두 본다(비밀 친구로 보낸 것도).
   *   🗑 지우기 = 기록 + 받은 학생 편지함에서 함께 지움 · 💰 두 사람 +1씩 = 보낸 학생·받은 학생 모두에게 MKL(편지마다 한 번, 2026-12-12 — 칭찬은 주고받는 일이라서)
   *   예전 방식으로 기다리던 편지(st 'wait')는 위에 따로 보여 주고 [전달]할 수 있다 */
  /** 💰 칭찬 MKL: 보낸 학생과 받은 학생에게 +1씩 (장부 app 'teacher', 편지마다 한 번 — praise/{pid}/mkl) */
  const praiseMkl = (pid, p, now) => {
    const row = (why) => ({ app: 'teacher', amt: 1, why, at: now, day: BANK.dayOf(new Date(now)), dn: BANK.dayNo(now), ref: 'praise:' + pid });
    const o = { ['portal/praise/' + pid + '/mkl']: true, ['bank/ledger/' + p.from + '/' + BANK.newId()]: row('💌 마음을 담은 칭찬을 보냈어요') };
    if (p.to && p.to !== p.from) o['bank/ledger/' + p.to + '/' + BANK.newId()] = row('💌 친구에게 칭찬을 받았어요');
    return o;
  };
  const praiseLog = () => Object.keys(D().praise || {}).map((k) => Object.assign({ pid: k }, D().praise[k])).filter((p) => p.st === 'sent').sort((a, b) => b.at - a.at);
  // 💌 칭찬 보기 방식: 📬 우편함(학생마다 한 칸, 누르면 열림·[모두 열기]) | 📋 명렬표(번호순 표) | 🕒 최근 순(오고 간 순서)
  let prView = store.get('prview', 'box'), prBurst = false; const prOpen = {};
  function praiseSec(el) {
    const wait = praiseWait(), inbox = D().inbox || {}, pr = D().praise || {};
    // 예전 방식(선생님이 전달하던 때)으로 이미 전해진 편지: 기록(praise)은 지워졌고 받은 학생 편지함에만 남아 있다 → 함께 보여 준다.
    // 그때 '비밀 친구'로 보낸 편지는 보낸 사람이 어디에도 안 남아 있어서 알 수 없다.
    const old = [];
    Object.entries(inbox).forEach(([to, o]) => Object.entries(o || {}).forEach(([pid, v]) => { if (v && !pr[pid]) old.push({ pid: pid, to: to, text: v.text, at: v.at || 0, old: true, fromName: v.from || '' }); }));
    const log = praiseLog().concat(old).sort((a, b) => b.at - a.at);
    store.set('pr_seen', Date.now());   // 이 기기에서 여기까지 봤음 (🏠 오늘 알림의 '새 칭찬' 세기)
    const gave = {}, box = {};
    log.forEach((p) => { if (p.from) gave[p.from] = (gave[p.from] || 0) + 1; (box[p.to] = box[p.to] || []).push(p); });
    const st = T.students(), none = st.filter((s) => !(box[s.sid] || []).length);
    const when = (t) => { const d = new Date(t); return PORTAL.shortDay(PORTAL.ymd(d)) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
    const ibOf = (p) => (inbox[p.to] || {})[p.pid];
    const who = (p) => p.old ? (p.fromName === '비밀 친구' ? '비밀 친구(보낸 사람 기록 없음)' : p.fromName || '?') : T.name(p.from);
    // 편지마다 두 가지: 💰 MKL 주기(보낸·받은 학생 +1씩) / ✔ 읽음 처리(MKL 없이 '선생님이 확인함'만). 처리한 편지는 딱지로 바뀐다
    const done = (p) => !!(p.mkl || p.tr);
    const acts = (p) => '<div class="row pr-acts">' + (p.old ? '' : p.mkl ? '<span class="chip ok">💰 MKL 줌</span>' :
        '<button class="btn sm' + (p.tr ? ' ghost' : ' primary') + '" data-mk="' + p.pid + '" title="내용을 보고 줄 만하면 — 칭찬을 보낸 학생과 받은 학생 모두에게 MKL +1">💰 MKL 주기</button>' +
        (p.tr ? '<span class="chip">✔ 읽음</span>' : '<button class="btn sm" data-tr="' + p.pid + '" title="MKL 없이 선생님이 확인했다고만 표시">✔ 읽음 처리</button>')) +
      '<button class="btn sm ghost" data-px="' + p.pid + '"' + (p.old ? ' data-to="' + p.to + '"' : '') + ' title="' + (p.old ? '받은 학생 편지함에서 지우기' : '기록과 받은 학생 편지함에서 지우기') + '" aria-label="지우기">🗑</button></div>';
    const tags = (p) => (p.old ? ' <span class="chip">예전에 전달한 편지</span>' : '') + (p.anon ? ' <span class="chip warn">🤫 비밀 친구로 보냄</span>' : '');
    const unread = (p) => { const ib = ibOf(p); return !!ib && !ib.seen; };   // 편지함에 있고 아직 안 연 편지
    const unAll = log.filter(unread).length;
    const seenTx = (p) => { const ib = ibOf(p); return ib ? (ib.seen ? '읽음' : '아직 안 읽음') : '편지함에서 지워짐'; };
    // 🕒 최근 순 한 줄
    const logLi = (p) => '<li><div><b>' + esc(who(p)) + '</b> → <b>' + esc(T.name(p.to)) + '</b>' + tags(p) + ' <small class="muted">' + esc(when(p.at)) + ' · ' + seenTx(p) + '</small><p>' + esc(p.text) + '</p></div>' + acts(p) + '</li>';
    // 📬 우편함 안의 편지 한 장 (받는 사람은 우편함 이름이라 보낸 사람만)
    const letter = (p, i) => '<li class="mb-let' + (unread(p) ? ' unread' : '') + '" style="--i:' + i + '"><div><b>' + esc(who(p)) + '</b>' + tags(p) + ' <small class="muted">' + esc(when(p.at)) + ' · ' + seenTx(p) + '</small><p>' + esc(p.text) + '</p></div>' + acts(p) + '</li>';
    const seg = '<div class="seg" id="prSeg"><button data-v="box" class="' + (prView === 'box' ? 'on' : '') + '">📬 우편함</button><button data-v="tbl" class="' + (prView === 'tbl' ? 'on' : '') + '">📋 명렬표</button><button data-v="log" class="' + (prView === 'log' ? 'on' : '') + '">🕒 최근 순</button></div>';
    const openN = st.filter((s) => prOpen[s.sid] && (box[s.sid] || []).length).length, hasN = st.filter((s) => (box[s.sid] || []).length).length;
    const todo = log.filter((p) => !p.old && !done(p));
    const todoBar = todo.length ? '<div class="row between pr-todo"><span class="small"><b>선생님이 아직 확인 안 한 칭찬 ' + todo.length + '통</b> — 편지마다 [💰 MKL 주기]나 [✔ 읽음 처리]를 눌러요.</span><button class="btn sm" id="trAll">✔ 남은 ' + todo.length + '통 모두 읽음 처리</button></div>' : (log.length ? '<p class="small muted pr-todo">모든 칭찬을 확인했어요 ✓</p>' : '');
    let body;
    if (!log.length) body = '<p class="muted small">아직 없어요. 학생은 🏫 우리 반 → 💌 칭찬 우체통에서 하루 3통까지 보낼 수 있어요.</p>';
    else if (prView === 'box') {
      // 우편함: 학생마다 한 칸. 편지가 있으면 깃발이 서고(안 읽은 편지가 있으면 빨강), 누르면 그 칸만 열림. [모두 열기]는 차례로 촤라락
      body = '<div class="row between mb-bar"><span class="small muted">칸을 누르면 그 학생이 받은 칭찬이 열려요. ' + (unAll ? '<b class="mb-un">아직 안 읽은 편지 ' + unAll + ' / ' + log.length + '통</b>' : '모든 편지를 읽었어요 ✓') + '</span><button class="btn sm ' + (openN && openN === hasN ? '' : 'primary') + '" id="mbAll">' + (openN && openN === hasN ? '📪 모두 닫기' : '📬 모두 열기') + '</button></div>' +
        '<div class="mbx-grid' + (prBurst ? ' burst' : '') + '">' + st.map((s, i) => {
          const L = box[s.sid] || [], un = L.filter(unread).length, fresh = un > 0, op = !!prOpen[s.sid] && L.length > 0;
          // 칸 안의 봉투 = 받은 편지(8통까지): 빨간 봉인 = 아직 안 읽음, 흐린 봉투 = 읽음
          const envs = L.slice(0, 8).map((p) => '<i class="env' + (unread(p) ? ' new' : '') + '"></i>').join('') + (L.length > 8 ? '<i class="env-more">+' + (L.length - 8) + '</i>' : '');
          return '<div class="mbx' + (L.length ? ' has' : ' none') + (op ? ' open' : '') + (fresh ? ' fresh' : '') + '" style="--n:' + i + '" data-mbx="' + s.sid + '">' +
            '<button class="mbx-face" data-mb="' + s.sid + '"' + (L.length ? ' aria-expanded="' + op + '"' : ' disabled') + '><span class="mbx-hole" aria-hidden="true">' + envs + '</span>' +
            '<b><small>' + s.no + '</small> ' + esc(s.name) + '</b><em>' + (!L.length ? '아직 없음' : un ? '<strong>안 읽음 ' + un + '</strong> / ' + L.length + '통' : '💌 ' + L.length + '통 · 다 읽음') + '</em></button>' +
            (op ? '<ul class="mb-list">' + L.map(letter).join('') + '</ul>' : '') + '</div>';
        }).join('') + '</div>';
    } else if (prView === 'tbl') {
      // 명렬표: 번호순 한 줄에 한 학생 — 받은 칭찬(누가·무엇을)과 받은·보낸 수
      body = '<div class="tbl-wrap"><table class="tbl pr-tbl"><thead><tr><th>번호</th><th>이름</th><th>받음</th><th>보냄</th><th>받은 칭찬 (보낸 사람 · 내용)</th></tr></thead><tbody>' + st.map((s) => {
        const L = box[s.sid] || [];
        return '<tr data-prow="' + s.sid + '"><td>' + s.no + '</td><td><b>' + esc(s.name) + '</b></td><td>' + (L.length ? L.length + (L.filter(unread).length ? ' <small class="mb-un">안 읽음 ' + L.filter(unread).length + '</small>' : '') : '–') + '</td><td>' + (gave[s.sid] || '–') + '</td><td class="pr-cell">' +
          (L.length ? L.map((p) => '<div class="pr-line"><span><b>' + esc(who(p)) + '</b>' + (p.anon ? ' 🤫' : '') + ' <small class="muted">' + esc(when(p.at)) + '</small><br>' + esc(p.text) + '</span>' + acts(p) + '</div>').join('') : '<span class="muted small">아직 없음</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="small muted">🤫 = 친구들에게는 비밀 친구로 보인 편지예요.</p>';
    } else body = '<ul class="pv-list">' + log.slice(0, 80).map(logLi).join('') + '</ul>' + (log.length > 80 ? '<p class="small muted">최근 80통만 보여요.</p>' : '');
    el.innerHTML =
      (wait.length ? '<h3>전달을 기다리는 칭찬 ' + wait.length + '통 <small class="muted">예전 방식으로 보낸 편지</small></h3><ul class="pv-list">' + wait.map((p) => '<li><div><b>' + esc(T.name(p.from)) + '</b> → <b>' + esc(T.name(p.to)) + '</b>' + (p.anon ? ' <span class="chip">비밀 친구로</span>' : '') + '<p>' + esc(p.text) + '</p></div>' +
        '<div class="row"><button class="btn sm ok" data-ok="' + p.pid + '" data-m="1" title="칭찬을 보낸 학생과 받은 학생에게 MKL +1씩">전달 + 두 사람 💰1</button><button class="btn sm" data-ok="' + p.pid + '">전달만</button><button class="btn sm ghost" data-no="' + p.pid + '">지우기</button></div></li>').join('') + '</ul>' : '') +
      '<div class="row between pr-head"><h3>오고 간 칭찬 ' + log.length + '통 <small class="muted">학생이 보내면 바로 전해져요 · 선생님만 봐요</small></h3>' + (log.length ? seg : '') + '</div>' + todoBar + body +
      (st.length && log.length ? '<p class="small"><b>아직 칭찬을 못 받은 학생</b> ' + (none.length ? none.map((s) => esc(s.name)).join(', ') : '없음 🎉') + '</p>' +
        '<p class="small muted">보낸 수: ' + st.filter((s) => gave[s.sid]).sort((a, b) => gave[b.sid] - gave[a.sid]).map((s) => esc(s.name) + ' ' + gave[s.sid]).join(' · ') + '</p>' : '');
    prBurst = false;
    const redraw = () => { T._changedAt = Date.now(); T.render(); };
    el.querySelectorAll('#prSeg [data-v]').forEach((b) => (b.onclick = () => { prView = b.dataset.v; store.set('prview', prView); redraw(); }));
    el.querySelectorAll('[data-mb]').forEach((b) => (b.onclick = () => { prOpen[b.dataset.mb] = !prOpen[b.dataset.mb]; redraw(); }));
    if ($('mbAll')) $('mbAll').onclick = () => {
      const all = openN && openN === hasN;
      st.forEach((s) => { prOpen[s.sid] = !all; }); prBurst = !all; redraw();
    };
    // 예전 방식(기다리는 편지) 전달
    el.querySelectorAll('[data-ok]').forEach((b) => (b.onclick = () => {
      const p = (D().praise || {})[b.dataset.ok]; if (!p) return;
      const now = T.FB.now(), o = { ['portal/praise/' + b.dataset.ok + '/st']: 'sent', ['portal/inbox/' + p.to + '/' + b.dataset.ok]: { text: p.text, from: p.anon ? '비밀 친구' : T.name(p.from), at: now } };
      if (b.dataset.m) Object.assign(o, praiseMkl(b.dataset.ok, p, now));
      up(o, '💌 ' + T.name(p.to) + '에게 전했어요.');
    }));
    el.querySelectorAll('[data-no]').forEach((b) => (b.onclick = async () => { if (await ask('이 편지를 전하지 않고 지울까요?', '지우기', true)) up({ ['portal/praise/' + b.dataset.no]: null }, '지웠어요.'); }));
    el.querySelectorAll('[data-mk]').forEach((b) => (b.onclick = () => {
      const p = (D().praise || {})[b.dataset.mk]; if (!p || p.mkl) return; const now = T.FB.now();
      up(praiseMkl(b.dataset.mk, p, now), '💰 ' + T.name(p.from) + ' · ' + T.name(p.to) + ' +1씩');
    }));
    // ✔ 읽음 처리: MKL 없이 '선생님이 확인함'(praise/{pid}/tr)만 남긴다 — 학생 화면에는 아무것도 안 바뀜
    el.querySelectorAll('[data-tr]').forEach((b) => (b.onclick = () => up({ ['portal/praise/' + b.dataset.tr + '/tr']: true }, '✔ 읽음 처리했어요.')));
    const trAll = el.querySelector('#trAll');
    if (trAll) trAll.onclick = async () => {
      if (!(await ask('아직 확인 안 한 칭찬 ' + todo.length + '통을 모두 읽음 처리할까요?\nMKL 은 주지 않아요.', '모두 읽음 처리'))) return;
      const o = {}; todo.forEach((p) => { o['portal/praise/' + p.pid + '/tr'] = true; }); up(o, '✔ ' + todo.length + '통 읽음 처리했어요.');
    };
    el.querySelectorAll('[data-px]').forEach((b) => (b.onclick = async () => {
      if (b.dataset.to) {   // 예전에 전달한 편지: 편지함에만 있다
        if (await ask(T.name(b.dataset.to) + ' 학생이 받은 편지를 지울까요?\n받은 학생의 편지함에서 사라져요.', '지우기', true)) up({ ['portal/inbox/' + b.dataset.to + '/' + b.dataset.px]: null }, '지웠어요.');
        return;
      }
      const p = (D().praise || {})[b.dataset.px]; if (!p) return;
      if (await ask(T.name(p.from) + ' → ' + T.name(p.to) + ' 편지를 지울까요?\n받은 학생의 편지함에서도 사라져요. (보낸 학생과는 따로 이야기해 주세요)', '지우기', true)) up({ ['portal/praise/' + b.dataset.px]: null, ['portal/inbox/' + p.to + '/' + b.dataset.px]: null }, '지웠어요.');
    }));
  }

  /* ================= 📅 달력 ================= */
  function calSec(el) {
    const all = PORTAL.eventList(D().events), next = all.filter((e) => e.date >= today()), past = all.filter((e) => e.date < today());
    const li = (e) => '<li><div><b>' + esc((e.icon || '📌') + ' ' + e.title) + '</b> <small class="muted">' + esc(PORTAL.shortDay(e.date)) + (PORTAL.dday(e.date, today()) ? ' · ' + PORTAL.dday(e.date, today()) : '') + (e.dd === false ? ' · D-day 표시 안 함' : '') + '</small></div><button class="btn sm ghost" data-ee="' + e.eid + '">✏️</button></li>';
    const m = calM || today().slice(0, 7);
    // 🗓️ 달력 보기: 날짜를 누르면 그날 일정 더하기(일정이 있으면 그날 창에서 고르기). 학생 화면과 같은 그림(PORTAL.calHtml)
    const cal = '<div class="cal-bar"><button class="btn sm" id="calPrev">◀</button><h3>' + PORTAL.monthTitle(m) + '</h3><button class="btn sm" id="calNext">▶</button>' + (m !== today().slice(0, 7) ? '<button class="btn sm ghost" id="calNow">이번 달</button>' : '') + '</div>' +
      PORTAL.calHtml(m, Object.assign({}, D().events, T.workCal ? T.workCal() : {}), { today: today(), off: (d) => offDay(d, { off: (T.d.meta || {}).off }) }) + '<p class="small muted">날짜를 누르면 그날 일정을 더하거나 고쳐요. 빨간 날은 쉬는 날(주말·공휴일·설정의 쉬는 날). <span class="tk-key">보라색</span>은 🗂️ 내 업무(선생님만 보임).</p>';
    el.innerHTML = '<div class="row between"><div class="seg" id="calSeg"><button data-v="cal" class="' + (calView === 'cal' ? 'on' : '') + '">🗓️ 달력</button><button data-v="list" class="' + (calView === 'list' ? 'on' : '') + '">📋 목록</button></div><div class="row"><button class="btn sm" id="evUp">📥 엑셀로 올리기</button><button class="btn sm primary" id="evAdd">＋ 일정</button></div></div>' +
      (calView === 'cal' ? cal : '') + '<h3 style="margin-top:14px">다가오는 일정</h3>' +
      (next.length ? '<ul class="pv-list">' + next.map(li).join('') + '</ul>' : '<p class="muted small">일정을 넣으면 학생 🏠 오늘 화면 맨 위에 D-day(가까운 3개)로 보여요. 예) 현장체험학습, 수행평가, 방학식</p>') +
      (past.length ? '<details><summary class="small">지난 일정 ' + past.length + '개</summary><ul class="pv-list done">' + past.reverse().map(li).join('') + '</ul><button class="btn sm ghost" id="evClean">지난 일정 모두 지우기</button></details>' : '');
    $('evAdd').onclick = () => evEdit(); $('evUp').onclick = evUpload;
    el.querySelectorAll('#calSeg [data-v]').forEach((b) => (b.onclick = () => { calView = b.dataset.v; store.set('pcal', calView); T._changedAt = Date.now(); T.render(); }));
    if (calView === 'cal') {
      const mv = (n) => { calM = n == null ? null : PORTAL.addMonth(m, n); T.render(); };
      $('calPrev').onclick = () => mv(-1); $('calNext').onclick = () => mv(1); if ($('calNow')) $('calNow').onclick = () => mv(null);
      el.querySelectorAll('.cal-cell[data-day]').forEach((b) => (b.onclick = () => {
        const d = b.dataset.day, ev = all.filter((e) => e.date === d), wk = T.workOn ? T.workOn(d) : [];
        if (!ev.length && !wk.length) { evEdit(null, d); return; }
        // 🧑‍🏫 선생님 업무(할 일 기한·교사 일정)는 학생 달력에는 없고 여기에만 — 누르면 업무 자세히
        const dm = T.modal('<h3>' + esc(PORTAL.dayLabel(d)) + '</h3><ul class="pv-list">' + ev.map((e) => '<li><div><b>' + esc((e.icon || '📌') + ' ' + e.title) + '</b></div><button class="btn sm ghost" data-de="' + e.eid + '">✏️ 고치기</button></li>').join('') +
          wk.map((t) => '<li class="tk"><div><b>' + esc(t.icon + ' ' + t.title) + '</b> <small class="muted">선생님만 · ' + esc(t.sub) + '</small></div><button class="btn sm ghost" data-dw="' + t.id + '">자세히</button></li>').join('') + '</ul>' +
          '<div class="row end"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="dayAdd">＋ 이날 일정 더하기</button></div>', 'small');
        dm.querySelectorAll('[data-de]').forEach((x) => (x.onclick = () => { dm.close(); evEdit(x.dataset.de); }));
        dm.querySelectorAll('[data-dw]').forEach((x) => (x.onclick = () => { dm.close(); T.workOpen(x.dataset.dw); }));
        dm.querySelector('#dayAdd').onclick = () => { dm.close(); evEdit(null, d); };
      }));
    }
    el.querySelectorAll('[data-ee]').forEach((b) => (b.onclick = () => evEdit(b.dataset.ee)));
    if ($('evClean')) $('evClean').onclick = async () => { if (await ask('지난 일정 ' + past.length + '개를 지울까요?', '지우기', true)) { const o = {}; past.forEach((e) => (o['portal/events/' + e.eid] = null)); up(o, '지웠어요.'); } };
  }
  /** 📥 일정 한꺼번에 올리기: 엑셀(.xlsx)·CSV 파일 또는 시트에서 복사해 붙여 넣기 → 미리보기(새 일정·이미 있음·오류) → 저장.
   *  학사일정 표를 그대로 옮기라고 만든 것 — 날짜 글 모양은 PORTAL.parseDate 가 여러 가지로 읽는다 */
  function evUpload() {
    const m = T.modal('<h3>📥 일정 한꺼번에 올리기</h3><p class="small muted">엑셀·한셀 표에서 <b>날짜 · 일정</b> 두 열을 복사해 붙여 넣거나 파일을 골라요. (아이콘·D-day 열은 선택 — 아이콘을 비우면 이름을 보고 골라 줘요)<br>날짜는 2026-12-24 · 12/24 · 12월 24일 모두 돼요. <b>해를 안 쓰면 이번 학년도(3월~다음 해 2월)</b>로 봐요 — 다음 학년도 일정은 해까지 써 주세요.</p>' +
      '<div class="row"><label class="btn sm">📁 파일 고르기<input type="file" id="evF" accept=".csv,.txt,.tsv,.xlsx,.xls" hidden></label><button class="btn sm ghost" id="evTpl">⬇️ 양식 내려받기</button></div>' +
      '<textarea id="evTa" rows="7" style="width:100%;margin-top:8px" placeholder="12/24\t겨울방학식\n2027-01-04\t개학\n3월 2일\t입학식·시업식"></textarea>' +
      '<div id="evPv" class="ev-pv"></div><div class="row end" style="margin-top:10px"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="evSave" disabled>저장</button></div>', 'wide');
    const ta = m.querySelector('#evTa'), pv = m.querySelector('#evPv'), sv = m.querySelector('#evSave');
    let fresh = [];
    const preview = () => {
      const rows = PORTAL.parseEvents(ta.value, today());
      const have = new Set(PORTAL.eventList(D().events).map(PORTAL.evKey)), seen = new Set();
      fresh = [];
      const tr = rows.map((e) => {
        let st = '<span class="chip ok">새 일정</span>';
        if (e.err) st = '<span class="chip bad">' + esc(e.err) + '</span>';
        else if (have.has(PORTAL.evKey(e)) || seen.has(PORTAL.evKey(e))) st = '<span class="chip">이미 있음</span>';
        else { fresh.push(e); seen.add(PORTAL.evKey(e)); }
        return '<tr><td>' + (e.date ? esc(PORTAL.shortDay(e.date)) + ' <small class="muted">' + e.date.slice(0, 4) + '</small>' : '–') + '</td><td>' + esc(e.icon + ' ' + e.title) + '</td><td>' + (e.dd ? '' : '<small class="muted">D-day 안 보임</small>') + '</td><td>' + st + '</td></tr>';
      }).join('');
      const bad = rows.filter((e) => e.err).length;
      pv.innerHTML = rows.length ? '<p class="small"><b>새 일정 ' + fresh.length + '개</b>' + (rows.length - fresh.length - bad ? ' · 이미 있음 ' + (rows.length - fresh.length - bad) + '개' : '') + (bad ? ' · <span class="warn-text">읽지 못한 줄 ' + bad + '개(저장에서 빠져요)</span>' : '') + '</p><div class="tbl-wrap ev-scroll"><table class="tbl">' + tr + '</table></div>' : '';
      sv.disabled = !fresh.length; sv.textContent = fresh.length ? '새 일정 ' + fresh.length + '개 저장' : '저장';
    };
    ta.oninput = preview;
    m.querySelector('#evF').onchange = async (ev) => {
      const file = ev.target.files[0]; if (!file) return;
      try {
        if (/\.xlsx?$/i.test(file.name)) {
          await T.loadXLSX();
          // 날짜 칸을 '2026-12-24' 글로 읽는다(엑셀 기본 모양 12/24/26 도 parseDate 가 읽지만 해가 분명한 쪽이 안전)
          const wb = window.XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true, dateNF: 'yyyy-mm-dd' });
          ta.value = window.XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]], { FS: '\t', dateNF: 'yyyy-mm-dd' });
        } else {
          let txt = await file.text();
          if (txt.indexOf('\ufffd') >= 0) txt = new TextDecoder('euc-kr').decode(await file.arrayBuffer());   // 옛 엑셀 CSV(한글 깨짐) 대비
          ta.value = txt.replace(/^\ufeff/, '');
        }
        preview();
      } catch (e) { console.warn(e); toast('파일을 읽지 못했어요. 표를 복사해서 붙여 넣어 보세요.', 4000); }
      ev.target.value = '';
    };
    m.querySelector('#evTpl').onclick = () => download('학급일정_양식.csv', toCSV([['날짜', '일정', '아이콘(선택)', 'D-day(선택, N이면 안 보임)'], ['2026-12-24', '겨울방학식', '🏖️', ''], ['2027-01-04', '개학', '', ''], ['3월 2일', '시업식', '', 'N']]), 'text/csv;charset=utf-8');
    sv.onclick = () => {
      if (!fresh.length) return;
      const o = {}; fresh.forEach((e) => { const v = { date: e.date, title: e.title, icon: e.icon }; if (!e.dd) v.dd = false; o['portal/events/' + PORTAL.newId()] = v; });
      up(o, '📅 일정 ' + fresh.length + '개를 넣었어요.').then(() => m.close(), () => {});
    };
  }
  function evEdit(eid, date) {   // date: 달력에서 고른 날(새 일정의 날짜를 미리 채움)
    const e = eid ? (D().events || {})[eid] : null;
    const m = T.modal('<h3>' + (e ? '✏️ 일정 고치기' : '＋ 일정') + '</h3><div class="row"><label class="field" style="width:84px"><span>아이콘</span><input id="eI" maxlength="4" value="' + esc(e ? e.icon || '📌' : '📌') + '"></label>' +
      '<label class="field" style="flex:1"><span>이름</span><input id="eT" maxlength="24" value="' + esc(e ? e.title : '') + '" style="width:100%"></label></div>' +
      '<label class="field"><span>날짜</span><input type="date" id="eD" value="' + (e ? e.date : date || today()) + '"></label>' +
      '<label class="chk"><input type="checkbox" id="eDD"' + (!e || e.dd !== false ? ' checked' : '') + '> 학생 🏠 오늘 화면에 D-day 로 보이기</label>' +
      '<div class="row end">' + (e ? '<button class="btn red" id="eX">지우기</button>' : '') + '<button class="btn ghost" data-close>닫기</button><button class="btn primary" id="eS">저장</button></div>');
    m.querySelector('#eS').onclick = () => {
      const title = m.querySelector('#eT').value.trim(), date = m.querySelector('#eD').value;
      if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('이름과 날짜를 넣어 주세요.'); return; }
      const v = { title, date, icon: m.querySelector('#eI').value.trim() || '📌' }; if (!m.querySelector('#eDD').checked) v.dd = false;
      up({ ['portal/events/' + (eid || PORTAL.newId())]: v }, '저장했어요.').then(() => m.close(), () => {});
    };
    if (e) m.querySelector('#eX').onclick = () => up({ ['portal/events/' + eid]: null }, '지웠어요.').then(() => m.close(), () => {});
  }

  /* ================= 📮 건의함 ================= */
  const KINDS = { class: '🏫 학급 건의', agenda: '🙋 회의 안건', me: '🤫 선생님께만' };
  function boxSec(el) {
    const all = suggAll(), wait = all.filter((s) => !s.re), done = all.filter((s) => s.re);
    const li = (s) => '<li><div><b>' + esc(T.name(s.sid)) + '</b> <span class="chip' + (s.kind === 'me' ? ' warn' : s.kind === 'agenda' ? ' pri' : '') + '">' + esc(KINDS[s.kind] || KINDS.class) + '</span> <small class="muted">' + esc(PORTAL.shortDay(PORTAL.ymd(new Date(s.at)))) + '</small><p>' + esc(s.text) + '</p>' +
      (s.re ? '<p class="re">↳ ' + esc(s.re) + (s.seen ? ' <small class="muted">· 읽음</small>' : '') + '</p>' : '') + '</div><div class="row">' +
      '<button class="btn sm' + (s.re ? ' ghost' : ' primary') + '" data-re="' + s.sid + '/' + s.id + '">' + (s.re ? '답장 고치기' : '답장') + '</button>' + (s.kind === 'agenda' ? '<button class="btn sm" data-tv="' + s.sid + '/' + s.id + '">🗳️ 투표로</button>' : '') + '<button class="btn sm ghost" data-sx="' + s.sid + '/' + s.id + '">🗑</button></div></li>';
    el.innerHTML = '<h3>답장을 기다리는 글 ' + wait.length + '개</h3>' + (wait.length ? '<ul class="pv-list">' + wait.map(li).join('') + '</ul>' : '<p class="muted small">새 글이 없어요. 학생은 🏫 우리 반 → 📮 건의함에서 학급 건의·회의 안건·선생님께만 하고 싶은 말을 쓸 수 있어요.</p>') +
      (done.length ? '<details' + (wait.length ? '' : ' open') + '><summary class="small">답장한 글 ' + done.length + '개</summary><ul class="pv-list done">' + done.map(li).join('') + '</ul></details>' : '') +
      '<p class="small muted">학생이 쓴 글은 그 학생과 선생님만 볼 수 있어요. 이 앱은 글을 밖으로 보내지 않아요.</p>';
    const find = (k) => { const [sid, id] = k.split('/'); return Object.assign({ sid, id }, ((D().suggest || {})[sid] || {})[id]); };
    el.querySelectorAll('[data-re]').forEach((b) => (b.onclick = () => {
      const s = find(b.dataset.re);
      const m = T.modal('<h3>💬 ' + esc(T.name(s.sid)) + '에게 답장</h3><p class="quote">' + esc(s.text) + '</p><textarea id="reT" rows="4" maxlength="300" style="width:100%">' + esc(s.re || '') + '</textarea>' +
        '<div class="row end" style="margin-top:10px"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="reS">보내기</button></div>');
      m.querySelector('#reS').onclick = () => { const t = m.querySelector('#reT').value.trim(); if (!t) { toast('답장을 써 주세요.'); return; } const p = 'portal/suggest/' + s.sid + '/' + s.id + '/'; up({ [p + 're']: t.slice(0, 300), [p + 'reAt']: T.FB.now(), [p + 'seen']: null }, '답장을 보냈어요.').then(() => m.close(), () => {}); };
    }));
    el.querySelectorAll('[data-tv]').forEach((b) => (b.onclick = () => { const s = find(b.dataset.tv); sec = 'vote'; T.render(); voteEdit(s.text.slice(0, 40)); }));
    el.querySelectorAll('[data-sx]').forEach((b) => (b.onclick = async () => { if (await ask('이 글을 지울까요? 학생 화면에서도 사라져요.', '지우기', true)) up({ ['portal/suggest/' + b.dataset.sx]: null }, '지웠어요.'); }));
  }

  /* ================= 🗳️ 투표 ================= */
  /** 투표마다 모은 표: cast 는 {sid: {vid: 보기}} 로 저장돼 있다(학생이 자기 것만 읽게) */
  const castOf = (vid) => { const r = {}; Object.entries(D().cast || {}).forEach(([sid, o]) => { if (o && o[vid]) r[sid] = o[vid]; }); return r; };
  function voteSec(el) {
    const all = Object.keys(D().votes || {}).map((k) => Object.assign({ vid: k }, D().votes[k])).sort((a, b) => b.at - a.at);
    const st = T.students();
    const bars = (v, res) => { const tot = Object.values(res).reduce((a, b) => a + b, 0) || 1; return Object.keys(v.opts || {}).sort().map((o) => '<div class="vres"><span>' + esc(v.opts[o]) + '</span><div class="bar"><i style="width:' + Math.round(((res[o] || 0) / tot) * 100) + '%"></i></div><em>' + (res[o] || 0) + '</em></div>').join(''); };
    el.innerHTML = '<div class="row between"><h3>학급 투표</h3><button class="btn sm primary" id="vAdd">＋ 투표 만들기</button></div>' +
      (all.length ? all.map((v) => {
        const c = castOf(v.vid), res = v.open ? PORTAL.tally(v.opts, c) : (v.res || {});
        const not = st.filter((s) => !c[s.sid]);
        return '<div class="vote-card' + (v.open ? ' open' : '') + '"><div class="row between"><b>' + esc(v.title) + '</b><span class="chip ' + (!PORTAL.live(v) && v.open ? 'warn">' + PORTAL.waitLabel(v.pubAt) : v.open ? 'ok">진행 중' : '">끝남') + '</span></div>' + (v.memo ? '<p class="small muted">' + esc(v.memo) + '</p>' : '') + bars(v, res) +
          (v.open ? '<p class="small muted">' + (st.length - not.length) + '/' + st.length + '명 투표' + (not.length && not.length <= 12 ? ' · 아직: ' + not.map((s) => esc(s.name)).join(', ') : '') + '</p>' : '') +
          '<div class="row end">' + (v.open ? '<button class="btn sm ok" data-vc="' + v.vid + '">📣 마감하고 결과 발표</button>' : '<button class="btn sm" data-vo="' + v.vid + '">다시 열기</button>') + '<button class="btn sm ghost" data-vx="' + v.vid + '">🗑</button></div></div>';
      }).join('') : '<p class="muted small">학급 회의에서 정할 일을 투표로 물어봐요. 진행 중에는 학생에게 결과가 보이지 않고, 마감하면 결과가 발표돼요. 누가 무엇을 골랐는지는 이 화면에도 나오지 않아요.</p>');
    $('vAdd').onclick = () => voteEdit();
    el.querySelectorAll('[data-vc]').forEach((b) => (b.onclick = () => { const v = D().votes[b.dataset.vc]; up({ ['portal/votes/' + b.dataset.vc + '/open']: false, ['portal/votes/' + b.dataset.vc + '/res']: PORTAL.tally(v.opts, castOf(b.dataset.vc)), ['portal/votes/' + b.dataset.vc + '/endAt']: T.FB.now() }, '📣 결과를 발표했어요.'); }));
    el.querySelectorAll('[data-vo]').forEach((b) => (b.onclick = () => up({ ['portal/votes/' + b.dataset.vo + '/open']: true, ['portal/votes/' + b.dataset.vo + '/res']: null }, '다시 열었어요.')));
    el.querySelectorAll('[data-vx]').forEach((b) => (b.onclick = async () => {
      if (!(await ask('이 투표를 지울까요? 표도 함께 지워져요.', '지우기', true))) return;
      const o = { ['portal/votes/' + b.dataset.vx]: null }; Object.keys(castOf(b.dataset.vx)).forEach((s) => (o['portal/cast/' + s + '/' + b.dataset.vx] = null));
      up(o, '지웠어요.');
    }));
  }
  function voteEdit(title) {
    const m = T.modal('<h3>🗳️ 투표 만들기</h3><label class="field"><span>물어볼 것</span><input id="vT" maxlength="40" style="width:100%" value="' + esc(title || '') + '" placeholder="예) 학급 놀이 시간에 할 놀이"></label>' +
      '<label class="field"><span>설명 (선택)</span><input id="vM" maxlength="80" style="width:100%"></label>' +
      '<label class="field"><span>보기 (한 줄에 하나, 2~6개)</span><textarea id="vO" rows="5" style="width:100%" placeholder="피구\n보드게임\n영화 보기"></textarea></label>' +
      PORTAL.schHtml(0) +
      '<div class="row end"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="vS">열기</button></div>');
    PORTAL.schBind(m);
    m.querySelector('#vS').onclick = () => {
      const sch = PORTAL.schRead(m); if (sch.err) { toast(sch.err); return; }
      const t = m.querySelector('#vT').value.trim(), opts = [...new Set(m.querySelector('#vO').value.split('\n').map((x) => x.trim().slice(0, 30)).filter(Boolean))].slice(0, 6);
      if (!t || opts.length < 2) { toast('물어볼 것과 보기 두 개 이상을 넣어 주세요.'); return; }
      const v = { title: t, opts: {}, open: true, at: T.FB.now() }; opts.forEach((o, i) => (v.opts['o' + (i + 1)] = o));
      const memo = m.querySelector('#vM').value.trim(); if (memo) v.memo = memo;
      if (sch.at) { v.pubAt = sch.at; v.at = sch.at; }   // ⏰ 예약: 그 시각부터 학생에게 보이고 투표할 수 있다
      up({ ['portal/votes/' + PORTAL.newId()]: v }, sch.at ? PORTAL.waitLabel(sch.at).replace('게시 예정', '에 투표가 열려요') : '🗳️ 투표를 열었어요.').then(() => m.close(), () => {});
    };
  }
})();
