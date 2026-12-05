/**
 * 우리반 체크보드 — 화면 시뮬레이션 시험 (jsdom + 가짜 Firebase)
 *   준비: npm i jsdom   (커밋하지 말 것)
 *   실행: node tools/sim.test.js
 *
 * 가짜 FB는 진짜 SDK가 거부하는 것(undefined 값, 겹치는 경로, 키에 . # $ [ ] /)을 똑같이 거부하고,
 * 보안 규칙의 핵심(교사만 쓰기 / 학생은 PIN 맞을 때 자기 체크만, 마감 보드 금지)을 흉내 낸다.
 * 교사 화면 1 + 학생 화면 2를 한 DB에 붙여서:
 *   명단 올리기 → 보드 만들기(과제·통신문) → 학생 로그인·체크 → 교사 대리 체크 → 마감 → 모둠 점수 공개
 *   → 자리 자동 배치·저장·바꾸기 → 자리로 모둠 → 다음 달 배치 → 설정 화면 → 백업 까지 돌려 오류 0을 확인한다.
 */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const ROOT = path.join(__dirname, '..');

/* ---------- 가짜 Firebase ---------- */
function makeDB() {
  const db = { data: {}, subs: [], teachers: {}, now: 1765000000000 };
  const parts = (p) => (p ? p.split('/').filter(Boolean) : []);
  const getAt = (p) => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), db.data);
  const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  function setAt(p, v) {
    const ks = parts(p);
    if (!ks.length) { db.data = v || {}; return; }
    let o = db.data;
    for (let i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null || typeof o[ks[i]] !== 'object') o[ks[i]] = {}; o = o[ks[i]]; }
    if (v == null) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = clone(v);
    prune(db.data);
  }
  function prune(o) { if (!o || typeof o !== 'object') return; Object.keys(o).forEach((k) => { prune(o[k]); if (o[k] && typeof o[k] === 'object' && !Object.keys(o[k]).length) delete o[k]; }); }
  function checkVal(v, p) {
    if (v === undefined) throw new Error('undefined 값: ' + p);
    if (v && typeof v === 'object') Object.keys(v).forEach((k) => { if (/[.#$\[\]\/]/.test(k)) throw new Error('잘못된 키 ' + k); checkVal(v[k], p + '/' + k); });
  }
  const overlap = (a, b) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
  function notify() { db.subs.forEach((s) => { const v = JSON.stringify(getAt(s.p)); if (v !== s.last) { s.last = v; s.cb(clone(getAt(s.p))); } }); }

  /* 규칙 흉내 (database.rules.json 핵심). nd = 쓰기가 끝난 뒤 상태 읽기 (규칙의 newData.parent()… 와 같은 뜻) */
  function canWrite(uid, p, v, nd) {
    const k = parts(p), T = db.isTeacher(uid);
    nd = nd || getAt;
    const me = (sid) => { const b = getAt('bind/' + uid) || {}; return b.s === sid && b.p === getAt('pins/' + sid); };
    const open = (bid, sid) => getAt('boards/' + bid) && getAt('boards/' + bid + '/closed') !== true && getAt('roster/' + sid);
    if (k[0] === 'hosts') return k[1] === uid;
    if (k[0] === 'secret') return !getAt('secret/pin') || T;
    if (T) return true;
    if (k[0] === 'pins' && k.length === 2) return getAt(p) == null && v != null && !!getAt('roster/' + k[1]) && getAt('roster/' + k[1] + '/active') !== false && /^\d{4}$/.test(v);
    if (k[0] === 'pinset' && k.length === 2) return getAt(p) == null && v === true && nd('pins/' + k[1]) != null;
    if (k[0] === 'bind' && k.length === 2) return k[1] === uid && (v == null || nd('pins/' + v.s) === v.p);
    if (k[0] === 'checks' && k.length === 3) {
      if (!me(k[2]) || !open(k[1], k[2]) || getAt('boards/' + k[1] + '/daily') === true) return false;
      if (v && Object.keys(v).some((x) => ['d', 'i', 'at', 'by'].indexOf(x) < 0)) return false;
      if (v && v.i && Object.keys(v.i).some((it) => !getAt('boards/' + k[1] + '/items/' + it))) return false;
      return true;
    }
    if (k[0] === 'days' && k.length === 4) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k[2])) return false;
      return me(k[3]) && open(k[1], k[3]) && getAt('boards/' + k[1] + '/daily') === true && (!v || Object.keys(v).every((x) => ['d', 'at', 'by'].indexOf(x) >= 0));
    }
    if (k[0] === 'proofs' && k.length === 3) return me(k[2]) && open(k[1], k[2]) && (!v || Object.keys(v).every((x) => ['at', 'img', 'url', 'memo'].indexOf(x) >= 0));
    if (k[0] === 'proofImg' && k.length === 3) return me(k[2]) && open(k[1], k[2]) && (v == null || (typeof v === 'string' && v.indexOf('data:image/') === 0 && v.length <= 700000));
    return false;
  }
  function canRead(uid, p) {
    const k = parts(p), T = db.isTeacher(uid);
    if (['meta', 'types', 'roster', 'pinset', 'boards', 'months', 'pub'].indexOf(k[0]) >= 0) return true;
    if (k[0] === 'bind' && k[1] === uid) return true;
    const sid = k[0] === 'days' ? k[3] : (['checks', 'proofs', 'proofImg'].indexOf(k[0]) >= 0 ? k[2] : null);
    if (sid && (k[0] === 'days' ? k.length === 4 : k.length === 3)) { const b = getAt('bind/' + uid) || {}; if (b.s === sid && b.p === getAt('pins/' + sid)) return true; }
    return T;
  }
  db.isTeacher = (uid) => getAt('secret/pin') != null && getAt('hosts/' + uid) === getAt('secret/pin');
  const deny = () => Promise.reject(Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' }));

  db.client = (uid) => ({
    uid, fbParam: '', connected: true, offset: 0,
    now: () => ++db.now,
    on(p, cb, onErr) {
      if (!canRead(uid, p)) { setTimeout(() => onErr && onErr(new Error('denied')), 0); return () => {}; }
      const s = { p, cb, last: JSON.stringify(getAt(p)) }; db.subs.push(s);
      setTimeout(() => cb(clone(getAt(p))), 0);
      return () => { db.subs = db.subs.filter((x) => x !== s); };
    },
    get(p) { return canRead(uid, p) ? Promise.resolve(clone(getAt(p))) : deny(); },
    set(p, v) {
      checkVal(v, p);
      if (!canWrite(uid, p, v)) return deny();
      setAt(p, v); notify(); return Promise.resolve();
    },
    update(p, obj) {
      const ks = Object.keys(obj);
      ks.forEach((a, i) => ks.slice(i + 1).forEach((b) => { if (overlap(a, b)) throw new Error('겹치는 경로: ' + a + ' / ' + b); }));
      ks.forEach((k) => checkVal(obj[k], k));
      const before = clone(db.data);
      ks.forEach((k) => setAt((p ? p + '/' : '') + k, obj[k]));
      const after = db.data, nd = (q) => parts(q).reduce((o, x) => (o == null ? undefined : o[x]), after);
      db.data = before;
      for (const k of ks) if (!canWrite(uid, (p ? p + '/' : '') + k, obj[k], nd)) return deny();
      db.data = after; notify(); return Promise.resolve();
    },
    remove(p) { return this.set(p, null); },
    onConnected() {}
  });
  return db;
}

/* ---------- 화면 띄우기 ---------- */
const errors = [];
function page(html, scripts, fb) {
  const dom = new JSDOM(fs.readFileSync(path.join(ROOT, html), 'utf8').replace(/<script[\s\S]*?<\/script>/g, ''), {
    runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://example.github.io/classcheck/' + html
  });
  const w = dom.window;
  w.fbReady = Promise.resolve(fb);
  w.navigator.clipboard = { writeText: () => Promise.resolve() };
  w.print = () => {}; w.open = () => ({ document: { write() {}, close() {} } });
  w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {};
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.addEventListener('error', (e) => errors.push(html + ': ' + e.message));
  const origErr = w.console.error; w.console.error = (...a) => { errors.push(html + ' console.error: ' + a.map(String).join(' ')); };
  scripts.forEach((s) => { try { w.eval(fs.readFileSync(path.join(ROOT, s), 'utf8')); } catch (e) { errors.push(s + ': ' + e.stack); } });
  return w;
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms || 40));
let fails = 0;
const ok = (cond, msg) => { if (cond) console.log('  ✓', msg); else { fails++; console.log('  ✗', msg); } };
/** 확인 창(ask)을 자동으로 '확인' */
async function confirmAsk(w) { await tick(); const b = w.document.querySelector('.modal-bg [data-v="1"]'); if (b) b.click(); await tick(); }
const click = (w, sel) => { const e = typeof sel === 'string' ? w.document.querySelector(sel) : sel; if (!e) throw new Error('없음: ' + sel); e.click(); };

