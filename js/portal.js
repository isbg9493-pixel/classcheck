/**
 * 우리반 체크보드 — 🏫 학급 포털 공통 도구 (학생·교사 화면이 함께 쓴다, 화면 없음 → node 시험 가능)
 *
 * 포털 = 체크보드를 '학교생활 첫 화면'으로: 시간표·급식·1인 1역·칭찬 우체통·학급 달력(D-day)·건의함·학급 투표·내 기록
 * 데이터는 모두 portal/ 아래 (CLAUDE.md §3-1). 여기에는 계산만 둔다:
 *   - 시간표: ttOf(tt, 날짜) → ['국어','수학', …] · 전담/강사·가는 곳: subOf(tt, 과목)
 *   - 1인 1역: jobOf(sid, 명단, jobs, 날짜) → {jid, name, icon} | null   (돌아가기: 주마다 한 칸씩 / 고정: 선생님이 정한 대로)
 *   - 달력 보기: calHtml(달, 일정, {today, sel, off}) — 학생·교사가 같은 그림을 쓴다
 *   - 일정 한꺼번에 올리기: parseEvents(표 글) — 날짜 글 읽기 parseDate, 아이콘 짐작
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

  /* ---------- 🚶 전담·강사 수업 (2026-12-11) ----------
   * portal/tt/sub/{id} = {n: 과목 이름, k: 'sp'(전담) | 'in'(강사) | ''(담임), room: 가는 곳}
   * 과목 이름으로 찾는다(시간표 칸의 글과 같아야 함). 같은 과목인데 어떤 날만 전담이면 '체육(전담)'처럼 이름을 나눠 쓴다. */
  const SUB_KIND = { sp: '전담', in: '강사' };
  const subList = (tt) => Object.keys((tt || {}).sub || {}).map((k) => Object.assign({ id: k }, tt.sub[k])).filter((x) => x && x.n);
  /** 이 과목의 전담·강사·장소 정보 → {k, kind:'전담', room} | null(담임 수업·장소 없음) */
  function subOf(tt, name) {
    const nm = String(name || '').trim(); if (!nm) return null;
    const s = subList(tt).find((x) => String(x.n).trim() === nm);
    return s && (s.k || s.room) ? { k: s.k || '', kind: SUB_KIND[s.k] || '', room: s.room || '' } : null;
  }
  /** 시간표(요일 기본 + 하루만 바꾼 날)에 나오는 과목 이름들 (나온 순서) */
  function subjectsOf(tt) {
    const out = []; tt = tt || {};
    Object.keys(tt.base || {}).sort().forEach((w) => splitTT(tt.base[w]).forEach((x) => { if (x && out.indexOf(x) < 0) out.push(x); }));
    Object.keys(tt.day || {}).forEach((d) => splitTT(tt.day[d]).forEach((x) => { if (x && out.indexOf(x) < 0) out.push(x); }));
    return out;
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

  /* ---------- 🗓️ 달력 보기 (학생·교사 공용, 글자만 만든다) ---------- */
  const escH = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const addMonthP = (m, n) => { const p = m.split('-').map(Number), d = new Date(p[0], p[1] - 1 + n, 1); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); };
  /** 그 달의 주들: [[날짜|null × 7] …] (일요일부터) */
  function monthWeeks(month) {
    const p = month.split('-').map(Number), first = new Date(p[0], p[1] - 1, 1), last = new Date(p[0], p[1], 0).getDate();
    const cells = []; for (let i = 0; i < first.getDay(); i++) cells.push(null);
    for (let d = 1; d <= last; d++) cells.push(month + '-' + pad2(d));
    while (cells.length % 7) cells.push(null);
    const weeks = []; for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    return weeks;
  }
  /**
   * 달력 한 달 HTML. 칸마다 그날 일정(아이콘 + 이름, 2개까지 + '+n'), 오늘·고른 날·쉬는 날(off(date) 가 참) 표시.
   *  칸은 button[data-day] — 누르면 무엇을 할지는 부르는 쪽이 정한다(학생: 그날 일정 보기 / 교사: 그날 일정 더하기·고치기)
   */
  function calHtml(month, events, opt) {
    opt = opt || {};
    const by = {}; eventList(events).forEach((e) => (by[e.date] = by[e.date] || []).push(e));
    const head = WD.map((w, i) => '<span class="' + (i === 0 ? 'sun' : i === 6 ? 'sat' : '') + '">' + w + '</span>').join('');
    const body = monthWeeks(month).map((wk) => wk.map((d, i) => {
      if (!d) return '<span class="cal-cell blank"></span>';
      const ev = by[d] || [], off = opt.off ? opt.off(d) : null;
      const cls = 'cal-cell' + (d === opt.today ? ' today' : '') + (d === opt.sel ? ' sel' : '') + (d < (opt.today || '') ? ' past' : '') + (i === 0 || (off && i !== 6) ? ' sun' : i === 6 ? ' sat' : '') + (ev.length ? ' has' : '');
      return '<button type="button" class="' + cls + '" data-day="' + d + '"' + (off && i > 0 && i < 6 ? ' title="' + escH(off) + '"' : '') + '><b>' + Number(d.slice(8)) + '</b>' +
        ev.slice(0, 2).map((e) => '<em' + (e.tk ? ' class="tk"' : '') + '>' + escH((e.icon || '📌') + ' ' + e.title) + '</em>').join('') + (ev.length > 2 ? '<em class="more">+' + (ev.length - 2) + '</em>' : '') + '</button>';
    }).join('')).join('');
    return '<div class="cal"><div class="cal-head">' + head + '</div><div class="cal-grid">' + body + '</div></div>';
  }
  const monthTitle = (m) => { const p = m.split('-').map(Number); return p[0] + '년 ' + p[1] + '월'; };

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
  /* ---------- 📥 일정 한꺼번에 올리기 (엑셀·붙여넣기) ---------- */
  const ICON_GUESS = [[/방학|개학/, '🏖️'], [/졸업|입학|종업|수료/, '🎓'], [/시험|평가|진단|받아쓰기|단원/, '📝'], [/체험|소풍|견학|수련|수학여행/, '🚌'], [/운동회|체육|스포츠|대회/, '🏃'], [/상담/, '💬'], [/학예|발표|공연|축제/, '🎭'], [/생일/, '🎂'], [/회의|다모임/, '🙋'], [/안전|대피|훈련/, '🦺'], [/독서|도서/, '📚'], [/급식|우유/, '🍚'], [/휴업|쉬는|공휴/, '😴']];
  const guessIcon = (t) => { const h = ICON_GUESS.find((x) => x[0].test(t)); return h ? h[1] : '📌'; };
  /** 날짜 글 → 'YYYY-MM-DD' | null. 2026-12-24 · 2026.12.24. · 2026/12/24 · 20261224 · 12/24 · 12.24 · 12월 24일 · 12/24/26(엑셀 기본) · '12/24~12/26'(시작 날)
   *  해가 없으면 today 가 속한 학년도(3월~다음 해 2월) 안의 날짜로 본다 */
  function parseDate(s, today) {
    s = String(s == null ? '' : s).trim().split(/[~∼～]|\s-\s/)[0].replace(/\([^)]*\)/g, '').trim();
    let y, m, d, x;
    if ((x = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else if ((x = /^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/.exec(s))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else if ((x = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(s))) { m = +x[1]; d = +x[2]; y = +x[3]; if (y < 100) y += 2000; }
    else if ((x = /^(\d{1,2})\s*[-./월]\s*(\d{1,2})/.exec(s))) {
      m = +x[1]; d = +x[2];
      const t = toDate(today || ymd(new Date())), sy = t.getMonth() + 1 >= 3 ? t.getFullYear() : t.getFullYear() - 1;
      y = m >= 3 ? sy : sy + 1;
    } else return null;
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d && y >= 2000 && y <= 2100 ? ymd(dt) : null;
  }
  /**
   * 🗂️ 쪽지·공문 한 줄에서 '제출 기한' 날짜 고르기 (2026-12-14) — AI 가 기한을 못 찾았거나 기간의 시작 날을 골랐을 때 고쳐 주려고
   *  예) '◁ [제출] … 안내(수정) (12/8/박광호) 12/15(화)~12.23.(수) 교육행정데이터 통합관리시스템 제출' → 끝 날 2026-12-23
   *  - '(12/8/박광호)' 처럼 날짜/이름이 함께 든 괄호는 쪽지를 보낸 날·보낸 사람이라 뺀다
   *  - 날짜 모양: 12/23 · 12.23. · 12월 23일 · 2026.12.23. · 2026-12-23 (요일 괄호는 무시)
   *  - 기간(A~B, A-B)이 있으면 끝 날 B, 없으면 '까지' 바로 앞 날짜, 그것도 없으면 마지막 날짜
   * @returns {{date: string, start?: string}|null}
   */
  function dueOf(text, today) {
    let s = String(text || '').replace(/\(\s*\d{1,2}\s*[./]\s*\d{1,2}\s*[./][^)]*[^\d\s./)][^)]*\)/g, ' ')   // (12/8/박광호) 보낸 날·사람
      .replace(/\((?:월|화|수|목|금|토|일)\)/g, '')   // 요일
      .replace(/(\d{4})-(\d{1,2})-(\d{1,2})/g, '$1.$2.$3.');   // 2026-12-23 → 2026.12.23.
    const D = '(?:(\\d{4})\\s*[./년-]\\s*)?(\\d{1,2})\\s*(?:[./]|월\\s*)\\s*(\\d{1,2})\\s*(?:일|\\.)?';
    const pick = (m, i) => { const y = m[i], mo = m[i + 1], d = m[i + 2]; return y ? parseDate(y + '-' + mo + '-' + d, today) : parseDate(mo + '/' + d, today); };
    const rng = new RegExp(D + '\\s*[~∼～-]\\s*' + D);
    let x = rng.exec(s);
    if (x) {
      const a = pick(x, 1), b = pick(x, 4);
      if (a && b) return { date: b < a ? a : b, start: a };
    }
    const all = []; const re = new RegExp(D, 'g'); let m;
    while ((m = re.exec(s))) { const v = pick(m, 1); if (v) all.push({ v, end: re.lastIndex }); }
    if (!all.length) return null;
    const until = all.find((a) => /^\s*(?:\d{1,2}\s*:\s*\d{2}\s*)?(?:까지|한|마감)/.test(s.slice(a.end, a.end + 12)));
    return { date: (until || all[all.length - 1]).v };
  }

  /**
   * 표 글(탭·쉼표로 나눈 줄들) → [{date, title, icon, dd, line, err?}]
   *  첫 줄이 머리글(날짜·일정…)이면 이름으로 열을 찾고, 아니면 1열 날짜 · 2열 일정 · 3열 아이콘 · 4열 D-day.
   *  아이콘이 비면 일정 이름으로 짐작한다. D-day 열이 N·X·아니오·false·0 이면 학생 화면 D-day 에 안 보임.
   */
  function parseEvents(text, today) {
    const rows = String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.replace(/[\t,\s]/g, ''))
      .map((l) => (l.indexOf('\t') >= 0 ? l.split('\t') : l.split(',')).map((c) => c.trim().replace(/^"(.*)"$/, '$1')));
    if (!rows.length) return [];
    const col = { date: 0, title: 1, icon: 2, dd: 3 };
    const head = rows[0], isHead = !parseDate(head[0], today) && head.some((c) => /날짜|일자|언제|일정|행사|내용/.test(c));
    if (isHead) {
      const find = (re) => head.findIndex((c) => re.test(c));
      const f = { date: find(/날짜|일자|언제|기간/), title: find(/일정|행사|내용|이름|제목/), icon: find(/아이콘|그림|이모지/), dd: find(/d-?day|디데이/i) };
      Object.keys(f).forEach((k) => { col[k] = f[k]; });
      if (col.date < 0) col.date = 0; if (col.title < 0) col.title = col.date === 0 ? 1 : 0;
    }
    return rows.slice(isHead ? 1 : 0).map((r, i) => {
      const date = parseDate(r[col.date], today), title = String(r[col.title] || '').slice(0, 24);
      const icon = col.icon >= 0 && r[col.icon] && !/^\d|^[A-Za-z가-힣]{3,}/.test(r[col.icon]) ? String(r[col.icon]).slice(0, 4) : guessIcon(title);
      const e = { date, title, icon, dd: !(col.dd >= 0 && /^(n|no|x|아니오|아니요|false|0|안 ?함)$/i.test(String(r[col.dd] || '').trim())), line: i + 1 + (isHead ? 1 : 0) };
      if (!date) e.err = '날짜를 읽지 못했어요 (' + String(r[col.date] || '빈칸').slice(0, 14) + ')'; else if (!title) e.err = '일정 이름이 없어요';
      return e;
    });
  }
  const evKey = (e) => e.date + '|' + String(e.title).replace(/\s/g, '');

  const newId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---------- 🤝 짝 매칭 · 💬 채팅 · 📌 게시판 공통 ---------- */
  /** 짝 매칭 낱말(그림 + 낱말) — 한 판에 겹치지 않게 앞에서부터 쓴다. 40개면 2명씩 80명까지 */
  const MATCH_WORDS = ['🐶 강아지', '🐱 고양이', '🐰 토끼', '🐻 곰', '🦊 여우', '🐼 판다', '🐯 호랑이', '🦁 사자', '🐧 펭귄', '🐬 돌고래', '🐢 거북', '🦉 부엉이',
    '🍎 사과', '🍌 바나나', '🍇 포도', '🍉 수박', '🍓 딸기', '🍑 복숭아', '🍊 귤', '🥝 키위', '🌻 해바라기', '🌵 선인장', '🍄 버섯', '🌈 무지개',
    '🚀 로켓', '🚲 자전거', '⛵ 돛단배', '🚂 기차', '🎈 풍선', '🎸 기타', '🥁 북', '🔔 종', '⚽ 축구공', '🏀 농구공', '🪁 연', '🧩 퍼즐', '⭐ 별', '🌙 달', '☀️ 해', '❄️ 눈송이'];
  /**
   * 짝 짓기: 학생을 섞어 size 명씩 묶고 묶음마다 낱말 하나.
   *  남는 학생은 마지막 묶음들에 한 명씩 얹는다(혼자 남는 학생이 없게) — 19명·2명씩이면 2명 묶음 8개 + 3명 묶음 1개.
   *  돌려주는 것: [{w: 낱말, sids: [...]}]   rnd = 0~1 난수 함수(시험할 때 고정)
   */
  function makeMatch(sids, size, rnd) {
    const r = rnd || Math.random, a = sids.slice(), n = Math.max(2, Math.min(6, Number(size) || 2));
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    if (a.length < 2) return a.length ? [{ w: MATCH_WORDS[0], sids: a }] : [];
    const g = Math.max(1, Math.floor(a.length / n)), groups = [];
    for (let i = 0; i < g; i++) groups.push(a.slice(i * n, i * n + n));
    a.slice(g * n).forEach((s, i) => groups[groups.length - 1 - (i % groups.length)].push(s));
    const words = MATCH_WORDS.slice(); for (let i = words.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = words[i]; words[i] = words[j]; words[j] = t; }
    return groups.map((x, i) => ({ w: words[i % words.length] + (i >= words.length ? ' ' + (Math.floor(i / words.length) + 1) : ''), sids: x }));
  }
  const fileSize = (n) => (n >= 1048576 ? String(Math.round(n / 104857.6) / 10) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB');
  const FILE_MAX = 1048576, FILE_N = 3;   // 게시판 첨부: 한 개 1MB, 글 하나에 3개 (무료 Firebase 에는 파일 저장소가 없어 DB 에 넣는다)
  /** 채팅 시각: 오늘이면 '오후 2:05', 아니면 '12/11 오후 2:05' */
  function chatTime(ms, todayYmd) {
    const d = new Date(ms), h = d.getHours(), t = (h < 12 ? '오전 ' : '오후 ') + (h % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0');
    return ymd(d) === todayYmd ? t : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + t;
  }
  /** 주소 다듬기: http(s) 만. 앞에 아무것도 없으면 https:// 를 붙인다 */
  function cleanUrl(u) { u = String(u || '').trim(); if (!u) return ''; if (!/^https?:\/\//i.test(u)) u = 'https://' + u; return /^https?:\/\/[^\s"'<>]+\.[^\s"'<>]+$/i.test(u) ? u.slice(0, 500) : ''; }

  /** 글 속 주소(http·https·www.)를 새 탭으로 열리는 링크로 — 채팅·게시판 댓글·공지 글. 나머지 글자는 모두 안전하게 바꾼다(태그가 못 들어옴) */
  function linkify(text) {
    const e = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    return String(text == null ? '' : text).split(/((?:https?:\/\/|www\.)[^\s<>"']+)/gi).map((part, i) => {
      if (i % 2 === 0) return e(part);
      const tail = (part.match(/[.,!?)\]]+$/) || [''])[0], raw = tail ? part.slice(0, -tail.length) : part, u = cleanUrl(raw);   // 문장 끝 마침표·괄호는 주소에서 뺀다
      return (u ? '<a href="' + e(u) + '" target="_blank" rel="noopener noreferrer">' + e(raw) + '</a>' : e(raw)) + e(tail);
    }).join('');
  }
  /** data: 주소(파일 내용)를 파일로 내려받기 — 브라우저에서만. 아이패드 사파리는 '다운로드' 물음이 뜬다 */
  function saveData(dataUrl, name) {
    const a = document.createElement('a');
    try {
      const [head, b64] = String(dataUrl).split(','), mime = (head.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
      const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      a.href = URL.createObjectURL(new Blob([u8], { type: mime })); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch (e) { a.href = dataUrl; }
    a.download = name || '파일'; document.body.appendChild(a); a.click(); a.remove();
  }

  /** 게시판 댓글을 화면 순서로: 맨 위 댓글(시간순) 바로 아래에 그 답글들(시간순). 답글 = r(맨 위 댓글 id) 가 있는 것.
   *  맨 위 댓글이 지워진 답글은 맨 위 댓글처럼 보여 준다. 돌려주는 줄: {cid, …, re(답글인지), root(답글을 달 때 쓸 맨 위 댓글 id)} */
  /** 📌 게시판 순서 (2026-12-16): 공지(pin)는 맨 위 — 선생님이 순서를 정한 것(pord 작은 수부터)은 그 순서,
   *  아직 순서가 없는 공지(새로 고정한 것)는 그보다 앞에 최신순. 나머지 글은 최신순.
   *  돌려줌 { pins: [...], rest: [...] } (각 글에 id 붙임) */
  function noticeOrder(notice) {
    const all = Object.keys(notice || {}).map((k) => Object.assign({ id: k }, notice[k])).filter((p) => p && p.title);
    const byNew = (a, b) => (b.at || 0) - (a.at || 0);
    const pins = all.filter((p) => p.pin), rest = all.filter((p) => !p.pin).sort(byNew);
    const free = pins.filter((p) => typeof p.pord !== 'number').sort(byNew);
    const ord = pins.filter((p) => typeof p.pord === 'number').sort((a, b) => a.pord - b.pord || byNew(a, b));
    return { pins: free.concat(ord), rest };
  }
  function cmtTree(all) {
    all = all || {};
    const cs = Object.keys(all).filter((k) => all[k]).map((k) => Object.assign({ cid: k }, all[k])).sort((a, b) => (a.at || 0) - (b.at || 0));
    const isRe = (c) => !!(c.r && all[c.r] && !all[c.r].r), out = [];
    cs.filter((c) => !isRe(c)).forEach((c) => {
      out.push(Object.assign(c, { re: false, root: c.cid }));
      cs.filter((k) => isRe(k) && k.r === c.cid).forEach((k) => out.push(Object.assign(k, { re: true, root: c.cid })));
    });
    return out;
  }

  /* ================= 🎁 마니또 (2026-12-15) =================
   * '한 바퀴 원': 참여 학생을 한 줄로 이어 A→B→C→…→A. 서로가 서로의 마니또(A↔B)가 되는 일이 없고,
   * 중간에 한 명이 빠져도 그 학생 앞뒤만 이으면 된다(다른 학생 짝은 그대로).
   * maniw = {giver: {to: receiver}}  (giver 가 receiver 를 몰래 챙긴다)
   */
  const MANI_MISSIONS = [
    '친구에게 먼저 밝게 인사하기', '친구의 좋은 점 하나 찾아서 몰래 적어 두기', '친구가 들고 있는 짐 들어 주기',
    '친구 책상 주변 쓰레기 몰래 치워 주기', '친구 이름을 불러 주며 칭찬 한마디 하기', '친구가 발표하면 크게 박수 쳐 주기',
    '쉬는 시간에 친구에게 말 걸어 보기', '친구에게 비밀 쪽지 한 통 보내기', '친구가 모르는 것 친절하게 알려 주기',
    '친구에게 연필이나 지우개 빌려주기', '급식 시간에 친구 옆에서 이야기 나누기', '친구가 좋아하는 것 알아내기',
    '친구에게 고맙다고 말할 일 만들기', '친구와 같이 놀자고 먼저 말하기', '친구가 힘들어 보이면 괜찮은지 물어보기',
    '친구 신발장이나 사물함 정리 몰래 도와주기', '친구에게 응원 한마디 하기', '친구에게 오늘의 좋은 소식 전해 주기',
    '친구 그림이나 글을 보고 멋지다고 말하기', '크리스마스 카드에 들어갈 따뜻한 말 미리 생각하기'
  ];
  const maniKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
  /** 금지 짝 목록(['s01|s05', …] 또는 {id: 's01|s05'}) → 빠르게 찾는 표. 짝 금지는 양쪽 다(A가 B도, B가 A도 안 됨) */
  function maniBanSet(bans) {
    const out = {}; (Array.isArray(bans) ? bans : Object.values(bans || {})).forEach((x) => { const p = String(x || '').split('|'); if (p[0] && p[1] && p[0] !== p[1]) out[maniKey(p[0], p[1])] = true; });
    return out;
  }
  /**
   * 마니또 원 만들기. sids = 참여 학생, bans = 금지 짝. 돌려줌 = 원 순서 [a, b, c…] (a→b, b→c, …, 마지막→a) 또는 null(못 만듦)
   * 3명 이상이어야 한다(2명이면 서로가 서로의 마니또가 됨). 무작위로 섞은 뒤 '금지 짝이 아닌 다음 사람'을 골라 가는 백트래킹.
   */
  function makeMani(sids, bans, rnd) {
    const r = rnd || Math.random, n = sids.length; if (n < 3) return null;
    const B = maniBanSet(bans), bad = (a, b) => !!B[maniKey(a, b)];
    const shuf = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
    let steps = 0;
    for (let tryN = 0; tryN < 30; tryN++) {
      const order = shuf(sids), path = [order[0]], used = { [order[0]]: true };
      const go = () => {
        if (++steps > 200000) return false;
        if (path.length === n) return !bad(path[n - 1], path[0]);
        const last = path[path.length - 1];
        for (const s of shuf(sids)) {
          if (used[s] || bad(last, s)) continue;
          used[s] = true; path.push(s);
          if (go()) return true;
          path.pop(); delete used[s];
        }
        return false;
      };
      if (go()) return path;
      if (steps > 200000) break;
    }
    return null;
  }
  /** 원 순서 → maniw 값 {giver: {to, at}} */
  function maniPairs(order, at) {
    const w = {}; order.forEach((s, i) => (w[s] = { to: order[(i + 1) % order.length], at: at || 0 })); return w;
  }
  /** maniw 에서 원 순서 되찾기(시작 = first 또는 번호가 가장 앞인 학생). 끊겼거나 여러 고리면 ok:false */
  function maniChain(maniw, first) {
    const w = maniw || {}, ks = Object.keys(w).filter((k) => w[k] && w[k].to).sort();
    if (!ks.length) return { order: [], ok: false };
    const start = first && w[first] ? first : ks[0], order = [start], seen = { [start]: true };
    let cur = w[start].to;
    while (cur && cur !== start && !seen[cur] && w[cur]) { order.push(cur); seen[cur] = true; cur = w[cur].to; }
    return { order, ok: cur === start && order.length === ks.length };
  }
  /** 누가 이 학생의 마니또인지 (receiver → giver) */
  function maniGiverOf(maniw, sid) { const w = maniw || {}; return Object.keys(w).find((g) => w[g] && w[g].to === sid) || null; }
  /** 한 학생을 원에서 빼기(전학·오래 결석): 그 학생을 챙기던 사람이 그 학생이 챙기던 친구를 이어받는다. 돌려줌 = update 할 조각 또는 null(3명 아래가 됨) */
  function maniDrop(maniw, sid, at) {
    const w = maniw || {}; if (!w[sid]) return null;
    const g = maniGiverOf(w, sid), to = w[sid].to;
    if (!g || !to || g === to || Object.keys(w).length <= 3) return null;
    return { ['portal/maniw/' + sid]: null, ['portal/maniw/' + g]: { to, at: at || 0 } };
  }
  /** 오늘의 미션: 시작한 날부터 하루에 하나씩 차례로 (목록 끝에 가면 처음부터) */
  function maniMission(list, startDay, day) {
    const L = (list && list.length ? list : MANI_MISSIONS);
    const n = Math.max(0, Math.round((toDate(day) - toDate(startDay)) / 86400000));
    return L[n % L.length];
  }
  /** 선생님이 고친 미션 글(한 줄에 하나) → 목록. 비면 기본 목록 */
  const maniMissions = (txt) => { const l = String(txt || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 60); return l.length ? l : MANI_MISSIONS; };

  /* ⏰ 예약 게시(2026-12-17, 게시판 글·학급 투표 공용 — 체크보드 보드의 예약 게시와 같은 뜻): pubAt(ms) 전에는 학생 화면에 없다.
     live(x, now) = 지금 학생에게 보이는가 · waitLabel = '⏰ 12/18 08:30 게시 예정' · schHtml/schRead = 편집 창의 예약 칸 */
  const pad = (n) => String(n).padStart(2, '0');
  const live = (x, now) => !(x && x.pubAt && x.pubAt > (now || Date.now()));
  const localDT = (t) => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const waitLabel = (t) => { const d = new Date(t); return '⏰ ' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' 게시 예정'; };
  function schHtml(pubAt, now) {
    const on = !!(pubAt && pubAt > (now || Date.now()));
    return '<div class="field sch-box"><label class="chk"><input type="checkbox" class="schOn"' + (on ? ' checked' : '') + '> ⏰ 예약 게시</label>' +
      '<div class="sch-when"' + (on ? '' : ' hidden') + '><input type="datetime-local" class="schAt" value="' + (on ? localDT(pubAt) : '') + '"> <span class="small muted">이 시각부터 학생에게 보여요</span></div></div>';
  }
  function schBind(m) { const c = m.querySelector('.schOn'), w = m.querySelector('.sch-when'); if (c && w) c.onchange = () => { w.hidden = !c.checked; }; }
  /** → {at: 0(바로) | ms} 또는 {err: 안내 글} */
  function schRead(m, now) {
    const c = m.querySelector('.schOn'); if (!c || !c.checked) return { at: 0 };
    const v = m.querySelector('.schAt').value; if (!v) return { err: '예약할 날짜와 시각을 골라 주세요.' };
    const t = new Date(v).getTime(); if (!t) return { err: '예약 시각을 다시 골라 주세요.' };
    if (t <= (now || Date.now()) + 30000) return { err: '예약 시각이 이미 지났어요. 뒤의 시각을 고르거나 예약을 꺼 주세요.' };
    return { at: t };
  }
  const api = { live, waitLabel, schHtml, schBind, schRead, MANI_MISSIONS, maniBanSet, makeMani, maniPairs, maniChain, maniGiverOf, maniDrop, maniMission, maniMissions, noticeOrder, cmtTree, dueOf, ymd, toDate, addDays, mondayOf, dayLabel, shortDay, splitTT, ttOf, subList, subOf, subjectsOf, SUB_KIND, jobList, jobOf, jobTable, dday, eventList, monthWeeks, calHtml, monthTitle, addMonth: addMonthP, parseDate, parseEvents, guessIcon, evKey, cleanMeal, tally, newId, WD, MATCH_WORDS, makeMatch, fileSize, FILE_MAX, FILE_N, chatTime, cleanUrl, saveData, linkify };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.PORTAL = api;
})(typeof window !== 'undefined' ? window : globalThis);
