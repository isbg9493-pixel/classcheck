/**
 * 우리반 체크보드 — 텔레그램 알림 중계기 (구글 앱스 스크립트)
 *
 * 무엇을 하나요?
 *   평일 아침에 '오늘 할 일·일정·기다리는 신청'을 한 번에 보내고,
 *   낮에는 새로 들어온 구매 신청·채팅방 신청·건의함·확인 대기를 알려 줘요.
 *   받을 항목과 시각은 체크보드 ⚙️ 설정 → 📨 텔레그램 알림에서 골라요(여기 코드를 고칠 필요 없음).
 *
 * 왜 GAS 를 거치나요?
 *   체크보드는 서버가 없고(GitHub Pages), 봇 토큰을 화면 코드에 넣으면 누구나 볼 수 있어요.
 *   토큰과 교사 비밀번호는 여기 '스크립트 속성'에만 두고, 이 스크립트가 정해진 시각에 Firebase 를 읽어 보내요.
 *
 * 개인정보: 학생 이름·글 내용은 보내지 않아요. 무엇을 신청했는지(품목 이름)·어느 보드인지·몇 건인지만 보내요.
 *           교사 할 일은 제목·기한·제출처만(제출 내용·원문은 안 보냄).
 *
 * ───────────── 처음 한 번 설정 (약 10분) ─────────────
 * 1) 텔레그램에서 @BotFather → /newbot → 봇 이름·아이디 정하기 → 받은 토큰(123456:ABC...)을 복사
 * 2) 텔레그램에서 방금 만든 봇을 찾아 [시작](/start) → 아무 말이나 하나 보내기
 * 3) script.google.com → 새 프로젝트 → 이 파일 내용을 통째로 붙여 넣기 → 저장
 * 4) 왼쪽 ⚙️ 프로젝트 설정 → 맨 아래 '스크립트 속성' → 속성 추가:
 *      TG_TOKEN = 1)의 봇 토큰
 *      FB_CODE  = 체크보드 연결 코드 (apiKey.projectId.region — js/config.js 의 DEFAULT_FB, 또는 주소의 ?fb= 뒤 글자)
 *      T_PW     = 체크보드 교사 비밀번호 (할 일·구매 신청은 교사만 읽을 수 있어서 필요해요)
 *      APP_URL  = GitHub Pages 주소 (예: https://isbg9493-pixel.github.io/classcheck/)  ← 끝에 / 까지
 * 5) 위 함수 고르는 칸에서 findChatId 실행 → 권한 허용 → 실행 로그에 나온 번호를
 *      TG_CHAT  = 그 번호   로 스크립트 속성에 추가 (여러 곳이면 쉼표로)
 * 6) checkAll 실행 → 텔레그램에 '연결 확인' 메시지가 오면 성공
 * 7) setupTrigger 실행 → 10분마다 살펴보도록 예약 (평일 7~18시에만 일하고, 그 밖에는 바로 끝나요)
 * 8) 오른쪽 위 배포 → 새 배포 → 유형 '웹 앱' → 실행: 나 / 액세스: 모든 사용자 → 배포
 *      → 나온 웹 앱 주소(…/exec)를 체크보드 ⚙️ 설정 → 📨 텔레그램 알림 칸에 저장 → [시험 알림 보내기]
 *    ※ 이 파일을 고친 뒤에는 배포 → 배포 관리 → ✏️ → 버전 '새 버전' → 배포 (주소는 그대로)
 *
 * 교사 비밀번호를 바꾸면 T_PW 도 같이 고쳐 주세요(안 고치면 '읽지 못했어요' 알림이 하루 한 번 와요).
 */

var PROPS = PropertiesService.getScriptProperties();
var TZ = 'Asia/Seoul';
var ITEMS = ['task', 'ev', 'order', 'chat', 'box', 'dual', 'pub'];             // 체크보드 설정 화면의 켜고 끄는 항목과 같은 이름
var DEF = { am: '08:10', pm: '14:40', mode: 'now', times: '10:30,12:40,15:00' };
var WORK = ['07:00', '18:00'];                                                 // 이 시간 밖에는 Firebase 를 읽지 않는다
var HM = /^([01]\d|2[0-3]):[0-5]\d$/;
var WD = ['일', '월', '화', '수', '목', '금', '토'];

