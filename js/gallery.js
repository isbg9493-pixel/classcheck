/**
 * 🖼️ 작품 전시판 (2026-12-17) — 교사·학생 공용 `window.GAL`
 *
 * 증빙 보드(proof)에 학생이 사진을 내면, 그 보드의 전시판에 '○○의 작품' 이름표 + 사진 카드가 저절로 붙는다.
 * 넓은 판(화이트보드처럼)에 번호순 격자로 깔리고, 선생님은 카드를 끌어 자리를 바꾼다(galpos 에 저장).
 * 선생님이 [학생에게 공개]를 켜면(boards/{bid}/gal) 학생도 전시판을 보고 ❤️ 하트와 💬 댓글을 단다.
 *
 * 데이터
 *   proofThumb/{bid}/{sid}  {at, p1..p5: 'data:image/jpeg…'(긴 변 360px, 6만 자 이하)}  작은 사진 — 전시판은 이것만 받는다(버벅이지 않게).
 *                           학생이 증빙을 낼 때 자기 기기가 만들고, 예전 증빙은 선생님 전시판이 열릴 때 원본에서 만들어 채운다.
 *   galpos/{bid}/{sid}      'x,y'  카드 자리 — 누구나 읽기, 교사만 쓰기 (없으면 번호순 격자)
 *   gheart/{bid}/{주인}/{누른 학생}  true  — 공개 중에 학생이 자기 이름으로만, 자기 작품엔 못 누름
 *   gcmt/{bid}/{주인}/{cid}  {s: sid|'t', t(≤100), at, hid?}  — 공개 중에 학생은 자기 이름으로 새 댓글만(고치기·지우기 못 함), hid·지우기는 교사
 * 원본 사진(proofImg)은 카드를 눌러 크게 볼 때 그 한 장만 받는다. 공개 중에는 학생도 남의 원본을 읽을 수 있다(규칙).
 *
 * GAL.open({ role:'t'|'s', bid, title, FB, me(학생 sid), students()→[{sid,no,name}], proofs()?→{sid:{at,img}}, isOpen()→bool, toggle?(on) })
 * GAL.thumbsOf(pics, at) → Promise<{at,p1..}|null>  (사진 목록 → 작은 사진 묶음, 캔버스가 없으면 null)
 */
