/**
 * 📢 알림장 확인 퀴즈 자동 만들기 (Gemini)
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

  T.ai = { quizFromMemo, memoDate, getKey, testKey, callGemini, OX };
})();