/* ═════════ 계산만 하는 곳 (Firebase·텔레그램을 부르지 않음 — tools/test.js 가 시험) ═════════ */

/** 설정(tsecret/tg) 다듬기: 없는 값은 기본값, 끈 항목만 false */
function cfgOf(raw) {
  raw = raw || {};
  var o = raw.on || {}, on = {};
  ITEMS.forEach(function (k) { on[k] = o[k] !== false; });
  var times = String(raw.times == null ? DEF.times : raw.times).split(/[\s,]+/).filter(function (t) { return HM.test(t); }).sort();
  return { on: on, am: HM.test(raw.am || '') ? raw.am : DEF.am, pm: HM.test(raw.pm || '') ? raw.pm : DEF.pm, mode: raw.mode === 'times' ? 'times' : 'now', times: times };
}

/** 'YYYY-MM-DD' 에 n 일 더하기 */
function addDays(ds, n) {
  var d = new Date(Date.UTC(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8) + n));
  return d.toISOString().slice(0, 10);
}
/** '2026-12-30' → '12/30(수)' */
function md(ds) {
  var d = new Date(Date.UTC(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8)));
  return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '(' + WD[d.getUTCDay()] + ')';
}

/**
 * 🗂️ 내 업무(tasks) → 아침 요약에 넣을 묶음. 체크보드 홈 '오늘 할 일'과 같은 기준:
 * 끝내지 않은 할 일 중 기한 지남 · 오늘 · 7일 안 + 오늘 교사 일정
 */
function taskParts(tasks, today) {
  var all = Object.keys(tasks || {}).map(function (k) { return tasks[k]; }).filter(function (t) { return t && t.title; });
  var byDate = function (a, b) { return String(a.date || '') < String(b.date || '') ? -1 : String(a.date || '') > String(b.date || '') ? 1 : String(a.time || '') < String(b.time || '') ? -1 : 1; };
  var open = all.filter(function (t) { return t.k === 'task' && !t.done && t.date; }).sort(byDate), wk = addDays(today, 7);
  return {
    late: open.filter(function (t) { return t.date < today; }),
    td: open.filter(function (t) { return t.date === today; }),
    wk: open.filter(function (t) { return t.date > today && t.date <= wk; }),
    ev: all.filter(function (t) { return t.k === 'ev' && t.date === today; }).sort(byDate)
  };
}

/** 지금 이중 확인(승인)을 받는 보드 id 들 — 보관·마감·게시 전·통신문·알림장은 빼고 */
function dualBoards(boards, today, now) {
  return Object.keys(boards || {}).filter(function (bid) {
    var b = boards[bid];
    if (!b || !b.dual || b.kind === 'notice' || b.kind === 'memo') return false;
    if (b.archived || b.closed === true || (b.closeAt && now >= b.closeAt) || (b.pubAt && b.pubAt > now)) return false;
    if (b.daily && b.dualFrom && today < b.dualFrom) return false;
    return true;
  });
}

/**
 * 기다리는 일 목록. 한 줄 = {k: 종류, key: 같은 일인지 가리는 글자, label: 보여 줄 이름(품목·보드 제목)}
 * data = {orders: bank/orders, chat: portal/chat, suggest: portal/suggest, boards, marks: {보드 id: 그 보드(오늘) 체크}}
 * ※ 학생 이름은 어디에도 넣지 않는다(key 의 sid 는 '새것인지' 가리는 데만 쓰고 보내지 않음)
 */
