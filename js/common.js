/**
 * 우리반 체크보드 — 공통 도구 (교사·학생·설정 화면이 함께 쓴다)
 *
 *  - 화면 도구: $, esc, toast, store, setConn
 *  - 데이터 도구: arr, monthKey, monthLabel, todayStr, pad2, sidOf
 *  - 명단 읽기: parseRoster(글) → [{no, name, g, grp}]
 *  - 모둠 점수: dayScores(하루: 체크 10점 + 보너스) · monthScores(누적) · calcScores(달성률, 옛 방식) — 교사 기기가 계산해서 발표할 때만 pub에 올린다
 *  - 쉬는 날: offDay('YYYY-MM-DD', meta) → 주말·공휴일·선생님이 정한 쉬는 날이면 이유 글, 아니면 null (학생은 그날 체크 못 함)
 *  - 효과: SFX(딩동), FX.confetti()
 *
 * 계산 함수(parseRoster, calcScores 등)는 node 시험(tools/test.js)에서도 불러 쓰므로 DOM을 쓰지 않는다.
 */
(function (root) {
  'use strict';

  /* ---------- 데이터 도구 ---------- */
  const pad2 = (n) => String(n).padStart(2, '0');
  /** 번호 → 학생 ID (s01, s02 …). 번호가 같으면 같은 학생으로 본다 */
  const sidOf = (no) => 's' + pad2(Number(no));
  /** Firebase는 배열을 객체로 돌려주거나 빈 배열을 지운다 → 항상 배열로 바꿔 쓴다 */
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => x != null) : v && typeof v === 'object' ? Object.values(v) : []);
  const todayStr = (d) => { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  const monthKey = (d) => { d = d || new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); };
  const monthLabel = (m) => { const p = String(m || '').split('-'); return p.length === 2 ? Number(p[0]) + '년 ' + Number(p[1]) + '월' : m; };
  /** 'YYYY-MM' 에 n달 더하기 */
  const addMonth = (m, n) => {
    const p = m.split('-').map(Number); const d = new Date(p[0], p[1] - 1 + n, 1);
    return monthKey(d);
  };
  const genderLabel = (g) => (g === 'M' ? '남' : g === 'F' ? '여' : '-');

  /** 성별 글자 → 'M' | 'F' | '' */
  function normGender(s) {
    s = String(s || '').trim().toLowerCase();
    if (/^(남|남자|남학생|m|male|boy|1)$/.test(s)) return 'M';
    if (/^(여|여자|여학생|f|female|girl|2)$/.test(s)) return 'F';
    return '';
  }

  /** 한 줄을 칸으로 나누기 (탭 → 쉼표 순서, 따옴표 처리) */
  function splitLine(line) {
    if (line.indexOf('\t') >= 0) return line.split('\t').map((c) => c.trim());
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (ch === ',' && !q) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }

  const HEAD = {
    no: /^(번호|출석번호|no|num|번)$/i,
    name: /^(이름|성명|학생|학생이름|name)$/i,
    g: /^(성별|남녀|gender|sex)$/i,
    grp: /^(모둠|모둠번호|조|팀|group|모둠명)$/i
  };

  /**
   * 명단 글 읽기. 엑셀에서 복사한 표(탭) / CSV(쉼표) 모두 된다.
   * 머리글이 있으면 이름으로 열을 찾고(순서 자유), 없으면 번호,이름,성별,모둠 순서로 본다.
   * @returns {{rows:Array<{no:number,name:string,g:string,grp:string}>, errors:string[]}}
   */
  function parseRoster(text) {
    const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
    const errors = [], rows = [];
    if (!lines.length) return { rows, errors: ['내용이 비어 있어요.'] };
    let col = { no: 0, name: 1, g: 2, grp: 3 }, start = 0;
    const first = splitLine(lines[0]);
    if (first.some((c) => HEAD.name.test(c) || HEAD.no.test(c))) {
      col = { no: -1, name: -1, g: -1, grp: -1 };
      first.forEach((c, i) => { Object.keys(HEAD).forEach((k) => { if (col[k] < 0 && HEAD[k].test(c)) col[k] = i; }); });
      if (col.name < 0) return { rows, errors: ['머리글에서 "이름" 열을 찾지 못했어요.'] };
      start = 1;
    }
    const seen = {};
    for (let i = start; i < lines.length; i++) {
      const c = splitLine(lines[i]);
      const name = (col.name >= 0 ? c[col.name] : '') || '';
      let no = col.no >= 0 ? parseInt(c[col.no], 10) : NaN;
      if (!name && isNaN(no)) continue;
      if (isNaN(no)) no = rows.length + 1;   // 번호 열이 없으면 순서대로
      if (!name) { errors.push((i + 1) + '번째 줄: 이름이 비어 있어요.'); continue; }
      if (no < 1 || no > 999) { errors.push((i + 1) + '번째 줄: 번호(' + no + ')가 이상해요.'); continue; }
      if (seen[no]) { errors.push((i + 1) + '번째 줄: ' + no + '번이 두 번 나와요.'); continue; }
      if (name.length > 20) { errors.push((i + 1) + '번째 줄: 이름이 너무 길어요.'); continue; }
      seen[no] = 1;
      const g = col.g >= 0 ? normGender(c[col.g]) : '';
      const grp = col.grp >= 0 ? String(c[col.grp] || '').trim() : '';
      rows.push({ no, name: name.trim(), g, grp });
    }
    rows.sort((a, b) => a.no - b.no);
    if (!rows.length && !errors.length) errors.push('학생을 한 명도 찾지 못했어요.');
    return { rows, errors };
  }

  /* ---------- 체크 종류 (교사가 추가·수정·삭제) ---------- */
  /**
   * 기본 체크 종류. 처음 교사 화면을 열 때 types가 비어 있으면 이것으로 채운다.
   *  kind  'hw' = 한 번 체크 / 'notice' = 항목별(통신문, 최대 5개) / 'memo' = 📢 알림장(읽고 확인 퀴즈를 맞혀야 체크, 맞힐 때까지 다시)
   *  daily true = 매일 새로 체크 (우유·잔반처럼 한 번 만들어 두면 날마다 새 칸)
   *  proof 'none' | 'opt'(선택) | 'req'(필수) — 사진·영상 링크·메모 증빙
   *  icon 체크 전 아이콘 / done 체크 뒤 아이콘 / sound 체크할 때 소리
   */
  const DEFAULT_TYPES = {
    milk: { name: '우유', icon: '🐄', done: '🥛', sound: 'moo', kind: 'hw', daily: true, proof: 'none', order: 1 },
    lunch: { name: '잔반 통과', icon: '🍱', done: '😋', sound: 'yum', kind: 'hw', daily: true, dual: true, proof: 'none', order: 2 },
    hw: { name: '과제 제출', icon: '📝', done: '💯', sound: 'ding', kind: 'hw', daily: false, proof: 'req', order: 3 },
    notice: { name: '가정통신문', icon: '📄', done: '📨', sound: 'paper', kind: 'notice', daily: false, proof: 'none', order: 4, items: ['동의서'] },
    memo: { name: '알림장', icon: '📢', done: '📗', sound: 'ding', kind: 'memo', daily: false, proof: 'none', order: 5 }
  };
  const SOUNDS = { moo: '🐄 음메~', yum: '😋 냠냠', ding: '🔔 딩동', paper: '📨 슥 (종이)', pop: '🫧 뽁', fanfare: '🎺 빰빠밤', none: '🔇 소리 없음' };

  /** 📢 알림장 확인 퀴즈 → [{k:'q1', q:'질문', o:['보기',…]}] (정답은 quizKey/{bid} — 선생님만 읽음, 채점은 보안 규칙이 한다) */
  function memoQuiz(board) {
    const qz = (board && board.quiz) || {};
    return ['q1', 'q2', 'q3'].filter((k) => qz[k] && qz[k].q).map((k) => ({ k, q: String(qz[k].q), o: arr(qz[k].o).map(String) }));
  }

  /** 📷 증빙 사진 목록: 예전 한 장(글자) 또는 여러 장 {p1..p5} → ['data:image…', …] */
  const PF_MAX = 5;
  function imgList(v) {
    if (!v) return [];
    if (typeof v === 'string') return [v];
    return ['p1', 'p2', 'p3', 'p4', 'p5'].map((k) => v[k]).filter((x) => typeof x === 'string' && x);
  }

  /* ---------- 체크 계산 ---------- */
  function boardItems(board) { return board && board.kind === 'notice' ? Object.keys(board.items || {}) : null; }
  /** 체크 하나(chk)가 몇 칸 중 몇 칸인지 (day = 매일 보드의 그 날짜 'YYYY-MM-DD', 이중 확인을 켜기 전 기록인지 볼 때 씀) */
  function cellScore(board, chk, day) {
    const items = boardItems(board);
    if (items) {
      const i = (chk && chk.i) || {};
      return { got: items.filter((k) => i[k] === true).length, max: items.length };
    }
    // 👀 이중 확인(잔반 통과 등): 선생님 확인(t)이 우선 — 선생님이 확인하면 1칸(학생이 체크를 깜빡해도 통과), 학생 체크(d)만으로는 0칸.
    //    이중 확인을 켜기 전에 남은 기록은 예전처럼 학생 체크만으로 인정 → 지난 점수가 바뀌지 않게
    //    매일 보드는 날짜(dualFrom 전 날)로, 한 번짜리 보드는 체크 시각(dualAt 전)으로 본다 (기기 시계가 조금 달라도 '오늘'은 확실히 이중 확인)
    if (isDual(board)) {
      const before = board.daily && day ? !!board.dualFrom && day < board.dualFrom : Number(board.dualAt) > 0 && Number(chk && chk.at) < Number(board.dualAt);
      return { got: chk && (chk.t === true || (before && chk.d === true)) ? 1 : 0, max: 1 };
    }
    return { got: chk && chk.d === true ? 1 : 0, max: 1 };
  }
  /** 학생 체크 + 선생님 확인이 둘 다 있어야 인정되는 보드인지 ('한 번 체크' 방식만) */
  function isDual(board) { return !!(board && board.dual && board.kind !== 'notice' && board.kind !== 'memo'); }
  /**
   * 학생 한 명이 한 보드에서 그 달에 받을 칸 / 채운 칸
   *  - 보통 보드: 보드 날짜의 달이 month일 때만 1번
   *  - 매일 보드: days/{bid}에 기록이 있는 '그 달의 날'마다 1칸 (아무도 체크 안 한 날 = 수업 없는 날로 보고 뺀다)
   */
  /** 🙅 이 보드가 해당 없는 학생인가 (skip/{bid}/{sid} = true, 도움반·우유 안 먹는 학생 등) — 채울 칸에서 빠진다 */
  function isSkip(skip, bid, sid) { return !!(((skip || {})[bid] || {})[sid]); }

  function boardMonthScore(bid, board, sid, checks, days, month, skip) {
    if (isSkip(skip, bid, sid)) return { got: 0, max: 0 };
    if (board.daily) {
      let got = 0, max = 0;
      const byDay = (days || {})[bid] || {};
      Object.keys(byDay).forEach((day) => {
        if (day.slice(0, 7) !== month) return;
        max += 1; got += cellScore(board, (byDay[day] || {})[sid], day).got;
      });
      return { got, max };
    }
    if (board.month !== month) return { got: 0, max: 0 };
    return cellScore(board, ((checks || {})[bid] || {})[sid]);
  }

  /**
   * 모둠 점수 계산 (교사 기기에서만 한다 — 학생은 남의 체크를 못 읽는다)
   * @returns {Array<{gid,name,members:string[],got,max,rate,rank}>}  rate(0~100) 높은 순
   */
  function calcScores(boards, checks, groups, roster, month, days, skip) {
    const bids = Object.keys(boards || {}).filter((b) => boards[b]);
    const rows = Object.keys(groups || {}).map((gid) => {
      const g = groups[gid] || {};
      const sids = Object.keys(g.members || {}).filter((s) => roster && roster[s] && roster[s].active !== false);
      let got = 0, max = 0;
      sids.forEach((s) => bids.forEach((b) => { const c = boardMonthScore(b, boards[b], s, checks, days, month, skip); got += c.got; max += c.max; }));
      return { gid, name: g.name || gid, members: sids.map((s) => roster[s].name), got, max, rate: max ? Math.round((got / max) * 1000) / 10 : 0 };
    });
    rows.sort((a, b) => b.rate - a.rate || b.got - a.got || String(a.name).localeCompare(String(b.name), 'ko'));
    rows.forEach((r, i) => { r.rank = i && rows[i - 1].rate === r.rate ? rows[i - 1].rank : i + 1; });
    return rows;
  }
  /** 학생 한 명의 그 달 달성률(%) */
  function studentRate(boards, checks, days, sid, month, skip) {
    let got = 0, max = 0;
    Object.keys(boards || {}).forEach((b) => { const c = boardMonthScore(b, boards[b], sid, checks, days, month, skip); got += c.got; max += c.max; });
    return max ? Math.round(got / max * 100) : null;
  }

  /** 🔗 보드 링크 (boards/{bid}/links = {l1:{n: 이름, u: 주소}, l2, l3}) → [{k, n, u}] 순서대로, 주소 없는 칸은 뺀다 */
  function boardLinks(b) {
    const L = (b && b.links) || {};
    return ['l1', 'l2', 'l3'].filter((k) => L[k] && L[k].u).map((k) => ({ k, n: String(L[k].n || '').trim(), u: String(L[k].u) }));
  }

  /** 보드 순서: 선생님이 정한 order(작을수록 앞) → 없으면 새로 만든 것이 앞 (교사·학생 화면 같은 순서) */
  function boardSort(a, b) {
    const oa = a.order == null ? 1e9 : a.order, ob = b.order == null ? 1e9 : b.order;
    return oa - ob || (b.created || 0) - (a.created || 0);
  }

  /* ---------- 하루 점수 (매일 발표) ---------- */
  /** 그날 점수에 들어가는 보드: 검사 날짜(date)가 그날인 보통 보드 + 그날 기록이 있는 매일 보드 */
  function dayBoards(boards, days, day) {
    return Object.keys(boards || {}).filter((b) => boards[b] && !(boards[b].pubAt > Date.now()) && (boards[b].daily ? !!(((days || {})[b] || {})[day]) : boards[b].date === day));   // ⏰ 아직 게시 전인 예약 보드는 점수에 안 넣는다
  }
  /* ---------- 📋 출석부 (att/{날짜}/{sid} = {t, r, why?, g?, at}) ---------- */
  // 종류 t: 결석·지각·조퇴·결과 / 사유 r: 질병·미인정·기타·출석인정 — 아무 기록이 없는 날은 '출석'
  const ATT_T = { abs: ['결석', '결'], late: ['지각', '지'], early: ['조퇴', '조'], out: ['결과', '과'] };
  const ATT_R = { sick: ['질병', '질'], unexc: ['미인정', '미'], etc: ['기타', '기'], ok: ['출석인정', '인'] };
  /** 그날 그 학생 기록 (없으면 null = 출석) */
  function attOf(att, sid, day) { const x = (((att || {})[day]) || {})[sid]; return x && ATT_T[x.t] && ATT_R[x.r] ? x : null; }
  /** '질병결석'·'출석인정지각' 같은 이름 */
  function attLabel(x) { return x ? ATT_R[x.r][0] + ATT_T[x.t][0] : '출석'; }
  /** 표에 넣을 두 글자: 사유 한 글자 + 종류 한 글자 ('질결', '인결', '미지') */
  function attShort(x) { return x ? ATT_R[x.r][1] + ATT_T[x.t][1] : ''; }
  /** 결석한 날인가 — 결석이면 그날 모둠 점수 계산(채울 칸·채운 칸)에서 그 학생을 뺀다. 지각·조퇴·결과는 그대로 센다 */
  function absentOn(att, sid, day) { const x = attOf(att, sid, day); return !!x && x.t === 'abs'; }

  /* ---------- 💭 감정 출석 (2026-12-13, mood/{날짜}/{sid} = {c, e, i?, r?, at}) ----------
   * 마음 쑥쑥 글쓰기에서 학생이 오늘 마음을 기록하면, 체크보드에 연결된 학생 기기가 여기에 적는다(교사만 읽음).
   * c 계열(red 화남·yellow 신남·blue 슬픔·green 평온) · e 감정 낱말 · i 강도 1~5 · r 이유 글 */
  const MOOD_C = { red: ['😠', '화남'], yellow: ['😆', '신남'], blue: ['😢', '슬픔'], green: ['😌', '평온'] };
  const MOOD_I = ['아주 약하게', '약하게', '보통', '강하게', '아주 강하게'];
  function moodOf(mood, sid, day) { const x = (((mood || {})[day]) || {})[sid]; return x && MOOD_C[x.c] ? x : null; }
  /** '😢 속상함' */
  function moodLabel(x) { return x ? MOOD_C[x.c][0] + ' ' + (x.e || MOOD_C[x.c][1]) : ''; }
  /** 강도 글 ('강하게') — 없으면 '' */
  function moodLevel(x) { const i = Number(x && x.i); return i >= 1 && i <= 5 ? MOOD_I[i - 1] : ''; }
  /* 🫂 마음 살피기 — 감정·강도만 보지 않고 '이유 글'을 같이 본다(2026-12-30: '화요일이라 짜증나요'까지 살펴보라고 떴다).
   * 이 기기에서 낱말만 찾는다(글을 AI 등 밖으로 보내지 않음). 띄어쓰기는 지우고 견준다.
   * 놓치는 쪽이 더 나쁘므로 모르겠으면 버리지 않고 'ask'(이유 확인)로 남긴다. */
  const MW = {
    // 감정·강도와 상관없이 늘 살핀다
    sos: /죽고싶|죽고만싶|살기싫|사라지고싶|자해|왕따|따돌|괴롭힘|괴롭혀|괴롭혔|협박|(한테|에게)맞(았|아서)/,
    // 화남·슬픔이면 강도와 상관없이
    hit: /때렸|때려(?!치)|때리/,
    // 화남·슬픔이 '보통' 이상이면
    trouble: /싸웠|싸워|싸움|싸우|다퉜|다퉈|다투|다툼|놀림|놀려|놀렸|욕을|욕했|욕해|욕하|배신|절교|안놀아|안끼워|끼워주지|나만빼|나를빼|혼자|외로|외톨|무시|혼났|혼나|혼날|이혼|돌아가셨|돌아가신|죽었|죽어서|장례|병원|입원|수술|아파서|아파요|아프|아픔|아픈|다쳤|다쳐|울었|눈물|무섭|무서|억울|전학|헤어|잃어버/,
    // 사람·무거운 마음 — '강하게' 이상이면
    soft: /친구|엄마|아빠|부모|할머니|할아버지|동생|누나|언니|오빠|형이|형한테|가족|선생님|걱정|불안|우울|망쳤|망쳐/,
    // 날마다 있는 일
    light: /[월화수목금토일]요일|주말|방학|개학|졸려|졸리|졸음|졸린|피곤|일찍|늦잠|배고|배가고|급식|맛없|날씨|추워|추운|추웠|춥|더워|더운|덥|비가와|비가오|비가내|눈이와|눈이오|숙제|수업|교시|수학|영어|국어|사회시간|과학|체육|피구|축구|배구|게임|유튜브|휴대폰|핸드폰|귀찮|심심|지루/
  };
  /** 이유까지 본 판단: 'care' 살펴보기 · 'ask' 강한데 이유가 없거나 애매함 · 'light' 날마다 있는 일 · '' 해당 없음 */
  function moodWhy(x) {
    if (!x) return '';
    const r = String(x.r || '').replace(/\s+/g, '').replace(/목욕|의욕/g, '').replace(/게임에서죽었?/g, '게임'), neg = x.c === 'red' || x.c === 'blue', i = Number(x.i) || 3;
    if (MW.sos.test(r)) return 'care';
    if (!neg) return '';
    if (MW.hit.test(r) || (i >= 3 && MW.trouble.test(r))) return 'care';
    const light = MW.light.test(r), soft = MW.soft.test(r);
    if (light && !soft && !MW.trouble.test(r) && r.length <= 40) return 'light';
    if (i < 4) return '';
    return soft && !light ? 'care' : 'ask';
  }
  function moodCare(x) { return moodWhy(x) === 'care'; }

  /* ---------- 👑 모둠장 (2026-12-13) ---------- */
  /** 모둠 안 번호 순서(1번, 2번 …): group.ord('s01,s05,…') 가운데 지금 모둠원만, 순서에 없는 모둠원은 출석번호순으로 뒤에 */
  function groupOrd(g, roster) {
    const mem = Object.keys((g && g.members) || {}).filter((s) => roster && roster[s] && roster[s].active !== false);
    const o = String((g && g.ord) || '').split(',').filter((s, i, a) => s && mem.indexOf(s) >= 0 && a.indexOf(s) === i);
    return o.concat(mem.filter((s) => o.indexOf(s) < 0).sort((a, b) => roster[a].no - roster[b].no));
  }
  /** 그 달 1일부터 그날까지 '학교 가는 날'을 센 번호(첫 등교일 = 0). 쉬는 날은 건너뛴다 → 모둠장이 하루씩 돌아가는 기준 */
  function schoolIdx(day, meta) {
    let n = 0; const m = { off: (meta || {}).off };
    for (let d = 1; d <= +day.slice(8); d++) if (!offDay(day.slice(0, 8) + pad2(d), m)) n++;
    return Math.max(0, n - 1);
  }
  /** 그날 모둠장: 모둠 안 번호순으로 등교일마다 한 칸씩 돌아가고, 결석(att)이면 다음 번호. 모두 결석·빈 모둠이면 null */
  function leaderOf(g, roster, day, meta, att) {
    const o = groupOrd(g, roster); if (!o.length) return null;
    const i = schoolIdx(day, meta) % o.length;
    for (let k = 0; k < o.length; k++) { const s = o[(i + k) % o.length]; if (!att || !absentOn(att, s, day)) return s; }
    return null;
  }

  /**
   * 학생 화면에 보여 줄 '오늘의 모둠장'. 학생은 출석부를 못 읽으므로, 선생님 화면이 결석까지 따져 적어 둔 것(months/{달}/lead/{날짜}/{gid})이 있으면 그것,
   * 없으면(선생님 화면을 아직 안 연 날) 번호순 계산만. 쉬는 날·빈 모둠이면 null
   */
  function shownLeader(months, roster, meta, gid, day) {
    const mo = (months || {})[day.slice(0, 7)] || {}, g = (mo.groups || {})[gid];
    if (!g || offDay(day, { off: (meta || {}).off })) return null;
    const p = ((mo.lead || {})[day] || {})[gid];
    return p && g.members && g.members[p] && roster && roster[p] && roster[p].active !== false ? p : leaderOf(g, roster, day, meta);
  }

  /**
   * 학생 한 명의 그날 '모둠 점수' 칸.
   *  - att 를 주면 결석한 날은 {got:0, max:0, abs:true} (점수 계산에서 빠짐)
   *  - 🏆 boards[b].noScore 인 보드(선생님이 '모둠 점수에 안 넣기'로 정한 것)는 세지 않는다
   *  - 🙅 skip 에서 해당 없는 학생으로 정한 보드는 그 학생의 채울 칸에서 빠진다
   */
  function studentDay(boards, checks, days, sid, day, att, skip) {
    if (att && absentOn(att, sid, day)) return { got: 0, max: 0, abs: true };
    let got = 0, max = 0;
    dayBoards(boards, days, day).forEach((b) => {
      if (boards[b].noScore || isSkip(skip, b, sid)) return;
      const c = boards[b].daily ? { got: cellScore(boards[b], (((days || {})[b] || {})[day] || {})[sid], day).got, max: 1 } : cellScore(boards[b], ((checks || {})[b] || {})[sid]);
      got += c.got; max += c.max;
    });
    return { got, max };
  }
  /**
   * 그날 모둠 점수 = 체크 점수(만점 10점: 모둠원이 그날 채운 칸 비율 × 10) + 선생님 보너스
   *  - 체크 점수는 비율이라 모둠 인원이 달라도 공정하다
   *  - 보너스: bonus/{날짜}/{id} = {g: 모둠, pts, why} 또는 {s: 학생, pts, why} → 학생 보너스는 그 학생 모둠에 더한다
   *  - 🏆 noScore 보드는 빼고, 🙅 해당 없는 학생(skip)의 칸도 뺀다 (studentDay)
   *  - 🤒 결석: att(출석부)를 주면 그날 결석한 학생의 칸은 모둠의 '채울 칸'에서 빠진다 → 결석자가 있는 모둠도 나머지가 다 채우면 10점
   *    (모둠원이 모두 결석이면 체크 점수 0, abs = 결석한 모둠원 수)
   * @param groups 그날이 속한 달의 모둠 (months/{달}/groups)
   */
  function dayScores(boards, checks, days, groups, roster, bonusDay, day, att, skip) {
    const gOf = {};
    Object.keys(groups || {}).forEach((g) => Object.keys((groups[g] || {}).members || {}).forEach((s) => { gOf[s] = g; }));
    const rows = Object.keys(groups || {}).map((gid) => {
      const g = groups[gid] || {};
      const sids = Object.keys(g.members || {}).filter((s) => roster && roster[s] && roster[s].active !== false);
      let got = 0, max = 0, abs = 0;
      sids.forEach((s) => { const c = studentDay(boards, checks, days, s, day, att, skip); got += c.got; max += c.max; if (c.abs) abs++; });
      const check = max ? Math.round(got / max * 100) / 10 : 0;
      const bonus = [];
      Object.keys(bonusDay || {}).forEach((id) => { const x = bonusDay[id]; if (x && (x.g === gid || (x.s && gOf[x.s] === gid))) bonus.push(Object.assign({ id }, x)); });
      const bonusPts = bonus.reduce((n, x) => n + (Number(x.pts) || 0), 0);
      return { gid, name: g.name || gid, members: sids.map((s) => roster[s].name), got, max, abs, check, bonus, bonusPts, total: Math.round((check + bonusPts) * 10) / 10 };
    });
    return rank(rows);
  }
  function rank(rows) {
    rows.sort((a, b) => b.total - a.total || String(a.name).localeCompare(String(b.name), 'ko'));
    rows.forEach((r, i) => { r.rank = i && rows[i - 1].total === r.total ? rows[i - 1].rank : i + 1; });
    return rows;
  }
  /** 점수가 생긴 날짜들 (그 달) */
  function scoreDays(boards, days, bonus, month) {
    const set = {};
    Object.keys(boards || {}).forEach((b) => {
      const B = boards[b]; if (!B) return;
      if (B.daily) Object.keys((days || {})[b] || {}).forEach((d) => { if (d.slice(0, 7) === month) set[d] = 1; });
      else if (B.date && B.date.slice(0, 7) === month) set[B.date] = 1;
    });
    Object.keys(bonus || {}).forEach((d) => { if (d.slice(0, 7) === month) set[d] = 1; });
    return Object.keys(set).sort();
  }
  /** 한 달 누적 = 그 달 하루 점수들의 합 */
  function monthScores(boards, checks, days, groups, roster, bonus, month, att, skip) {
    const dl = scoreDays(boards, days, bonus, month);
    const acc = {};
    dl.forEach((d) => dayScores(boards, checks, days, groups, roster, (bonus || {})[d], d, att, skip).forEach((r) => {
      const a = acc[r.gid] = acc[r.gid] || { gid: r.gid, name: r.name, members: r.members, check: 0, bonusPts: 0, total: 0, days: 0 };
      a.check += r.check; a.bonusPts += r.bonusPts; a.total += r.total; a.days += 1;
    }));
    Object.keys(groups || {}).forEach((g) => { if (!acc[g]) acc[g] = { gid: g, name: groups[g].name || g, members: [], check: 0, bonusPts: 0, total: 0, days: 0 }; });
    const rows = Object.values(acc).map((r) => Object.assign(r, { check: Math.round(r.check * 10) / 10, bonusPts: Math.round(r.bonusPts * 10) / 10, total: Math.round(r.total * 10) / 10 }));
    return { rows: rank(rows), days: dl };
  }

  /* ---------- 쉬는 날 (주말·공휴일·재량휴업일) ----------
   * 학생 화면은 쉬는 날 체크를 막는다. 음력 명절·선거일은 해마다 달라서 연도별 표로 넣고(우주항공청 월력요항 기준),
   * 표가 없는 해는 양력 공휴일 + 대체공휴일만 계산한다. 그 밖의 날은 선생님이 설정에서 '쉬는 날'로 더한다(meta.off). */
  const HOLI = {
    2026: { '01-01': '신정', '02-16': '설날 연휴', '02-17': '설날', '02-18': '설날 연휴', '03-01': '삼일절', '03-02': '대체공휴일', '05-01': '노동절', '05-05': '어린이날',
      '05-24': '부처님오신날', '05-25': '대체공휴일', '06-03': '지방선거일', '06-06': '현충일', '07-17': '제헌절', '08-15': '광복절', '08-17': '대체공휴일',
      '09-24': '추석 연휴', '09-25': '추석', '09-26': '추석 연휴', '10-03': '개천절', '10-05': '대체공휴일', '10-09': '한글날', '12-25': '성탄절' },
    2027: { '01-01': '신정', '02-06': '설날 연휴', '02-07': '설날', '02-08': '설날 연휴', '02-09': '대체공휴일', '03-01': '삼일절', '05-01': '노동절', '05-03': '대체공휴일',
      '05-05': '어린이날', '05-13': '부처님오신날', '06-06': '현충일', '07-17': '제헌절', '07-19': '대체공휴일', '08-15': '광복절', '08-16': '대체공휴일',
      '09-14': '추석 연휴', '09-15': '추석', '09-16': '추석 연휴', '10-03': '개천절', '10-04': '대체공휴일', '10-09': '한글날', '10-11': '대체공휴일', '12-25': '성탄절', '12-27': '대체공휴일' },
  };
  // 표가 없는 해: 양력 공휴일(신정·현충일은 대체공휴일 없음) + 주말이면 다음 평일을 대체공휴일로
  const SOLAR = [['01-01', '신정', 0], ['03-01', '삼일절', 1], ['05-01', '노동절', 1], ['05-05', '어린이날', 1], ['06-06', '현충일', 0], ['07-17', '제헌절', 1], ['08-15', '광복절', 1], ['10-03', '개천절', 1], ['10-09', '한글날', 1], ['12-25', '성탄절', 1]];
  const holiCache = {};
  function holidaysOf(y) {
    if (HOLI[y]) return HOLI[y];
    if (holiCache[y]) return holiCache[y];
    const h = {};
    SOLAR.forEach(([md, n]) => { h[md] = n; });
    SOLAR.forEach(([md, , sub]) => {
      if (!sub) return;
      const d = new Date(y, +md.slice(0, 2) - 1, +md.slice(3));
      if (d.getDay() !== 0 && d.getDay() !== 6) return;
      do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6 || h[pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())]);
      h[pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())] = '대체공휴일';
    });
    return (holiCache[y] = h);
  }
  /** 선생님이 정한 쉬는 날 글 → [시작, 끝] 목록. 한 줄(또는 쉼표)에 하나: '2027-03-02' 또는 '2027-01-05~2027-02-28 겨울방학' */
  function parseOff(txt) {
    return String(txt || '').split(/[\n,]/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/(\d{4}-\d{2}-\d{2})(?:\s*~\s*(\d{4}-\d{2}-\d{2}))?\s*(.*)/);
      return m ? { a: m[1], b: m[2] || m[1], why: m[3].trim() } : null;
    }).filter(Boolean);
  }
  /**
   * ⏰ 매일 보드(우유·잔반) 체크 시간: meta.dayHours = {on, open:8, close:15} (시, 한국 시각)
   * 그 시간 밖이면 안내 글, 안이면 ''. 학생 기기 시계 기준(보안 규칙은 서버 시각으로 한 번 더 막음)
   */
  function dayClosed(meta, d) {
    const h = (meta || {}).dayHours; if (!h || h.on !== true) return '';
    d = d || new Date();
    const m = d.getHours() * 60 + d.getMinutes(), op = (+h.open || 0) * 60, cl = (+h.close || 24) * 60;
    if (m < op) return '아침 ' + hourTxt(h.open) + '에 열려요';
    if (m >= cl) return '오늘 체크는 ' + hourTxt(h.close) + '에 끝났어요. 내일 아침 ' + hourTxt(h.open) + '에 다시 열려요';
    return '';
  }
  /** 다음에 열리거나 닫히는 때까지 남은 ms (화면을 그때 다시 그리려고) */
  function dayNextFlip(meta, d) {
    const h = (meta || {}).dayHours; if (!h || h.on !== true) return 0;
    d = d || new Date();
    const t = new Date(d), m = d.getHours() * 60 + d.getMinutes();
    const at = (hr, plusDay) => { const x = new Date(t); x.setDate(x.getDate() + (plusDay ? 1 : 0)); x.setHours(hr, 0, 2, 0); return x - d; };
    if (m < h.open * 60) return at(h.open);
    if (m < h.close * 60) return at(h.close);
    return at(h.open, true);
  }
  const hourTxt = (h) => { h = +h; return h === 12 ? '낮 12시' : h > 12 ? '오후 ' + (h - 12) + '시' : h + '시'; };
  /** 📢 알림장이 어느 날 것인지 'YYYY-MM-DD' — 보드의 date(첫머리 '12월 4일'에서 읽은 날), 없으면 게시·만든 날 */
  /** ⏰ 마감됐나(2026-12-18): 선생님이 🔒 마감했거나, 마감 시각(closeAt)이 지났으면. 규칙도 서버 시각으로 같은 것을 확인한다 */
  function isShut(b, now) { return !!b && (b.closed === true || (!!b.closeAt && (now || Date.now()) >= b.closeAt)); }
  /** 마감 시각 글: '오늘 15:00' · '12/19 15:00' */
  function dueLabel(t) { const d = new Date(t), n = new Date(); const hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    return (d.toDateString() === n.toDateString() ? '오늘 ' : (d.getMonth() + 1) + '/' + d.getDate() + ' ') + hm; }
  function memoDay(b) {
    if (b && /^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) return b.date;
    const t = (b && (b.pubAt || b.created)) || Date.now(), d = new Date(t);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  /** 그날이 쉬는 날이면 이유 글, 아니면 null. meta.allowOff === true 면 늘 체크 가능 */
  function offDay(ds, meta) {
    meta = meta || {};
    if (meta.allowOff === true || !/^\d{4}-\d{2}-\d{2}$/.test(ds || '')) return null;
    const d = new Date(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8));
    const own = parseOff(meta.off).find((r) => ds >= r.a && ds <= r.b);
    if (own) return own.why || '학교 쉬는 날';
    const h = holidaysOf(d.getFullYear())[ds.slice(5)];
    if (h) return h;
    if (d.getDay() === 0) return '일요일';
    if (d.getDay() === 6) return '토요일';
    return null;
  }

  // 🗂️ 보드 묶음(2단 탭): 체크 종류(type)가 같은 보드끼리 한 칸으로. 알림장은 알림장끼리, 종류가 없으면 방식(과제·통신문)으로.
  // bs 는 이미 정렬된 보드 목록 → 묶음 순서 = 그 묶음의 첫 보드 순서 (선생님이 ◀ ▶로 정한 순서가 그대로 이어진다)
  function boardCat(b, types) {
    if (b.kind === 'memo') return { key: 'memo', icon: '📢', name: '알림장' };
    if (b.slot) return { key: 'slot', icon: '📬', name: '회신서' };   // 📬 회신서 수납함(t-slot.js)에서 만든 보드끼리
    const t = b.type && (types || {})[b.type];
    if (t && t.name) return { key: 't:' + b.type, icon: t.icon || b.emoji || '📘', name: t.name };
    if (b.type) return { key: 't:' + b.type, icon: b.emoji || '📘', name: b.title };   // 종류 이름을 못 읽으면 첫 보드 이름으로
    return b.kind === 'notice' ? { key: 'k:notice', icon: '📄', name: '통신문' } : { key: 'k:hw', icon: '📝', name: '과제' };
  }
  /* ---------- 🔀 메뉴 순서 (2026-12-11, 설정에서 고침) ----------
   * meta/nav = {t: 'home,boards,…'(선생님 위 메뉴), s: 'home,cls,boards,…'(학생 탭)} — 쉼표로 이은 글.
   * navOrder: 저장한 순서에서 아는 것만 쓰고, 빠진 것(나중에 생긴 메뉴)은 기본 자리 순서대로 뒤에 붙인다. */
  const NAV_T = ['home', 'boards', 'score', 'att', 'portal', 'roster', 'seats', 'bank', 'settings'];
  const NAV_S = ['home', 'cls', 'boards', 'team', 'mkl', 'me'];
  const NAV_S_NAME = { home: '🏠 오늘', cls: '🏫 우리 반', boards: '✅ 체크보드 (보드 탭들)', team: '🏆 우리 모둠', mkl: '💰 MKL', me: '📒 내 기록' };
  function navOrder(saved, def) {
    const got = String(saved || '').split(',').map((x) => x.trim()).filter((x, i, a) => def.indexOf(x) >= 0 && a.indexOf(x) === i);
    return got.concat(def.filter((x) => got.indexOf(x) < 0));
  }

  function boardGroups(bs, types) {
    const out = [], at = {};
    bs.forEach((b) => {
      const c = boardCat(b, types);
      if (!at[c.key]) { at[c.key] = Object.assign({ boards: [] }, c); out.push(at[c.key]); }
      at[c.key].boards.push(b);
    });
    return out;
  }

  const api = { shownLeader, groupOrd, schoolIdx, leaderOf, pad2, sidOf, arr, todayStr, monthKey, monthLabel, addMonth, genderLabel, normGender, splitLine, parseRoster, boardItems, isDual, memoQuiz, imgList, PF_MAX, cellScore, boardMonthScore, calcScores, studentRate, boardSort, navOrder, NAV_T, NAV_S, NAV_S_NAME, boardLinks, dayBoards, studentDay, dayScores, isSkip, ATT_T, ATT_R, attOf, attLabel, attShort, absentOn, MOOD_C, MOOD_I, moodOf, moodLabel, moodLevel, moodCare, moodWhy, scoreDays, monthScores, DEFAULT_TYPES, SOUNDS, offDay, memoDay, isShut, dueLabel, boardCat, boardGroups, dayClosed, dayNextFlip, parseOff, holidaysOf };

  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  Object.assign(root, api);

  /* ---------- 화면 도구 (브라우저만) ---------- */
  root.$ = (id) => document.getElementById(id);
  root.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let toastT = 0;
  root.toast = (msg, ms) => {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 2600);
  };
  root.store = {
    get: (k, d) => { try { const v = localStorage.getItem('cc_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem('cc_' + k, JSON.stringify(v)); } catch (e) {} },
    del: (k) => { try { localStorage.removeItem('cc_' + k); } catch (e) {} }
  };
  root.setConn = (ok) => {
    const el = document.getElementById('conn'); if (!el) return;
    el.textContent = '인터넷 연결이 끊겼어요. 다시 연결되면 자동으로 저장돼요.';
    el.classList.toggle('bad', !ok);
  };
  /** 확인 창 (브라우저 confirm 대신 — 아이패드에서도 보기 좋게) */
  root.ask = (msg, okText, danger) => new Promise((res) => {
    const d = document.createElement('div'); d.className = 'modal-bg';
    d.innerHTML = '<div class="modal small"><p class="ask-msg"></p><div class="row end"><button class="btn ghost" data-v="0">취소</button><button class="btn ' + (danger ? 'red' : 'primary') + '" data-v="1"></button></div></div>';
    d.querySelector('.ask-msg').textContent = msg;
    d.querySelector('[data-v="1"]').textContent = okText || '확인';
    d.addEventListener('click', (e) => { const v = e.target.getAttribute('data-v'); if (v != null || e.target === d) { d.remove(); res(v === '1'); } });
    document.body.appendChild(d);
  });
  /** 파일 내려받기 */
  root.download = (name, text, type) => {
    const blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };
  /** 표 → CSV (엑셀에서 한글 깨지지 않게 BOM을 붙인다) */
  root.toCSV = (rows) => '﻿' + rows.map((r) => r.map((c) => {
    c = c == null ? '' : String(c);
    return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
  }).join(',')).join('\r\n');

  /* ---------- 효과음: 파일 없이 WebAudio로 '딩동' ---------- */
  let ac = null;
  const tone = (f, t0, dur, vol) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, ac.currentTime + t0);
    g.gain.exponentialRampToValueAtTime(vol, ac.currentTime + t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + t0 + dur);
    o.connect(g); g.connect(ac.destination); o.start(ac.currentTime + t0); o.stop(ac.currentTime + t0 + dur + 0.05);
  };
  /** 음메~: 톱니파 + 낮은 소리 거르기 + 음 높이를 '음↗메↘'로 움직여 소 울음처럼 */
  function moo() {
    const t = ac.currentTime, o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(140, t); o.frequency.linearRampToValueAtTime(175, t + 0.25); o.frequency.linearRampToValueAtTime(120, t + 1.1);
    lfo.frequency.value = 6; lg.gain.value = 4; lfo.connect(lg); lg.connect(o.frequency);   // 살짝 떨리는 목소리
    f.type = 'lowpass'; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(1100, t + 0.3); f.frequency.linearRampToValueAtTime(400, t + 1.1); f.Q.value = 6;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.12); g.gain.setValueAtTime(0.35, t + 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    o.connect(f); f.connect(g); g.connect(ac.destination); o.start(t); lfo.start(t); o.stop(t + 1.25); lfo.stop(t + 1.25);
  }
  /** 슥: 짧은 바람 소리(잡음) */
  function swish() {
    const len = ac.sampleRate * 0.35, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len);
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = buf; f.type = 'bandpass'; f.frequency.setValueAtTime(1500, ac.currentTime); f.frequency.linearRampToValueAtTime(4000, ac.currentTime + 0.3);
    g.gain.value = 0.5; s.connect(f); f.connect(g); g.connect(ac.destination); s.start();
  }
  root.SFX = {
    on: store.get('sfx', true),
    unlock() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) {} },
    ok() { this.unlock(); return this.on && !!ac; },
    ding() { if (!this.ok()) return; tone(988, 0, 0.25, 0.25); tone(1319, 0.12, 0.4, 0.22); },
    undo() { if (!this.ok()) return; tone(440, 0, 0.18, 0.15); },
    fanfare() { if (!this.ok()) return; [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.13, 0.5, 0.2)); },
    drum() { if (!this.ok()) return; for (let i = 0; i < 10; i++) tone(180 + (i % 2) * 40, i * 0.09, 0.08, 0.12); },
    moo() { if (!this.ok()) return; try { moo(); } catch (e) { this.ding(); } },
    yum() { if (!this.ok()) return; [660, 880, 660, 990].forEach((f, i) => tone(f, i * 0.11, 0.12, 0.2)); },
    paper() { if (!this.ok()) return; try { swish(); } catch (e) {} tone(1175, 0.25, 0.25, 0.15); },
    pop() { if (!this.ok()) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(250, t + 0.12); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15); o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + 0.2); },
    /** 이름으로 소리 내기 (보드의 sound 값) */
    play(name) { if (name === 'none') return; const f = SOUNDS[name] && this[name]; (typeof f === 'function' ? f : this.ding).call(this); }
  };

  /** 사진을 작게 줄여서 data URL로 (긴 변 1024px, JPEG) — Firebase 무료 용량을 아끼려고 */
  root.shrinkImage = (file, maxSide, quality) => new Promise((res, rej) => {
    maxSide = maxSide || 1024; quality = quality || 0.7;
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      const r = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      let q = quality, out = c.toDataURL('image/jpeg', q);
      while (out.length > 650000 && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      res(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('사진을 열 수 없어요')); };
    img.src = url;
  });
  /** 증빙 링크 고치기: 'youtu.be/..' 처럼 앞이 빠져도 https:// 붙이기 */
  /** 링크 다듬기: 아이패드 '공유' 글("○○ 보기: https://…")처럼 글과 섞여 와도 주소만 뽑는다.
   *  예전에 글째로 저장된 것도 보여 줄 때 이걸로 고쳐서 연다 */
  root.normUrl = (u) => {
    u = String(u || '').trim(); if (!u) return '';
    let m = u.match(/https?:\/\/[^\s"'<>()\[\]{}]+/i);
    if (m) u = m[0];
    else { m = u.match(/(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s"'<>]*)?/i); u = m ? 'https://' + m[0] : u.replace(/\s+/g, ''); if (!/^https?:\/\//i.test(u)) u = 'https://' + u; }
    u = u.replace(/^https?:\/\/https?:\/\//i, 'https://').replace(/[.,!?)\]]+$/, '');
    return u.slice(0, 500);
  };

  /* ---------- 꽃가루 ---------- */
  root.FX = {
    confetti(n) {
      let cv = document.getElementById('fxCanvas');
      if (!cv) { cv = document.createElement('canvas'); cv.id = 'fxCanvas'; document.body.appendChild(cv); }
      const ctx = cv.getContext && cv.getContext('2d'); if (!ctx) return;   // 그림판을 못 쓰는 환경이면 꽃가루만 건너뛴다
      const W = cv.width = innerWidth, H = cv.height = innerHeight;
      const cols = ['#ff6b6b', '#ffd93d', '#6bcB77', '#4d96ff', '#b983ff', '#ff9f45'];
      const ps = Array.from({ length: n || 120 }, () => ({
        x: W / 2 + (Math.random() - 0.5) * W * 0.4, y: H * 0.35, vx: (Math.random() - 0.5) * 16, vy: -Math.random() * 15 - 4,
        r: Math.random() * 6 + 4, c: cols[(Math.random() * cols.length) | 0], a: Math.random() * 6, va: (Math.random() - 0.5) * 0.4
      }));
      let f = 0;
      (function step() {
        ctx.clearRect(0, 0, W, H);
        ps.forEach((p) => { p.vy += 0.38; p.x += p.vx; p.y += p.vy; p.vx *= 0.99; p.a += p.va;
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 0.6); ctx.restore(); });
        if (++f < 200) requestAnimationFrame(step); else ctx.clearRect(0, 0, W, H);
      })();
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
