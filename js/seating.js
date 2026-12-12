/**
 * 우리반 체크보드 — 자리(짝) 배치 계산 (화면 없음, node 시험에서도 쓴다)
 *
 * 조건 (광호 선생님 반 규칙)
 *   ① 동성 짝: 지금까지 한 번이라도 짝이었던 동성 친구와는 다시 짝이 될 수 없다
 *   ② 이성 짝: 다시 짝이 되어도 되지만 '연달아'(바로 직전 배치와 같은 짝)는 안 된다
 *   + 홀수면 한 명은 혼자 앉는다 → 직전 배치에서 혼자 앉았던 학생은 다시 혼자 앉지 않게
 *   + (선택) 남녀 짝 우선: 동성 짝 수를 가능한 한 줄인다
 *
 * 방법
 *   '짝이 될 수 있는 후보가 가장 적은 학생'부터 짝을 정하는 되돌아가기(백트래킹)를 여러 번,
 *   후보 순서를 무작위로 섞어 돌린다 → 매번 다른 배치가 나오고, 가장 좋은 것(동성 짝이 가장 적은 것)을 고른다.
 *   조건을 다 지키는 배치가 아예 없으면(예: 남녀 수 차이가 크고 동성 조합을 다 써 버림)
 *   '어긴 짝이 가장 적은' 배치를 내고 어떤 짝이 어겼는지 알려 준다.
 */