function pendingOf(data, today, now) {
  var out = [];
  Object.keys(data.orders || {}).forEach(function (sid) {
    var os = data.orders[sid] || {};
    Object.keys(os).forEach(function (oid) { var o = os[oid]; if (o && o.state === 'wait') out.push({ k: 'order', key: 'o|' + sid + '|' + oid, label: String(o.name || '품목') }); });
  });
  Object.keys(data.chat || {}).forEach(function (rid) { var r = data.chat[rid]; if (r && r.st === 'wait') out.push({ k: 'chat', key: 'c|' + rid }); });
  Object.keys(data.suggest || {}).forEach(function (sid) {
    var ss = data.suggest[sid] || {};
    Object.keys(ss).forEach(function (id) { var s = ss[id]; if (s && s.text && !s.re) out.push({ k: 'box', key: 'b|' + sid + '|' + id }); });
  });
  dualBoards(data.boards, today, now).forEach(function (bid) {
    var b = data.boards[bid], m = (data.marks || {})[bid] || {};
    Object.keys(m).forEach(function (sid) {
      var c = m[sid];
      if (!c || c.d !== true || c.t === true) return;
      if (!b.daily && Number(b.dualAt) > 0 && Number(c.at) < Number(b.dualAt)) return;      // 이중 확인을 켜기 전 기록은 이미 인정된 것
      out.push({ k: 'dual', key: 'd|' + bid + '|' + sid + (b.daily ? '|' + today : ''), bid: bid, label: String(b.title || '보드') });
    });
  });
  return out;
}

/** 같은 이름끼리 세기: ['a','b','a'] → [['a',2],['b',1]] (처음 나온 순서) */
function tally(names) {
  var idx = {}, list = [];
  names.forEach(function (n) { if (idx[n] == null) { idx[n] = list.length; list.push([n, 0]); } list[idx[n]][1]++; });
  return list;
}

/** 기다리는 일 → 메시지 줄들 (종류마다 한 줄) */
function pendLines(items) {
  var by = function (k) { return items.filter(function (i) { return i.k === k; }); }, L = [];
  var od = by('order'), ch = by('chat'), bx = by('box'), du = by('dual');
  if (od.length) L.push('🛒 구매 신청 <b>' + od.length + '건</b>: ' + tally(od.map(function (i) { return i.label; })).slice(0, 8).map(function (p) { return h(p[0]) + (p[1] > 1 ? ' ×' + p[1] : ''); }).join(', '));
  if (ch.length) L.push('💬 채팅방 신청 <b>' + ch.length + '건</b>');
  if (bx.length) L.push('📮 건의함 새 글 <b>' + bx.length + '건</b>');
  if (du.length) L.push('👀 확인·승인 대기 <b>' + du.length + '명</b>: ' + tally(du.map(function (i) { return i.label; })).slice(0, 8).map(function (p) { return h(p[0]) + ' ' + p[1] + '명'; }).join(' · '));
  return L;
}

/** 할 일 한 줄: '· 12/30(수) 제목 → 제출처' */
function taskLine(t, withDate) {
  return ' · ' + (withDate && t.date ? md(t.date) + ' ' : '') + h(t.title) + (t.to ? ' → ' + h(t.to) : '');
}
function evLine(t) { return ' · ' + (t.time ? t.time + ' ' : '') + h(t.title) + (t.place ? ' (' + h(t.place) + ')' : ''); }
function cap(lines, n) { return lines.length > n ? lines.slice(0, n).concat([' … 외 ' + (lines.length - n) + '개']) : lines; }

