/* ============================================================
 * 📚 알림장 문구 카드 (2026-12-31) — 계산만 한다(화면 없음, node 에서도 돈다). 자료는 js/memo-bank.js
 *
 *   왜: 예전에는 2️⃣ 학교폭력 예방·3️⃣ 안전 교육을 AI 가 날마다 새로 썼고 "최근 8편 제목과 겹치지 마"라고 부탁만 했다
 *       → 9일 전 주제는 잊고, 제목만 다른 같은 문장을 못 걸렀다. 한 해 191일을 겹치지 않게 하려면 '기억'이 있어야 한다.
 *   방식: 미리 만들어 둔 카드(은행)에서 **코드가** 고르고, 쓴 카드는 알림장 보드에 번호로 적어 둔다(boards/{bid}/cards).
 *         AI 는 1️⃣ 칸까지만 쓴다. 겹치지 않는 것은 AI 가 아니라 이 파일이 지킨다.
 *
 *   - 쓴 카드 찾기   detect(글, lib) → [번호]  : 알림장 글의 줄과 카드 줄을 견줌(똑같거나 60% 넘게 닮으면 쓴 것)
 *                    usedMap(boards, 빼고 볼 보드, lib) → {번호: 쓴 날짜}  : cards 칸이 있으면 그것, 없는 옛 알림장은 글에서 찾음
 *   - 그날 행사      eventsFor({date, next, events, offWhy}) → {체험:true, 방학:true …}
 *   - 뽑기           pick(부분, {month, evs, subjects, used, skip, rnd}, lib) → {card, reused}
 *   - 글 만들기      format(지난 알림장) · block(종류, 카드, 꾸밈, 번호) · putBlock(글, 종류, 만드는 함수) · dropBlocks(글)
 *   - 예고 시점      mustEvents(date, next, events) → 꼭 알릴 일정(다음 등교일 것 · 일주일 전)
 *   - 내 문구        lib(선생님이 더한 카드) : portal/cfg/mbank/{id} = {p, k, l1, l2?, l3?}
 * ============================================================ */