(async () => {
  const db = makeDB();
  const tScripts = ['js/config.js', 'js/common.js', 'js/seating.js', 'js/t-core.js', 'js/t-boards.js', 'js/t-score.js', 'js/t-roster.js', 'js/t-seats.js', 'js/t-settings.js'];
  const tfb = db.client('teacherUID');

  console.log('① 교사: 처음 비밀번호 정하기');
  const tw = page('teacher.html', tScripts, tfb);
  await tick(80);
  ok(!tw.document.getElementById('login').classList.contains('hidden'), '로그인 화면이 보임');
  click(tw, '#sw'); await tick();
  tw.document.getElementById('pw').value = 'abcd1234'; tw.document.getElementById('pw2').value = 'abcd1234';
  tw.document.getElementById('lf').dispatchEvent(new tw.Event('submit', { cancelable: true })); await tick(120);
  ok(db.isTeacher('teacherUID'), '교사로 인정됨');
  ok(!tw.document.getElementById('shell').classList.contains('hidden'), '교사 화면 열림');

  console.log('② 명단 올리기 (모둠 열 포함)');
  tw.T.go('roster'); await tick(60);
  click(tw, '#up'); await tick();
  const names = ['김하늘', '박바다', '이구름', '최별', '정산', '한솔', '오름', '유리', '강물', '서해'];
  const ta = tw.document.getElementById('ta');
  ta.value = '번호\t이름\t성별\t모둠\n' + names.map((n, i) => (i + 1) + '\t' + n + '\t' + (i % 2 ? '여' : '남') + '\t' + (Math.floor(i / 4) + 1)).join('\n') + '\n11\t문하\t남\t3';
  ta.dispatchEvent(new tw.Event('input')); await tick();
  click(tw, '.modal #ok'); await tick(120);
  const r = db.data.roster || {};
  ok(Object.keys(r).length === 11, '11명 반영 (' + Object.keys(r).length + ')');
  ok(!db.data.pins, 'PIN은 자동으로 안 만듦 (학생이 정함)');
  ok(Object.keys(db.data.types || {}).length === 4, '기본 체크 종류 4개 (우유·잔반·과제·통신문)');
  const M = tw.T.M;
  ok(Object.keys(((db.data.months || {})[M] || {}).groups || {}).length === 3, M + ' 모둠 3개');
  ok(tw.document.querySelectorAll('#p-roster tbody tr').length === 11, '명단 표 11줄');

  console.log('③ 보드 만들기 (과제 제출=증빙 필수 / 우유=매일 / 통신문)');
  tw.T.go('boards'); await tick(60);
  tw.T.boardEditor(null, 'hw'); await tick();
  tw.document.querySelector('.modal #bt').value = '수학 익힘책';
  click(tw, '.modal #ok'); await tick(80);
  tw.T.boardEditor(null, 'milk'); await tick();
  click(tw, '.modal #ok'); await tick(80);
  tw.T.boardEditor(null, 'notice'); await tick();
  tw.document.querySelector('.modal #bt').value = '가정통신문';
  const fillItem = (n, v) => { const i = tw.document.querySelectorAll('.modal #items input')[n]; i.value = v; i.dispatchEvent(new tw.Event('input')); };
  click(tw, '.modal #addI'); fillItem(1, '설문'); click(tw, '.modal #addI'); fillItem(2, '회신서');
  click(tw, '.modal #ok'); await tick(80);
  const B = db.data.boards || {}, bids = Object.keys(B);
  ok(bids.length === 3, '보드 3개');
  const notice = bids.find((b) => B[b].kind === 'notice'), hw = bids.find((b) => B[b].proof === 'req'), milk = bids.find((b) => B[b].daily);
  ok(hw && milk && notice, '종류별 보드 (증빙·매일·통신문)');
  ok(B[milk].emoji === '🐄' && B[milk].done === '🥛' && B[milk].sound === 'moo', '우유: 🐄→🥛, 음메 소리');
  ok(Object.keys(B[notice].items).length === 3 && B[notice].items.i1 === '동의서', '통신문 항목 3개 (기본 동의서 + 2)');
  ok(tw.document.querySelectorAll('#p-boards .stu').length === 11, '학생 칸 11개');
  // 체크 종류 추가
  tw.T.typesManager(); await tick(); click(tw, '.modal #addT'); await tick();
  const mods = tw.document.querySelectorAll('.modal'); const tm = mods[mods.length - 1];
  tm.querySelector('#tn').value = '양치'; tm.querySelector('#ok').click(); await tick(80);
  ok(Object.values(db.data.types).some((t) => t.name === '양치'), '체크 종류 추가 (양치)');
  tw.document.querySelectorAll('.modal-bg').forEach((x) => x.remove());

  console.log('④ 학생: 처음 PIN 정하기·체크·증빙');
  const sw = page('index.html', ['js/config.js', 'js/common.js', 'js/student.js'], db.client('stuUID1'));
  await tick(100);
  ok(sw.document.querySelectorAll('.name-btn').length === 11, '이름 버튼 11개');
  click(sw, '.name-btn[data-s="s01"]'); await tick(60);
  ok(/처음이네요/.test(sw.document.body.textContent), 'PIN 없으면 정하기 화면');
  const pad = (k) => click(sw, '.pad button[data-k="' + k + '"]');
  ['1', '1', '1', '1'].forEach(pad); await tick(40);
  ok(/쉬운 숫자/.test(sw.document.getElementById('msg').textContent), '1111 같은 쉬운 PIN 거절');
  ['2', '5', '8', '0'].forEach(pad); await tick(40);
  ok(/한 번 더/.test(sw.document.body.textContent), '한 번 더 확인');
  ['2', '5', '8', '0'].forEach(pad); await tick(150);
  ok(db.data.pins.s01 === '2580' && db.data.pinset.s01 === true && db.data.bind.stuUID1.s === 's01', 'PIN 정하고 바로 로그인');
  // 다른 기기가 같은 이름으로 PIN을 덮어쓰려 하면 막힘
  let denied = false;
  await db.client('evil').update('', { 'pins/s01': '9999', 'pinset/s01': true, 'bind/evil': { s: 's01', p: '9999' } }).catch(() => { denied = true; });
  ok(denied && db.data.pins.s01 === '2580', '이미 정한 PIN은 다른 기기가 못 바꿈');
  ok(sw.document.querySelectorAll('#tabs .tab').length === 4, '탭 4개 (보드 3 + 우리 모둠)');
  // 우유 (매일)
  click(sw, '#tabs .tab[data-t="' + milk + '"]'); await tick(40);
  ok(/🐄/.test(sw.document.getElementById('bc').textContent), '체크 전 🐄');
  click(sw, '#bc'); await tick(80);
  const today = tw.todayStr();
  ok(db.data.days[milk][today].s01.d === true, '우유: 오늘 칸에 체크');
  ok(/🥛/.test(sw.document.getElementById('bc').textContent), '체크 뒤 🥛');
  // 과제 (증빙 필수)
  click(sw, '#tabs .tab[data-t="' + hw + '"]'); await tick(40);
  click(sw, '#bc'); await tick(40);
  ok(sw.document.querySelector('.modal #pfUrl') != null, '증빙 필수 → 증빙 창');
  click(sw, '.modal #pfOk'); await tick(40);
  ok(!((db.data.checks || {})[hw]), '증빙 없이 못 냄');
  sw.document.querySelector('.modal #pfUrl').value = 'youtu.be/abc';
  sw.document.querySelector('.modal #pfMemo').value = '열심히 했어요';
  click(sw, '.modal #pfOk'); await tick(120);
  ok(db.data.checks[hw].s01.d === true && db.data.proofs[hw].s01.url === 'https://youtu.be/abc', '링크 증빙 + 체크 함께 저장');
  // 통신문
  click(sw, '#tabs .tab[data-t="' + notice + '"]'); await tick(40);
  sw.document.querySelectorAll('.item')[0].click(); await tick(60);
  sw.document.querySelectorAll('.item')[2].click(); await tick(60);
  ok(Object.keys(db.data.checks[notice].s01.i).length === 2, '통신문 항목 2개 체크');
  denied = false;
  await db.client('stuUID1').set('checks/' + hw + '/s02', { d: true, at: 1 }).catch(() => { denied = true; });
  ok(denied, '다른 학생 체크는 규칙이 막음');
  denied = false;
  await db.client('stuUID1').get('proofs/' + hw + '/s02').catch(() => { denied = true; });
  ok(denied, '다른 학생 증빙은 못 읽음');
  click(sw, '#tabs .tab[data-t="team"]'); await tick(40);
  ok(/선생님이 발표할 때/.test(sw.document.getElementById('view').textContent), '공개 전엔 점수 안 보임');
  ok(sw.document.querySelectorAll('.mate').length === 4, '우리 모둠 친구 4명 보임');

  console.log('⑤ 교사 대리 체크·증빙 보기·마감');
  await tick(60);
  click(tw, '#p-boards .tab[data-b="' + hw + '"]'); await tick(60);
  click(tw, '#p-boards .stu[data-s="s02"]'); await tick(60);
  ok(db.data.checks[hw].s02.d === true && db.data.checks[hw].s02.by === 't', '교사가 2번 체크 (증빙 없이도)');
  ok(tw.document.querySelector('.pf-badge[data-pf="s01"]') != null, '1번 칸에 📎 표시');
  click(tw, '#pfAll'); await tick(60);
  ok(tw.document.querySelectorAll('.modal .pf-cell').length === 11, '증빙 모아보기 11칸');
  tw.document.querySelectorAll('.modal-bg').forEach((x) => x.remove());
  click(tw, '#p-boards .tab[data-b="' + milk + '"]'); await tick(60);
  ok(tw.document.getElementById('day') != null && tw.document.querySelector('#p-boards .stu.done') != null, '매일 보드: 날짜 고르기 + 오늘 체크 보임');
  click(tw, '#p-boards .stu[data-s="s05"]'); await tick(60);
  ok(db.data.days[milk][today].s05.d === true, '교사가 우유 대리 체크');
  click(tw, '#p-boards .tab[data-b="' + hw + '"]'); await tick(60);
  click(tw, '#close'); await tick(60);
  ok(db.data.boards[hw].closed === true, '마감');
  click(sw, '#tabs .tab[data-t="' + hw + '"]'); await tick(40);
  ok(sw.document.getElementById('bc').disabled, '학생 화면 버튼 잠김');
  denied = false;
  await db.client('stuUID1').set('checks/' + hw + '/s01', { d: false, at: 2 }).catch(() => { denied = true; });
  ok(denied, '마감 보드는 학생이 못 바꿈');

  console.log('⑥ 보드 순서·하루 점수·보너스·발표');
  tw.T.go('boards'); await tick(60);
  const firstTab = () => tw.document.querySelector('#p-boards .tab[data-b]').dataset.b;
  click(tw, '#p-boards .tab[data-b="' + milk + '"]'); await tick(60);
  const before = firstTab();
  // 우유를 맨 앞으로 (◀ 여러 번)
  for (let k = 0; k < 3; k++) { if (!tw.document.getElementById('mvL').disabled) { click(tw, '#mvL'); await tick(60); } }
  ok(firstTab() === milk && db.data.boards[milk].order === 0, '◀로 우유 보드를 맨 앞으로 (order 저장)');
  sw.document.querySelector('#tabs .tab[data-t="team"]').click(); await tick(60);
  ok(sw.document.querySelector('#tabs .tab').dataset.t === milk, '학생 탭도 같은 순서');
  tw.T.go('score'); await tick(60);
  ok(tw.document.querySelectorAll('.score-row').length === 3, '모둠 3줄 (오늘)');
  ok(/수학 익힘책/.test(tw.document.getElementById('p-score').textContent) && /우유/.test(tw.document.getElementById('p-score').textContent), '오늘 보드: 과제·우유·통신문');
  // 보너스: 학생 1명 + 모둠 1개
  click(tw, '#bon'); await tick();
  click(tw, '.modal [data-s="s04"]'); click(tw, '.modal [data-w="🙋 발표 참여"]'); click(tw, '.modal #pt [data-p="2"]'); click(tw, '.modal #ok'); await tick(80);
  click(tw, '.modal [data-g="g2"]'); click(tw, '.modal [data-w="🧹 정리정돈"]'); click(tw, '.modal #pt [data-p="1"]'); click(tw, '.modal #ok'); await tick(80);
  tw.document.querySelectorAll('.modal-bg').forEach((x) => x.remove()); await tick(60);
  const bon = Object.values(db.data.bonus[today]);
  ok(bon.length === 2 && bon.some((x) => x.s === 's04' && x.pts === 2), '보너스 2개 저장 (학생 +2, 모둠 +1)');
  ok(tw.document.querySelectorAll('#p-score .chip.warn').length === 2, '보너스가 모둠 줄에 보임');
  click(tw, '#pubB'); await tick(80);
  ok(db.data.pub[today] && db.data.pub[today].rows.length === 3, '오늘 점수 발표 (pub/' + today + ')');
  click(sw, '#tabs .tab[data-t="team"]'); await tick(60);
  ok(/오늘 모둠 점수/.test(sw.document.getElementById('view').textContent) && sw.document.querySelectorAll('.rank li').length === 3, '학생 화면: 오늘 점수 3줄');
  ok(/발표 참여 \+2/.test(sw.document.getElementById('view').textContent), '학생 화면에 보너스 이유');
  ok(sw.document.querySelector('.rank li.mine') != null, '우리 모둠 강조');
  click(tw, '#p-score #show'); await tick(); click(tw, '.modal #nx'); await tick(1100);
  ok(tw.document.querySelectorAll('.st-row.on').length === 1, '큰 화면 발표: 한 모둠 공개');
  tw.document.querySelector('.modal-bg').click(); await tick();
  await tw.T.FB.set('checks/' + notice + '/s05', { i: { i1: true, i2: true, i3: true }, at: 5, by: 't' }); await tick(80);
  ok(/다시 발표/.test(tw.document.getElementById('p-score').textContent), '점수가 바뀌면 "다시 발표" 버튼');
  // 지운 보너스
  tw.document.querySelector('#p-score [data-del]').click(); await tick(80);
  ok(Object.keys(db.data.bonus[today]).length === 1, '보너스 지우기');
  click(tw, '#p-score .seg [data-v="month"]'); await tick(60);
  ok(/누적/.test(tw.document.getElementById('p-score').textContent) && tw.document.querySelectorAll('#p-score .score-row').length === 3, '이번 달 누적 보기');
  click(tw, '#pubM'); await tick(80);
  ok(db.data.pub[M] && db.data.pub[M].kind === 'month', '누적 발표');
  click(tw, '#p-score .seg [data-v="day"]'); await tick(40);
  click(tw, '#hide'); await tick(80);
  ok(!db.data.pub[today], '오늘 발표 취소');

  console.log('⑦ 자리 배치');
  tw.T.go('seats'); await tick(60);
  click(tw, '#auto'); await tick(80);
  ok(tw.document.querySelectorAll('.desk').length === 6, '책상 6개 (11명 → 혼자 1)');
  click(tw, '#dPlus'); await tick(60); click(tw, '#dPlus'); await tick(60);
  ok(tw.document.querySelectorAll('.desk').length === 8, '책상 ＋2 → 8개 (빈 책상)');
  click(tw, '#dMinus'); await tick(60);
  ok(tw.document.querySelectorAll('.desk').length === 7, '책상 − → 7개');
  const seats = tw.document.querySelectorAll('.seat');
  seats[0].click(); await tick(40); tw.document.querySelectorAll('.seat')[3].click(); await tick(60);
  click(tw, '#save'); await tick(40); await confirmAsk(tw); await tick(80);
  ok(db.data.seats && db.data.seats[M] && db.data.seats[M].pairs.length === 7, M + ' 자리 저장 (빈 책상 포함 7개)');
  click(tw, '#grp'); await confirmAsk(tw); await tick(80);
  ok(Object.keys(db.data.months[M].groups).length >= 2, '자리로 모둠 ' + Object.keys(db.data.months[M].groups).length + '개');
  // 다음 달: 지난 짝과 연달아 안 겹치는지
  const next = tw.addMonth(M, 1);
  tw.document.getElementById('month').value = next; tw.document.getElementById('month').dispatchEvent(new tw.Event('change')); await tick(60);
  click(tw, '#auto'); await tick(80);
  ok(/조건을 모두 지켜요/.test(tw.document.getElementById('p-seats').textContent), '다음 달 배치도 조건 지킴');
  click(tw, '#save'); await tick(80);
  const prevKeys = {}; db.data.seats[M].pairs.forEach((p) => { const [a, b] = p.split('|'); if (a && b) prevKeys[[a, b].sort().join()] = 1; });
  const again = db.data.seats[next].pairs.filter((p) => { const [a, b] = p.split('|'); return a && b && prevKeys[[a, b].sort().join()]; });
  ok(again.length === 0, '연달아 같은 짝 없음');
  click(tw, '#hist'); await tick(40);
  ok(tw.document.querySelectorAll('.modal .tbl tbody tr').length === 11, '짝 기록표 11줄');
  tw.document.querySelector('.modal-bg').click();

  console.log('⑧ 설정·백업·학생 2 PIN 바꾸기');
  tw.T.go('settings'); await tick(60);
  ok(tw.document.querySelector('#p-settings .link-box') != null, '설정 화면');
  await tw.T.FB.get('roster');
  click(tw, '#bk'); await tick(80);
  const sw2 = page('index.html', ['js/config.js', 'js/common.js', 'js/student.js'], db.client('stuUID2'));
  await tick(100);
  click(sw2, '.name-btn[data-s="s03"]'); await tick(60);
  '4826'.split('').forEach((k) => click(sw2, '.pad button[data-k="' + k + '"]')); await tick(40);
  '4826'.split('').forEach((k) => click(sw2, '.pad button[data-k="' + k + '"]')); await tick(150);
  ok(db.data.bind.stuUID2.s === 's03', '학생2 PIN 정하고 로그인');
  await tw.T.FB.update('', { 'pins/s03': null, 'pinset/s03': null }); await tick(60);
  denied = false;
  await db.client('stuUID2').set('checks/' + notice + '/s03', { i: { i1: true }, at: 9, by: 's' }).catch(() => { denied = true; });
  ok(denied, 'PIN을 초기화하면 예전 기기는 못 씀');
  // 통신문 항목 지우기 → 남은 체크 정리
  tw.T.go('boards'); await tick(60);
  click(tw, '#p-boards .tab[data-b="' + notice + '"]'); await tick(60);
  click(tw, '#edit'); await tick();
  tw.document.querySelectorAll('.modal #items [data-x]')[2].click(); await tick();
  click(tw, '.modal #ok'); await tick(100);
  ok(Object.keys(db.data.boards[notice].items).length === 2 && !(db.data.checks[notice].s01.i || {}).i3, '항목 지우면 그 체크도 정리');

  console.log(errors.length ? '\n화면 오류 ' + errors.length + '개:\n  ' + errors.join('\n  ') : '\n화면 오류 0개');
  console.log(fails || errors.length ? '실패 ' + (fails + errors.length) + '개' : '모두 통과 ✅');
  process.exit(fails || errors.length ? 1 : 0);
})().catch((e) => { console.log('멈춤:', e.stack); console.log(errors.join('\n')); process.exit(1); });