/** 아침 요약 글. 보낼 것이 하나도 없으면 '' */
function morningMsg(tasks, items, cfg, today) {
  var P = taskParts(tasks, today), S = [];
  if (cfg.on.task && (P.late.length || P.td.length || P.wk.length)) {
    var T = ['✅ <b>할 일</b>'];
    if (P.late.length) T = T.concat(['⏰ 기한 지남'], cap(P.late.map(function (t) { return taskLine(t, true); }), 10));
    if (P.td.length) T = T.concat(['📌 오늘까지'], cap(P.td.map(function (t) { return taskLine(t, false); }), 10));
    if (P.wk.length) T = T.concat(['📆 7일 안'], cap(P.wk.map(function (t) { return taskLine(t, true); }), 10));
    S.push(T.join('\n'));
  }
  if (cfg.on.ev && P.ev.length) S.push(['🧑‍🏫 <b>오늘 일정</b>'].concat(cap(P.ev.map(evLine), 10)).join('\n'));
  var PL = pendLines(items);
  if (PL.length) S.push(['📥 <b>기다리는 일</b>'].concat(PL.map(function (l) { return ' · ' + l; })).join('\n'));
  if (!S.length) return '';
  return '🌅 <b>' + md(today) + ' 체크보드 아침 요약</b>\n\n' + S.join('\n\n');
}

/** 새 알림 글(낮). fresh = 지난번에 없던 것, total = 지금 기다리는 것 전체 수 */
function freshMsg(fresh, total, hm) {
  return '🔔 <b>체크보드 새 알림</b> (' + hm + ')\n' + pendLines(fresh).map(function (l) { return ' · ' + l; }).join('\n') +
    (total > fresh.length ? '\n\n지금 기다리는 일은 모두 ' + total + '건이에요.' : '');
}

/** '정한 시각에만' 모드: 지금(hm)까지 지난 시각 중 가장 늦은 것 (없으면 '') */
function slotOf(times, hm) {
  var past = times.filter(function (t) { return t <= hm; });
  return past.length ? past[past.length - 1] : '';
}