(function () {
  const BANK = (typeof window !== 'undefined' && window.MEMOBANK) || (typeof module !== 'undefined' && module.exports ? require('./memo-bank.js') : null);
  if (!BANK) return;
  const PARTS = ['sv', 's1', 's2', 's3'];
  const PART_NAME = { sv: '학교폭력 예방', s1: '안전 ① 계절·건강', s2: '안전 ② 수업·이동', s3: '안전 ③ 등하교·생활' };
  const SUBJ = ['체육', '과학', '미술', '실과', '음악'];
  // 학교폭력 예방 카드의 분야 → 제목 줄 [ ] 안에 넣는 말
  const LABEL = { 언어: '언어 예절', 신체: '신체 존중', 따돌림: '함께하기', 사이버: '사이버 예절', 금품: '강요 없는 교실', 도움: '도움 요청', 감정: '감정 조절', 존중: '존중과 배려', 화해: '사과와 화해', 장난: '장난과 폭력', 소문: '소문·험담', 놀이: '놀이 예절', 경계: '몸 존중', 우정: '우정', 학급: '우리 반' };
  // 🗓️ 행사 맞춤 카드: 일정 제목에 이 낱말이 있고, 그 날짜가 '다음 등교일 + a ~ b 일'이면 그 행사 카드를 먼저 뽑는다
  const EV = [
    { key: '체험', label: '현장체험학습', re: /체험\s*학습|현장\s*학습|견학|소풍|나들이|탐방/, a: 0, b: 0 },
    { key: '수련', label: '수련 활동', re: /수학\s*여행|수련|야영|캠프|숙박/, a: 0, b: 1 },
    { key: '운동회', label: '운동회', re: /운동회|체육\s*대회|스포츠\s*데이|한마당/, a: 0, b: 0 },
    { key: '수영', label: '생존 수영', re: /수영/, a: 0, b: 0 },
    { key: '학예', label: '학예회', re: /학예|발표회|축제|공연|음악회/, a: 0, b: 1 },
    { key: '훈련', label: '대피 훈련', re: /대피|소방|지진|민방위|재난|안전\s*훈련/, a: 0, b: 0 },
    { key: '방학', label: '방학', re: /방학식|종업식/, a: 0, b: 4 },
    { key: '개학', label: '개학', re: /개학|시업식/, a: -3, b: 0 },
    { key: '명절', label: '명절 연휴', re: null }   // 일정 제목이 아니라 공휴일 표로 안다(아래 eventsFor)
  ];
  const EV_LABEL = {}; EV.forEach((e) => { EV_LABEL[e.key] = e.label; });

  /* ---------- 날짜(글자 'YYYY-MM-DD'만 다룬다) ---------- */
  const pad2 = (n) => (n < 10 ? '0' : '') + n;
  const toDate = (s) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const ymd = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); };
  const diff = (a, b) => Math.round((toDate(a) - toDate(b)) / 86400000);   // a − b (일)

  /* ---------- 닮은 정도: 한글·숫자·영문만 남겨 두 글자씩 끊어 견줌 ---------- */
  const norm = (s) => String(s == null ? '' : s).replace(/[^가-힣a-zA-Z0-9]/g, '');
  const grams = (n) => { const o = new Set(); for (let i = 0; i < n.length - 1; i++) o.add(n.slice(i, i + 2)); return o; };
  const sim = (a, b) => { if (!a.size || !b.size) return 0; let c = 0; a.forEach((x) => { if (b.has(x)) c++; }); return c / (a.size + b.size - c); };
  const SAME = 0.6;   // 이만큼 닮으면 '같은 문구를 쓴 것'으로 본다(은행 안의 서로 다른 줄끼리는 0.5 아래 — tools/test.js 가 검사)

  /* ---------- 은행 + 선생님이 더한 내 문구 ---------- */
  let libMemo = { sig: null, lib: null };
  function lib(own) {
    const sig = own ? JSON.stringify(own) : '';
    if (libMemo.sig === sig) return libMemo.lib;
    const L = { sv: BANK.sv.slice(), s1: BANK.s1.slice(), s2: BANK.s2.slice(), s3: BANK.s3.slice(), byId: Object.assign({}, BANK.byId), idx: [], exact: {} };
    Object.keys(own || {}).forEach((id) => {
      const o = own[id]; if (!o || PARTS.indexOf(o.p) < 0) return;
      const lines = (o.p === 'sv' ? [o.l1, o.l2, o.l3] : [o.l1]).map((x) => String(x || '').trim().replace(/[.。]\s*$/, '')).filter(Boolean);
      if (!lines.length) return;
      const c = { id, part: o.p, tag: o.p === 's2' && SUBJ.indexOf(o.tag) >= 0 ? o.tag : '내 문구', m: [], ev: '', k: String(o.k || '').trim() || lines[0].slice(0, 12), lines, own: true };
      L[o.p].push(c); L.byId[id] = c;
    });
    PARTS.forEach((p) => L[p].forEach((c) => {
      c.lines.forEach((l) => { const n = norm(l); L.idx.push({ id: c.id, n, g: grams(n) }); (L.exact[n] = L.exact[n] || []).push(c.id); });
      if (p === 'sv') { const t = norm(c.k); if (t.length >= 4) L.idx.push({ id: c.id, n: t, title: true }); }
    }));
    libMemo = { sig, lib: L };
    return L;
  }

  /* ---------- 알림장 글에서 쓴 카드 찾기 ---------- */
  const KEYCAP = /^\s*([1-9])\uFE0F?\u20E3/;
  const BULLET = /^\s*(?:▬|[-–•·▪■□◆▶]|\d+[.)])\s*/;
  function detect(text, L) {
    L = L || lib();
    const hit = {};
    String(text || '').replace(/\r/g, '').split('\n').forEach((raw) => {
      const ln = raw.trim(); if (!ln) return;
      if (KEYCAP.test(ln)) {   // 제목 줄: 학교폭력 예방 카드의 제목이 그대로 들어 있으면 쓴 것
        const n = norm(ln);
        let top = null;   // 제목 여러 개가 걸리면 가장 긴 것 하나만('끝까지 듣기'가 더 긴 제목 안에 들어 있을 수 있다)
        L.idx.forEach((x) => { if (x.title && n.indexOf(x.n) >= 0 && (!top || x.n.length > top.n.length)) top = x; });
        if (top) hit[top.id] = true;
        return;
      }
      const n = norm(ln.replace(BULLET, '')); if (n.length < 6) return;
      if (L.exact[n]) { L.exact[n].forEach((id) => { hit[id] = true; }); return; }
      const g = grams(n); let best = 0, bid = null;
      for (let i = 0; i < L.idx.length; i++) { const x = L.idx[i]; if (x.title) continue; const s = sim(g, x.g); if (s > best) { best = s; bid = x.id; } }
      if (best >= SAME) hit[bid] = true;
    });
    return Object.keys(hit).sort();
  }
  const detMemo = {};   // 옛 알림장(cards 칸 없음)은 글이 그대로면 다시 찾지 않는다 — 보드마다 {t 글, n 은행 크기, ids}. 글자 수만 견주면 길이가 같은 다른 글을 놓친다
  function usedMap(boards, exceptBid, L) {
    L = L || lib();
    const used = {};
    Object.keys(boards || {}).forEach((bid) => {
      const b = boards[bid]; if (!b || b.kind !== 'memo' || bid === exceptBid) return;
      let ids;
      if (typeof b.cards === 'string') ids = b.cards.split(',').filter(Boolean);
      else { const memo = String(b.memo || ''), c = detMemo[bid]; ids = c && c.t === memo && c.n === L.idx.length ? c.ids : (detMemo[bid] = { t: memo, n: L.idx.length, ids: detect(memo, L) }).ids; }
      const day = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : '0000-00-00';
      ids.forEach((id) => { if (!used[id] || used[id] < day) used[id] = day; });
    });
    return used;
  }
  /** 부분마다 {total 평소 카드 수, ev 행사 카드 수, used 쓴 수} */
  function stats(used, L) {
    L = L || lib(); const o = {};
    PARTS.forEach((p) => { o[p] = { total: L[p].length, ev: L[p].filter((c) => c.ev).length, used: L[p].filter((c) => used[c.id]).length }; });
    return o;
  }

  /* ---------- 그날 걸리는 행사 ---------- */
  /** date = 알림장 쓰는 날, next = 다음 등교일, events = [{date, title}], offWhy(날짜) = 쉬는 날이면 까닭 글 */
  function eventsFor(o) {
    const D = o.date, N = o.next, keys = {}, why = o.offWhy || (() => null);
    (o.events || []).forEach((e) => {
      if (!e || !/^\d{4}-\d{2}-\d{2}$/.test(e.date || '')) return;
      const d = diff(e.date, N), t = String(e.title || '');
      EV.forEach((x) => { if (x.re && x.re.test(t) && d >= x.a && d <= x.b) keys[x.key] = true; });
    });
    // 쉬는 날 표(설정의 '~ 겨울방학' · 공휴일)로도 안다: 일주일 안에 방학이 시작되면 방학, 방학이 막 끝났으면 개학, 다음 등교일 전에 명절이 끼면 명절
    for (let i = 1; i <= 7; i++) if (/방학/.test(why(addDays(D, i)) || '')) keys['방학'] = true;
    for (let i = 1; i <= 4; i++) if (/방학/.test(why(addDays(D, -i)) || '')) keys['개학'] = true;
    for (let i = 1, g = diff(N, D); i < g && i < 12; i++) if (/추석|설날/.test(why(addDays(D, i)) || '')) keys['명절'] = true;
    return keys;
  }
  /** 카드의 '달' 조건에 견줄 달: 보통은 다음 등교일의 달, 방학처럼 다음 등교일이 멀면 쓰는 날의 달 */
  const monthOf = (date, next) => +(diff(next, date) <= 4 ? next : date).slice(5, 7);
  /** 시간표 글 → 준비가 필요한 과목들. 시간표를 모르면 null(과목 카드를 가리지 않는다) */
  function subjectsOf(tt) { const s = String(tt || '').trim(); return s ? SUBJ.filter((x) => s.indexOf(x) >= 0) : null; }

  /* ---------- 뽑기 ---------- */
  const PREFER = { sv: 0.5, s1: 0.6, s2: 0.75, s3: 0.5 };   // 철·과목에 맞춘 카드를 먼저 뽑을 확률(그때밖에 못 쓰는 카드라 먼저 쓰되, 날마다 같은 갈래만 나오지 않게)
  function pick(part, ctx, L) {
    L = L || lib(); ctx = ctx || {};
    const used = ctx.used || {}, skip = ctx.skip || {}, evs = ctx.evs || {}, month = ctx.month || 0, subs = ctx.subjects, rnd = ctx.rnd || Math.random;
    const isSub = (c) => part === 's2' && SUBJ.indexOf(c.tag) >= 0;
    const season = (c) => !c.m.length || !month || c.m.indexOf(month) >= 0;
    const fit = (c, loose) => (c.ev ? !!evs[c.ev] && season(c) : season(c) && (loose || !isSub(c) || !subs || subs.indexOf(c.tag) >= 0));
    const one = (arr) => arr[Math.floor(rnd() * arr.length)];
    const fresh = L[part].filter((c) => !used[c.id] && !skip[c.id]);
    let pool = fresh.filter((c) => fit(c));
    if (pool.length) {
      const ev = pool.filter((c) => c.ev); if (ev.length) return { card: one(ev), reused: false };
      const pref = pool.filter((c) => (isSub(c) && subs) || c.m.length), rest = pool.filter((c) => pref.indexOf(c) < 0);
      if (pref.length && (!rest.length || rnd() < PREFER[part])) {
        if (part === 's2') {   // 과목 카드는 남은 카드가 가장 많은 과목에서(한 과목만 먼저 바닥나지 않게)
          const by = {}; pref.forEach((c) => { (by[c.tag] = by[c.tag] || []).push(c); });
          const top = Object.keys(by).sort((a, b) => by[b].length - by[a].length)[0];
          return { card: one(by[top]), reused: false };
        }
        return { card: one(pref), reused: false };
      }
      return { card: one(rest.length ? rest : pref), reused: false };
    }
    pool = fresh.filter((c) => fit(c, true));   // 과목 조건을 풀어서라도 안 쓴 카드를
    if (pool.length) return { card: one(pool), reused: false };
    // 다 썼다 → 가장 오래전에 쓴 것부터 다시(♻️). 방금 넘긴 카드는 되도록 빼고
    let old = L[part].filter((c) => fit(c) && !skip[c.id]); if (!old.length) old = L[part].filter((c) => fit(c, true));
    if (!old.length) return { card: null, reused: false };
    old.sort((a, b) => (used[a.id] || '') < (used[b.id] || '') ? -1 : (used[a.id] || '') > (used[b.id] || '') ? 1 : 0);
    const first = used[old[0].id] || '';
    return { card: one(old.filter((c) => (used[c.id] || '') === first)), reused: true };
  }

  /* ---------- 글 만들기 ---------- */
  const kc = (n) => n + '\uFE0F\u20E3';
  const EMO = /((?:\p{Extended_Pictographic}|[\u200d\ufe0f\u2640\u2642]|[\u{1F3FB}-\u{1F3FF}])+)\s*$/u;
  /** 지난 알림장에서 꾸밈을 읽는다: 줄 머리표 · 제목 줄 앞말('학교폭력 예방 교육 :') · 제목 끝 그림 · 마침표 · 셋째 줄 끝 그림 */
  function format(past) {
    const f = { bul: '▬', svHead: '학교폭력 예방 교육 :', svEmo: '🙅‍♂️', safeHead: '안전 교육 :', safeEmo: '⚠️', dot: true, svTail: '✨' };
    const lines = String(past || '').replace(/\r/g, '').split('\n').map((x) => x.trim());
    if (!lines.some((x) => KEYCAP.test(x))) return f;
    let sec = '', n = 0, dots = 0, svLast = '';
    lines.forEach((ln) => {
      if (KEYCAP.test(ln)) {
        const body = ln.replace(KEYCAP, '').trim();
        sec = /폭력/.test(body) ? 'sv' : /안전/.test(body) ? 'safe' : '';
        if (sec) {
          const cut = body.search(/[:：]/), em = body.match(EMO);
          f[sec + 'Head'] = cut >= 0 ? body.slice(0, cut + 1).trim() : body.replace(EMO, '').replace(/\[.*$/, '').trim() || f[sec + 'Head'];
          f[sec + 'Emo'] = em ? em[1] : '';
        }
        return;
      }
      const b = ln.match(BULLET); if (!b || !sec) return;
      const body = ln.replace(BULLET, '').trim(); if (!body) return;
      f.bul = b[0].trim(); n++; if (/[.。]$/.test(body.replace(EMO, '').trim())) dots++;
      if (sec === 'sv') svLast = body;
    });
    if (n) f.dot = dots * 2 >= n;
    if (svLast) { const em = svLast.match(EMO); f.svTail = em ? em[1] : ''; }
    return f;
  }
  const seasonName = (m) => (m >= 3 && m <= 5 ? '봄철' : m >= 6 && m <= 8 ? '여름철' : m >= 9 && m <= 11 ? '가을철' : '겨울철');
  /** kind 'sv' → cards {sv} · 'safe' → cards {s1, s2, s3} (없는 줄은 뺀다). num = 번호 칸 숫자 */
  function block(kind, cards, f, num, month) {
    f = f || format(''); const dot = f.dot ? '.' : '', L = [];
    if (kind === 'sv') {
      const c = cards.sv; if (!c) return '';
      const tag = c.ev ? (EV_LABEL[c.ev] || c.ev) + ' 연계' : LABEL[c.tag] || '우리 반';
      L.push(kc(num) + ' ' + f.svHead + ' [' + tag + '] ' + c.k + (f.svEmo ? ' ' + f.svEmo : ''));
      c.lines.forEach((l, i) => L.push(f.bul + ' ' + l + dot + (i === c.lines.length - 1 && f.svTail ? ' ' + f.svTail : '')));
      return L.join('\n');
    }
    const cs = ['s1', 's2', 's3'].map((p) => cards[p]).filter(Boolean); if (!cs.length) return '';
    const ev = cs.find((c) => c.ev), sub = cards.s2 && SUBJ.indexOf(cards.s2.tag) >= 0 ? cards.s2.tag : '';
    const tag = ev ? (EV_LABEL[ev.ev] || ev.ev) + ' 연계' : sub ? sub + ' 수업 연계' : seasonName(month || new Date().getMonth() + 1) + ' 생활';
    L.push(kc(num) + ' ' + f.safeHead + ' [' + tag + '] ' + cs.map((c) => c.k).join(' · ') + (f.safeEmo ? ' ' + f.safeEmo : ''));
    cs.forEach((c) => L.push(f.bul + ' ' + c.lines[0] + dot));
    return L.join('\n');
  }
  // 글을 번호 칸으로 나눔 → [{a 시작 줄, b 끝 줄(다음 칸 앞), n 숫자, head 제목 글, kind 'sv'|'safe'|'', blank 빈 번호 칸}]
  function sections(lines) {
    const S = [];
    lines.forEach((ln, i) => { const k = ln.match(KEYCAP); if (!k) return; const head = ln.replace(KEYCAP, '').trim(); S.push({ a: i, n: +k[1], head, kind: /폭력/.test(head) ? 'sv' : /안전/.test(head) ? 'safe' : '' }); });
    S.forEach((s, i) => {
      s.b = i + 1 < S.length ? S[i + 1].a : lines.length;
      s.blank = !s.head && lines.slice(s.a + 1, s.b).every((x) => !x.replace(BULLET, '').trim());
    });
    return S;
  }
  const trimEnd = (arr) => { while (arr.length && !arr[arr.length - 1].trim()) arr.pop(); return arr; };
  /** 글에 그 칸을 넣는다. 이미 있으면 그 자리의 것을 바꾸고(번호 유지), 없으면 빈 번호 칸(4️⃣…) 앞이나 맨 끝에. make(번호) → 칸 글 */
  function putBlock(text, kind, make) {
    const lines = String(text || '').replace(/\r/g, '').split('\n'), S = sections(lines);
    const cur = S.find((s) => s.kind === kind);
    if (cur) {
      const blk = make(cur.n); if (!blk) return text;
      const tail = lines.slice(cur.b);
      return trimEnd(lines.slice(0, cur.a)).concat([''], blk.split('\n'), tail.length ? [''] : [], tail).join('\n').replace(/^\n+/, '');
    }
    const other = kind === 'sv' ? S.find((s) => s.kind === 'safe') : null;   // 학교폭력 예방은 안전 교육 앞에
    const firstBlank = S.find((s) => s.blank);
    const at = other ? other.a : firstBlank ? firstBlank.a : lines.length;
    const before = S.filter((s) => s.a < at && !s.blank);
    const num = Math.min(9, Math.max(2, (before.length ? before[before.length - 1].n : 0) + 1));   // 1️⃣ 은 늘 '수업 및 주요 안내' 칸 → 빈 글에 넣어도 2️⃣ 부터
    const blk = make(num); if (!blk) return text;
    const tail = lines.slice(at);
    if (other) tail[0] = tail[0].replace(KEYCAP, kc(Math.min(9, num + 1)));   // 밀려난 안전 교육 칸의 번호를 하나 올림
    return trimEnd(lines.slice(0, at)).concat([''], blk.split('\n'), tail.length ? [''] : [], tail).join('\n').replace(/^\n+/, '');
  }
  /** 글에서 학교폭력 예방·안전 교육 칸을 뺀다(AI 가 시키지 않았는데 써 온 것을 걷어 냄) */
  function dropBlocks(text, kinds) {
    const lines = String(text || '').replace(/\r/g, '').split('\n'), S = sections(lines), out = [];
    let i = 0;
    S.filter((s) => s.kind && (!kinds || kinds.indexOf(s.kind) >= 0)).forEach((s) => { out.push.apply(out, lines.slice(i, s.a)); i = s.b; });
    out.push.apply(out, lines.slice(i));
    return trimEnd(out).join('\n').replace(/\n{3,}/g, '\n\n');
  }

  /* ---------- 📅 예고 시점: 다음 등교일의 일정 · 일주일 전(그날이 쉬는 날이면 그 앞 등교일) ---------- */
  function mustEvents(date, next, events) {
    const out = [];
    (events || []).forEach((e) => {
      if (!e || !/^\d{4}-\d{2}-\d{2}$/.test(e.date || '') || !String(e.title || '').trim() || e.date <= date) return;
      const wk = addDays(e.date, -7);
      if (e.date === next) out.push({ date: e.date, title: String(e.title).trim(), when: 'next' });
      else if (wk >= date && wk < next) out.push({ date: e.date, title: String(e.title).trim(), when: 'week', days: diff(e.date, date) });
    });
    return out;
  }
  /** 꼭 알릴 일정이 글에 없으면 1️⃣ 칸 끝에 한 줄 넣는다. line(e) → 넣을 글 */
  function ensureEvents(text, must, bul, line) {
    let lines = String(text || '').replace(/\r/g, '').split('\n');
    const added = [];
    (must || []).forEach((e) => {
      if (norm(lines.join('')).indexOf(norm(e.title)) >= 0) return;
      const S = sections(lines), s1 = S.find((s) => s.n === 1);
      let at = s1 ? s1.b : lines.length; while (at > 0 && !lines[at - 1].trim()) at--;
      lines.splice(at, 0, (bul || '▬') + ' ' + line(e)); added.push(e);
    });
    return { text: lines.join('\n'), added };
  }

  const api = { PARTS, PART_NAME, SUBJ, EV, EV_LABEL, LABEL, SAME, norm, grams, sim, lib, detect, usedMap, stats, eventsFor, monthOf, subjectsOf, pick, format, block, putBlock, dropBlocks, sections, mustEvents, ensureEvents, addDays, diff, kc };
  if (typeof window !== 'undefined') window.MEMOCARDS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
