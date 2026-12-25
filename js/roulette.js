/**
 * 우리반 체크보드 — 🎡 구슬 순서 뽑기 엔진 (window.ROULETTE) · 화면은 js/t-tools.js 의 orderOpen (2026-12-25)
 *   구슬(이름 하나에 하나)이 코스를 굴러 내려와 도착선에 닿은 순서 = 뽑힌 순서.
 *   · 계산(코스 만들기·한 걸음 움직이기)은 화면 없이도 돌아간다 → node 로 시험한다.
 *   · 그리기(createGame)는 canvas 하나만 받으면 된다. 저장·통신 없음.
 *   코스 장치: 사탕 못 · 깔때기 · 바람개비 · 지그재그 선반 · 움직이는 구름 발판 · 버섯 범퍼 · 회전 막대
 *              · 열렸다 닫히는 문 · 흔들 망치 · 바람 · 🌀 워프(지름길 = 앞으로, 되돌이 = 뒤로) · 마지막 깔때기
 */
(function (root) {
  'use strict';
  const W = 420, WORLD_H = 3640, FIN_Y = 3530, G = 950, H = 1 / 120;
  const NOCANVAS = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');   // 시험 환경(캔버스 없음)에서는 계산만

  /* ================= 계산 ================= */
  function buildCourse() {
    const C = { pegs: [], segs: [], spinners: [], bumpers: [], warps: [], sliders: [], pends: [], gates: [], winds: [] };
    const peg = (x, y, r) => C.pegs.push({ x, y, r: r || 6 });
    const seg = (x1, y1, x2, y2, t) => C.segs.push({ x1, y1, x2, y2, t: t || 5, lo: Math.min(y1, y2) - 40, hi: Math.max(y1, y2) + 40 });
    const spin = (x, y, len, bars, w) => C.spinners.push({ x, y, len, bars, w, ang: Math.random() * 3, pts: [] });
    const field = (y0, rows, dy) => { for (let r = 0; r < rows; r++) { const y = y0 + r * dy; for (let x = (r % 2 ? 70 : 35); x <= (r % 2 ? 350 : 385); x += 70) peg(x, y); } };
    const warp = (x, y, tx, ty, kind) => C.warps.push({ x, y, tx, ty, kind, r: 15 });

    field(200, 9, 50);                                           // ① 사탕 못 밭
    seg(0, 650, 150, 790); seg(420, 650, 270, 790);              // ② 깔때기
    spin(210, 890, 70, 2, 1.6);                                  //    큰 바람개비
    seg(0, 1010, 300, 1090); seg(420, 1160, 120, 1240);          // ③ 지그재그 선반
    seg(0, 1310, 300, 1390); seg(420, 1460, 120, 1540);
    peg(360, 1125); peg(360, 1425);
    C.sliders.push({ y: 1650, cx: 210, amp: 110, half: 58, w: 1.3, ph: 0, x: 210, vx: 0 });   // ④ 움직이는 구름 발판
    C.sliders.push({ y: 1760, cx: 210, amp: 110, half: 58, w: 1.7, ph: 2, x: 210, vx: 0 });
    [[110, 1920], [310, 1920], [210, 2010], [110, 2100], [310, 2100]].forEach((p) => C.bumpers.push({ x: p[0], y: p[1], r: 22, hit: -9 }));   // ⑤ 버섯 범퍼
    peg(45, 2010); peg(375, 2010); peg(210, 1900); peg(210, 2130);
    spin(80, 2290, 46, 1, 2.2); spin(210, 2290, 46, 1, -2.2); spin(340, 2290, 46, 1, 2.2);   // ⑥ 회전 막대
    spin(145, 2420, 46, 1, -2.4); spin(275, 2420, 46, 1, 2.4);
    seg(0, 2520, 140, 2620); seg(420, 2520, 280, 2620);          // ⑦ 열렸다 닫히는 문
    C.gates.push({ x1: 140, y1: 2624, x2: 280, y2: 2624, per: 3, open: 1.7, on: false });
    C.pends.push({ x: 110, y: 2680, len: 88, A: 1.0, w: 2.2, ph: 0, ex: 110, ey: 2768, om: 0 });        // ⑧ 흔들 망치
    C.pends.push({ x: 310, y: 2680, len: 88, A: 1.0, w: 2.2, ph: Math.PI, ex: 310, ey: 2768, om: 0 });
    field(2830, 9, 45);                                          // ⑨ 바람 부는 사탕 못 밭
    C.winds.push({ y1: 2830, y2: 3190, a: 420, w: 0.9, dir: 1 });
    seg(0, 3270, 172, 3460); seg(420, 3270, 248, 3460);          // ⑩ 마지막 깔때기와 도착 통로
    seg(172, 3460, 172, FIN_Y + 30); seg(248, 3460, 248, FIN_Y + 30);
    spin(210, 3370, 28, 1, 3);                                   //    막힘을 풀어 주는 젓개
    // 🌀 워프: fwd = 지름길(아래로), back = 되돌이(위로)
    warp(396, 450, 210, 1570, 'fwd');
    warp(250, 1172, 210, 2475, 'fwd');
    warp(150, 2792, 210, 3255, 'fwd');
    warp(40, 2200, 60, 968, 'back');
    warp(140, 3010, 210, 1570, 'back');
    return C;
  }

  /** 이름 목록 → 출발 자리에 놓인 구슬들 (자리는 무작위로 섞는다) */
  function layoutMarbles(names) {
    // 32명까지는 큰 구슬을 한 줄에 8개씩 넉넉히(이름표가 서로 덮지 않게), 그보다 많으면 작은 구슬을 촘촘히
    const n = names.length, few = n <= 32, r = few ? 11 : 9.5, px = few ? 46 : 2 * r + 3, py = few ? 31 : 2 * r + 3;
    const cols = Math.max(1, Math.min(n, few ? 8 : Math.floor((W - 36) / px))), rows = Math.ceil(n / cols), slots = [];
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols), col = i % cols, cnt = (row === rows - 1) ? n - row * cols : cols;
      slots.push({ x: W / 2 - (cnt - 1) * px / 2 + col * px, y: 46 + row * py });
    }
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = slots[i]; slots[i] = slots[j]; slots[j] = t; }
    return names.map((name, i) => ({ name, i, x: slots[i].x, y: slots[i].y, vx: 0, vy: 0, r, done: false, rank: 0, chkT: 0, chkX: slots[i].x, chkY: slots[i].y, wT: 0 }));
  }

  function hitCircle(m, cx, cy, cr, rest, svx, svy) {
    const dx = m.x - cx, dy = m.y - cy, R = m.r + cr, d2 = dx * dx + dy * dy;
    if (d2 >= R * R) return false;
    const d = Math.sqrt(d2); let nx = 0, ny = -1;
    if (d > 1e-4) { nx = dx / d; ny = dy / d; }
    m.x = cx + nx * R; m.y = cy + ny * R;
    const vn = (m.vx - svx) * nx + (m.vy - svy) * ny;
    if (vn < 0) { const j = -(1 + rest) * vn; m.vx += j * nx; m.vy += j * ny; }
    return true;
  }
  /** 선분(두께 t)과 부딪힘. sp = 도는 축 {x,y,w}(있으면 닿은 곳의 속도를 더함), lvx = 옆으로 움직이는 발판의 속도 */
  function hitSeg(m, x1, y1, x2, y2, t, rest, sp, lvx) {
    const ex = x2 - x1, ey = y2 - y1;
    let u = ((m.x - x1) * ex + (m.y - y1) * ey) / (ex * ex + ey * ey); u = u < 0 ? 0 : u > 1 ? 1 : u;
    const px = x1 + ex * u, py = y1 + ey * u;
    return sp ? hitCircle(m, px, py, t, rest, -sp.w * (py - sp.y), sp.w * (px - sp.x)) : hitCircle(m, px, py, t, rest, lvx || 0, 0);
  }

  /** 한 걸음(1/120초). S = {course, marbles, order, t, fx} */
  function step(S) {
    const C = S.course, ms = S.marbles; S.t += H;
    for (const sp of C.spinners) {
      sp.ang += sp.w * H; sp.pts.length = 0;
      for (let k = 0; k < sp.bars; k++) { const a = sp.ang + k * Math.PI / sp.bars, cx = Math.cos(a) * sp.len, cy = Math.sin(a) * sp.len; sp.pts.push(sp.x - cx, sp.y - cy, sp.x + cx, sp.y + cy); }
    }
    for (const s of C.sliders) { s.x = s.cx + s.amp * Math.sin(s.w * S.t + s.ph); s.vx = s.amp * s.w * Math.cos(s.w * S.t + s.ph); }
    for (const p of C.pends) { const a = Math.PI / 2 + p.A * Math.sin(p.w * S.t + p.ph); p.om = p.A * p.w * Math.cos(p.w * S.t + p.ph); p.ex = p.x + p.len * Math.cos(a); p.ey = p.y + p.len * Math.sin(a); }
    for (const g of C.gates) g.on = (S.t % g.per) >= g.open;
    for (const w of C.winds) w.dir = Math.sin(w.w * S.t);

    for (const m of ms) {
      if (m.done) continue;
      m.vy += G * H; m.vx *= 0.999; m.vy *= 0.9995;
      for (const w of C.winds) if (m.y > w.y1 && m.y < w.y2) m.vx += w.a * w.dir * H;
      const v2 = m.vx * m.vx + m.vy * m.vy; if (v2 > 810000) { const k = 900 / Math.sqrt(v2); m.vx *= k; m.vy *= k; }
      m.x += m.vx * H; m.y += m.vy * H;
      for (const p of C.pegs) { if (p.y > m.y - 30 && p.y < m.y + 30) hitCircle(m, p.x, p.y, p.r, 0.55, 0, 0); }
      for (const b of C.bumpers) {
        if (b.y > m.y - 50 && b.y < m.y + 50 && hitCircle(m, b.x, b.y, b.r, 0.9, 0, 0)) {
          const dx = m.x - b.x, dy = m.y - b.y, d = Math.hypot(dx, dy) || 1; m.vx += dx / d * 170; m.vy += dy / d * 170; b.hit = S.t;
        }
      }
      for (const s of C.segs) { if (m.y > s.lo && m.y < s.hi) hitSeg(m, s.x1, s.y1, s.x2, s.y2, s.t, 0.35, null, 0); }
      for (const sp of C.spinners) {
        if (m.y < sp.y - sp.len - 30 || m.y > sp.y + sp.len + 30) continue;
        for (let k = 0; k < sp.pts.length; k += 4) hitSeg(m, sp.pts[k], sp.pts[k + 1], sp.pts[k + 2], sp.pts[k + 3], 4, 0.5, sp, 0);
      }
      for (const s of C.sliders) { if (m.y > s.y - 30 && m.y < s.y + 30) hitSeg(m, s.x - s.half, s.y, s.x + s.half, s.y, 6, 0.3, null, s.vx); }
      for (const g of C.gates) { if (g.on && m.y > g.y1 - 30 && m.y < g.y1 + 30) hitSeg(m, g.x1, g.y1, g.x2, g.y2, 5, 0.3, null, 0); }
      for (const p of C.pends) {
        if (m.y < p.y - 30 || m.y > p.y + p.len + 40) continue;
        const sp = { x: p.x, y: p.y, w: p.om };
        hitSeg(m, p.x, p.y, p.ex, p.ey, 3, 0.5, sp, 0);
        hitCircle(m, p.ex, p.ey, 10, 0.6, -p.om * (p.ey - p.y), p.om * (p.ex - p.x));
      }
      if (m.x < m.r) { m.x = m.r; if (m.vx < 0) m.vx *= -0.5; }
      if (m.x > W - m.r) { m.x = W - m.r; if (m.vx > 0) m.vx *= -0.5; }
      if (m.y < m.r) { m.y = m.r; if (m.vy < 0) m.vy = 0; }
      if (S.t >= m.wT) {
        for (const w of C.warps) {
          const dx = m.x - w.x, dy = m.y - w.y;
          if (dx * dx + dy * dy < w.r * w.r) {
            if (S.fx) S.fx.push({ kind: w.kind, x: w.x, y: w.y, tx: w.tx, ty: w.ty, i: m.i });
            m.x = w.tx + (Math.random() - 0.5) * 30; m.y = w.ty; m.vx = (Math.random() - 0.5) * 120; m.vy = 60;
            m.wT = S.t + 1.2; m.chkT = S.t; m.chkX = m.x; m.chkY = m.y;
            break;
          }
        }
      }
    }
    for (let i = 0; i < ms.length; i++) {
      const a = ms[i]; if (a.done) continue;
      for (let j = i + 1; j < ms.length; j++) {
        const b = ms[j]; if (b.done) continue;
        const dy = b.y - a.y, R = a.r + b.r; if (dy > R || dy < -R) continue;
        const dx = b.x - a.x; if (dx > R || dx < -R) continue;
        const d2 = dx * dx + dy * dy; if (d2 >= R * R) continue;
        const d = Math.sqrt(d2); let nx = 1, ny = 0; if (d > 1e-4) { nx = dx / d; ny = dy / d; }
        const o = (R - d) / 2; a.x -= nx * o; a.y -= ny * o; b.x += nx * o; b.y += ny * o;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (vn < 0) { const jv = -(1 + 0.5) * vn / 2; a.vx -= jv * nx; a.vy -= jv * ny; b.vx += jv * nx; b.vy += jv * ny; }
      }
    }
    for (const m of ms) {
      if (m.done) continue;
      if (m.y > FIN_Y + 8) { m.done = true; m.rank = S.order.length + 1; S.order.push(m); continue; }
      if (S.t - m.chkT > 2.5) {                                  // 끼었으면 살짝 튕겨 준다
        if (Math.hypot(m.x - m.chkX, m.y - m.chkY) < 5) { m.vx += (Math.random() - 0.5) * 320; m.vy -= 160 + Math.random() * 80; }
        m.chkT = S.t; m.chkX = m.x; m.chkY = m.y;
      }
    }
  }
  /** 쉼표·줄바꿈으로 나눈 이름 목록 */
  function parseNames(text) { return String(text || '').split(/[,\n，、]/).map((s) => s.trim()).filter(Boolean); }
  function newState(names) { return { course: buildCourse(), marbles: layoutMarbles(names), order: [], t: 0, fx: [] }; }
  /** 화면 없이 끝까지 돌리기(시험용·바로 끝내기). 끝까지 갔으면 true */
  function runToEnd(S, maxSec) { const lim = maxSec || 300; while (S.order.length < S.marbles.length && S.t < lim) { step(S); if (S.fx.length > 200) S.fx.length = 0; } return S.order.length === S.marbles.length; }

  /* ================= 그림 ================= */
  const TYPES = [['#ffd08a', '#cfc8e2', '#ffffff'], ['#dcae80', '#f3d9b5'], ['#ffffff', '#ffdbe8'], ['#ffe36e', '#fff2a8'], ['#aee392', '#8fd9c4'], ['#ffbccb', '#ffd2c2'], ['#f3dfc4', '#ffffff'], ['#ffffff']];   // 고양이·곰·토끼·병아리·개구리·돼지·강아지·판다
  const lookOf = (i) => { const type = i % 8, v = Math.floor(i / 8) % TYPES[type].length; return { type, col: TYPES[type][v], key: type + '-' + v }; };
  const PEGC = ['#ff9fb6', '#ffd36e', '#8fd9c4', '#a9c8ff', '#c9b3f5'];
  const WARPC = { fwd: ['#35b6ee', '#d6f1ff', '지름길'], back: ['#a274ea', '#ecdfff', '되돌이'] };

  function drawAnimal(g, type, col, r) {
    const ink = '#5a465f', pink = '#ff9fb6';
    g.lineWidth = r * 0.1; g.strokeStyle = 'rgba(90,70,95,.65)'; g.lineJoin = 'round'; g.lineCap = 'round';
    const circ = (x, y, rad, fill, st) => { g.beginPath(); g.arc(x * r, y * r, rad * r, 0, 7); g.fillStyle = fill; g.fill(); if (st !== false) g.stroke(); };
    const ell = (x, y, rx, ry, rot, fill, st) => { g.beginPath(); g.ellipse(x * r, y * r, rx * r, ry * r, rot, 0, 7); g.fillStyle = fill; g.fill(); if (st !== false) g.stroke(); };
    const tri = (a, b, c, d, e, f, fill) => { g.beginPath(); g.moveTo(a * r, b * r); g.lineTo(c * r, d * r); g.lineTo(e * r, f * r); g.closePath(); g.fillStyle = fill; g.fill(); g.stroke(); };
    if (type === 0) { tri(-.9, -.3, -.72, -1.22, -.15, -.85, col); tri(.9, -.3, .72, -1.22, .15, -.85, col); }
    if (type === 1) { circ(-.68, -.72, .36, col); circ(.68, -.72, .36, col); circ(-.68, -.72, .16, '#fff3e2', false); circ(.68, -.72, .16, '#fff3e2', false); }
    if (type === 2) { ell(-.38, -1.15, .24, .62, -.15, col); ell(.38, -1.15, .24, .62, .15, col); ell(-.38, -1.15, .1, .4, -.15, pink, false); ell(.38, -1.15, .1, .4, .15, pink, false); }
    if (type === 3) { tri(-.12, -.9, 0, -1.32, .12, -.9, col); }
    if (type === 4) { circ(-.5, -.78, .36, col); circ(.5, -.78, .36, col); }
    if (type === 5) { tri(-.9, -.4, -.62, -1.08, -.2, -.85, col); tri(.9, -.4, .62, -1.08, .2, -.85, col); }
    if (type === 6) { ell(-.95, -.15, .3, .62, .35, '#b98a62'); ell(.95, -.15, .3, .62, -.35, '#b98a62'); }
    if (type === 7) { circ(-.68, -.72, .34, ink); circ(.68, -.72, .34, ink); }
    circ(0, 0, 1, col);
    g.save(); g.globalAlpha = .55; g.beginPath(); g.ellipse(-.42 * r, -.58 * r, .26 * r, .13 * r, -.6, 0, 7); g.fillStyle = '#fff'; g.fill(); g.restore();
    circ(-.58, .28, .17, 'rgba(255,140,170,.55)', false); circ(.58, .28, .17, 'rgba(255,140,170,.55)', false);
    if (type === 4) { circ(-.5, -.78, .2, '#fff', false); circ(.5, -.78, .2, '#fff', false); circ(-.5, -.76, .11, ink, false); circ(.5, -.76, .11, ink, false); }
    else if (type === 7) { ell(-.36, -.05, .22, .27, .3, ink, false); ell(.36, -.05, .22, .27, -.3, ink, false); circ(-.36, -.06, .08, '#fff', false); circ(.36, -.06, .08, '#fff', false); }
    else { circ(-.36, -.05, .115, ink, false); circ(.36, -.05, .115, ink, false); circ(-.33, -.09, .04, '#fff', false); circ(.39, -.09, .04, '#fff', false); }
    g.strokeStyle = ink; g.lineWidth = r * 0.08;
    if (type === 3) { g.beginPath(); g.moveTo(-.16 * r, .14 * r); g.lineTo(0, .36 * r); g.lineTo(.16 * r, .14 * r); g.closePath(); g.fillStyle = '#ff9f4a'; g.fill(); }
    else if (type === 4) { g.beginPath(); g.arc(0, .02 * r, .42 * r, .25 * Math.PI, .75 * Math.PI); g.stroke(); }
    else if (type === 5) { ell(0, .25, .32, .22, 0, '#ff93ab', false); circ(-.11, .25, .055, ink, false); circ(.11, .25, .055, ink, false); }
    else {
      ell(0, .16, .09, .065, 0, type === 0 || type === 2 ? pink : ink, false);
      g.beginPath(); g.arc(-.11 * r, .22 * r, .11 * r, .1 * Math.PI, .9 * Math.PI); g.stroke();
      g.beginPath(); g.arc(.11 * r, .22 * r, .11 * r, .1 * Math.PI, .9 * Math.PI); g.stroke();
    }
  }
  const spriteCache = {}, iconCache = {};
  function spriteOf(i) {
    const L = lookOf(i); if (NOCANVAS) return null; if (spriteCache[L.key]) return spriteCache[L.key];
    const R = 44, c = document.createElement('canvas'); c.width = c.height = R * 4.4;
    const g = c.getContext('2d'); if (!g) return null;
    g.translate(c.width / 2, c.height / 2); drawAnimal(g, L.type, L.col, R);
    return (spriteCache[L.key] = c);
  }
  /** 목록에 쓰는 작은 얼굴 그림(data: 주소). 캔버스를 못 쓰는 곳이면 '' */
  function iconOf(i) {
    const L = lookOf(i); if (L.key in iconCache) return iconCache[L.key];
    let url = '';
    try { const s = spriteOf(i); if (s) { const c = document.createElement('canvas'); c.width = c.height = 72; c.getContext('2d').drawImage(s, 0, 0, 72, 72); url = c.toDataURL('image/png'); } } catch (e) { url = ''; }
    return (iconCache[L.key] = url);
  }

  /**
   * 놀이판 하나. view = canvas 를 감싼 칸(크기를 따라감)
   * hooks: onArrive(구슬) · onDone(도착 순서) · onWarp('fwd'|'back') · onStart()
   */
  function createGame(cv, view, hooks) {
    hooks = hooks || {};
    const ctx = !NOCANVAS && cv.getContext ? cv.getContext('2d') : null;
    let S = newState([]), mode = 'ready', speed = 1, camY = 0, acc = 0, last = 0, shown = 0, cw = 300, ch = 500, dpr = 1, clock = 0, raf = 0, dead = false;
    const pops = [], rings = [], confetti = [];
    const clouds = Array.from({ length: 36 }, (_, i) => ({ x: (i * 137.5) % W, y: 60 + i * 100 + ((i * 53) % 40), s: .7 + ((i * 29) % 10) / 14, v: 3 + ((i * 17) % 5) }));

    function resize() {
      const r = view.getBoundingClientRect(); cw = Math.max(200, r.width || 300); ch = Math.max(200, r.height || 500); dpr = Math.min(2, root.devicePixelRatio || 1);
      cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    }
    function setNames(names) { S = newState(names.slice(0, 80)); mode = 'ready'; camY = 0; acc = 0; shown = 0; pops.length = rings.length = confetti.length = 0; }
    function start() {
      if (!S.marbles.length || mode !== 'ready') return false;
      for (const m of S.marbles) { m.vx = (Math.random() - 0.5) * 60; m.vy = Math.random() * 20; }
      mode = 'running'; if (hooks.onStart) hooks.onStart();
      return true;
    }
    function flush() {
      while (S.fx.length) {
        const f = S.fx.shift(), c = WARPC[f.kind][0];
        rings.push({ x: f.x, y: f.y, t: 0, c }, { x: f.tx, y: f.ty, t: 0, c });
        if (hooks.onWarp) hooks.onWarp(f.kind);
      }
      while (shown < S.order.length) {
        const m = S.order[shown++];
        for (let k = 0; k < 6; k++) pops.push({ x: 210 + (Math.random() - .5) * 50, y: FIN_Y + 6, vx: (Math.random() - .5) * 120, vy: -60 - Math.random() * 120, t: 0, c: PEGC[k % 5] });
        if (hooks.onArrive) hooks.onArrive(m);
      }
      if (mode === 'running' && S.order.length === S.marbles.length) {
        mode = 'done';
        for (let k = 0; k < 90; k++) confetti.push({ x: Math.random() * cw, y: -Math.random() * ch * .6, vx: (Math.random() - .5) * 60, vy: 90 + Math.random() * 140, a: Math.random() * 6, c: PEGC[k % 5], s: 5 + Math.random() * 5 });
        if (hooks.onDone) hooks.onDone(S.order.slice());
      }
    }
    /** 연출 없이 바로 끝까지 */
    function finishNow() { if (mode === 'ready') start(); if (mode === 'running') { runToEnd(S); flush(); } }

    const line = (x1, y1, x2, y2, w, c) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(); };
    function draw(dt) {
      const sc = cw / W, viewH = ch / sc, C = S.course;
      let lead = 0, any = false;
      for (const m of S.marbles) if (!m.done) { any = true; if (m.y > lead) lead = m.y; }
      let target = mode === 'ready' ? 0 : (any ? lead - viewH * 0.55 : WORLD_H);
      target = Math.max(0, Math.min(Math.max(0, WORLD_H - viewH), target));
      camY += (target - camY) * Math.min(1, dt * 4);
      const top = camY - 60, bot = camY + viewH + 60;

      ctx.setTransform(dpr * sc, 0, 0, dpr * sc, 0, -camY * dpr * sc);
      const bg = ctx.createLinearGradient(0, 0, 0, WORLD_H);
      bg.addColorStop(0, '#d9f0ff'); bg.addColorStop(.3, '#fde6f0'); bg.addColorStop(.55, '#fff1d2'); bg.addColorStop(.8, '#e6e4ff'); bg.addColorStop(1, '#dff5d8');
      ctx.fillStyle = bg; ctx.fillRect(0, camY - 2, W, viewH + 4);
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      for (const c of clouds) {
        if (c.y < top - 40 || c.y > bot + 40) continue;
        const x = ((c.x + clock * c.v) % (W + 120)) - 60, s = c.s * 16;
        ctx.beginPath(); ctx.arc(x, c.y, s, 0, 7); ctx.arc(x + s * 1.1, c.y - s * .5, s * 1.15, 0, 7); ctx.arc(x + s * 2.3, c.y, s * .95, 0, 7); ctx.rect(x, c.y, s * 2.3, s * .95); ctx.fill();
      }
      if (top < 40) for (let i = 0; i < 14; i++) { ctx.beginPath(); ctx.moveTo(i * 30, 0); ctx.lineTo(i * 30 + 30, 0); ctx.lineTo(i * 30 + 15, 20); ctx.closePath(); ctx.fillStyle = PEGC[i % 5]; ctx.fill(); }   // 출발 깃발
      ctx.lineCap = 'round';
      for (const w of C.winds) {                                   // 바람 줄기
        if (w.y2 < top || w.y1 > bot) continue;
        const d = w.dir >= 0 ? 1 : -1, k = Math.min(1, Math.abs(w.dir) * 1.6);
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.25 + 0.5 * k) + ')'; ctx.lineWidth = 2.5;
        for (let i = 0; i < 9; i++) {
          const y = w.y1 + 20 + i * (w.y2 - w.y1 - 40) / 8, x = (((clock * 150 * d + i * 97) % (W + 80)) + W + 80) % (W + 80) - 40, L = 26 + (i % 3) * 10;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + d * L * .5, y - 5, x + d * L, y); ctx.stroke();
        }
      }
      for (const s of C.segs) { if (s.hi < top || s.lo > bot) continue; line(s.x1, s.y1, s.x2, s.y2, s.t * 2, '#e5b184'); line(s.x1, s.y1, s.x2, s.y2, s.t * 2 - 4, '#fbdcb9'); }
      C.pegs.forEach((p, i) => {
        if (p.y < top || p.y > bot) return;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fillStyle = PEGC[i % 5]; ctx.fill();
        ctx.beginPath(); ctx.arc(p.x - 1.8, p.y - 1.8, 1.7, 0, 7); ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fill();
      });
      for (const b of C.bumpers) {
        if (b.y < top || b.y > bot) continue;
        const k = 1 + 0.16 * Math.exp(-(S.t - b.hit) * 9);
        ctx.save(); ctx.translate(b.x, b.y); ctx.scale(k, k);
        ctx.beginPath(); ctx.arc(0, 0, b.r, 0, 7); ctx.fillStyle = '#ff8fab'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#e9608a'; ctx.stroke();
        ctx.fillStyle = '#fff';
        for (let a = 0; a < 5; a++) { ctx.beginPath(); ctx.arc(Math.cos(a * 1.257 - 1.57) * 12, Math.sin(a * 1.257 - 1.57) * 12, 3.6, 0, 7); ctx.fill(); }
        ctx.beginPath(); ctx.arc(0, 0, 4.6, 0, 7); ctx.fill();
        ctx.restore();
      }
      for (const sp of C.spinners) {
        if (sp.y + sp.len < top || sp.y - sp.len > bot) continue;
        for (let k = 0; k < sp.bars; k++) {
          const a = sp.ang + k * Math.PI / sp.bars, cx = Math.cos(a) * sp.len, cy = Math.sin(a) * sp.len;
          line(sp.x - cx, sp.y - cy, sp.x + cx, sp.y + cy, 8, '#a995e8'); line(sp.x - cx, sp.y - cy, sp.x + cx, sp.y + cy, 4, '#ded5fc');
        }
        ctx.beginPath(); ctx.arc(sp.x, sp.y, 6, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#a995e8'; ctx.stroke();
      }
      for (const s of C.sliders) {                                 // 구름 발판
        if (s.y < top || s.y > bot) continue;
        line(s.x - s.half, s.y, s.x + s.half, s.y, 12, '#5fc9ae'); line(s.x - s.half, s.y, s.x + s.half, s.y, 7, '#d3f5ea');
        ctx.fillStyle = '#5fc9ae'; ctx.beginPath(); ctx.arc(s.x - s.half * .5, s.y, 2.2, 0, 7); ctx.arc(s.x, s.y, 2.2, 0, 7); ctx.arc(s.x + s.half * .5, s.y, 2.2, 0, 7); ctx.fill();
      }
      for (const g of C.gates) {                                   // 문
        if (g.y1 < top || g.y1 > bot) continue;
        if (g.on) { line(g.x1, g.y1, g.x2, g.y2, 10, '#ff7fa3'); ctx.setLineDash([10, 10]); line(g.x1, g.y1, g.x2, g.y2, 4, '#fff'); ctx.setLineDash([]); }
        else { ctx.globalAlpha = .35; ctx.setLineDash([6, 8]); line(g.x1, g.y1, g.x2, g.y2, 3, '#ff7fa3'); ctx.setLineDash([]); ctx.globalAlpha = 1; }
      }
      for (const p of C.pends) {                                   // 흔들 망치
        if (p.y + p.len < top || p.y > bot) continue;
        line(p.x, p.y, p.ex, p.ey, 4, '#c2a58d');
        ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, 7); ctx.fillStyle = '#8d7f95'; ctx.fill();
        ctx.beginPath(); ctx.arc(p.ex, p.ey, 10, 0, 7); ctx.fillStyle = '#ffd36e'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#e9a93a'; ctx.stroke();
        ctx.beginPath(); ctx.arc(p.ex - 3, p.ey - 3, 2.6, 0, 7); ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fill();
      }
      ctx.textAlign = 'center';
      for (const w of C.warps) {                                   // 🌀 워프 입구와 출구
        const col = WARPC[w.kind];
        if (w.y > top && w.y < bot) {
          ctx.beginPath(); ctx.arc(w.x, w.y, w.r + 3, 0, 7); ctx.fillStyle = col[1]; ctx.fill();
          ctx.beginPath(); ctx.arc(w.x, w.y, w.r, 0, 7); ctx.fillStyle = col[0]; ctx.fill();
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.4;
          for (let k = 0; k < 3; k++) { const a = clock * (w.kind === 'fwd' ? 4 : -4) + k * 2.094; ctx.beginPath(); ctx.arc(w.x, w.y, w.r * (0.35 + k * 0.2), a, a + 1.9); ctx.stroke(); }
          ctx.font = '10px Jua, sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.95)';
          const lx = Math.max(20, Math.min(W - 20, w.x)); ctx.strokeText(col[2], lx, w.y + w.r + 14); ctx.fillStyle = col[0]; ctx.fillText(col[2], lx, w.y + w.r + 14);
        }
        if (w.ty > top && w.ty < bot) {
          ctx.setLineDash([5, 5]); ctx.beginPath(); ctx.arc(w.tx, w.ty, 16, clock * 2, clock * 2 + 6.283); ctx.lineWidth = 2.5; ctx.strokeStyle = col[0]; ctx.globalAlpha = .7; ctx.stroke(); ctx.globalAlpha = 1; ctx.setLineDash([]);
        }
      }
      if (bot > FIN_Y - 20) {                                      // 도착선과 풀밭
        ctx.fillStyle = '#bfe8a8'; ctx.beginPath(); ctx.ellipse(W / 2, WORLD_H + 10, W * .75, 70, 0, 0, 7); ctx.fill();
        for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) { ctx.fillStyle = (i + j) % 2 ? '#5a465f' : '#fff'; ctx.fillRect(177 + i * 8.25, FIN_Y + j * 5, 8.25, 5); }
        ctx.font = '18px Jua, sans-serif'; ctx.fillStyle = '#e9608a'; ctx.fillText('도착', W / 2, FIN_Y + 44);
      }

      const idle = mode === 'ready';
      for (const m of S.marbles) {
        if (m.done || m.y < top || m.y > bot) continue;
        const bob = idle ? Math.sin(clock * 3 + m.i * 1.7) * 1.2 : 0, tilt = Math.max(-.5, Math.min(.5, m.vx * 0.002)), s = spriteOf(m.i), d = m.r * 4.4;
        if (!s) continue;
        ctx.save(); ctx.translate(m.x, m.y + bob); ctx.rotate(tilt); ctx.drawImage(s, -d / 2, -d / 2, d, d); ctx.restore();
      }
      ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
      for (const m of S.marbles) {
        if (m.done || m.y < top || m.y > bot) continue;
        const fs = m.r * 1.05, nm = m.name.length > 6 ? m.name.slice(0, 5) + '…' : m.name;
        ctx.font = fs + 'px Jua, sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.strokeText(nm, m.x, m.y + m.r * .75);
        ctx.fillStyle = '#4f4257'; ctx.fillText(nm, m.x, m.y + m.r * .75);
      }
      ctx.textBaseline = 'alphabetic';
      for (let i = rings.length - 1; i >= 0; i--) {
        const p = rings[i]; p.t += dt; if (p.t > .5) { rings.splice(i, 1); continue; }
        ctx.globalAlpha = 1 - p.t / .5; ctx.beginPath(); ctx.arc(p.x, p.y, 14 + p.t * 70, 0, 7); ctx.lineWidth = 4; ctx.strokeStyle = p.c; ctx.stroke(); ctx.globalAlpha = 1;
      }
      for (let i = pops.length - 1; i >= 0; i--) {
        const p = pops[i]; p.t += dt; if (p.t > .6) { pops.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * dt;
        ctx.globalAlpha = 1 - p.t / .6; ctx.beginPath(); ctx.arc(p.x, p.y, 3, 0, 7); ctx.fillStyle = p.c; ctx.fill(); ctx.globalAlpha = 1;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);                      // 화면에 붙어 있는 것
      if (!S.marbles.length) { ctx.font = '20px Jua, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#8d7f95'; ctx.fillText('이름을 적으면 구슬이 생겨요', cw / 2, ch * .3); }
      if (mode !== 'ready' && viewH < WORLD_H) {                    // 작은 지도
        const mx = cw - 9, my = 10, mh = ch - 20;
        ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fillRect(mx - 4, my, 8, mh);
        ctx.fillStyle = 'rgba(255,127,163,.25)'; ctx.fillRect(mx - 4, my + camY / WORLD_H * mh, 8, viewH / WORLD_H * mh);
        for (const w of C.warps) { ctx.fillStyle = WARPC[w.kind][0]; ctx.fillRect(mx - 4, my + w.y / WORLD_H * mh - 1, 8, 2); }
        ctx.fillStyle = '#e9608a';
        for (const m of S.marbles) { if (m.done) continue; ctx.beginPath(); ctx.arc(mx, my + m.y / WORLD_H * mh, 1.8, 0, 7); ctx.fill(); }
      }
      for (let i = confetti.length - 1; i >= 0; i--) {
        const p = confetti[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.a += dt * 5;
        if (p.y > ch + 20) { confetti.splice(i, 1); continue; }
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
      }
    }
    function frame(now) {
      if (dead) return;
      const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; clock += dt;
      if (mode === 'running') { acc += dt * speed; let n = 0; while (acc >= H && n < 16) { step(S); acc -= H; n++; } flush(); }
      if (ctx) draw(dt);
      raf = root.requestAnimationFrame(frame);
    }
    resize();
    if (root.requestAnimationFrame) raf = root.requestAnimationFrame(frame);
    let ro = null;
    if (root.ResizeObserver) { ro = new root.ResizeObserver(resize); ro.observe(view); } else if (root.addEventListener) root.addEventListener('resize', resize);
    return {
      setNames, start, finishNow, resize,
      setSpeed: (n) => { speed = n; },
      mode: () => mode, order: () => S.order.slice(), count: () => S.marbles.length, arrived: () => S.order.length,
      destroy: () => { dead = true; if (raf && root.cancelAnimationFrame) root.cancelAnimationFrame(raf); if (ro) ro.disconnect(); else if (root.removeEventListener) root.removeEventListener('resize', resize); }
    };
  }

  const API = { W, WORLD_H, FIN_Y, H, buildCourse, layoutMarbles, step, parseNames, newState, runToEnd, createGame, iconOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.ROULETTE = API;
})(typeof window !== 'undefined' ? window : globalThis);