/** 짧은 지문(본 것 기억용) — 속성 칸 하나에 많이 담으려고 */
function hash(s) {
  var x = 5381;
  for (var i = 0; i < s.length; i++) x = ((x * 33) ^ s.charCodeAt(i)) >>> 0;
  return x.toString(36);
}
function h(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

/* ═════════ 10분마다 도는 곳 ═════════ */

function tick() {
  var now = new Date(), dow = Number(Utilities.formatDate(now, TZ, 'u'));       // 1=월 … 7=일
  var hm = Utilities.formatDate(now, TZ, 'HH:mm'), today = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
  if (dow >= 6 || hm < WORK[0] || hm > WORK[1]) return;
  try {
    var cfg = cfgOf(fbGet('tsecret/tg'));
    // ① 아침 요약: 정한 시각이 지나고 오늘 아직 안 보냈으면 (정오가 지나면 그날은 건너뜀)
    if (hm >= cfg.am && hm < '12:00' && PROPS.getProperty('AM_DAY') !== today) { morning(false, cfg, today); PROPS.setProperty('AM_DAY', today); return; }
    // ② 점수 발표 안 함: 정한 시각이 지나고 오늘 아직 안 살폈으면 한 번
    if (cfg.on.pub && hm >= cfg.pm && PROPS.getProperty('PM_DAY') !== today) {
      PROPS.setProperty('PM_DAY', today);
      if (pubMissing(today)) send('📣 <b>오늘 모둠 점수를 아직 발표하지 않았어요</b>\n발표해야 학생 화면 🏆 우리 모둠에 보여요.' + link());
    }
    // ③ 새로 들어온 것: '바로' = 돌 때마다 / '정한 시각에만' = 그 시각이 지난 뒤 처음 돌 때
    if (cfg.mode === 'times') {
      var slot = slotOf(cfg.times, hm);
      if (!slot || PROPS.getProperty('SLOT') === today + ' ' + slot) return;
      PROPS.setProperty('SLOT', today + ' ' + slot);
    }
    fresh(cfg, today, hm);
  } catch (err) { warnOnce(err, today); }
}

/** 아침 요약 보내기. force = 보낼 것이 없어도 '없어요'라고 답함(설정 화면의 [지금 요약 받기]) */
function morning(force, cfg, today) {
  cfg = cfg || cfgOf(fbGet('tsecret/tg'));
  today = today || Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  var tasks = cfg.on.task || cfg.on.ev ? fbGet('tasks') : null;
  var items = pendingOf(loadPending(cfg, today), today, Date.now());
  var msg = morningMsg(tasks, items, cfg, today);
  if (msg) send(msg + link());
  else if (force) send('🌤️ 지금은 할 일도, 기다리는 신청도 없어요.' + link());
  saveSeen(items);                                                              // 아침에 알린 것은 낮에 '새 알림'으로 또 보내지 않는다
}

/** 지난번에 없던 것만 골라 보내기 */
function fresh(cfg, today, hm) {
  var items = pendingOf(loadPending(cfg, today), today, Date.now());
  var seen = {}; String(PROPS.getProperty('SEEN') || '').split(',').forEach(function (x) { if (x) seen[x] = 1; });
  var nw = items.filter(function (i) { return !seen[hash(i.key)]; });
  if (nw.length) send(freshMsg(nw, items.length, hm) + link());                 // 보내기가 실패하면 아래 기억을 안 고쳐서 다음에 다시 보냄
  saveSeen(items);
}
/** 지금 기다리는 것만 기억한다(처리된 것은 빠짐 → 칸이 계속 불어나지 않음) */
function saveSeen(items) {
  var v = items.slice(0, 900).map(function (i) { return hash(i.key); }).join(',');
  if (v !== String(PROPS.getProperty('SEEN') || '')) PROPS.setProperty('SEEN', v);
}

/** 켠 항목에 필요한 것만 Firebase 에서 읽는다 */
function loadPending(cfg, today) {
  var d = {};
  if (cfg.on.order) d.orders = fbGet('bank/orders');
  if (cfg.on.chat) d.chat = fbGet('portal/chat');
  if (cfg.on.box) d.suggest = fbGet('portal/suggest');
  if (cfg.on.dual) {
    d.boards = fbGet('boards') || {}; d.marks = {};
    dualBoards(d.boards, today, Date.now()).forEach(function (bid) { d.marks[bid] = fbGet(d.boards[bid].daily ? 'days/' + bid + '/' + today : 'checks/' + bid); });
  }
  return d;
}

/** 오늘 체크는 있는데 모둠 점수 발표(pub/오늘)가 없나 — 모둠이 없거나 오늘 체크가 하나도 없으면 false */
function pubMissing(today) {
  if (fbGet('pub/' + today, true)) return false;
  if (!fbGet('months/' + today.slice(0, 7) + '/groups', true)) return false;
  var B = fbGet('boards') || {};
  return Object.keys(B).some(function (bid) {
    var b = B[bid];
    if (!b || b.noScore) return false;                                        // 모둠 점수에 안 넣는 보드는 빼고
    if (b.daily) return !!fbGet('days/' + bid + '/' + today, true);
    return b.date === today && !!fbGet('checks/' + bid, true);
  });
}

/** 문제가 생기면 하루에 한 번만 알린다(10분마다 같은 글이 오지 않게) */
function warnOnce(err, today) {
  console.error(err);
  if (PROPS.getProperty('ERR_DAY') === today) return;
  PROPS.setProperty('ERR_DAY', today);
  var s = String((err && err.message) || err), denied = /\((401|403)\)|permission/i.test(s);
  try {
    send('⚠️ <b>체크보드 알림이 멈췄어요</b>\n' + (denied
      ? '체크보드를 읽지 못했어요. 교사 비밀번호를 바꿨다면 중계기 스크립트 속성 <b>T_PW</b> 를 새 비밀번호로 고쳐 주세요.'
      : h(s.slice(0, 300))) + '\n(오늘은 이 알림을 다시 보내지 않아요)');
  } catch (e) { console.error(e); }
}

/* ═════════ 체크보드 설정 화면에서 부르는 곳 ═════════ */

/** body: {ev:'test'} 시험 알림 · {ev:'now'} 지금 요약 받기 — 둘 다 1분에 한 번만 */
function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return out('bad json'); }
  var ev = String(body.ev || ''), cache = CacheService.getScriptCache();
  if (ev !== 'test' && ev !== 'now') return out('bad ev');
  if (cache.get('p_' + ev)) return out('too often');
  cache.put('p_' + ev, '1', 60);
  try {
    if (ev === 'now') { morning(true); return out('ok'); }
    var read = '성공';
    try { fbGet('tsecret/tg'); } catch (err) { read = '실패 — 스크립트 속성 T_PW(교사 비밀번호)·FB_CODE 를 확인해 주세요'; }
    send('🔔 <b>시험 알림</b>\n체크보드와 텔레그램이 잘 연결됐어요.\n체크보드 읽기: ' + read + link());
    return out('ok');
  } catch (err) { console.error(err); return out('error'); }
}
function doGet() { return out('우리반 체크보드 알림 중계기가 동작 중이에요.'); }
function out(s) { return ContentService.createTextOutput(s); }

