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
// 알림장 날짜: 오늘 기준으로 (날짜가 지난 알림장은 저절로 보관되니 시험 날짜도 오늘·내일로)
const dOf = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const MD = (n) => { const d = dOf(n); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; };
const YMD = (n) => { const d = dOf(n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const { JSDOM } = require('jsdom');

/* 🗓️ 주말에 돌려도 같은 결과가 나오게: 토·일이면 시계를 다음 월요일로 민다(node 와 jsdom 창 모두).
 *  출석부·점수 시험은 '오늘이 학교 가는 날'이라고 보고 쓰여 있어, 토요일에 돌리면 6개가 틀렸다(2026-12-12 새벽에 발견). */
// + 시계를 늘 '학교 가는 날 오후 1시'로 맞춘다(2026-12-13): 새 알림장은 그 날짜 12:10 예약이 기본이라, 12:10 전에 돌리면 알림장 시험들이 모두 예약으로 저장돼 틀렸다.
// + 평일 공휴일(2026-12-25 성탄절 금요일에 출석부 시험 6개가 틀렸다)에도 다음 학교 가는 날로 민다 — common.js 의 offDay(주말·공휴일 표)를 그대로 쓴다.
const CLOCK_SHIFT = (() => {
  const off = require('../js/common.js').offDay, ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const n = new Date(), t = new Date(n);
  for (let i = 0; i < 14 && off(ymd(t), {}); i++) t.setDate(t.getDate() + 1);
  t.setHours(13, 0, 0, 0); return (t.getTime() - n.getTime()) || 1;
})();
function shiftClock(g) {
  if (!CLOCK_SHIFT || g.Date.__shifted) return;
  const D0 = g.Date;
  class D extends D0 { constructor(...a) { if (a.length) super(...a); else super(D0.now() + CLOCK_SHIFT); } static now() { return D0.now() + CLOCK_SHIFT; } }
  D.__shifted = true; g.Date = D;
}
shiftClock(globalThis);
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
    const open = (bid, sid) => getAt('boards/' + bid) && getAt('boards/' + bid + '/closed') !== true && !(getAt('boards/' + bid + '/closeAt') && db.now >= getAt('boards/' + bid + '/closeAt')) && getAt('roster/' + sid);
    if (k[0] === 'hosts') return k[1] === uid;
    if (k[0] === 'secret') return !getAt('secret/pin') || T;
    // 2026-12-11 저녁에 게시된 규칙에는 chatmsg·pfile '통째로 쓰기'가 없었다 → 교사 코드가 방째·통째 쓰기에 기대지 않는지 지킨다
    if ((k[0] === 'chatmsg' && k.length <= 2) || (k[0] === 'pfile' && k.length === 1)) return false;
    if (T) return true;
    if (k[0] === 'pins' && k.length === 2) return getAt(p) == null && v != null && !!getAt('roster/' + k[1]) && getAt('roster/' + k[1] + '/active') !== false && /^\d{4}$/.test(v);
    if (k[0] === 'pinset' && k.length === 2) return getAt(p) == null && v === true && nd('pins/' + k[1]) != null;
    if (k[0] === 'bind' && k.length === 2) return k[1] === uid && (v == null || nd('pins/' + v.s) === v.p);
    if (k[0] === 'checks' && k.length === 3) {
      if (!me(k[2]) || !open(k[1], k[2]) || getAt('boards/' + k[1] + '/daily') === true) return false;
      if (v && Object.keys(v).some((x) => ['d', 'i', 'at', 'by', 'n', 't'].indexOf(x) < 0)) return false;
      if (((v || {}).t == null ? null : v.t) !== (getAt(p + '/t') == null ? null : getAt(p + '/t'))) return false;   // 👀 선생님 확인은 학생이 못 바꿈
      // 📢 알림장: 학생이 d 를 쓰려면 퀴즈 답이 모두 맞고 n 이 도전 번호와 같아야 (database.rules.json 과 같게)
      if (getAt('boards/' + k[1] + '/pubAt') > Date.now()) return false;   // ⏰ 예약 게시 전에는 못 씀
      if (getAt('boards/' + k[1] + '/kind') === 'memo' && v && v.d != null) {
        const key = getAt('quizKey/' + k[1]), tr = getAt('quizTry/' + k[1] + '/' + k[2]) || {};
        if (!key || v.n !== tr.n) return false;
        if (['q1', 'q2', 'q3'].some((q) => key[q] != null && (tr.ans || {})[q] !== key[q])) return false;
      }
      if (v && v.i && Object.keys(v.i).some((it) => !getAt('boards/' + k[1] + '/items/' + it))) return false;
      return true;
    }
    if (k[0] === 'days' && k.length === 4) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k[2])) return false;
      if (((v || {}).t == null ? null : v.t) !== (getAt(p + '/t') == null ? null : getAt(p + '/t'))) return false;   // 👀 선생님 확인은 학생이 못 바꿈
      const dh = getAt('meta/dayHours');   // ⏰ 매일 보드 체크 시간 (서버 시각 = 한국 시각으로)
      if (dh && dh.on === true) { const ms = (Date.now() + 32400000) % 86400000; if (!(ms >= dh.open * 3600000 && ms < dh.close * 3600000)) return false; }
      return me(k[3]) && open(k[1], k[3]) && getAt('boards/' + k[1] + '/daily') === true && (!v || Object.keys(v).every((x) => ['d', 'at', 'by', 't'].indexOf(x) >= 0));
    }
    if (k[0] === 'reply' && k.length === 3) {   // 📬 회신 내용: 자기 것만, 회신서 보드 + 선생님만 고르기가 아닐 때 + 있는 보기만
      const b = getAt('boards/' + k[1]) || {};
      return me(k[2]) && !!getAt('roster/' + k[2]) && b.slot === true && b.optT !== true && b.closed !== true && b.archived !== true && (v == null || (Object.keys(v).sort().join() === 'a,at' && !!(b.opts || {})[v.a] && typeof v.at === 'number'));
    }
    if (k[0] === 'quizTry' && k.length === 3) {
      if (!me(k[2]) || !open(k[1], k[2]) || getAt('boards/' + k[1] + '/kind') !== 'memo' || !v) return false;
      if (getAt('boards/' + k[1] + '/pubAt') > Date.now()) return false;
      const old = getAt(p);
      if (Object.keys(v).some((x) => ['n', 'ans', 'at'].indexOf(x) < 0) || typeof v.at !== 'number' || !v.ans) return false;
      return v.n === (old ? old.n + 1 : 1);
    }
    if (k[0] === 'quizOk' && k.length === 4) {
      const key = getAt('quizKey/' + k[1] + '/' + k[3]);
      return me(k[2]) && v === true && key != null && ((getAt('quizTry/' + k[1] + '/' + k[2]) || {}).ans || {})[k[3]] === key;
    }
    if (k[0] === 'proofs' && k.length === 3) return me(k[2]) && open(k[1], k[2]) && (!v || Object.keys(v).every((x) => ['at', 'img', 'url', 'memo', 'n'].indexOf(x) >= 0));
    if (k[0] === 'proofImg' && k.length === 3) {
      const okImg = (x) => typeof x === 'string' && x.indexOf('data:image/') === 0 && x.length <= 700000;
      return me(k[2]) && open(k[1], k[2]) && (v == null || okImg(v) || (typeof v === 'object' && Object.keys(v).length && Object.keys(v).every((q) => /^p[1-5]$/.test(q) && okImg(v[q]))));
    }
    // 🖼️ 작품 전시판 (database.rules.json proofThumb·gheart·gcmt 와 같게) — galpos 는 교사만
    const galOn = (bid) => getAt('boards/' + bid + '/gal') === true, bound = () => { const b = getAt('bind/' + uid) || {}; return b.s && b.p === getAt('pins/' + b.s) ? b.s : null; };
    if (k[0] === 'proofThumb' && k.length === 3) {
      const okT = (x) => typeof x === 'string' && x.indexOf('data:image/') === 0 && x.length <= 60000;
      return me(k[2]) && open(k[1], k[2]) && (v == null || (typeof v === 'object' && typeof v.at === 'number' && Object.keys(v).every((q) => q === 'at' || (/^p[1-5]$/.test(q) && okT(v[q])))));
    }
    if (k[0] === 'gheart' && k.length === 4) return !!bound() && bound() === k[3] && k[3] !== k[2] && !!getAt('roster/' + k[2]) && galOn(k[1]) && (v == null || v === true);
    if (k[0] === 'gcmt' && k.length === 4) return !!bound() && getAt(p) == null && v != null && v.s === bound() && v.hid == null && !!getAt('roster/' + k[2]) && galOn(k[1]) && /^[a-z0-9]{4,24}$/.test(k[3]) && typeof v.t === 'string' && v.t.length >= 1 && v.t.length <= 100 && typeof v.at === 'number' && Object.keys(v).every((x) => ['s', 't', 'at'].indexOf(x) >= 0);
    // 🏫 학급 포털 (database.rules.json portal 핵심) — 학생이 쓸 수 있는 것만
    if (k[0] === 'portal') {
      const act = (sid) => me(sid) && getAt('roster/' + sid) && getAt('roster/' + sid + '/active') !== false;
      // 👀 게시판 읽음: 내 칸에, 있는 글에, 한 번만, 서버 시각 ±2분
      if (k[1] === 'nread' && k.length === 4) return !!act(k[2]) && getAt(p) == null && typeof v === 'number' && Math.abs(v - db.now) < 120000 && !!getAt('portal/notice/' + k[3] + '/title');
      if (k[1] === 'jobdone' && k.length === 4) return !!act(k[2]) && /^\d{4}-\d{2}-\d{2}$/.test(k[3]) && (v == null || v === true);
      if (k[1] === 'praise' && k.length === 3) {
        if (getAt(p) != null || !v || !act(v.from)) return false;
        if (Object.keys(v).some((x) => ['from', 'to', 'text', 'at', 'st', 'anon', 'mkl', 'tr'].indexOf(x) < 0)) return false;
        return typeof v.text === 'string' && v.text.length >= 1 && v.text.length <= 200 && (v.st === 'wait' || v.st === 'sent') && typeof v.at === 'number' && !!getAt('roster/' + v.to) && v.to !== v.from && (v.anon == null || v.anon === true);
      }
      // 💌 칭찬 바로 전달: 같은 update 안에서 만든 praise/{pid}(내 이름·받는 사람·같은 글)와 짝이 맞을 때만 남의 편지함에 새 편지를 쓸 수 있다
      if (k[1] === 'inbox' && k.length === 4) {
        const pr = nd('portal/praise/' + k[3]) || null;   // nd = 이 update 가 끝난 뒤의 값
        if (getAt(p) != null || !v || !pr || getAt('portal/praise/' + k[3]) != null) return false;
        return pr.to === k[2] && !!act(pr.from) && v.text === pr.text && v.seen == null && typeof v.at === 'number' &&
          ((pr.anon === true && v.from === '비밀 친구') || (pr.anon == null && v.from === (getAt('roster/' + pr.from) || {}).name));
      }
      if (k[1] === 'inbox' && k.length === 5 && k[4] === 'seen') return !!act(k[2]) && getAt('portal/inbox/' + k[2] + '/' + k[3]) != null && v === true;
      // 🎯 주간 목표: 내 것만, 주(날짜 모양)마다 한 칸 — 글 2~40자, 되돌아보기는 yes|half|no, 다른 칸 없음
      if (k[1] === 'wgoal' && k.length === 4) return !!act(k[2]) && /^\d{4}-\d{2}-\d{2}$/.test(k[3]) && !!v && typeof v.t === 'string' && v.t.length >= 2 && v.t.length <= 40 && typeof v.at === 'number' &&
        (v.done == null || ['yes', 'half', 'no'].indexOf(v.done) >= 0) && (v.memo == null || (typeof v.memo === 'string' && v.memo.length <= 100)) && Object.keys(v).every((x) => ['t', 'at', 'done', 'memo', 'dAt'].indexOf(x) >= 0);
      if (k[1] === 'suggest' && k.length === 4) return !!act(k[2]) && getAt(p) == null && !!v && typeof v.text === 'string' && v.text.length >= 1 && v.text.length <= 300 && typeof v.at === 'number' && v.re == null && v.seen == null && (v.kind == null || /^(class|agenda|me)$/.test(v.kind));
      if (k[1] === 'suggest' && k.length === 5 && k[4] === 'seen') return !!act(k[2]) && getAt('portal/suggest/' + k[2] + '/' + k[3] + '/re') != null && v === true;
      if (k[1] === 'cast' && k.length === 4) return !!act(k[2]) && getAt('portal/votes/' + k[3] + '/open') === true && (v == null || (typeof v === 'string' && getAt('portal/votes/' + k[3] + '/opts/' + v) != null));
      // 💬 채팅: 방 신청(내가 멤버인 wait 방 새로 만들기)·내 신청 취소 / 내 방 목록 / 마지막 글 시각
      const my = (getAt('bind/' + uid) || {}).s, okMe = my && act(my);
      const after = (q) => (nd ? nd(q) : getAt(q));
      if (k[1] === 'chat' && k.length === 3) {
        const old = getAt(p);
        if (!okMe) return false;
        if (old == null && v) return v.by === my && v.st === 'wait' && (v.m || {})[my] === true && v.lastAt == null && typeof v.name === 'string' && v.name.length >= 1 && v.name.length <= 20 && typeof v.at === 'number' && Object.keys(v.m).every((x) => !!getAt('roster/' + x) && v.m[x] === true);
        return !!old && old.by === my && old.st === 'wait' && v == null;
      }
      if (k[1] === 'chat' && k.length === 4 && k[3] === 'lastAt') { const r = getAt('portal/chat/' + k[2]); return !!okMe && !!r && r.st === 'open' && (r.m || {})[my] === true && typeof v === 'number' && v <= db.now + 120000; }
      // 💬 게시판 댓글: 있는 글(댓글 받는 글)에 내 이름으로 새 댓글만 — 고치기·지우기·가림 표시 못 함
      if (k[1] === 'ncmt' && k.length === 4) { const n0 = getAt('portal/notice/' + k[2]); return !!okMe && getAt(p) == null && !!v && !!n0 && !!n0.title && n0.cmt !== false && v.s === my && Object.keys(v).every((x) => ['s', 't', 'at', 'r'].indexOf(x) >= 0) && (v.r == null || (typeof v.r === 'string' && !!getAt('portal/ncmt/' + k[2] + '/' + v.r + '/s') && getAt('portal/ncmt/' + k[2] + '/' + v.r + '/r') == null)) && typeof v.t === 'string' && v.t.length >= 1 && v.t.length <= 300 && typeof v.at === 'number' && v.at > db.now - 120000 && v.at < db.now + 120000; }
      // 🎁 마니또 (database.rules.json 과 같게): 진행 중(on·guess)일 때 내가 원에 있으면 내 기록 새로 쓰기·지우기(쪽지 기록은 못 지움),
      //   내가 챙기는 친구에게만 비밀 쪽지(새 글만, seen 없이), 받은 쪽지 읽음 표시, 추리는 guess 때만 원에 있는 다른 친구로
      const mst = getAt('portal/mani/st'), live = mst === 'on' || mst === 'guess';
      if (k[1] === 'manilog' && k.length === 4) {
        if (!act(k[2]) || !live || !getAt('portal/maniw/' + k[2] + '/to')) return false;
        const old = getAt(p);
        if (v == null) return !!old && old.k !== 'note';
        if (old != null) return false;
        return Object.keys(v).every((x) => ['t', 'at', 'k', 'img', 'ms'].indexOf(x) >= 0) && typeof v.t === 'string' && v.t.length >= 1 && v.t.length <= 200 && typeof v.at === 'number' && (v.k == null || v.k === 'note') && (v.img == null || v.img === true) && (v.ms == null || (typeof v.ms === 'string' && v.ms.length <= 80));
      }
      if (k[1] === 'maniin' && k.length === 4) {
        const my2 = (getAt('bind/' + uid) || {}).s;
        if (!my2 || !act(my2) || !live || getAt(p) != null || !v || v.seen != null) return false;
        return getAt('portal/maniw/' + my2 + '/to') === k[2] && Object.keys(v).every((x) => ['t', 'at'].indexOf(x) >= 0) && typeof v.t === 'string' && v.t.length >= 1 && v.t.length <= 200 && typeof v.at === 'number';
      }
      if (k[1] === 'maniin' && k.length === 5 && k[4] === 'seen') return !!act(k[2]) && getAt('portal/maniin/' + k[2] + '/' + k[3]) != null && v === true;
      if (k[1] === 'maniguess' && k.length === 3) return !!act(k[2]) && mst === 'guess' && (v == null || (typeof v === 'string' && v !== k[2] && !!getAt('portal/maniw/' + v)));
      if (k[1] === 'chatIdx' && k.length === 4) return !!act(k[2]) && ((v === true && (after('portal/chat/' + k[3]) || {}).by === k[2]) || (v == null && after('portal/chat/' + k[3]) == null));
      return false;
    }
    // 🎁 마니또 사진: 진행 중일 때 원에 있는 학생이 자기 칸에만 새로 쓰기·지우기
    if (k[0] === 'maniImg' && k.length === 3) {
      const mst = getAt('portal/mani/st');
      if (!me(k[1]) || getAt('roster/' + k[1] + '/active') === false || !(mst === 'on' || mst === 'guess') || !getAt('portal/maniw/' + k[1] + '/to')) return false;
      return v == null ? getAt(p) != null : getAt(p) == null && typeof v === 'string' && v.indexOf('data:image/') === 0 && v.length <= 700000;
    }
    // 💬 채팅 글: 열린 방의 멤버가 자기 이름으로 새 글만(고치기·지우기·가리기 표시 못 함)
    if (k[0] === 'chatmsg' && k.length === 3) {
      const my = (getAt('bind/' + uid) || {}).s, r = getAt('portal/chat/' + k[1]);
      if (!my || !me(my) || getAt('roster/' + my + '/active') === false || getAt(p) != null || !v || !r) return false;
      if (Object.keys(v).some((x) => ['s', 't', 'at'].indexOf(x) < 0)) return false;
      return v.s === my && r.st === 'open' && (r.m || {})[my] === true && typeof v.t === 'string' && v.t.length >= 1 && v.t.length <= 300 && v.at > db.now - 120000 && v.at < db.now + 120000;
    }
    // MKL 은행 (database.rules.json bank 핵심)
    if (k[0] === 'bank') {
      const sid = k[2], meOk = sid && me(sid) && getAt('roster/' + sid) && getAt('roster/' + sid + '/active') !== false;
      if (k[1] === 'ledger' && k.length === 4) {
        if (!meOk || getAt(p) != null || v == null) return false;
        if (Object.keys(v).some((x) => ['app', 'amt', 'why', 'at', 'day', 'dn', 'ref', 'undo'].indexOf(x) < 0)) return false;
        // 되돌리기 줄: 키가 u_{대상}, 대상 줄의 금액을 정확히 반대로, 같은 앱
        if (typeof v.undo === 'string') {
          const t = getAt('bank/ledger/' + sid + '/' + v.undo);
          return k[3] === 'u_' + v.undo && !!t && t.amt > 0 && v.amt === -t.amt && v.app === t.app && v.at > db.now - 120000 && v.at < db.now + 120000;
        }
        const a = getAt('bank/apps/' + v.app); if (!a || a.on !== true) return false;
        if (!(v.amt > 0 && v.amt <= a.max)) return false;
        if (!(v.at > db.now - 120000 && v.at < db.now + 120000)) return false;
        if (!(typeof v.dn === 'number' && v.dn * 86400000 <= db.now + 32400000 && db.now + 32400000 < (v.dn + 1) * 86400000)) return false;
        const dp = 'bank/daily/' + sid + '/' + v.dn + '/' + v.app;
        return nd(dp) === (getAt(dp) || 0) + v.amt;
      }
      if (k[1] === 'daily' && k.length === 5) {
        const a = getAt('bank/apps/' + k[4]);
        return !!meOk && typeof v === 'number' && v > (getAt(p) || 0) && !!a && v <= a.cap;
      }
      if (k[1] === 'orders' && k.length === 4) {
        if (!meOk) return false;
        const old = getAt(p);
        if (old == null && v && v.state === 'wait') {
          const it = getAt('bank/shop/' + v.item); if (!(!!it && it.on === true && v.price === it.price)) return false;
          // 🎲 보드게임 대여권: bg(게임·날짜·함께할 친구) 꼭 — 있는 게임, 친구는 명단에 있고 나는 빼고
          if (it.effect === 'boardgame' && !v.bg) return false;
          // ☕ 카페 이용권: cf(게임·날짜·시간대·친구) 꼭 — 시간은 선생님이 정한 시간대와 같아야, 친구는 명단에 있고 나는 빼고
          if (it.effect === 'cafe' && !v.cf) return false;
          if (v.cf) { const c = v.cf, sl = getAt('bank/cafe/slots/' + c.slot) || {}, w = Object.keys(c.w || {}); if (!/^[a-z0-9]{1,16}$/.test(c.g || '') || typeof c.day !== 'string' || c.day.length !== 10 || !sl.from || sl.from !== c.from || sl.to !== c.to || !w.length || w.some((f) => f === k[2] || c.w[f] !== true || !getAt('roster/' + f)) || Object.keys(c).some((x) => ['g', 'day', 'slot', 'from', 'to', 'w'].indexOf(x) < 0)) return false; }
          if (it.effect === 'dj' && !(typeof v.song === 'string' && v.song.length >= 1 && v.song.length <= 60)) return false;   // 🎵 DJ권: 신청곡 꼭
          if (v.bg) { const b = v.bg, w = Object.keys(b.w || {}); if (!b.g || !getAt('bank/games/' + b.g + '/name') || typeof b.day !== 'string' || b.day.length !== 10 || !w.length || w.some((f) => f === k[2] || b.w[f] !== true || !getAt('roster/' + f)) || Object.keys(b).some((x) => ['g', 'day', 'w'].indexOf(x) < 0)) return false; }
          return true;
        }
        return !!old && old.state === 'wait' && v == null;
      }
      return false;
    }
    // ⚔️ 골든벨 대결 신청(duelcall/{받는 sid}): 보낸 학생 = 보내기·취소, 받는 학생 = 답(st)·지우기 (database.rules.json 과 같게)
    if (k[0] === 'duelcall' && k.length >= 2) {
      const b = getAt('bind/' + uid) || {}, mine = b.s && b.p === getAt('pins/' + b.s) ? b.s : null;
      if (!mine) return false;
      const to = k[1], old = getAt('duelcall/' + to), nv = k.length === 2 ? v : (k.length === 3 ? Object.assign({}, old || {}, { [k[2]]: v }) : undefined);
      if (nv === undefined) return false;
      if (nv && nv.st == null) delete nv.st;
      const valid = nv == null || (!!nv.from && !!getAt('roster/' + nv.from) && typeof nv.n === 'string' && nv.n.length <= 20 && /^\d{4}$/.test(String(nv.code)) && typeof nv.code === 'string' && typeof nv.at === 'number' && (nv.st == null || /^(ok|no|busy)$/.test(nv.st)));
      if (!valid) return false;
      if (mine === to) return !!old && (nv == null || nv.from === old.from);
      return nv ? nv.from === mine && !!getAt('roster/' + to) && (!old || old.from === mine || old.st != null || old.at < db.now - 60000) : !!old && old.from === mine;
    }
    // 💭 감정 출석: 학생은 자기 칸만 쓰기(읽기는 교사만) — 마음 쑥쑥 글쓰기가 체크보드 로그인으로 씀 (database.rules.json 과 같게)
    // 📒 앱 기록(applog/{앱}/{sid}/{칸}): 학생은 자기 칸만, 값은 짧은 이름 → 숫자·참거짓·글(≤400) + at
    if (k[0] === 'applog' && k.length === 4) return /^[a-z]{2,16}$/.test(k[1]) && /^[A-Za-z0-9_-]{1,40}$/.test(k[3]) && me(k[2]) && !!getAt('roster/' + k[2]) && (v == null || (typeof v === 'object' && typeof v.at === 'number' && Object.keys(v).every((x) => /^[a-z]{1,4}$/.test(x) && (typeof v[x] === 'number' || typeof v[x] === 'boolean' || (typeof v[x] === 'string' && v[x].length <= 400)))));
    if (k[0] === 'mood' && k.length === 3) return me(k[2]) && !!getAt('roster/' + k[2]) && (v == null || (/^(red|yellow|blue|green)$/.test(v.c) && typeof v.e === 'string' && v.e.length <= 12 && typeof v.at === 'number' && (v.i == null || (v.i >= 1 && v.i <= 5)) && (v.r == null || String(v.r).length <= 300) && Object.keys(v).every((x) => ['c', 'e', 'i', 'r', 'at'].indexOf(x) >= 0)));
    return false;
  }
  function canRead(uid, p) {
    const k = parts(p), T = db.isTeacher(uid);
    if (k[0] === '_rv') return k[1] === (db.rv || 'r20261229a');   // 🛡️ 규칙 버전: 게시된 판(db.rv)과 같을 때만 읽힘
    if (['meta', 'types', 'roster', 'pinset', 'boards', 'months', 'pub'].indexOf(k[0]) >= 0) return true;
    if (k[0] === 'bank' && ['apps', 'shop', 'sold', 'goal', 'season', 'games', 'cafe', 'cafepass'].indexOf(k[1]) >= 0) return true;
    if (k[0] === 'bank' && ['ledger', 'daily', 'orders'].indexOf(k[1]) >= 0 && k[2]) { const b = getAt('bind/' + uid) || {}; if (b.s === k[2] && b.p === getAt('pins/' + k[2])) return true; }
    if (k[0] === 'bind' && k[1] === uid) return true;
    if (k[0] === 'reply' && k[2]) { const b = getAt('bind/' + uid) || {}; if (b.s === k[2] && b.p === getAt('pins/' + k[2])) return true; }
    if (k[0] === 'portal' && ['tt', 'meal', 'events', 'jobs', 'votes', 'cfg', 'notice', 'match', 'ncmt'].indexOf(k[1]) >= 0) return true;
    if (k[0] === 'pfile' && k.length >= 2) return true;
    if (k[0] === 'galpos' || k[0] === 'galhide') return true;
    if (['proofThumb', 'gheart', 'gcmt', 'proofImg'].indexOf(k[0]) >= 0 && k.length >= 2 && getAt('boards/' + k[1] + '/gal') === true) { const b = getAt('bind/' + uid) || {}; if (b.s && b.p === getAt('pins/' + b.s)) return true; }
    if (k[0] === 'portal' && ['matchw', 'chatIdx'].indexOf(k[1]) >= 0 && k[2]) { const b = getAt('bind/' + uid) || {}; if (b.s === k[2] && b.p === getAt('pins/' + k[2])) return true; }
    if ((k[0] === 'portal' && k[1] === 'chat' && k[2]) || (k[0] === 'chatmsg' && k[1])) { const b = getAt('bind/' + uid) || {}, rid = k[0] === 'chatmsg' ? k[1] : k[2]; if (b.s && b.p === getAt('pins/' + b.s) && (getAt('portal/chat/' + rid + '/m') || {})[b.s] === true) return true; }
    if (k[0] === 'portal' && k[1] === 'mani') return true;
    if (k[0] === 'duelcall' && k[1]) { const b = getAt('bind/' + uid) || {}; if (b.s && b.p === getAt('pins/' + b.s) && (b.s === k[1] || getAt('duelcall/' + k[1] + '/from') === b.s)) return true; }
    if (k[0] === 'portal' && ['maniw', 'maniin', 'maniguess'].indexOf(k[1]) >= 0 && k[2]) { const b = getAt('bind/' + uid) || {}; if (b.s === k[2] && b.p === getAt('pins/' + k[2])) return true; }
    // 🎁 내 마니또 기록·사진: 나 / 공개 뒤(mani/res)에는 그 학생이 챙겨 준 친구도
    if ((k[0] === 'portal' && k[1] === 'manilog' && k[2]) || (k[0] === 'maniImg' && k[1] && k[2])) {
      const who = k[0] === 'maniImg' ? k[1] : k[2], b = getAt('bind/' + uid) || {};
      if (b.s && b.p === getAt('pins/' + b.s) && getAt('roster/' + b.s + '/active') !== false && (b.s === who || getAt('portal/mani/res/' + b.s) === who)) return true;
    }
    if (k[0] === 'applog' && k[1] && k[2]) { const b = getAt('bind/' + uid) || {}; if (b.s === k[2] && b.p === getAt('pins/' + k[2])) return true; }
    if (k[0] === 'portal' && ['jobdone', 'inbox', 'suggest', 'cast', 'nread', 'wgoal'].indexOf(k[1]) >= 0 && k[2]) { const b = getAt('bind/' + uid) || {}; if (b.s === k[2] && b.p === getAt('pins/' + k[2])) return true; }
    const sid = k[0] === 'days' ? k[3] : (['checks', 'proofs', 'proofImg', 'proofThumb', 'quizTry', 'quizOk', 'skip'].indexOf(k[0]) >= 0 ? k[2] : null);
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
  shiftClock(w);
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
// 🗂️ 2단 탭: 보드 탭이 윗줄에 없으면 묶음(▾)을 눌러 아랫줄을 펼친 뒤 찾는다 (진짜 아이처럼)
const findTab = (w, sel) => {
  const d = w.document, m = /\.tab\[data-([bt])="([^"]+)"\]/.exec(sel);
  let e = d.querySelector(sel);
  if (e || !m) return e;
  const inSub = () => d.querySelector('.tabs.sub .tab[data-' + m[1] + '="' + m[2] + '"]');
  if (inSub()) return inSub();
  if (w.T && m[1] === 'b' && w.T.openBoard) return { click: () => w.T.openBoard(m[2]) };   // 선생님 화면은 그리기가 한 박자 늦어서 바로 열기
  for (const c of Array.from(d.querySelectorAll('.tab[data-c]'))) {
    const key = c.dataset.c; const cc = d.querySelector('.tab[data-c="' + key + '"]'); if (cc) cc.click();
    if (inSub()) return inSub();
  }
  return null;
};
const click = (w, sel) => { const e = typeof sel === 'string' ? findTab(w, sel) : sel; if (!e) throw new Error('없음: ' + sel); e.click(); };

(async () => {
  const db = makeDB();
  const tScripts = ['js/config.js', 'js/common.js', 'js/seating.js', 'js/bank.js', 'js/portal.js', 'js/t-core.js', 'js/memo-bank.js', 'js/memo-cards.js', 'js/t-ai.js', 'js/gallery.js', 'js/t-boards.js', 'js/t-slot.js', 'js/t-score.js', 'js/t-att.js', 'js/t-attdoc.js', 'js/t-roster.js', 'js/t-seats.js', 'js/t-bank.js', 'js/t-settings.js', 'js/t-portal.js', 'js/roulette.js', 'js/t-tools.js', 'js/t-work.js', 'js/t-menu.js', 'js/t-insight.js', 'js/t-home.js'];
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
  await tick(60);
  ok(db.data.meta && db.data.meta.dayHours && db.data.meta.dayHours.on === true && db.data.meta.dayHours.open === 8 && db.data.meta.dayHours.close === 15, '⏰ 매일 보드 체크 시간 기본값(8~15시)');
  await tw.T.save('meta/dayHours/on', false);   // 시험이 몇 시에 돌든 같게 — ⑲에서 따로 시험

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
  ok(Object.keys(db.data.types || {}).length === 5, '기본 체크 종류 5개 (우유·잔반·과제·통신문·알림장)');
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
  // 쉬는 날 계산: 시험 날짜가 주말·공휴일이어도 흐름 시험이 돌게 일단 '쉬는 날에도 체크 받기'를 켜 둔다(끝에서 잠금 시험)
  const offV = tw.offDay(tw.todayStr(), {});
  ok(tw.offDay('2026-12-25', {}) === '성탄절' && tw.offDay('2027-02-09', {}) === '대체공휴일' && tw.offDay('2026-12-05', {}) === '토요일' && tw.offDay('2026-12-07', {}) === null, '쉬는 날 계산(공휴일·대체공휴일·주말·평일)');
  ok(tw.offDay('2027-01-20', { off: '2027-01-05~2027-02-28 겨울방학' }) === '겨울방학' && tw.offDay('2026-12-05', { allowOff: true }) === null, '선생님이 정한 쉬는 날·쉬는 날에도 받기');
  db.data.meta = Object.assign(db.data.meta || {}, { allowOff: true });
  const sw = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/student.js'], db.client('stuUID1'));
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
  ok(sw.document.querySelectorAll('#tabs .tab').length === 5, '탭 5개 (보드 3 + 우리 모둠 + MKL)');
  ok(sw.document.querySelectorAll('#hub .hub-btn').length === 7 && /maeumwriting/.test(sw.document.querySelector('#hub .hub-btn').href) && [...sw.document.querySelectorAll('#hub .hub-btn')].some((a) => /\/worksheet\/$/.test(a.href)) && [...sw.document.querySelectorAll('#hub .hub-btn')].some((a) => /\/mathrun\/$/.test(a.href)) && [...sw.document.querySelectorAll('#hub .hub-btn')].some((a) => /\/relay\/$/.test(a.href)), '🚀 바로가기 7개(글쓰기·몽몽 카드섬·골든벨 연습·팀게임·학습지 저장소·원리 달리기·이어하기 놀이)');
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
  tw.document.querySelector('.modal .pf-cell[data-s="s01"]').click(); await tick(60);
  ok(/모아보기/.test((tw.document.querySelector('.modal [data-close]') || {}).textContent || '') && tw.document.querySelector('.modal #pfNext') != null, '한 명 보기: ◀ ▶ + ← 모아보기');
  tw.document.querySelector('.modal [data-close]').click(); await tick(60);
  ok(tw.document.querySelectorAll('.modal .pf-cell').length === 11, '한 명 보고 닫으면 모아보기로 돌아옴');
  ok(tw.normUrl('캔바 디자인 보기: https://www.canva.com/design/x/view') === 'https://www.canva.com/design/x/view' && tw.normUrl('youtu.be/ab') === 'https://youtu.be/ab', '공유 글 속 링크만 뽑기');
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
  // ⏰ 마감 시각(2026-12-18): 지나면 마감과 같고(학생 잠금·규칙 거절), 아직이면 그대로, [다시 열기]는 지난 시각을 지움
  { const past = Math.min(db.now, sw.Date.now(), tw.Date.now()) - 60000, fut = Math.max(db.now, sw.Date.now(), tw.Date.now()) + 3600000;
    await tw.T.FB.update('', { ['boards/' + hw + '/closed']: false, ['boards/' + hw + '/closeAt']: fut }); await tick(80);
    click(sw, '#tabs .tab[data-t="' + hw + '"]'); await tick(40);
    ok(!sw.document.getElementById('bc').disabled && /까지 내요/.test(sw.document.querySelector('.b-due') ? sw.document.querySelector('.b-due').textContent : ''), '마감 시각 전: 학생 단추 열림 + "⏰ ○○까지 내요"');
    let okW = true; await db.client('stuUID1').set('checks/' + hw + '/s01', { d: true, at: 3 }).catch(() => { okW = false; });
    ok(okW, '마감 시각 전: 학생 쓰기 허락');
    await tw.T.FB.update('', { ['boards/' + hw + '/closeAt']: past }); await tick(80);
    click(sw, '#tabs .tab[data-t="' + hw + '"]'); await tick(40);
    ok(sw.document.getElementById('bc').disabled && /마감/.test(sw.document.querySelector('.b-head').textContent) && !sw.document.querySelector('.b-due'), '마감 시각이 지나면 학생 단추 잠김 + 마감 표시');
    let dn = false; await db.client('stuUID1').set('checks/' + hw + '/s01', { d: false, at: 4 }).catch(() => { dn = true; });
    ok(dn, '마감 시각이 지나면 규칙이 학생 쓰기 거절');
    click(tw, '#p-boards .tab[data-b="' + hw + '"]'); await tick(60);
    ok(/지남/.test(tw.document.querySelector('#p-boards .board-head').textContent) && /다시 열기/.test(tw.document.getElementById('close').textContent), '선생님 보드: 🔒 마감(시각 지남) + 다시 열기');
    click(tw, '#close'); await tick(80);
    ok(db.data.boards[hw].closed === false && db.data.boards[hw].closeAt == null, '다시 열기 = 지난 마감 시각도 지움');
    // 새 과제 보드 편집 창: 마감 시각 기본값 = 보드 날짜 15:00
    tw.T.boardEditor(null, 'hw'); await tick();
    { const me = tw.document.querySelector('.modal'), v = me.querySelector('#dueAt').value;
      ok(!me.querySelector('#dueBox').classList.contains('hidden') && /T15:00$/.test(v) && v.slice(0, 10) === me.querySelector('#bd').value, '새 과제 보드: 마감 시각 기본 = 그날 15:00');
      me.closest('.modal-bg').remove(); }
    await tw.T.FB.update('', { ['boards/' + hw + '/closed']: true }); await tick(60); }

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
  ok(tw.document.getElementById('cpRule') != null && /console\.firebase\.google\.com\/project\/[a-z0-9-]+\/database\/.+\/rules$/.test(tw.document.getElementById('ruleLink').href) && tw.document.getElementById('ruleHow').children.length === 3, '설정: 🔐 보안 규칙 — 규칙 복사 단추·이 반 규칙 화면 주소·순서 안내가 언제나 있음');
  await tw.T.FB.get('roster');
  click(tw, '#bk'); await tick(80);
  const sw2 = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/student.js'], db.client('stuUID2'));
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

  console.log('⑨ MKL 학급 은행');
  tw.T.go('bank'); await tick(120);
  ok(db.data.bank && db.data.bank.apps && db.data.bank.apps.check.cap === 3, '처음 열면 앱 상한 기본값 (체크 3/원정 10/글쓰기 5/골든벨 5)');
  ok(Object.keys(db.data.bank.shop || {}).length === 8 && db.data.bank.shop.cafe.effect === 'cafe' && db.data.bank.shop.snack.price === 30 && db.data.bank.shop.dj.price === 20 && db.data.bank.shop.boardgame.price === 50, '상점 기본 품목 8개 (☕ 카페 이용권 포함 · 간식 30 · 🎵 DJ권 20 · 🎲 보드게임 대여권 50)');
  // 학생: 보드를 다 채우면 +1 MKL — ④에서 채운 우유·과제 (통신문은 3개 중 1개만 남아 덜 채움)
  await tick(900);
  const L1 = () => Object.values((db.data.bank.ledger || {}).s01 || {});
  await tick(150);
  ok(L1().filter((e) => e.app === 'check').length === 2 && L1().reduce((t, e) => t + e.amt, 0) === 2, '보드를 다 채우면 +1 MKL (우유·과제 = 2, 통신문은 아직 덜 채움)');
  ok(L1().some((e) => e.ref === 'board:' + milk) && L1().some((e) => e.ref === 'board:' + hw + ':once'), '매일 보드는 하루 한 번, 한 번짜리 보드는 평생 한 번 표시(ref)');
  const fakeFB = { now: () => db.now, update: () => Promise.resolve() };
  const apps0 = db.data.bank.apps;
  ok((await sw.BANK.earn({ FB: fakeFB, sid: 's01', apps: apps0, daily: {}, ledger: { a: { ref: 'board:x:once', day: '2000-01-01', amt: 1 } } }, 'check', 1, 't', 'board:x:once')).reason === 'dup', '한 번짜리 보드는 다음 날 껐다 켜도 다시 안 줌');
  ok((await sw.BANK.earn({ FB: fakeFB, sid: 's01', apps: apps0, daily: {}, ledger: { a: { ref: 'board:m', day: '2000-01-01', amt: 1 } } }, 'check', 1, 't', 'board:m', { perDay: true })).reason === 'ok', '매일 보드는 다음 날 다시 줌');
  // 새 학생(6번): 새 통신문 보드를 다 채우면 +1, 껐다 켜도 한 번만
  tw.T.go('boards'); await tick(60);
  tw.T.boardEditor(null, 'notice'); await tick();
  tw.document.querySelector('.modal #bt').value = '독서록'; click(tw, '.modal #ok'); await tick(100);
  const nb = Object.keys(db.data.boards).find((b) => db.data.boards[b].title === '독서록');
  const sw6 = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/student.js'], db.client('stuUID6'));
  await tick(100); click(sw6, '.name-btn[data-s="s06"]'); await tick(60);
  '2468'.split('').forEach((k) => click(sw6, '.pad button[data-k="' + k + '"]')); await tick(40);
  '2468'.split('').forEach((k) => click(sw6, '.pad button[data-k="' + k + '"]')); await tick(200);
  click(sw6, '#tabs .tab[data-t="' + nb + '"]'); await tick(60);
  sw6.document.querySelectorAll('.item')[0].click(); await tick(200);
  const L6 = () => Object.values((db.data.bank.ledger || {}).s06 || {});
  ok(L6().length === 1 && L6()[0].app === 'check' && L6()[0].amt === 1, '6번: 새 보드를 다 채우면 +1 MKL');
  const bal6 = () => L6().reduce((t, e) => t + e.amt, 0);
  sw6.document.querySelectorAll('.item')[0].click(); await tick(250);
  ok(bal6() === 0 && L6().some((e) => e.undo && e.amt === -1), '학생이 체크를 풀면 그 보드 MKL을 되돌림 (−1 줄)');
  sw6.document.querySelectorAll('.item')[0].click(); await tick(250);
  ok(bal6() === 1, '다시 채우면 다시 받음 (오늘 2번째)');
  // MKL이 꺼져 있을 때(= 규칙 게시 전·준비 전) 채운 보드는, 켜지면 소급 적립
  await tw.T.FB.set('bank/apps/check/on', false); await tick(60);
  tw.T.boardEditor(null, 'notice'); await tick();
  tw.document.querySelector('.modal #bt').value = '일기'; click(tw, '.modal #ok'); await tick(100);
  const db2 = Object.keys(db.data.boards).find((b) => db.data.boards[b].title === '일기');
  await tick(80); click(sw6, '#tabs .tab[data-t="' + db2 + '"]'); await tick(60);
  sw6.document.querySelectorAll('.item')[0].click(); await tick(1000);
  ok(bal6() === 1, 'MKL이 꺼져 있으면 적립 안 됨');
  await tw.T.FB.set('bank/apps/check/on', true); await tick(1100);
  ok(bal6() === 2 && L6().some((e) => /일기/.test(e.why)), 'MKL이 켜지면 오늘 채운 보드를 소급 적립 (오늘 3번째)');
  // 잘못 체크했다가 풀면 되돌리기, 다시 채우면 다시 받기 — 껐다 켰다로 하루 상한을 넘지는 못함
  sw6.document.querySelectorAll('.item')[0].click(); await tick(250);
  ok(bal6() === 1, '일기 체크를 풀면 되돌림');
  sw6.document.querySelectorAll('.item')[0].click(); await tick(250);
  ok(bal6() === 1, '다시 채워도 하루 상한(3)을 이미 썼으면 못 받음 — 껐다 켜기로 MKL을 불릴 수 없음');
  const sc6 = db.client('stuUID6'); const first6 = Object.keys(db.data.bank.ledger.s06).find((id) => !/^u_/.test(id) && db.data.bank.ledger.s06[id].amt > 0 && !db.data.bank.ledger.s06['u_' + id]);
  let bad6 = false; await sc6.set('bank/ledger/s06/u_' + first6, { app: 'check', amt: -5, why: 'x', at: db.now + 1, day: 'd', dn: 1, undo: first6 }).catch(() => { bad6 = true; });
  ok(bad6, '되돌리기 금액을 바꾸면 거절');
  bad6 = false; await sc6.set('bank/ledger/s06/zz', { app: 'check', amt: -1, why: 'x', at: db.now + 1, day: 'd', dn: 1 }).catch(() => { bad6 = true; });
  ok(bad6, '그냥 − 줄은 학생이 못 씀');
  // 선생님이 대신 체크해도 MKL, 풀면 되돌림
  tw.T.go('boards'); await tick(60);
  click(tw, '#p-boards .tab[data-b="' + nb + '"]'); await tick(60);
  click(tw, '#p-boards .stu[data-s="s07"]'); await tick(200);
  const L7 = () => Object.values((db.data.bank.ledger || {}).s07 || {});
  ok(L7().length === 1 && L7()[0].amt === 1 && L7()[0].app === 'check', '선생님 대리 체크 → 학생 MKL +1');
  click(tw, '#p-boards .stu[data-s="s07"]'); await tick(200);
  ok(L7().reduce((t, e) => t + e.amt, 0) === 0 && L7().length === 2, '선생님이 체크를 풀면 되돌림');
  const c1 = () => ({ FB: db.client('stuUID1'), sid: 's01', apps: db.data.bank.apps, daily: (db.data.bank.daily || {}).s01, ledger: (db.data.bank.ledger || {}).s01 });
  ok((await sw.BANK.earn(c1(), 'check', 1, '시험', 'x9')).reason === 'ok' && (await sw.BANK.earn(c1(), 'check', 1, '시험', 'x10')).reason === 'cap', '1번: 세 번째까지 받고, 하루 상한(3)에서 멈춤');
  // 위조 시도
  const dn = Math.floor((db.now + 32400000) / 86400000), sc = db.client('stuUID1');
  const tryUp = async (up) => { let no = false; await sc.update('', up).catch(() => { no = true; }); return no; };
  ok(await tryUp({ 'bank/ledger/s01/f1': { app: 'wonri', amt: 50, why: 'x', at: db.now + 1, day: '2026-01-01', dn }, ['bank/daily/s01/' + dn + '/wonri']: 50 }), '한 번 최대를 넘는 금액은 거절');
  ok(await tryUp({ 'bank/ledger/s01/f2': { app: 'wonri', amt: 5, why: 'x', at: db.now + 1, day: '2020-01-01', dn: dn - 3 }, ['bank/daily/s01/' + (dn - 3) + '/wonri']: 5 }), '날짜(날 번호)를 지어내면 거절');
  ok(await tryUp({ 'bank/ledger/s01/f3': { app: 'wonri', amt: 5, why: 'x', at: db.now + 1, day: '2026-01-01', dn } }), '오늘 합계를 같이 안 올리면 거절');
  ok(await tryUp({ 'bank/ledger/s02/f4': { app: 'wonri', amt: 5, why: 'x', at: db.now + 1, day: '2026-01-01', dn }, ['bank/daily/s02/' + dn + '/wonri']: 5 }), '다른 학생 장부에는 못 씀');
  ok(await tryUp({ 'bank/ledger/s01/f5': { app: 'teacher', amt: 5, why: 'x', at: db.now + 1, day: '2026-01-01', dn }, ['bank/daily/s01/' + dn + '/teacher']: 5 }), '선생님 보너스로 위장하면 거절');
  ok(!(await tryUp({ 'bank/ledger/s01/f6': { app: 'wonri', amt: 5, why: '원정', at: db.now + 1, day: '2026-01-01', dn }, ['bank/daily/s01/' + dn + '/wonri']: 5 })), '정상 원정 적립 +5는 통과');
  let rd = false; await sc.get('bank/ledger/s02').catch(() => { rd = true; });
  ok(rd, '다른 학생 장부는 못 읽음');
  // 선생님 보너스
  tw.T.go('bank'); await tick(80);
  click(tw, '#bseg [data-v="acct"]'); await tick(60);
  click(tw, '#bbody [data-g="s01"]'); await tick();
  click(tw, '.modal #pt [data-p="10"]'); click(tw, '.modal #ok'); await tick(100);
  ok(L1().some((e) => e.app === 'teacher' && e.amt === 10), '선생님 +10 MKL');
  const bal = () => L1().reduce((t, e) => t + e.amt, 0);
  ok(bal() === 18, '잔액 18 (체크 3 + 원정 5 + 선생님 10)');
  click(tw, '#gAll'); await tick(); click(tw, '.modal #pt [data-p="10"]'); click(tw, '.modal #ok'); await tick(100);
  click(tw, '#gAll'); await tick(); click(tw, '.modal #pt [data-p="10"]'); click(tw, '.modal #ok'); await tick(100);
  ok(bal() === 38 && Object.values(db.data.bank.ledger.s05 || {}).filter((e) => e.app === 'teacher').length === 2, '반 전체 +10 두 번 (1번 잔액 38)');
  // 학생: 상점에서 간식 사기
  click(sw, '#tabs .tab[data-t="mkl"]'); await tick(80);
  ok(/38/.test(sw.document.querySelector('.mkl-bal').textContent), '학생 MKL 탭에 잔액 38');
  ok(sw.document.querySelectorAll('.shop-card').length === 6, '상점 6개 보임 (DJ권·보드게임 대여권은 2026-12-20부터 기본으로 꺼 둠)');
  click(sw, '[data-buy="snack"]'); await confirmAsk(sw); await tick(120);
  const ords = () => Object.values((db.data.bank.orders || {}).s01 || {});
  ok(ords().length === 1 && ords()[0].state === 'wait' && ords()[0].price === 30, '간식 구매 신청 (대기)');
  ok(sw.document.querySelector('[data-buy="snack"]').disabled, '신청 중인 금액을 빼면 잔액이 모자라 또 못 삼');
  let fakeP = false; await sc.set('bank/orders/s01/zz', { item: 'pe_time', name: '체육', price: 1, at: db.now, state: 'wait', pk: '2026-12' }).catch(() => { fakeP = true; });
  ok(fakeP, '가격을 바꿔 신청하면 거절');
  // 교사 승인
  tw.T.go('bank'); click(tw, '#bseg [data-v="orders"]'); await tick(80);
  ok(tw.document.querySelectorAll('#bbody [data-ok]').length === 1, '교사 화면에 대기 신청 1개');
  click(tw, '#bbody [data-ok]'); await tick(120);
  ok(ords()[0].state === 'ok' && bal() === 8, '승인 → 장부 −30 (잔액 8)');
  ok(Object.values(db.data.bank.sold.snack)[0] === 1, '이번 주 간식 재고 1개 사용');
  // 재고 맞추기: 팔린 수가 틀어져 있어도(예전 판·기간 바꿈) 장부에서 다시 세어 고침 + 선생님 상점 카드에 남은 수
  const wk = tw.BANK.periodKey('week');
  await tw.T.FB.update('', { ['bank/sold/snack/' + wk]: null }); await tick(1300);
  ok(db.data.bank.sold.snack[wk] === 1, '팔린 수가 지워져도 장부에서 다시 세어 맞춤');
  click(tw, '#bseg [data-v="shop"]'); await tick(60);
  ok(/남은 4 \/ 5개/.test(tw.document.querySelector('#bbody .shop-grid').textContent), '선생님 상점 카드: 남은 4 / 5개');
  // 환불 → MKL 돌려주고 재고도 다시 참
  {
    const sidB = Object.keys(db.data.bank.ledger).find((x) => Object.values(db.data.bank.ledger[x]).some((e) => e.app === 'shop'));
    const eid = Object.keys(db.data.bank.ledger[sidB]).find((x) => db.data.bank.ledger[sidB][x].app === 'shop');
    const before = tw.BANK.balance(db.data.bank.ledger[sidB]);
    click(tw, '#bseg [data-v="acct"]'); await tick(60);
    tw.document.querySelector('#bbody [data-h="' + sidB + '"]').click(); await tick(60);
    tw.document.querySelector('.modal [data-x="' + eid + '"]').click(); await tick(40);
    tw.document.querySelector('.modal.small .ask-msg').parentNode.querySelector('[data-v="1"]').click(); await tick(1400);
    ok(tw.BANK.balance(db.data.bank.ledger[sidB]) === before + 30 && !((db.data.bank.sold || {}).snack || {})[wk], '구매 환불: +30 돌려주고 재고 다시 5개');
    // 뒤 시험이 그대로 이어지게 되돌림(다시 사서 승인한 것과 같은 상태)
    const rid = Object.keys(db.data.bank.ledger[sidB]).find((x) => /^환불:/.test(db.data.bank.ledger[sidB][x].why));
    await tw.T.FB.update('', { ['bank/ledger/' + sidB + '/' + rid]: null, ['bank/orders/' + sidB + '/' + db.data.bank.ledger[sidB][eid].ref + '/state']: 'ok' }); await tick(1300);
    ok(db.data.bank.sold.snack[wk] === 1, '(되돌림) 다시 1개 팔림');
    const mm = tw.document.querySelector('.modal-bg'); if (mm) mm.remove();
    click(tw, '#bseg [data-v="orders"]'); await tick(40);
  }
  // 모둠점수 품목 → 승인하면 오늘 보너스 자동
  await tw.T.FB.update('', { ['bank/ledger/s04/t1']: { app: 'teacher', amt: 50, why: 'x', at: db.now, day: '2026-12-06', dn } });
  const sw4 = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/student.js'], db.client('stuUID4'));
  await tick(100); click(sw4, '.name-btn[data-s="s04"]'); await tick(60);
  '3691'.split('').forEach((k) => click(sw4, '.pad button[data-k="' + k + '"]')); await tick(40);
  '3691'.split('').forEach((k) => click(sw4, '.pad button[data-k="' + k + '"]')); await tick(150);
  click(sw4, '#tabs .tab[data-t="mkl"]'); await tick(80);
  click(sw4, '[data-buy="group_point"]'); await confirmAsk(sw4); await tick(120);
  const bonBefore = Object.keys((db.data.bonus || {})[today] || {}).length;
  tw.T.render(); await tick(80);
  click(tw, '#bbody [data-ok]'); await tick(120);
  ok(Object.keys(db.data.bonus[today]).length === bonBefore + 1 && Object.values(db.data.bonus[today]).some((x) => x.s === 's04' && /MKL/.test(x.why)), '모둠점수 품목 승인 → 오늘 보너스 +1 자동');
  // 상점 품목 추가·삭제
  // 명단 화면도 그려져 있을 때(같은 id="add" 단추가 있음) — 상점 단추는 상점 창을, 명단 단추는 학생 창을 열어야 한다
  tw.T.go('roster'); await tick(80); tw.T.go('bank'); await tick(80);
  click(tw, '#bseg [data-v="shop"]'); await tick(60);
  ok(tw.document.querySelectorAll('[id="add"]').length === 2, '(준비) 명단·상점에 같은 id 단추가 함께 있음');
  click(tw, '#p-bank #add'); await tick();
  ok(/품목 추가/.test((tw.document.querySelector('.modal h3') || {}).textContent || ''), '상점 [＋ 품목 추가] → 품목 창 (명단 화면이 그려져 있어도)');
  tw.document.querySelector('.modal #nm').value = '칭찬 스티커'; tw.document.querySelector('.modal #pr').value = '15'; click(tw, '.modal #ok'); await tick(100);
  ok(Object.values(db.data.bank.shop).some((x) => x.name === '칭찬 스티커' && x.price === 15), '상점 품목 추가 (칭찬 스티커 15)');
  click(tw, '#p-roster #add'); await tick();
  ok(!/품목/.test((tw.document.querySelector('.modal h3') || {}).textContent || '') && !!tw.document.querySelector('.modal'), '명단 [＋ 한 명]은 그대로 학생 창');
  { const mm = tw.document.querySelector('.modal-bg'); if (mm) mm.remove(); }
  click(tw, '#bbody [data-d="game_choice"]'); await confirmAsk(tw); await tick(80);
  ok(!db.data.bank.shop.game_choice, '상점 품목 삭제');
  // 🎵🎲 쓰던 반(나중에 더한 기본 품목이 없는 상점)에는 한 번만 넣어 주고, 선생님이 지우면 다시 안 넣는다
  ok(db.data.meta.seed && db.data.meta.seed.shop2 === true, '새 반: 품목 더하기 표시(seed/shop2)만 남김');
  await tw.T.FB.update('', { 'bank/shop/dj': null, 'bank/shop/boardgame': null, 'meta/seed/shop2': null }); tw.T._shop2 = false;
  await tw.T.FB.update('', { 'meta/name': db.data.meta.name || '5학년 1반' }); await tick(120);
  ok(db.data.bank.shop.dj && db.data.bank.shop.dj.price === 20 && db.data.bank.shop.boardgame && db.data.bank.shop.boardgame.stock === 3 && db.data.meta.seed.shop2 === true && Object.values(db.data.bank.shop).some((x) => x.name === '칭찬 스티커'), '쓰던 반 상점에 🎵 DJ권·🎲 보드게임 대여권을 한 번 더함(있던 품목은 그대로)');
  await tw.T.FB.update('', { 'bank/shop/dj': null }); tw.T._shop2 = false;
  await tw.T.FB.update('', { 'meta/name': db.data.meta.name }); await tick(120);
  ok(!db.data.bank.shop.dj, '선생님이 지운 품목은 다시 넣지 않음');
  await tw.T.FB.update('', { 'bank/shop/dj': Object.assign({}, tw.BANK.SHOP.dj) });
  // 앱 상한 바꾸기
  click(tw, '#bseg [data-v="apps"]'); await tick(60);
  tw.document.querySelector('#bbody [data-c="wonri"]').value = '12'; click(tw, '#sv'); await tick(80);
  ok(db.data.bank.apps.wonri.cap === 12, '원정 하루 상한 10 → 12');
  // 목표·시즌 종료
  click(tw, '#bseg [data-v="goal"]'); await tick(60);
  tw.document.getElementById('gt').value = '영화 보기'; tw.document.getElementById('gn').value = '500'; click(tw, '#gs'); await tick(120);
  ok(db.data.bank.goal && db.data.bank.goal.title === '영화 보기' && db.data.bank.goal.now > 0, '반 목표 저장 + 반 전체 합 계산(' + (db.data.bank.goal || {}).now + ')');
  ok(/켜짐/.test(tw.document.getElementById('gst').textContent) && tw.document.getElementById('gx'), '목표 칸: ● 켜짐 표시 + [목표 끄기]');
  click(tw, '#gx'); await confirmAsk(tw); await tick(150);
  ok(db.data.bank.goal == null && /꺼짐/.test(tw.document.getElementById('gst').textContent) && !tw.document.getElementById('gx') && /켜기/.test(tw.document.getElementById('gs').textContent), '끄면 ○ 꺼짐 표시 + [🎯 목표 켜기] 단추로 바뀜');
  tw.document.getElementById('gt').value = '영화 보기'; tw.document.getElementById('gn').value = '500'; click(tw, '#gs'); await tick(150);
  ok(db.data.bank.goal && db.data.bank.goal.title === '영화 보기' && /켜짐/.test(tw.document.getElementById('gst').textContent), '[🎯 목표 켜기]로 다시 켜짐');
  tw.document.getElementById('sk').value = 'S2026';
  click(tw, '#end'); await confirmAsk(tw); await tick(60);
  tw.document.querySelector('.modal #v').value = '시즌 종료'; click(tw, '.modal #ok'); await tick(150);
  await tick(1000);
  ok(!db.data.bank.ledger && db.data.archive && db.data.archive.S2026.bank.ledger.s01, '시즌 종료: 장부를 archive/S2026 으로 옮기고 비움');
  ok(db.data.bank.shop && db.data.bank.apps, '상점·앱 상한은 그대로');


  // ⑫ 📢 알림장 확인 퀴즈: 맞힐 때까지 + 몇 번째에 통과했는지
  console.log('⑫ 알림장 확인 퀴즈');
  tw.T.go('boards'); await tick(60);
  tw.T.boardEditor(null, 'memo'); await tick();
  const md = tw.document.querySelector('.modal');
  const fire = (el, v, ev) => { el.value = v; el.dispatchEvent(new tw.Event(ev || 'input')); };
  ok(!md.querySelector('#quizBox').classList.contains('hidden') && md.querySelector('#bmBox').classList.contains('hidden'), '알림장 종류: 내용 칸·퀴즈 칸이 보임');
  md.querySelector('#bt').value = MD(0) + ' 알림장';
  md.querySelector('#bmL').value = '1. 내일 준비물: 리코더\n2. 수학 익힘책 52쪽';
  fire(md.querySelector('.qz-item[data-n="0"] .qq'), '내일 리코더를 가져와야 한다.');
  click(tw, '.modal #addQ'); await tick();
  click(tw, '.modal .qz-item[data-n="1"] .qt button[data-t="mc"]'); await tick();
  fire(md.querySelector('.qz-item[data-n="1"] .qq'), '수학 익힘책 몇 쪽을 풀까요?');
  ['50쪽', '51쪽', '52쪽'].forEach((v, i) => fire(md.querySelector('.qz-item[data-n="1"] .qo[data-i="' + i + '"]'), v));
  const r2 = md.querySelector('.qz-item[data-n="1"] .qa-b[data-a="2"]'); r2.click();
  ok(r2.classList.contains('on') && md.querySelectorAll('.qz-item[data-n="1"] .qa-b.on').length === 1, '정답 단추: 누른 보기만 정답으로 표시');
  click(tw, '.modal #ok'); await tick(120);
  const mb = Object.keys(db.data.boards).find((x) => db.data.boards[x].title === MD(0) + ' 알림장');
  ok(mb && db.data.boards[mb].kind === 'memo' && /리코더/.test(db.data.boards[mb].memo), '알림장 보드 만들기');
  ok(JSON.stringify(db.data.quizKey[mb]) === JSON.stringify({ q1: 0, q2: 2 }) && db.data.boards[mb].quiz.q2.o.length === 3 && !('a' in db.data.boards[mb].quiz.q1), '정답은 quizKey 에만 (보드에는 보기만)');
  // 알림장을 '수정'해도 정답이 지워지지 않음 (정답 단추를 바꾸면 바뀐 정답으로)
  tw.T.go('boards'); tw.T.openBoard(mb); await tick(60);
  click(tw, '#edit'); await tick(60);
  tw.document.querySelector('.modal .qz-item[data-n="1"] .qa-b[data-a="1"]').click();
  click(tw, '.modal #ok'); await tick(120);
  ok(JSON.stringify(db.data.quizKey[mb]) === JSON.stringify({ q1: 0, q2: 1 }), '알림장 수정: 정답이 그대로 남고 바꾼 정답이 저장됨');
  tw.T.openBoard(mb); await tick(40); click(tw, '#edit'); await tick(60);
  tw.document.querySelector('.modal .qz-item[data-n="1"] .qa-b[data-a="2"]').click();
  click(tw, '.modal #ok'); await tick(120);
  ok(JSON.stringify(db.data.quizKey[mb]) === JSON.stringify({ q1: 0, q2: 2 }), '다시 수정해도 정답 유지');
  let peek = false; await db.client('stuUID1').get('quizKey/' + mb).catch(() => { peek = true; });
  ok(peek, '학생은 정답(quizKey)을 못 읽음');
  await tick(120);
  click(sw, '#tabs .tab[data-t="' + mb + '"]'); await tick(80);
  ok(/리코더/.test(sw.document.querySelector('.memo-text').textContent) && sw.document.querySelectorAll('.qz-q').length === 2, '학생: 알림장 내용 + 퀴즈 2문제');
  const pickA = (q, i) => click(sw, '.qz-q[data-q="' + q + '"] .qz-o[data-i="' + i + '"]');
  pickA('q1', 0); await tick(); pickA('q2', 0); await tick();
  click(sw, '#qzGo'); await tick(250);
  ok(db.data.quizTry[mb].s01.n === 1 && !(db.data.checks[mb] || {}).s01, '1번째: 하나 틀리면 체크 안 됨');
  ok(sw.document.querySelector('.qz-q[data-q="q1"]').classList.contains('ok') && sw.document.querySelector('.qz-q[data-q="q2"]').classList.contains('no'), '맞은 문제는 ⭕, 틀린 문제는 다시 고르기');
  let cheat = false; await db.client('stuUID1').set('checks/' + mb + '/s01', { d: true, n: 1, at: 5, by: 's' }).catch(() => { cheat = true; });
  ok(cheat, '틀린 답으로 체크를 직접 쓰면 규칙이 거절');
  let down = false; await db.client('stuUID1').set('quizTry/' + mb + '/s01', { n: 1, ans: { q1: 0, q2: 2 }, at: 5 }).catch(() => { down = true; });
  ok(down, '도전 횟수를 줄여 쓸 수 없음');
  pickA('q2', 1); await tick(); click(sw, '#qzGo'); await tick(250);
  ok(db.data.quizTry[mb].s01.n === 2 && !(db.data.checks[mb] || {}).s01, '2번째도 틀림');
  pickA('q2', 2); await tick(); click(sw, '#qzGo'); await tick(300);
  ok(db.data.checks[mb].s01.d === true && db.data.checks[mb].s01.n === 3 && db.data.quizTry[mb].s01.n === 3, '3번째에 다 맞혀 통과 (n=3 기록)');
  ok(/3번 만에 통과/.test(sw.document.querySelector('.quiz-pass').textContent), '학생 화면: 3번 만에 통과!');
  tw.T.render(); await tick(60);
  ok(/3번째 통과/.test(tw.document.querySelector('.stu[data-s="s01"]').textContent) && /한 번에 통과 0명/.test(tw.document.body.textContent), '선생님 화면: 몇 번째 통과 + 한 번에 통과 수');

  // ⑬ 알림장 붙여 넣기 → 퀴즈 자동(가짜 Gemini) → 제목·날짜 자동 → 올리면 지난 알림장은 보관
  console.log('⑬ 알림장 퀴즈 자동 만들기');
  let aiCalls = 0, aiBody = '';
  tw.fetch = async (url, opt) => {
    if (/catalog\.json/.test(url)) return { ok: false, json: async () => [] };   // 📚 링크 칸의 학습지 목록은 세지 않음
    aiCalls++; aiBody = String(opt && opt.body || '');
    const qs = [{ type: 'mc', q: '월요일 1교시는 무엇일까요?', options: ['체육', '국어', '영어', '수학'], answer: 0 },
      { type: 'ox', q: '방송 조회는 8시 45분에 시작한다.', answer: true }, { type: 'ox', q: '기침은 손바닥으로 가린다.', answer: false }];
    return { ok: /generativelanguage/.test(url), status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ questions: qs }) }] } }] }) };
  };
  tw.T.memoPost(); await tick();
  let md2 = tw.document.querySelector('.modal');
  fire(md2.querySelector('#bmL'), MD(1) + ' 금요일\n' + '1️⃣ 월요일 시간표 : 체육, 국어, 영어, 수학\n방송 조회 8시 45분\n기침은 옷소매로 가리기');
  await tick(1500);
  ok(aiCalls === 0 && /Gemini API 키/.test(md2.querySelector('#aiSt').textContent), '키가 없으면 AI 를 부르지 않고 안내');
  click(tw, '.modal [data-close]'); await tick();
  await tw.T.save('tsecret/gemini', 'AIzaTESTKEY_0123456789abcdefghij'); await tick(60);
  let sneak = false; await db.client('stuUID1').get('tsecret/gemini').catch(() => { sneak = true; });
  ok(sneak, '학생은 Gemini 키를 못 읽음');
  tw.T.memoPost(); await tick();
  md2 = tw.document.querySelector('.modal');
  fire(md2.querySelector('#bmL'), MD(1) + ' 금요일\n' + '1️⃣ 월요일 시간표 : 체육, 국어, 영어, 수학\n방송 조회 8시 45분\n기침은 옷소매로 가리기');
  await tick(1600);
  ok(aiCalls === 1 && /월요일 시간표/.test(aiBody), '붙여 넣으면 자동으로 한 번 만들기 (알림장 글만 보냄)');
  ok(md2.querySelectorAll('.qz-item').length === 3 && md2.querySelector('.qz-item .qq').value === '월요일 1교시는 무엇일까요?', '퀴즈 3문제가 편집 칸에 들어옴');
  ok(md2.querySelector('#bt').value === MD(1) + ' 알림장' && md2.querySelector('#bd').value === YMD(1), '제목·날짜를 알림장 첫머리에서 자동으로');
  // ⏰ 새 알림장 기본 = 그 날짜(해당일) 12:10 예약 게시. 날짜를 지난 시각 쪽(오늘 — 시험 시계는 오후 1시)으로 바꾸면 예약이 꺼지고, 다시 내일로 바꾸면 켜진다
  ok(md2.querySelector('#schOn').checked && md2.querySelector('#schAt').value === YMD(1) + 'T12:10', '새 알림장: 예약 게시가 기본으로 켜지고 시각은 그 날짜 12:10');
  fire(md2.querySelector('#bd'), YMD(0)); md2.querySelector('#bd').dispatchEvent(new tw.Event('change')); 
  ok(!md2.querySelector('#schOn').checked && md2.querySelector('#schAt').value === YMD(0) + 'T12:10', '그 날짜 12:10 이 이미 지났으면 예약을 끄고 바로 올림');
  fire(md2.querySelector('#bd'), YMD(1)); md2.querySelector('#bd').dispatchEvent(new tw.Event('change'));
  ok(md2.querySelector('#schOn').checked, '날짜를 바꾸면 예약 시각도 따라감');
  md2.querySelector('#schOn').checked = false; md2.querySelector('#schOn').dispatchEvent(new tw.Event('change'));   // 이 시험은 바로 올리기
  fire(md2.querySelector('#bd'), YMD(1)); md2.querySelector('#bd').dispatchEvent(new tw.Event('change'));
  ok(!md2.querySelector('#schOn').checked, '선생님이 예약 칸을 직접 만진 뒤에는 건드리지 않음');
  click(tw, '.modal #ok'); await tick(150);
  const mb2 = Object.keys(db.data.boards).find((x) => db.data.boards[x].title === MD(1) + ' 알림장');
  const k2 = db.data.quizKey[mb2] || {}, qz2 = db.data.boards[mb2].quiz;
  ok(qz2.q1.o[k2.q1] === '체육' && k2.q2 === 0 && k2.q3 === 1, '정답이 맞게 저장 (보기를 섞어도 정답 따라감)');
  ok(db.data.boards[mb].archived === true && !db.data.boards[mb2].archived, '새 알림장을 올리면 지난 알림장은 보관');
  ok(aiCalls === 1, '저장할 때 다시 부르지 않음 (한 번 만든 퀴즈를 모두에게)');

  // ⑭ ⏰ 예약 게시 + 📅 지난 알림장 드롭다운
  console.log('⑭ 예약 게시·지난 알림장');
  tw.fetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ questions: [{ type: 'ox', q: '수요일에 미술이 있다.', answer: true }] }) }] } }] }) });
  tw.T.memoPost(); await tick();
  let md3 = tw.document.querySelector('.modal');
  fire(md3.querySelector('#bmL'), MD(2) + ' 화요일\n' + '수요일 시간표: 미술, 국어\n준비물: 물감');
  await tick(1600);
  md3.querySelector('#schOn').checked = true;
  const later = Date.now() + 3600000, ld = new Date(later);
  md3.querySelector('#schAt').value = ld.getFullYear() + '-' + String(ld.getMonth() + 1).padStart(2, '0') + '-' + String(ld.getDate()).padStart(2, '0') + 'T' + String(ld.getHours()).padStart(2, '0') + ':' + String(ld.getMinutes()).padStart(2, '0');
  click(tw, '.modal #ok'); await tick(150);
  const mb3 = Object.keys(db.data.boards).find((x) => db.data.boards[x].title === MD(2) + ' 알림장');
  ok(mb3 && db.data.boards[mb3].pubAt > Date.now() && db.data.boards[mb3].archOld === true && !db.data.boards[mb2].archived, '예약 저장: pubAt + 지난 알림장은 아직 보관 안 함');
  ok(/게시 예정/.test(tw.document.body.textContent), '선생님 화면: ⏰ 게시 예정 표시');
  await tick(100);
  const tabTitles = () => [...sw.document.querySelectorAll('#tabs .tab')].map((t) => t.textContent).join('|');
  ok(!tabTitles().includes(MD(2) + ' 알림장') && tabTitles().includes(MD(1) + ' 알림장'), '학생: 예약 시각 전에는 안 보이고 어제 알림장이 그대로');
  let early = false; await db.client('stuUID1').set('quizTry/' + mb3 + '/s01', { n: 1, ans: { q1: 0 }, at: 5 }).catch(() => { early = true; });
  ok(early, '예약 시각 전에는 퀴즈를 낼 수 없음(규칙)');
  // 시각이 지났다고 치기
  await tw.T.save('boards/' + mb3 + '/pubAt', Date.now() - 1000); await tick(120);
  tw.T.render(); await tick(150);
  ok(db.data.boards[mb2].archived === true && !('archOld' in db.data.boards[mb3]), '게시되면 지난 알림장 보관 (선생님 화면이 정리)');
  sw.document.querySelector('#tabs .tab') && null;
  await tick(100);
  ok(tabTitles().includes(MD(2) + ' 알림장') && !tabTitles().includes(MD(1) + ' 알림장'), '학생: 새 알림장 탭이 나타나고 지난 것은 탭에서 빠짐');
  click(sw, '#tabs .tab[data-t="' + mb3 + '"]'); await tick(80);
  const sel = sw.document.querySelector('#memoSel');
  ok(sel && sel.options.length === 3 && /최신/.test(sel.options[0].textContent), '📅 지난 알림장 목록 (최신 + 지난 2개)');
  sel.value = mb; sel.dispatchEvent(new sw.Event('change')); await tick(120);
  ok(/리코더/.test(sw.document.querySelector('.memo-text').textContent) && /3번 만에 통과/.test(sw.document.body.textContent), '지난 알림장을 고르면 그 내용과 내 통과 기록이 보임');

  // ⏰ 예약 게시는 모든 보드에서(매일 보드만 빼고) — 알림장이 아닌 보드는 기본으로 꺼져 있고 기본 시각도 없다
  {
    tw.T.boardEditor(null, 'milk'); await tick();
    ok(tw.document.querySelector('.modal #schBox').classList.contains('hidden'), '매일 보드: 예약 게시 칸 없음');
    click(tw, '.modal [data-close]'); await tick();
    tw.T.boardEditor(null, 'hw'); await tick();
    const mh = tw.document.querySelector('.modal');
    ok(!mh.querySelector('#schBox').classList.contains('hidden') && !mh.querySelector('#schOn').checked && mh.querySelector('#schAt').value === '', '과제 보드: 예약 게시 칸이 있고 기본은 꺼짐·시각 비어 있음');
    mh.querySelector('#bt').value = '예약 과제';
    mh.querySelector('#schOn').checked = true; mh.querySelector('#schOn').dispatchEvent(new tw.Event('change'));
    click(tw, '.modal #ok'); await tick(80);
    ok(!Object.values(db.data.boards).some((x) => x.title === '예약 과제'), '시각 없이 예약만 켜면 저장 안 됨(시각을 고르라고 안내)');
    const l2 = new Date(Date.now() + 3600000);
    mh.querySelector('#schAt').value = l2.getFullYear() + '-' + String(l2.getMonth() + 1).padStart(2, '0') + '-' + String(l2.getDate()).padStart(2, '0') + 'T' + String(l2.getHours()).padStart(2, '0') + ':' + String(l2.getMinutes()).padStart(2, '0');
    click(tw, '.modal #ok'); await tick(150);
    const hb = Object.keys(db.data.boards).find((x) => db.data.boards[x].title === '예약 과제');
    ok(hb && db.data.boards[hb].pubAt > Date.now() && db.data.boards[hb].kind === 'hw', '과제 보드 예약 저장(pubAt)');
    await tick(100);
    ok(![...sw.document.querySelectorAll('#tabs .tab, #subtabs .tab')].some((t) => /예약 과제/.test(t.textContent)), '학생: 예약 시각 전에는 과제 보드가 안 보임');
    let no = false; await db.client('stuUID1').set('checks/' + hb + '/s01', { d: true, at: 5, by: 's' }).catch(() => { no = true; });
    ok(no, '예약 시각 전에는 학생 체크를 규칙이 거절');
    ok(tw.dayBoards(db.data.boards, db.data.days, db.data.boards[hb].date).indexOf(hb) < 0, '게시 전 예약 보드는 모둠 점수에 안 들어감');
    await tw.T.FB.update('', { ['boards/' + hb + '/pubAt']: Date.now() - 1000 }); await tick(150);
    ok(tw.dayBoards(db.data.boards, db.data.days, db.data.boards[hb].date).indexOf(hb) >= 0, '게시 시각이 지나면 점수에 들어감');
    await tw.T.FB.update('', { ['boards/' + hb]: null }); await tick(80);
  }

  // ⑮ 예전 판이 미리 만든 PIN(pinset 없음) → 선생님 화면이 열릴 때 정리 → 학생이 직접 정할 수 있음
  console.log('⑮ 예전 PIN 정리');
  await tw.T.save('pins/s03', '4821'); await tick(60);
  const keepN = Object.keys(db.data.pinset || {}).length;
  ok(db.data.pins.s03 === '4821' && !(db.data.pinset || {}).s03, '준비: s03 에 pinset 없는 PIN (예전 판)');
  await tw.T._fixPins(); await tick(60);
  ok(!db.data.pins.s03 && Object.keys(db.data.pinset || {}).length === keepN && Object.keys(db.data.pinset).every((k) => db.data.pins[k]), 'pinset 없는 PIN 만 지우고, 학생이 정한 PIN 은 그대로');
  let canSet = true; await db.client('stuUID3').update('', { 'pins/s03': '5827', 'pinset/s03': true, 'bind/stuUID3': { s: 's03', p: '5827' } }).catch(() => { canSet = false; });
  ok(canSet && db.data.pinset.s03 === true, '정리 뒤 학생이 직접 PIN 을 정할 수 있음');

  // ⑯ 📷 증빙 사진 여러 장 (최대 5장)
  console.log('⑯ 증빙 사진 여러 장');
  const pb = Object.keys(db.data.boards).find((x) => db.data.boards[x].kind === 'hw' && !db.data.boards[x].daily && !db.data.boards[x].closed && !db.data.boards[x].archived);
  await tw.T.save('boards/' + pb + '/proof', 'opt'); await tick(40);
  const px = 'data:image/jpeg;base64,AAAA';
  let multiOk = true; await db.client('stuUID1').update('', { ['proofs/' + pb + '/s01']: { at: Date.now(), img: true, n: 2 }, ['proofImg/' + pb + '/s01']: { p1: px + '1', p2: px + '2' } }).catch(() => { multiOk = false; });
  ok(multiOk, '사진 2장 올리기');
  let six = false; await db.client('stuUID1').set('proofImg/' + pb + '/s01', { p1: px, p6: px }).catch(() => { six = true; });
  ok(six, '6번째 칸(p6)은 거절');
  ok(sw.imgList('x').length === 1 && sw.imgList({ p1: 'a', p3: 'c' }).join() === 'a,c' && sw.imgList(null).length === 0, '예전 한 장(글자)도 그대로 읽힘');
  await tick(60);
  const pbB = Object.assign({ bid: pb }, db.data.boards[pb]);
  tw.T.go('boards'); await tick(40);
  click(tw, '#p-boards .tab[data-b="' + pb + '"]');
  await tick(60);
  const pfBadge = tw.document.querySelector('.stu[data-s="s01"] .pf-badge');
  if (pfBadge) { pfBadge.click(); await tick(150); }
  ok(pfBadge && tw.document.querySelectorAll('.modal .pf-big').length === 2, '선생님 증빙 보기: 사진 2장');
  tw.document.querySelectorAll('.modal-bg').forEach((x) => x.remove());

  // ⑩ 쉬는 날 잠금: 오늘을 선생님 쉬는 날로 정하면 학생 단추가 잠기고 저장도 안 됨
  console.log('⑪ 바로가기 설정');
  await tw.T.save('meta/hub/bell', false); await tw.T.save('meta/hub/code', 'ABC'); await tick(150);
  const hubs = [...sw.document.querySelectorAll('#hub .hub-btn')];
  ok(hubs.length === 6 && hubs.some((a) => /monstudy\/\?code=ABC/.test(a.href)) && hubs.some((a) => /teamgamewagle\/$/.test(a.href)), '골든벨 숨김 + 몽몽 카드섬 반 코드 붙음 + 팀게임 참가');
  await tw.T.save('meta/thub/team', false); await tick(150);
  ok(tw.document.getElementById('extTeam').hidden === true && tw.document.getElementById('extBell').hidden === false, '선생님 메뉴: 팀게임 바로가기 끄기');
  // 설정 화면은 보이는 값이 그대로면 다시 그리지 않는다 (API 키 칸 깜빡임 막기)
  tw.T.go('settings'); await tick(120);
  const gk1 = tw.document.getElementById('gk');
  await tw.T.save('seats/2099-01', { cols: 2, pairs: ['|'], at: 1 }); await tick(150);
  ok(gk1 && tw.document.getElementById('gk') === gk1, '설정: 상관없는 데이터가 바뀌어도 API 키 칸을 다시 만들지 않음');
  await tw.T.save('meta/thub/team', null); await tick(150);
  ok(tw.document.getElementById('gk') !== gk1 && tw.document.querySelector('[data-thub="team"]').checked, '설정: 바로가기를 바꾸면 다시 그림');
  await tw.T.save('seats/2099-01', null); tw.T.go('boards'); await tick(60);
  console.log('⑩ 쉬는 날');
  const tday = tw.todayStr();
  await tw.T.save('meta/allowOff', null); await tw.T.save('meta/off', tday + ' 재량휴업일'); await tick(200);
  click(sw, '#tabs .tab[data-t="' + milk + '"]'); await tick(80);
  const offBefore = JSON.stringify(db.data.days || {});
  const bcEl = sw.document.getElementById('bc');
  ok(!bcEl || bcEl.disabled || /쉬는 날/.test(sw.document.body.textContent), '쉬는 날: 학생 체크 단추 잠김·안내 (' + (offV || '평일') + ')');
  if (bcEl) { bcEl.disabled = false; bcEl.click(); await tick(80); }
  ok(JSON.stringify(db.data.days || {}) === offBefore, '쉬는 날: 눌러도 저장 안 됨');

  const arr2 = (x) => Array.isArray(x) ? x : Object.values(x || {});
  // ⑰ 📚 지난 점수 기록 (교사만, 드롭다운)
  console.log('⑰ 지난 점수 기록');
  await tick(1300);
  const arcT = (db.data.scoreArc || {})[today];
  ok(arcT && arcT.rows.length === 3 && arcT.rows.every((r) => r.max != null && r.name), '점수가 있는 날은 저절로 기록 (scoreArc/' + today + ')');
  let arcSneak = false; await db.client('stuUID1').get('scoreArc').catch(() => { arcSneak = true; });
  ok(arcSneak, '학생은 점수 기록을 못 읽음');
  const ab = Object.keys(db.data.bonus[today] || {}).length;
  await tw.T.save('bonus/' + today + '/xarc', { g: Object.keys(tw.T.groups(M))[0], pts: 5, why: '기록 시험', at: 1 }); await tick(1300);
  ok(arr2(db.data.scoreArc[today].rows).some((r) => (r.bonus || []).some((x) => /기록 시험/.test(x))), '점수가 바뀌면 기록도 따라 바뀜');
  tw.T.go('score'); await tick(80);
  const asel = tw.document.getElementById('sarc');
  ok(asel && asel.querySelectorAll('option[value="' + today + '"]').length === 1, '점수 화면에 📚 지난 점수 드롭다운');
  asel.focus(); tw.T.render(); await tick(60);
  ok(tw.document.getElementById('sarc') === asel, '드롭다운을 연 동안에는 화면을 다시 그리지 않음 (목록이 안 닫힘)');
  const arcW = JSON.stringify(db.data.scoreArc); await tick(1300);
  ok(JSON.stringify(db.data.scoreArc) === arcW, '바뀐 게 없으면 점수 기록을 다시 쓰지 않음');
  asel.value = today; asel.dispatchEvent(new tw.Event('change')); await tick(60);
  ok(/점수 기록/.test(tw.document.getElementById('p-score').textContent) && tw.document.querySelectorAll('#p-score .score-row').length === 3, '드롭다운에서 고르면 그날 기록 보기');
  // 보드·보너스가 지워져도(새 학년 초기화 흉내) 기록은 남는다
  const keepB = db.data.bonus, keepC = db.data.checks, keepD = db.data.days, keepBo = db.data.boards;
  await tw.T.FB.update('', { bonus: null, checks: null, days: null, boards: null }); await tick(1400);
  ok(db.data.scoreArc && db.data.scoreArc[today] && db.data.scoreArc[today].rows.length === 3, '기록이 지워져도 점수 기록은 남음');
  ok(/기록만 남은 날/.test(tw.document.getElementById('p-score').textContent), '기록만 남은 날 안내');
  await tw.T.FB.update('', { bonus: keepB, checks: keepC, days: keepD, boards: keepBo }); await tick(200);
  await tw.T.save('bonus/' + today + '/xarc', null); await tick(60);
  click(tw, '#p-score #back'); await tick(40);

  // ⑱ 👀 이중 확인 (잔반 통과: 학생 체크 + 선생님 확인)
  console.log('⑱ 이중 확인 (잔반 통과)');
  await tw.T.save('meta/off', null); await tw.T.save('meta/allowOff', true); await tick(100);
  ok(tw.DEFAULT_TYPES.lunch.dual === true, '기본 종류: 잔반 통과는 이중 확인');
  const capOld = db.data.bank.apps.check.cap; await tw.T.save('bank/apps/check/cap', 99);
  const lb = 'blunch', lref = (sid) => Object.values((db.data.bank.ledger || {})[sid] || {}).filter((e) => e.ref === 'board:' + lb);
  await tw.T.save('boards/' + lb, { title: '잔반 통과', kind: 'hw', emoji: '🍱', done: '😋', sound: 'yum', daily: true, proof: 'none', type: 'lunch', date: today, month: M, created: 1, order: -1 });
  await tw.T.save('days/' + lb + '/2026-12-01/s02', { d: true, at: 5, by: 's' }); await tick(60);
  // 예전 반: 잔반 보드에 한 번만 이중 확인을 켠다
  tw.T._dualSeeded = false; await tw.T.save('meta/seed/dual', null); await tick(120);
  ok(db.data.boards[lb].dual === true && db.data.boards[lb].dualFrom === today, '예전 반의 잔반 보드에 이중 확인이 켜짐 (dualAt)');
  ok(tw.cellScore(db.data.boards[lb], db.data.days[lb]['2026-12-01'].s02, '2026-12-01').got === 1, '켜기 전 기록은 그대로 인정 (지난 점수 안 바뀜)');
  click(sw, '#tabs .tab[data-t="' + lb + '"]'); await tick(60);
  click(sw, '#bc'); await tick(120);
  const lc = () => ((db.data.days[lb] || {})[today] || {}).s01 || {};
  ok(lc().d === true && !lc().t, '학생 체크만 저장 (선생님 확인 없음)');
  ok(tw.cellScore(db.data.boards[lb], lc(), today).got === 0, '학생 체크만으로는 인정 안 됨');
  ok(/선생님 확인을 기다려요/.test(sw.document.getElementById('view').textContent), '학생 화면: 확인 기다림');
  ok(lref('s01').length === 0, '확인 전에는 MKL 없음');
  let forge = false; await db.client('stuUID1').set('days/' + lb + '/' + today + '/s01', { d: true, t: true, at: db.now, by: 's' }).catch(() => { forge = true; });
  ok(forge, '학생이 선생님 확인(t)을 직접 쓰면 거절');
  tw.T.go('boards'); await tick(40); click(tw, '#p-boards .tab[data-b="' + lb + '"]'); await tick(80);
  ok(tw.document.querySelectorAll('#p-boards .stu.ask').length === 1 && /확인해 주세요/.test(tw.document.getElementById('p-boards').textContent), '선생님 화면: 🙋 확인해 주세요 칸');
  click(tw, '#okAll'); await tick(300);
  ok(lc().d === true && lc().t === true, '👀 모두 확인 → 학생 체크 + 선생님 확인');
  ok(tw.cellScore(db.data.boards[lb], lc(), today).got === 1, '둘 다 있으면 인정');
  ok(lref('s01').filter((e) => e.amt > 0).length === 1, '확인되면 MKL +1');
  await tick(200);
  ok(/통과!/.test(sw.document.getElementById('view').textContent) && sw.document.getElementById('bc').disabled, '학생 화면: 통과! (스스로 못 풂)');
  let undo = false; await db.client('stuUID1').set('days/' + lb + '/' + today + '/s01', { d: false, at: db.now, by: 's' }).catch(() => { undo = true; });
  ok(undo && lc().t === true, '학생이 선생님 확인을 지우는 쓰기는 거절');
  // 선생님이 먼저 확인 → 학생이 나중에 체크해도 통과
  tw.document.querySelector('#p-boards .stu[data-s="s01"]').click(); await tick(300);
  ok(lc().d === true && !lc().t && lref('s01').some((e) => e.amt < 0), '선생님 확인 풀기 → 인정 취소·MKL 되돌림');
  tw.document.querySelector('#p-boards .stu[data-s="s01"]').click(); await tick(300);
  ok(lc().t === true && tw.cellScore(db.data.boards[lb], lc(), today).got === 1, '다시 확인 → 인정');
  // 선생님 확인이 우선: 학생이 체크를 안 해도 선생님이 누르면 통과
  tw.document.querySelector('#p-boards .stu[data-s="s02"]').click(); await tick(300);
  const l2 = ((db.data.days[lb] || {})[today] || {}).s02 || {};
  ok(l2.t === true && l2.d !== true && tw.cellScore(db.data.boards[lb], l2, today).got === 1, '학생 체크 없이 선생님 확인만으로 통과 (선생님 우선)');
  ok(lref('s02').filter((e) => e.amt > 0).length === 1, '선생님 통과도 MKL +1');
  await tw.T.save('bank/apps/check/cap', capOld); await tick(40);

  // ⑲ ⏰ 매일 보드 체크 시간
  console.log('⑲ 매일 보드 체크 시간');
  {
    const hk = Math.floor(((Date.now() + 32400000) % 86400000) / 3600000);   // 지금 한국 시각(시)
    const mb = 'bmilkh';
    await tw.T.save('meta/off', null); await tw.T.save('meta/allowOff', true);
    await tw.T.save('boards/' + mb, { title: '우유2', kind: 'hw', emoji: '🥛', done: '😋', daily: true, proof: 'none', type: 'milk', date: today, month: M, created: 1, order: -2 });
    // 지금이 '닫힌' 시간이 되게
    const shut = hk >= 22 ? { on: true, open: 1, close: 2 } : { on: true, open: hk + 1, close: Math.min(24, hk + 2) };
    await tw.T.save('meta/dayHours', shut); await tick(80);
    let deny = false; await db.client('stuUID1').set('days/' + mb + '/' + today + '/s01', { d: true, at: db.now, by: 's' }).catch(() => { deny = true; });
    ok(deny, '체크 시간 밖에는 규칙이 학생 쓰기를 거절');
    click(sw, '#tabs .tab[data-t="' + mb + '"]'); await tick(60);
    const bc = sw.document.getElementById('bc');
    ok(bc && bc.disabled && /⏰/.test(sw.document.getElementById('view').textContent), '학생 화면: 단추 잠금 + ⏰ 안내');
    tw.T.go('boards'); await tick(30); click(tw, '#p-boards .tab[data-b="' + mb + '"]'); await tick(60);
    click(tw, '#p-boards .stu[data-s="s03"]'); await tick(120);
    ok(((db.data.days[mb] || {})[today] || {}).s03 && db.data.days[mb][today].s03.d === true, '선생님 대리 체크는 시간 밖에도 됨');
    // 지금이 '열린' 시간이 되게
    await tw.T.save('meta/dayHours', { on: true, open: hk, close: Math.min(24, hk + 1) }); await tick(80);
    let okW = true; await db.client('stuUID1').set('days/' + mb + '/' + today + '/s01', { d: true, at: db.now, by: 's' }).catch(() => { okW = false; });
    ok(okW, '체크 시간 안에는 학생 쓰기 됨');
    await tw.T.save('meta/dayHours/on', false); await tw.T.save('boards/' + mb, null); await tw.T.save('days/' + mb, null); await tick(40);
  }

  // ⑳ 📢 날짜가 지난 알림장은 탭에서 빠짐
  console.log('⑳ 날짜 지난 알림장');
  {
    const memos = Object.keys(db.data.boards).filter((k) => db.data.boards[k].kind === 'memo');
    const up = {}; memos.forEach((k) => { up['boards/' + k + '/date'] = YMD(-1); up['boards/' + k + '/pubAt'] = null; up['boards/' + k + '/archOld'] = null; });
    await tw.T.FB.update('', up); await tick(60);
    tw.T.go('boards'); tw.T.render(); await tick(120);
    ok(memos.every((k) => db.data.boards[k].archived === true), '선생님 화면이 열리면 어제 날짜 알림장은 보관');
    await tick(80);
    const tt = Array.from(sw.document.querySelectorAll('#tabs .tab')).map((t) => t.textContent).join('|');
    ok(!memos.some((k) => tt.includes(db.data.boards[k].title)) && /지난 알림장/.test(tt), '학생: 알림장 탭은 빠지고 📅 지난 알림장 탭');
    click(sw, '#tabs .tab[data-t="memos"]'); await tick(60);
    ok(/memo-text/.test(sw.document.getElementById('view').innerHTML), '📅 지난 알림장에서 알림장 내용이 보임');
  }

  // ㉑ 🗂️ 2단 탭: 같은 종류(과제 제출) 보드가 둘이면 윗줄은 묶음 하나, 누르면 아랫줄에 두 보드
  console.log('㉑ 2단 탭 (종류별 묶음)');
  {
    const ids = ['bgrpA', 'bgrpB'];
    await tw.T.save('boards/' + ids[0], { title: '수학 익힘책', kind: 'hw', emoji: '📝', done: '💯', proof: 'none', type: 'hw', date: today, month: M, created: 1, order: 50 });
    await tw.T.save('boards/' + ids[1], { title: '독서 기록', kind: 'hw', emoji: '📝', done: '💯', proof: 'none', type: 'hw', date: today, month: M, created: 2, order: 51 });
    tw.T.go('boards'); tw.T.render(); await tick(120);
    const hwBoards = Object.keys(db.data.boards).filter((k) => db.data.boards[k].type === 'hw' && !db.data.boards[k].archived && db.data.boards[k].kind === 'hw');
    const cat = tw.document.querySelector('#p-boards .tabs.cats .tab[data-c="t:hw"]');
    ok(cat && !tw.document.querySelector('#p-boards .tabs.cats .tab[data-b="' + ids[0] + '"]'), '선생님: 윗줄에는 과제 제출 묶음 하나 (▾)');
    cat.click(); await tick(80);
    const subB = () => Array.from(tw.document.querySelectorAll('#p-boards .tabs.sub .tab[data-b]')).map((t) => t.dataset.b);
    ok(subB().length === hwBoards.length && ids.every((k) => subB().includes(k)), '선생님: 묶음을 누르면 아랫줄에 그 종류 보드가 모두');
    tw.T.openBoard(ids[1]); await tick(80);
    const before = subB().indexOf(ids[1]);
    click(tw, '#mvL'); await tick(80);
    ok(subB().indexOf(ids[1]) === before - 1 && tw.document.querySelector('#p-boards .tabs.cats .tab[data-c="t:hw"]'), '선생님: ◀ 는 묶음 안에서 순서만 바꿈');
    await tick(80);
    const scat = sw.document.querySelector('#tabs .tab[data-c="t:hw"]');
    ok(scat && /과제 제출/.test(scat.textContent) && !sw.document.querySelector('#tabs .tab[data-t="' + ids[0] + '"]'), '학생: 윗줄에 과제 제출 묶음 하나');
    scat.click(); await tick(60);
    const sub = sw.document.getElementById('subtabs');
    ok(sub && !sub.hidden && sub.querySelector('.tab[data-t="' + ids[0] + '"]') && sub.querySelector('.tab[data-t="' + ids[1] + '"]'), '학생: 묶음을 누르면 아랫줄에 보드들');
    click(sw, '#subtabs .tab[data-t="' + ids[0] + '"]'); await tick(60);
    ok(/수학 익힘책/.test(sw.document.getElementById('view').textContent), '학생: 아랫줄 보드를 누르면 그 보드');
    click(sw, '#tabs .tab[data-t="team"]'); await tick(60);
    ok(sw.document.getElementById('subtabs').hidden, '학생: 다른 탭으로 가면 아랫줄 숨김');
    sw.document.querySelector('#tabs .tab[data-c="t:hw"]').click(); await tick(60);
    ok(sw.document.querySelector('#subtabs .tab.on[data-t="' + ids[0] + '"]'), '학생: 묶음을 다시 누르면 마지막에 보던 보드');
  }

  // ㉒ 📋 출석부: 기록이 없으면 출석 · 결석(여러 날·쉬는 날 빼기·묶어 지우기) · 결석자는 모둠 점수 계산에서 빠짐 · 학생은 못 읽음
  console.log('㉒ 출석부 · 결석자 모둠 점수 제외');
  {
    const grp = tw.T.groups(today.slice(0, 7)), g1 = Object.keys(grp)[0];
    const mem = Object.keys(grp[g1].members).filter((x) => db.data.roster[x]);
    const sid = mem[mem.length - 1];
    tw.T.go('att'); await tick(80);
    ok(tw.document.querySelectorAll('#p-att .att-stu').length === 11 && /출석 11명/.test(tw.document.getElementById('p-att').textContent), '처음엔 모두 출석 (11명)');
    const before = tw.dayScores(db.data.boards, db.data.checks, db.data.days, grp, db.data.roster, (db.data.bonus || {})[today], today, db.data.att).find((r) => r.gid === g1);
    const sd = tw.studentDay(db.data.boards, db.data.checks, db.data.days, sid, today);
    tw.document.querySelector('#p-att .att-stu[data-s="' + sid + '"]').click(); await tick();
    click(tw, '.modal #at [data-t="abs"]');
    click(tw, '.modal [data-q="교외체험학습"]');
    tw.document.querySelector('.modal #au').value = YMD(4);
    click(tw, '.modal #aok'); await tick(100);
    const A = db.data.att || {}, x = (A[today] || {})[sid];
    ok(x && x.t === 'abs' && x.r === 'ok' && x.why === '교외체험학습', '결석 저장: 출석인정결석 · 사유 글');
    const want = [0, 1, 2, 3, 4].map(YMD).filter((d, i) => i === 0 || !tw.offDay(d, {}));
    const got = Object.keys(A).filter((d) => (A[d] || {})[sid]).sort();
    ok(JSON.stringify(got) === JSON.stringify(want) && (want.length === 1 || got.every((d) => A[d][sid].g === x.g)), '여러 날 결석: 쉬는 날은 빼고 ' + want.length + '일, 같은 묶음');
    const after = tw.dayScores(db.data.boards, db.data.checks, db.data.days, grp, db.data.roster, (db.data.bonus || {})[today], today, db.data.att).find((r) => r.gid === g1);
    ok(after.abs === 1 && after.max === before.max - sd.max && after.got === before.got - sd.got, '🤒 결석한 학생 칸은 모둠 계산에서 빠짐 (' + before.got + '/' + before.max + ' → ' + after.got + '/' + after.max + ')');
    ok(tw.studentDay(db.data.boards, db.data.checks, db.data.days, sid, today, db.data.att).abs === true, 'studentDay: 결석 표시');
    tw.T.go('score'); await tick(80);
    ok(/결석 1명 빼고 계산/.test(tw.document.getElementById('p-score').textContent), '점수 화면: 🤒 결석 1명 빼고 계산');
    let denied = false; await db.client('stuUID1').get('att').catch(() => { denied = true; });
    ok(denied, '학생은 출석부를 못 읽음 (사유 보호)');
    let bad = false; await tfb.set('att/' + today + '/s90', { t: 'nap', r: 'sick', at: 1 }).catch(() => { bad = true; });
    // (가짜 FB 는 값 검사를 안 하므로 진짜 규칙 JSON 에 검사가 있는지 확인)
    const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8')).rules.att;
    ok(R && /abs\|late\|early\|out/.test(R.$day.$sid['.validate']) && /hosts/.test(R['.read']), '규칙: att 는 교사만 · 종류/사유 검사');
    if (!bad) await tfb.set('att/' + today + '/s90', null);
    // 지각으로 고쳤다가 출석으로 (결석한 학생과 다른 학생으로 — 모둠은 무작위라 겹칠 수 있음)
    const ls = ['s02', 's03'].find((x) => x !== sid);
    tw.T.go('att'); await tick(80);
    tw.document.querySelector('#p-att .att-stu[data-s="' + ls + '"]').click(); await tick();
    click(tw, '.modal #at [data-t="late"]'); click(tw, '.modal #ar [data-r="sick"]'); click(tw, '.modal #aok'); await tick(80);
    ok(db.data.att[today][ls].t === 'late' && !db.data.att[today][ls].g, '지각 저장 (하루만, 묶음 없음)');
    ok(tw.dayScores(db.data.boards, db.data.checks, db.data.days, grp, db.data.roster, (db.data.bonus || {})[today], today, db.data.att).every((r) => r.abs === (r.gid === g1 ? 1 : 0)), '지각은 점수 계산에 그대로');
    tw.document.querySelector('#p-att .att-stu[data-s="' + ls + '"]').click(); await tick();
    click(tw, '.modal #at [data-t=""]'); click(tw, '.modal #aok'); await tick(80);
    ok(!((db.data.att || {})[today] || {})[ls], '출석으로 고치면 기록이 지워짐');
    // 월별 표
    click(tw, '#p-att .seg [data-v="month"]'); await tick(80);
    // 📄 결석신고서: 창 목록 · 체험학습은 기본으로 안 고름 · 사유가 같은 기간은 한 장 · 저장소·서버에 아무것도 안 씀
    {
      const snap = JSON.stringify(db.data);
      click(tw, '#p-att #aDoc'); await tick();
      const boxes = tw.document.querySelectorAll('.modal #adL [data-i]');
      ok(boxes.length === 1 && !boxes[0].checked && tw.document.querySelector('.modal #adOk').disabled, '📄 신고서 창: 기간 결석 한 줄, 체험학습은 안 골라 둠');
      click(tw, '.modal [data-close]'); await tick();
      click(tw, '#p-att [data-doc]'); await tick();
      ok(/1장/.test(tw.document.querySelector('.modal #adOk').textContent), '📄 줄 단추: 그 결석 한 장이 골라져 있음');
      const dt = tw.document.querySelector('.modal [data-dt]').value;
      ok(dt > want[want.length - 1] && !tw.offDay(dt, {}), '📄 제출 날짜: 결석 뒤 처음 등교하는 날 ' + dt);
      ok(tw.document.querySelector('.modal [data-how]').value === '전화통화', '📄 확인 방법 기본값: 전화통화');
      click(tw, '.modal [data-close]'); await tick();
      ok(JSON.stringify(db.data) === snap, '📄 신고서 창은 읽기만 함');
    }
    ok(tw.document.querySelectorAll('#p-att .att-tbl tbody tr').length === 11 && tw.document.querySelector('#p-att .att-tbl td.att-abs'), '월별 표: 11줄 + 결석 칸 색');
    {
      // 주(월~금) 묶음: 윗줄 colspan 합 = 날짜 칸 수, 주마다 5칸 이하, 주 첫 칸에만 굵은 줄 · 말풍선: 칸에 마우스를 올리면 몇 번 누구·날짜
      const tb = tw.document.querySelector('#p-att .att-tbl'), wk = [...tb.querySelectorAll('thead th.wkh')], dc = [...tb.querySelectorAll('thead th.dcol')];
      ok(wk.length && wk.reduce((n, h) => n + h.colSpan, 0) === dc.length && wk.every((h) => h.colSpan <= 5 || dc.some((h2) => h2.classList.contains('offd'))) && dc.filter((h) => h.classList.contains('wk')).length === wk.length, '월별 표: 주 묶음 ' + wk.length + '개(칸 수 맞음·주 첫 칸 굵은 줄)');
      const r1 = tb.querySelector('tbody tr'), c1 = r1.querySelector('td.ac');
      ok(r1.querySelectorAll('td.ac.wk').length === wk.length && r1.children.length === 2 + dc.length + 7, '월별 표: 학생 줄 칸 수·주 첫 칸');
      c1.dispatchEvent(new tw.MouseEvent('mousemove', { bubbles: true, clientX: 300, clientY: 300 }));
      const tip = tw.document.querySelector('body > .att-tip'), nm = r1.querySelector('td.sticky.n').textContent;
      ok(tip && !tip.hidden && tip.textContent.includes(r1.querySelector('td.sticky').textContent + '번 ' + nm) && /\d+월 \d+일\(.\)/.test(tip.textContent) && tb.querySelector('th.dcol.hc') === dc[0], '월별 표: 마우스를 올리면 말풍선(번호·이름·날짜) + 그 날짜 머리 칸 강조');
      tb.dispatchEvent(new tw.MouseEvent('mouseleave'));
      ok(tip.hidden && !tb.querySelector('th.hc'), '월별 표: 표 밖으로 나가면 말풍선 사라짐');
    }
    // 묶음 한 번에 지우기
    if (want.length > 1) {
      tw.T.attModal(sid, today); await tick();
      click(tw, '.modal #aDelG'); await confirmAsk(tw); await tick(80);
      ok(!Object.keys(db.data.att || {}).some((d) => (db.data.att[d] || {})[sid]), '같이 넣은 날 모두 출석으로');
    }
    // 📅 며칠부터 며칠까지: 내일~5일 뒤 (오늘은 안 넣음) → 다시 열면 기간 그대로 → 시작만 옮기면 빠진 날은 지움
    {
      const has = () => Object.keys(db.data.att || {}).filter((d) => (db.data.att[d] || {})[sid]).sort();
      const school = (a, b) => { const o = []; for (let i = a; i <= b; i++) if (!tw.offDay(YMD(i), {})) o.push(YMD(i)); return o; };
      tw.T.attModal(sid, YMD(1)); await tick();
      click(tw, '.modal #at [data-t="abs"]');
      tw.document.querySelector('.modal #af').value = YMD(3); tw.document.querySelector('.modal #af').dispatchEvent(new tw.Event('change'));
      tw.document.querySelector('.modal #au').value = YMD(2); tw.document.querySelector('.modal #au').dispatchEvent(new tw.Event('change'));
      click(tw, '.modal #aok'); await tick(60);
      ok(!has().length && tw.document.querySelector('.modal'), '끝이 시작보다 앞이면 저장 안 함');
      tw.document.querySelector('.modal #af').value = YMD(1);
      tw.document.querySelector('.modal #au').value = YMD(5); tw.document.querySelector('.modal #au').dispatchEvent(new tw.Event('change'));
      click(tw, '.modal #aok'); await tick(100);
      const w1 = school(1, 5);
      ok(JSON.stringify(has()) === JSON.stringify(w1), '며칠부터 며칠까지: ' + w1.length + '일 (쉬는 날 빼고)');
      if (w1.length > 1) {
        tw.T.attModal(sid, w1[w1.length - 1]); await tick();
        ok(tw.document.querySelector('.modal #af').value === w1[0] && tw.document.querySelector('.modal #au').value === w1[w1.length - 1], '다시 열면 기간이 그대로');
        tw.document.querySelector('.modal #af').value = w1[1]; tw.document.querySelector('.modal #af').dispatchEvent(new tw.Event('change'));
        click(tw, '.modal #aok'); await tick(100);
        ok(JSON.stringify(has()) === JSON.stringify(w1.slice(1)) && has().every((d) => db.data.att[d][sid].g === db.data.att[has()[0]][sid].g), '시작을 옮기면 빠진 날은 지워지고 한 묶음');
        tw.T.attModal(sid, has()[0]); await tick();
        click(tw, '.modal #aDel'); await tick(80);
        ok(JSON.stringify(has()) === JSON.stringify(w1.slice(2)), '🗑 이날만 지우기');
      }
      if (has().length > 1) { tw.T.attModal(sid, has()[0]); await tick(); click(tw, '.modal #aDelG'); await confirmAsk(tw); await tick(80); }
      else if (has().length) { tw.T.attModal(sid, has()[0]); await tick(); click(tw, '.modal #aDel'); await tick(80); }
      ok(!has().length, '🗑 기간 모두 지우기');
      // 목록의 🗑
      tw.T.attModal(sid, today); await tick(); click(tw, '.modal #at [data-t="late"]'); click(tw, '.modal #aok'); await tick(80);
      tw.T.go('att'); click(tw, '#p-att .seg [data-v="day"]'); await tick(80);
      const del = tw.document.querySelector('#p-att [data-del="' + sid + '|' + today + '"]');
      ok(!!del, '이날 기록 목록에 🗑');
      del.click(); await confirmAsk(tw); await tick(80);
      ok(!has().length, '목록 🗑 으로 지우기');
    }
    // 다시 오늘만 결석으로 두고 보드 화면 표시 확인
    tw.T.attModal(sid, today); await tick(); click(tw, '.modal #at [data-t="abs"]'); click(tw, '.modal #aok'); await tick(80);
    tw.T.go('boards'); await tick(80);
    tw.T.openBoard(milk); await tick(80);
    const cell = tw.document.querySelector('#p-boards .stu[data-s="' + sid + '"]');
    ok(cell && (/결석/.test(cell.textContent) || cell.classList.contains('done')), '체크보드 학생 칸에 🤒 결석 표시');
  }

  // ㉓ 🔗 보드 링크: 편집 창에서 이름 + 주소(https 없이 넣어도 붙여 줌) → 선생님·학생 보드에 단추
  console.log('㉓ 보드 링크 단추');
  {
    tw.T.boardEditor(null, 'hw'); await tick();
    tw.document.querySelector('.modal #bt').value = '클래스카드 단어';
    const fillL = (n, a, b) => { const r = tw.document.querySelectorAll('.modal #links .link-row2')[n]; r.querySelector('.ln').value = a; r.querySelector('.ln').dispatchEvent(new tw.Event('input')); r.querySelector('.lu').value = b; r.querySelector('.lu').dispatchEvent(new tw.Event('input')); };
    fillL(0, '클래스카드 과제', 'www.classcard.net/set/123');
    click(tw, '.modal #addL'); fillL(1, '', '공유: 영상 보기 https://youtu.be/abc');
    click(tw, '.modal #addL'); click(tw, '.modal #addL');
    ok(tw.document.querySelectorAll('.modal #links .link-row').length === 3 && tw.document.querySelector('.modal #addL').disabled, '링크는 최대 3개');
    click(tw, '.modal #ok'); await tick(100);
    const lb = Object.keys(db.data.boards).find((k) => db.data.boards[k].title === '클래스카드 단어'), L = db.data.boards[lb].links;
    ok(L && L.l1.n === '클래스카드 과제' && L.l1.u === 'https://www.classcard.net/set/123' && L.l2.n === '링크 열기' && L.l2.u === 'https://youtu.be/abc' && !L.l3, '저장: 주소 다듬기 · 이름 없으면 "링크 열기" · 빈 칸 빼기');
    tw.T.openBoard(lb); await tick(80);
    const ta = tw.document.querySelectorAll('#p-boards .b-links a.link-btn');
    ok(ta.length === 2 && ta[0].getAttribute('target') === '_blank' && ta[0].href === 'https://www.classcard.net/set/123', '선생님 보드에 링크 단추 (새 탭)');
    await tick(80);
    click(sw, '#tabs .tab[data-t="' + lb + '"]'); await tick(60);
    const sa = sw.document.querySelectorAll('#view .b-links a.link-btn');
    ok(sa.length === 2 && /클래스카드 과제/.test(sa[0].textContent) && sa[1].href === 'https://youtu.be/abc' && sa[0].rel === 'noopener', '학생 보드에 링크 단추 (누르면 그 페이지)');
    click(tw, '#edit'); await tick();
    ok(tw.document.querySelectorAll('.modal #links .link-row').length === 2 && tw.document.querySelector('.modal #links .lu').value === 'https://www.classcard.net/set/123', '고치기: 링크 불러옴');
    tw.document.querySelectorAll('.modal #links [data-lx]')[1].click(); await tick();
    click(tw, '.modal #ok'); await tick(100);
    ok(Object.keys(db.data.boards[lb].links).length === 1, '링크 지우기');
    // 📚 학습지 저장소에서 고르기 (같은 계정의 ../worksheet/)
    tw.fetch = (u) => Promise.resolve({ ok: /worksheet\/sheets\/catalog\.json$/.test(u), json: () => Promise.resolve([{ id: 'soc-5-2-01-pungsok-app', type: 'app', subject: '사회', grade: 5, semester: 2, lesson: '1차시', title: '조선 화가의 풍속화 화실' }, { id: 'kor-5-2-06-46', subject: '국어', grade: 5, semester: 2, lesson: '46차시', title: '나비를 잡는 아버지' }]) });
    tw.T.boardEditor(null, 'hw'); await tick(80);
    tw.document.querySelector('.modal #bt').value = '풍속화 그리기';
    const sel = () => tw.document.querySelector('.modal #links .lw');
    ok(sel() && sel().querySelectorAll('optgroup').length === 2 && sel().querySelector('option[value="s:soc-5-2-01-pungsok-app"]'), '링크 칸에 📚 학습지 저장소 드롭다운 (과목별 묶음)');
    sel().value = 's:soc-5-2-01-pungsok-app'; sel().dispatchEvent(new tw.Event('change')); await tick();
    ok(!tw.document.querySelector('.modal #links .lu') && tw.document.querySelector('.modal #links .ln').value === '조선 화가의 풍속화 화실' && /worksheet\/sheet\.html\?id=soc-5-2-01-pungsok-app/.test(tw.document.querySelector('.modal .lw-u').textContent), '학습지 고르면 주소 칸 대신 주소 표시 · 이름 자동');
    const ln = tw.document.querySelector('.modal #links .ln'); ln.value = '풍속화 학습지 열기'; ln.dispatchEvent(new tw.Event('input'));
    click(tw, '.modal #addL'); const s2 = tw.document.querySelectorAll('.modal #links .lw')[1]; s2.value = 'home'; s2.dispatchEvent(new tw.Event('change')); await tick();
    click(tw, '.modal #addL'); const s3 = tw.document.querySelectorAll('.modal #links .lw')[2]; s3.value = 's:kor-5-2-06-46'; s3.dispatchEvent(new tw.Event('change')); await tick();
    const s3b = tw.document.querySelectorAll('.modal #links .lw')[2]; s3b.value = ''; s3b.dispatchEvent(new tw.Event('change')); await tick();
    ok(tw.document.querySelectorAll('.modal #links .lu').length === 1 && tw.document.querySelectorAll('.modal #links .ln')[2].value === '', '다시 ✏️ 직접 입력 → 주소 칸이 나오고 자동 이름은 비움');
    click(tw, '.modal #ok'); await tick(100);
    const wb = Object.keys(db.data.boards).find((k) => db.data.boards[k].title === '풍속화 그리기'), WL = db.data.boards[wb].links;
    ok(WL.l1.n === '풍속화 학습지 열기' && WL.l1.u === 'https://example.github.io/worksheet/sheet.html?id=soc-5-2-01-pungsok-app' && WL.l2.u === 'https://example.github.io/worksheet/' && WL.l2.n === '📚 학습지 저장소' && !WL.l3, '저장: 고친 이름 그대로 · 학습지 주소 · 저장소 첫 화면');
    tw.T.openBoard(wb); await tick(80); click(tw, '#edit'); await tick(80);
    ok(tw.document.querySelectorAll('.modal #links .lw')[0].value === 's:soc-5-2-01-pungsok-app' && tw.document.querySelectorAll('.modal #links .lw')[1].value === 'home', '고치기: 고른 학습지가 드롭다운에 그대로');
    tw.document.querySelectorAll('.modal-bg').forEach((x) => x.remove());
    await tw.T.FB.set('boards/' + wb, null); delete tw.fetch;
  }

  // ㉔ 🙅 해당 없는 학생 · 🏆 모둠 점수에 넣을 보드
  console.log('㉔ 해당 없는 학생 · 모둠 점수 반영 보드');
  {
    const stuHas = async (w, bid) => {
      if (w.document.querySelector('[data-t="' + bid + '"]')) return true;
      for (const c of [...w.document.querySelectorAll('#tabs .tab[data-c]')]) { c.click(); await tick(30); if (w.document.querySelector('[data-t="' + bid + '"]')) return true; }
      return false;
    };
    const B = db.data.boards[hw], hd = B.date || today;
    const grp = tw.T.groups(hd.slice(0, 7)), gOf = Object.keys(grp).find((g) => grp[g].members.s01);
    const sc = () => tw.dayScores(db.data.boards, db.data.checks, db.data.days, grp, db.data.roster, (db.data.bonus || {})[hd], hd, db.data.att, db.data.skip).find((r) => r.gid === gOf);
    // 앞 시험(㉒ 출석부)이 모둠을 무작위로 골라 s01 을 그날 결석으로 남겼을 수 있다 → 결석이면 이미 빠져 있어 '한 칸 줄어듦'이 안 보임. 여기서는 출석으로 맞춰 놓고 본다.
    if (((db.data.att || {})[hd] || {}).s01) { await tw.T.FB.update('', { ['att/' + hd + '/s01']: null }); await tick(60); }
    const before = sc();
    ok(await stuHas(sw, hw), '처음엔 학생 화면에 그 보드가 있음');
    tw.T.go('boards'); tw.T.openBoard(hw); await tick(80);
    const nAct = Object.keys(db.data.roster).filter((k) => db.data.roster[k].active !== false).length;
    click(tw, '#skipB'); await tick();
    click(tw, '.modal [data-ks="s01"]'); click(tw, '.modal #ok'); await tick(100);
    ok(db.data.skip && db.data.skip[hw] && db.data.skip[hw].s01 === true, '🙅 해당 없음 저장 (skip/보드/학생)');
    tw.T.openBoard(hw); await tick(80);
    const cell = tw.document.querySelector('#p-boards .stu[data-s="s01"]');
    ok(cell && cell.classList.contains('skip') && /해당 없음/.test(cell.textContent), '선생님 보드: 해당 없음 칸');
    ok(new RegExp('/' + (nAct - 1) + '<small').test(tw.document.querySelector('#p-boards .big-num').innerHTML), '채울 학생 수가 ' + (nAct - 1) + '명으로');
    const c0 = JSON.stringify(db.data.checks[hw] || {}); cell.click(); await tick(60);
    ok(JSON.stringify(db.data.checks[hw] || {}) === c0, '해당 없는 칸은 눌러도 체크 안 됨');
    const after = sc();
    ok(after && before && after.max === before.max - 1, '모둠 채울 칸이 하나 줄어듦 (' + before.max + ' → ' + after.max + ')');
    await tick(80);
    ok(!(await stuHas(sw, hw)), '학생 화면: 해당 없는 보드는 안 보임');
    let r1 = true; await db.client('stuUID1').get('skip/' + hw + '/s01').catch(() => { r1 = false; });
    let r2 = false; await db.client('stuUID1').get('skip/' + hw + '/s02').catch(() => { r2 = true; });
    let r3 = false; await db.client('stuUID1').get('skip').catch(() => { r3 = true; });
    ok(r1 && r2 && r3, '학생은 자기 것만 읽음 (누가 해당 없는지 친구는 모름)');
    const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8')).rules.skip;
    ok(R && /hosts/.test(R['.write']) && /bind/.test(R.$bid.$sid['.read']), '규칙: skip 쓰기는 교사만, 읽기는 교사·본인');
    // 새 보드: 같은 종류의 바로 앞 보드 해당 없음을 미리 골라 둠 (이 보드를 가장 최근 것으로)
    await tw.T.FB.update('', { ['boards/' + hw + '/created']: Date.now() }); await tick(60);
    tw.T.boardEditor(null, B.type); await tick();
    ok(tw.document.querySelector('.modal [data-ks="s01"]').classList.contains('on') && /같게 골라/.test(tw.document.querySelector('.modal .skip-box summary').textContent), '새 보드: 지난 보드와 같게 미리 골라 놓음');
    tw.document.querySelector('.modal #bt').value = '도움반 빼고 과제';
    tw.document.querySelector('.modal #inScore').checked = false;
    click(tw, '.modal #ok'); await tick(100);
    const nb = Object.keys(db.data.boards).find((k) => db.data.boards[k].title === '도움반 빼고 과제');
    ok(nb && db.data.boards[nb].noScore === true && db.data.skip[nb] && db.data.skip[nb].s01, '새 보드 저장: 점수 빼기 + 해당 없음');
    // 🏆 모둠 점수 넣기/빼기 (보드 머리 단추)
    tw.T.openBoard(hw); await tick(80);
    click(tw, '#scoreB'); await tick(80);
    ok(db.data.boards[hw].noScore === true, '🏆 보드 머리: 모둠 점수에서 빼기');
    const noHw = sc();
    ok(noHw.max < after.max, '점수 빠진 보드는 채울 칸에서 빠짐 (' + after.max + ' → ' + noHw.max + ')');
    // 점수 화면 칩으로 다시 넣기
    tw.T.go('score'); await tick(80);
    const chip = tw.document.querySelector('#p-score [data-sb="' + hw + '"]');
    if (chip) { ok(chip.classList.contains('off'), '점수 화면: 빠진 보드는 ⬜'); chip.click(); await tick(80); ok(!db.data.boards[hw].noScore, '점수 화면 칩으로 다시 넣기'); }
    else { tw.T.upd('', { ['boards/' + hw + '/noScore']: null }); await tick(60); }
    // 종류 기본값
    const tid = B.type;
    if (tid && db.data.types[tid]) {
      tw.T.typesManager(); await tick();
      click(tw, '.modal [data-ed="' + tid + '"]'); await tick();
      tw.document.querySelectorAll('.modal #tScore').forEach((x) => { x.checked = false; });
      const okb = [...tw.document.querySelectorAll('.modal #ok')].pop(); okb.click(); await tick(100);
      ok(db.data.types[tid].noScore === true, '체크 종류: 모둠 점수 기본값 끄기');
      tw.document.querySelectorAll('.modal-bg').forEach((x) => x.remove());
      tw.T.boardEditor(null, tid); await tick();
      ok(tw.document.querySelector('.modal #inScore').checked === false, '그 종류로 새 보드: 모둠 점수 꺼진 채로');
      tw.document.querySelectorAll('.modal-bg').forEach((x) => x.remove());
      tw.T.upd('', { ['types/' + tid + '/noScore']: null }); await tick(60);
    }
    // 해당 없음 풀기 → 학생에게 다시 보임
    tw.T.go('boards'); tw.T.openBoard(hw); await tick(80);
    click(tw, '#skipB'); await tick(); click(tw, '.modal [data-ks="s01"]'); click(tw, '.modal #ok'); await tick(100);
    ok(!(db.data.skip || {})[hw], '해당 없음 풀기');
    await tick(80);
    ok(await stuHas(sw, hw), '학생 화면에 다시 보임');
    ok(sc().max === before.max, '채울 칸도 원래대로');
  }

  // ㉕ 🏠 오늘 한눈에 (교사 첫 화면)
  {
    ok(tw.T.pages.home, '홈 화면이 있음');
    // 🛡️ 규칙 버전 확인: 게시된 판이 같으면 조용, 옛 판이면 홈·설정에 안내, 게시하고 [다시 확인]하면 사라짐
    await tw.T.rulesCheck(); ok(tw.T.rulesOld === false, '규칙 버전: 최신이면 false');
    db.rv = 'r00000000a'; await tw.T.rulesCheck(); tw.T.go('home'); await tick(80);
    ok(tw.T.rulesOld === true && /보안 규칙을 새로 게시/.test(tw.document.getElementById('p-home').textContent), '옛 규칙 → 홈에 게시 안내');
    tw.T.go('settings'); await tick(80);
    ok(/옛 버전/.test(tw.document.querySelector('#p-settings #rvState').textContent), '설정 🔐 카드에 옛 버전 표시');
    db.rv = ''; tw.document.querySelector('#p-settings #rvAgain').click(); await tick(120);
    ok(tw.T.rulesOld === false && /최신 규칙/.test(tw.document.querySelector('#p-settings #rvState').textContent), '게시 뒤 [다시 확인] → 최신');
    ok(JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '../database.rules.json'), 'utf8')).rules._rv.$v['.read'].indexOf(tw.T.RULES_VER) > 0, '규칙 파일 _rv 와 코드 RULES_VER 가 같음');
    await tw.T.FB.update('', { ['portal/tt/base/' + (new Date().getDay() || 1)]: '국어,수학,,체육', ['portal/meal/' + tw.todayStr()]: '현미밥\n미역국', 'portal/events/hE1': { date: tw.PORTAL.addDays(tw.todayStr(), 2), title: '현장체험학습', icon: '🚌' } });
    tw.T.go('home'); await tick(120);
    const H = tw.document.getElementById('p-home'), D2 = tw.document;
    // 🏠 홈(2026-12-12): 처리할 일(있을 때만) + 오늘 네 가지 — 출석 · 시간표 · 급식 · 학사일정
    ok(H.querySelectorAll('.h-four .h-card').length === 5 && H.querySelector('.h-four #hWork') && /출석/.test(H.querySelector('.h-att').textContent) && /현장체험학습/.test(H.querySelector('.h-evs').textContent) && /D-2/.test(H.querySelector('.h-evs').textContent), '홈: 출석·✅ 오늘 할 일·시간표·급식·학사일정 (일정은 D-day 와 함께)');
    {
      const keep = db.data.att && db.data.att[today] ? JSON.parse(JSON.stringify(db.data.att[today])) : null;
      await tfb.set('att/' + today, { s01: { t: 'abs', r: 'ok', at: 1 }, s02: { t: 'abs', r: 'sick', at: 1 }, s03: { t: 'late', r: 'sick', at: 1 } }); await tick(120);
      const hc = [...tw.document.querySelectorAll('#p-home .h-whos .h-who')].map((e) => e.className);
      ok(hc.join() === 'h-who r-ok,h-who abs,h-who late', '홈 출석 색: 출석인정 초록 · 질병결석 빨강 · 지각 주황');
      await tfb.set('att/' + today, keep); await tick(120);
    }
    ok(/이번 주 특이사항/.test(H.querySelector('.h-att').textContent) && (H.querySelector('#hWeekNone') || H.querySelectorAll('.h-week .h-wd').length === 5), '출석 칸: 이번 주 특이사항(없으면 "없음", 있으면 월~금)');
    const offNow = tw.offDay(tw.todayStr(), db.data.meta || {});
    ok(offNow || (H.querySelectorAll('.h-tt li').length === 4 && H.querySelector('.h-tt li.none') && /미역국/.test(H.querySelector('.h-meal').textContent)), '오늘 시간표(빈 교시 표시)·급식이 보임');
    ok(!H.querySelector('.h-tile') && !H.querySelector('.h-board') && !H.querySelector('.h-menu'), '체크 %·보드 카드·메뉴 타일은 홈에 없음(메뉴로 들어감)');
    H.querySelector('.h-att').click(); await tick(60);
    ok(tw.T.page === 'att', '출석 칸 → 출석부');
    // 🧭 메뉴(2026-12-12): 위 = 홈 + 묶음 5개. 묶음을 누르면 둘째 줄에 하위 메뉴가 뜨고 첫 메뉴가 바로 열린다
    ok(D2.querySelectorAll('#gnav [data-g]').length === 6 && D2.querySelector('#gnav [data-g="daily"].on') && !D2.getElementById('subnav').classList.contains('hidden') && D2.querySelector('#subnav [data-sk="att"].on') && D2.querySelectorAll('#subnav [data-sk]').length === 5 && D2.querySelector('#subnav [data-sk="work"]'), '위 메뉴: 홈 + 5묶음 · 출석부에서는 [매일]에 불 + 하위 메뉴(체크보드·모둠 점수·출석부·내 업무)');
    D2.querySelector('#subnav [data-sk="score"]').click(); await tick(60);
    ok(tw.T.page === 'score' && D2.querySelector('#subnav [data-sk="score"].on'), '하위 메뉴에서 옆 메뉴로');
    tw.T.go('home'); await tick(60);
    ok(D2.getElementById('subnav').classList.contains('hidden') && D2.querySelector('#gnav [data-g="home"].on'), '홈에서는 하위 메뉴가 안 보임');
    D2.querySelector('#gnav [data-g="daily"]').click(); await tick(80);
    ok(tw.T.page === 'boards' && D2.querySelector('#subnav [data-sk="boards"].on'), '[매일]을 누르면 첫 하위 메뉴(체크보드)가 바로 열림');
    D2.querySelector('#gnav [data-g="talk"]').click(); await tick(80);
    ok(tw.T.page === 'portal' && tw.T.portalSec() === 'notice' && D2.querySelector('#gnav [data-g="talk"].on') && D2.querySelectorAll('#subnav [data-sk]').length === 5 && !D2.querySelector('#pvSeg'), '[알림·소통] → 게시판이 바로 + 하위 메뉴 5개');
    D2.querySelector('#subnav [data-sk="chat"]').click(); await tick(80);
    ok(tw.T.portalSec() === 'chat' && D2.querySelector('#subnav [data-sk="chat"].on'), '학급 칸(채팅방)도 하위 메뉴로');
    D2.querySelector('#bnav [data-g="admin"]').click(); await tick(80);
    ok(tw.T.page === 'roster' && D2.querySelectorAll('#bnav [data-g]').length === 6 && D2.querySelector('#bnav [data-g="admin"].on'), '폰 아래 메뉴도 같은 6칸 · [관리] → 명단·모둠');
    D2.querySelector('#gnav [data-g="tools"]').click(); await tick(80);
    ok(tw.T.portalSec() === 'mani' && !D2.querySelector('#subnav [data-sk="pick"]') && D2.querySelector('#subnav [data-sk="kiosk"]') && D2.querySelectorAll('#subnav a.sn-x').length >= 1, '[수업 도구] → 마니또 + 칠판 모드·다른 앱 단추 (뽑기·짝 매칭은 2026-12-20부터 숨김)');
    await tw.T.FB.update('', { 'portal/events/hE1': null, 'portal/tt': null, 'portal/meal': null }); await tick(40);   // 뒤 시험(학급 포털)이 빈 상태에서 시작하게
    tw.T.go('home'); await tick(40);
  }

  // ㉖ ✏️ 고치기·보관·지우기 뒤에 남아야 할 것 / 같이 사라져야 할 것 (2026-12-10 — '수정하면 정답이 지워짐' 같은 조용한 버그 막기)
  console.log('㉖ 고치기·보관·지우기 뒤 기록');
  {
    const yes = async () => { const a = [...tw.document.querySelectorAll('.modal.small [data-v="1"]')].pop(); if (a) a.click(); await tick(100); };
    const edit = async (bid, fn) => { tw.T.go('boards'); tw.T.openBoard(bid); await tick(60); click(tw, '#edit'); await tick(60); await fn(tw.document.querySelector('.modal')); click(tw, '.modal #ok'); await tick(120); };
    const J = (v) => JSON.stringify(v == null ? null : v);
    const act = Object.keys(db.data.roster).filter((k) => db.data.roster[k].active !== false).sort();
    const [a1, a2, a3] = act;
    const day0 = YMD(0);
    // --- (가) 과제 보드: 제목·날짜만 고쳐도 체크·해당 없음·순서·마감·만든 때·링크·점수 빼기가 그대로 ---
    await tw.T.FB.update('', {
      'boards/zhw': { title: '독서록', kind: 'hw', emoji: '📘', done: '✅', sound: 'ding', daily: false, proof: 'none', type: '', date: day0, month: day0.slice(0, 7), memo: '두 쪽', closed: true, archived: false, created: 1234567, order: -77, noScore: true, links: { l1: { n: '예시', u: 'https://example.com/a' } } },
      ['checks/zhw/' + a1]: { d: true, at: 5, by: 's' }, ['checks/zhw/' + a2]: { d: true, at: 6, by: 't' },
      ['skip/zhw/' + a3]: true, ['proofs/zhw/' + a1]: { at: 5, memo: '했어요' },
    }); await tick(80);
    const c0 = J(db.data.checks.zhw), p0 = J(db.data.proofs.zhw);
    await edit('zhw', (m) => { m.querySelector('#bt').value = '독서록(고침)'; });
    const z = db.data.boards.zhw;
    ok(z.title === '독서록(고침)' && J(db.data.checks.zhw) === c0 && J(db.data.proofs.zhw) === p0, '과제 보드 수정: 체크·증빙 기록 그대로');
    ok(z.order === -77 && z.closed === true && z.created === 1234567 && z.noScore === true && z.archived === false, '과제 보드 수정: 순서·마감·만든 때·점수 빼기 그대로');
    ok(db.data.skip.zhw && db.data.skip.zhw[a3] === true && z.links && z.links.l1.u === 'https://example.com/a' && z.date === day0, '과제 보드 수정: 해당 없는 학생·링크·검사 날짜 그대로');
    // --- (나) 보관 ↔ 꺼내기: 기록·그날 점수 그대로 ---
    await tw.T.FB.update('', { 'boards/zhw/noScore': null, 'boards/zhw/closed': false }); await tick(60);
    const grp = tw.T.groups(day0.slice(0, 7));
    const scAll = () => J(tw.dayScores(db.data.boards, db.data.checks, db.data.days, grp, db.data.roster, (db.data.bonus || {})[day0], day0, db.data.att, db.data.skip).map((r) => [r.gid, r.got, r.max]));
    const s0 = scAll();
    tw.T.openBoard('zhw'); await tick(60); click(tw, '#arch'); await tick(100);
    ok(db.data.boards.zhw.archived === true && J(db.data.checks.zhw) === c0 && scAll() === s0, '보관: 체크 기록·그날 모둠 점수 그대로');
    await tw.T.FB.update('', { 'boards/zhw/archived': false }); await tick(60);
    ok(scAll() === s0, '꺼내기: 점수 그대로');
    // --- (다) 통신문: 항목 이름을 고치면 체크 유지, 항목을 지우면 그 항목 체크만 사라짐 ---
    await tw.T.FB.update('', {
      'boards/znt': { title: '동의서', kind: 'notice', emoji: '📄', done: '✅', sound: 'ding', daily: false, proof: 'none', type: '', date: day0, month: day0.slice(0, 7), memo: '', closed: false, archived: false, created: 1, order: -78, items: { i1: '참가 동의', i2: '사진 동의', i3: '급식 조사' } },
      ['checks/znt/' + a1]: { i: { i1: true, i2: true, i3: true }, at: 5, by: 's' }, ['checks/znt/' + a2]: { i: { i2: true }, at: 6, by: 's' },
    }); await tick(80);
    await edit('znt', (m) => {
      const ins = m.querySelectorAll('#items input');
      ins[0].value = '참가 동의서'; ins[0].dispatchEvent(new tw.Event('input'));
      ins[1].value = ''; ins[1].dispatchEvent(new tw.Event('input'));   // 둘째 항목 지움
    });
    const nt = db.data.boards.znt, nc = db.data.checks.znt || {};
    ok(J(Object.keys(nt.items).sort()) === J(['i1', 'i3']) && nt.items.i1 === '참가 동의서', '통신문 수정: 고친 항목은 같은 키, 지운 항목만 빠짐');
    ok(J(nc[a1].i) === J({ i1: true, i3: true }) && !(nc[a2] && nc[a2].i && nc[a2].i.i2), '통신문 수정: 남은 항목 체크는 그대로, 지운 항목 체크만 사라짐');
    ok(tw.cellScore(nt, nc[a1]).got === 2 && tw.cellScore(nt, nc[a1]).max === 2, '통신문 수정 뒤 채운 칸 계산이 맞음 (2/2)');
    // --- (라) 매일 보드: 제목을 고쳐도 날마다 기록 그대로 ---
    await tw.T.FB.update('', {
      'boards/zdy': { title: '물 마시기', kind: 'hw', emoji: '💧', done: '✅', sound: 'ding', daily: true, proof: 'none', type: '', date: day0, month: day0.slice(0, 7), memo: '', closed: false, archived: false, created: 2, order: -79 },
      ['days/zdy/' + YMD(-1) + '/' + a1]: { d: true, at: 1, by: 's' }, ['days/zdy/' + day0 + '/' + a2]: { d: true, at: 2, by: 't' },
    }); await tick(80);
    const d0 = J(db.data.days.zdy);
    await edit('zdy', (m) => { m.querySelector('#bt').value = '물 마시기!'; });
    ok(db.data.boards.zdy.title === '물 마시기!' && db.data.boards.zdy.daily === true && J(db.data.days.zdy) === d0, '매일 보드 수정: 날마다 기록 그대로');
    // --- (마) 예약 알림장: 고쳐도 예약 시각·'게시될 때 지난 알림장 보관'·정답 그대로 ---
    const at = Date.now() + 3600000;
    await tw.T.FB.update('', {
      'boards/zmm': { title: '예약 알림장', kind: 'memo', emoji: '📢', done: '✅', sound: 'ding', daily: false, proof: 'none', type: '', date: YMD(1), month: YMD(1).slice(0, 7), memo: '내일 체육복', closed: false, archived: false, created: 3, order: -80, pubAt: at, archOld: true, quiz: { q1: { q: '내일 체육복을 입는다.', o: ['⭕ 맞아요', '❌ 아니에요'] } } },
      'quizKey/zmm': { q1: 0 },
    }); await tick(80);
    await edit('zmm', (m) => { m.querySelector('#bt').value = '예약 알림장(고침)'; });
    const zm = db.data.boards.zmm;
    ok(zm.title === '예약 알림장(고침)' && Math.abs(zm.pubAt - at) < 60000 && zm.archOld === true, '예약 알림장 수정: 예약 시각·지난 알림장 보관 약속 그대로');
    ok(J(db.data.quizKey.zmm) === J({ q1: 0 }) && zm.quiz.q1.q === '내일 체육복을 입는다.', '예약 알림장 수정: 문제·정답 그대로');
    // --- (바) 지우기: 그 보드의 체크·증빙·해당 없음·퀴즈는 함께, 다른 보드와 이미 받은 MKL 장부는 그대로 ---
    const led0 = J(db.data.bank && db.data.bank.ledger), other0 = J(db.data.checks.znt);
    for (const bid of ['zhw', 'zmm']) { tw.T.openBoard(bid); await tick(60); click(tw, '#del'); await tick(40); await yes(); }
    ok(!db.data.boards.zhw && !(db.data.checks || {}).zhw && !(db.data.proofs || {}).zhw && !(db.data.skip || {}).zhw, '보드 지우기: 체크·증빙·해당 없음도 함께');
    ok(!db.data.boards.zmm && !(db.data.quizKey || {}).zmm, '알림장 지우기: 정답도 함께');
    ok(J(db.data.checks.znt) === other0 && J(db.data.bank && db.data.bank.ledger) === led0, '보드 지우기: 다른 보드 기록·MKL 장부는 그대로');
    await tw.T.FB.update('', { 'boards/znt': null, 'checks/znt': null, 'boards/zdy': null, 'days/zdy': null }); await tick(60);
  }

  // ㉗ 💰 상점 품목을 고치거나 지운 뒤 (재고·기간·가격·신청)
  console.log('㉗ 상점 품목 수정·삭제 뒤');
  {
    const J = (v) => JSON.stringify(v == null ? null : v);
    const sidB = Object.keys(db.data.roster).filter((k) => db.data.roster[k].active !== false).sort()[2];
    const wk = tw.BANK.periodKey('week'), mo = tw.BANK.periodKey('month');
    const led = (e) => Object.assign({ at: db.now, day: '2025-12-06', dn: Math.floor((db.now + 9 * 3600000) / 86400000) }, e);
    await tw.T.FB.update('', {
      'bank/shop/zpen': { icon: '✏️', name: '연필', price: 5, stock: 3, period: 'week', effect: '', order: 99, on: true },
      ['bank/ledger/' + sidB + '/zt1']: led({ app: 'teacher', amt: 40, why: '시험' }),
      ['bank/orders/' + sidB + '/zo1']: { item: 'zpen', name: '연필', price: 5, at: db.now, state: 'ok', pk: '2000-01-03' },   // 옛 기간키로 신청된 것
      ['bank/ledger/' + sidB + '/zs1']: led({ app: 'shop', amt: -5, why: '✏️ 연필', ref: 'zo1' }),
      ['bank/orders/' + sidB + '/zo2']: { item: 'zpen', name: '연필', price: 5, at: db.now, state: 'wait', pk: wk },
    }); await tick(1300);
    ok(((db.data.bank.sold || {}).zpen || {})[wk] === 1, '옛 기간키로 신청·승인된 구매도 이번 주 재고에서 빠짐');
    // 기간을 매주 → 매달로 바꿈: 이번 달 칸으로 다시 셈
    await tw.T.FB.update('', { 'bank/shop/zpen/period': 'month' }); await tick(1300);
    ok(((db.data.bank.sold || {}).zpen || {})[mo] === 1, '품목 기간을 매달로 바꾸면 이번 달 칸에 다시 맞춤');
    // 가격을 올린 뒤 승인: 신청할 때 값(5)으로 차감, 재고는 2개 팔림
    await tw.T.FB.update('', { 'bank/shop/zpen/price': 9 }); await tick(60);
    const bal0 = tw.BANK.balance(db.data.bank.ledger[sidB]);
    tw.T.go('bank'); click(tw, '#bseg [data-v="orders"]'); await tick(80);
    tw.document.querySelector('#bbody [data-ok="' + sidB + '|zo2"]').click(); await tick(1400);
    ok(tw.BANK.balance(db.data.bank.ledger[sidB]) === bal0 - 5 && db.data.bank.orders[sidB].zo2.state === 'ok', '가격을 올린 뒤 승인: 신청할 때 값(5)만큼만 차감');
    ok(db.data.bank.sold.zpen[mo] === 2, '승인 뒤 팔린 수 2');
    click(tw, '#bseg [data-v="shop"]'); await tick(60);
    ok(/남은 1 \/ 3개/.test(tw.document.querySelector('#bbody .shop-grid').textContent), '선생님 상점 카드: 남은 1 / 3개');
    // 품목을 지워도 지난 구매 기록·잔액은 그대로
    const L0 = J(db.data.bank.ledger[sidB]);
    await tw.T.FB.update('', { 'bank/shop/zpen': null }); await tick(1300);
    ok(J(db.data.bank.ledger[sidB]) === L0 && db.data.bank.orders[sidB].zo1.state === 'ok', '품목 삭제: 장부·구매 기록 그대로');
    await tw.T.FB.update('', { ['bank/ledger/' + sidB + '/zt1']: null, ['bank/ledger/' + sidB + '/zs1']: null, ['bank/orders/' + sidB + '/zo1']: null, ['bank/orders/' + sidB + '/zo2']: null, 'bank/sold/zpen': null }); await tick(200);
    Object.keys(db.data.bank.ledger[sidB] || {}).forEach(() => {});
  }

  // ㉗-2 📈 수요에 따른 물가 자동 조정 (지난주 신청 수 → 오르내림, 기준 밑·3배 위로는 안 감)
  console.log('㉗-2 물가 자동 조정');
  {
    const B = tw.BANK;
    ok(B.marketNext({ price: 10, stock: 2, period: 'week' }, 5).price === 12 && B.marketNext({ price: 10, stock: 2, period: 'week' }, 2).price === 11 &&
       B.marketNext({ price: 10, base: 10, stock: 2, period: 'week' }, 0).price === 10 && B.marketNext({ price: 20, base: 10, stock: 2, period: 'week' }, 0).price === 18 &&
       B.marketNext({ price: 29, base: 10, stock: 1, period: 'week' }, 9).price === 30 && B.marketNext({ price: 5, base: 5, stock: 0, period: 'none' }, 3).price === 6 &&
       B.marketNext({ price: 10, base: 10, stock: 2, period: 'week' }, 1).price === 10,
       '계산: 2배↑ +20% · 재고만큼 +10% · 절반 미만 −10% · 기준보다 안 내려감 · 기준의 3배에서 멈춤 · 재고 없는 품목은 한 주 3개가 보통');
    const sid = Object.keys(db.data.roster).filter((k) => db.data.roster[k].active !== false).sort()[3];
    const prevAt = db.now - 7 * 864e5;
    await tw.T.FB.update('', {
      'bank/shop/zmk1': { icon: '🍭', name: '사탕', price: 10, stock: 2, period: 'week', effect: '', order: 90, on: true },
      'bank/shop/zmk2': { icon: '📘', name: '공책', price: 20, stock: 2, period: 'week', effect: '', order: 91, on: true },
      'bank/shop/zmk3': { icon: '👑', name: '왕관', price: 29, stock: 1, period: 'week', effect: '', order: 92, on: true } });
    tw.T.go('bank'); click(tw, '#bseg [data-v="shop"]'); await tick(80);
    ok(/물가 자동 조정/.test(tw.document.querySelector('#bbody').textContent) && tw.document.querySelector('#bbody #mkT'), '선생님 상점에 [📈 물가 자동 조정] 켜기');
    click(tw, '#bbody #mkT'); await tick(200);
    ok(db.data.meta.market && db.data.meta.market.on === true && db.data.meta.market.wk === B.periodKey('week', new Date(db.now)) && db.data.bank.shop.zmk1.base === 10 && db.data.bank.shop.snack.base === 30, '켜면 지금 값이 기준 가격 · 이번 주부터 셈');
    // 시험용: 왕관은 이미 많이 오른 상태(기준 10), 공책은 기준 10 에 지금 20
    const ords = {};
    for (let k = 0; k < 5; k++) ords['bank/orders/' + sid + '/zm1' + k] = { item: 'zmk1', name: '사탕', price: 10, at: prevAt, state: k % 2 ? 'ok' : 'no', pk: 'x' };
    for (let k = 0; k < 4; k++) ords['bank/orders/' + sid + '/zm3' + k] = { item: 'zmk3', name: '왕관', price: 29, at: prevAt, state: 'wait', pk: 'x' };
    ords['bank/orders/' + sid + '/zmnow'] = { item: 'zmk2', name: '공책', price: 20, at: db.now, state: 'wait', pk: 'x' };   // 이번 주 신청은 다음 주에 셈
    await tw.T.FB.update('', Object.assign({}, ords, { 'bank/shop/zmk2/base': 10, 'bank/shop/zmk3/base': 10, 'meta/market/wk': '2000-01-03' }));
    await tick(1800);
    const S = db.data.bank.shop;
    ok(S.zmk1.price === 12 && S.zmk1.chg === 1, '지난주 신청 5 / 재고 2 → +20% (10 → 12, ▲)');
    ok(S.zmk2.price === 18 && S.zmk2.chg === -1, '지난주 신청 0 → −10% (20 → 18, ▼) · 이번 주 신청은 안 셈');
    ok(S.zmk3.price === 30, '아무리 많이 찾아도 기준의 3배(30)에서 멈춤');
    ok(S.snack.price === 30 && db.data.meta.market.wk === B.periodKey('week', new Date(db.now)) && /사탕 10→12/.test(db.data.meta.market.log), '기준 가격인 품목은 안 찾아도 그대로 · 이번 주 조정 기록');
    await tw.T.FB.update('', { 'bank/shop/zmk1/on': true }); await tick(1500);
    ok(db.data.bank.shop.zmk1.price === 12, '같은 주에는 다시 조정하지 않음');
    click(tw, '#bseg [data-v="shop"]'); await tick(80);
    ok(/기준 10 · 최고 30 · 지금 120%/.test(tw.document.querySelector('#bbody').textContent), '선생님 카드: 기준·최고·지금 %');
    click(sw, '#tabs .tab[data-t="mkl"]'); await tick(120);
    const st = sw.document.querySelector('#app').textContent;
    ok(/물가가 움직여요/.test(st) && /▲ 인기!/.test(st) && /▼ 내렸어요/.test(st) && /처음 값 10 MKL/.test(st), '학생 상점: 물가 안내 · ▲ 인기 · ▼ 내렸어요 · 처음 값');
    let bad = false; await sc.set('bank/orders/s01/zmx', { item: 'zmk1', name: '사탕', price: 10, at: db.now, state: 'wait', pk: 'x' }).catch(() => { bad = true; });
    ok(bad, '옛 값(10)으로는 신청 못 함 — 지금 값(12)으로만');
    // 선생님이 값을 고치면 새 기준
    tw.document.querySelector('#bbody [data-e="zmk1"]').click(); await tick(60);
    const m = tw.document.querySelector('.modal'); m.querySelector('#pr').value = '15'; m.querySelector('#ok').click(); await tick(150);
    ok(db.data.bank.shop.zmk1.base === 15 && db.data.bank.shop.zmk1.price === 15, '물가 조정 중 값을 고치면 그 값이 새 기준 가격');
    // 끄기 → 모두 기준 가격으로
    click(tw, '#bbody #mkT'); await confirmAsk(tw); await tick(200);
    ok(!db.data.meta.market.on && db.data.bank.shop.zmk2.price === 10 && db.data.bank.shop.zmk3.price === 10 && db.data.bank.shop.zmk2.base == null, '끄면 모든 값이 기준 가격으로 돌아감');
    const del = { 'bank/shop/zmk1': null, 'bank/shop/zmk2': null, 'bank/shop/zmk3': null, 'meta/market': null };
    Object.keys(ords).forEach((k) => { del[k] = null; });
    await tw.T.FB.update('', del); await tick(150);
  }

  // ㉗-3 🔗 하루 MKL 과 물가 연동 (앱 하루 상한 합 → 한 주 벌이 → 품목 값)
  console.log('㉗-3 하루 MKL 과 물가 연동');
  {
    const B = tw.BANK, shop0 = JSON.parse(JSON.stringify(db.data.bank.shop)), apps0 = JSON.parse(JSON.stringify(db.data.bank.apps)), meta0 = db.data.meta.market;
    ok(B.dailyMax(B.APPS) === 45 && B.weekRef(B.APPS) === 101 && B.dailyMax({ a: { cap: 3, on: true }, b: { cap: 9, on: false } }) === 3, '계산: 켠 앱 하루 상한 합 · 한 주 = 하루 최대 × 5일 × 45%');
    const W0 = B.weekRef(db.data.bank.apps);
    tw.T.go('bank'); click(tw, '#bseg [data-v="shop"]'); await tick(80);
    ok(/하루 MKL 과 물가 연동/.test(tw.document.querySelector('#bbody').textContent) && /한 주 약 /.test(tw.document.querySelector('#bbody').textContent), '선생님 상점에 [🔗 하루 MKL 과 물가 연동] · 하루 최대·한 주 벌이 보임');
    click(tw, '#bbody #lkT'); await confirmAsk(tw); await tick(250);
    let S = db.data.bank.shop, L = db.data.meta.shopLink || {};
    ok(L.on === true && L.W === W0 && S.snack.w === 0.6 && S.snack.price === Math.round(0.6 * W0) && S.pe_time.price === Math.round(6 * W0), '연동하면 기본 품목 값 = 한 주 벌이 × 정한 배수 (간식 0.6배 · 체육 6배)');
    // 앱 하루 상한을 올리면 값이 따라감
    await tw.T.FB.update('', { 'bank/apps/check/cap': (db.data.bank.apps.check.cap || 0) + 10 }); await tick(1900);
    const W1 = B.weekRef(db.data.bank.apps); S = db.data.bank.shop; L = db.data.meta.shopLink;
    ok(W1 > W0 && L.W === W1 && S.snack.price === Math.round(0.6 * W1) && /한 주 벌이 /.test(L.log), '앱 하루 상한을 올리면 한 주 벌이가 늘고 값이 저절로 따라감');
    // 물가 자동 조정이 켜져 있으면 기준 가격을 옮기고 지금 % 는 그대로
    await tw.T.FB.update('', { 'meta/market/on': true, 'meta/market/wk': B.periodKey('week', new Date(db.now)), 'bank/shop/snack/base': S.snack.price, 'bank/shop/snack/price': S.snack.price * 2 });
    await tw.T.FB.update('', { 'bank/apps/check/cap': db.data.bank.apps.check.cap + 10 }); await tick(1900);
    const W2 = B.weekRef(db.data.bank.apps); S = db.data.bank.shop;
    ok(S.snack.base === Math.round(0.6 * W2) && Math.abs(S.snack.price - S.snack.base * 2) <= 1, '물가 조정 중이면 기준 가격이 옮겨 가고 지금 값은 같은 비율(200%)');
    await tw.T.FB.update('', { 'meta/market': meta0 || null, 'bank/shop/snack/base': null, 'bank/shop/snack/chg': null, 'bank/shop/snack/price': S.snack.base });
    // 선생님이 값을 고치면 그 값의 배수를 기억
    click(tw, '#bseg [data-v="shop"]'); await tick(80);
    tw.document.querySelector('#bbody [data-e="dj"]').click(); await tick(60);
    let m = tw.document.querySelector('.modal'); ok(/연동 중이에요/.test(m.textContent), '품목 수정 창에 연동 안내');
    m.querySelector('#pr').value = String(W2); m.querySelector('#ok').click(); await tick(150);
    ok(db.data.bank.shop.dj.price === W2 && db.data.bank.shop.dj.w === 1, '고친 값 = 한 주 벌이 1배로 기억');
    // 비율(%) 바꾸기
    await tw.T.FB.update('', { 'meta/shopLink/rate': 0.9 }); await tick(1900);
    const W3 = B.weekRef(db.data.bank.apps, 0.9);
    ok(W3 === W2 * 2 || Math.abs(W3 - W2 * 2) <= 1, '보통 버는 비율 45% → 90% 면 한 주 벌이 두 배');
    ok(db.data.bank.shop.dj.price === W3 && db.data.bank.shop.pe_time.price === Math.round(6 * W3), '비율을 바꾸면 모든 값이 다시 맞춰짐');
    // 끄기 → 값은 그대로, 상한을 바꿔도 안 따라감
    click(tw, '#bseg [data-v="shop"]'); await tick(80);
    click(tw, '#bbody #lkT'); await confirmAsk(tw); await tick(200);
    const keep = db.data.bank.shop.snack.price;
    await tw.T.FB.update('', { 'bank/apps/check/cap': 1 }); await tick(1900);
    ok(!(db.data.meta.shopLink || {}).on && db.data.bank.shop.snack.price === keep, '끄면 값은 그대로 남고 앱 상한을 바꿔도 안 따라감');
    click(tw, '#bseg [data-v="apps"]'); await tick(60);
    ok(/하루에 받을 수 있는 MKL/.test(tw.document.querySelector('#bbody').textContent), '앱 상한 화면에 하루 최대 합계');
    await tw.T.FB.update('', { 'bank/shop': shop0, 'bank/apps': apps0, 'meta/shopLink': null }); await tick(150);
  }

  // ㉘ 👥 명단을 다시 올린 뒤 (이름 고침·한 명 빠짐): 같은 번호 = 같은 학생, 기록은 남음
  console.log('㉘ 명단 다시 올리기 뒤 기록');
  {
    const J = (v) => JSON.stringify(v == null ? null : v);
    const R0 = db.data.roster, act = Object.keys(R0).filter((k) => R0[k].active !== false).sort((a, b) => R0[a].no - R0[b].no);
    const keep = act.slice(0, -1), out = act[act.length - 1], ren = keep[1];
    const pins0 = J(db.data.pins), chk0 = J(db.data.checks), days0 = J(db.data.days), led0 = J(db.data.bank && db.data.bank.ledger), grp0 = J((db.data.months[tw.T.M] || {}).groups), g0 = J(db.data.students);
    tw.T.go('roster'); await tick(60);
    click(tw, '#up'); await tick();
    const ta = tw.document.getElementById('ta');
    ta.value = '번호\t이름\n' + keep.map((sid) => R0[sid].no + '\t' + (sid === ren ? '새이름' : R0[sid].name)).join('\n');
    ta.dispatchEvent(new tw.Event('input')); await tick();
    click(tw, '.modal #ok'); await tick(150);
    const R = db.data.roster;
    ok(R[ren].name === '새이름' && R[ren].no === R0[ren].no && R[ren].active !== false, '이름만 고친 학생: 같은 번호·같은 학생');
    ok(R[out] && R[out].active === false && R[out].name === R0[out].name, '목록에서 빠진 학생: 지우지 않고 전학 처리');
    ok(J(db.data.pins) === pins0 && J(db.data.checks) === chk0 && J(db.data.days) === days0, '명단 다시 올리기: 비밀번호·체크 기록 그대로');
    ok(J(db.data.bank && db.data.bank.ledger) === led0, '명단 다시 올리기: MKL 장부 그대로 (전학 간 학생 것도)');
    ok(J((db.data.months[tw.T.M] || {}).groups) === grp0, '모둠 칸 없이 올리면 모둠은 그대로');
    ok(J(db.data.students) === g0, '성별 칸 없이 올리면 성별은 그대로');
    const grp = tw.T.groups(YMD(0).slice(0, 7));
    const rows = tw.dayScores(db.data.boards, db.data.checks, db.data.days, grp, db.data.roster, {}, YMD(0), db.data.att, db.data.skip) || [];
    ok(tw.T.students().every((x) => x.sid !== out) && rows.every((r) => (r.members || []).indexOf(R0[out].name) < 0), '전학 간 학생은 명단·모둠 점수에서 빠짐');
    await tw.T.FB.update('', { ['roster/' + out + '/active']: true, ['roster/' + ren + '/name']: R0[ren].name }); await tick(80);
  }

  // 화면 사진용: DUMP=폴더 를 주면 교사·학생 화면을 HTML 로 남긴다 (스크립트 없이 CSS 만으로 다시 그려 봄)
  if (process.env.DUMP) {
    const fs = require('fs'), dir = process.env.DUMP; fs.mkdirSync(dir, { recursive: true });
    const save = (w, name) => {
      const h = '<!doctype html>' + w.document.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').replace(/href="css\//g, 'href="' + path.join(__dirname, '..', 'css') + '/');
      fs.writeFileSync(path.join(dir, name + '.html'), h);
    };
    for (const pg of ['home', 'boards', 'score', 'att', 'roster', 'seats', 'bank', 'settings']) { tw.T.go(pg); await tick(80); save(tw, 't-' + pg); }
    if (typeof hw !== 'undefined') { tw.T.go('boards'); tw.T.openBoard(hw); await tick(60); const sb0 = tw.document.getElementById('skipB'); if (sb0) { sb0.click(); await tick(40); save(tw, 't-skip-modal'); tw.document.querySelectorAll('.modal-bg').forEach((x) => x.remove()); } }
    tw.T.go('att'); await tick(60); const dv = tw.document.querySelector('#p-att .seg [data-v="day"]'); if (dv) { dv.click(); await tick(80); } save(tw, 't-att-day');
    const st0 = tw.document.querySelector('#p-att .att-stu'); if (st0) { st0.click(); await tick(40); save(tw, 't-att-modal'); const bgm = tw.document.querySelector('.modal-bg'); if (bgm) bgm.remove(); }
    { const mv = tw.document.querySelector('#p-att .seg [data-v="month"]'); if (mv) { mv.click(); await tick(80); save(tw, 't-att-month'); } }   // 🗓️ 월별 표(주 묶음)
    tw.T.go('boards'); await tick(60);
    const b0 = tw.document.querySelector('.tabs .tab:not(.add)'); if (b0) { b0.click(); await tick(60); } save(tw, 't-boards2');
    save(sw, 's-main');
  }
  console.log('㉙ 선생님이 다른 메뉴에 있어도 맞춰지는 것 (반 목표 합계·지난 알림장 보관)');
  {
    tw.T.go('home'); await tick(60);
    const sidG = tw.T.students()[0].sid, led = () => (db.data.bank.ledger || {})[sidG] || {};
    const sumAll = () => tw.T.students().reduce((a, x) => a + tw.BANK.earnedSince((db.data.bank.ledger || {})[x.sid], '2000-01-01'), 0);
    await tw.T.FB.set('bank/goal', { title: '과자 파티', target: 9999, from: '2000-01-01', now: 0, at: tw.T.FB.now() }); await tick(1300);
    const n1 = db.data.bank.goal.now;
    ok(n1 === sumAll(), '🏠 오늘 화면에 있어도 반 목표 합계가 올라감 (' + n1 + ')');
    const eid = 'g' + Date.now().toString(36);
    await tw.T.FB.set('bank/ledger/' + sidG + '/' + eid, { app: 'teacher', amt: 3, why: '시험 보너스', at: tw.T.FB.now(), day: tw.BANK.dayOf(new Date(tw.T.FB.now())), dn: tw.BANK.dayNo(tw.T.FB.now()) }); await tick(1300);
    ok(db.data.bank.goal.now === n1 + 3 && led()[eid], '장부가 바뀌면 💰 MKL 메뉴를 안 열어도 합계가 따라감 (' + db.data.bank.goal.now + ')');
    tw.T.go('att'); await tick(40);
    await tw.T.FB.update('roster/' + sidG, { active: false }); await tick(1300);
    ok(db.data.bank.goal.now === sumAll() && db.data.bank.goal.now < n1 + 3 + 1, '전학 간 학생은 합계에서 빠짐 (' + db.data.bank.goal.now + ')');
    await tw.T.FB.update('roster/' + sidG, { active: true }); await tick(1300);
    const before = JSON.stringify(db.data.bank.goal); await tick(1200);
    ok(db.data.bank.goal.now === n1 + 3 && JSON.stringify(db.data.bank.goal) === before, '같은 값이면 다시 쓰지 않음(쓰기가 돌고 돌지 않음)');
    await tw.T.FB.set('bank/goal', null); await tick(1300);
    ok(db.data.bank.goal == null, '목표를 끄면 다시 만들지 않음');
    // 날짜 지난 알림장: 체크보드 메뉴를 안 열어도 보관
    await tw.T.FB.set('boards/oldmemo', { title: '지난 알림장', kind: 'memo', memo: '어제 내용', date: '2020-01-01', month: '2020-01', created: 1577800000000, order: -99 }); await tick(120);
    ok(db.data.boards.oldmemo.archived === true, '📋 출석부 화면에 있어도 날짜 지난 알림장이 보관됨');
    await tw.T.FB.update('', { 'boards/oldmemo': null }); await tick(60);
  }

  // ㉚ 🏫 학급 포털 (2026-12-11): 시간표·급식(나이스 흉내)·1인 1역·칭찬 우체통·달력·건의함·투표·내 기록
  console.log('㉚ 학급 포털 (오늘·우리 반·내 기록)');
  {
    const PT = tw.PORTAL, day = tw.todayStr(), mon = PT.mondayOf(day);
    await tw.T.FB.update('', { 'meta/allowOff': true }); await tick(40);   // 주말에 돌려도 같은 결과가 나오게
    // 계산: 돌아가기
    const ros = {}; for (let i = 1; i <= 5; i++) ros['s0' + i] = { no: i, name: '학생' + i };
    const J = { list: { a: { name: '가', n: 1, order: 0 }, b: { name: '나', n: 2, order: 1 } }, cfg: { mode: 'rot', start: '2026-12-07', every: 1 } };
    const wk = (d) => Object.keys(ros).map((x) => (PT.jobOf(x, ros, J, d) || {}).jid || '-').join('');
    ok(wk('2026-12-09') === 'abb--' && wk('2026-12-14') === 'bb--a' && wk('2026-12-13') === 'abb--', '1인 1역: 주마다 한 칸씩 돌고(쉬는 학생 2명) 같은 주에는 그대로');
    ok(PT.jobOf('s02', ros, Object.assign({}, J, { cfg: { mode: 'fix' }, fix: { s02: 'a' } }), day).jid === 'a' && PT.jobOf('s01', ros, Object.assign({}, J, { cfg: { mode: 'fix' } }), day) === null, '1인 1역: 고정이면 정한 대로');
    ok(PT.cleanMeal('현미밥 (5.6.)<br/>미역국 (5.6.13.)<br/>*배추김치 (9.)') === '현미밥\n미역국\n배추김치' && PT.dday(day, day) === 'D-Day' && PT.dday(PT.addDays(day, 3), day) === 'D-3' && PT.dday(PT.addDays(day, -1), day) === null, '급식 글 다듬기·D-day');
    ok(PT.ttOf({ base: { 1: '국어,수학' }, day: { '2026-12-14': '체육' } }, '2026-12-14').join() === '체육' && PT.ttOf({ base: { 1: '국어,,수학' } }, '2026-12-07').join('|') === '국어||수학' && PT.ttOf({ base: { 1: '국어' } }, '2026-12-12').length === 0, '시간표: 하루만 바꾼 날 우선·빈 교시 유지·주말 없음');

    // 선생님: 시간표 고치기 창
    tw.T.portalOpen('tt'); await tick(80);
    ok(tw.document.querySelector('#p-portal #pv') && !tw.T.portalDenied, '🏫 학급 화면이 열림');
    tw.document.getElementById('ttEdit').click(); await tick(30);
    const wdN = new Date().getDay(), wcol = wdN >= 1 && wdN <= 5 ? wdN : 1;
    [1, 2, 3, 4, 5].forEach((w) => { tw.document.querySelector('.modal input[data-w="' + w + '"][data-r="0"]').value = '국어'; tw.document.querySelector('.modal input[data-w="' + w + '"][data-r="2"]').value = '체육'; });
    tw.document.getElementById('ttSave').click(); await tick(80);
    ok(db.data.portal.tt.base[wcol] === '국어,,체육' && !tw.document.querySelector('.modal-bg'), '시간표 저장(빈 교시 유지)');
    // 급식: 나이스 흉내 — 학교 찾기 → 고르면 이번 주 급식을 저절로 채움
    const calls = [];
    tw.fetch = (url) => {
      calls.push(url);
      const body = /schoolInfo/.test(url) ? { schoolInfo: [{ head: [] }, { row: [{ ATPT_OFCDC_SC_CODE: 'S10', SD_SCHUL_CODE: '9000001', SCHUL_NM: '한려초등학교', ORG_RDNMA: '경상남도 통영시' }] }] }
        : /MLSV_FROM_YMD=(\d+)/.test(url) && RegExp.$1 === mon.replace(/-/g, '') ? { mealServiceDietInfo: [{ head: [] }, { row: [0, 1, 2, 3, 4].map((i) => ({ MLSV_YMD: PT.addDays(mon, i).replace(/-/g, ''), DDISH_NM: '현미밥 (5.)<br/>미역국 (5.6.)<br/>불고기 (10.)' })) }] }
        : { RESULT: { CODE: 'INFO-200', MESSAGE: '해당하는 데이터가 없습니다.' } };
      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
    };
    tw.document.getElementById('mSchool').click(); await tick(30);
    tw.document.getElementById('scQ').value = '한려초'; tw.document.getElementById('scGo').click(); await tick(60);
    tw.document.querySelector('.sc-item').click(); await tick(150);
    ok(db.data.portal.cfg.school.c === '9000001' && db.data.portal.cfg.school.o === 'S10', '학교 정하기(나이스 찾기)');
    ok(db.data.portal.meal && db.data.portal.meal[PT.addDays(mon, 4)] === '현미밥\n미역국\n불고기', '급식: 학교를 정하면 이번 주가 저절로 채워짐(알레르기 번호 뺌)');
    const nCalls = calls.length; await tw.T.FB.update('', { 'portal/events/e1': { title: '현장체험학습', date: PT.addDays(day, 3), icon: '🚌' } }); await tick(120);
    ok(calls.length === nCalls, '급식 자동 채우기는 주마다 한 번만(데이터가 올 때마다 다시 부르지 않음)');
    await tw.T.FB.update('', { ['portal/meal/' + PT.addDays(mon, 4)]: '직접 쓴 급식' });
    ok((await tw.T._neis('mealServiceDietInfo', { MLSV_FROM_YMD: '20200101' })).length === 0, '나이스에 자료가 없으면 빈 목록');
    // 1인 1역: 기본 역할 넣기
    tw.T.portalOpen('jobs'); await tick(80);
    tw.document.getElementById('jPre').click(); await tick(100);
    ok(Object.keys(db.data.portal.jobs.list).length === 12 && db.data.portal.jobs.cfg.mode === 'rot' && tw.document.querySelectorAll('#p-portal .tbl.jobs tr').length === 13, '기본 역할 12개 + 이번 주 표');
    // 달력 창
    tw.T.portalOpen('cal'); await tick(80);
    tw.document.getElementById('evAdd').click(); await tick(30);
    tw.document.getElementById('eT').value = '수행평가'; tw.document.getElementById('eD').value = PT.addDays(day, 1); tw.document.getElementById('eS').click(); await tick(80);
    ok(Object.values(db.data.portal.events).some((e) => e.title === '수행평가') && tw.document.querySelectorAll('#p-portal .pv-list li').length === 2, '일정 더하기');

    // 📥 일정 한꺼번에 올리기 (엑셀·붙여넣기)
    const pd = (x) => PT.parseDate(x, '2026-12-11');
    ok(pd('2026-12-24') === '2026-12-24' && pd('2026. 12. 24.') === '2026-12-24' && pd('20261224') === '2026-12-24' && pd('12/24') === '2026-12-24' && pd('1.5') === '2027-01-05' && pd('3월 2일(화)') === '2026-03-02' && pd('12/24/26') === '2026-12-24' && pd('12/24~12/26') === '2026-12-24' && pd('2/30') === null && pd('방학') === null, '날짜 글 읽기(여러 모양·해 없으면 학년도 안·없는 날 거절)');
    const pe = PT.parseEvents('날짜\t일정\tD-day\n12/24\t겨울방학식\t\n2027-01-04\t개학\tN\n몰라\t이상한 줄\n1/8,수학 단원평가', '2026-12-11');
    ok(pe.length === 4 && pe[0].icon === '🏖️' && pe[0].dd === true && pe[1].dd === false && pe[2].err && pe[3].date === '2027-01-08' && pe[3].icon === '📝' && pe[2].line === 4, '일정 표 읽기(머리글·아이콘 짐작·D-day 끄기·오류 줄·쉼표)');
    const evN = Object.keys(db.data.portal.events).length;
    tw.document.getElementById('evUp').click(); await tick(30);
    const eta = tw.document.getElementById('evTa');
    eta.value = PT.addDays(day, 1) + '\t수행평가\n' + PT.addDays(day, 20) + '\t겨울방학식\n' + PT.addDays(day, 20) + '\t겨울 방학식\n엉터리\t줄\n' + PT.addDays(day, 30) + '\t학급 다모임\t🎈\tN';
    eta.dispatchEvent(new tw.Event('input')); await tick(30);
    ok(/새 일정 2개/.test(tw.document.getElementById('evPv').textContent) && /이미 있음 2개/.test(tw.document.getElementById('evPv').textContent) && /읽지 못한 줄 1개/.test(tw.document.getElementById('evPv').textContent) && !tw.document.getElementById('evSave').disabled, '올리기 미리보기: 새 일정 2 · 이미 있음 2(있는 것·표 안 중복) · 오류 1');
    tw.document.getElementById('evSave').click(); await tick(100);
    const evs = Object.values(db.data.portal.events);
    ok(evs.length === evN + 2 && evs.some((e) => e.title === '학급 다모임' && e.icon === '🎈' && e.dd === false) && evs.filter((e) => e.title === '수행평가').length === 1 && !tw.document.querySelector('.modal-bg'), '일정 저장(중복·오류 줄 빼고, 아이콘·D-day 끄기 반영)');
    await tw.T.FB.update('', Object.fromEntries(Object.entries(db.data.portal.events).filter(([, e]) => e.title === '겨울방학식' || e.title === '학급 다모임').map(([k]) => ['portal/events/' + k, null]))); await tick(60);

    // 🗓️ 달력 보기 (교사): 달 넘기기 · 날짜를 누르면 그날 일정 더하기/고치기 · 목록 보기
    ok(PT.monthWeeks('2026-12').length === 5 && PT.monthWeeks('2026-12')[0][2] === '2026-12-01' && PT.monthWeeks('2027-02')[0][1] === '2027-02-01' && PT.addMonth('2026-12', 1) === '2027-01', '달력 칸 계산(첫 요일·달 넘기기)');
    const mNow = day.slice(0, 7), cell = (w, d) => w.document.querySelector('.cal-cell[data-day="' + d + '"]');
    ok(tw.document.querySelectorAll('#p-portal .cal-cell[data-day]').length === new Date(+mNow.slice(0, 4), +mNow.slice(5), 0).getDate() && cell(tw, day).classList.contains('today'), '교사 달력: 이번 달 칸·오늘 표시');
    const e3 = PT.addDays(day, 3);
    if (e3.slice(0, 7) !== mNow) { tw.document.getElementById('calNext').click(); await tick(80); }
    ok(cell(tw, e3).classList.contains('has') && /현장체험학습/.test(cell(tw, e3).textContent), '일정이 그 날짜 칸에 보임(달 넘기기 포함)');
    cell(tw, e3).click(); await tick(30);
    ok(/현장체험학습/.test(tw.document.querySelector('.modal').textContent) && tw.document.getElementById('dayAdd'), '일정 있는 날을 누르면 그날 창');
    tw.document.getElementById('dayAdd').click(); await tick(30);
    ok(tw.document.getElementById('eD').value === e3, '이날 일정 더하기 → 날짜가 채워짐');
    tw.document.getElementById('eT').value = '도시락 준비'; tw.document.getElementById('eS').click(); await tick(80);
    ok(Object.values(db.data.portal.events).some((e) => e.title === '도시락 준비' && e.date === e3) && /\+1|도시락/.test(cell(tw, e3).textContent), '달력에서 더한 일정 저장');
    await tw.T.FB.update('', Object.fromEntries(Object.entries(db.data.portal.events).filter(([, e]) => e.title === '도시락 준비').map(([k]) => ['portal/events/' + k, null]))); await tick(60);
    tw.document.querySelector('#calSeg [data-v="list"]').click(); await tick(80);
    ok(cell(tw, '2026-12-25') ? cell(tw, '2026-12-25').classList.contains('sun') : true, '공휴일은 빨간 날(쉬는 날에도 체크 받기를 켜도)');
    ok(!tw.document.querySelector('#p-portal .cal') && tw.document.querySelectorAll('#p-portal .pv-list li').length === 2, '📋 목록 보기로 바꾸기');
    tw.document.querySelector('#calSeg [data-v="cal"]').click(); await tick(80);

    // 학생 둘 (비밀번호를 아직 안 정한 번호로)
    const free = tw.T.students().filter((x) => !(db.data.pins || {})[x.sid]);
    const A = free[0], B = free[1];
    ok(!!A && !!B, '시험할 학생 두 명');
    await tw.T.FB.update('', { ['pins/' + A.sid]: '2468', ['pinset/' + A.sid]: true, ['pins/' + B.sid]: '1357', ['pinset/' + B.sid]: true, 'bind/stuPA': { s: A.sid, p: '2468' }, 'bind/stuPB': { s: B.sid, p: '1357' } });
    const sScr = ['js/config.js', 'js/common.js', 'js/bank.js', 'js/portal.js', 'js/s-portal.js', 'js/student.js'];
    const fa = db.client('stuPA'), fb2 = db.client('stuPB');
    const pa = page('index.html', sScr, fa), pb = page('index.html', sScr, fb2);
    await tick(200);
    const txt = (w) => w.document.getElementById('view').textContent;
    ok(pa.document.querySelector('.tab.on[data-t="home"]') && pa.document.querySelector('.hm-top'), '학생: 들어오면 🏠 오늘부터');
    ok(/현장체험학습/.test(txt(pa)) && /D-1/.test(txt(pa)) && pa.document.querySelectorAll('.dd').length === 2, 'D-day 쪽지(가까운 순)');
    const sd = (() => { let d = day; for (let i = 0; i < 14 && pa.offDay(d, {}); i++) d = PT.addDays(d, 1); return d; })();
    ok(pa.document.querySelectorAll('.tt-list li').length === 3 && pa.document.querySelector('.tt-list li.none'), '시간표 3교시(빈 교시 표시)');
    ok(sd > PT.addDays(mon, 4) || /미역국|직접 쓴 급식/.test(txt(pa)), '오늘 급식이 보임');
    const jobA = PT.jobOf(A.sid, db.data.roster, db.data.portal.jobs, day);
    if (jobA) {
      ok(new RegExp(jobA.name).test(txt(pa)) && pa.document.getElementById('jobDone'), '내 역할이 오늘 할 일에 보임 (' + jobA.name + ')');
      const led = () => Object.values((db.data.bank.ledger || {})[A.sid] || {});
      pa.document.getElementById('jobDone').click(); await tick(120);
      ok(db.data.portal.jobdone[A.sid][day] === true && led().filter((e) => e.app === 'class' && e.amt === 1).length === 1, '[했어요] → 기록 + MKL +1 (🏫 학급 생활)');
      pa.document.getElementById('jobDone').click(); await tick(120);
      ok(!((db.data.portal.jobdone || {})[A.sid] || {})[day] && led().filter((e) => e.app === 'class' && e.amt === -1).length === 1, '[취소] → 기록 지움 + MKL 되돌림');
      pa.document.getElementById('jobDone').click(); await tick(120);
      ok(led().filter((e) => e.app === 'class').reduce((a, e) => a + e.amt, 0) === 1, '다시 [했어요] → 다시 받음(합계 1)');
      tw.T.portalOpen('jobs'); await tick(80);
      ok(/✓/.test(tw.document.querySelector('#p-portal .tbl.jobs').textContent), '선생님 역할표에 오늘 한 학생 ✓');
    } else ok(true, '(이 학생은 이번 주 쉬는 차례)');
    const goTodo = pa.document.querySelector('.todo[data-go]');
    if (goTodo) { const bid = goTodo.dataset.go; goTodo.click(); await tick(60); ok(pa.document.querySelector('.tab.on[data-t="' + bid + '"]') || pa.document.querySelector('.tabs.sub .tab.on[data-t="' + bid + '"]'), '오늘 할 일의 보드를 누르면 그 보드로'); click(pa, '.tab[data-t="home"]'); await tick(60); }

    // 💌 칭찬: 보내기 → 선생님 전달(+1) → 받은 학생
    click(pa, '.tab[data-t="cls"]'); await tick(60);
    pa.document.querySelector('.p-nav [data-s="praise"]').click(); await tick(40);
    pa.document.getElementById('prNew').click(); await tick(30);
    pa.document.getElementById('prTo').value = B.sid; pa.document.getElementById('prText').value = '줄넘기를 끝까지 알려 줘서 고마워'; pa.document.getElementById('prAnon').checked = true;
    pa.document.getElementById('prSend').click(); await tick(100);
    const wait = Object.entries(db.data.portal.praise || {}), pid0 = wait[0][0];
    let inb = Object.values((db.data.portal.inbox || {})[B.sid] || {});
    ok(wait.length === 1 && wait[0][1].from === A.sid && wait[0][1].to === B.sid && wait[0][1].anon === true && wait[0][1].st === 'sent' && !pa.document.querySelector('.modal-bg'), '칭찬 보내기 → 기록(누가 보냈는지 남음)');
    ok(inb.length === 1 && inb[0].from === '비밀 친구' && inb[0].text === '줄넘기를 끝까지 알려 줘서 고마워', '바로 친구 편지함으로(비밀 친구는 이름 숨김)');
    const den = (pr) => pr.then(() => false, () => true);
    const pair = (who, pid, pr, ib) => who.update('', { ['portal/praise/' + pid]: pr, ['portal/inbox/' + pr.to + '/' + pid]: ib });
    ok(await den(pair(fa, 'fk1', { from: B.sid, to: A.sid, text: '남의 이름으로', at: 1, st: 'sent' }, { text: '남의 이름으로', from: B.name, at: 1 })), '규칙: 남의 이름으로 칭찬 보내기 거절');
    ok(await den(pair(fa, 'fk2', { from: A.sid, to: A.sid, text: '나에게', at: 1, st: 'sent' }, { text: '나에게', from: A.name, at: 1 })) && await den(fa.set('portal/inbox/' + B.sid + '/x', { text: '가짜', from: '비밀 친구', at: 1 })), '규칙: 나에게 보내기·기록 없이 편지만 넣기 거절');
    ok(await den(pair(fa, 'fk3', { from: A.sid, to: B.sid, text: '기록 글', at: 1, st: 'sent' }, { text: '편지함엔 다른 글', from: A.name, at: 1 })) &&
      await den(pair(fa, 'fk4', { from: A.sid, to: B.sid, text: '이름 숨기기', at: 1, st: 'sent' }, { text: '이름 숨기기', from: '비밀 친구', at: 1 })) &&
      await den(pair(fa, 'fk5', { from: A.sid, to: B.sid, text: '남의 이름 쓰기', at: 1, st: 'sent' }, { text: '남의 이름 쓰기', from: '선생님', at: 1 })), '규칙: 기록과 다른 글·비밀 표시 없이 이름 숨기기·보낸 이름 지어내기 거절');
    ok(await den(fa.get('portal/praise')) && await den(fa.get('portal/inbox/' + B.sid)) && await den(fb2.get('portal/suggest/' + A.sid)), '규칙: 칭찬 기록·남의 편지·남의 건의는 못 읽음');
    await pair(fb2, 'pk2', { from: B.sid, to: A.sid, text: '이름 밝히고 고마워', at: db.now, st: 'sent' }, { text: '이름 밝히고 고마워', from: B.name, at: db.now }); await tick(60);
    ok(db.data.portal.inbox[A.sid].pk2.from === B.name, '이름을 밝히면 보낸 학생 이름으로');
    tw.T.go('home'); await tick(80);
    tw.T.dockOpen('todo'); await tick(40);
    ok(tw.document.querySelector('.modal .h-alert[data-pv="praise"]') && /새 칭찬 2통/.test(tw.document.querySelector('.modal .h-alert[data-pv="praise"]').textContent), '🔔 알림 창: 새 칭찬 2통');
    tw.document.querySelector('.modal .h-alert[data-pv="praise"]').click(); await tick(80);
    ok(!tw.document.querySelector('.modal'), '알림 줄을 누르면 창이 닫히고 그 화면으로');
    ok(tw.document.querySelectorAll('#p-portal .mbx').length === tw.T.students().length && !tw.document.querySelector('#p-portal .mb-list'), '칭찬 첫 화면 = 우편함(학생마다 한 칸, 닫혀 있음)');
    tw.document.querySelector('#prSeg [data-v="log"]').click(); await tick(60);
    const logTxt = tw.document.querySelector('#p-portal .pv').textContent;
    ok(logTxt.indexOf(A.name) >= 0 && logTxt.indexOf(B.name) >= 0 && /비밀 친구로 보냄/.test(logTxt) && /줄넘기/.test(logTxt) && tw.document.querySelectorAll('#p-portal [data-px]').length === 2, '선생님 화면: 누가 → 누구에게 · 비밀 친구로 보낸 것도 보임');
    tw.T.go('home'); await tick(80);
    tw.T.dockOpen('todo'); await tick(40);
    ok(!tw.document.querySelector('.modal .h-alert[data-pv="praise"]'), '본 뒤에는 새 칭찬 알림이 사라짐');
    tw.document.querySelector('.modal [data-close]').click(); await tick(30);
    tw.T.portalOpen('praise'); await tick(80);
    const balB = () => tw.BANK.balance((db.data.bank.ledger || {})[B.sid]), balA = () => tw.BANK.balance((db.data.bank.ledger || {})[A.sid]);
    const b0 = balB(), a0p = balA();
    ok(!Object.values((db.data.bank.ledger || {})[A.sid] || {}).some((l) => /칭찬/.test(l.why || '')), '칭찬을 보냈다고 MKL 이 저절로 생기지 않음');
    tw.document.querySelector('#p-portal [data-mk="' + pid0 + '"]').click(); await tick(100);
    ok(balA() === a0p + 1 && balB() === b0 + 1 && db.data.portal.praise[pid0].mkl === true && !tw.document.querySelector('#p-portal [data-mk="' + pid0 + '"]') && /MKL 줌/.test(tw.document.querySelector('#p-portal').textContent), '선생님이 [💰 두 사람 +1씩] → 보낸 학생·받은 학생 모두 +1(편지마다 한 번)');
    ok(Object.values(db.data.bank.ledger[B.sid]).some((l) => /칭찬을 받았어요/.test(l.why || '') && l.ref === 'praise:' + pid0 && l.app === 'teacher') && Object.values(db.data.bank.ledger[A.sid]).some((l) => /칭찬을 보냈어요/.test(l.why || '') && l.ref === 'praise:' + pid0), '장부에 보낸 쪽·받은 쪽 까닭이 따로 남음');
    // ✔ 읽음 처리: MKL 없이 '선생님이 확인함'만 — 편지마다 [💰 MKL 주기]·[✔ 읽음 처리] 두 단추
    { const P = () => tw.document.querySelector('#p-portal'), a2 = balA(), b2 = balB();
      ok(P().querySelector('[data-mk="pk2"]') && P().querySelector('[data-tr="pk2"]') && /MKL 주기/.test(P().querySelector('[data-mk="pk2"]').textContent) && /읽음 처리/.test(P().querySelector('[data-tr="pk2"]').textContent) && !P().querySelector('[data-tr="' + pid0 + '"]'), '칭찬마다 [💰 MKL 주기]·[✔ 읽음 처리] (MKL 준 편지에는 없음)');
      ok(/아직 확인 안 한 칭찬 1통/.test(P().textContent), '아직 확인 안 한 칭찬 수');
      P().querySelector('[data-tr="pk2"]').click(); await tick(80);
      ok(db.data.portal.praise.pk2.tr === true && !db.data.portal.praise.pk2.mkl && balA() === a2 && balB() === b2 && !P().querySelector('[data-tr="pk2"]') && P().querySelector('[data-mk="pk2"]') && /모든 칭찬을 확인했어요/.test(P().textContent), '[✔ 읽음 처리] → 확인 표시만(MKL 없음), 나중에 MKL 은 줄 수 있음');
      let bad = false; await db.client('stuUID1').update('', { 'portal/praise/pk2/tr': null }).catch(() => { bad = true; });
      ok(bad, '학생은 읽음 표시를 못 바꿈'); }
    tw.document.querySelector('#p-portal [data-px="pk2"]').click(); await confirmAsk(tw); await tick(80);
    ok(!db.data.portal.praise.pk2 && !(db.data.portal.inbox[A.sid] || {}).pk2, '🗑 지우기 → 기록과 받은 학생 편지함에서 함께');
    // 예전 방식으로 기다리던 편지(st wait)도 전달할 수 있다
    await tw.T.FB.update('', { 'portal/praise/old1': { from: A.sid, to: B.sid, text: '예전 편지', at: 5, st: 'wait' } }); await tick(80);
    { const a1 = balA(), b1 = balB();
      tw.document.querySelector('#p-portal [data-ok="old1"][data-m]').click(); await tick(100);
      ok(db.data.portal.praise.old1.st === 'sent' && db.data.portal.inbox[B.sid].old1.text === '예전 편지' && balA() === a1 + 1 && balB() === b1 + 1, '예전 방식으로 기다리던 편지 전달 + 두 사람 💰1'); }
    await tw.T.FB.update('', { 'portal/praise/old1': null, ['portal/inbox/' + B.sid + '/old1']: null }); await tick(60);
    inb = Object.values(db.data.portal.inbox[B.sid]);
    ok(/칭찬 편지가 1통/.test(txt(pb)), '받은 학생 🏠 오늘에 새 편지 알림');
    pb.document.querySelector('.todo[data-sec="praise"]').click(); await tick(60);
    ok(pb.document.querySelector('#myBox.fresh') && !pb.document.querySelector('.letter-list') && !/줄넘기/.test(txt(pb)) && /새 칭찬 1통/.test(txt(pb)), '학생: 내 우체통 하나만(닫혀 있고 새 편지 깃발)');
    await tick(1700);
    ok(!Object.values(db.data.portal.inbox[B.sid])[0].seen, '우체통을 열기 전에는 읽음 처리 안 됨');
    pb.document.getElementById('myBox').click(); await tick(60);
    ok(!/줄넘기/.test(txt(pb)) && pb.document.querySelector('.letter-list li.new.sealed [data-let]') && pb.document.querySelector('#myBox.open') && pb.document.querySelectorAll('#myBox .env.new').length === 1 && /안 읽은 편지 1 \/ 모두 1통/.test(txt(pb)), '우체통을 누르면 봉인된 봉투가 보임(아직 내용·읽음 아님)');
    await tick(1700);
    ok(!Object.values(db.data.portal.inbox[B.sid])[0].seen, '우체통만 열어서는 읽음 처리 안 됨');
    { // 선생님 화면: 안 읽음 1 / 1통
      tw.document.querySelector('#prSeg [data-v="box"]').click(); await tick(60);
      const f = tw.document.querySelector('.mbx[data-mbx="' + B.sid + '"]');
      ok(/안 읽음 1\s*\/ 1통/.test(f.textContent) && f.querySelectorAll('.env.new').length === 1 && /아직 안 읽은 편지 \d+ \/ \d+통/.test(tw.document.querySelector('.mb-bar').textContent), '선생님 우편함: 안 읽음 1 / 1통 + 봉인된 봉투');
      pb.document.querySelector('[data-let]').click(); await tick(100);
      ok(/줄넘기/.test(txt(pb)) && !pb.document.querySelector('.letter-list .sealed') && pb.document.querySelector('.letter-list li.just') && Object.values(db.data.portal.inbox[B.sid])[0].seen === true && /모두 읽었어요/.test(txt(pb)) && !pb.document.querySelector('#myBox .env.new'), '봉투를 눌러 열면 내용이 보이고 그 편지만 읽음');
      const f2 = tw.document.querySelector('.mbx[data-mbx="' + B.sid + '"]');
      ok(/1통 · 다 읽음/.test(f2.textContent) && !f2.querySelector('.env.new') && !f2.classList.contains('fresh'), '선생님 우편함: 다 읽음으로 바뀜');
      tw.document.querySelector('#prSeg [data-v="log"]').click(); await tick(60); }

    // 🗓️ 학생 달력
    pb.document.querySelector('.p-nav [data-s="cal"]').click(); await tick(40);
    if (e3.slice(0, 7) !== mNow) { pb.document.getElementById('calNext').click(); await tick(40); }
    ok(pb.document.querySelector('.cal') && cell(pb, e3).classList.contains('has'), '학생 달력에 일정 칸');
    cell(pb, e3).click(); await tick(40);
    ok(/현장체험학습/.test(pb.document.querySelector('.cal-day').textContent) && /D-3/.test(pb.document.querySelector('.cal-day').textContent) && cell(pb, e3).classList.contains('sel') && pb.document.querySelector('.cal-list'), '날짜를 누르면 그날 일정 + 아래 다가오는 일정 목록');
    pb.document.getElementById('calPrev').click(); await tick(40); pb.document.getElementById('calPrev').click(); await tick(40);
    ok(pb.document.getElementById('calNow') && !pb.document.querySelector('.cal-day'), '달 넘기기 · [이번 달] 단추');

    // 📮 건의함 → 답장 → 투표로
    pb.document.querySelector('.p-nav [data-s="box"]').click(); await tick(40);
    pb.document.getElementById('bxNew').click(); await tick(30);
    pb.document.querySelector('.modal [data-k="agenda"]').click(); pb.document.getElementById('bxText').value = '학급 놀이 시간에 할 놀이 정하기'; pb.document.getElementById('bxSend').click(); await tick(100);
    const sg = Object.entries((db.data.portal.suggest || {})[B.sid] || {});
    ok(sg.length === 1 && sg[0][1].kind === 'agenda', '건의함: 회의 안건 쓰기');
    ok(await den(fb2.set('portal/suggest/' + B.sid + '/fake', { text: '내가 답장까지', at: 1, re: '좋아요' })) && await den(fb2.set('portal/suggest/' + B.sid + '/' + sg[0][0] + '/seen', true)), '규칙: 답장 지어내기·답장 전 읽음 표시 거절');
    tw.T.portalOpen('box'); await tick(80);
    tw.document.querySelector('#p-portal [data-re]').click(); await tick(30);
    tw.document.getElementById('reT').value = '좋은 생각이에요. 투표로 정해 봐요!'; tw.document.getElementById('reS').click(); await tick(100);
    ok(db.data.portal.suggest[B.sid][sg[0][0]].re && /좋은 생각/.test(txt(pb)) && pb.document.querySelector('.box-list .re.new'), '선생님 답장 → 학생 화면');
    tw.document.querySelector('#p-portal [data-tv]').click(); await tick(100);
    ok(tw.document.getElementById('vT') && tw.document.getElementById('vT').value === '학급 놀이 시간에 할 놀이 정하기', '안건 → 투표 만들기 창(제목 채움)');
    tw.document.getElementById('vO').value = '피구\n보드게임\n피구'; tw.document.getElementById('vS').click(); await tick(100);
    const vid = Object.keys(db.data.portal.votes)[0], V = () => db.data.portal.votes[vid];
    ok(V().open === true && Object.keys(V().opts).length === 2, '투표 열기(같은 보기는 한 번만)');
    // 🗳️ 투표
    click(pa, '.tab[data-t="home"]'); await tick(60);
    ok(/투표: 학급 놀이/.test(txt(pa)), '학생 🏠 오늘에 열린 투표');
    pa.document.querySelector('.todo[data-sec="vote"]').click(); await tick(60);
    pa.document.querySelector('.vopt[data-o="o1"]').click(); await tick(60);
    pb.document.querySelector('.p-nav [data-s="vote"]').click(); await tick(40);
    pb.document.querySelector('.vopt[data-o="o2"]').click(); await tick(60);
    pb.document.querySelector('.vopt[data-o="o1"]').click(); await tick(60);
    ok(db.data.portal.cast[A.sid][vid] === 'o1' && db.data.portal.cast[B.sid][vid] === 'o1' && pb.document.querySelector('.vopt.on[data-o="o1"]'), '투표하기·마감 전 바꾸기');
    ok(await den(fa.set('portal/cast/' + B.sid + '/' + vid, 'o2')) && await den(fa.set('portal/cast/' + A.sid + '/' + vid, 'o9')) && await den(fa.get('portal/cast/' + B.sid)) && !/\d명|[12]표/.test(pa.document.querySelector('.vote').textContent), '규칙: 남의 표·없는 보기 거절, 남의 표 못 읽음, 진행 중 결과 안 보임');
    tw.T.portalOpen('vote'); await tick(80);
    ok(/2\/\d+명 투표/.test(tw.document.querySelector('#p-portal .vote-card').textContent), '선생님: 실시간 투표 수');
    tw.document.querySelector('#p-portal [data-vc]').click(); await tick(100);
    ok(V().open === false && V().res.o1 === 2 && V().res.o2 === 0 && await den(fa.set('portal/cast/' + A.sid + '/' + vid, 'o2')), '마감 → 결과 발표, 마감 뒤 투표 거절');
    ok(pa.document.querySelector('.vote.done .vres.top') && /피구/.test(pa.document.querySelector('.vote.done .vres.top').textContent), '학생 화면에 결과');
    tw.document.querySelector('#p-portal [data-vx]').click(); await confirmAsk(tw); await tick(60);
    ok(!db.data.portal.votes && !db.data.portal.cast, '투표를 지우면 표도 함께 지움');
    // 📒 내 기록
    click(pb, '.tab[data-t="me"]'); await tick(60);
    const tiles = Array.from(pb.document.querySelectorAll('.me-tile b')).map((x) => x.textContent);
    ok(tiles.length === 4 && tiles[2] === '1' && /이번 달 모은 MKL/.test(txt(pb)), '내 기록: 받은 칭찬 1 · 이번 달 MKL');
    // 고치는 길: 역할을 지우면 고정 배정도 풀림 / 포털을 못 읽는 옛 규칙이면 안내만
    const j1 = Object.keys(db.data.portal.jobs.list)[0];
    await tw.T.FB.update('', { 'portal/jobs/cfg/mode': 'fix', ['portal/jobs/fix/' + A.sid]: j1 }); await tick(60);
    tw.T.portalOpen('jobs'); await tick(80);
    tw.document.querySelector('#p-portal [data-je="' + j1 + '"]').click(); await tick(30);
    tw.document.getElementById('jDel').click(); await confirmAsk(tw); await tick(80);
    ok(!db.data.portal.jobs.list[j1] && !(db.data.portal.jobs.fix || {})[A.sid], '역할을 지우면 그 역할의 고정 배정도 풀림');

    // ㉝ 🎲 뽑기 · 🤝 짝 매칭 · 💬 채팅방 · 📌 게시판 (2026-12-11)
    console.log('㉝ 발표자 뽑기 · 짝 매칭 · 채팅방 · 게시판');
    {
      const tday = tw.todayStr(), td = tw.document, q = (sel) => td.querySelector(sel), closeM = (w) => { const b = w.document.querySelector('.modal-bg [data-close]'); if (b) b.click(); };
      await tw.T.FB.update('', { ['att/' + tday]: null }); await tick(60);   // 앞 시험이 남긴 오늘 결석(아무 학생)을 지우고 시작 — 시험할 학생이 결석이면 낱말을 못 받는다
      const stAll = tw.T.students(), isAbs = (x) => tw.absentOn(db.data.att, x.sid, tday);
      const X = stAll.find((x) => x.sid !== A.sid && x.sid !== B.sid && !isAbs(x)), pres0 = stAll.filter((x) => !isAbs(x)).length;   // 앞 시험이 남긴 결석이 있을 수 있어 지금 출석 수를 센다
      const sSec = async (w, sct) => { click(w, '.tab[data-t="cls"]'); await tick(50); w.document.querySelector('.p-nav [data-s="' + sct + '"]').click(); await tick(50); };
      // --- 🎲 발표자 뽑기 ---
      tw.__fastPick = true; tw.localStorage.removeItem('cc_pick_' + tday);
      tw.T.portalOpen('pick'); await tick(100);
      ok(!!q('#p-portal #pkGo') && !!q('#p-portal #mtGo'), '🎲 뽑기 화면(발표자 뽑기 + 짝 매칭)');
      q('#pkGo').click(); await tick(200);
      ok(td.querySelectorAll('.modal-bg .pick-roll b.fin').length === 1, '뽑기: 한 명이 뽑힘');
      closeM(tw); await tick(80);
      const first = q('#p-portal .pick-res b').textContent;
      q('#pkN [data-n="3"]').click(); await tick(80); q('#pkGo').click(); await tick(200);
      const three = [...td.querySelectorAll('.modal-bg .pick-roll b.fin')].map((b) => b.textContent);
      ok(three.length === 3 && new Set(three).size === 3 && three.indexOf(first) < 0, '3명 뽑기: 서로 다르고, 앞에서 뽑힌 학생은 빠짐');
      closeM(tw); await tick(80);
      ok(/4명 뽑힘/.test(q('#pkReset').textContent), '뽑힌 학생 수 기억');
      await tw.T.FB.update('', { ['att/' + tday + '/' + X.sid]: { t: 'abs', r: 'sick', at: 1 } }); await tick(120);
      ok(new RegExp('출석한 학생 ' + (pres0 - 1) + '명').test(q('#p-portal .pv').textContent) && new RegExp('결석 ' + (stAll.length - pres0 + 1) + '명').test(q('#p-portal .pv').textContent), '결석 학생은 뽑기에서 빠짐');
      q('#pkReset').click(); await tick(80);
      ok(!q('#pkReset') && !q('#p-portal .pick-res'), '[처음부터]');
      // --- 🎡 순서 뽑기 (2026-12-25) ---
      q('#p-portal #roGo').click(); await tick(80);
      const ro = td.querySelector('.roul'), roNames = () => tw.ROULETTE.parseNames(ro.querySelector('.ro-names').value);
      ok(!!ro && roNames().length === pres0 - 1 && roNames().indexOf(X.name) < 0, '🎡 순서 뽑기: 출석한 학생 이름이 미리 들어감(결석 빼고)');
      const dbBefore = JSON.stringify(db.data);
      ro.querySelector('.ro-go').click(); await tick(150);
      const roLi = [...ro.querySelectorAll('.ro-list li .nm')].map((x) => x.textContent);
      ok(roLi.length === pres0 - 1 && roLi.slice().sort().join() === roNames().slice().sort().join(), '순서 뽑기: 모두 한 번씩 도착 순서에');
      ok(td.querySelectorAll('.modal-bg .ro-pod > div').length === 3 && td.querySelectorAll('.modal-bg .ro-sumlist li').length === pres0 - 4, '끝나면 결과 요약 창(1~3번째 + 나머지)');
      ok(JSON.stringify(db.data) === dbBefore, '순서 뽑기는 아무것도 저장하지 않음');
      td.querySelector('.modal-bg #roAgain').click(); await tick(80);
      ok(!ro.querySelector('.ro-list li') && /준비 완료/.test(ro.querySelector('.ro-status').textContent), '[다시 하기] → 준비 상태');
      // 🙅 뺄 사람 고르기 · 모둠별 · 🔀 자리 섞기
      const onN = () => ro.querySelectorAll('.ro-chip.on').length, Y = stAll.find((x) => x.sid !== X.sid && !isAbs(x));
      ok(ro.querySelectorAll('.ro-chip').length === stAll.length && onN() === pres0 - 1 && ro.querySelector('.ro-chip[data-s="' + X.sid + '"]').classList.contains('abs') && !ro.querySelector('.ro-chip[data-s="' + X.sid + '"]').classList.contains('on'), '이름 칩: 모든 학생, 결석 학생은 빠진 채로');
      ro.querySelector('.ro-chip[data-s="' + Y.sid + '"]').click(); await tick(30);
      ok(roNames().length === pres0 - 2 && roNames().indexOf(Y.name) < 0 && ro.querySelector('.ro-cnt').textContent === (pres0 - 2) + '명', '이름 칩을 누르면 그 학생이 빠짐');
      ro.querySelector('.ro-mix').click(); await tick(30);
      ok(roNames().length === pres0 - 2 && /준비 완료/.test(ro.querySelector('.ro-status').textContent), '[🔀 자리 섞기] 뒤에도 뺀 사람은 그대로·준비 상태');
      ro.querySelector('.ro-chip[data-s="' + Y.sid + '"]').click(); await tick(30);
      ok(roNames().length === pres0 - 1 && roNames().indexOf(Y.name) >= 0, '다시 누르면 들어옴');
      { const gh = ro.querySelector('.ro-gh'), inRow = gh.parentNode.querySelectorAll('.ro-chip.on').length, before = roNames().length; gh.click(); await tick(30);
        ok(inRow > 0 && roNames().length === before - inRow && !ro.querySelector('.ro-gh').parentNode.querySelector('.ro-chip.on'), '모둠 이름을 누르면 그 모둠이 통째로 빠짐');
        ro.querySelector('.ro-gh').click(); await tick(30);
        ok(roNames().length === before, '모둠 이름을 다시 누르면 출석한 모둠원이 다시 들어옴'); }
      ro.querySelector('.ro-none').click(); await tick(30);
      ok(roNames().length === 0 && ro.querySelector('.ro-go').disabled, '[모두 빼기] → 출발 못 함');
      ro.querySelector('.ro-chip[data-s="' + X.sid + '"]').click(); await tick(30);
      ok(roNames().join() === X.name, '결석 학생도 눌러서 넣을 수 있음');
      ro.querySelector('.ro-all').click(); await tick(30);
      ok(roNames().length === pres0 - 1 && roNames().indexOf(X.name) < 0, '[모두 넣기] → 출석한 학생 모두(결석은 빼고)');
      { const gN = Object.keys(tw.T.grpFor(tw.T.M) || {}).length; ro.querySelector('.ro-mode [data-m="grp"]').click(); await tick(30);
        if (gN) { ok(roNames().length === gN && ro.querySelectorAll('.ro-chip').length === gN, '[모둠 이름] → 모둠 순서 뽑기(모둠 수만큼)');
          ro.querySelector('.ro-chip').click(); await tick(30); ok(roNames().length === gN - 1, '모둠 칩을 누르면 그 모둠이 빠짐'); ro.querySelector('.ro-all').click(); await tick(30); }
        else ok(roNames().length === pres0 - 1, '모둠이 없으면 [모둠 이름]으로 안 바뀜');
        ro.querySelector('.ro-mode [data-m="st"]').click(); await tick(30);
        ok(roNames().length === pres0 - 1, '[학생]으로 돌아오면 고른 그대로'); }
      ro.querySelector('.ro-names').value = '가, 나\n다'; ro.querySelector('.ro-names').oninput(); await tick(30);
      ok(/3명/.test(ro.querySelector('.ro-cnt').textContent), '이름을 고쳐 쓰면 구슬 수가 바로 바뀜(쉼표·줄바꿈)');
      ro.querySelector('.ro-x').click(); await tick(30);
      ok(!td.querySelector('.roul'), '[닫기]');
      // --- 🤝 짝 매칭 ---
      q('#mtGo').click(); await tick(150);
      const MW = () => db.data.portal.matchw || {};
      const cnt = {}; Object.values(MW()).forEach((o) => (cnt[o.w] = (cnt[o.w] || 0) + 1));
      ok(db.data.portal.match.at > 0 && Object.keys(MW()).length === pres0 - 1 && !MW()[X.sid] && Object.values(cnt).every((n) => n >= 2 && n <= 3), '짝 매칭 시작: 출석한 학생에게 낱말, 혼자 남는 학생 없음');
      ok(!q('#p-portal .match-tbl') && /진행 중/.test(q('#p-portal .pv').textContent), '선생님 화면: 낱말은 가려 둠');
      click(pa, '.tab[data-t="home"]'); await tick(80);
      ok(pa.document.querySelector('#mtOpen') && txt(pa).indexOf(MW()[A.sid].w) >= 0, '학생 🏠 오늘: 내 낱말이 보임');
      ok(await den(fa.get('portal/matchw/' + B.sid)) && await den(fa.get('portal/matchw')) && await den(fa.set('portal/matchw/' + A.sid, { w: '바꿈', at: 1 })), '규칙: 남의 낱말은 못 읽고, 내 낱말도 못 바꿈');
      pa.document.querySelector('#mtOpen').click(); await tick(40);
      ok(/같은 낱말을 가진 친구/.test(pa.document.querySelector('.match-card').textContent), '낱말 크게 보기(결과 공개 전)');
      closeM(pa); await tick(40);
      q('#mtRes').click(); await tick(150);
      const myG = Object.values(db.data.portal.match.res).find((g) => g.m[A.sid]);
      const mate = Object.keys(myG.m).find((x) => x !== A.sid);
      ok(myG.w === MW()[A.sid].w && txt(pa).indexOf(db.data.roster[mate].name) >= 0 && !!q('#p-portal .match-tbl'), '📣 결과 공개 → 학생 화면에 내 짝 이름');
      q('#mtEnd').click(); await confirmAsk(tw); await tick(120);
      ok(!db.data.portal.match && !db.data.portal.matchw && !pa.document.querySelector('#mtOpen'), '끝내기 → 낱말이 사라짐');
      await tw.T.FB.update('', { ['att/' + tday + '/' + X.sid]: null }); await tick(60);

      // --- 💬 채팅방 ---
      tw.T.portalOpen('chat'); await tick(100);
      const mkRoom = async (name, sids) => {
        q('#cAdd').click(); await tick(40);
        td.querySelector('.modal-bg #cName').value = name;
        sids.forEach((sid) => { const c = td.querySelector('.modal-bg .mem-pick input[value="' + sid + '"]'); c.checked = true; });
        td.querySelector('.modal-bg #cSave').click(); await tick(120);
        return Object.keys(db.data.portal.chat).find((k) => db.data.portal.chat[k].name === name);
      };
      q('#cAdd').click(); await tick(40); td.querySelector('.modal-bg #cName').value = '혼자 방'; td.querySelector('.modal-bg .mem-pick input[value="' + A.sid + '"]').checked = true; td.querySelector('.modal-bg #cSave').click(); await tick(60);
      ok(!db.data.portal.chat && !!td.querySelector('.modal-bg'), '방 만들기: 멤버 한 명이면 안 만들어짐'); closeM(tw); await tick(40);
      const r1 = await mkRoom('역사신문 모둠', [A.sid, B.sid]), r2 = await mkRoom('다른 모둠', [A.sid, X.sid]);
      const CH = () => db.data.portal.chat;
      ok(CH()[r1].st === 'open' && CH()[r1].by === 't' && db.data.portal.chatIdx[A.sid][r1] === true && db.data.portal.chatIdx[B.sid][r1] === true && !db.data.portal.chatIdx[B.sid][r2], '선생님이 방 열기 → 멤버에게만 방이 생김');
      await sSec(pa, 'chat'); await sSec(pb, 'chat');
      ok(pa.document.querySelectorAll('[data-room]').length === 2 && pb.document.querySelectorAll('[data-room]').length === 1 && /선생님이 모든 방의 대화를 볼 수 있어요/.test(txt(pb)), '학생: 내 방만 보임 + "선생님이 볼 수 있어요" 안내');
      pa.document.querySelector('[data-room="' + r1 + '"]').click(); await tick(60);
      const say = async (w, t) => { w.document.querySelector('.modal-bg #chTxt').value = t; w.document.querySelector('.modal-bg #chSend').click(); await tick(80); };
      await say(pa, '자료 내가 찾을게');
      const M1 = () => Object.values((db.data.chatmsg || {})[r1] || {});
      ok(M1().length === 1 && M1()[0].s === A.sid && M1()[0].t === '자료 내가 찾을게' && CH()[r1].lastAt === M1()[0].at && pa.document.querySelectorAll('.modal-bg .msg.me').length === 1, '글 보내기 → 내 말풍선 + 마지막 글 시각');
      await sSec(pb, 'chat');
      ok(!!pb.document.querySelector('.room.new[data-room="' + r1 + '"]') && /\d/.test((pb.document.querySelector('.tab[data-t="cls"] .cnt') || {}).textContent || ''), '다른 멤버 화면: 새 글 표시(방·탭 숫자)');
      pb.document.querySelector('[data-room="' + r1 + '"]').click(); await tick(60);
      ok(pb.document.querySelectorAll('.modal-bg .msg').length === 1 && pb.document.querySelector('.modal-bg .msg b').textContent === A.name, '받는 쪽: 실명으로 보임');
      await say(pb, '좋아!'); closeM(pb); await tick(60);
      ok(M1().length === 2 && !pb.document.querySelector('.room.new'), '답장 · 읽으면 새 글 표시 사라짐');
      const mid1 = Object.keys(db.data.chatmsg[r1])[0], now1 = db.now;
      ok(await den(fb2.get('chatmsg/' + r2)) && await den(fb2.get('portal/chat/' + r2)) && await den(fb2.get('portal/chat')) && await den(fb2.update('', { ['chatmsg/' + r2 + '/zz1']: { s: B.sid, t: '몰래', at: now1 }, ['portal/chat/' + r2 + '/lastAt']: now1 })), '규칙: 멤버가 아닌 방은 못 읽고 못 씀');
      ok(await den(fa.set('chatmsg/' + r1 + '/' + mid1, { s: A.sid, t: '고친 글', at: now1 })) && await den(fa.remove('chatmsg/' + r1 + '/' + mid1)) && await den(fa.set('chatmsg/' + r1 + '/zz2', { s: B.sid, t: '남인 척', at: now1 })) && await den(fa.set('chatmsg/' + r1 + '/zz3', { s: A.sid, t: '가림', at: now1, hid: true })) && await den(fa.set('chatmsg/' + r1 + '/zz4', { s: A.sid, t: 'x'.repeat(301), at: now1 })), '규칙: 글 고치기·지우기·남인 척·가림 표시·너무 긴 글 거절');
      ok(await den(fa.set('portal/chat/' + r1 + '/st', 'closed')) && await den(fa.set('portal/chat/' + r1 + '/m/' + X.sid, true)) && await den(fa.set('portal/chatIdx/' + B.sid + '/' + r2, true)) && await den(fb2.set('portal/chatIdx/' + B.sid + '/' + r2, true)), '규칙: 방 닫기·멤버 넣기·방 목록 지어내기 거절');
      // 선생님 들여다보기 · 선생님으로 말하기 · 가리기
      q('#p-portal [data-cv="' + r1 + '"]').click(); await tick(80);
      ok(td.querySelectorAll('.modal-bg .chat-log .msg').length === 2 && /보이지 않아요/.test(td.querySelector('.modal-bg').textContent), '👻 들여다보기: 선생님이 모든 글을 봄');
      td.querySelector('.modal-bg #cTxt').value = '잘하고 있어요'; td.querySelector('.modal-bg #cSend').click(); await tick(80);
      ok(M1().some((x) => x.s === 't' && x.t === '잘하고 있어요') && pa.document.querySelectorAll('.modal-bg .msg.tch').length === 1, '선생님으로 말하기 → 학생 창에 바로');
      td.querySelector('.modal-bg [data-hid="' + mid1 + '"]').click(); await tick(80);
      ok(db.data.chatmsg[r1][mid1].hid === true && /선생님이 가린 글/.test(pa.document.querySelector('.modal-bg .msg.hid').textContent) && pa.document.querySelector('.modal-bg .msg.hid').textContent.indexOf('자료 내가') < 0 && db.data.chatmsg[r1][mid1].t === '자료 내가 찾을게', '가리기: 학생에게는 안 보이고 기록은 남음');
      closeM(tw); await tick(60);
      ok(db.subs.filter((x) => x.p === 'chatmsg/' + r1).length === 1, '창을 닫으면 그 방 듣기를 끔(선생님 창)');
      closeM(pa); await tick(60);
      q('#p-portal [data-ccl="' + r1 + '"]').click(); await tick(100);
      ok(CH()[r1].st === 'closed' && await den(fa.update('', { ['chatmsg/' + r1 + '/zz5']: { s: A.sid, t: '닫힌 뒤', at: db.now }, ['portal/chat/' + r1 + '/lastAt']: db.now })), '방 닫기 → 학생은 더 못 씀');
      pa.document.querySelector('[data-room="' + r1 + '"]').click(); await tick(60);
      ok(!pa.document.querySelector('.modal-bg #chTxt') && pa.document.querySelectorAll('.modal-bg .msg').length === 3, '닫힌 방: 읽기만'); closeM(pa); await tick(40);
      // 학생 신청 → 승인 / 거절
      const reqRoom = async (w, name, sid) => { w.document.querySelector('#chNew').click(); await tick(40); w.document.querySelector('.modal-bg #chName').value = name; w.document.querySelector('.modal-bg .mem-pick input[value="' + sid + '"]').checked = true; w.document.querySelector('.modal-bg #chAsk').click(); await tick(100); return Object.keys(CH()).find((k) => CH()[k].name === name); };
      await sSec(pb, 'chat');
      const r3 = await reqRoom(pb, '과학 발표', A.sid);
      ok(CH()[r3].st === 'wait' && CH()[r3].by === B.sid && CH()[r3].m[A.sid] && db.data.portal.chatIdx[B.sid][r3] && !db.data.portal.chatIdx[A.sid][r3], '학생 방 신청 → 승인 전에는 신청한 학생에게만 보임');
      ok(await den(fb2.set('portal/chat/zzr', { name: '몰래 방', m: { [B.sid]: true, [A.sid]: true }, st: 'open', by: B.sid, at: 1 })) && await den(fb2.set('portal/chat/zzq', { name: '남 이름', m: { [B.sid]: true }, st: 'wait', by: A.sid, at: 1 })) && await den(fb2.update('', { ['chatmsg/' + r3 + '/zz6']: { s: B.sid, t: '승인 전', at: db.now } })), '규칙: 승인 없이 열린 방 만들기·남 이름으로 신청·승인 전 글쓰기 거절');
      pb.document.querySelector('#chNew').click(); await tick(40);
      ok(!pb.document.querySelector('.modal-bg'), '기다리는 신청이 있으면 또 신청 못 함');
      await tick(60);
      ok(tw.T.portalCount().chat === 1 && !!q('#p-portal [data-cok="' + r3 + '"]'), '선생님: 승인을 기다리는 방 알림');
      q('#p-portal [data-cok="' + r3 + '"]').click(); await tick(120);
      ok(CH()[r3].st === 'open' && db.data.portal.chatIdx[A.sid][r3] === true, '승인 → 멤버 모두에게 방이 열림');
      await sSec(pa, 'chat');
      ok(!!pa.document.querySelector('[data-room="' + r3 + '"]'), '초대받은 학생 화면에 방이 보임');
      const r4 = await reqRoom(pb, '거절될 방', A.sid);
      q('#p-portal [data-cno="' + r4 + '"]').click(); await confirmAsk(tw); await tick(100);
      ok(!CH()[r4] && !db.data.portal.chatIdx[B.sid][r4], '거절 → 방과 목록에서 사라짐');
      const r5 = await reqRoom(pb, '취소할 방', A.sid);
      await sSec(pb, 'chat'); pb.document.querySelector('[data-room="' + r5 + '"]').click(); await tick(50); pb.document.querySelector('.modal-bg #chCancel').click(); await tick(100);
      ok(!CH()[r5] && !(db.data.portal.chatIdx[B.sid] || {})[r5], '학생이 신청 취소');
      // 멤버 고치기 · 지우기
      q('#p-portal [data-cmem="' + r3 + '"]').click(); await tick(40);
      td.querySelector('.modal-bg .mem-pick input[value="' + A.sid + '"]').checked = false; td.querySelector('.modal-bg .mem-pick input[value="' + X.sid + '"]').checked = true; td.querySelector('.modal-bg #cSave').click(); await tick(120);
      ok(!CH()[r3].m[A.sid] && CH()[r3].m[X.sid] && !db.data.portal.chatIdx[A.sid][r3] && db.data.portal.chatIdx[X.sid][r3] === true && await den(fa.get('chatmsg/' + r3)), '멤버 고치기 → 빠진 학생은 방을 못 봄');
      q('#p-portal [data-cx="' + r1 + '"]').click(); await confirmAsk(tw); await tick(120);
      ok(!CH()[r1] && !(db.data.chatmsg || {})[r1] && !db.data.portal.chatIdx[A.sid][r1], '방 지우기 → 대화·목록도 함께');

      // --- 📌 게시판 ---
      tw.T.portalOpen('notice'); await tick(100);
      const NT = () => db.data.portal.notice || {};
      const putFiles = async (files) => { const inp = td.querySelector('.modal-bg #nF'); Object.defineProperty(inp, 'files', { value: files, configurable: true }); inp.dispatchEvent(new tw.Event('change')); await tick(150); };
      // 학생은 체크보드 탭을 보고 있는 중 (새 공지가 와도 숫자가 떠야 함 — 2026-12-13)
      const bt0 = pb.document.querySelector('#tabs .tab.bt[data-t]') || pb.document.querySelector('#tabs .tab.bt');
      if (bt0) { bt0.click(); await tick(80); }
      const onBoardTab = !!pb.document.querySelector('#tabs .tab.bt.on');
      const clsCnt = () => { const c = pb.document.querySelector('#tabs .tab[data-t="cls"] .cnt'); return c ? Number(c.textContent) : 0; };
      const cnt0 = clsCnt();
      const mark0 = pb.document.getElementById('view') || pb.document.querySelector('main'); if (mark0) mark0.dataset.simMark = '1';
      q('#nAdd').click(); await tick(40);
      td.querySelector('.modal-bg #nT').value = '현장체험학습 안내'; td.querySelector('.modal-bg #nX').value = '도시락과 물을 챙겨요.';
      td.querySelector('.modal-bg .nLn').value = '신청서'; td.querySelector('.modal-bg .nLu').value = 'forms.gle/abc';
      await putFiles([new tw.File(['안내문 내용'], '안내문.txt', { type: 'text/plain' }), new tw.File([new Uint8Array(1100000)], '큰파일.pdf', { type: 'application/pdf' })]);
      ok(td.querySelectorAll('.modal-bg #nFiles .chip').length === 1, '파일 붙이기: 1MB 넘는 파일은 빠짐');
      td.querySelector('.modal-bg #nPin').checked = true; td.querySelector('.modal-bg #nS').click(); await tick(200);
      const nid = Object.keys(NT())[0], N0 = NT()[nid];
      ok(N0 && N0.title === '현장체험학습 안내' && N0.pin === true && N0.links.l1.u === 'https://forms.gle/abc' && N0.files.f1.n === '안내문.txt' && /^data:text\/plain/.test(db.data.pfile[nid].f1) && !td.querySelector('.modal-bg'), '글 올리기: 제목·내용·링크(주소 다듬기)·파일·고정');
      q('#nAdd').click(); await tick(40); td.querySelector('.modal-bg #nT').value = '나쁜 링크'; td.querySelector('.modal-bg .nLu').value = 'javascript:alert(1)'; td.querySelector('.modal-bg #nS').click(); await tick(80);
      ok(Object.keys(NT()).length === 1 && !!td.querySelector('.modal-bg'), '이상한 주소는 저장 안 됨'); closeM(tw); await tick(40);
      ok(onBoardTab && clsCnt() === cnt0 + 1 && !!pb.document.querySelector('#tabs .tab.bt.on') && (!mark0 || mark0.dataset.simMark === '1'), '체크보드를 보는 중에 새 공지 → 🏫 우리 반 숫자 +1 (보드 화면은 그대로)');
      click(pb, '.tab[data-t="home"]'); await tick(80);
      ok(/새 공지: 현장체험학습 안내/.test(txt(pb)), '학생 🏠 오늘: 새 공지 알림');
      await sSec(pb, 'notice');
      const pl = pb.document.querySelector('.post-list li');
      ok(pl && /도시락과 물/.test(pl.textContent) && pl.querySelector('a[href="https://forms.gle/abc"][target="_blank"]') && pl.querySelector('[data-nf="' + nid + '/f1"]'), '학생 게시판: 글·링크 단추·파일 단추');
      ok(await fb2.get('pfile/' + nid + '/f1').then((d) => /^data:text\/plain/.test(d)) && await den(fb2.set('portal/notice/zz', { title: '가짜 공지', at: 1 })) && await den(fb2.set('pfile/' + nid + '/f1', 'data:,x')) && await den(fb2.remove('portal/notice/' + nid)), '규칙: 학생은 파일을 읽기만, 글·파일 쓰기·지우기 거절');
      q('#p-portal [data-ne="' + nid + '"]').click(); await tick(40);
      td.querySelector('.modal-bg [data-fk="0"]').click(); await tick(20); td.querySelector('.modal-bg #nT').value = '현장체험학습 안내(수정)';
      await putFiles([new tw.File(['새 파일'], '준비물.txt', { type: 'text/plain' })]);
      td.querySelector('.modal-bg #nS').click(); await tick(200);
      ok(NT()[nid].title === '현장체험학습 안내(수정)' && NT()[nid].at === N0.at && NT()[nid].files.f1.n === '준비물.txt' && Object.keys(db.data.pfile[nid]).length === 1 && /새 파일|data:text/.test(db.data.pfile[nid].f1) && NT()[nid].links.l1.u === 'https://forms.gle/abc', '고치기: 파일 바꾸기·링크와 올린 날짜 유지');
      // --- 🔗 글 속 주소 → 새 탭 링크 (채팅·댓글·공지 글 공용 PORTAL.linkify) ---
      { const L = tw.PORTAL.linkify('자료 https://naver.com/a?b=1&c=2. 또 www.youtube.com/x) <img src=x onerror=1> javascript:alert(1)');
        ok(/<a href="https:\/\/naver\.com\/a\?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">/.test(L) && /<a href="https:\/\/www\.youtube\.com\/x"/.test(L) && L.indexOf('<img') < 0 && L.indexOf('&lt;img') >= 0 && !/href="javascript/.test(L) && /<\/a>\. 또/.test(L), '주소는 새 탭 링크로(끝 마침표·괄호 빼고), 태그는 글자로, javascript: 는 링크 안 됨'); }
      // --- 💬 게시판 댓글 ---
      const CM = () => ((db.data.portal.ncmt || {})[nid]) || {};
      await sSec(pb, 'notice');
      pb.document.querySelector('[data-cw="' + nid + '"]').click(); await tick(40);
      pb.document.querySelector('.modal-bg #cmT').value = '여기 참고하세요 https://example.com/map 감사합니다'; pb.document.querySelector('.modal-bg #cmS').click(); await tick(150);
      const c1 = Object.keys(CM())[0];
      ok(c1 && CM()[c1].s === B.sid && !pb.document.querySelector('.modal-bg') && pb.document.querySelector('.cmt.me a[href="https://example.com/map"][target="_blank"]') && pb.document.querySelector('.cmt.me b').textContent === B.name, '학생 댓글: 내 이름으로 올라가고 주소는 새 탭 링크');
      await sSec(pa, 'notice');
      ok(!pa.document.querySelector('.cmt') && /댓글 1개 보기/.test(pa.document.querySelector('[data-ctog="' + nid + '"]').textContent), '다른 학생 화면: 댓글은 접혀 있고 [💬 댓글 1개 보기]');
      pa.document.querySelector('[data-ctog="' + nid + '"]').click(); await tick(40);
      ok(pa.document.querySelector('.cmt a[href="https://example.com/map"]') && !pa.document.querySelector('.cmt.me'), '누르면 펼쳐짐 — 다른 학생에게도 댓글이 보임');
      // ↪ 답글: A 가 B 의 댓글에 답글 → B 댓글 바로 아래(들여쓰기)
      pa.document.querySelector('[data-cr^="' + nid + '/' + c1 + '/"]').click(); await tick(40);
      ok(/에게 답글/.test(pa.document.querySelector('.modal-bg h3').textContent), '답글 창');
      pa.document.querySelector('.modal-bg #cmT').value = '고마워!'; pa.document.querySelector('.modal-bg #cmS').click(); await tick(150);
      const rp1 = Object.keys(CM()).find((k) => CM()[k].r === c1);
      ok(rp1 && CM()[rp1].s === A.sid && pa.document.querySelector('.cmt.re.me') && pa.document.querySelector('.cmt.re.me').previousElementSibling.textContent.indexOf('example.com') >= 0, '답글: r = 댓글 id, 그 댓글 바로 아래에 들여서');
      ok(pa.document.querySelectorAll('[data-cr^="' + nid + '/' + c1 + '/"]').length === 2, '답글에 다는 답글 단추도 맨 위 댓글로 모임');
      ok(await den(fa.set('portal/ncmt/' + nid + '/zr1', { s: A.sid, t: '답글의 답글', at: db.now, r: rp1 })) && await den(fa.set('portal/ncmt/' + nid + '/zr2', { s: A.sid, t: '없는 댓글', at: db.now, r: 'nope' })), '규칙: 답글의 답글(두 단계)·없는 댓글에 답글 거절');
      ok(await den(fb2.set('portal/ncmt/' + nid + '/' + c1 + '/t', '고침')) && await den(fb2.remove('portal/ncmt/' + nid + '/' + c1)) && await den(fb2.set('portal/ncmt/' + nid + '/zz1', { s: A.sid, t: '남인 척', at: db.now })) && await den(fb2.set('portal/ncmt/' + nid + '/zz2', { s: B.sid, t: '가림 표시', at: db.now, hid: true })) && await den(fb2.set('portal/ncmt/nopost/zz3', { s: B.sid, t: '없는 글', at: db.now })) && await den(fb2.set('portal/ncmt/' + nid + '/zz4', { s: B.sid, t: 'x'.repeat(301), at: db.now })), '규칙: 댓글 고치기·지우기·남인 척·가림 표시·없는 글·너무 긴 글 거절');
      await tw.T.FB.remove('portal/ncmt/' + nid + '/' + rp1); await tick(40);
      tw.T.portalOpen('notice'); await tick(100);
      ok(!q('#p-portal .cmt') && q('#p-portal [data-ctog="' + nid + '"]'), '선생님 게시판도 댓글은 접혀 있음');
      q('#p-portal [data-ctog="' + nid + '"]').click(); await tick(60);
      ok(q('#p-portal .cmt a[href="https://example.com/map"]') && q('[data-ch="' + nid + '/' + c1 + '"]'), '펼치면 선생님 게시판에 댓글·가리기 단추');
      if (!pb.document.querySelector('.cmt')) { pb.document.querySelector('[data-ctog="' + nid + '"]').click(); await tick(40); }
      q('[data-ch="' + nid + '/' + c1 + '"]').click(); await tick(100);
      ok(CM()[c1].hid === true && /선생님이 가린 댓글/.test(pb.document.querySelector('.cmt').textContent) && !pb.document.querySelector('.cmt a'), '가리기 → 학생에게는 가린 댓글로(원문은 남음)');
      q('[data-ch="' + nid + '/' + c1 + '"]').click(); await tick(100);
      q('[data-cw="' + nid + '"]').click(); await tick(40); td.querySelector('.modal-bg #tcT').value = '좋은 자료 고마워요'; td.querySelector('.modal-bg #tcS').click(); await tick(120);
      ok(Object.values(CM()).some((c) => c.s === 't') && /선생님/.test(pb.document.querySelector('.cmt.tch b').textContent), '선생님 댓글');
      for (let i = 0; i < 3; i++) await fa.set('portal/ncmt/' + nid + '/more' + i, { s: A.sid, t: '댓글 ' + i, at: db.now + i });
      await tick(100);
      ok(pb.document.querySelectorAll('.post-list .cmt').length === 5, '펼쳐 둔 댓글은 새 댓글이 와도 펼친 채로 모두');
      // 선생님 답글 → 그 댓글을 지우면 답글도 함께
      q('[data-cr="' + nid + '/more0/' + A.sid + '"]').click(); await tick(40); td.querySelector('.modal-bg #tcT').value = '좋아요'; td.querySelector('.modal-bg #tcS').click(); await tick(120);
      const tr = Object.keys(CM()).find((k) => CM()[k].r === 'more0' && CM()[k].s === 't');
      ok(tr && q('#p-portal .cmt.re.tch'), '선생님 답글');
      q('[data-cx2="' + nid + '/more0"]').click(); await confirmAsk(tw); await tick(100);
      ok(!CM().more0 && !CM()[tr], '댓글 지우기 → 달린 답글도 함께');
      await fa.set('portal/ncmt/' + nid + '/more0', { s: A.sid, t: '댓글 0', at: db.now }); await tick(60);
      // 댓글 받지 않는 글
      q('#p-portal [data-ne="' + nid + '"]').click(); await tick(40); td.querySelector('.modal-bg #nCmt').checked = false; td.querySelector('.modal-bg #nS').click(); await tick(200);
      ok(NT()[nid].cmt === false && !pb.document.querySelector('[data-cw]') && pb.document.querySelectorAll('.post-list .cmt').length === 5 && await den(fb2.set('portal/ncmt/' + nid + '/zz5', { s: B.sid, t: '막힌 글', at: db.now })), '학생 댓글 끄기 → 쓰기 단추 없음·규칙도 거절(있던 댓글은 남음)');
      q('[data-cx2="' + nid + '/' + c1 + '"]').click(); await confirmAsk(tw); await tick(100);
      ok(!CM()[c1] && Object.keys(CM()).length === 4, '선생님이 댓글 하나 지우기');
      q('#p-portal [data-nx="' + nid + '"]').click(); await confirmAsk(tw); await tick(120);
      ok(!NT()[nid] && !(db.data.pfile || {})[nid] && !(db.data.portal.ncmt || {})[nid], '글 지우기 → 파일·댓글도 함께');
      ok(!Object.values(db.data.portal.nread || {}).some((r) => r && r[nid]), '글 지우기 → 읽음 기록도 함께');
      // --- 👀 게시판 목록·읽음·공지 순서 (2026-12-16) ---
      const RD = (sid) => ((db.data.portal.nread || {})[sid]) || {};
      const mk = async (title, pin, at) => { const id = 'nt' + title.length + Math.round(at % 1e6); await tw.T.FB.set('portal/notice/' + id, Object.assign({ title, text: title + ' 본문 글', at }, pin ? { pin: true } : {})); return id; };
      const g1 = await mk('일반 글 하나', false, db.now - 3000), g2 = await mk('일반 글 둘째', false, db.now - 2000), p1 = await mk('공지 먼저', true, db.now - 1000), p2 = await mk('공지 나중', true, db.now);
      await tick(80);
      ok(tw.PORTAL.noticeOrder(NT()).pins.map((x) => x.id).join() === [p2, p1].join() && tw.PORTAL.noticeOrder(NT()).rest.map((x) => x.id).join() === [g2, g1].join(), '순서 계산: 공지 최신순 · 일반 글 최신순');
      await sSec(pb, 'notice');
      const sp = pb.document;
      ok(sp.querySelectorAll('.post-list:not(.rows) > li.pin').length === 2 && /공지 나중 본문/.test(sp.querySelector('.post-list:not(.rows) > li.pin').textContent), '학생: 공지 두 개는 맨 위에 펼친 채로(최신이 위)');
      ok(sp.querySelectorAll('.post-list.rows > li').length === 2 && !/일반 글 둘째 본문/.test(sp.querySelector('.post-list.rows').textContent) && /일반 글 둘째/.test(sp.querySelector('.post-list.rows [data-po]').textContent), '학생: 나머지 글은 제목 줄만(본문 접힘)');
      await tick(1700);
      ok(RD(B.sid)[p1] && RD(B.sid)[p2] && !RD(B.sid)[g1] && !RD(B.sid)[g2], '공지는 게시판을 열면 읽음 · 접힌 글은 아직');
      sp.querySelector('[data-po="' + g1 + '"]').click(); await tick(120);
      ok(RD(B.sid)[g1] && /일반 글 하나 본문/.test(sp.querySelector('.post-list.rows').textContent), '접힌 글을 누르면 펼쳐지고 읽음');
      ok(await den(fb2.set('portal/nread/' + A.sid + '/' + g2, db.now)) && await den(fb2.set('portal/nread/' + B.sid + '/' + g1, db.now)) && await den(fb2.set('portal/nread/' + B.sid + '/nopost', db.now)) && await den(fb2.get('portal/nread/' + A.sid)), '규칙: 남의 읽음·다시 쓰기·없는 글·남의 읽음 보기 거절');
      tw.T.portalOpen('notice'); await tick(120);
      ok(q('.post-list:not(.rows) > li.pin') && /공지 나중/.test(q('.post-list:not(.rows) > li.pin').textContent) && q('.post-list.rows [data-po="' + g1 + '"]') && !/일반 글 하나 본문/.test(q('.post-list.rows').textContent), '선생님: 공지 펼침 · 나머지는 제목 목록');
      const nSt = tw.T.students().length;
      ok(new RegExp('👀 1/' + nSt).test(q('[data-po="' + g1 + '"]').textContent), '목록 줄에 읽은 수 1/' + nSt);
      q('[data-rd="' + p1 + '"]').click(); await tick(80);
      ok(/읽음 [12]/.test(q('.rd-box').textContent) && q('.rd-box .rd-y').textContent.indexOf(B.name) >= 0 && q('.rd-box .rd-n').textContent.indexOf(B.name) < 0 && q('.rd-box .rd-n span'), '👀 읽음 누르면: 읽은 학생·아직 안 읽은 학생 이름');
      q('[data-pm="' + p2 + '/1"]').click(); await tick(120);
      ok(NT()[p1].pord === 0 && NT()[p2].pord === 1 && tw.PORTAL.noticeOrder(NT()).pins[0].id === p1 && q('.post-list:not(.rows) > li.pin').textContent.indexOf('공지 먼저') >= 0, '▼ 로 공지 순서 바꾸기(pord 저장)');
      q('[data-ne="' + p1 + '"]').click(); await tick(40); td.querySelector('.modal-bg #nS').click(); await tick(200);
      ok(NT()[p1].pord === 0, '공지 고쳐 저장해도 순서 그대로');
      const p3 = await mk('새 공지', true, db.now + 10); await tick(80);
      ok(tw.PORTAL.noticeOrder(NT()).pins[0].id === p3, '새로 고정한 공지는 맨 위');
      q('#pinReset').click(); await tick(120);
      ok(NT()[p1].pord == null && NT()[p2].pord == null && tw.PORTAL.noticeOrder(NT()).pins.map((x) => x.id).join() === [p3, p2, p1].join(), '↺ 최신순으로');
      // --- ⏰ 예약 게시 (2026-12-17): 게시판 글·투표 — 시각 전에는 학생 화면에 없고, 시각이 되면 나타남 ---
      {
        const dt = (t) => { const d = new tw.Date(t), z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()); };
        tw.T.portalOpen('notice'); await tick(60);
        q('#nAdd').click(); await tick(40);
        const M = () => td.querySelector('.modal-bg');
        M().querySelector('#nT').value = '예약한 글'; M().querySelector('.schOn').checked = true; M().querySelector('.schOn').onchange();
        ok(!M().querySelector('.sch-when').hidden, '글쓰기 창: ⏰ 예약 게시를 켜면 시각 칸');
        M().querySelector('#nS').click(); await tick(120);
        ok(!!M() && !Object.values(NT()).some((x) => x.title === '예약한 글'), '시각을 안 고르면 저장 안 됨');
        M().querySelector('.schAt').value = dt(tw.Date.now() - 3600000); M().querySelector('#nS').click(); await tick(120);
        ok(!Object.values(NT()).some((x) => x.title === '예약한 글'), '지난 시각은 거절');
        M().querySelector('.schAt').value = dt(tw.Date.now() + 2 * 3600000); M().querySelector('#nS').click(); await tick(250);
        const sid9 = Object.keys(NT()).find((k) => NT()[k].title === '예약한 글');
        ok(sid9 && NT()[sid9].pubAt > tw.Date.now() && NT()[sid9].at === NT()[sid9].pubAt, '예약 글 저장(pubAt, 글 시각 = 게시 시각)');
        ok(/게시 예정/.test(q('.post-list.rows').textContent) && !!q('.post-list.rows li.wait'), '선생님 목록에 ⏰ 게시 예정');
        await sSec(pb, 'notice');
        ok(pb.document.querySelector('#view').textContent.indexOf('예약한 글') < 0, '학생: 예약 글은 아직 안 보임');
        click(pb, '.tab[data-t="home"]'); await tick(60);
        ok(pb.document.querySelector('#view').textContent.indexOf('예약한 글') < 0, '학생 🏠 오늘 할 일에도 없음');
        await tw.T.FB.update('', { ['portal/notice/' + sid9 + '/pubAt']: pb.Date.now() - 1000 }); await tick(120);
        await sSec(pb, 'notice');
        ok(pb.document.querySelector('#view').textContent.indexOf('예약한 글') >= 0, '게시 시각이 지나면 학생에게 보임');
        q('[data-po="' + sid9 + '"]') && q('[data-po="' + sid9 + '"]').click(); await tick(60);
        q('[data-ne="' + sid9 + '"]').click(); await tick(40);
        ok(!M().querySelector('.schOn').checked, '게시된 글을 고칠 때 예약 칸은 꺼져 있음'); M().querySelector('[data-close]').click();
        // 투표
        tw.T.portalOpen('vote'); await tick(60); q('#vAdd').click(); await tick(40);
        M().querySelector('#vT').value = '예약 투표'; M().querySelector('#vO').value = '가\n나';
        M().querySelector('.schOn').checked = true; M().querySelector('.schOn').onchange(); M().querySelector('.schAt').value = dt(tw.Date.now() + 2 * 3600000);
        M().querySelector('#vS').click(); await tick(200);
        const V = () => db.data.portal.votes || {}, vid9 = Object.keys(V()).find((k) => V()[k].title === '예약 투표');
        ok(vid9 && V()[vid9].pubAt > tw.Date.now() && /게시 예정/.test(q('.vote-card').textContent), '예약 투표 저장 + 선생님 화면 ⏰');
        await sSec(pb, 'vote');
        ok(pb.document.querySelector('#view').textContent.indexOf('예약 투표') < 0, '학생: 예약 투표는 아직 안 보임');
        await tw.T.FB.update('', { ['portal/votes/' + vid9 + '/pubAt']: pb.Date.now() - 1000 }); await tick(120); await sSec(pb, 'vote');
        ok(pb.document.querySelector('#view').textContent.indexOf('예약 투표') >= 0, '시각이 지나면 학생에게 투표가 보임');
        await tw.T.FB.update('', { ['portal/notice/' + sid9]: null, ['portal/votes/' + vid9]: null }); await tick(60);
        tw.T.portalOpen('notice'); await tick(60);
      }
      await tw.T.FB.update('', { ['portal/notice/' + g1]: null, ['portal/notice/' + g2]: null, ['portal/notice/' + p1]: null, ['portal/notice/' + p2]: null, ['portal/notice/' + p3]: null, 'portal/nread': null }); await tick(60);
    }
    // ㊳ 🎁 마니또 (2026-12-15): 한 바퀴 원(참여 제외·금지 짝) → 학생에게 '내가 챙길 친구'(자기 것만) → 기록·사진·비밀 쪽지 → 추리 → 세리머니 → 공개(내 마니또가 해 준 일) → MKL → 지우기
    console.log('㊳ 마니또');
    {
      const td = tw.document, q = (sel) => td.querySelector('#p-portal ' + sel), den2 = (pr) => pr.then(() => false, () => true);
      const sSec = async (w, sct) => { click(w, '.tab[data-t="cls"]'); await tick(50); const b = w.document.querySelector('.p-nav [data-s="' + sct + '"]'); if (b) b.click(); await tick(60); };
      tw.__fastPick = true;
      ok(tw.T.menuGroups().find((g) => g.g === 'tools').items.some((it) => it.sec === 'mani'), '🎲 수업 도구 메뉴에 🎁 마니또');
      tw.T.portalOpen('pick'); await tick(80);
      ok(!!q('#toMani'), '🎲 뽑기 화면에 마니또 바로가기');
      q('#toMani').click(); await tick(100);
      ok(!!q('#mnGo') && q('#mnRev').value.slice(5) === '12-24', '준비 화면(공개 날짜 기본 12/24)');
      const stAll = tw.T.students(), X = stAll.find((x) => x.sid !== A.sid && x.sid !== B.sid);
      const inp = td.querySelector('#p-portal #mnIn input[value="' + X.sid + '"]'); inp.checked = false; inp.dispatchEvent(new tw.Event('change')); await tick(80);
      ok(db.data.portal.manix.out[X.sid] === true, '🙅 참여 제외 저장');
      q('#mnB1').value = A.sid; q('#mnB2').value = B.sid; q('#mnBAdd').click(); await tick(80);
      ok(Object.values(db.data.portal.manix.ban || {}).indexOf(A.sid + '|' + B.sid) >= 0 && /✕/.test(q('.att-row').textContent), '🚫 금지 짝 저장');
      await tw.T.FB.update('', { ['bank/daily/' + A.sid]: null, ['bank/daily/' + B.sid]: null }); await tick(40);   // 앞 시험의 하루 합계(학급 생활 상한 2)를 비우고 시작
      q('#mnGo').click(); await confirmAsk(tw); await tick(150);
      const W = () => (db.data.portal || {}).maniw || {}, w0 = W(), ch = PT.maniChain(w0);
      ok(db.data.portal.mani.st === 'on' && Object.keys(w0).length === stAll.length - 1 && !w0[X.sid] && ch.ok, '뽑기: 제외 학생 빼고 한 바퀴 원(' + Object.keys(w0).length + '명)');
      ok(w0[A.sid].to !== B.sid && w0[B.sid].to !== A.sid && Object.keys(w0).every((g) => w0[w0[g].to].to !== g && w0[g].to !== g), '금지 짝 없음 · 서로가 서로의 마니또 없음');
      ok(!db.data.portal.mani.who[X.sid] && Object.keys(db.data.portal.mani.who).length === Object.keys(w0).length, '참여 학생 목록(짝은 공개 안 함)');
      ok(!td.querySelector('#p-portal .mani-row .to:not(.muted)') && td.querySelectorAll('#p-portal .mani-row').length === Object.keys(w0).length, '선생님 화면: 짝은 가려 둠');
      q('#mnShow').click(); await tick(60);
      ok(td.querySelector('#p-portal .mani-row .to:not(.muted)'), '👀 선생님만 보기');
      q('#mnShow').click(); await tick(40);
      // --- 학생 A ---
      const toA = w0[A.sid].to, gB = PT.maniGiverOf(w0, B.sid), nm = (s) => db.data.roster[s].name;
      click(pa, '.tab[data-t="home"]'); await tick(80);
      ok(pa.document.querySelector('.todo.mani') && /마니또 미션/.test(txt(pa)) && pa.document.querySelector('.todo.mani').textContent.indexOf(nm(toA)) < 0, '학생 🏠 오늘: 마니또 미션(친구 이름은 안 보임)');
      await sSec(pa, 'mani');
      ok(pa.document.querySelector('.p-nav button').dataset.s === 'mani' && /눌러서 보기/.test(pa.document.getElementById('mnName').textContent), '🏫 우리 반 맨 앞 🎁 마니또 · 이름은 눌러야 보임');
      pa.document.getElementById('mnName').click(); await tick(40);
      ok(pa.document.getElementById('mnName').textContent.indexOf(nm(toA)) >= 0, '누르면 내가 챙길 친구 이름');
      ok(await den2(fa.get('portal/maniw/' + B.sid)) && await den2(fa.get('portal/maniw')) && await den2(fa.set('portal/maniw/' + A.sid, { to: B.sid, at: 1 })) && await den2(fa.get('portal/manilog/' + B.sid)) && await den2(fa.get('portal/manix')), '규칙: 남의 짝·기록·조건은 못 읽고 내 짝도 못 바꿈');
      ok(await den2(fa.set('portal/maniguess/' + A.sid, B.sid)), '규칙: 추리는 추리 시간에만');
      pa.document.getElementById('mnLog').click(); await tick(40);
      pa.document.getElementById('mlT').value = '아침에 먼저 인사했어요'; pa.document.getElementById('mlMs').checked = true; pa.document.getElementById('mlS').click(); await tick(150);
      const LA = () => Object.entries(((db.data.portal || {}).manilog || {})[A.sid] || {}), ledA = () => Object.values((db.data.bank.ledger || {})[A.sid] || {}).filter((e) => e.ref === 'mani');
      ok(LA().length === 1 && LA()[0][1].ms && LA()[0][1].t === '아침에 먼저 인사했어요' && ledA().length === 1 && ledA()[0].app === 'class', '✏️ 기록(오늘의 미션 함께) → MKL +1 (학급 생활)');
      await fa.update('', { ['portal/manilog/' + A.sid + '/ph1']: { t: '사물함 정리', at: db.now, img: true }, ['maniImg/' + A.sid + '/ph1']: 'data:image/jpeg;base64,AAAA' }); await tick(80);
      ok(LA().length === 2 && db.data.maniImg[A.sid].ph1 && ledA().length === 1, '📷 사진 기록 · 같은 날 MKL 은 한 번');
      ok(await den2(fa.set('maniImg/' + B.sid + '/x', 'data:image/jpeg;base64,AA')) && await den2(fa.set('maniImg/' + A.sid + '/y', 'http://x')) && await den2(fa.set('portal/manilog/' + A.sid + '/ph1', { t: '고침', at: 1 })), '규칙: 남의 칸·사진 아닌 글·기록 고치기 거절');
      pa.document.getElementById('mnNote').click(); await tick(40);
      pa.document.getElementById('mnT').value = '늘 응원할게!'; pa.document.getElementById('mnS').click(); await tick(150);
      const inTo = Object.values(((db.data.portal.maniin || {})[toA]) || {}), noteA = LA().find(([k, v]) => v.k === 'note');
      ok(inTo.length === 1 && inTo[0].t === '늘 응원할게!' && !inTo[0].from && noteA, '💌 비밀 쪽지: 이름 없이 친구에게 · 내 기록에도');
      ok(await den2(fa.set('portal/maniin/' + B.sid + '/x', { t: '가짜', at: 1 })) && await den2(fa.set('portal/manilog/' + A.sid + '/' + noteA[0], null)), '규칙: 내가 챙기지 않는 친구에게 쪽지 거절 · 쪽지 기록은 못 지움');
      await sSec(pa, 'mani');
      ok(pa.document.querySelectorAll('.mani-log li').length >= 3 && pa.document.querySelector('[data-mdel]'), '내 기록 목록(지우기는 활동 기록만)');
      // --- B 의 마니또(gB)가 B 에게 쪽지 → B 화면 ---
      const oldG = { pin: (db.data.pins || {})[gB], set: (db.data.pinset || {})[gB] };
      await tw.T.FB.update('', { ['pins/' + gB]: '8642', ['pinset/' + gB]: true, 'bind/stuPG': { s: gB, p: '8642' } });
      const fg = db.client('stuPG');
      await fg.update('', { ['portal/maniin/' + B.sid + '/g1']: { t: '체육 시간 멋졌어', at: db.now }, ['portal/manilog/' + gB + '/g1']: { t: '체육 시간 멋졌어', at: db.now, k: 'note' } });
      await fg.update('', { ['portal/manilog/' + gB + '/g2']: { t: 'B 책상 정리해 줌', at: db.now } }); await tick(100);
      click(pb, '.tab[data-t="home"]'); await tick(80);
      ok(/비밀 쪽지가 1통/.test(txt(pb)) && pb.document.querySelector('.tab[data-t="cls"] .cnt'), '학생 B 🏠 오늘: 마니또 쪽지 왔어요 + 탭 숫자');
      await sSec(pb, 'mani'); await tick(1700);
      ok(/체육 시간 멋졌어/.test(txt(pb)) && db.data.portal.maniin[B.sid].g1.seen === true && txt(pb).indexOf(nm(gB) + '의') < 0, '받은 쪽지(보낸 사람 모름) → 열어 보면 읽음');
      // --- 선생님: 한 학생 기록 보기 ---
      q('[data-mv="' + A.sid + '"]').click(); await tick(60);
      ok(/아침에 먼저 인사했어요/.test(td.querySelector('.modal-bg').textContent) && td.querySelector('.modal-bg [data-mi="ph1"]'), '선생님: 학생 기록 보기(사진 단추)');
      td.querySelector('.modal-bg [data-mi="ph1"]').click(); await tick(60);
      ok(td.querySelector('.modal-bg #mi_ph1 img'), '사진 불러오기');
      td.querySelector('.modal-bg [data-close]').click(); await tick(40);
      // --- 🔍 추리 ---
      q('#mnGuess').click(); await confirmAsk(tw); await tick(100);
      ok(db.data.portal.mani.st === 'guess', '🔍 추리 시작');
      await sSec(pb, 'mani');
      ok(pb.document.getElementById('mnG') && ![...pb.document.querySelectorAll('#mnG option')].some((o) => o.value === B.sid || o.value === X.sid), '추리 목록: 나와 참여 안 한 학생은 없음');
      pb.document.getElementById('mnG').value = gB; pb.document.getElementById('mnGS').click(); await tick(100);
      ok(db.data.portal.maniguess[B.sid] === gB, '학생 B 추리 저장');
      ok(await den2(fa.set('portal/maniguess/' + A.sid, A.sid)) && await den2(fa.set('portal/maniguess/' + A.sid, X.sid)) && await den2(fa.set('portal/maniguess/' + B.sid, A.sid)), '규칙: 나·참여 안 한 학생·남의 추리 거절');
      const wrong = Object.keys(w0).find((s) => s !== A.sid && s !== PT.maniGiverOf(w0, A.sid));
      await fa.set('portal/maniguess/' + A.sid, wrong); await tick(60);
      // --- 🎉 세리머니 → 공개 ---
      q('#mnCer').click(); await tick(60);
      const steps = Object.keys(w0).length;
      for (let i = 0; i < steps; i++) {
        const go = td.querySelector('.modal-bg #mcGo'); if (!go) break; go.click(); await tick(150);
        if (i === 0) ok(td.querySelector('.modal-bg .pick-roll b.fin') && /몰래 한 일/.test(td.querySelector('.modal-bg').textContent), '세리머니: 두구두구 → 마니또 이름 · 한 일 수');
        td.querySelector('.modal-bg #mcN').click(); await tick(40);
      }
      ok(td.querySelector('.modal-bg .mani-ring') && td.querySelectorAll('.modal-bg .mani-ring b').length === steps + 1 && db.data.portal.mani.st === 'guess', '세리머니 끝: 원 전체 · 아직 학생 화면엔 비공개');
      td.querySelector('.modal-bg #mcPub').click(); await tick(150);
      const res = db.data.portal.mani.res;
      ok(db.data.portal.mani.st === 'open' && res[B.sid] === gB && Object.keys(res).length === steps, '📣 학생 화면에도 공개 (res)');
      td.querySelector('.modal-bg [data-close]').click(); await tick(60);
      await sSec(pb, 'mani'); await tick(120);
      ok(pb.document.querySelector('.mani-hero.open b').textContent === nm(gB) && /추리 성공/.test(txt(pb)) && /B 책상 정리해 줌/.test(txt(pb)), '학생 B: 내 마니또 · 추리 성공 · 해 준 일 타임라인');
      ok(!(await den2(fb2.get('portal/manilog/' + gB))) && await den2(fb2.get('portal/manilog/' + A.sid === gB ? X.sid : A.sid)), '규칙: 공개 뒤 내 마니또 기록만 읽힘');
      await sSec(pa, 'mani');
      ok(/아쉬워요/.test(txt(pa)) && pa.document.querySelector('.mani-hero.open'), '학생 A: 추리 실패 표시');
      ok(await den2(fa.set('portal/manilog/' + A.sid + '/late', { t: '늦은 기록', at: db.now })), '규칙: 공개 뒤에는 기록 못 씀');
      // --- 💰 추리 성공 MKL ---
      tw.T.portalOpen('mani'); await tick(80);
      q('#mnGb').click(); await confirmAsk(tw); await tick(120);
      const gbB = Object.values(db.data.bank.ledger[B.sid] || {}).filter((e) => e.ref === 'mani:guess');
      ok(db.data.portal.mani.gb === true && gbB.length === 1 && gbB[0].amt === 2 && !Object.values(db.data.bank.ledger[A.sid] || {}).some((e) => e.ref === 'mani:guess') && !q('#mnGb'), '💰 맞힌 학생만 +2 (한 번)');
      // --- 원에서 빼기(전학) 는 계산만 확인 ---
      const drop = PT.maniDrop(w0, B.sid, 1);
      ok(drop && drop['portal/maniw/' + gB].to === w0[B.sid].to, '원에서 빼기: 앞 사람이 뒤 친구를 이어받음');
      // --- 모두 지우기 ---
      q('#mnEnd').click(); await confirmAsk(tw); await tick(150);
      ok(!db.data.portal.mani && !db.data.portal.maniw && !db.data.portal.manilog && !db.data.portal.maniin && !db.data.maniImg && db.data.portal.manix.out[X.sid], '모두 지우기(조건은 남음)');
      await sSec(pa, 'jobs');
      ok(!pa.document.querySelector('.p-nav [data-s="mani"]'), '학생 화면에서 🎁 마니또가 사라짐');
      await tw.T.FB.update('', { 'portal/manix': null, 'bind/stuPG': null, ['pins/' + gB]: oldG.pin == null ? null : oldG.pin, ['pinset/' + gB]: oldG.set == null ? null : oldG.set }); await tick(60);
      if (process.env.DUMP) {   // 화면 점검용 (마니또 진행 중)
        const dir = process.env.DUMP, sv = (w, name) => fs.writeFileSync(path.join(dir, name + '.html'), '<!doctype html>' + w.document.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').replace(/href="css\//g, 'href="' + path.join(__dirname, '..', 'css') + '/'));
        tw.T.portalOpen('mani'); await tick(80); sv(tw, 'tp-mani-setup');
        q('#mnGo').click(); await confirmAsk(tw); await tick(150);
        const w1 = W(), toA1 = w1[A.sid].to;
        await fa.update('', { ['portal/manilog/' + A.sid + '/d1']: { t: '아침에 먼저 인사하고 지우개를 주워 줬어요', at: db.now, ms: '친구에게 먼저 밝게 인사하기' }, ['portal/manilog/' + A.sid + '/d2']: { t: '오늘 발표 멋졌어!', at: db.now + 1, k: 'note' }, ['portal/maniin/' + toA1 + '/d2']: { t: '오늘 발표 멋졌어!', at: db.now + 1 } });
        await tick(80); tw.T.portalOpen('mani'); await tick(80); sv(tw, 'tp-mani');
        click(pa, '.tab[data-t="home"]'); await tick(60); sv(pa, 'sp-home-mani');
        await sSec(pa, 'mani'); sv(pa, 'sp-mani');
        q('#mnCer').click(); await tick(60); sv(tw, 'tp-mani-cer0'); td.querySelector('.modal-bg #mcGo').click(); await tick(150); sv(tw, 'tp-mani-cer1');
        for (let i = 0; i < 40 && td.querySelector('.modal-bg #mcN'); i++) { td.querySelector('.modal-bg #mcN').click(); await tick(20); const g2 = td.querySelector('.modal-bg #mcGo'); if (g2) { g2.click(); await tick(120); } }
        sv(tw, 'tp-mani-cer2'); td.querySelector('.modal-bg #mcPub').click(); await tick(150); td.querySelector('.modal-bg [data-close]').click();
        await sSec(pa, 'mani'); await tick(100); sv(pa, 'sp-mani-open');
        await tw.T.FB.update('', { 'portal/mani': null, 'portal/maniw': null, 'portal/manilog': null, 'portal/maniin': null, 'portal/maniguess': null, 'portal/manix': null }); await tick(60);
      }
    }
    if (process.env.DUMP) {
      const dir = process.env.DUMP, save = (w, name) => fs.writeFileSync(path.join(dir, name + '.html'), '<!doctype html>' + w.document.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').replace(/href="css\//g, 'href="' + path.join(__dirname, '..', 'css') + '/'));
      await tw.T.FB.update('', { 'portal/jobs/cfg/mode': 'rot', 'portal/votes/v9': { title: '학급 티셔츠 색', opts: { o1: '하늘색', o2: '노랑', o3: '초록' }, open: true, at: tw.T.FB.now() }, 'portal/votes/v8': { title: '학급 놀이', opts: { o1: '피구', o2: '보드게임' }, open: false, res: { o1: 12, o2: 6 }, at: 5 } }); await tick(100);
      click(pa, '.tab[data-t="home"]'); await tick(60); save(pa, 'sp-home');
      click(pb, '.tab[data-t="home"]'); await tick(60); save(pb, 'sp-home-b');
      { // 📌 게시판 · 💬 채팅 · 🤝 짝 매칭 화면용 자료
        const rid = Object.keys(db.data.portal.chat || {}).find((k) => db.data.portal.chat[k].m[B.sid] && db.data.portal.chat[k].st === 'open'), n0 = tw.T.FB.now();
        const o = { 'portal/notice/n1': { title: '현장체험학습 안내', text: '12월 18일(금) 통영 옻칠미술관에 가요.\n도시락과 물, 편한 신발을 준비해요.', at: n0, pin: true, links: { l1: { n: '신청서', u: 'https://forms.gle/abc' } }, files: { f1: { n: '안내문.pdf', size: 420000 }, f2: { n: '지도.jpg', size: 180000, img: true } } },
          'portal/notice/n2': { title: '학급 문고 반납', text: '빌려 간 책은 이번 주 금요일까지 돌려줘요.', at: n0 - 5 } };
        if (rid) { ['자료 내가 찾을게', '그럼 나는 그림 그릴게!', '발표는 누가 해?'].forEach((t, i) => (o['chatmsg/' + rid + '/d' + i] = { s: i === 1 ? B.sid : Object.keys(db.data.portal.chat[rid].m).find((x) => x !== B.sid), t, at: n0 + i })); o['chatmsg/' + rid + '/d9'] = { s: 't', t: '역할을 잘 나눴네요 👍', at: n0 + 9 }; o['portal/chat/' + rid + '/lastAt'] = n0 + 9; }
        await tw.T.FB.update('', o); await tick(80);
        tw.T.portalOpen('pick'); await tick(80); tw.document.querySelector('#mtGo').click(); await tick(120);
        click(pb, '.tab[data-t="home"]'); await tick(80); save(pb, 'sp-home-new');
        for (const sct of ['notice', 'chat']) { click(pb, '.tab[data-t="cls"]'); await tick(40); pb.document.querySelector('.p-nav [data-s="' + sct + '"]').click(); await tick(60); save(pb, 'sp-' + sct); }
        if (rid) { pb.document.querySelector('[data-room="' + rid + '"]').click(); await tick(80); save(pb, 'sp-chatroom'); pb.document.querySelector('.modal-bg [data-close]').click(); await tick(40); }
        click(pb, '.tab[data-t="home"]'); await tick(60); pb.document.querySelector('#mtOpen').click(); await tick(40); save(pb, 'sp-match'); pb.document.querySelector('.modal-bg [data-close]').click(); await tick(40);
        tw.document.querySelector('#mtShow').click(); await tick(80);
        for (const sct of ['pick', 'chat', 'notice']) { tw.T.portalOpen(sct); await tick(80); save(tw, 'tp-' + sct); }
        if (rid) { tw.T.portalOpen('chat'); await tick(80); tw.document.querySelector('#p-portal [data-cv="' + rid + '"]').click(); await tick(80); save(tw, 'tp-chatroom'); tw.document.querySelector('.modal-bg [data-close]').click(); await tick(40); }
        tw.T.portalOpen('notice'); await tick(60); tw.document.querySelector('#nAdd').click(); await tick(40); save(tw, 'tp-noticeedit'); tw.document.querySelector('.modal-bg [data-close]').click(); await tick(40);
        await tw.T.FB.update('', { 'portal/match': null, 'portal/matchw': null }); await tick(60);
      }
      for (const sct of ['jobs', 'praise', 'cal', 'box', 'vote']) { click(pb, '.tab[data-t="cls"]'); await tick(40); pb.document.querySelector('.p-nav [data-s="' + sct + '"]').click(); await tick(40); save(pb, 'sp-' + sct); }
      click(pb, '.tab[data-t="me"]'); await tick(60); save(pb, 'sp-me');
      for (const sct of ['tt', 'jobs', 'praise', 'cal', 'box', 'vote']) { tw.T.portalOpen(sct); await tick(80); save(tw, 'tp-' + sct); }
    }
  }

  // ㉛ 🖥️ 칠판 모드: 전자칠판에 체크보드만 띄우고 학생이 직접 누른다
  console.log('㉛ 칠판 모드 (전자칠판에서 직접 체크)');
  {
    const d = tw.document, day = tw.todayStr(), K = () => d.getElementById('kiosk');
    await tw.T.FB.update('', { ['att/' + day]: null }); await tick(60);   // 앞 시험이 남긴 오늘 결석을 지우고 시작(남은 결석이 세 번째 학생이면 '출석한 학생 칸' 검사가 가끔 틀렸다)
    const st = tw.T.students(), A = st[0], B = st[1];
    await tw.T.FB.update('', {
      'boards/kHw': { title: '칠판 과제', kind: 'hw', emoji: '📝', done: '💯', sound: 'ding', date: day, month: day.slice(0, 7), order: -50, created: 1, proof: 'req' },
      'boards/kMilk': { title: '칠판 우유', kind: 'hw', daily: true, emoji: '🥛', done: '🐄', sound: 'moo', date: day, month: day.slice(0, 7), order: -49, created: 1 },
      'boards/kDual': { title: '칠판 잔반', kind: 'hw', daily: true, dual: true, dualFrom: '2000-01-01', emoji: '🍱', done: '😋', sound: 'yum', date: day, month: day.slice(0, 7), order: -48, created: 1 },
      'boards/kNote': { title: '칠판 통신문', kind: 'notice', items: { i1: '동의서', i2: '회신문' }, emoji: '📄', done: '📨', date: day, month: day.slice(0, 7), order: -47, created: 1 },
      'boards/kMemo': { title: '칠판 알림장', kind: 'memo', memo: '내용', date: day, month: day.slice(0, 7), order: -46, created: 1 },
      'boards/kClosed': { title: '마감 보드', kind: 'hw', closed: true, date: day, month: day.slice(0, 7), order: -45, created: 1 },
      ['skip/kHw/' + B.sid]: true, 'bank/apps/check/cap': 50
    }); await tick(80);
    tw.T.go('boards'); tw.T.openBoard('kHw'); await tick(80);
    d.getElementById('kioskB').click(); await tick(80);
    ok(K() && tw.T.kioskOn && d.body.classList.contains('kiosk-on') && tw.store.get('kiosk', 0) === 1, '🖥️ 칠판 모드 켜기 (화면 전체를 덮음)');
    const kb = Array.from(K().querySelectorAll('[data-kb]')).map((x) => x.dataset.kb);
    ok(kb.includes('kHw') && kb.includes('kMilk') && kb.includes('kDual') && kb.includes('kNote') && !kb.includes('kMemo') && !kb.includes('kClosed'), '보드 탭: 알림장·마감 보드는 빠짐');
    const tile = (sid) => K().querySelector('.k-tile[data-ks="' + sid + '"]');
    ok(K().querySelector('[data-kb="kHw"].on') && tile(A.sid) && !tile(B.sid), '고른 보드로 열림 · 해당 없는 학생 칸은 없음');
    const bal = (sid) => tw.BANK.balance((db.data.bank.ledger || {})[sid]), a0 = bal(A.sid);
    tile(A.sid).click(); await tick(120);
    ok(db.data.checks.kHw[A.sid].d === true && db.data.checks.kHw[A.sid].by === 's' && tile(A.sid).classList.contains('done') && bal(A.sid) === a0 + 1, '이름을 누르면 체크(스스로) + MKL +1 (증빙 필수 보드도 칠판에서는 바로)');
    tile(A.sid).click(); await tick(40);
    ok(d.querySelector('.modal-bg .ask-msg') && /취소할까요/.test(d.querySelector('.modal-bg .ask-msg').textContent) && db.data.checks.kHw[A.sid].d === true, '다시 누르면 취소할지 물어봄(바로 지우지 않음)');
    d.querySelector('.modal-bg [data-v="0"]').click(); await tick(40);
    ok(db.data.checks.kHw[A.sid].d === true, '[취소]를 누르면 그대로');
    tile(A.sid).click(); await confirmAsk(tw); await tick(120);
    ok(db.data.checks.kHw[A.sid].d === false && bal(A.sid) === a0, '확인하면 체크 풀림 + MKL 되돌림');
    // 매일 보드는 오늘 칸
    K().querySelector('[data-kb="kMilk"]').click(); await tick(150);
    tile(B.sid).click(); await tick(250);
    ok(((db.data.days.kMilk || {})[day] || {})[B.sid].d === true, '매일 보드는 오늘 칸에 체크');
    // 이중 확인: 학생은 🙋, 선생님 확인은 비밀번호
    K().querySelector('[data-kb="kDual"]').click(); await tick(60);
    tile(A.sid).click(); await tick(120);
    const dc = () => ((db.data.days.kDual || {})[day] || {})[A.sid] || {};
    ok(dc().d === true && dc().t !== true && tile(A.sid).classList.contains('ask') && d.getElementById('kOk'), '이중 확인 보드: 학생이 누르면 🙋(아직 통과 아님) + [선생님 확인] 단추');
    d.getElementById('kOk').click(); await tick(40);
    d.getElementById('kPw').value = '틀린비번'; d.getElementById('kPwOk').click(); await tick(60);
    ok(dc().t !== true && /달라요/.test(d.getElementById('kPwErr').textContent) && d.getElementById('kPw').type === 'password', '틀린 비밀번호 → 확인 안 됨 (입력은 가려짐)');
    const pw = db.data.hosts.teacherUID;
    d.getElementById('kPw').value = pw; d.getElementById('kPwOk').click(); await tick(150);
    ok(dc().t === true && dc().d === true && tile(A.sid).classList.contains('done'), '맞는 비밀번호 → 선생님 확인(통과)');
    tile(A.sid).click(); await tick(60);
    ok(dc().t === true && !d.querySelector('.modal-bg'), '통과한 칸은 학생이 눌러도 그대로');
    // 통신문: 항목 창
    K().querySelector('[data-kb="kNote"]').click(); await tick(60);
    tile(A.sid).click(); await tick(40);
    d.querySelector('.k-items [data-ki="i1"]').click(); await tick(100);
    ok(db.data.checks.kNote[A.sid].i.i1 === true && !db.data.checks.kNote[A.sid].i.i2 && d.querySelector('.k-items [data-ki="i1"]').classList.contains('on'), '통신문: 항목을 골라 체크');
    d.querySelector('.modal-bg [data-close]').click(); await tick(60);
    ok(tile(A.sid).classList.contains('part') && /1\/2/.test(tile(A.sid).textContent), '일부만 하면 1/2 표시');
    tile(A.sid).click(); await tick(40); d.getElementById('kiAll').click(); await tick(120);
    ok(db.data.checks.kNote[A.sid].i.i2 === true && tile(A.sid).classList.contains('done'), '[모두 했어요] → 완료');
    // 결석 학생
    await tw.T.FB.update('', { ['att/' + day + '/' + B.sid]: { t: 'abs', r: 'sick', at: 1 } }); await tick(80);
    K().querySelector('[data-kb="kHw"]').click(); await tick(150);
    const C3 = st[2];
    ok(tile(C3.sid) && !tile(C3.sid).classList.contains('absent'), '출석한 학생 칸은 그대로');
    // 새로고침해도 칠판 모드 · 나가기는 비밀번호
    d.getElementById('kOut').click(); await tick(40);
    d.getElementById('kPw').value = 'x'; d.getElementById('kPwOk').click(); await tick(60);
    ok(tw.T.kioskOn && K(), '틀린 비밀번호로는 못 나감');
    d.querySelector('.modal-bg [data-close]').click(); await tick(40);
    K().remove(); tw.T.kioskOn = false; tw.T.render(); await tick(80);   // 새로고침 흉내: 화면만 사라지고 cc_kiosk 는 남음
    ok(tw.T.kioskOn && d.getElementById('kiosk'), '새로고침해도 칠판 모드로 다시 열림');
    if (process.env.DUMP) { fs.writeFileSync(path.join(process.env.DUMP, 'kiosk.html'), '<!doctype html>' + d.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').replace(/href="css\//g, 'href="' + path.join(__dirname, '..', 'css') + '/')); }
    d.getElementById('kOut').click(); await tick(40);
    d.getElementById('kPw').value = pw; d.getElementById('kPwOk').click(); await tick(120);
    ok(!tw.T.kioskOn && !d.getElementById('kiosk') && !tw.store.get('kiosk', 0) && !d.body.classList.contains('kiosk-on'), '맞는 비밀번호 → 선생님 화면으로');
    tw.T.go('home'); await tick(80);
    tw.T.openGroup('tools'); await tick(80); d.querySelector('#subnav [data-sk="kiosk"]').click(); await tick(80);
    ok(tw.T.kioskOn && d.getElementById('kiosk'), '🏠 오늘의 [칠판 모드] 단추');
    d.getElementById('kOut').click(); await tick(40); d.getElementById('kPw').value = pw; d.getElementById('kPwOk').click(); await tick(120);
    await tw.T.FB.update('', { 'boards/kHw': null, 'boards/kMilk': null, 'boards/kDual': null, 'boards/kNote': null, 'boards/kMemo': null, 'boards/kClosed': null, 'checks/kHw': null, 'checks/kNote': null, 'days/kMilk': null, 'days/kDual': null, 'skip/kHw': null, ['att/' + day + '/' + B.sid]: null }); await tick(80);
  }

  // ㉜ 2026-12-11 고침: 탭 줄 자리 유지 · 증빙 모아보기에서 승인/돌려보내기 · 메뉴 순서 · 전담·강사 수업
  console.log('㉜ 탭 자리 유지 · 증빙 승인 · 메뉴 순서 · 전담 수업');
  {
    const d = tw.document, day = tw.todayStr(), st = tw.T.students(), A = st[0], B = st[1], C3 = st[2];
    const t0 = Date.now() - 60000;
    await tw.T.FB.update('', {
      'boards/pA': { title: '독서 감상문', kind: 'hw', emoji: '📖', done: '💯', sound: 'ding', date: day, month: day.slice(0, 7), order: -60, created: 1, proof: 'req' },
      ['proofs/pA/' + A.sid]: { at: t0, url: 'https://example.com/a', memo: '다 썼어요' }, ['proofs/pA/' + B.sid]: { at: t0, url: 'https://example.com/b' },
      ['checks/pA/' + A.sid]: { d: true, at: t0, by: 's' }, ['checks/pA/' + B.sid]: { d: true, at: t0, by: 's' }, 'bank/apps/check/cap': 50
    }); await tick(80);
    tw.T.go('boards'); tw.T.openBoard('pA'); await tick(80);
    // ↔️ 탭 줄을 옆으로 밀어 둔 자리가 다시 그려도 그대로
    d.querySelector('#p-boards .tabs.cats').scrollLeft = 77;
    await tw.T.FB.update('', { ['checks/pA/' + C3.sid]: { at: t0, by: 't' } }); await tick(80);
    ok(d.querySelector('#p-boards .tabs.cats').scrollLeft === 77, '탭 줄을 옆으로 민 자리가 다시 그려도(학생 체크가 들어와도) 그대로');
    // ✅ 증빙 모아보기에서 승인·돌려보내기
    const cell = (sid) => d.querySelector('.modal .pf-cell[data-s="' + sid + '"]');
    d.getElementById('pfAll').click(); await tick(40);
    ok(cell(A.sid).classList.contains('s-ok') && d.getElementById('pfDual') && cell(A.sid).querySelector('[data-back]') && !cell(A.sid).querySelector('[data-ok]'), '모아보기: 완료 표시·[돌려보내기]·[승인제로 바꾸기]');
    d.getElementById('pfDual').click(); await confirmAsk(tw); await tick(100);
    ok(db.data.boards.pA.dual === true && cell(A.sid).classList.contains('s-ok') && !d.getElementById('pfDual'), '승인제로 바꿔도 이미 완료한 학생은 그대로');
    const t1 = Date.now() + 5000;
    await tw.T.FB.update('', { ['proofs/pA/' + C3.sid]: { at: t1, url: 'https://example.com/c' }, ['checks/pA/' + C3.sid]: { d: true, at: t1, by: 's' } }); await tick(80);
    d.querySelector('.modal-bg [data-close]').click(); await tick(40); d.getElementById('pfAll').click(); await tick(40);
    const bal = (sid) => tw.BANK.balance((db.data.bank.ledger || {})[sid]), c0 = bal(C3.sid);
    ok(cell(C3.sid).classList.contains('s-wait') && d.getElementById('pfOkAll') && /1명/.test(d.getElementById('pfOkAll').textContent), '승인제: 새로 낸 학생은 🙋 승인 기다림');
    cell(C3.sid).querySelector('[data-ok]').click(); await tick(150);
    ok(db.data.checks.pA[C3.sid].t === true && db.data.checks.pA[C3.sid].d === true && cell(C3.sid).classList.contains('s-ok') && bal(C3.sid) === c0 + 1, '[승인] → 선생님 확인 + 완료 + MKL +1 (모아보기 그대로)');
    const a0 = bal(A.sid);
    cell(A.sid).querySelector('[data-back]').click(); await tick(40);
    d.querySelector('.modal #v').value = '글씨를 또박또박'; d.querySelector('.modal #ok').click(); await tick(150);
    ok(db.data.checks.pA[A.sid].d !== true && db.data.proofs.pA[A.sid].back === '글씨를 또박또박' && cell(A.sid).classList.contains('s-back') && /또박또박/.test(cell(A.sid).textContent), '[돌려보내기] → 체크 풀림 + 까닭 남김');
    cell(B.sid).click(); await tick(60);
    ok(d.getElementById('pfBack') && !d.getElementById('pfOk') && /승인/.test(d.querySelector('.modal .pf-st').textContent), '한 명 보기에도 상태·[돌려보내기]');
    d.querySelector('.modal-bg [data-close]').click(); await tick(60);
    cell(A.sid).querySelector('[data-ok]').click(); await tick(150);
    ok(db.data.checks.pA[A.sid].t === true && !db.data.proofs.pA[A.sid].back, '돌려보낸 학생을 다시 [승인] → 통과, 까닭 지움');
    d.querySelector('.modal-bg [data-close]').click(); await tick(40);
    // 📦 증빙 모두 내려받기: 사진 2장 낸 학생 + 링크만 낸 학생 → zip 하나(번호_이름_n.jpg + 증빙목록.csv), 데이터는 그대로
    const JSZipN = require('../vendor/jszip.min.js'); tw.JSZip = JSZipN;
    const px = 'data:image/jpeg;base64,' + Buffer.from('fakejpg').toString('base64');
    await tw.T.FB.update('', { ['proofs/pA/' + B.sid]: { at: t0, img: true, n: 2, url: 'https://example.com/b' }, ['proofImg/pA/' + B.sid]: { p1: px, p2: px } }); await tick(80);
    const before = JSON.stringify(db.data.proofs.pA);
    d.getElementById('pfAll').click(); await tick(40);
    ok(d.getElementById('pfZip') && /3명/.test(d.getElementById('pfZip').textContent), '모아보기에 [📦 증빙 모두 내려받기 (3명)]');
    d.getElementById('pfZip').click(); for (let i = 0; i < 40 && !(tw.T.lastZip && tw.T.lastZip.blob); i++) await tick(50);
    const z = tw.T.lastZip && await JSZipN.loadAsync(await tw.T.lastZip.blob.arrayBuffer());
    const zn = z ? Object.keys(z.files).filter((n) => !z.files[n].dir) : [];
    const csvTxt = z ? await z.file(zn.find((n) => /증빙목록\.csv$/.test(n))).async('string') : '';
    ok(z && /^독서 감상문_증빙_\d{4}-\d{2}-\d{2}\.zip$/.test(tw.T.lastZip.name) && tw.T.lastZip.imgs === 2 && zn.filter((n) => /\.jpg$/.test(n)).length === 2 && zn.some((n) => n.endsWith(String(B.no).padStart(2, '0') + '번_' + B.name + '_2.jpg')), 'zip: 사진 2장이 번호_이름_n.jpg 로');
    ok(/example\.com\/c/.test(csvTxt) && /또박또박|다 썼어요/.test(csvTxt) && csvTxt.split('\n').length - 1 >= st.length && JSON.stringify(db.data.proofs.pA) === before, 'zip: 증빙목록.csv(링크·메모·모든 학생) · 데이터는 그대로');
    d.querySelector('.modal-bg [data-close]').click(); await tick(40);
    // 💌 예전에(선생님이 전달하던 때) 이미 전해진 편지도 기록에 보임
    await tw.T.FB.update('', { ['portal/inbox/' + B.sid + '/oldP1']: { text: '예전에 받은 칭찬', from: A.name, at: 1000, seen: true }, ['portal/inbox/' + B.sid + '/oldP2']: { text: '예전 비밀 칭찬', from: '비밀 친구', at: 2000 } }); await tick(60);
    tw.T.portalOpen('praise'); await tick(80);
    if (d.querySelector('#prSeg [data-v="log"]')) { d.querySelector('#prSeg [data-v="log"]').click(); await tick(60); }
    { const tx = d.querySelector('#p-portal').textContent;
      ok(/예전에 받은 칭찬/.test(tx) && /예전에 전달한 편지/.test(tx) && tx.indexOf(A.name) >= 0 && /보낸 사람 기록 없음/.test(tx) && !d.querySelector('[data-px="oldP1"]').parentNode.querySelector('[data-mk]'), '예전에 전달한 편지도 기록에 보임(이름 보낸 것은 보낸 사람, 비밀 친구는 기록 없음 표시)');
      d.querySelector('[data-px="oldP2"]').click(); await confirmAsk(tw); await tick(100);
      ok(!db.data.portal.inbox[B.sid].oldP2 && db.data.portal.inbox[B.sid].oldP1, '예전 편지 🗑 → 그 편지만 편지함에서 지움');
      // 📬 우편함 · 📋 명렬표
      const now0 = Date.now();
      await tw.T.FB.update('', { 'portal/praise/mbP': { from: A.sid, to: C3.sid, text: '발표를 잘 들어 줘서 고마워', at: now0, st: 'sent', anon: true }, ['portal/inbox/' + C3.sid + '/mbP']: { text: '발표를 잘 들어 줘서 고마워', from: '비밀 친구', at: now0 } }); await tick(60);
      d.querySelector('#prSeg [data-v="box"]').click(); await tick(60);
      const mb = (sid) => d.querySelector('.mbx[data-mbx="' + sid + '"]');
      ok(mb(B.sid).classList.contains('has') && !mb(B.sid).classList.contains('fresh') && mb(C3.sid).classList.contains('fresh') && mb(st[5].sid).classList.contains('none') && mb(st[5].sid).querySelector('button').disabled, '우편함: 편지 있는 칸 깃발·안 읽은 칸 빨강·빈 칸은 못 엶');
      mb(C3.sid).querySelector('[data-mb]').click(); await tick(60);
      ok(mb(C3.sid).classList.contains('open') && /발표를 잘/.test(mb(C3.sid).textContent) && mb(C3.sid).textContent.indexOf(A.name) >= 0 && /비밀 친구로 보냄/.test(mb(C3.sid).textContent) && !mb(B.sid).querySelector('.mb-list'), '우편함 하나를 누르면 그 칸만 열림(비밀 친구도 보낸 사람 보임)');
      d.getElementById('mbAll').click(); await tick(60);
      ok(d.querySelector('.mbx-grid.burst') && mb(B.sid).querySelector('.mb-list') && /예전에 받은 칭찬/.test(mb(B.sid).textContent) && /모두 닫기/.test(d.getElementById('mbAll').textContent) && mb(C3.sid).querySelector('[data-mk="mbP"]'), '[모두 열기] → 편지 있는 우편함이 모두 열림(+1·🗑 단추 그대로)');
      await tw.T.FB.update('', { 'bank/goal/title': '다시 그리기' }); await tick(80);
      ok(mb(B.sid).querySelector('.mb-list') && mb(C3.sid).querySelector('.mb-list'), '데이터가 들어와 다시 그려도 열린 채로');
      d.getElementById('mbAll').click(); await tick(60);
      ok(!d.querySelector('.mb-list'), '[모두 닫기]');
      d.querySelector('#prSeg [data-v="tbl"]').click(); await tick(60);
      const row = (sid) => d.querySelector('.pr-tbl tr[data-prow="' + sid + '"]');
      ok(d.querySelectorAll('.pr-tbl tbody tr').length === st.length && /발표를 잘/.test(row(C3.sid).textContent) && row(C3.sid).textContent.indexOf(A.name) >= 0 && /^1\s*안 읽음 1$/.test(row(C3.sid).cells[2].textContent) && Number(row(A.sid).cells[3].textContent) >= 1 && /아직 없음/.test(row(st[5].sid).textContent), '명렬표: 번호순 한 줄씩 — 받은 칭찬(보낸 사람·내용)·받은 수·보낸 수');
      d.querySelector('#prSeg [data-v="box"]').click(); await tick(40); d.getElementById('mbAll').click(); await tick(60);
      if (process.env.DUMP) { const sv = (name) => fs.writeFileSync(path.join(process.env.DUMP, name + '.html'), '<!doctype html>' + tw.document.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').replace(/href="css\//g, 'href="' + path.join(__dirname, '..', 'css') + '/'));
        sv('m-box'); d.querySelector('#prSeg [data-v="tbl"]').click(); await tick(40); sv('m-tbl'); d.querySelector('#prSeg [data-v="box"]').click(); await tick(40); }
      await tw.T.FB.update('', { ['portal/inbox/' + B.sid + '/oldP1']: null, 'portal/praise/mbP': null, ['portal/inbox/' + C3.sid + '/mbP']: null }); await tick(40); }
    // 🔀 메뉴 순서
    tw.T.go('settings'); await tick(80);
    ok(!d.querySelector('.nav-ord[data-nav="t"]'), '선생님 메뉴 순서 칸은 없앰(묶음 메뉴로 바뀜)');
    d.querySelector('.nav-ord[data-nav="s"] [data-k="boards"][data-mv="-1"]').click(); await tick(100);
    d.querySelector('.nav-ord[data-nav="s"] [data-k="boards"][data-mv="-1"]').click(); await tick(100);
    ok(/^boards,home,cls/.test(db.data.meta.nav.s), '학생 탭 순서 저장');
    const sScr = ['js/config.js', 'js/common.js', 'js/bank.js', 'js/portal.js', 'js/s-portal.js', 'js/student.js'];
    const sidP = db.data.bind.stuPA.s, ps = page('index.html', sScr, db.client('stuPA')); await tick(250);
    const tabs = Array.from(ps.document.querySelectorAll('#tabs > .tab')).map((x) => x.dataset.t || x.dataset.c);
    ok(tabs.indexOf('home') > 0 && tabs.indexOf('cls') === tabs.indexOf('home') + 1 && !ps.document.querySelector('.tab.on[data-t="home"]') && ps.document.querySelector('#tabs .tab.on'), '학생 화면: 체크보드가 맨 앞 → 들어오면 아직 안 한 보드부터');
    // 📱 폰 아래 메뉴(넓은 화면에서는 CSS 가 숨김): 순서는 위 탭과 같고, ✅ 체크보드를 누르면 보드로
    { const bn = () => Array.from(ps.document.querySelectorAll('#bnav [data-n]')), keys = () => bn().map((x) => x.dataset.n);
      ok(keys().join() === 'boards,home,cls,team,mkl,me' && ps.document.querySelector('#bnav [data-n="boards"].on') && ps.document.body.classList.contains('on-board') && ps.document.querySelectorAll('#tabs .tab.bt').length > 0 && !ps.document.querySelector('#tabs .tab[data-t="home"]').classList.contains('bt'), '폰 아래 메뉴: 선생님이 정한 순서 그대로 · 보드를 보는 중이면 ✅ 체크보드가 켜짐');
      const b0 = ps.document.querySelector('#tabs .tab.on, #subtabs .tab.on');
      ps.document.querySelector('#bnav [data-n="team"]').click(); await tick(80);
      ok(ps.document.querySelector('#bnav [data-n="team"].on') && !ps.document.body.classList.contains('on-board') && !ps.document.querySelector('#bnav [data-n="boards"].on'), '아래 메뉴 🏆 우리 모둠 → 그 화면(위 보드 탭 줄은 숨김 표시)');
      ps.document.querySelector('#bnav [data-n="boards"]').click(); await tick(80);
      ok(ps.document.body.classList.contains('on-board') && ps.document.querySelector('#subtabs .tab.on[data-t], #tabs .tab.on[data-t]') && /\d/.test(ps.document.querySelector('#bnav [data-n="boards"]').textContent), '아래 메뉴 ✅ 체크보드 → 보던 보드로 돌아옴 · 아직 할 보드 수 표시'); }
    d.getElementById('navReset').click(); await tick(120);
    const tabs2 = Array.from(ps.document.querySelectorAll('#tabs > .tab')).map((x) => x.dataset.t || x.dataset.c);
    ok(!db.data.meta.nav && tabs2[0] === 'home' && tabs2[1] === 'cls' && tabs2.indexOf('me') > tabs2.indexOf('mkl') && tabs2.indexOf('mkl') > tabs2.indexOf('team'), '[기본 순서로] → 학생 탭이 처음 순서');
    // 🚶 전담·강사 수업
    tw.T.portalOpen('tt'); await tick(80);
    d.getElementById('ttSub').click(); await tick(40);
    const rows = Array.from(d.querySelectorAll('#sbB tr'));
    ok(rows.length >= 2 && rows.some((r) => r.querySelector('.sbN').value === '체육'), '전담 설정 창: 시간표에 있는 과목이 미리 나옴');
    const rr = rows.find((r) => r.querySelector('.sbN').value === '체육'); rr.querySelector('.sbK').value = 'in'; rr.querySelector('.sbR').value = '강당';
    d.getElementById('sbS').click(); await tick(120);
    const sub = Object.values(db.data.portal.tt.sub || {});
    ok(sub.length === 1 && sub[0].n === '체육' && sub[0].k === 'in' && sub[0].room === '강당' && tw.PORTAL.subOf(db.data.portal.tt, '체육').kind === '강사' && tw.PORTAL.subOf(db.data.portal.tt, '국어') === null, '전담·강사 저장(담임 수업은 저장 안 함)');
    ok(d.querySelector('#p-portal .tbl.tt td.mv') && /강사 · 강당/.test(d.querySelector('#p-portal .tbl.tt td.mv').textContent), '선생님 시간표 칸에 강사 · 강당');
    click(ps, '.tab[data-t="home"]'); await tick(80);
    const mv = ps.document.querySelector('.tt-list li.move');
    ok(!ps.document.querySelector('.tt-list') || (mv && /강사/.test(mv.textContent) && /강당/.test(mv.textContent)), '학생 🏠 오늘 시간표에 강사 · 🚶 강당');
    if (process.env.DUMP) {
      const save = (w, name) => fs.writeFileSync(path.join(process.env.DUMP, name + '.html'), '<!doctype html>' + w.document.documentElement.outerHTML.replace(/<script[\s\S]*?<\/script>/g, '').replace(/href="css\//g, 'href="' + path.join(__dirname, '..', 'css') + '/'));
      save(ps, 'n-shome'); save(tw, 'n-tt'); tw.T.portalOpen('praise'); await tick(80); save(tw, 'n-praise'); tw.T.go('settings'); await tick(80); save(tw, 'n-settings');
      tw.T.go('boards'); tw.T.openBoard('pA'); await tick(80); d.getElementById('pfAll').click(); await tick(60); save(tw, 'n-gallery'); d.querySelector('.modal-bg [data-close]').click(); await tick(40);
    }
    await tw.T.FB.update('', { 'boards/pA': null, 'checks/pA': null, 'proofs/pA': null, 'portal/tt/sub': null }); await tick(80);
  }

  // ㉞ 👑 모둠장만 제출하는 보드 — 그날 모둠장(번호순으로 돌아감)만 남기고 나머지는 해당 없음, 결석이면 다음 번호
  console.log('㉞ 모둠장 제출 보드');
  {
    const d = tw.document, today = tw.todayStr(), M = today.slice(0, 7);
    const sids = tw.T.students().map((x) => x.sid);
    const g1 = sids.slice(0, 4), g2 = sids.slice(4);
    const mem = (a) => { const o = {}; a.forEach((x) => { o[x] = true; }); return o; };
    await tw.T.FB.update('', { ['att/' + today]: null, ['months/' + M + '/groups']: { g1: { name: '1모둠', members: mem(g1), ord: g1.slice().reverse().join(',') }, g2: { name: '2모둠', members: mem(g2) } } }); await tick(100);
    const ord1 = tw.groupOrd(db.data.months[M].groups.g1, db.data.roster), i0 = tw.schoolIdx(today, db.data.meta) % ord1.length;
    ok(ord1.join() === g1.slice().reverse().join() && tw.groupOrd(db.data.months[M].groups.g2, db.data.roster).join() === g2.join(), '모둠 안 번호: 정한 순서(ord), 없으면 출석번호순');
    const L1 = ord1[i0], L1b = ord1[(i0 + 1) % ord1.length], L2 = tw.leaderOf(db.data.months[M].groups.g2, db.data.roster, today, db.data.meta);
    tw.T.go('boards'); await tick(60);
    tw.T.boardEditor(null, 'hw'); await tick();
    const mm = d.querySelector('.modal');
    ok(mm.querySelector('#leadBox') && !mm.querySelector('#leadBox').classList.contains('hidden'), '과제 보드 편집 창에 👑 모둠장만 제출');
    // 🙅 미리 골라 둔 해당 없음(직전 보드 것)이 있어도 모둠장 제출이면 무시 — 그 자리에서 모둠장만 남김
    mm.querySelector('#bt').value = '모둠 활동지'; mm.querySelector('#lead').checked = true; mm.querySelector('#lead').dispatchEvent(new tw.Event('change'));
    ok(mm.querySelector('.skip-box').classList.contains('hidden') && /모둠장만 남고/.test(mm.querySelector('#leadNote').textContent), '모둠장만 제출을 켜면 해당 없음 칸은 숨기고 안내');
    click(tw, '.modal #ok'); await tick(250);
    const lb = Object.keys(db.data.boards).find((x) => db.data.boards[x].title === '모둠 활동지');
    const sk = () => Object.keys((db.data.skip || {})[lb] || {}).sort().join();
    const want = (a) => sids.filter((x) => a.indexOf(x) < 0).sort().join();
    ok(lb && db.data.boards[lb].lead === true && sk() === want([L1, L2]), '저장하면 오늘 모둠장 두 명만 남고 나머지는 해당 없음');
    tw.T.openBoard(lb); await tick(80);
    ok(/모둠장만 제출/.test(d.querySelector('#p-boards .board-head').textContent) && d.querySelector('#leadLine') && d.querySelector('#leadLine').textContent.includes(tw.T.name(L1)) && /모둠장이 제출/.test(d.querySelector('#p-boards .stu.skip').textContent) && d.querySelector('#p-boards .big-num b').nextSibling.textContent.replace(/\D/g, '') === '2', '선생님 보드: 모둠장 이름 줄 · 다른 모둠원 칸은 "모둠장이 제출" · 채울 사람 2명');
    // 모둠장이 결석 → 다음 번호가 모둠장
    await tw.T.FB.update('', { ['att/' + today + '/' + L1]: { t: 'abs', r: 'sick', at: 1 } }); await tick(250);
    ok(sk() === want([L1b, L2]), '모둠장이 결석이면 다음 번호가 모둠장');
    // 📣 학생 화면의 '오늘의 모둠장': 선생님 화면이 결석까지 따져 적어 둔 것을 보여 준다
    ok(db.data.months[M].lead[today].g1 === L1b && db.data.months[M].lead[today].g2 === L2 && tw.shownLeader(db.data.months, db.data.roster, db.data.meta, 'g1', today) === L1b, '오늘의 모둠장을 학생이 읽는 칸에 적어 둠(결석이면 다음 번호)');
    { const mo = JSON.parse(JSON.stringify(db.data.months)); delete mo[M].lead;
      ok(tw.shownLeader(mo, db.data.roster, db.data.meta, 'g1', today) === L1, '적어 둔 것이 없으면(선생님 화면을 안 연 날) 번호순 계산'); }
    const ps = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/portal.js', 'js/s-portal.js', 'js/student.js'], db.client('stuPA')); await tick(300);
    click(ps, '.tab[data-t="home"]'); await tick(120);
    { const hl = ps.document.querySelector('#hmLead'), names = [L1b, L2].map((x) => db.data.roster[x].name);
      ok(hl && names.some((n) => hl.textContent.includes(n)), '학생 🏠 오늘: 오늘 우리 모둠 모둠장');
      const mm0 = db.data.meta.month; await tw.T.FB.update('', { 'meta/month': M }); await tick(120);   // 우리 모둠 탭은 기준 달 모둠을 보여 준다
      click(ps, '.tab[data-t="team"]'); await tick(120);
      const lt = ps.document.querySelector('#leadToday');
      ok(lt && names.some((n) => lt.textContent.includes(n)) && ps.document.querySelector('.mate.lead') && ps.document.querySelectorAll('.mate small').length >= 4, '학생 🏆 우리 모둠: 오늘의 모둠장 + 모둠 안 번호');
      click(ps, '.tab[data-t="home"]'); await tick(60); await tw.T.FB.update('', { 'meta/month': mm0 || null }); await tick(120); }
    // 새 모둠장이 내면 → 모둠 점수는 그 모둠 한 칸(10점), 그 뒤 출결이 바뀌어도 낸 학생이 그대로
    await tw.T.FB.update('', { ['checks/' + lb + '/' + L1b]: { d: true, at: 5, by: 's' } }); await tick(150);
    const row = (g) => tw.dayScores(db.data.boards, db.data.checks, db.data.days, db.data.months[M].groups, db.data.roster, {}, today, db.data.att, db.data.skip).find((r) => r.gid === g);
    const onlyLb = (g) => { const B = {}; B[lb] = db.data.boards[lb]; return tw.dayScores(B, db.data.checks, db.data.days, db.data.months[M].groups, db.data.roster, {}, today, db.data.att, db.data.skip).find((r) => r.gid === g); };
    ok(onlyLb('g1').check === 10 && onlyLb('g2').check === 0 && row('g1'), '모둠 점수: 모둠장이 낸 모둠은 그 보드 10점, 안 낸 모둠은 0점');
    await tw.T.FB.update('', { ['att/' + today + '/' + L1]: null }); await tick(250);
    ok(sk() === want([L1b, L2]), '이미 낸 모둠은 출결이 바뀌어도 낸 학생이 그대로 모둠장');
    // (모둠장이 아닌 학생 화면에서 보드가 안 보이는 것은 '해당 없음'의 길 그대로 — ㉔ 에서 확인)
    // 직전 보드 따라가기(2026-12-18): 같은 종류 바로 앞 보드의 해당 없음만 — 그 보드에 없으면 아무도 안 고름
    { const tp = Object.keys(db.data.types || {})[0];
      if (tp) {
        const t0 = Date.now();
        await tw.T.FB.update('', { ['boards/zOld']: { title: '옛 공익광고', kind: 'hw', type: tp, date: today, created: t0 - 5000, order: 90 }, ['skip/zOld']: { [sids[0]]: true },
          ['boards/zNew']: { title: '바로 앞 과제', kind: 'hw', type: tp, date: today, created: t0 - 1000, order: 91 } }); await tick(80);
        tw.T.boardEditor(null, 'hw'); await tick();
        const me = d.querySelector('.modal'); me.querySelector('.type-chips [data-t="' + tp + '"]') && me.querySelector('.type-chips [data-t="' + tp + '"]').click(); await tick(30);
        ok(!me.querySelector('.skip-wrap .skip-chip.on') && !/옛 공익광고/.test(me.textContent), '새 보드 해당 없음: 바로 앞 보드에 없으면 아무도 안 고름(옛 보드 것을 끌고 오지 않음)');
        me.closest('.modal-bg') ? me.closest('.modal-bg').remove() : 0; await tick(30);
        await tw.T.FB.update('', { ['boards/zOld']: null, ['skip/zOld']: null, ['boards/zNew']: null }); await tick(60);
      } }
    // 👑 순서 창: 차례로 눌러 저장
    const m0 = tw.T.M; tw.T.M = M; tw.T.go('roster'); await tick(80);
    ok(/모둠 안 번호/.test(d.querySelector('#p-roster').textContent) && d.querySelectorAll('#p-roster .grp .chip small').length === sids.length, '모둠 카드: 이름 앞에 모둠 안 번호');
    d.querySelector('#p-roster [data-od="g2"]').click(); await tick(60);
    const om = d.querySelector('.modal'), rev = g2.slice().reverse();
    rev.forEach((x) => om.querySelector('[data-o="' + x + '"]').click());
    om.querySelector('#ok').click(); await tick(150);
    ok(db.data.months[M].groups.g2.ord === rev.join(','), '👑 순서 창: 누른 차례대로 모둠 안 번호 저장');
    // 🪑 자리대로 번호 매기기: 모둠은 그대로, 책상 위치로 번호 (칠판 기준 뒷줄 오른쪽 = 1번)
    { const A = g1, B = g2.slice(0, 5);
      // 한 줄 짝 2개: 왼쪽 세로줄에 모둠1(4 3 / 2 1 자리에 A[3] A[2] / A[1] A[0]), 오른쪽 세로줄에 모둠2 5명(5 / 4 3 / 2 1)
      const seatPairs = [A[3] + '|' + A[2], B[4] + '|', A[1] + '|' + A[0], B[3] + '|' + B[2], '|', B[1] + '|' + B[0]];
      await tw.T.FB.update('', { ['seats/' + M]: { cols: 2, pairs: seatPairs, at: 1 }, ['months/' + M + '/groups/g1/ord']: null }); await tick(150);
      ok(d.querySelector('#p-roster #seatOrd'), '모둠 카드 위에 🪑 자리대로 번호 매기기');
      d.querySelector('#p-roster #seatOrd').click(); await tick(60);
      const pm = d.querySelector('.modal');
      ok(pm && /뒷줄 오른쪽이 1번/.test(pm.textContent) && (g2.length <= 5 || /못 찾은 학생/.test(pm.textContent)), '미리보기 창 (자리에 없는 학생은 맨 뒤 번호로 안내)');
      pm.querySelector('#ok').click(); await tick(150);
      const o1 = db.data.months[M].groups.g1.ord.split(','), o2 = db.data.months[M].groups.g2.ord.split(',');
      ok(o1.join() === A.join() && o2.slice(0, 5).join() === B.join() && JSON.stringify(Object.keys(db.data.months[M].groups.g1.members).sort()) === JSON.stringify(A.slice().sort()), '자리대로 번호: 4인 4 3 / 2 1, 5인 5 / 4 3 / 2 1 · 모둠원은 그대로');
      await tw.T.FB.update('', { ['seats/' + M]: null }); await tick(80); }
    tw.T.M = m0;
    // 모둠장 제출을 끄면 모두 내는 보드로
    tw.T.go('boards'); tw.T.openBoard(lb); await tick(60); click(tw, '#edit'); await tick(60);
    d.querySelector('.modal #lead').checked = false; click(tw, '.modal #ok'); await tick(250);
    ok(!db.data.boards[lb].lead && sk() === '', '모둠장 제출을 끄면 해당 없음이 풀림');
    await tw.T.FB.update('', { ['boards/' + lb]: null, ['checks/' + lb]: null, ['skip/' + lb]: null }); await tick(80);
  }

  // ㉟ 🎲 보드게임 대여권 — 살 때 게임·함께할 친구, 산 날만, 대여 기록·정리 확인
  console.log('㉟ 보드게임 대여');
  {
    const d = tw.document, today = tw.todayStr();
    await tick(150);
    ok(db.data.bank.games && db.data.bank.games.eagle && db.data.bank.games.roach && db.data.bank.games.smith && db.data.meta.seed.bg1 && db.data.bank.shop.boardgame.effect === 'boardgame', '처음 한 번: 게임 3가지 넣고 대여권에 대여 효과');
    const UID = 'stuPA', sidX = db.data.bind[UID].s, sw = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/portal.js', 'js/s-portal.js', 'js/student.js'], db.client(UID)); await tick(300); const others = Object.keys(db.data.roster).filter((x) => x !== sidX && db.data.roster[x].active !== false);
    const f1 = others[0], f2 = others[1];
    // 잔액 넉넉히
    await tw.T.FB.update('', { ['bank/ledger/' + sidX + '/zbg']: { app: 'teacher', amt: 500, why: '시험', at: db.now, day: today, dn: 1 }, ['bank/shop/boardgame/stock']: 0 }); await tick(120);
    // 규칙: 대여권은 bg 없이 못 삼 · 나를 친구로 못 넣음 · 없는 게임 못 고름
    const it0 = db.data.bank.shop.boardgame, base = { item: 'boardgame', name: it0.name, price: it0.price, at: db.now, state: 'wait', pk: 'x' };
    const sc = db.client(UID); let r1 = false, r2 = false, r3 = false;
    await sc.set('bank/orders/' + sidX + '/zb1', base).catch(() => { r1 = true; });
    await sc.set('bank/orders/' + sidX + '/zb2', Object.assign({}, base, { bg: { g: 'eagle', day: today, w: { [sidX]: true } } })).catch(() => { r2 = true; });
    await sc.set('bank/orders/' + sidX + '/zb3', Object.assign({}, base, { bg: { g: 'nope', day: today, w: { [f1]: true } } })).catch(() => { r3 = true; });
    ok(r1 && r2 && r3, '규칙: 게임·친구 없이·나를 친구로·없는 게임 → 거절');
    // 학생 화면에서 사기: 게임·친구 고르는 창
    click(sw, '.tab[data-t="mkl"]'); await tick(120);
    sw.document.querySelector('[data-buy="boardgame"]').click(); await tick(80);
    const pk = sw.document.querySelector('.bg-pick');
    ok(pk && pk.querySelectorAll('[data-g]').length === 3 && /오늘만/.test(pk.textContent) && /정리와 분실 책임/.test(pk.textContent) && !pk.querySelector('[data-w="' + sidX + '"]'), '학생: 게임 3가지·오늘만·책임 안내, 친구 목록에 나는 없음');
    pk.querySelector('#bgOk').click(); await tick(40);
    ok(/한 명 이상/.test(pk.querySelector('#bgMsg').textContent), '친구를 안 고르면 신청 안 됨');
    pk.querySelector('[data-g="roach"]').click(); await tick(20);
    sw.document.querySelector('.bg-pick [data-w="' + f1 + '"]').click(); sw.document.querySelector('.bg-pick [data-w="' + f2 + '"]').click(); await tick(20);
    sw.document.querySelector('.bg-pick #bgOk').click(); await tick(200);
    const od = Object.entries(db.data.bank.orders[sidX] || {}).find(([k, o]) => o.bg && o.state === 'wait');
    ok(od && od[1].bg.g === 'roach' && od[1].bg.day === today && od[1].bg.w[f1] && od[1].bg.w[f2], '신청에 게임·날짜·함께할 친구가 들어감');
    ok(/바퀴벌레 포커/.test(sw.document.querySelector('.mkl-led').textContent) && sw.document.querySelector('.mkl-led').textContent.includes(db.data.roster[f1].name), '학생 구매 신청 줄에 게임·친구');
    // 날짜 지난 신청은 승인 안 됨
    await sc.set('bank/orders/' + sidX + '/zold', Object.assign({}, base, { bg: { g: 'eagle', day: '2000-01-03', w: { [f1]: true } } })); await tick(120);
    tw.T.go('bank'); click(tw, '#bseg [data-v="orders"]'); await tick(80);
    d.querySelector('#p-bank [data-ok="' + sidX + '|zold"]').click(); await confirmAsk(tw); await tick(150);
    ok(db.data.bank.orders[sidX].zold.state === 'no' && !(db.data.bank.rentals || {}).zold, '날짜 지난 대여 신청 → 승인 대신 반려, 기록 없음');
    // 오늘 신청 승인 → 대여 기록
    d.querySelector('#p-bank [data-ok="' + sidX + '|' + od[0] + '"]').click(); await tick(200);
    const rt = (db.data.bank.rentals || {})[od[0]];
    ok(rt && rt.sid === sidX && rt.g === 'roach' && rt.day === today && rt.w[f1] && rt.w[f2] && db.data.bank.orders[sidX][od[0]].state === 'ok', '승인하면 대여 기록(누가·무엇을·누구와·언제)');
    click(tw, '#bseg [data-v="bg"]'); await tick(80);
    const pg = d.querySelector('#p-bank');
    ok(pg.querySelector('.bg-tbl') && pg.querySelector('.bg-tbl').textContent.includes(db.data.roster[f2].name) && pg.querySelector('[data-rok="' + od[0] + '"]'), '보드게임 화면: 대여 기록 표 + 정리 확인 단추');
    pg.querySelector('[data-rbad="' + od[0] + '"]').click(); await tick(40);
    d.querySelector('.modal #rm').value = '카드 2장 없음'; d.querySelector('.modal #ok').click(); await tick(150);
    ok(db.data.bank.rentals[od[0]].ret && db.data.bank.rentals[od[0]].ret.ok === false && db.data.bank.rentals[od[0]].ret.memo === '카드 2장 없음', '⚠️ 문제 있음 + 메모 기록');
    let peek = false; await sc.get('bank/rentals').catch(() => { peek = true; });
    ok(peek, '학생은 대여 기록을 못 읽음');
    // 게임 관리: 끄면 학생 창에서 빠짐
    pg.querySelector('[data-gon="smith"]').click(); await tick(150);
    click(sw, '.tab[data-t="mkl"]'); await tick(80);
    const b2 = sw.document.querySelector('[data-buy="boardgame"]'); if (b2 && !b2.disabled) { b2.click(); await tick(60); }
    const pk2 = sw.document.querySelector('.bg-pick');
    ok(!pk2 || pk2.querySelectorAll('[data-g]').length === 2, '끈 게임은 학생이 못 고름');
    if (pk2) pk2.querySelector('#bgNo').click();
    // 🎵 DJ권: 신청곡을 적어야 신청, 선생님 화면에 곡·[틀었어요]
    ok(db.data.bank.shop.dj.effect === 'dj', 'DJ권에 신청곡 효과');
    let nsong = false; await sc.set('bank/orders/' + sidX + '/zd1', { item: 'dj', name: db.data.bank.shop.dj.name, price: db.data.bank.shop.dj.price, at: db.now, state: 'wait', pk: 'x' }).catch(() => { nsong = true; });
    ok(nsong, '규칙: 신청곡 없이 DJ권 못 삼');
    click(sw, '.tab[data-t="mkl"]'); await tick(80);
    sw.document.querySelector('[data-buy="dj"]').click(); await tick(60);
    sw.document.querySelector('#sgOk').click(); await tick(20);
    ok(/노래 제목/.test(sw.document.querySelector('#sgMsg').textContent), '빈 신청곡이면 안내');
    sw.document.querySelector('#sgT').value = '시험 노래 - 시험 가수'; sw.document.querySelector('#sgOk').click(); await tick(200);
    const dj = Object.entries(db.data.bank.orders[sidX]).find(([k, o]) => o.song === '시험 노래 - 시험 가수');
    ok(dj && dj[1].state === 'wait', '신청에 신청곡이 들어감');
    tw.T.go('bank'); click(tw, '#bseg [data-v="orders"]'); await tick(80);
    ok(d.querySelector('#p-bank').textContent.includes('시험 노래 - 시험 가수'), '선생님 구매 신청에 신청곡');
    d.querySelector('#p-bank [data-ok="' + sidX + '|' + dj[0] + '"]').click(); await tick(200);
    ok(d.querySelector('#p-bank .song-list') && d.querySelector('#p-bank [data-pl="' + sidX + '|' + dj[0] + '"]'), '승인하면 🎵 신청곡 목록 + 틀었어요');
    d.querySelector('#p-bank [data-pl="' + sidX + '|' + dj[0] + '"]').click(); await tick(150);
    ok(db.data.bank.orders[sidX][dj[0]].played === true, '✓ 틀었어요 기록');
    { const sg = d.querySelector('#p-bank #odSongs'), dn = d.querySelector('#p-bank #odDone');
      ok(sg && !sg.open && /튼 곡 \d+개/.test(sg.textContent) && !Array.from(d.querySelectorAll('#p-bank .card > .song-list li')).some((x) => x.textContent.includes('시험 노래')), '튼 곡은 접힌 칸으로');
      ok(dn && !dn.open && /처리한 내역 \d+건/.test(dn.querySelector('summary').textContent) && dn.querySelectorAll('.od-row').length === Object.values(db.data.bank.orders).reduce((n, os) => n + Object.values(os).filter((o) => o.state !== 'wait').length, 0), '처리한 내역은 접어 두고 펼치면 전부');
      dn.open = true; await tw.T.FB.update('', { 'bank/goal/now': (db.data.bank.goal && db.data.bank.goal.now) || 0, 'meta/zz': 1 }); await tick(120);
      ok(d.querySelector('#p-bank #odDone').open, '펼쳐 둔 내역은 다시 그려도 그대로'); await tw.T.FB.update('', { 'meta/zz': null }); }
    // 🎵 한꺼번에 승인 · 🎧 유튜브 뮤직으로 열면 목록에서 빠짐 (2026-12-17)
    { const pr = db.data.bank.shop.dj.price, mkO = (id, song, at) => ({ item: 'dj', name: db.data.bank.shop.dj.name, price: pr, at, state: 'wait', pk: 'x', song });
      await tw.T.FB.update('', { ['bank/ledger/' + sidX + '/zzdj']: { app: 'teacher', amt: pr * 3, why: '시험', at: db.now, day: '2026-01-01', dn: 1 }, ['bank/orders/' + sidX + '/zdA']: mkO('zdA', '둘째 노래', db.now + 2), ['bank/orders/' + sidX + '/zdB']: mkO('zdB', '첫째 노래', db.now + 1) }); await tick(120);
      const all = d.querySelector('#p-bank #djAll');
      ok(all && /2곡 모두 승인/.test(all.textContent), '대기 중 신청곡이 둘 이상이면 [모두 승인]');
      all.click(); await tick(500);
      const O = db.data.bank.orders[sidX];
      ok(O.zdA.state === 'ok' && O.zdB.state === 'ok', '신청곡 한꺼번에 승인');
      const lis = Array.from(d.querySelectorAll('#p-bank .card > .song-list li'));
      ok(lis.length === 2 && lis[0].textContent.includes('첫째 노래') && lis[1].textContent.includes('둘째 노래'), '신청곡 목록에 신청한 차례대로');
      const ym = d.querySelector('#p-bank [data-ym="' + sidX + '|zdB"]');
      ok(ym && ym.href.indexOf('https://music.youtube.com/search?q=') === 0 && ym.href.includes(encodeURIComponent('첫째 노래')), '🎧 유튜브 뮤직 찾기 링크');
      ym.dispatchEvent(new tw.Event('click')); await tick(900);
      ok(db.data.bank.orders[sidX].zdB.played === true && !Array.from(d.querySelectorAll('#p-bank .card > .song-list li')).some((x) => x.textContent.includes('첫째 노래')), '유튜브 뮤직으로 열면 틀었어요 → 목록에서 빠짐(접힌 칸으로)');
    }
    await tw.T.FB.update('', { ['bank/games/smith/on']: true, ['bank/ledger/' + sidX + '/zbg']: null }); await tick(80);
  }

  // ㊺ ☕ 보드게임 카페 이용권 — 살 때 게임·시간대·친구(최소 인원 − 1), 승인하면 cafepass, 날짜 지나면 반려, 끄기·환불하면 꺼짐
  console.log('㊺ 보드게임 카페 이용권');
  {
    const d = tw.document, today = tw.todayStr();
    await tick(150);
    ok(db.data.meta.seed.shop3 === true && db.data.bank.shop.cafe && db.data.bank.cafe && db.data.bank.cafe.slots.lunch.from === '12:40', '처음 한 번: 이용권 품목 + 점심시간 시간대');
    const UID = 'stuPA', sidX = db.data.bind[UID].s, sw = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/portal.js', 'js/s-portal.js', 'js/student.js'], db.client(UID)); await tick(300);
    const others = Object.keys(db.data.roster).filter((x) => x !== sidX && db.data.roster[x].active !== false), f1 = others[0];
    await tw.T.FB.update('', { ['bank/ledger/' + sidX + '/zcf']: { app: 'teacher', amt: 500, why: '시험', at: db.now, day: today, dn: 1 }, 'bank/shop/cafe/stock': 0, 'bank/cafe/slots/late': { name: '방과 후', from: '23:50', to: '23:59', on: true, order: 2 } }); await tick(150);
    const it0 = db.data.bank.shop.cafe, base = { item: 'cafe', name: it0.name, price: it0.price, at: db.now, state: 'wait', pk: 'x' }, cf0 = { g: 'four', day: today, slot: 'lunch', from: '12:40', to: '13:10' };
    const sc = db.client(UID); let r1 = false, r2 = false, r3 = false, r4 = false;
    await sc.set('bank/orders/' + sidX + '/zc1', base).catch(() => { r1 = true; });
    await sc.set('bank/orders/' + sidX + '/zc2', Object.assign({}, base, { cf: Object.assign({}, cf0, { w: { [sidX]: true } }) })).catch(() => { r2 = true; });
    await sc.set('bank/orders/' + sidX + '/zc3', Object.assign({}, base, { cf: Object.assign({}, cf0, { from: '09:00', to: '15:00', w: { [f1]: true } }) })).catch(() => { r3 = true; });
    await sc.set('bank/orders/' + sidX + '/zc4', Object.assign({}, base, { cf: Object.assign({}, cf0, { slot: 'nope', w: { [f1]: true } }) })).catch(() => { r4 = true; });
    ok(r1 && r2 && r3 && r4, '규칙: 고른 것 없이·나를 친구로·시간 지어내기·없는 시간대 → 거절');
    let tsl = false; await sc.set('bank/cafe/slots/hack', { name: 'x', from: '00:00', to: '23:59' }).catch(() => { tsl = true; });
    let tps = false; await sc.set('bank/cafepass/' + today + '/hack', { g: 'four', from: '00:00', to: '23:59', o: sidX, m: { [sidX]: true } }).catch(() => { tps = true; });
    ok(tsl && tps, '규칙: 학생은 시간대·이용권을 못 만듦');
    // 학생 화면: 게임 → 날짜·시간 → 친구
    click(sw, '.tab[data-t="mkl"]'); await tick(120);
    sw.document.querySelector('[data-buy="cafe"]').click(); await tick(80);
    const pk = sw.document.querySelector('.cf-pick'), Q = (s) => pk.querySelector(s);
    ok(pk && pk.querySelectorAll('[data-g]').length === tw.BANK.CAFE_GAMES.length && pk.querySelectorAll('[data-s]').length === 2, '고르는 창: 게임 ' + tw.BANK.CAFE_GAMES.length + '종 · 시간대 2개');
    Q('#cfOk').click(); await tick(20); ok(/게임/.test(Q('#cfMsg').textContent), '게임을 안 고르면 안내');
    Q('[data-g="quest"]').click(); await tick(20); Q('[data-s="late"]').click(); await tick(20); Q('[data-w="' + f1 + '"]').click(); await tick(20);
    Q('#cfOk').click(); await tick(20); ok(/4명/.test(Q('#cfMsg').textContent), '아발론(5명부터)은 친구 4명을 골라야');
    Q('[data-g="four"]').click(); await tick(20);
    ok(/꼭 1명/.test(Q('#cfN').textContent), '사목은 친구 꼭 1명');
    Q('[data-w="' + others[1] + '"]').click(); await tick(20); ok(/1명만/.test(Q('#cfMsg').textContent) && pk.querySelectorAll('[data-w].on').length === 1, '친구를 더 고를 수 없음');
    const dLast = Array.from(pk.querySelectorAll('[data-d]')).pop().dataset.d; Q('[data-d="' + dLast + '"]').click(); await tick(20); Q('[data-s="lunch"]').click(); await tick(20);
    Q('#cfOk').click(); await tick(200);
    const od = Object.entries(db.data.bank.orders[sidX]).find(([k, o]) => o.cf && o.state === 'wait');
    ok(od && od[1].cf.g === 'four' && od[1].cf.day === dLast && od[1].cf.from === '12:40' && od[1].cf.w[f1] === true, '신청에 게임·날짜·시간·친구');
    ok(/사목/.test(sw.document.querySelector('#view .mkl-led').textContent) && /12:40~13:10/.test(sw.document.querySelector('#view .mkl-led').textContent), '내 구매 신청 줄에 게임·시간');
    // 선생님: 날짜 지난 신청은 반려, 맞는 신청은 승인 → cafepass
    await tw.T.FB.update('', { ['bank/orders/' + sidX + '/zold2']: Object.assign({}, base, { cf: Object.assign({}, cf0, { day: '2026-01-02', w: { [f1]: true } }) }) }); await tick(80);
    tw.T.go('bank'); click(tw, '#bseg [data-v="orders"]'); await tick(80);
    ok(d.querySelector('#p-bank').textContent.includes('사목') && d.querySelector('#p-bank').textContent.includes('날짜 지남'), '선생님 구매 신청에 게임·시간·친구');
    d.querySelector('#p-bank [data-ok="' + sidX + '|zold2"]').click(); await confirmAsk(tw); await tick(150);
    ok(db.data.bank.orders[sidX].zold2.state === 'no' && !((db.data.bank.cafepass || {})['2026-01-02']), '날짜 지난 이용권 신청 → 반려, 이용권 없음');
    const bal0 = tw.BANK.balance(db.data.bank.ledger[sidX]);
    d.querySelector('#p-bank [data-ok="' + sidX + '|' + od[0] + '"]').click(); await tick(200);
    const ps = ((db.data.bank.cafepass || {})[dLast] || {})[od[0]];
    ok(ps && ps.g === 'four' && ps.o === sidX && ps.m[sidX] === true && ps.m[f1] === true && ps.from === '12:40' && ps.to === '13:10' && tw.BANK.balance(db.data.bank.ledger[sidX]) === bal0 - it0.price, '승인 → 이용권 켜짐(산 학생 + 친구) · MKL 빠짐');
    const other = Object.keys(db.data.bind).find((u) => u !== UID); const got = await db.client(other).get('bank/cafepass/' + dLast).catch(() => null);
    ok(got && got[od[0]], '다른 학생 기기(카페 앱)도 이용권을 읽음');
    await tick(100); ok(/카페 가기/.test(sw.document.querySelector('#view .mkl-led').innerHTML), '승인된 표에 [☕ 카페 가기]');
    // 🎲 보드게임 탭: 시간대·켜진 이용권, 끄기
    click(tw, '#bseg [data-v="bg"]'); await tick(80);
    ok(d.querySelector('#p-bank #cafeCard') && d.querySelectorAll('#p-bank #cafeCard [data-sed]').length === 2 && d.querySelector('#p-bank [data-poff="' + dLast + '|' + od[0] + '"]'), '보드게임 탭: 시간대 2개 · 켜진 이용권');
    d.querySelector('#p-bank #cfCode').value = '1234'; d.querySelector('#p-bank #cfCode').dispatchEvent(new tw.Event('change')); await tick(120);
    ok(db.data.bank.cafe.code === '1234', '카페 번호 저장');
    d.querySelector('#p-bank [data-son="late"]').click(); await tick(120); ok(db.data.bank.cafe.slots.late.on === false && db.data.bank.cafe.slots.late.name === '방과 후', '시간대 끄기(이름·시간 그대로)');
    d.querySelector('#p-bank [data-poff="' + dLast + '|' + od[0] + '"]').click(); await confirmAsk(tw); await tick(150);
    ok(!((db.data.bank.cafepass || {})[dLast] || {})[od[0]] && db.data.bank.orders[sidX][od[0]].state === 'ok', '[끄기] → 이용권만 꺼짐');
    // 환불하면 이용권도 꺼진다: 이용권을 다시 켜 두고 통장에서 환불
    await tw.T.FB.update('', { ['bank/cafepass/' + dLast + '/' + od[0]]: ps }); await tick(80);
    click(tw, '#bseg [data-v="acct"]'); await tick(60);
    d.querySelector('#bbody [data-h="' + sidX + '"]').click(); await tick(60);
    { const eid = Object.keys(db.data.bank.ledger[sidX]).find((x) => db.data.bank.ledger[sidX][x].app === 'shop' && db.data.bank.ledger[sidX][x].ref === od[0]);
      d.querySelector('.modal [data-x="' + eid + '"]').click(); await confirmAsk(tw); await tick(1400); }
    ok(!((db.data.bank.cafepass || {})[dLast] || {})[od[0]] && db.data.bank.orders[sidX][od[0]].state === 'no' && tw.BANK.balance(db.data.bank.ledger[sidX]) === bal0, '환불 → MKL 돌려주고 이용권도 꺼짐');

    await tw.T.FB.update('', { ['bank/ledger/' + sidX + '/zcf']: null, 'bank/cafe/slots/late': null, ['bank/orders/' + sidX + '/zold2']: null }); await tick(80);
  }

  // ㉟ 💭 감정 출석(마음 쑥쑥 글쓰기 → mood): 학생 기기가 자기 칸만 씀 · 교사 출석부·홈에 감정·이유 · 학생은 못 읽음
  console.log('㉟ 감정 출석 → 출석부');
  {
    const b1 = Object.entries(db.data.bind || {}).find(([u, b]) => b && b.s && b.p === (db.data.pins || {})[b.s]);
    const [uid1, bd1] = b1, me1 = bd1.s, other = Object.keys(db.data.roster).find((x) => x !== me1 && db.data.roster[x].active !== false);
    const sc1 = db.client(uid1);
    await sc1.set('mood/' + today + '/' + me1, { c: 'blue', e: '속상함', i: 4, r: '친구랑 다퉈서 속상해요', at: Date.now() }); await tick(120);
    ok(((db.data.mood || {})[today] || {})[me1] && db.data.mood[today][me1].e === '속상함', '학생 기기가 자기 감정 출석을 씀');
    let w1 = false; await sc1.set('mood/' + today + '/' + other, { c: 'green', e: '편안함', at: 1 }).catch(() => { w1 = true; });
    let w2 = false; await sc1.set('mood/' + today + '/' + me1, { c: 'pink', e: 'x', at: 1 }).catch(() => { w2 = true; });
    let w3 = false; await sc1.get('mood').catch(() => { w3 = true; });
    let w4 = false; await sc1.get('mood/' + today + '/' + me1).catch(() => { w4 = true; });
    ok(w1 && w2 && w3 && w4, '남의 칸 쓰기·이상한 값·감정 출석 읽기(내 것도) → 모두 거절');
    const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8')).rules.mood;
    ok(R && /hosts/.test(R['.read']) && /bind/.test(R.$day.$sid['.write']) && /red\|yellow\|blue\|green/.test(R.$day.$sid['.validate']), '규칙: mood 는 교사만 읽기 · 학생은 자기 칸만');
    tw.T.go('att'); click(tw, '#p-att .seg [data-v="day"]'); await tick(100);
    const pg = tw.document.getElementById('p-att'), cell = pg.querySelector('.att-stu[data-s="' + me1 + '"] .md');
    ok(cell && /😢 속상함/.test(cell.textContent) && /다퉈서/.test(cell.textContent) && cell.classList.contains('care'), '출석부 칸: 😢 속상함 · 이유 · 마음 살피기 테두리');
    ok(/감정 출석 1\//.test(pg.textContent) && /마음 살피기/.test(pg.textContent), '출석부 위: 💭 감정 출석 수 · 🫂 마음 살피기');
    ok(pg.querySelector('.att-stu[data-s="' + other + '"] .md.none'), '아직 안 한 학생: 💭 아직');
    pg.querySelector('.att-stu[data-s="' + me1 + '"]').click(); await tick(60);
    const mb = tw.document.querySelector('.modal .md-box');
    ok(mb && /속상함/.test(mb.textContent) && /강하게/.test(mb.textContent) && /다퉈서/.test(mb.textContent), '학생 창 맨 위: 감정·강도·이유');
    click(tw, '.modal [data-close], .modal .x'); tw.document.querySelectorAll('.modal').forEach((m) => m.remove()); await tick(20);
    tw.T.go('home'); await tick(80);
    const hm = tw.document.getElementById('hMood');
    const hc = tw.document.querySelector('.h-mdcare'); ok(hm && /감정 출석 1/.test(hm.textContent) && hc && /속상함/.test(hc.textContent), '🏠 홈 출석 칸: 감정 출석 · 마음 살피기(칩 줄)');
    await tw.T.FB.set('mood/' + today, { [me1]: { c: 'red', e: '짜증남', i: 5, r: '화요일이어서 짜증난다', at: 1 }, [other]: { c: 'blue', e: '슬픔', i: 5, at: 1 } }); await tick(80);
    ok(!tw.document.querySelector('#p-home .h-mdcare') && /이유 확인 1명/.test(tw.document.getElementById('hMood').textContent), '홈: 화요일이라 짜증 → 살피기에 안 뜸 · 이유 없이 강한 마음은 이유 확인 1명');
    tw.T.go('att'); await tick(80);
    const pg2 = tw.document.getElementById('p-att');
    ok(!/마음 살피기/.test(pg2.querySelector('.att-sum').textContent) && pg2.querySelectorAll('.md-ask').length === 1 && pg2.querySelector('.md-ask').textContent.indexOf(db.data.roster[other].name) > 0 && /화요일/.test(pg2.querySelector('.att-stu[data-s="' + me1 + '"] .md').textContent), '출석부: 살피기 없음 · ❔ 이유 확인에 이름 · 이유 글은 칸에 그대로');
    tw.T.go('home'); await tick(40);
    await tw.T.FB.set('mood', null); await tick(60);
  }

  // ㊹ 📒 앱 기록(applog — 달려라! 원리 원정대 단원 기록 → 몽몽섬 교사 현황판): 학생은 자기 칸만 쓰기·읽기, 교사는 전부
  console.log('㊹ 앱 기록(applog)');
  {
    const b1 = Object.entries(db.data.bind || {}).find(([u, b]) => b && b.s && b.p === (db.data.pins || {})[b.s]);
    const [uid1, bd1] = b1, me1 = bd1.s, other = Object.keys(db.data.roster).find((x) => x !== me1 && db.data.roster[x].active !== false);
    const sc1 = db.client(uid1);
    await sc1.set('applog/mathrun/' + me1 + '/e5-1-03', { s: 3, p: true, b: 8341, bw: 1, w: '1-1/8=?', at: Date.now() });
    ok(db.data.applog && db.data.applog.mathrun[me1]['e5-1-03'].b === 8341, '학생 기기가 자기 단원 기록을 씀');
    ok(((await sc1.get('applog/mathrun/' + me1)) || {})['e5-1-03'], '학생은 자기 기록을 읽음');
    let w1 = false; await sc1.set('applog/mathrun/' + other + '/e5-1-03', { s: 1, at: 1 }).catch(() => { w1 = true; });
    let w2 = false; await sc1.set('applog/mathrun/' + me1 + '/e5-1-04', { s: 1 }).catch(() => { w2 = true; });
    let w3 = false; await sc1.set('applog/mathrun/' + me1 + '/e5-1-04', { s: { x: 1 }, at: 1 }).catch(() => { w3 = true; });
    let w4 = false; await sc1.get('applog/mathrun').catch(() => { w4 = true; });
    let w5 = false; await sc1.set('applog/Math/' + me1 + '/x', { s: 1, at: 1 }).catch(() => { w5 = true; });
    ok(w1 && w2 && w3 && w4 && w5, '남의 칸·at 없음·이상한 값·반 전체 읽기·이상한 앱 이름 → 모두 거절');
    ok(((await tw.T.FB.get('applog/mathrun')) || {})[me1], '교사는 반 전체 기록을 읽음');
    const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8')).rules.applog;
    ok(R && /hosts/.test(R['.read']) && /bind/.test(R.$app.$sid.$key['.write']) && /bind/.test(R.$app.$sid['.read']), '규칙: applog 는 교사 전부 · 학생은 자기 칸만');
    await tw.T.FB.set('applog', null); await tick(30);
  }

  // ㊱ 🗂️ 내 업무: 📥 업무 넣기(가짜 Gemini) → 이름·전화번호 가리기 → 미리보기(학생 일정은 꺼 둠) → 저장 → 홈 오늘 할 일·달력 보라색·끝냄·이미 있음·학생 못 읽음
  console.log('㊱ 내 업무(교사 할 일·일정)');
  {
    const PT = tw.PORTAL, d0 = today, dLate = PT.addDays(d0, -1), dSoon = PT.addDays(d0, 3);
    const nm = Object.values(db.data.roster).find((r) => r && r.name && r.name.length >= 2).name;
    await tw.T.save('tsecret/gemini', 'AIzaTESTKEY_0123456789abcdefghij'); await tick(40);
    let body = '', calls = 0;
    const AI = [{ kind: 'task', title: '교과 세특 입력', date: dLate, time: '16:30', what: '2학기 교과 세특', how: '업무관리 메신저', to: '교무부' },
      { kind: 'task', title: '방과후 수요조사 회신', date: dSoon, what: '수요조사서', how: '에듀파인 공문', to: '방과후 담당' },
      { kind: 'ev', title: '교직원 회의', date: d0, time: '15:00', place: '도서실' },
      { kind: 'stu', title: '겨울방학식', date: dSoon }];
    tw.fetch = async (url, opt) => { if (/catalog\.json/.test(url)) return { ok: false, json: async () => [] }; calls++; body = String(opt && opt.body || ''); return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items: AI }) }] } }] }) }; };
    tw.T.go('work'); await tick(80);
    ok(/내 업무/.test(tw.document.getElementById('p-work').textContent) && tw.document.querySelector('#p-work #wkImp'), '🗂️ 내 업무 화면 · 📥 업무 넣기 단추');
    const mk = tw.T.workMask(nm + ' 어머니 010-1234-5678 상담');
    ok(mk.text.indexOf(nm) < 0 && /○○/.test(mk.text) && /0\*\*-\*\*\*\*-\*\*\*\*/.test(mk.text) && mk.n === 2, '가리기: 학생 이름 → ○○ · 전화번호 가림');
    tw.T.workImport(); await tick(30);
    let md = tw.document.querySelector('.modal');
    fire(md.querySelector('#wiTa'), '[교무부] ' + nm + ' 관련 상담 기록 포함. 교과 세특 입력 마감, 회의 15시 도서실, 방학식 안내 010-9876-5432');
    md.querySelector('#wiAi').click(); await tick(300);
    ok(calls === 1 && body.indexOf(nm) < 0 && /○○/.test(body) && body.indexOf('9876-5432') < 0, 'AI 로 보낸 글에 학생 이름·전화번호가 없음');
    const its = md.querySelectorAll('.wk-it');
    ok(its.length === 4 && its[3].classList.contains('off') && !its[0].classList.contains('off'), '미리보기 4개 · 학생 일정은 기본으로 꺼 둠');
    const c3 = md.querySelector('.wk-it:nth-child(4) [data-f="on"]'); c3.checked = true; c3.dispatchEvent(new tw.Event('change')); await tick(20);
    md = tw.document.querySelector('.modal');
    ok(/고른 4개 저장/.test(md.querySelector('#wiSave').textContent), '학생 일정을 고르면 저장 4개');
    const evN0 = Object.keys((db.data.portal || {}).events || {}).length;
    md.querySelector('#wiSave').click(); await tick(200);
    const TK = db.data.tasks || {}, L = Object.values(TK);
    ok(L.length === 3 && L.some((t) => t.k === 'ev' && t.place === '도서실' && t.time === '15:00') && L.some((t) => t.k === 'task' && t.to === '교무부' && t.how === '업무관리 메신저' && t.date === dLate), '업무 3개 저장(제출처·방법·기한·장소)');
    ok(Object.keys(db.data.portal.events || {}).length === evN0 + 1 && Object.values(db.data.portal.events).some((e) => e.title === '겨울방학식'), '학생 일정은 학급 달력(portal/events)으로');
    const src = Object.values(db.data.tsrc || {})[0];
    ok(src && src.text.indexOf(nm) >= 0 && L.every((t) => t.src), '원문은 가리기 전 글로 선생님만 보는 곳(tsrc)에');
    let r1 = false, r2 = false, w1 = false;
    await db.client('stuUID1').get('tasks').catch(() => { r1 = true; });
    await db.client('stuUID1').get('tsrc').catch(() => { r2 = true; });
    await db.client('stuUID1').set('tasks/zz', { k: 'task', title: 'x', at: 1 }).catch(() => { w1 = true; });
    ok(r1 && r2 && w1, '학생은 업무·원문을 못 읽고 못 씀');
    const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8')).rules;
    ok(R.tasks && /hosts/.test(R.tasks['.read']) && /task\|ev/.test(R.tasks.$id['.validate']) && R.tsrc && /hosts/.test(R.tsrc['.read']), '규칙: tasks·tsrc 는 선생님만');
    tw.T.go('home'); await tick(100);
    const hw = tw.document.getElementById('hWork');
    ok(hw && /교과 세특 입력/.test(hw.textContent) && /교직원 회의/.test(hw.textContent) && /기한 지남 1/.test(hw.textContent) && /1일 지남/.test(hw.textContent), '🏠 홈 오늘 할 일: 기한 지남·오늘 일정·이번 주');
    const lateId = Object.keys(TK).find((k) => TK[k].title === '교과 세특 입력');
    ok(tw.T.menuGroups().find((g) => g.g === 'daily').items.find((x) => x.k === 'work').nb === 1, '메뉴 빨간 숫자 = 기한 지남 + 오늘까지');
    const cb = hw.querySelector('[data-wdone="' + lateId + '"]'); cb.checked = true; cb.dispatchEvent(new tw.Event('change')); await tick(150);
    ok(db.data.tasks[lateId].done > 0 && !/교과 세특 입력/.test(tw.document.getElementById('hWork').textContent), '홈에서 체크 → 끝낸 일(칸에서 빠짐)');
    tw.T.portalOpen('cal'); await tick(100);
    const tk = Array.from(tw.document.querySelectorAll('#p-portal .cal-cell em.tk')).map((e) => e.textContent).join('|');
    ok(/교직원 회의/.test(tk) && !/교과 세특/.test(tk), '📅 달력에 업무가 보라색(끝낸 일은 빠짐)');
    tw.T.workOpen(lateId); await tick(30);
    md = tw.document.querySelector('.modal');
    ok(/교무부/.test(md.textContent) && /업무관리 메신저/.test(md.textContent) && /제출처/.test(md.textContent), '자세히: 제출 내용·방법·제출처');
    const sd = md.querySelector('#wkSrc'); sd.open = true; sd.dispatchEvent(new tw.Event('toggle')); await tick(80);
    ok(sd.querySelector('pre').textContent.indexOf(nm) >= 0, '📄 원문 보기');
    md.querySelector('#wdD').click(); await tick(120);
    ok(!db.data.tasks[lateId].done, '↩️ 다시 할 일로');
    tw.T.workImport(); await tick(30);
    md = tw.document.querySelector('.modal'); fire(md.querySelector('#wiTa'), '같은 쪽지'); md.querySelector('#wiAi').click(); await tick(300);
    md = tw.document.querySelector('.modal');
    ok(md.querySelectorAll('.wk-it.off').length === 4 && /이미 있음/.test(md.textContent) && md.querySelector('#wiSave').disabled, '같은 쪽지를 또 넣으면 모두 이미 있음(꺼 둠)');
    click(tw, '.modal [data-close]'); await tick(20);
    tw.T.workEdit(null, 'ev'); await tick(20);
    md = tw.document.querySelector('.modal'); fire(md.querySelector('#we_title'), '학년 협의회'); md.querySelector('#weS').click(); await tick(80);
    ok(Object.keys(db.data.tasks).length === 3, '교사 일정은 날짜 없이 저장 안 됨');
    fire(md.querySelector('#we_date'), dSoon); md.querySelector('#weS').click(); await tick(120);
    ok(Object.values(db.data.tasks).some((t) => t.title === '학년 협의회' && t.k === 'ev' && t.date === dSoon), '＋ 직접 넣기(교사 일정)');
    tw.T.go('work'); await tick(60);
    tw.document.querySelector('#p-work #wkSeg [data-v="ev"]').click(); await tick(60);
    ok(/학년 협의회/.test(tw.document.getElementById('p-work').textContent) && /교직원 회의/.test(tw.document.getElementById('p-work').textContent), '🧑‍🏫 교사 일정 보기');
    tw.document.querySelector('#p-work #wkSeg [data-v="task"]').click(); await tick(40);
    tw.document.querySelectorAll('.modal-bg').forEach((m) => m.remove());
    await tw.T.FB.update('', { tasks: null, tsrc: null }); await tick(40);
    const ev2 = Object.entries(db.data.portal.events || {}).find(([k, e]) => e.title === '겨울방학식'); if (ev2) await tw.T.FB.set('portal/events/' + ev2[0], null);
    await tick(40);
  }

  // ㊲ 📅 할 일 기한 바로잡기: AI 가 기한을 비우거나·기간 시작 날·쪽지 보낸 날을 골라도 원문 줄에서 끝 날로
  console.log('㊲ 할 일 기한 바로잡기');
  {
    const line = '◁ [제출] 2026학년도 정보통신윤리교육 실적(2차) 제출 안내(수정) (12/8/박광호) 12/15(화)~12.23.(수) 교육행정데이터 통합관리시스템 제출';
    const want = tw.PORTAL.dueOf(line, today), st0 = tw.PORTAL.parseDate('12/15', today), sent = tw.PORTAL.parseDate('12/8', today);
    const AI2 = [{ kind: 'task', title: '정보통신윤리교육 실적(2차) 제출', date: '', how: '교육행정데이터 통합관리시스템', line },
      { kind: 'task', title: '정보통신윤리교육 실적 제출 B', date: st0, line },
      { kind: 'task', title: '정보통신윤리교육 실적 제출 C', date: sent, line },
      { kind: 'task', title: '정보통신윤리교육 실적(2차) 제출 안내', date: '' }];   // line 없음 → 제목 낱말로 원문 줄 찾기
    tw.fetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items: AI2 }) }] } }] }) });
    tw.T.workImport(); await tick(30);
    const md = tw.document.querySelector('.modal');
    fire(md.querySelector('#wiTa'), '쪽지함\n' + line + '\n다른 안내');
    md.querySelector('#wiAi').click(); await tick(300);
    const ds = [...md.querySelectorAll('.wk-it [data-f="date"]')].map((x) => x.value);
    ok(want && want.date === ds[0] && ds.every((x) => x === want.date), '기한 없음·시작 날·보낸 날·line 없음 → 모두 끝 날(' + (want && want.date) + ')  ' + ds.join(','));
    ok([...md.querySelectorAll('.wk-it [data-f="what"]')].some((x) => /부터 제출/.test(x.value)), '시작 날은 "○부터 제출"로 내용 칸에');
    md.querySelector('[data-close]').click(); await tick(30);
  }

  console.log('㊴ 메뉴 줄이기(첫 주 모드) · 백업 알림');
  {
    const keys = () => tw.T.menuGroups().reduce((a, g) => a.concat(g.items.map((x) => x.k)), []);
    await tw.T.FB.set('meta/tmenu', null); await tw.T.FB.set('meta/bkAt', null); await tick(60);
    ok(keys().includes('mani') && keys().includes('bank'), '처음엔 모든 메뉴');
    tw.T.go('home'); await tick(60);
    tw.T.dockOpen('todo'); await tick(40);
    const bk = tw.document.querySelector('.modal [data-bk]');
    ok(bk && /백업을 받은 적이 없어요/.test(bk.textContent), '🔔 알림 창: 백업한 적 없음 알림');
    bk.click(); await tick(200);
    const at = await tw.T.FB.get('meta/bkAt');
    ok(at > Date.now() - 60000, '홈에서 바로 백업 → 백업한 때 기록');
    tw.T.go('home'); await tick(60);
    tw.T.dockOpen('todo'); await tick(40);
    ok(!tw.document.querySelector('.modal [data-bk]'), '백업한 뒤엔 알림 없음'); tw.document.querySelector('.modal [data-close]').click(); await tick(30);
    await tw.T.FB.set('meta/bkAt', Date.now() - 20 * 86400000); await tick(60); tw.T.go('home'); await tick(60);
    tw.T.dockOpen('todo'); await tick(40);
    ok(/백업한 지 20일/.test((tw.document.querySelector('.modal [data-bk]') || {}).textContent || ''), '2주 넘으면 다시 알림'); tw.document.querySelector('.modal [data-close]').click(); await tick(30);
    await tw.T.FB.set('meta/bkAt', Date.now()); await tick(40);
    tw.T.go('settings'); await tick(80);
    click(tw, '#p-settings #tmFirst'); await tick(120);
    ok(keys().filter((k) => !/^x-/.test(k)).join() === 'boards,score,att,notice,roster,settings', '🌱 첫 주 모드: 여섯 메뉴만(다른 앱 바로가기는 그대로)  ' + keys().join());
    ok(!tw.T.menuGroups().some((g) => g.g === 'class') && !tw.document.querySelector('#gnav [data-g="class"]'), '빈 묶음(학급 운영)은 위 메뉴에서 사라짐');
    tw.T.portalOpen('mani'); await tick(60);
    ok(tw.T.page === 'portal', '숨긴 메뉴의 화면도 직접 열면 열림(길만 숨김)');
    tw.T.go('settings'); await tick(80);
    const cb = tw.document.querySelector('#p-settings [data-tm="bank"]'); cb.checked = true; cb.onchange(); await tick(100);
    ok(keys().includes('bank') && !keys().includes('mani'), '하나만 다시 켜기');
    ok(tw.document.querySelector('#p-settings [data-tm="boards"]').disabled && tw.document.querySelector('#p-settings [data-tm="settings"]').disabled, '체크보드·설정은 끌 수 없음');
    tw.T.go('settings'); await tick(60); click(tw, '#p-settings #tmAll'); await tick(120);
    ok(keys().includes('mani') && (await tw.T.FB.get('meta/tmenu')) == null, '모두 보이기');
  }

  console.log('㊵ 🎯 주간 목표 · 🫶 살펴볼 친구 · 📊 지난주 한눈에');
  {
    const PT = tw.PORTAL, day = tw.todayStr(), st = tw.T.students(), X = st[0], Y = st[1], Z = st[2];
    const wk = PT.mondayOf(day), lastWk = PT.addDays(wk, -7), den = (pr) => pr.then(() => false, () => true);
    // --- 학생: 목표 정하기 → 되돌아보기 (규칙: 내 것만·글 길이·되돌아보기 값) ---
    await tw.T.FB.update('', { ['pins/' + X.sid]: '2468', ['pinset/' + X.sid]: true, 'bind/stuG': { s: X.sid, p: '2468' }, ['pins/' + Y.sid]: '1357', ['pinset/' + Y.sid]: true, 'bind/stuG2': { s: Y.sid, p: '1357' }, ['portal/wgoal/' + X.sid]: null });
    const fg = db.client('stuG'), fg2 = db.client('stuG2');
    const pg = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/portal.js', 'js/s-portal.js', 'js/student.js'], fg);
    await tick(200);
    const dow = (PT.toDate(day).getDay() + 6) % 7;
    ok(dow > 2 || !!pg.document.querySelector('#view [data-goal="set"]'), '🏠 오늘: 월~수에 목표가 없으면 "목표 정하기"');
    click(pg, '.tab[data-t="me"]'); await tick(80);
    ok(pg.document.querySelector('#view .goal-card [data-goal="set"]'), '📒 내 기록 맨 위에 🎯 이번 주 목표 칸');
    pg.document.querySelector('#view .goal-card [data-goal="set"]').click(); await tick(40);
    pg.document.querySelector('.modal [data-idea]').click();
    const idea = pg.document.querySelector('.modal #glT').value;
    pg.document.querySelector('.modal #glOk').click(); await tick(120);
    ok(idea.length > 2 && (db.data.portal.wgoal[X.sid][wk] || {}).t === idea, '보기 단추로 고른 목표가 이번 주(월요일) 칸에 저장');
    ok(/되돌아보기/.test(pg.document.querySelector('#view .goal-card').textContent) && pg.document.querySelector('#view .goal-t').textContent === idea, '칸에 내 목표 + 되돌아보기 단추');
    pg.document.querySelector('#view .goal-card [data-goal="look"]').click(); await tick(40);
    pg.document.querySelector('.modal [data-res="half"]').click();
    pg.document.querySelector('.modal #glM').value = '사흘은 했어요';
    pg.document.querySelector('.modal #glSave').click(); await tick(120);
    const g = db.data.portal.wgoal[X.sid][wk];
    ok(g.done === 'half' && g.memo === '사흘은 했어요' && g.t === idea && /절반쯤/.test(pg.document.querySelector('#view .goal-card').textContent), '되돌아보기 저장(목표 글은 그대로)');
    ok(await den(fg2.get('portal/wgoal/' + X.sid)) && await den(fg2.set('portal/wgoal/' + X.sid + '/' + wk, { t: '남의 목표', at: 1 })), '규칙: 남의 목표는 못 읽고 못 씀');
    ok(await den(fg.set('portal/wgoal/' + X.sid + '/' + wk, { t: 'x', at: 1 })) && await den(fg.set('portal/wgoal/' + X.sid + '/' + wk, { t: '목표', at: 1, done: 'great' })) && await den(fg.set('portal/wgoal/' + X.sid + '/' + wk, { t: '목표', at: 1, mkl: 5 })) && await den(fg.set('portal/wgoal/' + X.sid + '/이번주', { t: '목표', at: 1 })), '규칙: 너무 짧은 글·없는 되돌아보기 값·다른 칸·날짜 아닌 주 거절');
    // --- 교사: 살펴볼 친구 ---
    const d3 = tw.T.insight.schoolDaysBefore(day, 3, db.data.meta || {});
    const up = { 'boards/insD': { title: '시험 우유', kind: 'hw', daily: true, order: 99, created: 1 }, 'boards/insM': { title: '시험 알림장', kind: 'memo', memo: '내용', date: d3[0], order: 98, created: 1 } };
    d3.forEach((d) => { up['att/' + d] = null; st.slice(1).forEach((s2) => { up['days/insD/' + d + '/' + s2.sid] = { d: true, at: 1, by: 's' }; }); Object.keys(db.data.boards).forEach((b) => { if (db.data.boards[b].daily) up['days/' + b + '/' + d + '/' + X.sid] = null; }); });
    Object.keys(db.data.boards).forEach((b) => { if (!db.data.boards[b].daily && d3.indexOf(db.data.boards[b].date) >= 0) up['checks/' + b + '/' + X.sid] = null; });
    up['quizTry/insM/' + Y.sid] = { n: 5, ans: { q1: 0 }, at: 1 };
    [0, 1, 2].forEach((i) => { up['mood/' + PT.addDays(day, -i) + '/' + Z.sid] = { c: i === 1 ? 'blue' : 'red', e: '속상함', i: 2, at: 1 }; });
    up['portal/wgoal/' + Y.sid + '/' + lastWk] = { t: '지난주 목표', at: 1, done: 'yes' };
    await tw.T.FB.update('', up); await tick(150);
    const sg = tw.T.insight.signals(), why = (s2) => ((sg.find((x) => x.s.sid === s2.sid) || {}).why || []).join(' | ');
    ok(/사흘/.test(why(X)), '사흘 연속 체크 없음 → 살펴볼 친구  ' + why(X));
    ok(/알림장 퀴즈.*5번/.test(why(Y)), '알림장 퀴즈 5번 도전 → 살펴볼 친구');
    ok(/감정 출석/.test(why(Z)), '감정 출석 세 번 연속 화남·슬픔 → 살펴볼 친구');
    const mk = (r) => { const u = {}; [0, 1, 2].forEach((i) => { u['mood/' + PT.addDays(day, -i) + '/' + Z.sid + '/r'] = r[i]; }); return u; };
    await tw.T.FB.update('', mk(['화요일이라 짜증', '졸려요', '친구랑 싸움'])); await tick(80);
    ok(!((tw.T.insight.signals().find((x) => x.s.sid === Z.sid) || {}).why || []).some((t) => /감정 출석/.test(t)), '세 번 연속이어도 요일·졸림이 두 번이면 살펴볼 친구에서 뺌');
    await tw.T.FB.set('att/' + d3[1] + '/' + X.sid, { t: 'abs', r: 'sick', at: 1 }); await tick(80);
    ok(!/사흘/.test(((tw.T.insight.signals().find((x) => x.s.sid === X.sid) || {}).why || []).join()), '그 사이 결석한 날이 있으면 "사흘 연속"으로 세지 않음');
    await tw.T.FB.set('att/' + d3[1] + '/' + X.sid, null); await tick(80);
    tw.T.go('home'); await tick(80);
    // 🔔 화면 옆 알림 단추(2026-12-18): 홈 아래 줄 대신 늘 떠 있는 단추 — 새 내용이면 불, 열어 보면 반투명
    tw.localStorage.removeItem('cc_dock_seen'); try { tw.store.set('dock_seen', null); } catch (e) {}
    tw.T.dockRender(); await tick(30);
    ok(!tw.document.querySelector('#p-home .h-alert:not(.bad)') && !tw.document.querySelector('#p-home [data-ins]'), '홈에는 처리할 일·살펴볼 친구 줄이 없음(알림 단추로 옮김)');
    // 🔔 종은 '처리할 일'만 — 새 일이면 불+숫자, 열어 보면 반투명·숫자 없음. 살펴보기는 🏫 학급 운영 → 🫶 우리 반 살펴보기
    let bell = tw.document.querySelector('#tdock [data-dk="todo"]');
    ok(bell && tw.document.querySelectorAll('#tdock .dk').length === 1 && bell.classList.contains('lit') && /\d+/.test(bell.querySelector('b').textContent), '종 하나: 새 처리할 일이 있으면 불과 숫자');
    bell.click(); await tick(40);
    bell = tw.document.querySelector('#tdock [data-dk="todo"]');
    ok(bell && bell.classList.contains('seen') && !bell.querySelector('b'), '열어 보면 반투명 · 숫자 없음');
    ok(tw.document.querySelector('.modal .h-alert') && !tw.document.querySelector('.modal [data-ins]'), '종 창에는 처리할 일만(살펴보기 없음)');
    tw.document.querySelector('.modal [data-close]').click(); await tick(30);
    ok(tw.T.menuGroups().find((g) => g.g === 'class').items.some((x) => x.k === 'ins'), '학급 운영 묶음에 🫶 우리 반 살펴보기 메뉴');
    tw.T.menuOpenItem('ins'); await tick(80);
    const care = tw.document.querySelector('#p-portal [data-ins="care"]');
    ok(care && /\d+명/.test(care.textContent) && care.textContent.indexOf(X.name) < 0 && care.textContent.indexOf(Y.name) < 0, '살펴보기 화면에는 몇 명인지만(이름 없음 — 교실 TV 대비)');
    care.click(); await tick(40);
    let md = tw.document.querySelector('.modal');
    ok(md && md.textContent.indexOf(X.name) >= 0 && /사흘/.test(md.textContent) && /사실/.test(md.textContent), '눌러야 이름·까닭이 창에');
    md.querySelector('[data-close]').click(); await tick(30);
    // --- 교사: 지난주 한눈에 ---
    const W = tw.T.insight.weekSummary(lastWk);
    ok(W.days.length >= 1 && W.goals.length === 1 && W.goals[0].s.sid === Y.sid && typeof W.mkl === 'number' && (W.rate == null || (W.rate >= 0 && W.rate <= 100)), '지난주 요약 계산(학교 간 날·목표·MKL·체크율)');
    const wkBtn = tw.document.querySelector('#p-portal [data-ins="week"]');
    ok(wkBtn && /지난주 한눈에/.test(wkBtn.textContent) && wkBtn.textContent.indexOf(Y.name) < 0, '살펴보기 화면: 지난주 한눈에(숫자만)');
    // 처리할 일이 하나도 없으면 종이 사라진다
    const alerts0 = tw.document.querySelector('#tdock').innerHTML;
    ok(alerts0.length > 0 && tw.document.body.classList.contains('has-dock'), '처리할 일이 있는 동안은 종이 떠 있음');
    wkBtn.click(); await tick(40);
    md = tw.document.querySelector('.modal');
    ok(md && /지난주 목표/.test(md.textContent) && /해냈어요/.test(md.textContent) && md.textContent.indexOf(Y.name) >= 0 && /알림장 퀴즈/.test(md.textContent), '창: 주간 목표(되돌아보기 포함)·알림장·출결·칭찬');
    md.querySelector('#wkPrev').click(); await tick(40);
    md = tw.document.querySelector('.modal');
    ok(md && md.querySelector('#wkNext'), '◀ 앞 주로 넘기기');
    md.querySelector('[data-close]').click(); await tick(30);
    ok(await den(fg.get('portal/wgoal')) && await den(fg.get('att')), '학생은 반 전체 목표·출결을 못 읽음(신호판 재료는 교사만)');
    // --- 📄 학생 한 장 요약 ---
    const now0 = Date.now(), dn = Math.floor((now0 + 9 * 3600000) / 86400000);
    await tw.T.FB.update('', { ['bank/ledger/' + Y.sid + '/rpA']: { app: 'writing', amt: 1, why: '🌱 오늘 마음', at: now0, day: day, dn: dn, ref: 'writing:mood:' + day }, ['bank/ledger/' + Y.sid + '/rpB']: { app: 'writing', amt: 2, why: '🌱 글 제출', at: now0, day: day, dn: dn, ref: 'writing:writing:' + day + '_diary' },
      ['bank/ledger/' + Y.sid + '/rpC']: { app: 'wonri', amt: 3, why: '원정 응용', at: now0, day: day, dn: dn, ref: 'wonri:u1:use' }, ['att/' + d3[2] + '/' + Y.sid]: { t: 'late', r: 'sick', at: 1 } });
    await tick(120);
    const RD = tw.T.insight.reportData(Y.sid), RH = tw.T.insight.reportHtml(Y.sid);
    ok(RD.att['질병지각'] === 1 && RD.act['✍️ 마음 기록'] === 1 && RD.act['✍️ 글 제출'] === 1 && RD.act['🧭 원정 응용 통과'] === 1 && RD.byApp.writing.sum === 3 && RD.goals.length === 1, '한 장 요약 계산: 출결·다른 앱 활동(장부)·앱별 MKL·주간 목표');
    ok(RH.indexOf(Y.name) >= 0 && /평가 문장은 넣지 않았어요/.test(RH) && /지난주 목표/.test(RH) && /알림장 확인 퀴즈/.test(RH) && /maeumwriting/.test(RH) && RH.indexOf(X.name) < 0, '한 장: 그 학생 것만 · 평가 문장 없음 안내 · 다른 앱 링크');
    tw.T.go('roster'); await tick(80);
    click(tw, '#p-roster #rpPick'); await tick(40);
    ok(tw.document.querySelectorAll('.modal [data-rp]').length === tw.T.students().length, '명단 → 📄 학생 한 장 요약 → 학생 고르기');
    let wrote = ''; const open0 = tw.open; tw.open = () => ({ document: { write(x) { wrote += x; }, close() {} } });
    tw.document.querySelector('.modal [data-rp="' + Y.sid + '"]').click(); await tick(60);
    ok(wrote.indexOf(Y.name) >= 0 && /인쇄 · PDF로 저장/.test(wrote), '고르면 새 창에 한 장(인쇄 단추)');
    if (process.env.DUMP) require('fs').writeFileSync(require('path').join(process.env.DUMP, 'tp-report.html'), wrote);
    tw.open = () => null;
    tw.document.querySelector('.modal [data-rp="' + Y.sid + '"]').click(); await tick(60);
    ok([...tw.document.querySelectorAll('.modal .rp h1')].some((h) => h.textContent.indexOf(Y.name) >= 0), '팝업이 막힌 곳에서는 창 안에 보여 줌');
    tw.open = open0;
    tw.document.querySelectorAll('.modal-bg').forEach((x) => x.remove());
    // --- 학생 🏠 오늘: 다른 앱에서 오늘 한 일(내 장부로) ---
    await tw.T.FB.update('', { ['bank/ledger/' + X.sid + '/oaA']: { app: 'writing', amt: 1, why: '🌱 오늘 마음', at: now0, day: day, dn: dn, ref: 'writing:mood:' + day }, ['bank/ledger/' + X.sid + '/oaB']: { app: 'writing', amt: 1, why: '🌱 어휘', at: now0 - 86400000 * 3, day: PT.addDays(day, -3), dn: dn - 3, ref: 'writing:vocab:' + PT.addDays(day, -3) } });
    await tick(150); click(pg, '.tab[data-t="home"]'); await tick(100);
    const oa = pg.document.querySelector('#view .oa');
    ok(oa && oa.querySelectorAll('.oa-chips i.on').length === 1 && /오늘 마음 ✓/.test(oa.textContent) && /하러 가기/.test(oa.textContent) && /maeumwriting/.test(oa.getAttribute('href')), '🚀 다른 앱에서 오늘: 마음 ✓ · 나머지는 하러 가기(어제 한 것은 오늘로 안 침)');
    await tw.T.FB.update('', { 'boards/insD': null, 'boards/insM': null, 'days/insD': null, 'quizTry/insM': null });
  }

  console.log('㊶ 🖼️ 작품 전시판 · ❤️ 하트 · 💬 댓글');
  {
    const st = tw.T.students(), X = st[0], Y = st[1], Z = st[2], den = (pr) => pr.then(() => false, () => true);
    const TH = 'data:image/jpeg;base64,' + 'A'.repeat(200);
    await tw.T.FB.update('', { 'boards/galB': { title: '풍속화 그리기', kind: 'hw', proof: 'opt', date: tw.todayStr(), order: -5, created: 1 },
      ['pins/' + X.sid]: '2468', ['pinset/' + X.sid]: true, 'bind/stuGa': { s: X.sid, p: '2468' }, ['pins/' + Y.sid]: '1357', ['pinset/' + Y.sid]: true, 'bind/stuGb': { s: Y.sid, p: '1357' },
      ['proofs/galB/' + X.sid]: { at: 5, img: true, n: 2 }, ['proofImg/galB/' + X.sid]: { p1: TH, p2: TH }, ['proofs/galB/' + Y.sid]: { at: 6, img: true, n: 1 }, ['proofImg/galB/' + Y.sid]: { p1: TH } });
    const fa = db.client('stuGa'), fb3 = db.client('stuGb');
    // 학생이 낸 작은 사진(자기 것만) — 다른 학생 칸에는 못 씀
    ok(!(await den(fa.set('proofThumb/galB/' + X.sid, { at: 5, p1: TH, p2: TH }))), '학생: 내 작품 작은 사진 쓰기');
    ok(await den(fa.set('proofThumb/galB/' + Y.sid, { at: 5, p1: TH })), '남의 작은 사진은 거절');
    ok(await den(fa.set('proofThumb/galB/' + X.sid, { at: 5, p1: 'data:image/jpeg;' + 'A'.repeat(61000) })), '너무 큰 작은 사진은 거절');
    await tw.T.FB.set('proofThumb/galB/' + Y.sid, { at: 6, p1: TH });
    // 공개 전: 학생은 전시판·하트·댓글 못 함
    ok(await den(fb3.get('proofThumb/galB')), '공개 전: 학생은 전시판을 못 읽음');
    ok(await den(fb3.set('gheart/galB/' + X.sid + '/' + Y.sid, true)), '공개 전: 하트 거절');
    // 선생님 전시판
    tw.T.go('boards'); await tick(80); click(tw, '.tab[data-b="galB"]'); await tick(120);
    ok(tw.document.querySelector('#p-boards #galAll'), '선생님 보드 머리에 🖼️ 작품 전시판 단추');
    click(tw, '#p-boards #galAll'); await tick(150);
    const G = tw.document.getElementById('gal'), cards = () => [...tw.document.querySelectorAll('#gal .g-card')];
    ok(G && cards().length === 2 && cards()[0].textContent.indexOf(X.name) >= 0 && /의 작품/.test(cards()[0].textContent) && cards()[0].querySelectorAll('img').length === 2, '전시판: 낸 학생마다 "○○의 작품" 카드 + 사진(번호순)');
    // 새로 내면 저절로 붙음
    await tw.T.FB.update('', { ['proofs/galB/' + Z.sid]: { at: 7, img: true, n: 1 }, ['proofThumb/galB/' + Z.sid]: { at: 7, p1: TH } }); await tick(80);
    ok(cards().length === 3 && cards()[2].textContent.indexOf(Z.name) >= 0, '새 작품이 들어오면 카드가 저절로 붙음');
    tw.document.getElementById('gPub').click(); await tick(80);
    ok(db.data.boards.galB.gal === true && /공개 중/.test(tw.document.getElementById('gPub').textContent), '[학생에게 공개하기] → 공개 중');
    // 선생님 카드 옮기기 = galpos, 학생은 못 씀
    await tw.T.FB.set('galpos/galB/' + X.sid, '900,40'); await tick(60);
    ok(cards()[0].style.left === '900px', '카드 자리(galpos)를 따라 그림');
    ok(await den(fa.set('galpos/galB/' + X.sid, '1,1')), '학생은 카드 자리를 못 바꿈');
    // 학생 화면
    const sw = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/gallery.js', 'js/student.js'], fb3); await tick(250);
    click(sw, '.tab[data-t="galB"]'); await tick(100);
    ok(sw.document.getElementById('galBtn'), '학생 보드: 🖼️ 친구 작품 보기 단추(공개 중일 때)');
    sw.document.getElementById('galBtn').click(); await tick(150);
    const scard = (sid) => sw.document.querySelector('#gal .g-card[data-s="' + sid + '"]');
    ok(scard(X.sid) && scard(Y.sid) && scard(Z.sid), '학생도 반 친구 작품을 모두 봄');
    scard(X.sid).querySelector('.g-h').click(); await tick(80);
    ok(db.data.gheart.galB[X.sid][Y.sid] === true && scard(X.sid).querySelector('.g-h i').textContent === '1' && scard(X.sid).querySelector('.g-h').classList.contains('on'), '❤️ 누르면 하트 1 (내가 누른 것 표시)');
    scard(X.sid).querySelector('.g-h').click(); await tick(80);
    ok(!((db.data.gheart || {}).galB || {})[X.sid], '❤️ 다시 누르면 취소');
    scard(X.sid).querySelector('.g-h').click(); await tick(60);
    ok(scard(Y.sid).querySelector('.g-h').disabled && await den(fb3.set('gheart/galB/' + Y.sid + '/' + Y.sid, true)), '내 작품에는 하트 못 누름(화면·규칙)');
    ok(await den(fb3.set('gheart/galB/' + X.sid + '/' + Z.sid, true)), '남의 이름으로 하트 거절');
    // 댓글
    scard(X.sid).querySelector('.g-c').click(); await tick(80);
    sw.document.getElementById('gpIn').value = '갓 쓴 선비 셀카 재밌어요!'; sw.document.getElementById('gpSend').click(); await tick(100);
    const cs = (db.data.gcmt || {}).galB && db.data.gcmt.galB[X.sid], cid = cs && Object.keys(cs)[0];
    ok(cid && cs[cid].s === Y.sid && /셀카/.test(sw.document.getElementById('gpCl').textContent) && scard(X.sid).querySelector('.g-c i').textContent === '1', '💬 댓글 남기기 → 창·카드 수에 보임');
    ok(/고치거나 지울 수 없어요/.test(sw.document.querySelector('#gal .g-pop').textContent), '학생 댓글 창에 "고치거나 지울 수 없고 선생님도 봐요" 안내');
    ok(await den(fb3.set('gcmt/galB/' + X.sid + '/' + cid + '/t', '바꿈')) && await den(fb3.set('gcmt/galB/' + X.sid + '/' + cid, null)), '댓글 고치기·지우기 거절');
    ok(await den(fb3.set('gcmt/galB/' + X.sid + '/zz1234', { s: Z.sid, t: '남인 척', at: Date.now() })) && await den(fb3.set('gcmt/galB/' + X.sid + '/zz1235', { s: Y.sid, t: 'x'.repeat(101), at: Date.now() })) && await den(fb3.set('gcmt/galB/' + X.sid + '/zz1236', { s: Y.sid, t: '가림', at: Date.now(), hid: true })), '남인 척·100자 넘음·가림 표시 댓글 거절');
    // 선생님: 누가 하트 눌렀는지·댓글 가리기
    // 🍎 선생님 하트(2026-12-18): 카드 하트를 누르면 선생님 이름(t)으로, 학생 화면 카드에 '🍎 선생님 ❤️'
    tw.document.querySelector('#gal .g-card[data-s="' + X.sid + '"] .g-h').click(); await tick(80);
    ok(db.data.gheart.galB[X.sid].t === true && tw.document.querySelector('#gal .g-card[data-s="' + X.sid + '"] .g-h').classList.contains('on'), '선생님도 카드 하트를 누를 수 있음(gheart/…/t)');
    ok(scard(X.sid).classList.contains('t-heart'), '학생 전시판 카드에 🍎 선생님 하트 표시');
    tw.document.querySelector('#gal .g-card[data-s="' + X.sid + '"] .g-h').click(); await tick(80);
    ok(!((db.data.gheart.galB || {})[X.sid] || {}).t && !scard(X.sid).classList.contains('t-heart'), '선생님 하트 다시 누르면 취소');
    tw.document.querySelector('#gal .g-card[data-s="' + X.sid + '"] .g-big').click(); await tick(80);
    ok(tw.document.getElementById('gpHeart').textContent.indexOf(Y.name) >= 0, '선생님은 하트 누른 학생 이름을 봄');
    tw.document.querySelector('#gal [data-hide="' + cid + '"]').click(); await tick(100);
    ok(db.data.gcmt.galB[X.sid][cid].hid === true && /선생님이 가린 댓글/.test(sw.document.getElementById('gpCl').textContent), '선생님 [가리기] → 학생에게 "선생님이 가린 댓글이에요"');
    sw.document.getElementById('gpIn').value = '저도 그려 볼래요'; sw.document.getElementById('gpSend').click(); await tick(80);
    tw.document.querySelector('#gal .g-pop .g-close').click();
    // 공개 끄면 학생은 다시 못 봄 · 원본 사진도
    ok(!(await den(fb3.get('proofImg/galB/' + X.sid))), '공개 중: 친구 원본 사진(크게 보기)도 읽힘');
    tw.document.getElementById('gPub').click(); await tick(80);
    ok(db.data.boards.galB.gal == null && await den(fb3.get('proofThumb/galB')) && await den(fb3.get('proofImg/galB/' + X.sid)) && await den(fb3.set('gheart/galB/' + Z.sid + '/' + Y.sid, true)), '공개 끄면 학생은 전시판·원본·하트 모두 거절');
    tw.document.getElementById('gX').click(); await tick(40);
    ok(!tw.document.getElementById('gal'), '[닫기]로 전시판 닫힘');
    // 보드 지우기 → 전시판 기록도 함께
    tw.T.openBoard('galB'); await tick(80);
    click(tw, '#p-boards #del'); await confirmAsk(tw); await tick(120);
    ok(!db.data.boards.galB && !(db.data.proofThumb || {}).galB && !(db.data.gheart || {}).galB && !(db.data.gcmt || {}).galB && !(db.data.galpos || {}).galB, '보드를 지우면 작은 사진·하트·댓글·자리도 함께 지움');
  }

  console.log('㊷ 🛠 전시판 고치기(선생님) · 학생 증빙 지우기');
  {
    const st = tw.T.students(), X = st[0], Y = st[1], den = (pr) => pr.then(() => false, () => true);
    const A = 'data:image/jpeg;base64,' + 'A'.repeat(300), B = 'data:image/jpeg;base64,' + 'B'.repeat(300), C = 'data:image/jpeg;base64,' + 'C'.repeat(300);
    await tw.T.FB.update('', { 'boards/galE': { title: '전시 고치기', kind: 'hw', proof: 'req', date: tw.todayStr(), order: -6, created: 1, gal: true },
      ['pins/' + X.sid]: '2468', ['pinset/' + X.sid]: true, 'bind/stuEa': { s: X.sid, p: '2468' }, ['pins/' + Y.sid]: '1357', ['pinset/' + Y.sid]: true, 'bind/stuEb': { s: Y.sid, p: '1357' },
      ['proofs/galE/' + X.sid]: { at: 5, img: true, n: 3 }, ['proofImg/galE/' + X.sid]: { p1: A, p2: B, p3: C }, ['proofThumb/galE/' + X.sid]: { at: 5, p1: A, p2: B, p3: C },
      ['proofs/galE/' + Y.sid]: { at: 6, img: true, n: 1 }, ['proofImg/galE/' + Y.sid]: { p1: A }, ['proofThumb/galE/' + Y.sid]: { at: 6, p1: A }, ['checks/galE/' + Y.sid]: { d: true, at: 6, by: 's' } });
    tw.T.openGallery('galE'); await tick(150);
    const card = (sid) => tw.document.querySelector('#gal .g-card[data-s="' + sid + '"]');
    card(X.sid).querySelector('.g-big').click(); await tick(120);
    ok(tw.document.querySelectorAll('#gal [data-ix]').length === 3 && tw.document.getElementById('gpDel') && tw.document.getElementById('gpHide'), '선생님 크게 보기: 사진마다 ✕ · 숨기기 · 작품 지우기');
    tw.document.querySelector('#gal [data-ix="1"]').click(); await confirmAsk(tw); await tick(120);
    const pi = db.data.proofImg.galE[X.sid], th = db.data.proofThumb.galE[X.sid];
    ok(pi.p1 === A && pi.p2 === C && !pi.p3 && db.data.proofs.galE[X.sid].n === 2 && th.p2 === C && !th.p3 && th.at === db.data.proofs.galE[X.sid].at, '✕ 로 가운데 사진 빼기 → 원본·작은 사진·사진 수가 함께 바뀜');
    ok(card(X.sid).querySelectorAll('img').length === 2, '카드도 바로 바뀜');
    tw.document.getElementById('gpHide').click(); await tick(80);
    ok(db.data.galhide.galE[X.sid] === true && card(X.sid).classList.contains('hid'), '🙈 숨기기 → 선생님 카드는 흐리게 남음');
    const sw = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/gallery.js', 'js/student.js'], db.client('stuEb')); await tick(250);
    click(sw, '.tab[data-t="galE"]'); await tick(100); sw.document.getElementById('galBtn').click(); await tick(150);
    ok(!sw.document.querySelector('#gal .g-card[data-s="' + X.sid + '"]') && sw.document.querySelector('#gal .g-card[data-s="' + Y.sid + '"]'), '학생 전시판에는 숨긴 작품이 안 보임');
    ok(await den(db.client('stuEb').set('galhide/galE/' + Y.sid, true)), '학생은 숨기기 못 함');
    tw.document.getElementById('gpHide').click(); await tick(100);
    ok(!((db.data.galhide || {}).galE || {})[X.sid] && sw.document.querySelector('#gal .g-card[data-s="' + X.sid + '"]'), '👀 다시 보이기 → 학생 전시판에 다시 나타남');
    await tw.T.FB.set('gheart/galE/' + X.sid + '/' + Y.sid, true); await tw.T.FB.set('gcmt/galE/' + X.sid + '/cx1234', { s: Y.sid, t: '좋아요', at: 1 });
    tw.document.getElementById('gpDel').click(); await confirmAsk(tw); await tick(120);
    ok(!((db.data.proofs || {}).galE || {})[X.sid] && !((db.data.proofImg || {}).galE || {})[X.sid] && !((db.data.proofThumb || {}).galE || {})[X.sid] && !((db.data.gheart || {}).galE || {})[X.sid] && !((db.data.gcmt || {}).galE || {})[X.sid] && !card(X.sid) && !tw.document.querySelector('#gal .g-pop'), '🗑 작품 지우기 → 증빙·사진·하트·댓글 함께 지우고 카드·창 사라짐');
    tw.document.getElementById('gX').click(); sw.document.getElementById('gX').click(); await tick(40);
    // 학생: 잘못 올린 사진 → ✕ 로 다 빼고 저장 = 지우기 (사진 필수 보드면 체크도 풀림)
    click(sw, '.tab[data-t="galE"]'); await tick(100);
    sw.document.getElementById('pfBtn').click(); await tick(120);
    ok(sw.document.getElementById('pfDel'), '학생 증빙 고치기 창에 🗑 증빙 지우기 단추');
    sw.document.querySelectorAll('.pf-x').forEach((x) => x.click()); await tick(40);
    sw.document.getElementById('pfOk').click(); await confirmAsk(sw); await tick(150);
    ok(!((db.data.proofs || {}).galE || {})[Y.sid] && !((db.data.proofImg || {}).galE || {})[Y.sid] && !((db.data.proofThumb || {}).galE || {})[Y.sid] && ((db.data.checks.galE || {})[Y.sid] || {}).d === false, '사진을 다 빼고 저장 → 증빙 지워지고(작은 사진도) 사진 필수 보드 체크는 풀림');
    ok(!sw.document.querySelector('.modal-bg') && /올리기/.test(sw.document.getElementById('pfBtn').textContent), '창이 닫히고 다시 올리기 단추');
    await tw.T.FB.update('', { ['proofs/galE/' + Y.sid]: { at: 9, memo: '메모만' } }); await tick(100);
    sw.document.getElementById('pfBtn').click(); await tick(80);
    sw.document.getElementById('pfDel').click(); await confirmAsk(sw); await tick(150);
    ok(!((db.data.proofs || {}).galE || {})[Y.sid], '[🗑 증빙 지우기] 단추로도 지움');
    await tw.T.FB.update('', { 'boards/galE': null, 'proofs/galE': null, 'checks/galE': null });
  }

  // ㊸ ⚔️ 골든벨 대결 신청 알림(체크보드 학생 화면): 규칙 · 알림 창 · 받기(골든벨 새 창) · 다음에 · 시간 지남 · 바로가기 끄면 안 뜸
  console.log('㊸ 골든벨 대결 신청 알림');
  {
    const st = tw.T.students(), X = st[0], Y = st[1], Z = st[2], den = (pr) => pr.then(() => false, () => true);
    await tw.T.FB.update('', { ['pins/' + X.sid]: '2468', ['pinset/' + X.sid]: true, 'bind/stuDa': { s: X.sid, p: '2468' }, ['pins/' + Y.sid]: '1357', ['pinset/' + Y.sid]: true, 'bind/stuDb': { s: Y.sid, p: '1357' },
      ['pins/' + Z.sid]: '9753', ['pinset/' + Z.sid]: true, 'bind/stuDc': { s: Z.sid, p: '9753' }, duelcall: null, 'meta/hub/bell': null });
    const ca = db.client('stuDa'), cb = db.client('stuDb'), cz = db.client('stuDc');
    const call = (o) => Object.assign({ from: X.sid, n: X.name, code: '4821', at: db.now, w: 2, l: 1, d: 0, p: 7, rg: '사회 1-1 외 2개' }, o || {});
    ok(!(await den(ca.set('duelcall/' + Y.sid, call()))) && db.data.duelcall[Y.sid].code === '4821', '보낸 학생이 친구에게 대결 신청을 씀');
    ok(await den(ca.set('duelcall/' + X.sid, call())), '나에게는 못 보냄');
    ok(await den(cz.set('duelcall/' + Y.sid, call({ from: Z.sid }))), '아직 답하지 않은 남의 신청은 덮어쓰지 못함');
    ok(await den(cz.set('duelcall/' + X.sid, call({ from: Y.sid }))), '남인 척(from) 보내기 거절');
    ok(await den(ca.set('duelcall/' + Y.sid, call({ code: '12a4' }))), '이상한 방 코드 거절');
    ok(await den(cz.get('duelcall/' + Y.sid)) && !(await den(ca.get('duelcall/' + Y.sid))) && !(await den(cb.get('duelcall/' + Y.sid))), '읽기: 받는 학생·보낸 학생만');
    ok(await den(cb.set('duelcall/' + Y.sid + '/from', Z.sid)), '받는 학생은 보낸 사람을 못 바꿈');
    ok(await den(db.client('nobody').set('duelcall/' + Y.sid, null)), '로그인 안 한 기기는 못 지움');
    const sw = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/s-duel.js', 'js/student.js'], cb); await tick(250);
    let opened = ''; sw.open = (u) => { opened = u; return {}; };
    const pop = () => sw.document.getElementById('duelPop');
    ok(pop() && new RegExp(X.name).test(pop().textContent) && /2승 1패/.test(pop().textContent) && /7점/.test(pop().textContent) && /사회 1-1 외 2개/.test(pop().textContent), '체크보드 학생 화면에 알림 창(친구 이름·전적·점수·문제 범위)');
    sw.document.getElementById('duelOk').click(); await tick(80);
    ok(/\/goldenbell\/practice\.html\?duel=4821$/.test(opened), '[받기] → 골든벨 혼자 연습이 새 창으로 (방 코드 함께)');
    ok(db.data.duelcall[Y.sid].st === 'ok' && !pop(), '받기 답(ok)이 적히고 창이 닫힘');
    ok(!(await den(ca.set('duelcall/' + Y.sid, call({ code: '5555', at: db.now })))), '답한 신청에는 새로 보낼 수 있음');
    await tick(80);
    ok(pop() && /5555|대결/.test(pop().textContent), '새 신청이 오면 다시 알림');
    sw.document.getElementById('duelNo').click(); await tick(80);
    ok(db.data.duelcall[Y.sid].st === 'no' && !pop(), '[다음에] → no');
    ok(!(await den(cb.set('duelcall/' + Y.sid, null))) && !(db.data.duelcall || {})[Y.sid], '받는 학생은 자기 칸을 지울 수 있음');
    await ca.set('duelcall/' + Y.sid, call({ code: '6666', at: db.now - 40000 })); await tick(80);
    ok(!pop(), '시간(30초)이 지난 신청은 알림을 띄우지 않음');
    ok(!(await den(ca.set('duelcall/' + Y.sid, null))), '보낸 학생은 자기 신청을 취소할 수 있음');
    await tw.T.FB.set('meta/hub/bell', false); await tick(80);
    await ca.set('duelcall/' + Y.sid, call({ code: '7777', at: db.now })); await tick(80);
    ok(!pop(), '선생님이 골든벨 바로가기를 끄면 알림도 안 뜸');
    await tw.T.FB.update('', { duelcall: null }); await tick(40);
    const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8')).rules.duelcall;
    ok(R && /bind/.test(R.$to['.write']) && /from/.test(R.$to['.read']) && /ok\|no\|busy/.test(R.$to['.validate']), '규칙 파일: duelcall');
  }

  // ㊻ 📨 텔레그램 알림 설정 — 설정 카드·항목 켜고 끄기·시각 다듬기·주소 검사·시험 알림·학생은 못 읽음 (보내는 일은 gas/notify.gs — tools/test.js 가 시험)
  console.log('㊻ 텔레그램 알림 설정');
  {
    const d = tw.document, q = (sel) => d.querySelector('#p-settings ' + sel);
    tw.T.go('settings'); await tick(120);
    ok(q('#tgUrl') && d.querySelectorAll('#p-settings [data-tg]').length === 7 && q('#tgTest').disabled && q('#tgNow').disabled, '설정에 📨 텔레그램 알림 카드(항목 7개), 주소가 없으면 시험 단추는 잠김');
    ok(Array.from(d.querySelectorAll('#p-settings [data-tg]')).every((c) => c.checked) && q('#tgAm').value === '08:10' && q('#tgMode').value === 'now', '처음에는 모두 켜짐 · 아침 08:10 · 바로');
    q('#tgUrl').value = 'https://example.com/hook'; q('#tgUrlOk').click(); await tick(80);
    ok(!((db.data.tsecret || {}).tg || {}).gas, '구글 앱스 스크립트 주소가 아니면 저장하지 않음');
    const GAS = 'https://script.google.com/macros/s/AKfycb_TEST-123/exec';
    q('#tgUrl').value = GAS; q('#tgUrlOk').click(); await tick(120);
    ok(db.data.tsecret.tg.gas === GAS && !q('#tgTest').disabled, '주소 저장 → 시험 단추 열림');
    q('[data-tg="box"]').click(); await tick(80);
    q('[data-tg="dual"]').click(); await tick(80);
    ok(db.data.tsecret.tg.on.box === false && db.data.tsecret.tg.on.dual === false && db.data.tsecret.tg.gas === GAS, '끈 항목만 false 로 저장(주소는 그대로)');
    q('[data-tg="box"]').click(); await tick(80);
    ok(!('box' in db.data.tsecret.tg.on) && db.data.tsecret.tg.on.dual === false, '다시 켜면 그 칸만 지움');
    tw.T.go('home'); await tick(60); tw.T.go('settings'); await tick(120);
    ok(q('[data-tg="box"]').checked && !q('[data-tg="dual"]').checked && q('#tgUrl').value === GAS, '다른 메뉴에 다녀와도 그대로 보임');
    const hid0 = q('#tgTimes').hidden; q('#tgMode').value = 'times'; q('#tgMode').onchange();
    ok(hid0 && !q('#tgTimes').hidden, "모아서 받을 시각 칸은 '정한 시각에만'을 골랐을 때만 보임");
    q('#tgTimes').value = '12:40, 9:40 15:00,9:40'; q('#tgAm').value = '08:00'; q('#tgOk').click(); await tick(120);
    ok(db.data.tsecret.tg.times === '09:40,12:40,15:00' && db.data.tsecret.tg.mode === 'times' && db.data.tsecret.tg.am === '08:00' && db.data.tsecret.tg.pm === '14:40' && db.data.tsecret.tg.gas === GAS, '시각 저장: 두 자리로 맞추고·차례대로·겹친 것 빼고 (주소·항목은 그대로)');
    q('#tgTimes').value = '10시 반'; q('#tgOk').click(); await tick(80);
    ok(db.data.tsecret.tg.times === '09:40,12:40,15:00', '시각이 아닌 글은 저장하지 않음');
    q('#tgTimes').value = ''; q('#tgOk').click(); await tick(80);
    ok(db.data.tsecret.tg.times === '09:40,12:40,15:00', "'정한 시각에만'인데 시각이 비면 저장하지 않음");
    q('#tgAm').value = '13:00'; q('#tgTimes').value = '10:30'; q('#tgOk').click(); await tick(80);
    ok(db.data.tsecret.tg.am === '08:00', '아침 요약은 12시 전만');
    const sent = []; tw.fetch = async (u, o) => { sent.push([u, o && o.mode, o && o.body]); return {}; };
    q('#tgTest').click(); await tick(60); q('#tgNow').click(); await tick(60);
    ok(sent.length === 2 && sent[0][0] === GAS && sent[0][1] === 'no-cors' && JSON.parse(sent[0][2]).ev === 'test' && JSON.parse(sent[1][2]).ev === 'now', '[시험 알림]·[지금 요약] → 중계기 주소로 ev 만 보냄(학생 정보 없음)');
    let no1 = false, no2 = false;
    await db.client('stuUID1').get('tsecret/tg').catch(() => { no1 = true; });
    await db.client('stuUID1').set('tsecret/tg/gas', 'https://script.google.com/macros/s/EVIL/exec').catch(() => { no2 = true; });
    ok(no1 && no2 && db.data.tsecret.tg.gas === GAS, '학생은 알림 설정을 읽지도 고치지도 못함');
    ok(fs.existsSync(path.join(ROOT, 'gas', 'notify.gs')), '중계기 파일 gas/notify.gs 가 있음([📋 중계기 코드 복사]가 읽는 파일)');
    if (process.env.DUMP) fs.writeFileSync(path.join(process.env.DUMP, 'tp-tg.html'), '<!doctype html>' + d.documentElement.outerHTML);
    await tw.T.FB.set('tsecret/tg', null); tw.T.tgCfg = undefined; await tick(40);
  }

  // ㊼ ✨ 알림장 초안 만들기(가짜 Gemini): 지난 알림장을 예시로 보내고, 재료(다음 등교일·시간표·일정·열린 보드·이어 갈 안내)를 넣어 내용 칸을 채운다
  console.log('㊼ 알림장 초안 만들기');
  {
    const A = tw.T.ai, today = YMD(0), nm1 = db.data.roster.s01.name;
    // 계산: 금요일 → 다음 주 월요일 / 평일 → 내일 (2026-12-11 금, 12-14 월 — 공휴일 아님)
    const fr = A.memoFacts('2026-12-11', { meta: {}, portal: {}, boards: {} }), mo = A.memoFacts('2026-12-14', { meta: { off: '2026-12-15 재량휴업일' }, portal: {}, boards: {} });
    ok(fr.next === '2026-12-14' && fr.word === '다음 주 월요일' && fr.nextLabel === '다음 주 월요일(12.14. 월)', '금요일 알림장: 다음 등교일 = 다음 주 월요일');
    ok(mo.next === '2026-12-16' && mo.word === '수요일' && /12\.15\.\(화\) 쉬는 날 — 재량휴업일/.test(mo.cal.join('|')), '선생님이 정한 쉬는 날은 건너뛰고 달력에 까닭을 적음');
    const OLD = '#알림장\n' + MD(-1) + ' 월요일\n📌 우리 반 4원칙\n남에게 피해 주지 않기 🤝\n손들고 말하기 ✋\n\n1️⃣ 내일(12.29. 화) 수업 및 주요 안내 📋\n▬ 내일 시간표 : 실과, 영어, 국어, 수학, 사회\n▬ 🌟 [고정 안내] 독감 유행 주의 : 마스크를 착용하고 아프면 진료 받기. 😷\n▬ 줄넘기 대회 예고 : ' + nm1 + ' 친구가 사회를 봅니다.\n\n2️⃣ 학교폭력 예방 교육 : [연말 마무리 연계] 고마움 전하기 🙅‍♂️\n▬ 남에게 피해 주지 않기.\n▬ 먼저 화해하기.\n▬ 감사 인사 나누기. ✨\n\n3️⃣ 안전 교육 : [빙판길 안전] 보행 주의 ⚠️\n▬ 손 씻기.\n▬ 천천히 걷기.\n▬ 좌우 살피기.\n\n4️⃣\n▬\n▬';
    const pp = A.memoParts(OLD);
    ok(pp.carry.length === 2 && pp.carry[0].fixed && pp.carry[0].t === '[고정 안내] 독감 유행 주의' && !pp.carry[1].fixed && pp.topics.length === 2 && /고마움 전하기/.test(pp.topics[0]), '지난 알림장 뜯어 보기: 이어 갈 안내(시간표 줄 빼고)·고정 안내·다룬 주제(빈 번호 칸은 빼고)');
    const f0 = A.memoFacts(today);
    await tw.T.FB.update('', { 'boards/genOld': { title: MD(-1) + ' 알림장', kind: 'memo', memo: OLD, date: YMD(-1), month: YMD(-1).slice(0, 7), created: 5, order: 900, archived: true },
      'boards/genHw': { title: '독서록 내기', kind: 'hw', emoji: '📘', done: '✅', daily: false, proof: 'none', type: '', date: f0.next, month: f0.next.slice(0, 7), created: 6, order: -901 },
      'boards/genToday': { title: '오늘까지 과제', kind: 'hw', daily: false, date: today, month: today.slice(0, 7), created: 8, order: -902 },
      'boards/genShut': { title: '마감한 과제', kind: 'hw', daily: false, date: f0.next, month: f0.next.slice(0, 7), created: 7, order: 902, closed: true },
      'portal/events/genEv': { date: f0.next, title: '종업식 연습', icon: '🎓' }, ['portal/tt/day/' + f0.next]: '영어,체육,국어,수학,음악' });
    await tick(150);
    let calls = [], draftN = 0;
    tw.fetch = async (url, opt) => {
      if (/catalog\.json/.test(url)) return { ok: false, json: async () => [] };
      const pr = JSON.parse(opt.body).contents[0].parts[0].text; calls.push(pr);
      const out = /\{"memo"/.test(pr)
        ? (draftN++, { memo: '#알림장\n1월 1일 목요일\n📌 우리 반 4원칙\n남에게 피해 주지 않기 🤝\n\n1️⃣ 내일 수업 및 주요 안내 📋\n▬ 내일 시간표 : 영어, 체육, 국어, 수학, 음악\n▬ 🌟 리코더 가져오기.\n\n2️⃣ 학교폭력 예방 교육 : [체육 연계] 배려 🙅‍♂️\n▬ 친구 탓하지 않기.\n\n4️⃣\n▬\n▬\n\n5️⃣\n▬' })
        : { questions: [{ type: 'ox', q: '내일 리코더를 가져온다.', answer: true }] };
      return { ok: /generativelanguage/.test(url), status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }) };
    };
    tw.localStorage.removeItem('cc_gen');
    tw.T.memoPost(); await tick(80);
    const gm = tw.document.querySelector('.modal'), g = (id) => gm.querySelector('#' + id);
    ok(g('genBox') && g('genBox').open && !g('genBox').classList.contains('hidden') && g('gDate').value === today, '알림장 올리기 창에 ✨ 초안 만들기 칸(펼쳐진 채, 날짜 = 오늘)');
    ok(g('gNext').textContent === f0.nextLabel && g('gTT').value === '영어, 체육, 국어, 수학, 음악', '다음 등교일 이름표 + 그날 시간표를 포털에서 미리 채움');
    ok(g('gEv').checked && g('gHw').checked && g('gSv').checked && g('gSafe').checked && !g('gBlank').checked && /종업식 연습/.test(g('gInfo').textContent) && /독서록 내기/.test(g('gInfo').textContent) && !/마감한 과제|오늘까지 과제/.test(g('gInfo').textContent), '저절로 넣을 것: 학사일정·열린 보드(마감한 보드·오늘까지인 보드는 빼고)·예방 교육 켜짐, 빈칸은 꺼짐');
    const cc = [...g('gCarry').querySelectorAll('[data-c]')];
    ok(cc.length === 2 && cc[0].checked && !cc[1].checked && /지난 알림장 1개/.test(g('gSub').textContent), '어제 알림장에서 이어 갈 안내: [고정 안내]만 미리 고름');
    fire(g('gNote'), '리코더 가져오기, ' + nm1 + ' 생일 축하'); fire(g('gTT'), '영어, 체육, 국어, 수학, 음악 (5교시 단축)');
    g('gSafe').checked = false; g('gSafe').onchange();
    g('gGo').click(); await tick(200);
    const pr = calls[0] || '';
    ok(draftN === 1 && /\[지난 알림장 1 — 가장 최근/.test(pr) && /우리 반 4원칙/.test(pr) && /리코더 가져오기/.test(pr) && /5교시 단축/.test(pr) && /종업식 연습/.test(pr) && /과제 "독서록 내기"/.test(pr), 'AI 에 보냄: 지난 알림장(예시)·전할 말·고친 시간표·학사일정·열린 과제');
    ok(pr.indexOf(nm1) < 0 && /○○ 생일 축하/.test(pr) && /○○ 친구가 사회/.test(pr), '학생 이름은 ○○ 로 가려서 보냄(전할 말·지난 알림장 모두)');
    ok(/· \[고정 안내\] 독감 유행 주의|· 🌟 \[고정 안내\] 독감 유행 주의/.test(pr) && !/· 줄넘기 대회 예고/.test(pr) && /학교폭력 예방 교육 칸과 안전 교육 칸은 쓰지 않는다/.test(pr) && !/요즘 다룬 주제/.test(pr) && /꼭 알릴 학사일정[^\n]*\n  · [^\n]*종업식 연습 — /.test(pr), '고른 안내만 이어 가고 · 📚 예방·안전 두 칸은 AI 가 쓰지 않게 하고 · 다음 등교일 일정은 꼭 알리라고 함');
    const body = gm.querySelector('#bmL').value;
    ok(body.split('\n')[1] === MD(0) + ' ' + '일월화수목금토'[new tw.Date().getDay()] + '요일' && !/1월 1일 목요일/.test(body) && /🌟 리코더 가져오기/.test(body), '초안이 내용 칸에 들어가고 첫머리 날짜는 오늘로 바로잡음');
    ok(!/4️⃣|5️⃣/.test(body) && !/친구 탓하지 않기|\[체육 연계\] 배려/.test(body), 'AI 가 붙인 빈 번호 칸·AI 가 그래도 써 온 예방 교육 칸은 걷어 냄');
    const cardNow = [...g('gCards').querySelectorAll('.gen-card')];
    ok(cardNow.length === 1 && cardNow[0].dataset.part === 'sv' && /2️⃣ 학교폭력 예방 교육 : \[[^\]]+\] .+ 🙅‍♂️\n▬ .+\.\n▬ .+\.\n▬ .+\.( ✨)?$/.test(body) && !/안전 교육/.test(body) && body.indexOf(cardNow[0].querySelector('.gc-b u').textContent) > 0, '📚 화면에 보이던 예방 카드가 2️⃣ 칸으로 붙음(지난 알림장의 제목 모양·줄 머리표·마침표 그대로) · 끈 안전 교육은 안 붙음');
    ok(/▬ 📅 [^\n]*종업식 연습 \(/.test(body) && body.indexOf('종업식 연습') < body.indexOf('2️⃣'), '📅 AI 가 빠뜨린 다음 등교일 일정은 코드가 1️⃣ 칸 끝에 한 줄 넣음');
    ok(gm.querySelector('#bt').value === MD(0) + ' 알림장' && gm.querySelector('#bd').value === today && !g('genBox').open, '제목·검사 날짜가 따라오고 초안 칸은 접힘');
    await tick(1600);
    ok(calls.length === 2 && gm.querySelector('.qz-item .qq').value === '내일 리코더를 가져온다.', '이어서 새 글로 확인 퀴즈를 한 번 만듦');
    ok(JSON.parse(tw.localStorage.getItem('cc_gen')).safe === false, '켜고 끈 것은 이 기기에 기억');
    const kd = gm.querySelector('#kind [data-k="hw"]'); kd.click(); await tick(30);
    ok(g('genBox').classList.contains('hidden'), '알림장이 아닌 방식에서는 초안 칸이 안 보임');
    click(tw, '.modal [data-close]'); await tick(60);
    const withBlank = await A.memoDraft({ date: today, tt: '', note: '', blanks: true, use: { sv: true, safe: true }, carry: [] });
    ok(/2️⃣ 학교폭력 예방 교육 : [^\n]+\n(▬ [^\n]+\n){3}\n3️⃣ 안전 교육 : \[[^\]]+\] [^\n]+ · [^\n]+ · [^\n]+ ⚠️\n(▬ [^\n]+\.\n){3}\n4️⃣\n▬\n▬\n\n5️⃣\n▬\n▬\n\n6️⃣\n▬\n▬$/.test(withBlank) && /시간표 줄과 과목 준비 안내를 쓰지 않는다/.test(calls[calls.length - 1]) && /이어 쓰지 않는다/.test(calls[calls.length - 1]), '빈칸 4️⃣~6️⃣ 은 코드가 늘 같은 모양으로 붙임 · 시간표를 모르면 쓰지 말라고 함');
    const none = A.draftPrompt(A.memoFacts(today, { meta: {}, portal: {}, boards: {} }), { use: { sv: true, safe: true } });
    ok(/\[기본 틀\]/.test(none) && !/\[지난 알림장 1/.test(none), '올린 알림장이 없는 반은 기본 틀로');
    const key0 = db.data.tsecret.gemini; await tw.T.FB.set('tsecret/gemini', null); let nk = '';
    await A.memoDraft({ date: today, use: {} }).catch((e) => { nk = e.message; }); await tw.T.FB.set('tsecret/gemini', key0);
    ok(nk === 'NOKEY', 'Gemini 키가 없으면 부르지 않음');
    if (process.env.DUMP) { tw.T.memoPost(); await tick(80); fs.writeFileSync(path.join(process.env.DUMP, 'tp-gen.html'), '<!doctype html>' + tw.document.documentElement.outerHTML); click(tw, '.modal [data-close]'); await tick(40); }
    await tw.T.FB.update('', { 'boards/genOld': null, 'boards/genHw': null, 'boards/genShut': null, 'boards/genToday': null, 'portal/events/genEv': null, ['portal/tt/day/' + f0.next]: null }); await tick(80);
  }

  // ㊾ 📚 알림장 문구 카드: 은행에서 코드가 뽑고 → 올리면 쓴 카드로 기록 → 다음 알림장은 그 카드를 안 뽑는다 · 다른 카드 · 고치기·지우기 뒤 · 옛 알림장 · 내 문구 · 행사 맞춤 · 예고 시점
  console.log('㊾ 알림장 문구 카드');
  {
    tw.document.querySelectorAll('.modal-bg').forEach((x) => x.remove());
    const T = tw.T, CK = T.ai.cards, MC = CK.MC, today = YMD(0), d = tw.document;
    const rowText = (gm, p) => { const r = gm.querySelector('.gen-card[data-part="' + p + '"] .gc-b'); return r ? r.innerHTML.replace(/<u>|<\/u>/g, '').split('<br>').map((x) => x.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')) : null; };
    const st0 = CK.stats(null);
    ok(MC.PARTS.every((p) => st0[p].total >= 230) && st0.sv.used === 0, '은행: 부분마다 230장 이상 · 아직 쓴 카드 없음');
    T.memoPost(); await tick(80);
    let gm = d.querySelector('.modal'); const g = (id) => gm.querySelector('#' + id);
    g('gSafe').checked = true; g('gSafe').onchange(); g('gSafe').dispatchEvent(new tw.Event('change')); await tick(20);
    ok(gm.querySelectorAll('.gen-card').length === 4 && /남은 카드: 학교폭력 예방 \d+장 · 안전 \d+\/\d+\/\d+줄/.test(g('gCardN').textContent), '알림장 올리기 창: 📚 오늘의 문구 카드 4줄(예방 1장 + 안전 3줄)·남은 수');
    const sv0 = rowText(gm, 'sv');
    gm.querySelector('[data-swap="sv"]').click(); await tick(20);
    const sv1 = rowText(gm, 'sv');
    ok(sv1 && sv1.join() !== sv0.join() && gm.querySelector('#bmL').value === '', '[🔄 다른 카드] = 그 줄만 다른 카드로(내용 칸이 비어 있으면 건드리지 않음)');
    g('gCardPut').click(); await tick(30);
    let body = gm.querySelector('#bmL').value; const s2a = rowText(gm, 's2')[0];
    ok(new RegExp('^2️⃣ 학교폭력 예방 교육 : \\[[^\\]]+\\] ').test(body) && sv1.slice(1).every((l) => body.indexOf('▬ ' + l + '.') > 0) && /\n\n3️⃣ 안전 교육 : /.test(body) && ['s1', 's2', 's3'].every((p) => body.indexOf('▬ ' + rowText(gm, p)[0] + '.') > 0), '[📚 카드만 내용 칸에 넣기]: AI 없이 2️⃣·3️⃣ 칸이 들어감');
    gm.querySelector('[data-swap="s2"]').click(); await tick(20);
    const s2b = rowText(gm, 's2')[0]; body = gm.querySelector('#bmL').value;
    ok(s2b !== s2a && body.indexOf(s2a) < 0 && body.indexOf('▬ ' + s2b + '.') > 0 && sv1.slice(1).every((l) => body.indexOf(l) > 0) && (body.match(/3️⃣/g) || []).length === 1, '내용 칸에 들어간 뒤 [다른 카드]: 그 줄만 바뀌고(번호 그대로) 예방 칸은 그대로');
    gm.querySelector('#bmL').value = MD(0) + ' 알림장\n\n1️⃣ 내일 안내\n▬ 내일 시간표 : 국어, 수학\n\n' + body; gm.querySelector('#bmL').dispatchEvent(new tw.Event('input'));
    fire(gm.querySelector('#bt'), '카드 시험 알림장'); if (gm.querySelector('#schOn')) gm.querySelector('#schOn').checked = false;
    const want = MC.detect(gm.querySelector('#bmL').value).join(',');
    gm.querySelector('#ok').click(); await tick(400);
    const bid1 = Object.keys(db.data.boards).find((k) => db.data.boards[k].title === '카드 시험 알림장');
    ok(bid1 && want.split(',').length === 4 && db.data.boards[bid1].cards === want, '알림장을 올리면 쓴 카드 번호 4개가 보드에 남음(boards/…/cards)');
    const used1 = MC.usedMap(T.d.boards, null), f1 = T.ai.memoFacts(today);
    let again = 0; for (let i = 0; i < 60; i++) MC.PARTS.forEach((p) => { const r = CK.pick(p, f1, '국어, 체육', null); if (used1[r.card.id] || r.reused) again++; });
    ok(want.split(',').every((id) => used1[id]) && again === 0 && CK.stats(null).sv.used === 1, '다음 알림장: 쓴 카드는 다시 안 뽑음(240번 뽑아 0번) · 남은 수가 줄어듦');
    // 고치기 창: 글에 든 카드를 그대로 보여 주고, 자기가 쓴 카드는 '쓴 것'에서 뺀다
    T.boardEditor(Object.assign({ bid: bid1 }, db.data.boards[bid1])); await tick(80);
    gm = d.querySelector('.modal');
    ok(rowText(gm, 'sv').join() === sv1.join() && rowText(gm, 's2')[0] === s2b && /학교폭력 예방 \d+장/.test(gm.querySelector('#gCardN').textContent) && +gm.querySelector('#gCardN').textContent.match(/예방 (\d+)장/)[1] === st0.sv.total, '고치기 창: 글에 든 카드를 그대로 보여 줌(자기 카드는 쓴 것으로 세지 않음)');
    // 선생님이 한 줄을 조금 고쳐서 저장 → 그래도 쓴 카드로 남는다 / 한 줄을 통째로 새로 쓰면 그 카드는 풀린다
    const s3x = rowText(gm, 's3')[0], s1x = rowText(gm, 's1')[0];
    gm.querySelector('#bmL').value = gm.querySelector('#bmL').value.replace('▬ ' + s3x + '.', '▬ 꼭! ' + s3x + '.').replace('▬ ' + s1x + '.', '▬ 내일은 우리 반 사진 찍는 날.');
    gm.querySelector('#ok').click(); await tick(400);
    const idOf = (line) => MC.lib().idx.find((x) => !x.title && x.n === MC.norm(line)).id;
    const c2 = db.data.boards[bid1].cards.split(',');
    ok(c2.length === 3 && c2.indexOf(idOf(s3x)) >= 0 && c2.indexOf(idOf(s1x)) < 0 && db.data.boards[bid1].title === '카드 시험 알림장', '고쳐 저장: 조금 고친 줄은 쓴 카드로 남고 · 새로 쓴 줄의 카드는 풀림');
    // 옛 알림장(cards 칸 없음)은 글에서 찾는다
    const oldCard = MC.lib().sv.find((c) => !c.ev && !c.m.length && !MC.usedMap(T.d.boards, null)[c.id]);
    await T.FB.update('', { 'boards/cardOld': { title: '옛 알림장', kind: 'memo', date: YMD(-3), month: YMD(-3).slice(0, 7), created: 3, archived: true, memo: '1️⃣ 안내\n▬ 시간표 : 국어\n\n2️⃣ 학교폭력 예방 교육 : [연계] 다른 제목 🙅‍♂️\n▬ ' + oldCard.lines[0] + '!!\n▬ 전혀 다른 문장을 선생님이 썼어요.' } }); await tick(80);
    ok(MC.usedMap(T.d.boards, null)[oldCard.id] === YMD(-3), '옛 알림장(쓴 카드 기록이 없는 것)은 글에서 찾아 쓴 카드로 침');
    await T.FB.update('', { 'boards/cardOld': null, ['boards/' + bid1]: null, ['quizKey/' + bid1]: null }); await tick(80);
    ok(Object.keys(MC.usedMap(T.d.boards, null)).length === 0, '알림장을 지우면 그 알림장의 카드는 다시 쓸 수 있음');
    // 🗓️ 행사 맞춤 + 📅 예고 시점
    const f0 = T.ai.memoFacts(today), wk = MC.addDays(f0.date, 7);
    await T.FB.update('', { 'portal/events/cardEv1': { date: f0.next, title: '통영 현장체험학습', icon: '🚌' }, 'portal/events/cardEv2': { date: wk, title: '학부모 공개 수업', icon: '📅' }, 'portal/events/cardEv3': { date: MC.addDays(f0.date, 5), title: '도서관 행사', icon: '📚' } }); await tick(80);
    const fe = T.ai.memoFacts(today), pe = MC.PARTS.map((p) => CK.pick(p, fe, '국어, 체육', null).card);
    ok(fe.evKeys['체험'] && pe.every((c) => c.ev === '체험') && /\[현장체험학습 연계\]/.test(MC.block('sv', { sv: pe[0] }, fe.fmt, 2)), '현장체험학습 전날: 네 줄 모두 체험학습 카드 · 제목에 [현장체험학습 연계]');
    ok(fe.must.length === 2 && fe.must[0].when === 'next' && fe.must[1].when === 'week' && fe.must[1].days === 7 && !fe.must.some((e) => /도서관/.test(e.title)), '꼭 알릴 일정 = 다음 등교일 것 + 일주일 전 것(그 사이 일정은 AI 가 고름)');
    const pr2 = T.ai.draftPrompt(fe, { use: { ev: true, sv: true, safe: true }, bank: true });
    ok(/꼭 알릴 학사일정[\s\S]*통영 현장체험학습 — [\s\S]*학부모 공개 수업 — 7일 뒤/.test(pr2), '지시문에 꼭 알릴 일정과 며칠 뒤인지 적어 보냄');
    const en = MC.ensureEvents('12월 1일\n\n1️⃣ 내일 안내\n▬ 시간표 : 국어\n▬ 🌟 통영 현장체험학습 준비물 챙기기.\n\n2️⃣ 다른 칸\n▬ 줄', fe.must, '▬', (e) => CK.mustLine(fe, e));
    ok(en.added.length === 1 && /▬ 시간표 : 국어\n▬ 🌟 통영 현장체험학습 준비물 챙기기\.\n▬ 📅 [^\n]*학부모 공개 수업 \(7일 뒤\)\n\n2️⃣ 다른 칸/.test(en.text), '이미 알린 일정은 두고, 빠진 일정만 1️⃣ 칸 끝에 한 줄');
    await T.FB.update('', { 'portal/events/cardEv1': null, 'portal/events/cardEv2': null, 'portal/events/cardEv3': null }); await tick(60);
    // ＋ 내 문구
    T.memoPost(); await tick(80); gm = d.querySelector('.modal');
    gm.querySelector('#gBank').click(); await tick(40);
    const bm = [...d.querySelectorAll('.modal')].pop(), bq = (id) => bm.querySelector('#' + id);
    ok(bm.querySelectorAll('.bk-tbl tr').length === 5 && /아직 없어요/.test(bq('mbOwn').textContent), '📊 남은 카드 창: 부분마다 전체·쓴 것·남은 것');
    bq('mbP').value = 's3'; bq('mbP').onchange(); fire(bq('mbK'), '횡단보도'); fire(bq('mbL1'), '횡단보도 앞에서는 차도에서 한 걸음 물러서서 기다리기');
    bq('mbAdd').click(); await tick(60);
    ok(/비슷한 문구가 이미 있어요/.test(bq('mbMsg').textContent) && !((db.data.portal.cfg || {}).mbank), '내 문구: 은행에 이미 닮은 문구가 있으면 넣지 않음');
    fire(bq('mbK'), '통영 다리'); fire(bq('mbL1'), '충무교와 통영대교 인도에서는 난간 쪽으로 붙지 않기.');
    bq('mbAdd').click(); await tick(120);
    const ownId = Object.keys((db.data.portal.cfg || {}).mbank || {})[0];
    ok(ownId && db.data.portal.cfg.mbank[ownId].l1 === '충무교와 통영대교 인도에서는 난간 쪽으로 붙지 않기' && /통영 다리/.test(bq('mbOwn').textContent) && MC.lib(db.data.portal.cfg.mbank).s3.length === st0.s3.total + 1, '내 문구 넣기: portal/cfg/mbank 에 저장(끝 마침표는 뺌) · 뽑기 은행에 함께 들어감');
    ok(MC.detect('▬ 충무교와 통영대교 인도에서는 난간 쪽으로 붙지 않기.', MC.lib(db.data.portal.cfg.mbank)).join() === ownId, '내 문구도 쓰면 쓴 카드로 기록됨');
    if (process.env.DUMP) fs.writeFileSync(path.join(process.env.DUMP, 'tp-cards.html'), '<!doctype html>' + d.documentElement.outerHTML);
    bm.querySelector('[data-del]').click(); await tick(40); d.querySelector('.modal-bg [data-v="1"]').click(); await tick(120);
    ok(!((db.data.portal.cfg || {}).mbank), '내 문구 빼기');
    d.querySelectorAll('.modal-bg').forEach((x) => x.remove()); await tick(40);
  }

  // ㊽ 📬 회신서 수납함: 걷기 시작 → 칠판에서 아이가 누름(하나면 바로·여럿이면 창) → 빈칸·장수 맞추기·내용 나누기 → 수정/끝/지우기
  console.log('㊽ 회신서 수납함');
  {
    tw.document.querySelectorAll('.modal-bg').forEach((x) => x.remove());
    const d = tw.document, pg = (q) => d.querySelector('#p-slot ' + q), md = (q) => d.querySelector('.modal ' + q), T = tw.T;
    await T.FB.set('att/' + YMD(0), null); await tick(60);
    const it = T.menuGroups().find((g) => g.g === 'daily').items.find((x) => x.k === 'slot');
    ok(it && it.p === 'slot', "메뉴: '매일' 묶음에 📬 회신서 수납함");
    T.go('slot'); await tick(80);
    ok(/지금 걷는 회신서가 없어요/.test(pg('').textContent || d.getElementById('p-slot').textContent), '처음엔 빈 안내');
    pg('#slNew').click(); await tick(60);
    md('#slT').value = '체험학습 동의서'; md('#slD').value = YMD(0); md('[data-p="1"]').click();
    ok(md('#slO').querySelectorAll('input').length === 2 && !md('#slS').checked, '참가/불참 보기 채우기 · 모둠 점수는 기본으로 꺼짐');
    md('#slOk').click(); await tick(150);
    const A = Object.keys(db.data.boards).find((k) => db.data.boards[k].title === '체험학습 동의서'), ba = () => db.data.boards[A];
    ok(ba().slot === true && ba().kind === 'hw' && ba().opts.o1 === '참가' && ba().noScore === true && ba().closeAt == null, '저장: 보통 보드 + slot·보기, 마감 시각 없음(늦어도 받음)');
    const st = T.students(), s1 = st[0].sid, s2 = st[1].sid, s3 = st[2].sid;
    ok(d.querySelectorAll('#p-slot .sl-cell').length === st.length && d.querySelectorAll('#p-slot .sl-left [data-put]').length === st.length && T.slot.dueCount() === 1, '학생 수만큼 칸 · 안 낸 이름 모두 · 오늘 기한이면 메뉴 숫자 1');
    // 칠판
    pg('#slKi').click(); await tick(120);
    const K = (q) => d.querySelector('#kiosk ' + q);
    ok(K('[data-kb="__slot"]').classList.contains('on') && !K('[data-kb="' + A + '"]') && d.querySelectorAll('#kiosk .k-tile.slot').length === st.length, '칠판: 회신서는 보드 탭이 아니라 📬 수납함 탭 하나');
    K('[data-ks="' + s1 + '"]').click(); await tick(60);
    ok(md('[data-in="' + A + '"][data-a="o1"]') && md('[data-a="o2"]'), '칠판: 나눌 내용이 있으면 참가/불참 고르는 창');
    md('[data-a="o1"]').click(); await tick(150);
    ok(db.data.checks[A][s1].d === true && db.data.checks[A][s1].by === 's' && db.data.reply[A][s1].a === 'o1' && !d.querySelector('.modal'), '고르면 냈음 + 내용 저장, 다 냈으면 창 닫힘');
    K('[data-ks="' + s1 + '"]').click(); await tick(60);
    ok(/냈어요/.test(d.querySelector('.modal').textContent) && !/참가/.test(d.querySelector('.modal').textContent.replace('체험학습 동의서', '')), '칠판에서 다시 열어도 고른 내용은 안 보임(친구가 볼까 봐)');
    md('[data-close]').click(); await tick(40);
    // 선생님만 고르는 회신서 하나 더 (직접 넣기)
    await T.FB.set('boards/slB', { slot: true, kind: 'hw', emoji: '📬', done: '📨', sound: 'paper', daily: false, proof: 'none', type: '', title: '지원 신청서', date: YMD(1), month: YMD(1).slice(0, 7), opts: { o1: '신청', o2: '미신청' }, optT: true, noScore: true, created: Date.now(), order: -999 });
    await T.FB.set('skip/slB/' + s3, true); await tick(120);
    K('[data-ks="' + s2 + '"]').click(); await tick(60);
    ok(d.querySelectorAll('.modal .sl-item').length === 2 && !md('[data-in="slB"][data-a]') && md('[data-in="slB"]'), "'선생님만 고르기' 회신서는 아이에게 '냈어요'만");
    md('[data-in="slB"]').click(); await tick(120); md('[data-close]').click(); await tick(60);
    ok(db.data.checks.slB[s2].d === true && !(db.data.reply.slB || {})[s2] && K('[data-ks="' + s2 + '"]').classList.contains('part') && K('[data-ks="' + s3 + '"]').querySelectorAll('.sl-env').length === 1, '하나만 내면 일부만 꽂힘 · 해당 없는 학생 칸에는 봉투 자리가 없음');
    if (process.env.DUMP) { for (let i = 3; i < Math.min(12, st.length); i++) await T.FB.set('checks/' + A + '/' + st[i].sid, { d: true, at: 5, by: 's' }); await tick(80); fs.writeFileSync(path.join(process.env.DUMP, 'tp-slot-kiosk.html'), '<!doctype html>' + d.documentElement.outerHTML); }
    T.kioskOn = false; tw.store.del('kiosk'); tw.store.del('ksel'); d.body.classList.remove('kiosk-on'); d.getElementById('kiosk').remove();
    // 학생 기기 + 규칙
    const UID = Object.keys(db.data.bind).find((u) => db.data.bind[u] && db.data.pins[db.data.bind[u].s] === db.data.bind[u].p && db.data.roster[db.data.bind[u].s].active !== false), me = db.data.bind[UID].s, other = st.find((x) => x.sid !== me).sid;
    await T.FB.update('', { ['checks/' + A + '/' + me]: null, ['reply/' + A + '/' + me]: null }); await tick(60);
    const sp = page('index.html', ['js/config.js', 'js/common.js', 'js/bank.js', 'js/portal.js', 'js/s-portal.js', 'js/student.js'], db.client(UID)); await tick(300);
    const sd = sp.document, home = sd.querySelector('[data-go="' + A + '"]');
    ok(home && /회신서 가져와서 내기/.test(home.textContent), '학생 오늘 할 일: 낼 때까지 회신서 가져오기');
    home.click(); await tick(100);
    ok(sd.querySelectorAll('[data-sa]').length === 2, '학생 기기: 회신 내용 고르기');
    const off = tw.offDay(YMD(0), db.data.meta);
    sd.querySelector('[data-sa="o2"]').click(); await tick(200);
    ok(!off && db.data.reply[A][me].a === 'o2' && db.data.checks[A][me].d === true && /회신서를 냈어요/.test(sd.getElementById('view').textContent), '학생이 고르면 냈음 + 내용');
    const no = async (f) => { let r = false; await f().catch(() => { r = true; }); return r; }, c = db.client(UID);
    ok(await no(() => c.get('reply/' + A + '/' + other)) && await no(() => c.get('reply/' + A)) && await no(() => c.set('reply/' + A + '/' + other, { a: 'o1', at: 1 })) && await no(() => c.set('reply/' + A + '/' + me, { a: 'o9', at: 1 })) && await no(() => c.set('reply/slB/' + me, { a: 'o1', at: 1 })), '규칙: 남의 내용 못 읽고 못 씀 · 없는 보기·선생님만 고르는 것 거절');
    sd.getElementById('bc').click(); await tick(200);
    ok(db.data.checks[A][me].d === false && !(db.data.reply[A] || {})[me], '학생이 취소하면 고른 내용도 지움');
    // 교사: 빈칸 누르기 · 장수 맞추기 · 나누기
    T.go('slot'); await tick(80);
    const card = () => d.querySelector('#p-slot .sl-card[data-bid="' + A + '"]');
    card().querySelector('[data-put="' + s3 + '"]').click(); await tick(150);
    ok(db.data.checks[A][s3].by === 't' && !card().querySelector('[data-put="' + s3 + '"]') && /아직 안 나눔/.test(card().querySelector('.sl-sum').textContent), '빈칸 이름을 누르면 냈음 · 내용은 아직 안 나눔으로 셈');
    const n0 = T.slot.got(Object.assign({ bid: A }, ba())).length;
    card().querySelector('[data-act="cnt"]').click(); await tick(150);
    ok(ba().cnt.n === n0 && /장과 맞아요/.test(card().querySelector('.sl-count').textContent), '장수 맞아요 → 확인 끝');
    await tick(5); card().querySelector('[data-put="' + s2 + '"]').click(); await tick(150);
    ok(/종이를 세어/.test(card().querySelector('.sl-count').textContent), '그 뒤에 한 장 더 들어오면 다시 세라고 함');
    card().querySelector('[data-act="sort"]').click(); await tick(60);
    d.querySelector('.modal [data-s="' + s2 + '"][data-a="o2"]').click(); d.querySelector('.modal [data-s="' + s3 + '"][data-a="o1"]').click(); await tick(120);
    ok(db.data.reply[A][s2].a === 'o2' && db.data.reply[A][s3].a === 'o1', '종이 넘기며 나누기: 내용 한 번에');
    d.querySelector('.modal [data-s="' + s3 + '"][data-a="o1"]').click(); await tick(120);
    ok(db.data.checks[A][s3].d === false && !db.data.reply[A][s3], '같은 것을 다시 누르면 안 낸 것으로');
    md('[data-close]').click(); await tick(80);
    ok(/참가 1/.test(card().querySelector('.sl-sum').textContent) && /불참 1/.test(card().querySelector('.sl-sum').textContent), '집계: 참가·불참 수');
    if (process.env.DUMP) fs.writeFileSync(path.join(process.env.DUMP, 'tp-slot.html'), '<!doctype html>' + d.documentElement.outerHTML);
    // 알림장 초안 재료
    const fx = T.ai.memoFacts(YMD(0)).open.join('|');
    ok(/회신서 "체험학습 동의서" — 기한이 지남/.test(fx) && /회신서 "지원 신청서"/.test(fx), '알림장 초안에 덜 걷힌 회신서가 들어감(기한이 지나도)');
    // 고치기: 체크보드의 수정 단추도 같은 창, 장수·체크·내용 유지, 뺀 보기만 지움
    T.go('boards'); T.openBoard(A); await tick(80); d.querySelector('#p-boards #edit').click(); await tick(60);
    ok(md('#slT') && md('#slT').value === '체험학습 동의서', '체크보드에서 ✏️ 수정을 눌러도 회신서 창(회신 내용이 사라지지 않게)');
    md('[data-x="1"]').click(); md('#slAdd').click(); { const i = d.querySelectorAll('.modal #slO input')[1]; i.value = '미정'; i.oninput(); } md('#slOk').click(); await tick(150);
    ok(ba().opts.o1 === '참가' && Object.values(ba().opts).includes('미정') && !Object.values(ba().opts).includes('불참') && ba().cnt && db.data.checks[A][s2].d === true && db.data.reply[A][s1].a === 'o1', '고친 뒤에도 체크·장수·남은 내용 그대로');
    // 규칙이 옛것일 때
    T.replyDenied = true; T.go('slot'); await tick(60);
    ok(/보안 규칙을 새로 게시/.test(d.getElementById('p-slot').textContent), '규칙을 게시하기 전: 걷기는 되고 내용 나누기만 안내'); T.replyDenied = false;
    // 끝·지우기
    T.go('slot'); await tick(60); card().querySelector('[data-act="end"]').click(); await tick(60);
    { const y = [...d.querySelectorAll('.modal button')].find((x) => /걷기 끝/.test(x.textContent)); y.click(); } await tick(150);
    ok(ba().archived === true && !card() && T.slot.slips().length === 1 && db.data.reply[A][s1], '걷기 끝: 화면에서 빠지고 기록은 남음');
    pg('#slEnd').click(); await tick(60); card().querySelector('[data-act="del"]').click(); await tick(60);
    { const y = [...d.querySelectorAll('.modal button')].find((x) => x.textContent === '지우기'); y.click(); } await tick(200);
    ok(!db.data.boards[A] && !(db.data.checks || {})[A] && !(db.data.reply || {})[A], '지우면 낸 기록·내용도 함께');
    await T.FB.update('', { 'boards/slB': null, 'checks/slB': null, 'skip/slB': null }); await tick(60);
  }

  console.log(errors.length ? '\n화면 오류 ' + errors.length + '개:\n  ' + errors.join('\n  ') : '\n화면 오류 0개');
  console.log(fails || errors.length ? '실패 ' + (fails + errors.length) + '개' : '모두 통과 ✅');
  process.exit(fails || errors.length ? 1 : 0);
})().catch((e) => { console.log('멈춤:', e.stack); console.log(errors.join('\n')); process.exit(1); });
