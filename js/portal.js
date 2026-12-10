/**
 * 우리반 체크보드 — 🏫 학급 포털 공통 도구 (학생·교사 화면이 함께 쓴다, 화면 없음 → node 시험 가능)
 *
 * 포털 = 체크보드를 '학교생활 첫 화면'으로: 시간표·급식·1인 1역·칭찬 우체통·학급 달력(D-day)·건의함·학급 투표·내 기록
 * 데이터는 모두 portal/ 아래 (CLAUDE.md §3-1). 여기에는 계산만 둔다:
 *   - 시간표: ttOf(tt, 날짜) → ['국어','수학', …]
 *   - 1인 1역: jobOf(sid, 명단, jobs, 날짜) → {jid, name, icon} | null   (돌아가기: 주마다 한 칸씩 / 고정: 선생님이 정한 대로)
 *   - D-day: dday(날짜, 오늘) → 'D-3' | 'D-Day' | null(지남)
 *   - 급식 글 다듬기: cleanMeal(나이스 글) → 한 줄에 하나
 *   - 주(월요일) 구하기: mondayOf, addDays
 */
(function (root) {
  'use strict';
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  const toDate = (s) => { const p = String(s).split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); };
  /** 그 날짜가 속한 주의 월요일 */
  const mondayOf = (s) => { const d = toDate(s); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return ymd(d); };
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const dayLabel = (s) => { const d = toDate(s); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WD[d.getDay()] + '요일'; };
  const shortDay = (s) => { const d = toDate(s); return (d.getMonth() + 1) + '/' + d.getDate() + '(' + WD[d.getDay()] + ')'; };

  /** 글('국어, 수학 ,,체육') → 교시 배열. 빈 교시는 '' 로 남기고 뒤쪽 빈칸만 자른다 */
  const splitTT = (s) => { const a = String(s || '').split(',').map((x) => x.trim()); while (a.length && !a[a.length - 1]) a.pop(); return a; };
  /** 그날 시간표: 그날만 바꾼 것(day)이 있으면 그것, 없으면 요일 기본(base/1~5). 주말은 [] */
  function ttOf(tt, date) {
    tt = tt || {};
    if ((tt.day || {})[date] != null) return splitTT(tt.day[date]);
    const w = toDate(date).getDay();
    return w >= 1 && w <= 5 ? splitTT((tt.base || {})[w]) : [];
  }

  /** 역할 목록(순서대로) */
  const jobList = (jobs) => Object.keys((jobs || {}).list || {}).map((k) => Object.assign({ jid: k }, jobs.list[k]))
    .sort((a, b) => (a.order || 0) - (b.order || 0) || (a.jid < b.jid ? -1 : 1));
  /**
   * 1인 1역 — 이 학생의 그 주 역할.
   *  고정(cfg.mode 'fix'): jobs.fix/{sid} = jid
   *  돌아가기(기본): 학생을 번호순으로 세우고 역할 자리(역할 × 인원)를 한 줄로 펴서, 주(cfg.every 주마다)가 바뀔 때마다 한 칸씩 민다.
   *    자리보다 학생이 많으면 남는 학생은 그 주 '쉬는 차례'(null) — 다음 주에는 밀려서 역할이 생긴다.
   *  계산이 순수해서 학생 기기도 명단(roster)만 있으면 자기 역할을 안다(따로 저장하지 않음).
   */
  function jobOf(sid, roster, jobs, date) {
    jobs = jobs || {};
    const list = jobList(jobs); if (!list.length) return null;
    const cfg = jobs.cfg || {};
    if (cfg.mode === 'fix') { const j = list.find((x) => x.jid === (jobs.fix || {})[sid]); return j || null; }
    const sids = Object.keys(roster || {}).filter((s) => roster[s] && roster[s].active !== false).sort((a, b) => roster[a].no - roster[b].no);
    const i = sids.indexOf(sid); if (i < 0) return null;
    const slots = []; list.forEach((j) => { for (let n = 0; n < Math.max(1, Math.min(10, Number(j.n) || 1)); n++) slots.push(j); });
    const L = Math.max(slots.length, sids.length);
    const start = mondayOf(cfg.start || '2026-03-02');
    const weeks = Math.floor(Math.round((toDate(mondayOf(date)) - toDate(start)) / 86400000) / 7);
    const shift = Math.floor(weeks / Math.max(1, Number(cfg.every) || 1));
    const k = (((i + shift) % L) + L) % L;
    return slots[k] || null;
  }
  /** 그 주 역할표: [{job, sids[]}] + 쉬는 학생 */
  function jobTable(roster, jobs, date) {
    const list = jobList(jobs), map = {}; const rest = [];
    Object.keys(roster || {}).filter((s) => roster[s] && roster[s].active !== false).sort((a, b) => roster[a].no - roster[b].no).forEach((s) => {
      const j = jobOf(s, roster, jobs, date); if (j) (map[j.jid] = map[j.jid] || []).push(s); else rest.push(s);
    });
    return { rows: list.map((j) => ({ job: j, sids: map[j.jid] || [] })), rest };
  }

  /** D-day 글. 지난 날은 null */
  function dday(date, today) {
    const n = Math.round((toDate(date) - toDate(today)) / 86400000);
    return n < 0 ? null : n === 0 ? 'D-Day' : 'D-' + n;
  }
  /** 달력 일정(날짜순). from 이후만 */
  const eventList = (events, from) => Object.keys(events || {}).map((k) => Object.assign({ eid: k }, events[k]))
    .filter((e) => e && e.date && (!from || e.date >= from)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  /** 나이스 급식 글 → 한 줄에 하나. <br/>·알레르기 번호 (1.2.5.)·별표를 뺀다 */
  function cleanMeal(s) {
    return String(s || '').split(/<br\s*\/?>|\n/i).map((x) => x.replace(/\([^)]*\)/g, '').replace(/[\d.]+$/g, '').replace(/[*#]/g, '').trim()).filter(Boolean).join('\n');
  }
  /** 투표 결과 세기: cast = {sid: 'o1'} → {o1: n} */
  function tally(opts, cast) {
    const r = {}; Object.keys(opts || {}).forEach((k) => (r[k] = 0));
    Object.values(cast || {}).forEach((v) => { if (r[v] != null) r[v]++; });
    return r;
  }
  const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  const api = { ymd, toDate, addDays, mondayOf, dayLabel, shortDay, splitTT, ttOf, jobList, jobOf, jobTable, dday, eventList, cleanMeal, tally, newId, WD };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.PORTAL = api;
})(typeof window !== 'undefined' ? window : globalThis);