/* ═════════ 설정 도우미 (편집기에서 한 번씩 실행) ═════════ */

function findChatId() {
  var tok = PROPS.getProperty('TG_TOKEN');
  if (!tok) throw new Error('스크립트 속성 TG_TOKEN 을 먼저 넣어 주세요.');
  var r = JSON.parse(UrlFetchApp.fetch('https://api.telegram.org/bot' + tok + '/getUpdates', { muteHttpExceptions: true }).getContentText());
  var seen = {};
  (r.result || []).forEach(function (u) {
    var m = u.message || u.my_chat_member || u.channel_post || {};
    var c = m.chat; if (c && !seen[c.id]) { seen[c.id] = 1; console.log('채팅방 번호: ' + c.id + '  (' + (c.title || c.username || c.first_name || '') + ', ' + c.type + ')'); }
  });
  if (!Object.keys(seen).length) console.log('찾은 방이 없어요. 텔레그램에서 봇에게 아무 말이나 하나 보낸 뒤 다시 실행해 주세요.');
}
function checkAll() {
  ['TG_TOKEN', 'TG_CHAT', 'FB_CODE', 'T_PW', 'APP_URL'].forEach(function (k) { if (!PROPS.getProperty(k)) throw new Error('스크립트 속성 ' + k + ' 이(가) 비었어요.'); });
  CacheService.getScriptCache().remove('fbtok');                                // 비밀번호를 고친 뒤 다시 확인할 때 새로 로그인
  var tasks = fbGet('tasks') || {}, cfg = cfgOf(fbGet('tsecret/tg'));
  send('✅ <b>연결 확인</b>\n체크보드 읽기 성공 (내 업무 ' + Object.keys(tasks).length + '개)\n아침 요약 ' + cfg.am + ' · 새 알림 ' + (cfg.mode === 'times' ? cfg.times.join(', ') : '10분마다') + link());
  console.log('텔레그램을 확인해 주세요.');
}
function setupTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'tick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(10).create();
  console.log('10분마다 살펴보도록 예약했어요. (평일 7~18시에만 일해요)');
}

/* ═════════ Firebase 읽기 — 익명 로그인 한 계정을 계속 쓰고, 그 계정을 교사로 등록 ═════════ */

function fbCfg() {
  var p = String(PROPS.getProperty('FB_CODE') || '').trim().split('.');
  if (p.length !== 3) throw new Error('FB_CODE 모양이 apiKey.projectId.region 이 아니에요.');
  var url = p[2] === 'us-central1' ? 'https://' + p[1] + '-default-rtdb.firebaseio.com' : 'https://' + p[1] + '-default-rtdb.' + p[2] + '.firebasedatabase.app';
  return { key: p[0], url: url };
}
/**
 * 로그인 토큰(50분 보관). 익명 계정은 처음 한 번만 만들고 새로 고침 토큰(FB_REFRESH)으로 같은 계정을 계속 쓴다
 * (돌 때마다 새 계정을 만들면 hosts 에 기기 기록이 끝없이 쌓인다).
 * 토큰을 새로 받을 때마다 hosts/{내 uid} 에 교사 비밀번호를 적는다 → 규칙이 secret/pin 과 견주어 교사로 인정.
 */