(function (root) {
  'use strict';

  const key = (a, b) => (a < b ? a + '|' + b : b + '|' + a);

  function shuffle(a, rnd) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  /**
   * 지난 기록에서 금지 목록 만들기
   * @param {Array<{month:string,pairs:Array<Array<string|null>>}>} history  이번 달을 뺀 지난 배치(달 순서 무관)
   * @param {object} gOf  sid → 'M'|'F'|''
   */
  function buildHistory(history, gOf) {
    const ever = {}, last = {}, lastSingles = {};
    const sorted = (history || []).filter((h) => h && h.pairs).slice().sort((a, b) => String(a.month).localeCompare(String(b.month)));
    sorted.forEach((h) => (h.pairs || []).forEach((p) => {
      const a = p && p[0], b = p && p[1];
      if (a && b) ever[key(a, b)] = (ever[key(a, b)] || 0) + 1;
    }));
    const lastRec = sorted[sorted.length - 1];
    if (lastRec) (lastRec.pairs || []).forEach((p) => {
      const a = p && p[0], b = p && p[1];
      if (a && b) last[key(a, b)] = 1;
      else if (a || b) lastSingles[a || b] = 1;
    });
    return { ever, last, lastSingles, lastMonth: lastRec ? lastRec.month : null, gOf };
  }

  /** 두 학생이 짝이 될 수 없는 이유 (없으면 '') */
  function whyNot(a, b, H) {
    const ga = H.gOf[a] || '', gb = H.gOf[b] || '';
    const same = ga && gb && ga === gb;
    if (H.last[key(a, b)]) return same ? '지난번과 같은 짝(동성)' : '지난번과 같은 짝(이성 연달아)';
    if (same && H.ever[key(a, b)]) return '전에 짝이었던 동성 친구';
    return '';
  }
  const isSame = (a, b, H) => { const ga = H.gOf[a] || '', gb = H.gOf[b] || ''; return !!(ga && gb && ga === gb); };

  /**
   * 한 번 시도: 조건을 지키는 짝 맺기 (못 찾으면 null)
   * preferMixed면 이성 후보를 먼저 본다.
   */
  function tryOnce(ids, H, rnd, preferMixed, budget) {
    const n = ids.length;
    const ok = {};   // 가능한 후보 목록
    ids.forEach((a) => { ok[a] = ids.filter((b) => b !== a && !whyNot(a, b, H)); });
    const used = {}; const pairs = []; let steps = 0;
    let single = null;

    function pickNext() {   // 남은 학생 중 후보가 가장 적은 학생
      let best = null, bc = 1e9;
      for (const a of ids) {
        if (used[a]) continue;
        let c = 0; for (const b of ok[a]) if (!used[b]) c++;
        if (c < bc || (c === bc && rnd() < 0.5)) { bc = c; best = a; }
      }
      return best;
    }
    function order(a, cands) {
      shuffle(cands, rnd);
      if (preferMixed) cands.sort((x, y) => (isSame(a, x, H) ? 1 : 0) - (isSame(a, y, H) ? 1 : 0));
      return cands;
    }
    function go(left) {
      if (++steps > budget) return false;
      if (left === 0) return true;
      const a = pickNext();
      // 홀수 처리: 혼자 앉을 사람을 정할 기회가 아직 있으면, 후보가 없는 학생을 혼자 앉힌다
      const cands = order(a, ok[a].filter((b) => !used[b]));
      used[a] = 1;
      for (const b of cands) {
        used[b] = 1; pairs.push([a, b]);
        if (go(left - 2)) return true;
        pairs.pop(); used[b] = 0;
      }
      if (n % 2 === 1 && single === null && !H.lastSingles[a]) {
        single = a; pairs.push([a, null]);
        if (go(left - 1)) return true;
        pairs.pop(); single = null;
      }
      used[a] = 0;
      return false;
    }
    return go(n) ? pairs.slice() : null;
  }

  /** 조건을 지킬 수 없을 때: 어긴 짝이 가장 적게 (무작위 + 맞바꾸기 개선) */
  function relaxed(ids, H, rnd, preferMixed) {
    const cost = (pairs) => {
      let v = 0, s = 0;
      pairs.forEach(([a, b]) => { if (a && b) { if (whyNot(a, b, H)) v++; if (isSame(a, b, H)) s++; } else if (H.lastSingles[a || b]) v++; });
      return v * 1000 + (preferMixed ? s : 0);
    };
    let best = null, bestC = 1e9;
    for (let t = 0; t < 60; t++) {
      const list = shuffle(ids.slice(), rnd);
      let pairs = [];
      for (let i = 0; i < list.length; i += 2) pairs.push([list[i], list[i + 1] || null]);
      let c = cost(pairs), improved = true, guard = 0;
      while (improved && guard++ < 400) {   // 두 짝의 한 명씩 맞바꿔 보며 나아지면 받아들인다
        improved = false;
        for (let i = 0; i < pairs.length && !improved; i++) for (let j = i + 1; j < pairs.length && !improved; j++) {
          for (const [x, y] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
            const p = pairs.map((q) => q.slice());
            const tmp = p[i][x]; p[i][x] = p[j][y]; p[j][y] = tmp;
            if (p.some((q) => !q[0] && !q[1])) continue;
            const nc = cost(p);
            if (nc < c) { pairs = p; c = nc; improved = true; break; }
          }
        }
      }
      pairs = pairs.map((q) => (q[0] ? q : [q[1], null]));
      if (c < bestC) { bestC = c; best = pairs; }
    }
    return best;
  }

  /**
   * 자리 배치 만들기
   * @param {Array<{sid:string,g:string}>} students  이번에 앉을 학생
   * @param {Array} history  지난 배치들 (이번 달 것은 빼고 넘긴다)
   * @param {{preferMixed?:boolean, tries?:number, seed?:number}} opt
   * @returns {{pairs:Array<Array<string|null>>, sameCount:number, violations:Array<{a,b,why}>, perfect:boolean}}
   */
  function makeSeating(students, history, opt) {
    opt = opt || {};
    const preferMixed = opt.preferMixed !== false;
    let s = opt.seed == null ? (Math.random() * 1e9) | 0 : opt.seed;
    const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };   // 시드를 주면 같은 결과(시험용)
    const gOf = {}; students.forEach((x) => { gOf[x.sid] = x.g || ''; });
    const H = buildHistory(history, gOf);
    const ids = students.map((x) => x.sid);
    if (ids.length < 2) return { pairs: ids.map((a) => [a, null]), sameCount: 0, violations: [], perfect: true };

    // 동성 짝 최소 개수(이론상): 남녀 수 차이의 절반 (성별 모르는 학생은 어느 쪽이든 채움)
    const nM = ids.filter((a) => gOf[a] === 'M').length, nF = ids.filter((a) => gOf[a] === 'F').length;
    const nU = ids.length - nM - nF;
    const lower = Math.max(0, Math.floor((Math.abs(nM - nF) - nU - (ids.length % 2)) / 2));   // 홀수면 혼자 앉는 한 명이 차이를 하나 줄여 준다

    let best = null, bestSame = 1e9;
    const tries = opt.tries || 120;
    for (let t = 0; t < tries; t++) {
      const p = tryOnce(ids, H, rnd, preferMixed, 20000);
      if (!p) continue;
      const sc = p.filter(([a, b]) => a && b && isSame(a, b, H)).length;
      if (sc < bestSame) { bestSame = sc; best = p; }
      if (!preferMixed || sc <= lower) break;
    }
    let perfect = !!best;
    if (!best) best = relaxed(ids, H, rnd, preferMixed);

    // 자리 순서도 섞는다 (매번 앞자리·뒷자리가 바뀌게). 혼자 앉는 자리는 맨 뒤
    const singles = best.filter((p) => !p[1]); const full = shuffle(best.filter((p) => p[1]), rnd);
    full.forEach((p) => { if (rnd() < 0.5) p.reverse(); });   // 왼쪽/오른쪽도 섞기
    const pairs = full.concat(singles);
    const violations = checkPairs(pairs, students, history).filter((v) => v.why);
    return { pairs, sameCount: pairs.filter(([a, b]) => a && b && isSame(a, b, H)).length, violations, perfect: perfect && !violations.length };
  }

  /** 지금 배치의 각 짝이 조건에 맞는지 (손으로 바꾼 뒤 검사용) */
  function checkPairs(pairs, students, history) {
    const gOf = {}; (students || []).forEach((x) => { gOf[x.sid] = x.g || ''; });
    const H = buildHistory(history, gOf);
    return (pairs || []).map((p) => {
      const a = p && p[0], b = p && p[1];
      if (a && b) return { a, b, why: whyNot(a, b, H), same: isSame(a, b, H) };
      const one = a || b;
      return { a: one, b: null, why: one && H.lastSingles[one] ? '지난번에도 혼자 앉음' : '', same: false };
    });
  }

  /**
   * 자리로 모둠 만들기: 앞뒤로 붙은 두 짝(4명) = 한 모둠
   * @param {Array} pairs 자리 순서대로 (cols개씩 한 줄)
   * @param {number} cols 한 줄에 짝(책상 2개) 몇 개
   * @returns {Array<string[]>} 모둠별 학생 목록 — 모둠 안 번호(1번, 2번 …) 순서. 작은 모둠이 붙으면 그 학생이 5번
   */
  function seatsToGroups(pairs, cols) {
    cols = Math.max(1, cols | 0);
    const rows = Math.ceil(pairs.length / cols), groups = [];
    for (let r = 0; r < rows; r += 2) for (let c = 0; c < cols; c++) {
      // 👑 모둠 안 번호 순서로 담는다(칠판을 바라볼 때  4 3 / 2 1): 뒷줄 오른쪽 1 · 뒷줄 왼쪽 2 · 앞줄 오른쪽 3 · 앞줄 왼쪽 4 — 한 줄뿐이면 그 줄이 1·2
      const m = [];
      [r + 1, r].forEach((rr) => { const p = pairs[rr * cols + c]; if (p) p.slice().reverse().forEach((x) => { if (x) m.push(x); }); });   // 이 순서가 곧 ordBySeats 와 같은 '뒷줄 오른쪽 = 1번'
      if (m.length) groups.push(m);
    }
    // 1~2명뿐인 모둠은 가장 작은 다른 모둠에 붙인다
    for (let i = groups.length - 1; i >= 0; i--) {
      if (groups.length > 1 && groups[i].length <= 2) {
        const g = groups.splice(i, 1)[0];
        let k = 0; groups.forEach((x, j) => { if (x.length < groups[k].length) k = j; });
        groups[k] = groups[k].concat(g);
      }
    }
    return groups;
  }

  /**
   * 👑 자리대로 모둠 안 번호 매기기 (2026-12-13) — 모둠은 그대로 두고, 모둠원이 앉은 책상 위치로 1번부터 순서를 정한다.
   * 칠판을 바라볼 때(자리 배치 화면 기본 보기: 위가 칠판, 짝의 왼쪽 칸 = pairs[i][0]):
   *   뒷줄부터, 같은 줄에서는 오른쪽부터  →  4인  4 3 / 2 1 ,  5인  5 / 4 3 / 2 1
   * @param {string[]} members 모둠원 sid
   * @param {Array} pairs 자리 순서대로 [왼쪽, 오른쪽] (cols 개씩 한 줄, 첫 줄이 칠판 쪽)
   * @returns {{ord: string[], noSeat: string[]}} ord = 자리가 있는 모둠원의 번호 순서, noSeat = 자리를 못 찾은 모둠원
   */
  function ordBySeats(members, pairs, cols) {
    cols = Math.max(1, cols | 0);
    const at = {};
    (pairs || []).forEach((p, i) => { (p || []).forEach((sid, j) => { if (sid) at[sid] = { row: Math.floor(i / cols), x: (i % cols) * 2 + j }; }); });
    const has = members.filter((s) => at[s]), noSeat = members.filter((s) => !at[s]);
    has.sort((a, b) => at[b].row - at[a].row || at[b].x - at[a].x);   // 뒷줄 먼저, 같은 줄은 오른쪽 먼저
    return { ord: has, noSeat };
  }

  const api = { makeSeating, checkPairs, seatsToGroups, ordBySeats, pairKey: key };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Seating = api;
})(typeof window !== 'undefined' ? window : globalThis);