(function (root) {
  'use strict';
  const CW = 280, CH = 318, GAP = 26, PAD = 30;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad2 = (n) => (n < 10 ? '0' : '') + n;
  const list = (v) => (!v ? [] : typeof v === 'string' ? [v] : ['p1', 'p2', 'p3', 'p4', 'p5'].map((k) => v[k]).filter((x) => typeof x === 'string' && x));
  const say = (m) => (root.toast ? root.toast(m) : null);

  /* ---------- 작은 사진 만들기 (캔버스) ---------- */
  function makeThumb(src, max, q) {
    return new Promise((res) => {
      try {
        if (/jsdom/i.test(navigator.userAgent || '')) return res(null);   // 시험 환경(캔버스 없음)
        const c = document.createElement('canvas'), g = c.getContext && c.getContext('2d');
        if (!g) return res(null);
        const im = new Image(); let done = false;
        const fin = (v) => { if (!done) { done = true; res(v); } };
        im.onload = () => {
          const s = Math.min(1, (max || 360) / Math.max(im.width || 1, im.height || 1));
          c.width = Math.max(1, Math.round(im.width * s)); c.height = Math.max(1, Math.round(im.height * s));
          g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
          try { fin(c.toDataURL('image/jpeg', q || 0.7)); } catch (e) { fin(null); }
        };
        im.onerror = () => fin(null);
        setTimeout(() => fin(null), 6000);
        im.src = src;
      } catch (e) { res(null); }
    });
  }
  async function thumbsOf(pics, at) {
    const out = { at: at || Date.now() }; let n = 0;
    const L = list(pics);
    for (let i = 0; i < L.length; i++) {
      let t = await makeThumb(L[i], 340, 0.62);
      if (t && t.length > 60000) t = await makeThumb(L[i], 260, 0.6);
      if (t && t.length <= 60000) { out['p' + (i + 1)] = t; n++; }
    }
    return n ? out : null;
  }

  /* ---------- 모양 ---------- */
  let cssDone = false;
  function addCss() {
    if (cssDone) return; cssDone = true;
    const s = document.createElement('style');
    s.textContent = [
      '#gal{position:fixed;inset:0;z-index:1400;background:#eef1ea;display:flex;flex-direction:column;font-family:inherit;color:#1d2a36}',
      '#gal .g-top{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;padding:10px 14px;background:#1d2a36;color:#fff;padding-top:max(10px,env(safe-area-inset-top))}',
      '#gal .g-top h2{margin:0;font-size:20px;flex:1 1 220px;line-height:1.3}',
      '#gal .g-top h2 small{font-size:14px;font-weight:400;opacity:.8;margin-left:6px}',
      '#gal .g-top button{font:inherit;font-size:15px;font-weight:700;border:0;border-radius:999px;padding:8px 14px;cursor:pointer;background:#fff;color:#1d2a36;box-shadow:0 3px 0 #8a96a3}',
      '#gal .g-top button:active{transform:translateY(2px);box-shadow:0 1px 0 #8a96a3}',
      '#gal .g-top .g-pub{background:#e8b93a}#gal .g-top .g-pub.on{background:#2f8a4b;color:#fff}',
      '#gal .g-top .g-x{background:#b5352b;color:#fff;box-shadow:0 3px 0 #6e1d16}',
      '#gal .g-zoom{display:flex;gap:4px}#gal .g-zoom button{padding:8px 12px}',
      '#gal .g-note{padding:6px 16px;font-size:14px;background:#fbf5df;color:#5b4a12}',
      '#gal .g-view{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;position:relative}',
      '#gal .g-wall{position:relative;transform-origin:0 0;background-image:radial-gradient(#c9d2c8 1.2px,transparent 1.2px);background-size:24px 24px}',
      '#gal .g-empty{padding:60px 20px;text-align:center;color:#51606b;font-size:18px}',
      '#gal .g-card{position:absolute;width:' + CW + 'px;height:' + CH + 'px;background:#fffef9;border:1px solid #c9d2c8;border-radius:10px;box-shadow:0 6px 16px rgba(29,42,54,.14);display:flex;flex-direction:column;overflow:hidden}',
      '#gal.t .g-card{touch-action:none;cursor:grab}#gal.t .g-card.drag{cursor:grabbing;box-shadow:0 14px 30px rgba(29,42,54,.3);z-index:5}',
      '#gal .g-tag{padding:9px 12px 7px;font-size:17px;font-weight:700;border-bottom:3px solid #e8b93a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '#gal .g-tag b{display:inline-grid;place-items:center;min-width:28px;height:24px;border-radius:12px;background:#27507f;color:#fff;font-size:13px;margin-right:6px;padding:0 6px}',
      '#gal .g-tag span{font-weight:400;color:#51606b;font-size:15px}',
      '#gal .g-pics{flex:1;display:grid;gap:4px;padding:6px;min-height:0;background:#fff}',
      '#gal .g-pics.n2{grid-template-columns:1fr 1fr}',
      '#gal .g-pics img{width:100%;height:100%;object-fit:contain;display:block;min-height:0;background:#f4f5f1;border-radius:4px;pointer-events:none}',
      '#gal .g-pics .wait{display:grid;place-items:center;color:#8a96a3;font-size:14px}',
      '#gal .g-more{position:absolute;right:12px;bottom:56px;background:#1d2a36cc;color:#fff;font-size:13px;border-radius:999px;padding:2px 8px}',
      '#gal .g-foot{display:flex;gap:6px;padding:7px 8px;border-top:1px solid #e3e7e0}',
      '#gal .g-foot button{font:inherit;font-size:15px;font-weight:700;border:2px solid #c9d2c8;background:#fff;border-radius:999px;padding:4px 11px;cursor:pointer;box-shadow:0 2px 0 #c9d2c8;touch-action:manipulation}',
      '#gal .g-foot button:active{transform:translateY(2px);box-shadow:none}',
      '#gal .g-foot .g-h.on{background:#fde4e1;border-color:#e0786c;color:#b5352b}',
      "#gal .g-card.t-heart::after{content:'🍎 선생님 ❤️';position:absolute;top:6px;right:6px;background:#fff;border:2px solid #e0786c;border-radius:999px;padding:2px 8px;font-size:12px;font-weight:800;color:#b5352b;box-shadow:0 2px 6px rgba(0,0,0,.12)}",
      '#gal .g-foot .g-big{margin-left:auto}',
      '#gal .g-foot .new{color:#b5352b}',
      '#gal .g-card.hid{opacity:.45;border-style:dashed}#gal .g-card.hid .g-tag::after{content:" 🙈 숨김";color:#b5352b;font-size:13px}',
      '#gal .g-ed{display:flex;flex-wrap:wrap;gap:6px;padding:10px;border:2px dashed #c9d2c8;border-radius:10px;background:#fff}',
      '#gal .g-ed b{width:100%;font-size:14px}',
      '#gal .g-ed button,#gal .g-ed label{font:inherit;font-size:14px;font-weight:700;border:2px solid #c9d2c8;background:#fff;border-radius:999px;padding:5px 11px;cursor:pointer;box-shadow:0 2px 0 #c9d2c8}',
      '#gal .g-ed .dng{border-color:#e0786c;color:#b5352b}',
      '#gal .g-im{position:relative}#gal .g-im .g-ix{position:absolute;top:8px;right:8px;font:inherit;font-weight:700;background:#b5352b;color:#fff;border:0;border-radius:999px;padding:6px 12px;cursor:pointer;box-shadow:0 3px 0 #6e1d16}',
      '#gal .g-pop{position:fixed;inset:0;z-index:1450;background:rgba(29,42,54,.7);display:flex;align-items:center;justify-content:center;padding:12px}',
      '#gal .g-box{background:#fffef9;border-radius:12px;width:min(980px,100%);max-height:calc(100dvh - 24px);overflow:auto;display:grid;grid-template-columns:minmax(0,1.5fr) minmax(260px,1fr);gap:0}',
      '#gal .g-box .g-imgs{background:#f4f5f1;padding:10px;display:flex;flex-direction:column;gap:8px}',
      '#gal .g-box .g-imgs img{width:100%;max-height:calc(100dvh - 60px);object-fit:contain;background:#fff;border-radius:6px}',
      '#gal .g-side{padding:16px;display:flex;flex-direction:column;gap:10px;min-height:0}',
      '#gal .g-side h3{margin:0;font-size:22px}',
      '#gal .g-side .g-close{align-self:flex-end;font:inherit;font-weight:700;background:#1d2a36;color:#fff;border:0;border-radius:999px;padding:7px 14px;cursor:pointer}',
      '#gal .g-cl{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;max-height:44vh;overflow:auto}',
      '#gal .g-cl li{background:#fff;border:1px solid #e3e7e0;border-radius:8px;padding:8px 10px;font-size:15px}',
      '#gal .g-cl li b{margin-right:6px}#gal .g-cl li.t b{color:#27507f}#gal .g-cl li.hid{color:#8a96a3;font-style:italic}',
      '#gal .g-cl li .g-act{display:flex;gap:6px;margin-top:4px}#gal .g-cl li .g-act button{font:inherit;font-size:13px;border:1px solid #c9d2c8;background:#fff;border-radius:999px;padding:2px 9px;cursor:pointer}',
      '#gal .g-form{display:flex;gap:6px}#gal .g-form input{flex:1;min-width:0;font:inherit;font-size:16px;padding:9px 11px;border:2px solid #27507f;border-radius:8px}',
      '#gal .g-form button{font:inherit;font-weight:700;background:#27507f;color:#fff;border:0;border-radius:999px;padding:8px 16px;cursor:pointer;box-shadow:0 3px 0 #173556}',
      '#gal .g-small{font-size:13px;color:#51606b;margin:0}',
      '#gal .g-who{font-size:14px;color:#51606b;margin:0}',
      '@media (max-width:700px){#gal .g-box{grid-template-columns:1fr}}',
      '@media (prefers-reduced-motion:reduce){#gal *{transition:none!important;animation:none!important}}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ---------- 전시판 열기 ---------- */
  function open(o) {
    addCss();
    const old = document.getElementById('gal'); if (old && old._close) old._close();
    const FB = o.FB, bid = o.bid, T = o.role === 't';
    const S = { thumbs: {}, pos: {}, hearts: {}, cmts: {}, hide: {}, scale: 1, fitDone: false, denied: false, busy: {} };
    const ME = T ? 't' : o.me;   // ❤️ 선생님 하트(2026-12-18)는 gheart/{보드}/{주인}/t — 규칙은 원래 선생님 쓰기를 허락
    const el = document.createElement('div'); el.id = 'gal'; el.className = T ? 't' : 's';
    el.innerHTML = '<div class="g-top"><h2>🖼️ ' + esc(o.title || '') + ' 작품 전시판<small id="gCnt"></small></h2>' +
      (T ? '<button type="button" class="g-pub" id="gPub"></button><button type="button" id="gReset">🔀 번호순으로 다시 깔기</button>' : '') +
      '<span class="g-zoom"><button type="button" id="gOut" aria-label="작게">－</button><button type="button" id="gFit">맞춤</button><button type="button" id="gIn" aria-label="크게">＋</button></span>' +
      '<button type="button" class="g-x" id="gX">✕ 닫기</button></div>' +
      '<p class="g-note" id="gNote">' + (T ? '카드를 끌어 자리를 바꿔요. ❤️·💬 수가 보이고, 카드를 누르면 크게·댓글 관리.' : '👆 ❤️를 눌러 응원하고, 💬를 눌러 댓글을 남겨요. 댓글은 고치거나 지울 수 없고 선생님도 모두 볼 수 있어요.') + '</p>' +
      '<div class="g-view" id="gView"><div class="g-wall" id="gWall"></div></div>';
    document.body.appendChild(el);
    const $ = (id) => el.querySelector('#' + id);
    const view = $('gView'), wall = $('gWall');
    const offs = [];
    const lost = () => { if (S.denied) return; S.denied = true; $('gNote').textContent = T ? '⚠️ 보안 규칙을 새로 게시해야 전시판이 모두 동작해요. (설정 → 🔐 규칙 복사)' : '선생님이 아직 전시판을 열지 않았어요.'; };
    const listen = (p, cb) => { const off = FB.on(p, cb, lost); if (typeof off === 'function') offs.push(off); };

    const studs = () => { const m = {}; (o.students() || []).forEach((s) => { m[s.sid] = s; }); return m; };
    const shown = () => { const m = studs(); return Object.keys(S.thumbs).filter((sid) => m[sid] && list(S.thumbs[sid]).length && (T || S.hide[sid] !== true)).sort((a, b) => m[a].no - m[b].no); };
    const cols = (n) => (n <= 4 ? Math.max(n, 1) : n <= 9 ? 3 : n <= 16 ? 4 : n <= 25 ? 5 : 6);
    function xyOf(sid, i, n) {
      const p = typeof S.pos[sid] === 'string' ? S.pos[sid].split(',').map(Number) : null;
      if (p && p.length === 2 && p.every((v) => isFinite(v))) return { x: p[0], y: p[1] };
      const c = cols(n); return { x: PAD + (i % c) * (CW + GAP), y: PAD + Math.floor(i / c) * (CH + GAP) };
    }
    const cards = {};   // sid → {el, sig}
    function cardHtml(sid, s) {
      return '<div class="g-tag"><b>' + pad2(s.no) + '</b>' + esc(s.name) + '<span>의 작품</span></div><div class="g-pics"></div>' +
        '<div class="g-foot"><button type="button" class="g-h" aria-label="하트">❤️ <i>0</i></button><button type="button" class="g-c" aria-label="댓글">💬 <i>0</i></button><button type="button" class="g-big">🔍 크게</button></div>';
    }
    function paintCard(sid, s, i, n) {
      let c = cards[sid];
      if (!c) {
        const d = document.createElement('div'); d.className = 'g-card'; d.dataset.s = sid; d.innerHTML = cardHtml(sid, s);
        wall.appendChild(d); c = cards[sid] = { el: d, sig: '' };
        bindCard(d, sid);
      }
      const p = xyOf(sid, i, n);
      if (!c.el.classList.contains('drag')) { c.el.style.left = p.x + 'px'; c.el.style.top = p.y + 'px'; }
      const th = S.thumbs[sid] || {}, L = list(th), sig = (th.at || '') + ':' + L.length;
      if (c.sig !== sig) {
        c.sig = sig;
        const box = c.el.querySelector('.g-pics'); box.className = 'g-pics' + (L.length > 1 ? ' n2' : '');
        box.innerHTML = L.slice(0, 2).map((u) => '<img alt="" decoding="async" src="' + u + '">').join('');
        const old = c.el.querySelector('.g-more'); if (old) old.remove();
        if (L.length > 2) { const m = document.createElement('span'); m.className = 'g-more'; m.textContent = '+' + (L.length - 2); c.el.appendChild(m); }
      }
      const H = S.hearts[sid] || {}, hn = Object.keys(H).filter((k) => H[k] === true).length;
      const hb = c.el.querySelector('.g-h'); hb.querySelector('i').textContent = hn; hb.classList.toggle('on', H[ME] === true); c.el.classList.toggle('t-heart', H.t === true);
      if (!T && sid === o.me) { hb.disabled = true; hb.title = '내 작품에는 하트를 못 눌러요'; }
      const C = S.cmts[sid] || {}; c.el.querySelector('.g-c i').textContent = Object.keys(C).length;
      c.el.classList.toggle('hid', T && S.hide[sid] === true);
    }
    function paint() {
      const ids = shown(), m = studs(), n = ids.length;
      Object.keys(cards).forEach((sid) => { if (ids.indexOf(sid) < 0) { cards[sid].el.remove(); delete cards[sid]; } });
      const em = wall.querySelector('.g-empty');
      if (!n) { if (!em) wall.insertAdjacentHTML('afterbegin', '<div class="g-empty">아직 사진으로 낸 작품이 없어요. 내면 여기에 저절로 붙어요.</div>'); }
      else if (em) em.remove();
      let W = 0, H = 0;
      ids.forEach((sid, i) => { paintCard(sid, m[sid], i, n); const p = xyOf(sid, i, n); W = Math.max(W, p.x + CW + PAD); H = Math.max(H, p.y + CH + PAD); });
      S.W = Math.max(W, 600); S.H = Math.max(H, 400);
      wall.style.width = S.W + 'px'; wall.style.height = S.H + 'px';
      $('gCnt').textContent = n + '명 · ❤️ ' + Object.values(S.hearts).reduce((a, h) => a + Object.keys(h || {}).length, 0) + ' · 💬 ' + Object.values(S.cmts).reduce((a, c) => a + Object.keys(c || {}).length, 0);
      if (T) { const on = !!o.isOpen(); const b = $('gPub'); b.classList.toggle('on', on); b.textContent = on ? '👀 학생에게 공개 중 (눌러서 끄기)' : '🔒 학생에게 공개하기'; }
      if (!S.userZoom && n) { S.fitDone = true; fit(); } else applyScale();   // 사람이 크기를 바꾸기 전까지는 늘 화면 폭에 맞춤
      if (S.pop) S.pop.refresh();
    }
    function applyScale() {
      wall.style.transform = 'scale(' + S.scale + ')';
      // 크기를 줄여도 스크롤 범위가 맞게, 바깥 상자 크기를 따로 잡는다
      wall.parentNode.style.setProperty('--w', S.W * S.scale + 'px');
      wall.style.marginRight = (S.W * S.scale - S.W) + 'px'; wall.style.marginBottom = (S.H * S.scale - S.H) + 'px';
    }
    function fit() { const w = view.clientWidth || 1000; S.scale = Math.max(0.3, Math.min(1.2, (w - 10) / (S.W || 1000))); applyScale(); }
    $('gFit').onclick = () => { S.userZoom = false; fit(); };
    $('gIn').onclick = () => { S.userZoom = true; S.scale = Math.min(2, S.scale * 1.2); applyScale(); };
    $('gOut').onclick = () => { S.userZoom = true; S.scale = Math.max(0.25, S.scale / 1.2); applyScale(); };
    if (T) {
      $('gPub').onclick = async () => { const on = !o.isOpen(); try { await o.toggle(on); say(on ? '👀 학생들이 전시판을 볼 수 있어요. 하트·댓글도 받아요.' : '🔒 학생 공개를 껐어요.'); } catch (e) { say('바꾸지 못했어요: ' + (e.message || e)); } setTimeout(paint, 50); };
      $('gReset').onclick = async () => { if (root.ask && !(await root.ask('카드를 모두 번호순 자리로 되돌릴까요?', '되돌리기'))) return; FB.set('galpos/' + bid, null).catch(lost); };
    }

    /* 카드: 하트·댓글·크게 보기, 선생님은 끌어 옮기기 */
    function bindCard(d, sid) {
      d.querySelector('.g-h').onclick = (e) => { e.stopPropagation(); heart(sid); };
      d.querySelector('.g-c').onclick = (e) => { e.stopPropagation(); openPop(sid, true); };
      d.querySelector('.g-big').onclick = (e) => { e.stopPropagation(); openPop(sid); };
      if (!T) { d.onclick = () => openPop(sid); return; }
      let st = null;
      d.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button') || (e.button != null && e.button !== 0)) return;
        st = { x: e.clientX, y: e.clientY, l: parseFloat(d.style.left) || 0, t: parseFloat(d.style.top) || 0, moved: false };
        try { d.setPointerCapture(e.pointerId); } catch (er) { }
      });
      d.addEventListener('pointermove', (e) => {
        if (!st) return; const dx = (e.clientX - st.x) / S.scale, dy = (e.clientY - st.y) / S.scale;
        if (!st.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
        st.moved = true; d.classList.add('drag');
        d.style.left = Math.max(0, Math.round(st.l + dx)) + 'px'; d.style.top = Math.max(0, Math.round(st.t + dy)) + 'px';
      });
      const end = () => {
        if (!st) return; const moved = st.moved; st = null; d.classList.remove('drag');
        if (!moved) return openPop(sid);
        const v = Math.round(parseFloat(d.style.left)) + ',' + Math.round(parseFloat(d.style.top));
        S.pos[sid] = v; FB.set('galpos/' + bid + '/' + sid, v).catch(lost); paint();
      };
      d.addEventListener('pointerup', end); d.addEventListener('pointercancel', () => { st = null; d.classList.remove('drag'); });
    }
    function heart(sid) {
      if (!T && sid === o.me) return say('내 작품에는 하트를 못 눌러요. 친구 작품을 응원해요!');
      const on = (S.hearts[sid] || {})[ME] === true;
      FB.set('gheart/' + bid + '/' + sid + '/' + ME, on ? null : true).then(() => { if (!on && root.SFX && root.SFX.pop) root.SFX.pop(); }, () => say('지금은 하트를 누를 수 없어요.'));
    }

    /* 크게 보기 + 댓글 */
    function openPop(sid, focusCmt) {
      const m = studs(), s = m[sid]; if (!s) return;
      if (S.pop) S.pop.close();
      const p = document.createElement('div'); p.className = 'g-pop';
      p.innerHTML = '<div class="g-box" role="dialog" aria-modal="true"><div class="g-imgs" id="gpImgs"></div><div class="g-side">' +
        '<button type="button" class="g-close">✕ 닫기</button><h3>' + pad2(s.no) + ' ' + esc(s.name) + '의 작품</h3>' +
        '<div id="gpHeart"></div>' +
        (T ? '<div class="g-ed"><b>🛠 선생님 고치기</b><label>📷 사진 더하기<input type="file" id="gpAdd" accept="image/*" multiple hidden></label><button type="button" id="gpHide"></button><button type="button" class="dng" id="gpDel">🗑 작품 지우기</button><p class="g-small" style="width:100%">사진의 ✕ 로 한 장씩 뺄 수 있어요. 체크(완료)는 그대로예요.</p></div>' : '') +
        '<ul class="g-cl" id="gpCl"></ul>' +
        '<div class="g-form"><input id="gpIn" maxlength="100" placeholder="' + (T ? '선생님 댓글' : '따뜻한 말 한마디 (100자까지)') + '" autocomplete="off"><button type="button" id="gpSend">💬 남기기</button></div>' +
        (T ? '' : '<p class="g-small">댓글은 고치거나 지울 수 없어요. 선생님도 모두 볼 수 있어요.</p>') + '</div></div>';
      el.appendChild(p);
      const q = (id) => p.querySelector('#' + id);
      const close = () => { p.remove(); S.pop = null; };
      p.querySelector('.g-close').onclick = close;
      p.onclick = (e) => { if (e.target === p) close(); };
      // 사진: 먼저 작은 사진, 원본이 오면 바꿈
      // full = 원본을 받았는지 (선생님 ✕ 는 원본을 받은 뒤에만 — 작은 사진으로 원본을 덮지 않게)
      let full = null;
      const showImgs = (L, isFull) => {
        q('gpImgs').innerHTML = L.length ? L.map((u, i) => '<div class="g-im"><img alt="' + esc(s.name) + ' 작품 ' + (i + 1) + '" src="' + u + '">' +
          (T && isFull ? '<button type="button" class="g-ix" data-ix="' + i + '">✕ 이 사진 빼기</button>' : '') + '</div>').join('') : '<p class="g-small">사진이 없어요.</p>';
        p.querySelectorAll('[data-ix]').forEach((b) => { b.onclick = () => dropPic(+b.dataset.ix); });
      };
      const loadFull = () => FB.get('proofImg/' + bid + '/' + sid).then((v) => { full = list(v); if (p.isConnected && full.length) showImgs(full, true); return full; }, () => null);
      showImgs(list(S.thumbs[sid])); loadFull();
      /* 선생님: 사진 빼기·더하기 → 원본·작은 사진·증빙 정보를 한 번에 고친다 (작품 시각 at 도 새로 — 학생 기기의 옛 사진 기억을 비움) */
      async function savePics(pics, thumbs) {
        if (!pics.length) return delWork(true);
        const at = FB.now ? FB.now() : Date.now(), P = {}, TH = { at };
        pics.forEach((u, i) => { P['p' + (i + 1)] = u; if (thumbs[i]) TH['p' + (i + 1)] = thumbs[i]; });
        const up = { ['proofImg/' + bid + '/' + sid]: P, ['proofs/' + bid + '/' + sid + '/n']: pics.length, ['proofs/' + bid + '/' + sid + '/img']: true, ['proofs/' + bid + '/' + sid + '/at']: at, ['proofThumb/' + bid + '/' + sid]: TH };
        try { await FB.update('', up); full = pics; showImgs(pics, true); say('고쳤어요.'); } catch (e) { say('고치지 못했어요: ' + (e.code || e.message || e)); }
      }
      async function dropPic(i) {
        if (!full) return;
        if (full.length === 1) return delWork();
        if (root.ask && !(await root.ask(s.name + ' 학생 작품의 ' + (i + 1) + '번째 사진을 뺄까요?', '빼기', true))) return;
        const th = list(S.thumbs[sid]), pics = full.slice(), thumbs = th.length === full.length ? th.slice() : [];
        pics.splice(i, 1); if (thumbs.length) thumbs.splice(i, 1);
        savePics(pics, thumbs.length === pics.length ? thumbs : await Promise.all(pics.map((u) => makeThumb(u, 340, 0.62))));
      }
      async function delWork(noAsk) {
        if (!noAsk && root.ask && !(await root.ask(s.name + ' 학생의 작품(사진·링크·한마디)과 하트·댓글을 모두 지울까요?\n체크(완료)는 그대로예요. 되돌릴 수 없어요.', '지우기', true))) return;
        try {
          await FB.update('', { ['proofs/' + bid + '/' + sid]: null, ['proofImg/' + bid + '/' + sid]: null, ['proofThumb/' + bid + '/' + sid]: null, ['gheart/' + bid + '/' + sid]: null, ['gcmt/' + bid + '/' + sid]: null, ['galpos/' + bid + '/' + sid]: null, ['galhide/' + bid + '/' + sid]: null });
          say('작품을 지웠어요.'); close();
        } catch (e) { say('지우지 못했어요: ' + (e.code || e.message || e)); }
      }
      if (T) {
        q('gpAdd').onchange = async (e) => {
          const files = Array.from(e.target.files || []); e.target.value = '';
          if (!files.length) return;
          const cur = full || await loadFull() || [], room = 5 - cur.length;
          if (room <= 0) return say('사진은 5장까지예요. 먼저 ✕ 로 빼 주세요.');
          const add = [];
          for (const f of files.slice(0, room)) { try { add.push(root.shrinkImage ? await root.shrinkImage(f) : null); } catch (er) { say(er.message || '사진을 못 읽었어요'); } }
          const pics = cur.concat(add.filter(Boolean)); if (pics.length === cur.length) return;
          const th = list(S.thumbs[sid]), thumbs = (th.length === cur.length ? th : await Promise.all(cur.map((u) => makeThumb(u, 340, 0.62)))).concat(await Promise.all(add.filter(Boolean).map((u) => makeThumb(u, 340, 0.62))));
          savePics(pics, thumbs);
        };
        q('gpHide').onclick = () => FB.set('galhide/' + bid + '/' + sid, S.hide[sid] === true ? null : true).then(() => say(S.hide[sid] === true ? '🙈 학생 전시판에서 숨겼어요.' : '👀 다시 보이게 했어요.'), () => say('규칙을 새로 게시해 주세요.'));
        q('gpDel').onclick = () => delWork();
      }
      function refresh() {
        const H = S.hearts[sid] || {}, hs = Object.keys(H).filter((k) => H[k] === true);
        q('gpHeart').innerHTML = T ? '<button type="button" class="g-h' + (H.t ? ' on' : '') + '" id="gpH" style="font:inherit;font-weight:700;border:2px solid #e0786c;background:' + (H.t ? '#ffe3df' : '#fff') + ';border-radius:12px;padding:8px 14px;cursor:pointer">' + (H.t ? '❤️ 선생님 하트 취소' : '🤍 선생님 하트 주기') + '</button><p class="g-who">❤️ ' + hs.length + (hs.length ? ' · ' + hs.map((x) => x === 't' ? '🍎 선생님' : esc((m[x] || {}).name || x)).join(', ') : '') + '</p>'
          : (sid === o.me ? '<p class="g-who">❤️ ' + hs.length + '명이 응원했어요' + (H.t ? ' · 🍎 선생님도!' : '') + '</p>' : '<button type="button" class="g-h' + (H[o.me] ? ' on' : '') + '" id="gpH" style="font:inherit;font-weight:700;border:2px solid #e0786c;background:' + (H[o.me] ? '#fde4e1' : '#fff') + ';border-radius:999px;padding:6px 14px;cursor:pointer">❤️ ' + (H[o.me] ? '응원했어요' : '👆 응원하기') + ' · ' + hs.length + '</button>');
        if (q('gpH')) q('gpH').onclick = () => heart(sid);
        if (T) q('gpHide').textContent = S.hide[sid] === true ? '👀 다시 보이기' : '🙈 학생 전시판에서 숨기기';
        if (!S.thumbs[sid] && !list(full || []).length) { close(); return; }
        const C = S.cmts[sid] || {}, ids = Object.keys(C).sort((a, b) => (C[a].at || 0) - (C[b].at || 0));
        q('gpCl').innerHTML = ids.length ? ids.map((cid) => {
          const c = C[cid] || {}, who = c.s === 't' ? '선생님' : ((m[c.s] || {}).name || '친구');
          const body = c.hid ? (T ? '<s>' + esc(c.t) + '</s> (가림)' : '선생님이 가린 댓글이에요') : esc(c.t);
          return '<li class="' + (c.s === 't' ? 't' : '') + (c.hid && !T ? ' hid' : '') + '"><b>' + esc(who) + '</b>' + body +
            (T ? '<div class="g-act"><button type="button" data-hide="' + cid + '">' + (c.hid ? '다시 보이기' : '가리기') + '</button><button type="button" data-del="' + cid + '">🗑 지우기</button></div>' : '') + '</li>';
        }).join('') : '<li class="hid">아직 댓글이 없어요.</li>';
        p.querySelectorAll('[data-hide]').forEach((b) => { b.onclick = () => { const c = C[b.dataset.hide]; FB.set('gcmt/' + bid + '/' + sid + '/' + b.dataset.hide + '/hid', c.hid ? null : true).catch(lost); }; });
        p.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => { if (root.ask && !(await root.ask('이 댓글을 지울까요?', '지우기', true))) return; FB.set('gcmt/' + bid + '/' + sid + '/' + b.dataset.del, null).catch(lost); }; });
        const cl = q('gpCl'); cl.scrollTop = cl.scrollHeight;
      }
      const send = () => {
        const t = q('gpIn').value.trim().slice(0, 100); if (!t) return;
        const cid = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        q('gpSend').disabled = true;
        FB.set('gcmt/' + bid + '/' + sid + '/' + cid, { s: T ? 't' : o.me, t, at: FB.now ? FB.now() : Date.now() })
          .then(() => { q('gpIn').value = ''; }, () => say(T ? '댓글을 남기지 못했어요. 규칙 게시를 확인해 주세요.' : '지금은 댓글을 남길 수 없어요.'))
          .finally(() => { q('gpSend').disabled = false; });
      };
      q('gpSend').onclick = send;
      q('gpIn').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) send(); };
      S.pop = { close, refresh }; refresh();
      if (focusCmt) setTimeout(() => { try { q('gpIn').focus(); } catch (e) { } }, 50);
    }

    /* 선생님: 작은 사진이 없거나 옛것이면 원본으로 만들어 채운다(한 명씩 차례로) */
    let filling = false;
    async function backfill() {
      if (!T || filling || !o.proofs) return; filling = true;
      try {
        const P = o.proofs() || {};
        for (const sid of Object.keys(P)) {
          const pf = P[sid]; if (!pf || !pf.img || !el.isConnected) continue;
          const th = S.thumbs[sid]; if (th && th.at === pf.at && list(th).length) continue;
          if (S.busy[sid] === pf.at) continue; S.busy[sid] = pf.at;
          const src = await FB.get('proofImg/' + bid + '/' + sid).catch(() => null);
          const t = await thumbsOf(src, pf.at);
          if (t) await FB.set('proofThumb/' + bid + '/' + sid, t).catch(lost);
        }
      } finally { filling = false; }
    }

    listen('proofThumb/' + bid, (v) => { S.thumbs = v || {}; paint(); backfill(); });
    listen('galpos/' + bid, (v) => { S.pos = v || {}; paint(); });
    listen('gheart/' + bid, (v) => { S.hearts = v || {}; paint(); });
    listen('gcmt/' + bid, (v) => { S.cmts = v || {}; paint(); });
    listen('galhide/' + bid, (v) => { S.hide = v || {}; paint(); });
    // 선생님: 새 증빙이 들어와 작은 사진이 아직 없으면 채운다 (학생 기기가 옛 규칙·옛 화면일 때 대비) — 메모리만 보므로 가볍다
    const bfT = T ? setInterval(backfill, 15000) : null;
    const onR = () => { if (S.fitDone && !S.userZoom) fit(); };
    window.addEventListener('resize', onR);
    const onKey = (e) => { if (e.key === 'Escape') { if (S.pop) S.pop.close(); else close(); } };
    document.addEventListener('keydown', onKey);
    function close() { if (bfT) clearInterval(bfT); offs.forEach((f) => { try { f(); } catch (e) { } }); window.removeEventListener('resize', onR); document.removeEventListener('keydown', onKey); el.remove(); if (o.onClose) o.onClose(); }
    el._close = close; el._paint = paint; el._backfill = backfill;
    $('gX').onclick = close;
    paint();
    return { close, paint, backfill, el };
  }

  root.GAL = { open, thumbsOf, makeThumb };
})(window);