function fbToken() {
  var cache = CacheService.getScriptCache(), t = cache.get('fbtok');
  if (t) return t;
  var c = fbCfg(), tok = '', uid = '', ref = PROPS.getProperty('FB_REFRESH');
  if (ref) {
    var r1 = UrlFetchApp.fetch('https://securetoken.googleapis.com/v1/token?key=' + c.key, { method: 'post', payload: { grant_type: 'refresh_token', refresh_token: ref }, muteHttpExceptions: true });
    var j1 = JSON.parse(r1.getContentText() || '{}');
    if (j1.id_token) { tok = j1.id_token; uid = j1.user_id; if (j1.refresh_token && j1.refresh_token !== ref) PROPS.setProperty('FB_REFRESH', j1.refresh_token); }
  }
  if (!tok) {
    var r2 = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + c.key, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ returnSecureToken: true }), muteHttpExceptions: true });
    var j2 = JSON.parse(r2.getContentText() || '{}');
    if (!j2.idToken) throw new Error('Firebase 익명 로그인 실패: ' + r2.getContentText().slice(0, 200));
    tok = j2.idToken; uid = j2.localId; PROPS.setProperty('FB_REFRESH', j2.refreshToken);
  }
  var pw = String(PROPS.getProperty('T_PW') || '');
  if (!pw) throw new Error('스크립트 속성 T_PW(교사 비밀번호)가 비었어요.');
  var w = UrlFetchApp.fetch(c.url + '/hosts/' + uid + '.json?auth=' + tok, { method: 'put', contentType: 'application/json', payload: JSON.stringify(pw), muteHttpExceptions: true });
  if (w.getResponseCode() !== 200) throw new Error('교사 등록 실패(' + w.getResponseCode() + '): ' + w.getContentText().slice(0, 200));
  cache.put('fbtok', tok, 3000);
  return tok;
}
/** shallow = true 면 있는지만(키 목록만) 받는다 — 큰 칸을 통째로 내려받지 않으려고 */
function fbGet(path, shallow) {
  var c = fbCfg();
  var r = UrlFetchApp.fetch(c.url + '/' + path + '.json?auth=' + fbToken() + (shallow ? '&shallow=true' : ''), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('Firebase 읽기 실패(' + r.getResponseCode() + ') ' + path + ': ' + r.getContentText().slice(0, 200));
  return JSON.parse(r.getContentText());
}

/* ═════════ 텔레그램 보내기 ═════════ */

/** TG_CHAT 에 적은 모든 곳으로(쉼표로 여러 곳). 하나가 실패해도 나머지는 보낸다 */
function send(text) {
  var tok = PROPS.getProperty('TG_TOKEN');
  var chats = String(PROPS.getProperty('TG_CHAT') || '').split(/[\s,]+/).filter(Boolean);
  if (!tok || !chats.length) throw new Error('TG_TOKEN / TG_CHAT 스크립트 속성을 확인해 주세요.');
  var bad = [];
  chats.forEach(function (id) {
    var r = UrlFetchApp.fetch('https://api.telegram.org/bot' + tok + '/sendMessage', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ chat_id: id, text: text, parse_mode: 'HTML', disable_web_page_preview: true })
    });
    if (r.getResponseCode() !== 200) bad.push(id + ': ' + r.getContentText().slice(0, 200));
  });
  if (bad.length === chats.length) throw new Error('텔레그램 보내기 실패: ' + bad.join(' / '));
  if (bad.length) console.warn('일부 실패: ' + bad.join(' / '));
}
/** 메시지 끝에 붙는 '체크보드 열기' 링크 */
function link() {
  var base = String(PROPS.getProperty('APP_URL') || '').replace(/\/?$/, '/');
  return '\n\n👉 <a href="' + base + 'teacher.html?fb=' + encodeURIComponent(PROPS.getProperty('FB_CODE') || '') + '">체크보드 열기</a>';
}
