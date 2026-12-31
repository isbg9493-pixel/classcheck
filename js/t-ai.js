/**
 * 📢 알림장 확인 퀴즈 자동 만들기 (Gemini) + ✨ 알림장 초안 만들기(2026-12-29, 파일 아래쪽)
 *   - 선생님이 알림장 글을 넣으면 Gemini 가 '꼼꼼히 읽었는지' 확인하는 3문제를 만든다(O·X + 고르기).
 *   - 한 번 만들어 보드에 저장 → 모든 학생이 같은 문제를 푼다(학생 기기는 AI 를 부르지 않음).
 *   - Gemini API 키는 선생님이 설정에서 넣는다 → tsecret/gemini (선생님만 읽고 씀). 부르는 것도 선생님 기기에서만.
 *   - 왜 브라우저에서 바로? 체크보드는 서버(GAS)가 없다. Gemini API 는 키만 있으면 브라우저에서 부를 수 있다.
 *   - 알림장 글만 보낸다(학생 이름·체크 기록은 보내지 않음).
 */
(function () {
  'use strict';
  const MODELS = ['gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
  const OX = ['⭕ 맞아요', '❌ 아니에요'];

  const PROMPT = (text) => `너는 한국 초등학교 5학년 담임 선생님을 돕는다. 아래 [알림장]을 학생이 꼼꼼히 읽었는지 확인하는 퀴즈를 만든다.

규칙
- 정확히 3문제. 알림장에 적힌 내용만 보고 정답이 하나로 딱 정해져야 한다(상식으로 맞힐 수 있는 문제는 피한다).
- 날마다 똑같이 반복되는 부분(예: '우리 반 4원칙', [고정 안내])보다 그날 새로 나온 정보를 먼저 묻는다:
  다음 날 시간표·준비물·복장, 시각·날짜, 중요 행사, 그날 교육(학교폭력 예방·안전)의 핵심 행동.
- 유형을 섞는다: "ox"(맞으면 true, 틀리면 false — 맞는 문장과 틀린 문장을 섞어서) 와 "mc"(보기 4개).
- 문제는 40자 안, 보기는 20자 안. 5학년이 읽기 쉬운 말로, 존댓말 대신 짧은 문장('~해야 한다', '~은 무엇일까요?').
- 틀린 보기는 그럴듯하지만 알림장과 분명히 달라야 한다. 보기끼리 겹치지 않게.
- 학생 이름이나 개인 정보는 쓰지 않는다.

JSON 으로만 답한다:
{"questions":[{"type":"ox","q":"…","answer":true},{"type":"mc","q":"…","options":["…","…","…","…"],"answer":2}]}

[알림장]
${text}`;

  async function getKey() {
    const k = await T.FB.get('tsecret/gemini').catch(() => null);
    return String(k || '').trim();
  }

  /** parts = 글 뒤에 붙일 것(사진·PDF: {inline_data:{mime_type, data}}), opt.temp = 온도 */
  async function callGemini(key, prompt, parts, opt) {
    let last = null;
    for (const m of MODELS) {
      try {
        const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent?key=' + encodeURIComponent(key), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }].concat(parts || []) }], generationConfig: { responseMimeType: 'application/json', temperature: (opt && opt.temp != null) ? opt.temp : 0.4 } })
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) {
          last = new Error((out.error && out.error.message) || ('HTTP ' + res.status));
          if (res.status === 400 || res.status === 403) throw last;   // 키가 틀림 → 다른 모델도 같음
          continue;                                                     // 바쁨·없는 모델 → 다음 모델
        }
        const txt = (((out.candidates || [])[0] || {}).content || {}).parts;
        return JSON.parse(((txt || [])[0] || {}).text || '{}');
      } catch (e) { last = e; if (/API key|PERMISSION|403|400/i.test(e.message || '')) break; }
    }
    throw last || new Error('AI 응답 없음');
  }

  // 보기를 섞어 정답 위치를 바꾼다 (AI 는 정답을 앞쪽에 두는 버릇이 있어서)
  function shuffleMc(opts, ans) {
    const idx = opts.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    return { o: idx.map((i) => opts[i]), a: idx.indexOf(ans) };
  }

  /** 알림장 글 → 편집 창 모양의 문제 목록 [{q, t:'ox'|'mc', o:[4칸], a}] */
  async function quizFromMemo(text) {
    const key = await getKey();
    if (!key) throw new Error('NOKEY');
    const raw = await callGemini(key, PROMPT(String(text).slice(0, 4000)));
    const list = (raw && Array.isArray(raw.questions) ? raw.questions : []).map((x) => {
      const q = String((x && x.q) || '').trim().slice(0, 60);
      if (!q) return null;
      if (x.type === 'ox') return { q, t: 'ox', o: ['', '', '', ''], a: x.answer === false || x.answer === 'false' || x.answer === 'X' ? 1 : 0 };
      const opts = (Array.isArray(x.options) ? x.options : []).map((v) => String(v).trim().slice(0, 30)).filter(Boolean);
      const uniq = opts.filter((v, i) => opts.indexOf(v) === i).slice(0, 4);
      const ans = Number(x.answer);
      if (uniq.length < 2 || !(ans >= 0 && ans < uniq.length) || uniq.length !== opts.slice(0, 4).length) return null;
      const s = shuffleMc(uniq, ans);
      return { q, t: 'mc', o: s.o.concat(['', '', '', '']).slice(0, 4), a: s.a };
    }).filter(Boolean).slice(0, 3);
    if (!list.length) throw new Error('퀴즈를 만들지 못했어요. 한 번 더 눌러 주세요.');
    return list;
  }

  /** 알림장 첫머리의 '12월 4일' → {title:'12월 4일 알림장', date:'2026-12-04'} (못 찾으면 null) */
  function memoDate(text) {
    const m = String(text || '').match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
    if (!m) return null;
    const mo = +m[1], d = +m[2];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    const now = new Date();
    let y = now.getFullYear();
    if (mo - (now.getMonth() + 1) > 6) y--; else if ((now.getMonth() + 1) - mo > 6) y++;   // 12월에 1월 알림장 → 다음 해
    return { title: mo + '월 ' + d + '일 알림장', date: y + '-' + pad2(mo) + '-' + pad2(d) };
  }

  /** 키 확인: 모델 목록을 불러 본다 → true | 오류 글 */
  async function testKey(key) {
    try {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=' + encodeURIComponent(key));
      if (res.ok) return true;
      const out = await res.json().catch(() => ({}));
      return (out.error && out.error.message) || ('HTTP ' + res.status);
    } catch (e) { return '인터넷 연결을 확인해 주세요'; }
  }

  /* ============================================================
   * ✨ 알림장 초안 만들기 (2026-12-29)
   *   - '학습' = 체크보드에 올려 둔 지난 알림장(kind memo)을 부를 때마다 다시 읽어 예시로 보낸다
   *     → 형식·말투·머리 부분(우리 반 4원칙)·고정 안내를 그대로 따라 쓰고, 알림장이 쌓일수록 더 닮는다(따로 저장하는 것 없음).
   *   - 날짜·요일·다음 등교일·학사일정·열려 있는 보드는 코드가 계산해 '재료'로 준다(AI 가 요일을 틀리지 않게).
   *   - 보내는 것: 지난 알림장 글, 재료, 선생님이 적은 말. 명단의 학생 이름은 ○○ 로 가린다.
   *   - 📚 2026-12-31: 2️⃣ 학교폭력 예방·3️⃣ 안전 교육은 AI 가 쓰지 않는다 → 문구 은행(js/memo-bank.js)에서 **코드가** 뽑아 붙인다
   *     (한 해 191일을 겹치지 않게 — 쓴 카드는 알림장 보드의 cards 칸에 번호로 남는다. 계산은 js/memo-cards.js = MC).
   *     학사일정 예고도 다음 등교일 것·일주일 전 것은 코드가 '꼭 알릴 일정'으로 정하고, AI 가 빠뜨리면 한 줄 넣는다.
   * ============================================================ */
  const MC = window.MEMOCARDS || null;   // 못 불러왔으면(옛 html 캐시) 예전처럼 AI 가 두 칸을 쓴다
  const KEYCAP = /^\s*([1-9])\uFE0F?\u20E3/;            // 1️⃣ 2️⃣ … 로 시작하는 줄
  const BULLET = /^\s*(?:▬|[-–•·▪■□◆▶]|\d+[.)])\s*/;      // ▬ 같은 줄 머리표
  const md = (ds) => { const d = PORTAL.toDate(ds); return (d.getMonth() + 1) + '.' + d.getDate() + '.'; };
  const mdw = (ds) => md(ds) + '(' + PORTAL.WD[PORTAL.toDate(ds).getDay()] + ')';

  /** 지난 알림장 한 편을 뜯어 본다 → {carry: 1️⃣ 칸의 안내 줄들 [{t: 짧은 이름, line, fixed}], topics: 2️⃣·3️⃣ … 제목 줄} */
  function memoParts(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').map((x) => x.trim());
    let sec = 0; const carry = [], topics = [];
    lines.forEach((ln) => {
      const k = ln.match(KEYCAP);
      if (k) { sec = +k[1]; if (sec >= 2 && ln.replace(KEYCAP, '').trim()) topics.push(ln.slice(0, 90)); return; }
      if (sec !== 1 || !BULLET.test(ln)) return;
      const body = ln.replace(BULLET, '').trim();
      if (!body || /시간표/.test(body.split(':')[0])) return;   // 시간표 줄은 날마다 새로 쓴다
      const t = body.split(/\s[:：]\s|[:：]\s/)[0].replace(/🌟/g, '').trim().slice(0, 26);
      carry.push({ t: t || body.slice(0, 26), line: body, fixed: /고정/.test(body) });
    });
    return { carry, topics };
  }

  /** 예시로 쓸 지난 알림장(그 날짜보다 앞선 것, 최신순) */
  function memoPast(boards, date) {
    return Object.keys(boards || {}).map((k) => boards[k]).filter((b) => b && b.kind === 'memo' && String(b.memo || '').trim().length >= 120 && memoDay(b) < date)
      .sort((a, b) => (memoDay(a) < memoDay(b) ? 1 : memoDay(a) > memoDay(b) ? -1 : (b.created || 0) - (a.created || 0)));
  }

  /** 코드가 계산하는 재료: 다음 등교일·열흘 달력·학사일정·열려 있는 과제/통신문·지난 알림장 */
  function memoFacts(date, src) {
    src = src || T.d || {};
    const meta = { off: (src.meta || {}).off }, P = src.portal || {};
    let next = PORTAL.addDays(date, 1), guard = 0;
    while (offDay(next, meta) && guard++ < 60) next = PORTAL.addDays(next, 1);
    const gap = Math.round((PORTAL.toDate(next) - PORTAL.toDate(date)) / 86400000), wd = PORTAL.WD[PORTAL.toDate(next).getDay()];
    const word = gap === 1 ? '내일' : (PORTAL.mondayOf(next) > PORTAL.mondayOf(date) ? '다음 주 ' : '') + wd + '요일';
    const cal = []; for (let i = 1; i <= 10; i++) { const ds = PORTAL.addDays(date, i), why = offDay(ds, meta); cal.push(mdw(ds) + ' ' + (why ? '쉬는 날 — ' + why : '등교')); }
    const until = PORTAL.addDays(date, 14);
    const events = PORTAL.eventList(P.events, PORTAL.addDays(date, 1)).filter((e) => e.date <= until && String(e.title || '').trim()).slice(0, 8).map((e) => mdw(e.date) + ' ' + String(e.title).trim());
    const now = Date.now();
    const open = Object.keys(src.boards || {}).map((k) => src.boards[k]).filter((b) => b && b.kind !== 'memo' && !b.daily && !b.archived && !isShut(b, now) && !(b.pubAt && b.pubAt > now) && String(b.title || '').trim() && (b.slot ? slipLeft(b, k0(src, b)) : dueDay(b) > date))   // 오늘까지인 것은 내일 알림장에 쓸 일이 없다
      .sort((a, b) => (a.order || 0) - (b.order || 0)).slice(0, 8)
      .map((b) => b.slot ? '회신서 "' + String(b.title).trim() + '"' + (b.date > date ? ' — ' + mdw(b.date) + '까지' : ' — 기한이 지남. 아직 안 낸 사람은 내기') : (b.kind === 'notice' ? '통신문' : '과제') + ' "' + String(b.title).trim() + '"' + (b.closeAt ? ' — ' + mdw(ymdOf(b.closeAt)) + ' ' + pad2(new Date(b.closeAt).getHours()) + ':' + pad2(new Date(b.closeAt).getMinutes()) + '까지' : b.date ? ' — ' + mdw(b.date) + ' 검사' : ''));
    const past = memoPast(src.boards, date);
    // 📚 문구 카드 재료: 꼭 알릴 일정(다음 등교일·일주일 전) · 그날 걸리는 행사 · 카드의 '달' · 지난 알림장의 꾸밈 · 선생님이 더한 내 문구
    const evAll = PORTAL.eventList(P.events).filter((e) => String(e.title || '').trim());
    const card = MC ? { must: MC.mustEvents(date, next, evAll), evKeys: MC.eventsFor({ date, next, events: evAll, offWhy: (ds) => offDay(ds, meta) }), cmonth: MC.monthOf(date, next), fmt: MC.format(past.length ? past[0].memo : ''), own: (P.cfg || {}).mbank || null }
      : { must: [], evKeys: {}, cmonth: 0, fmt: null, own: null };
    return Object.assign({ date, today: PORTAL.dayLabel(date), next, gap, word, nextLabel: word + '(' + md(next) + ' ' + wd + ')', tt: PORTAL.ttOf(P.tt, next).map((x) => x || '(빈 교시)').join(', '),
      cal, events, open, past, carry: past.length ? memoParts(past[0].memo).carry : [] }, card);
  }
  // 📬 회신서는 기한이 지나도 덜 걷혔으면 계속 알린다
  const k0 = (src, b) => Object.keys(src.boards).find((k) => src.boards[k] === b);
  const slipLeft = (b, bid) => T.students().some((s) => !isSkip(T.d.skip, bid, s.sid) && (((T.d.checks || {})[bid] || {})[s.sid] || {}).d !== true);
  const dueDay = (b) => (b.closeAt ? ymdOf(b.closeAt) : /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : '9999');   // 마감 시각이 있으면 그 날, 없으면 검사 날짜
  function ymdOf(ms) { const d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

  /* ---------- 📚 문구 카드: 뽑기 재료 · 한 장 뽑기 · 글에 넣기 · 쓴 번호 ---------- */
  const mustLine = (f, e) => '📅 ' + mdw(e.date) + ' ' + e.title + (e.when === 'next' ? ' (' + f.word + ')' : ' (' + e.days + '일 뒤)');
  /** f = memoFacts 결과, tt = 다음 등교일 시간표 글, exceptBid = 지금 고치는 알림장(자기가 쓴 카드는 '쓴 것'에서 뺀다), skip = 방금 넘긴 카드 */
  function cardCtx(f, tt, exceptBid, skip) {
    const L = MC.lib(f.own);
    return { L, ctx: { month: f.cmonth, evs: f.evKeys, subjects: MC.subjectsOf(tt), used: MC.usedMap((T.d || {}).boards, exceptBid, L), skip: skip || {} } };
  }
  function cardPick(part, f, tt, exceptBid, skip) { const c = cardCtx(f, tt, exceptBid, skip); return MC.pick(part, c.ctx, c.L); }
  /** picks = {sv, s1, s2, s3: 카드} 중 use 에 켜진 칸을 글에 넣는다(있던 칸은 그 자리에서 바꿈) */
  function cardPut(text, picks, f, use) {
    use = use || { sv: true, safe: true };
    if (use.sv && picks.sv) text = MC.putBlock(text, 'sv', (n) => MC.block('sv', picks, f.fmt, n, f.cmonth));
    if (use.safe && (picks.s1 || picks.s2 || picks.s3)) text = MC.putBlock(text, 'safe', (n) => MC.block('safe', picks, f.fmt, n, f.cmonth));
    return text;
  }
  /** 저장할 때: 이 글에 쓰인 카드 번호들('v012,a033,…'). 선생님이 고쳐 쓴 줄도 60% 넘게 닮았으면 쓴 것 */
  const cardIds = (text) => (MC ? MC.detect(text, MC.lib((((T.d || {}).portal || {}).cfg || {}).mbank || null)).join(',') : null);
  const cardStats = (exceptBid) => { const L = MC.lib((((T.d || {}).portal || {}).cfg || {}).mbank || null); return MC.stats(MC.usedMap((T.d || {}).boards, exceptBid, L), L); };

  /** 보내기 전: 명단의 학생 이름(긴 이름부터) → ○○ */
  function hideNames(text) {
    let s = String(text || '');
    T.students(true).map((x) => String(x.name || '').trim()).filter((x) => x.length >= 2).sort((a, b) => b.length - a.length).forEach((nm) => { s = s.split(nm).join('○○'); });
    return s;
  }

  // 지난 알림장이 하나도 없는 반(처음 쓰는 반)에 주는 기본 틀
  const BASE_FORM = ['{오늘 날짜: M월 D일 ○요일}', '', '1️⃣ {내일}({M.D. 요일}) 수업 및 주요 안내 📋', '▬ {내일} 시간표 : {과목 나열}', '▬ {시간표와 이어지는 준비물·특이사항}', '▬ 🌟 {선생님이 전한 말}', '▬ {다가오는 학사일정 예고(있을 때만)}', '',
    '2️⃣ 학교폭력 예방 교육 : [{연계 주제}] {핵심 제목} 🙅‍♂️', '▬ {실천할 일 1}', '▬ {실천할 일 2}', '▬ {실천할 일 3} ✨', '', '3️⃣ 안전 교육 : [{연계 주제}] {핵심 제목} ⚠️', '▬ {안전 수칙 1 — 계절·건강}', '▬ {안전 수칙 2 — 다음 날 수업·이동}', '▬ {안전 수칙 3 — 등하교·생활}'].join('\n');
  const BLANKS = '\n\n4️⃣\n▬\n▬\n\n5️⃣\n▬\n▬\n\n6️⃣\n▬\n▬';

  /** 초안 지시문. o = {tt, note, use:{ev, hw, sv, safe}, carry:[줄], grade} */
  function draftPrompt(f, o) {
    const use = o.use || {}, ex = f.past.slice(0, 4), topics = [];
    f.past.slice(0, 8).forEach((b) => memoParts(b.memo).topics.forEach((t) => topics.push('- ' + t)));
    const L = [];
    L.push('너는 한국 초등학교 ' + (o.grade ? o.grade + '학년 ' : '') + '담임 선생님의 알림장을 대신 쓴다. 학생과 보호자가 읽는다. 선생님이 고쳐서 바로 올릴 수 있게 완성된 알림장 한 편을 쓴다.');
    L.push('', '[가장 중요한 규칙]');
    if (ex.length) {
      L.push('- 아래 [지난 알림장]이 이 선생님의 형식이다. 구성 순서·줄 머리표(▬)·번호 그림 글자(1️⃣ 2️⃣ 3️⃣)·제목 줄 모양·이모지 쓰는 법·말투(\'~하기.\')·분량을 그대로 따른다.');
      L.push('- 지난 알림장 맨 위에 날마다 똑같이 되풀이되는 머리 부분(예: 📌 우리 반 4원칙과 그 아래 줄들)은 글자 하나 바꾸지 말고 그대로 넣는다.');
      L.push('- 첫 줄 모양(#알림장 같은 표시가 있는지 포함)도 가장 최근 알림장과 같게 하되, 날짜는 오늘 날짜로 쓴다.');
    } else {
      L.push('- 지난 알림장이 아직 없다. 아래 [기본 틀]의 모양으로 쓴다. { } 안은 채워 쓰고 { } 표시는 남기지 않는다.');
    }
    L.push('- [재료]와 [선생님이 전한 말]에 없는 준비물·일정·날짜·시각·숫자·행사를 지어내지 않는다. 모르면 쓰지 않는다.');
    L.push('- 날짜와 요일은 반드시 [재료]의 달력에서 찾아 쓴다. 스스로 계산하지 않는다.');
    L.push('- 1️⃣ 칸은 다음 등교일 기준이다. 제목 줄과 시간표 줄의 \'내일\' 자리에 "' + f.word + '"을(를) 쓰고, 날짜 표기는 "' + f.nextLabel + '"로 쓴다.');
    L.push('- 시간표에 체육·미술·과학·실과·음악처럼 준비가 필요한 과목이 있으면 몇 교시인지와 함께 준비 안내를 한 줄 넣는다(지난 알림장에서 쓰던 문구가 있으면 그 문구를 따른다).');
    L.push('- [선생님이 전한 말]은 1️⃣ 칸에 🌟 로 강조해 가장 먼저 반영한다. 시간표를 바꾸는 말이면 시간표 줄에도 반영한다.');
    L.push('- 초등학생이 읽기 쉬운 말, 한 줄에 한 가지. 학생 이름·개인 정보는 쓰지 않는다(○○ 는 가려 둔 이름이니 쓰지 않는다).');
    L.push('- 전체 1,800자 안. 인사말·설명 없이 알림장 본문만.');
    if (o.bank) {   // 📚 두 칸은 문구 은행에서 코드가 붙인다 → AI 는 쓰지 않는다
      L.push('- 학교폭력 예방 교육 칸과 안전 교육 칸은 쓰지 않는다(지난 알림장에 있어도 쓰지 않는다 — 따로 붙인다). 그 앞 칸까지만 쓰고 끝낸다.');
    } else if (use.sv || use.safe) {
      L.push('', '[날마다 새로 쓰는 교육]');
      if (use.sv) L.push('- 학교폭력 예방 교육 칸: 실천할 일 3줄. 첫 줄은 되풀이되는 머리 부분의 학급 원칙(있다면)과 이어지게 쓴다.');
      if (use.safe) L.push('- 안전 교육 칸: 수칙 3줄(① 계절·건강/방역 ② 다음 등교일 수업·이동 ③ 등하교·생활 안전).');
      L.push('- 두 칸 모두 다음 등교일의 시간표(체육·미술·과학·실과 등), 지금 계절·날씨(' + (PORTAL.toDate(f.next).getMonth() + 1) + '월), 연휴·방학·행사 앞뒤인지, 선생님이 전한 말과 자연스럽게 이어지는 주제를 골라 제목 줄에 [연계 주제] 핵심 제목 모양으로 쓴다.');
      L.push('- 아래 [요즘 다룬 주제]와 같은 제목·같은 문장을 되풀이하지 않는다. 구체적인 장면과 행동으로 쓴다.');
    }
    if (!o.bank && !use.sv) L.push('- 학교폭력 예방 교육 칸은 이번에는 넣지 않는다(뒤 번호를 당긴다).');
    if (!o.bank && !use.safe) L.push('- 안전 교육 칸은 이번에는 넣지 않는다.');
    L.push('- 지난 알림장에 내용 없이 비워 둔 번호 칸(4️⃣ 5️⃣ 6️⃣ 등)이 있어도 쓰지 않는다.');
    L.push('', '[재료]', '- 오늘(알림장 날짜): ' + f.today, '- 다음 등교일: ' + mdw(f.next) + ' → "' + f.nextLabel + '"',
      '- 다음 등교일 시간표: ' + (String(o.tt || '').trim() || '(모름 — 시간표 줄과 과목 준비 안내를 쓰지 않는다)'), '- 달력(오늘 다음 날부터 열흘):');
    f.cal.forEach((c) => L.push('  · ' + c));
    if (use.ev) {
      const must = f.must || [];   // 📅 예고 시점은 코드가 정한다: 다음 등교일의 일정 · 일주일 전
      if (must.length) { L.push('- 꼭 알릴 학사일정(하나도 빠뜨리지 않고 1️⃣ 칸에 일정마다 한 줄씩 예고한다. 일정 이름은 그대로 쓴다):'); must.forEach((e) => L.push('  · ' + mdw(e.date) + ' ' + e.title + (e.when === 'next' ? ' — ' + f.word : ' — ' + e.days + '일 뒤'))); }
      L.push('- 다가오는 학사일정(' + (must.length ? '위에 없는 것은 ' : '') + '가까운 것·중요한 것만 골라 예고 한 줄로 묶는다. 없으면 예고 줄을 쓰지 않는다):'); (f.events.length ? f.events : ['(없음)']).forEach((e) => L.push('  · ' + e));
    }
    else L.push('- 학사일정 예고는 쓰지 않는다(선생님이 전한 말에 있으면 그것만).');
    if (use.hw && f.open.length) { L.push('- 아직 열려 있는 과제·통신문(1️⃣ 칸에 "잊지 말고 내기" 한 줄로 묶어 알린다):'); f.open.forEach((e) => L.push('  · ' + e)); }
    const carry = (o.carry || []).filter(Boolean);
    if (carry.length) { L.push('- 어제 알림장에서 이어 가는 안내(1️⃣ 칸에 넣는다. 뜻과 문구는 지키되 \'내일·이번 주 금요일\' 같은 말은 오늘 날짜에 맞게 고치고, 이미 지난 날짜의 일은 뺀다):'); carry.forEach((c) => L.push('  · ' + c)); }
    else if (ex.length) L.push('- 지난 알림장 1️⃣ 칸에 있던 다른 안내(고정 안내·예고 등)는 이어 쓰지 않는다. 위 재료에 있는 것만 쓴다.');
    L.push('', '[선생님이 전한 말]', hideNames(String(o.note || '').trim().slice(0, 1500)) || '(없음)');
    if (topics.length && !o.bank) L.push('', '[요즘 다룬 주제 — 겹치지 않게]', topics.slice(0, 16).join('\n'));
    if (ex.length) ex.forEach((b, i) => L.push('', '[지난 알림장 ' + (i + 1) + (i === 0 ? ' — 가장 최근' : '') + ' · ' + memoDay(b) + ']', hideNames(String(b.memo).trim().slice(0, 1800))));
    else L.push('', '[기본 틀]', BASE_FORM);
    L.push('', 'JSON 으로만 답한다(줄바꿈은 \\n): {"memo":"알림장 전체 글"}');
    return L.join('\n');
  }

  /** 초안 만들기 → 알림장 글. o = {date, tt, note, use, carry, blanks, picks: 📚 붙일 카드 {sv, s1, s2, s3}(없으면 여기서 뽑는다), bid: 고치는 알림장} */
  async function memoDraft(o) {
    const key = await getKey();
    if (!key) throw new Error('NOKEY');
    const f = memoFacts(o.date), grade = +((T.d.meta || {}).grade) || 0, use = o.use || {};
    const bank = !!MC && (use.sv || use.safe);
    let picks = o.picks || null;
    if (bank && !picks) { picks = {}; MC.PARTS.forEach((p) => { if (p === 'sv' ? use.sv : use.safe) picks[p] = cardPick(p, f, o.tt, o.bid).card; }); }
    const raw = await callGemini(key, draftPrompt(f, Object.assign({ grade, bank: !!MC }, o)), null, { temp: 0.8 });
    let text = String((raw && raw.memo) || '').replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (text.length < 40) throw new Error('초안을 만들지 못했어요. 한 번 더 눌러 주세요.');
    // 빈 번호 칸은 AI 가 아니라 여기서 붙인다(늘 같은 모양)
    const cut = text.split('\n'); while (cut.length && (/^\s*[4-9]\uFE0F?\u20E3\s*$/.test(cut[cut.length - 1]) || /^\s*▬?\s*$/.test(cut[cut.length - 1]))) cut.pop();
    text = cut.join('\n');
    const head = memoDate(text.split('\n').slice(0, 3).join('\n'));
    if (!head || head.date !== f.date) {   // 첫머리 날짜가 없거나 다르면 바로잡는다(제목·검사 날짜가 여기서 나온다)
      const ls = text.split('\n'), i = ls.findIndex((x, n) => n < 3 && /\d{1,2}\s*월\s*\d{1,2}\s*일/.test(x));
      if (i >= 0) ls[i] = f.today; else ls.splice(/^#/.test(ls[0] || '') ? 1 : 0, 0, f.today);
      text = ls.join('\n');
    }
    if (MC) {
      text = MC.dropBlocks(text);   // AI 가 그래도 써 온 두 칸은 걷어 낸다(겹치지 않는 것은 은행이 지킨다)
      if (use.ev) text = MC.ensureEvents(text, f.must, f.fmt.bul, (e) => mustLine(f, e)).text;   // 꼭 알릴 일정을 빠뜨렸으면 1️⃣ 칸 끝에 한 줄
      if (bank) text = cardPut(text, picks, f, use);
    }
    if (o.blanks) text += BLANKS;
    if (text.length > 3000) { text = text.slice(0, 3000); text = text.slice(0, Math.max(text.lastIndexOf('\n'), 2000)); }
    return text;
  }

  T.ai = { quizFromMemo, memoDate, getKey, testKey, callGemini, OX, memoParts, memoFacts, draftPrompt, memoDraft,
    cards: MC ? { MC, ctx: cardCtx, pick: cardPick, put: cardPut, ids: cardIds, stats: cardStats, mustLine } : null };
})();
