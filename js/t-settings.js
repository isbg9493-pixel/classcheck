/**
 * 교사 화면 ⑤ 설정
 *   - 반 이름, 학생 접속 주소 + QR
 *   - 교사 비밀번호 바꾸기 (다른 교사 기기는 다시 로그인)
 *   - 효과음 켜기/끄기 (이 기기만)
 *   - 백업 내려받기 / 백업 불러오기 (JSON) · 기준 달 체크표 CSV
 *   - 새 학년 초기화 (비밀번호만 남기고 모두 지움)
 *   - 🚀 학생 바로가기(meta.hub) · 🧑‍🏫 선생님 메뉴 바로가기(meta.thub) 켜기/끄기 — 연결된 앱마다
 *   - 📨 텔레그램 알림(2026-12-24, tsecret/tg): 받을 항목·시각 고르기, 시험 알림 — 보내는 일은 gas/notify.gs(중계기)가 한다
 *
 * 깜빡임 막기(2026-12-08): 교사 화면은 체크·점수 기록 등 데이터가 들어올 때마다 T.render() 를 부른다.
 * 설정 화면을 그때마다 통째로 다시 만들면 API 키 칸(비밀번호 칸 — 브라우저 비밀번호 도우미가 다시 붙음)과
 * QR(빈칸 → 다시 그림)이 계속 깜빡였다 → 이 화면에 보이는 값이 바뀔 때만 다시 그리고, QR 그림은 기억해 두었다가 바로 넣는다.
 */
(function () {
  'use strict';
  // 이 화면 안에서 먼저 찾는 $ (2026-12-12): 같은 id(add·cp·csv·pw…)가 다른 메뉴 화면에도 있어서, 문서 전체에서 찾으면 먼저 그려진 남의 단추에 동작이 붙었다(상점 [＋ 품목 추가]가 안 눌림)
  const $ = (id) => { const pg = document.getElementById('p-settings'); return (pg && pg.querySelector('[id="' + id + '"]')) || document.getElementById(id); };
  const KEYS = ['meta', 'types', 'roster', 'students', 'pins', 'pinset', 'boards', 'checks', 'days', 'proofs', 'proofImg', 'months', 'pub', 'bonus', 'seats', 'bank', 'archive', 'quizKey', 'quizTry', 'quizOk', 'scoreArc', 'att', 'skip', 'portal', 'mood', 'tasks', 'tsrc', 'chatmsg', 'pfile', 'maniImg', 'proofThumb', 'galpos', 'galhide', 'gheart', 'gcmt', 'reply'];
  // 새 학년 초기화 때 체크 종류·MKL 상점/앱 상한·시즌 보관함·📚 지난 점수 기록은 남긴다 (MKL 장부는 아래에서 따로 비운다)
  const SIDE = ['chatmsg', 'pfile', 'maniImg', 'proofThumb', 'galpos', 'galhide', 'gheart', 'gcmt', 'reply'];   // 크고, 예전 규칙에서는 통째로 못 쓰는 것 — 초기화·불러오기에서 따로 다룬다 (🎁 마니또 사진 maniImg: 규칙을 새로 게시하기 전에는 막혀 있어서 함께 넣으면 전체가 실패)
  const RESET = KEYS.filter((k) => ['types', 'bank', 'archive', 'scoreArc', 'portal', 'tasks', 'tsrc'].indexOf(k) < 0);   // 🗂️ 내 업무는 선생님 것이라 새 학년에도 남김
  // 🏫 학급 포털: 학생 글·기록(칭찬·건의·투표·역할 기록·고정 배정·일정·하루 시간표)만 비우고 학교(급식)·역할 목록·요일 시간표는 남긴다
  const PORTAL_RESET = ['wgoal', 'praise', 'inbox', 'suggest', 'cast', 'votes', 'jobdone', 'events', 'meal', 'jobs/fix', 'tt/day', 'chat', 'chatIdx', 'match', 'matchw', 'notice', 'ncmt', 'nread', 'mani', 'maniw', 'manix', 'manilog', 'maniin', 'maniguess'];
  const BANK_RESET = ['ledger', 'daily', 'orders', 'sold', 'goal', 'perks'];
  // 연결된 앱 바로가기: [키, 학생 바로가기 이름, 선생님 메뉴 이름(없으면 학생 전용)]
  const HUB = [['writing', '✍️ 마음 쑥쑥 글쓰기', '✍️ 글쓰기'], ['island', '🏝️ 몽몽 카드섬', '🏝️ 몽몽섬'], ['bell', '🔔 골든벨 혼자 연습', '🔔 골든벨 진행'], ['team', '🎉 팀게임 참가', '🎉 팀게임 진행'], ['sheet', '📚 학습지 저장소', '📚 학습지 현황판'], ['run', '🏃 원리 달리기', '🏃 원리 달리기'], ['relay', '🔗 이어하기 놀이', '🔗 이어하기 진행'], ['lantern', '🏮 열두 등불 (켠 반만 보여요)', '🏮 열두 등불 교사 화면', true]];   // 넷째 칸 true = 학생 바로가기는 켜야 보임(기본 꺼짐)
  let lastSig = '', qrCache = { url: '', svg: '' };
  // 📨 텔레그램 알림 항목: [키, 이름, 무엇을 보내는지] — 키는 gas/notify.gs 의 ITEMS 와 같아야 한다
  const TG = [['task', '✅ 오늘 할 일', '아침 요약 · 제목·기한·제출처'], ['ev', '🧑‍🏫 오늘 교사 일정', '아침 요약'], ['order', '🛒 구매 신청', '품목 이름과 건수'], ['chat', '💬 채팅방 신청', '건수만'], ['box', '📮 건의함 새 글', '건수만'], ['dual', '👀 확인·승인 대기', '보드 이름과 명수'], ['pub', '📣 모둠 점수 발표 안 함', '하교 무렵 한 번']];
  const TG_DEF = { am: '08:10', pm: '14:40', times: '10:30,12:40,15:00' };
  /** '9:40' → '09:40' (시각이 아니면 '') */
  const hmOf = (v) => { const m = String(v || '').trim().match(/^(\d{1,2}):(\d{2})$/); return m && +m[1] < 24 && +m[2] < 60 ? pad2(+m[1]) + ':' + m[2] : ''; };
  /** 중계기(GAS 웹 앱)에 한마디 보내기 — 답은 읽지 못한다(no-cors), 결과는 텔레그램으로 온다 */
  const tgCall = (ev) => fetch((T.tgCfg || {}).gas, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ev }) }).then(() => true, () => false);

  /** 이 반 Firebase 콘솔의 Realtime Database 규칙 화면 주소 (연결 코드 = apiKey.projectId.region) */
  function ruleURL() {
    const code = (T.FB && T.FB.fbParam) || window.DEFAULT_FB || '';   // fbParam: 기본값이 아닌 연결 코드(주소·이 기기 저장값)
    const pid = (code.split('.')[1] || '').replace(/[^a-z0-9-]/gi, '');
    return pid ? 'https://console.firebase.google.com/project/' + pid + '/database/' + pid + '-default-rtdb/rules' : 'https://console.firebase.google.com/';
  }

  T.pages.settings = {
    render(el) {
      if (el.querySelector('#nm') && el.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;   // 입력 중이면 다시 그리지 않는다
      const url = T.studentURL();
      // 이 화면이 쓰는 값이 그대로면 다시 그리지 않는다 (깜빡임 막기)
      const denied = [T.bankDenied && '💰 MKL', T.attDenied && '📋 출석부', T.moodDenied && '💭 감정 출석', T.workDenied && '🗂️ 내 업무', T.portalDenied && '🏫 학급 포털', T.skipDenied && '🙅 해당 없음', T.arcDenied && '📚 점수 기록'].filter(Boolean);
      const sig = JSON.stringify([T.d.meta, T.hasGemini, SFX.on, T.M, url, denied, T.rulesOld, T.tgCfg || 0]);
      if (sig === lastSig && el.querySelector('#nm')) return;
      lastSig = sig;
      el.innerHTML = '<div class="set-cols">' +
        // 2026-12-12: 긴 카드 하나 + 옆에 따로 떨어진 알림장 퀴즈 칸이던 것을 주제별 카드로 나눠 단(columns)에 차례로 채운다 — 화면 너비만큼 2~3단
        '<div class="card"><h2>🏫 우리 반</h2>' +
        '<label class="field"><span>반 이름 (학생 화면 위쪽에 보여요)</span><div class="row"><input id="nm" class="grow" maxlength="20" value="' + esc(T.d.meta.name || '') + '" placeholder="예) 5학년 1반"><button class="btn primary" id="nmOk">저장</button></div></label>' +
        '<label class="field"><span>우리 반 학년 (MKL WORLD에서 이보다 낮은 학년 문제는 연습만 — 별사탕·MKL 없음)</span><div class="row"><select id="gr">' +
        ['<option value="">정하지 않음</option>'].concat([1, 2, 3, 4, 5, 6].map((g) => '<option value="' + g + '"' + (+T.d.meta.grade === g ? ' selected' : '') + '>' + g + '학년</option>')).join('') +
        '</select></div></label>' +
        '</div>' +
        '<div class="card"><h2>📱 학생 접속</h2>' +
        '<div class="field"><span>학생 접속 주소</span><div class="link-box">' + esc(url) + '</div>' +
        '<div class="row"><button class="btn sm" id="cp">📋 주소 복사</button><button class="btn sm" id="qrB">🔳 QR 크게</button><a class="btn sm ghost" href="' + esc(url) + '" target="_blank">학생 화면 열어 보기</a></div></div>' +
        '<div id="qr" class="qr"></div>' +
        '<p class="small muted">학생은 주소(QR) → 자기 이름 → PIN 4자리로 들어와요. 한 번 들어오면 그 기기는 계속 로그인돼 있어요.</p></div>' +
        '<div class="card"><h2>🌙 쉬는 날 · ⏰ 체크 시간</h2>' +
        '<div class="field"><span>주말·공휴일에는 학생이 체크할 수 없어요 (2026~2027년 설·추석·대체공휴일 포함)</span>' +
        '<label class="row"><input type="checkbox" id="alw"' + (T.d.meta.allowOff === true ? ' checked' : '') + '> 주말·공휴일에도 학생 체크 받기</label>' +
        '<textarea id="offTx" rows="3" placeholder="재량휴업일·방학 (한 줄에 하나)&#10;2027-03-02 재량휴업일&#10;2027-01-05~2027-02-28 겨울방학">' + esc(T.d.meta.off || '') + '</textarea>' +
        '<div class="row"><button class="btn sm primary" id="offOk">쉬는 날 저장</button><span class="small muted" id="offNow"></span></div>' +
        '<p class="small muted">2028년부터는 설날·추석·부처님오신날·선거일을 위 칸에 직접 더해 주세요 (양력 공휴일·대체공휴일은 자동).</p></div>' +
        (() => {
          const dh = T.d.meta.dayHours || {}, op = dh.open == null ? 8 : +dh.open, cl = dh.close == null ? 15 : +dh.close;
          const sel = (id, v) => '<select id="' + id + '">' + Array.from({ length: 24 }, (_, h) => '<option value="' + h + '"' + (h === v ? ' selected' : '') + '>' + h + '시</option>').join('') + '</select>';
          return '<div class="field"><span>⏰ 매일 보드(우유·잔반) 체크 시간 — 이 시간 밖에는 학생이 체크할 수 없어요 (선생님 체크·확인은 언제나 돼요)</span>' +
            '<label class="row"><input type="checkbox" id="dhOn"' + (dh.on === true ? ' checked' : '') + '> 정해진 시간에만 체크 받기</label>' +
            '<div class="row">' + sel('dhOpen', op) + '<span>부터</span>' + sel('dhClose', cl) + '<span>전까지</span><button class="btn sm primary" id="dhOk">저장</button></div></div>';
        })() +
        '</div>' +
        // 🧭 메뉴 줄이기(2026-12-16): 기능이 많아져서 — 안 쓰는 메뉴를 숨기거나, 처음 쓰는 선생님은 '첫 주 모드'로 몇 개만
        '<div class="card"><h2>🧭 선생님 메뉴 줄이기</h2>' +
        '<p class="small muted">안 쓰는 메뉴는 꺼 두면 위 메뉴에서 사라져요. 기록은 그대로이고 다시 켜면 돌아와요. (학생 화면은 그대로 · 다른 앱 바로가기는 아래 🚀 카드에서)</p>' +
        '<div class="row"><button class="btn sm primary" id="tmFirst">🌱 첫 주 모드 (체크·점수·출석·게시판·명단만)</button><button class="btn sm" id="tmAll">모두 보이기</button></div>' +
        T.menuGroups(true).map((g) => '<div class="field"><span>' + g.i + ' ' + esc(g.n) + '</span>' + g.items.filter((x) => !x.href).map((x) =>
          '<label class="row"><input type="checkbox" data-tm="' + x.k + '"' + (T.menuHidden(x.k) ? '' : ' checked') + (x.k === 'boards' || x.k === 'settings' ? ' disabled' : '') + '> ' + x.i + ' ' + esc(x.n) + '</label>').join('') + '</div>').join('') +
        '</div>' +
        '<div class="card"><h2>🚀 다른 앱 바로가기</h2>' +
        '<div class="field"><span>🚀 학생 바로가기 (학생 화면 위쪽 단추 — 체크보드에서 다른 앱으로 바로 가요)</span>' +
        HUB.map((a) => '<label class="row"><input type="checkbox" data-hub="' + a[0] + '"' + ((a[3] ? ((T.d.meta.hub || {})[a[0]]) === true : ((T.d.meta.hub || {})[a[0]]) !== false) ? ' checked' : '') + (a[3] ? ' data-opt="1"' : '') + '> ' + a[1] + '</label>').join('') +
        '<span>🧑‍🏫 선생님 바로가기 (🎲 수업 도구 메뉴에 보이는 다른 앱 — 진행·관리 화면을 새 탭으로)</span>' +
        HUB.map((a) => '<label class="row"><input type="checkbox" data-thub="' + a[0] + '"' + (((T.d.meta.thub || {})[a[0]]) !== false ? ' checked' : '') + '> ' + a[2] + '</label>').join('') +
        '<div class="row"><input id="hubCode" class="grow" maxlength="12" placeholder="몽몽 카드섬 반 코드 (넣으면 학생이 반 코드를 안 쳐도 돼요)" value="' + esc((T.d.meta.hub || {}).code || '') + '"><button class="btn sm primary" id="hubCodeOk">저장</button></div></div>' +
        '</div>' +
        '<div class="card"><h2>🔀 학생 탭 순서</h2>' +
        (() => {   // 🔀 메뉴 순서: 선생님 위 메뉴 · 학생 탭 (▲▼ 로 옮기면 바로 저장, 모든 기기에 같이 적용)
          const nv = T.d.meta.nav || {}, tn = {};
          document.querySelectorAll('#nav button[data-p]').forEach((b) => { tn[b.dataset.p] = b.textContent.trim(); });
          const list = (kind, ord, name) => '<ol class="nav-ord" data-nav="' + kind + '">' + ord.map((k, i) => '<li><span>' + esc(name(k)) + '</span><button class="btn sm ghost" data-mv="-1" data-k="' + k + '"' + (i ? '' : ' disabled') + ' aria-label="위로">▲</button><button class="btn sm ghost" data-mv="1" data-k="' + k + '"' + (i < ord.length - 1 ? '' : ' disabled') + ' aria-label="아래로">▼</button></li>').join('') + '</ol>';
          return '<div class="field"><span>▲▼ 로 옮겨요 (맨 앞 탭이 들어오면 처음 보이는 화면)</span>' +
            list('s', navOrder(nv.s, NAV_S), (k) => NAV_S_NAME[k]) +
            '<div class="row"><button class="btn sm ghost" id="navReset">기본 순서로</button></div></div>';
        })() +
        '</div>' +
        '<div class="card"><h2>🤖 AI 도우미 <small class="muted">알림장 퀴즈 · 업무 넣기</small></h2>' +
        '<div class="field"><span>Gemini API 키 (선생님 기기에만 쓰여요, 학생은 못 읽어요)</span>' +
        '<div class="row"><input id="gk" type="password" class="grow" autocomplete="off" placeholder="' + (T.hasGemini ? '저장돼 있어요 · 바꾸려면 새 키를 넣어요' : 'Google AI Studio에서 받은 키 (마음 쑥쑥 키 그대로)') + '"><button class="btn sm primary" id="gkOk">저장</button>' + (T.hasGemini ? '<button class="btn sm ghost" id="gkDel">지우기</button>' : '') + '</div>' +
        '<p class="small muted">키 받기: <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> (마음 쑥쑥에 쓰는 키를 같이 써도 돼요). 알림장 글과 📥 업무 넣기로 넣은 글만 보내요(명단의 학생 이름은 ○○로 가려서). 무료 키는 보낸 글이 구글 서비스 개선에 쓰일 수 있어요 — 민감한 내용은 빼고 넣어 주세요.</p></div>' +
        '</div>' +
        // 📨 텔레그램 알림(2026-12-24): 설정은 tsecret/tg(선생님만) — 중계기(gas/notify.gs)가 10분마다 읽어서 그대로 따른다
        (() => {
          const c = T.tgCfg || {}, on = c.on || {}, has = !!c.gas;
          return '<div class="card"><h2>📨 텔레그램 알림 <small class="muted">선생님 폰으로</small></h2>' +
            '<p class="small muted">아침에는 오늘 할 일을, 낮에는 새로 들어온 신청을 텔레그램으로 알려 줘요. <b>학생 이름과 글 내용은 보내지 않아요</b> — 무엇을 신청했는지와 몇 건인지만 보내요.</p>' +
            '<div class="field"><span>중계기 주소 (구글 앱스 스크립트 웹 앱 주소, …/exec)</span>' +
            '<div class="row"><input id="tgUrl" class="grow" autocomplete="off" placeholder="https://script.google.com/macros/s/…/exec" value="' + esc(c.gas || '') + '"><button class="btn sm primary" id="tgUrlOk">저장</button></div>' +
            (has ? '' : '<ol class="small"><li>[📋 중계기 코드 복사]를 눌러요.</li><li><a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a> 새 프로젝트에 붙여 넣고, 코드 맨 위 설명(8단계)을 따라 해요.</li><li>마지막에 나온 웹 앱 주소를 위 칸에 넣고 저장해요.</li></ol>') +
            '<div class="row"><button class="btn sm' + (has ? ' ghost' : '') + '" id="tgCopy">📋 중계기 코드 복사</button></div></div>' +
            '<div class="field"><span>받을 알림 (켜고 끄면 바로 저장돼요)</span>' +
            TG.map((a) => '<label class="row"><input type="checkbox" data-tg="' + a[0] + '"' + (on[a[0]] !== false ? ' checked' : '') + '> ' + a[1] + ' <small class="muted">' + a[2] + '</small></label>').join('') + '</div>' +
            '<div class="field"><span>시각 (평일만 · 10분마다 살펴봐서 몇 분 늦을 수 있어요)</span>' +
            '<label class="row">🌅 아침 요약 <input type="time" id="tgAm" value="' + esc(hmOf(c.am) || TG_DEF.am) + '"></label>' +
            '<label class="row">📣 점수 발표 확인 <input type="time" id="tgPm" value="' + esc(hmOf(c.pm) || TG_DEF.pm) + '"></label>' +
            '<label class="row">🔔 새 알림 <select id="tgMode"><option value="now"' + (c.mode === 'times' ? '' : ' selected') + '>들어오면 바로 (10분마다)</option><option value="times"' + (c.mode === 'times' ? ' selected' : '') + '>정한 시각에만 모아서</option></select></label>' +
            '<input id="tgTimes"' + (c.mode === 'times' ? '' : ' hidden') + ' maxlength="80" placeholder="모아서 받을 시각 (쉼표로) 예) 10:30, 12:40, 15:00" value="' + esc(c.times == null ? TG_DEF.times : c.times) + '">' +
            '<p class="small muted">수업 중에 울리는 것이 싫으면 \'정한 시각에만\'으로 하고 쉬는 시간·점심·하교 뒤 시각을 적어요. (👀 확인 대기는 점심 무렵 자주 울릴 수 있어요)</p>' +
            '<div class="row"><button class="btn sm primary" id="tgOk">시각 저장</button></div></div>' +
            '<div class="row"><button class="btn sm" id="tgTest"' + (has ? '' : ' disabled') + '>🔔 시험 알림 보내기</button><button class="btn sm" id="tgNow"' + (has ? '' : ' disabled') + '>🌅 지금 요약 받기</button></div>' +
            '</div>';
        })() +
        '<div class="card"><h2>🔐 관리</h2>' +
        '<div class="row"><button class="btn" id="ty">🧩 체크 종류 관리</button><button class="btn" id="pw">교사 비밀번호 바꾸기</button><button class="btn" id="sfx">' + (SFX.on ? '🔔 효과음 켜짐' : '🔕 효과음 꺼짐') + '</button></div>' +
        '<h3 class="sub">💾 데이터</h3><div class="row"><button class="btn" id="bk">⬇️ 백업 내려받기</button><label class="btn">⬆️ 백업 불러오기<input type="file" id="rs" accept=".json" hidden></label>' +
        '<button class="btn" id="csv">📥 ' + esc(monthLabel(T.M)) + ' 체크표(CSV)</button></div>' +
        '<p class="small muted">백업 파일에는 명단·PIN·체크·증빙 사진·모둠·자리 기록이 모두 들어 있어요. <b>' + (T.backupAge() < 0 ? '아직 백업한 적이 없어요.' : T.backupAge() === 0 ? '오늘 백업했어요 ✓' : '마지막 백업: ' + T.backupAge() + '일 전') + '</b> (2주에 한 번쯤 받아 두면 든든해요)</p>' +
        '<h3 class="sub">🧹 새 학년</h3><button class="btn red" id="reset">새 학년 초기화</button>' +
        '<p class="small muted">교사 비밀번호·체크 종류·MKL 상점만 남기고 모든 기록을 지워요. 먼저 백업을 받고, MKL은 시즌 종료로 보관해 두세요.</p>' +
        // 🔐 보안 규칙: 새 기능(출석부·해당 없음 등)이 나오면 Firebase 콘솔에 규칙을 한 번 다시 게시해야 한다.
        // 안내 문구들이 '설정 → 규칙 복사'라고 하는데 정작 단추가 없었다(2026-12-10) → 언제나 여기에 둔다
        '<h3 class="sub">🔐 보안 규칙</h3>' +
        // 🛡️ 게시된 규칙이 이 앱 버전과 같은지(_rv) — 막힌 기능이 없어도 옛 규칙일 수 있다(필드·쓰기 규칙만 바뀐 경우)
        '<p class="small" id="rvState">' + (T.rulesOld === false ? '✅ <b>최신 규칙이 게시돼 있어요</b> <span class="muted">(' + T.RULES_VER + ')</span>'
          : T.rulesOld === true ? '<span class="warn-text">⚠️ <b>게시된 규칙이 옛 버전이에요.</b> 이 앱은 ' + T.RULES_VER + ' 규칙이 필요해요 — 아래 순서대로 새로 게시해 주세요.</span>'
          : '<span class="muted">규칙 버전을 확인하고 있어요… (' + T.RULES_VER + ')</span>') + ' <button class="btn ghost sm" id="rvAgain">다시 확인</button></p>' +
        (denied.length ? '<p class="small warn-text">⚠️ <b>' + denied.join(' · ') + '</b> 기능이 막혀 있어요. 아래 순서대로 규칙을 새로 게시해 주세요.</p>' : '<p class="small muted">✅ 지금은 막힌 기능이 없어요.</p>') +
        '<ol class="small" id="ruleHow"><li>[📋 규칙 복사]를 눌러요.</li><li>[Firebase 규칙 화면 열기] → 규칙 칸의 글을 <b>모두 지우고</b> 붙여 넣어요.</li><li>오른쪽 위 <b>게시</b>를 누르고, 이 화면을 새로 고쳐요.</li></ol>' +
        '<div class="row"><button class="btn' + (denied.length || T.rulesOld ? ' primary' : '') + '" id="cpRule">📋 규칙 복사</button><a class="btn ghost" id="ruleLink" target="_blank" rel="noopener" href="' + esc(ruleURL()) + '">Firebase 규칙 화면 열기</a></div>' +
        '<h3 class="sub">기타</h3><div class="row"><a class="btn ghost sm" href="setup.html">다른 선생님께 알려 주기(설정 안내)</a><button class="btn ghost sm" id="lo">이 기기 로그아웃</button></div>' +
        '</div></div>';

      $('rvAgain').onclick = () => T.rulesCheck().then((v) => toast(v === false ? '✅ 최신 규칙이에요.' : v ? '⚠️ 아직 옛 규칙이에요. 게시한 뒤 다시 눌러 주세요.' : '확인하지 못했어요(인터넷을 확인해 주세요).'));
      $('cpRule').onclick = () => fetch('database.rules.json?v=' + Date.now()).then((r) => r.text())
        .then((t) => navigator.clipboard.writeText(t)).then(() => toast('규칙을 복사했어요! Firebase 규칙 칸에 붙여 넣고 게시해 주세요.'), () => toast('복사하지 못했어요. 설정 안내(setup.html)에서 복사해 주세요.'));
      $('nmOk').onclick = () => T.save('meta/name', $('nm').value.trim(), '반 이름을 저장했어요.');
      document.querySelectorAll('[data-hub]').forEach((c) => { c.onchange = () => T.save('meta/hub/' + c.dataset.hub, c.dataset.opt ? (c.checked ? true : null) : (c.checked ? null : false), c.checked ? '학생 바로가기에 보여요.' : '학생 바로가기에서 숨겼어요.'); });
      el.querySelectorAll('.nav-ord [data-mv]').forEach((b) => { b.onclick = () => {
        const kind = b.closest('.nav-ord').dataset.nav, ord = navOrder((T.d.meta.nav || {})[kind], kind === 't' ? NAV_T : NAV_S), i = ord.indexOf(b.dataset.k), j = i + Number(b.dataset.mv);
        if (i < 0 || j < 0 || j >= ord.length) return;
        ord.splice(j, 0, ord.splice(i, 1)[0]);
        T.save('meta/nav/' + kind, ord.join(','), kind === 't' ? '선생님 메뉴 순서를 바꿨어요.' : '학생 탭 순서를 바꿨어요.');
      }; });
      $('navReset').onclick = () => T.save('meta/nav', null, '기본 순서로 돌렸어요.');
      el.querySelectorAll('[data-tm]').forEach((c) => { c.onchange = () => T.save('meta/tmenu/' + c.dataset.tm, c.checked ? null : false, c.checked ? '메뉴에 다시 보여요.' : '메뉴에서 숨겼어요.'); });
      $('tmFirst').onclick = () => {
        const off = {}; T.menuGroups(true).forEach((g) => g.items.forEach((x) => { if (!x.href && T.MENU_FIRST.indexOf(x.k) < 0) off[x.k] = false; }));
        T.save('meta/tmenu', off, '🌱 첫 주 모드로 바꿨어요. 익숙해지면 하나씩 켜 보세요.');
      };
      $('tmAll').onclick = () => T.save('meta/tmenu', null, '모든 메뉴를 다시 보여요.');
      document.querySelectorAll('[data-thub]').forEach((c) => { c.onchange = () => T.save('meta/thub/' + c.dataset.thub, c.checked ? null : false, c.checked ? '선생님 메뉴에 보여요.' : '선생님 메뉴에서 숨겼어요.'); });
      $('hubCodeOk').onclick = () => { const v = $('hubCode').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''); T.save('meta/hub/code', v || null, v ? '몽몽 카드섬 반 코드를 저장했어요.' : '반 코드를 비웠어요.'); };
      $('dhOk').onclick = () => {
        const on = $('dhOn').checked, op = +$('dhOpen').value, cl = +$('dhClose').value;
        if (on && op >= cl) return toast('여는 시각이 닫는 시각보다 앞이어야 해요.');
        T.save('meta/dayHours', { on, open: op, close: cl }, on ? '매일 보드는 ' + op + '시부터 ' + cl + '시 전까지 체크해요.' : '매일 보드를 언제나 체크할 수 있어요.');
      };
      $('dhOn').onchange = () => $('dhOk').click();
      $('alw').onchange = () => T.save('meta/allowOff', $('alw').checked ? true : null, $('alw').checked ? '주말·공휴일에도 체크를 받아요.' : '주말·공휴일에는 체크를 막아요.');
      $('offOk').onclick = () => {
        const tx = $('offTx').value.trim(), bad = tx.split(/[\n,]/).map((l) => l.trim()).filter((l) => l && !/^\d{4}-\d{2}-\d{2}/.test(l));
        if (bad.length) return toast('날짜는 2027-03-02 처럼 써 주세요: ' + esc(bad[0]));
        T.save('meta/off', tx || null, '쉬는 날을 저장했어요.');
      };
      const od = offDay(todayStr(), T.d.meta); $('offNow').textContent = od ? '오늘은 ' + od + ' — 학생 체크가 잠겨 있어요' : '오늘은 학생이 체크할 수 있어요';
      // 📨 텔레그램 알림: 설정은 처음 한 번만 읽고(T.tgCfg), 고칠 때마다 같이 고친다 (tsecret 는 듣지 않는 칸)
      if (T.tgCfg === undefined) { T.tgCfg = null; T.FB.get('tsecret/tg').then((v) => { T.tgCfg = v || {}; T.render(); }, () => { T.tgCfg = {}; }); }
      const tgSet = (k, v) => { T.tgCfg = Object.assign({}, T.tgCfg); if (v == null) delete T.tgCfg[k]; else T.tgCfg[k] = v; };
      $('tgUrlOk').onclick = async () => {
        const v = $('tgUrl').value.trim();
        if (v && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(v)) return toast('웹 앱 주소는 https://script.google.com/macros/s/…/exec 모양이에요. 배포할 때 나온 주소를 통째로 붙여 넣어 주세요.', 6000);
        await T.save('tsecret/tg/gas', v || null, v ? '중계기 주소를 저장했어요. [시험 알림 보내기]로 확인해 보세요.' : '중계기 주소를 비웠어요.');
        tgSet('gas', v || null); $('tgUrl').blur(); T.render();
      };
      $('tgCopy').onclick = () => fetch('gas/notify.gs?v=' + Date.now()).then((r) => { if (!r.ok) throw 0; return r.text(); })
        .then((t) => navigator.clipboard.writeText(t)).then(() => toast('중계기 코드를 복사했어요! 구글 앱스 스크립트 새 프로젝트에 붙여 넣어 주세요.'), () => toast('복사하지 못했어요. 저장소의 gas/notify.gs 파일을 열어 복사해 주세요.'));
      el.querySelectorAll('[data-tg]').forEach((c) => { c.onchange = async () => {
        await T.save('tsecret/tg/on/' + c.dataset.tg, c.checked ? null : false, c.checked ? '이 알림을 받아요.' : '이 알림은 안 받아요.');
        const on = Object.assign({}, (T.tgCfg || {}).on); if (c.checked) delete on[c.dataset.tg]; else on[c.dataset.tg] = false;
        tgSet('on', on);
      }; });
      $('tgMode').onchange = () => { $('tgTimes').hidden = $('tgMode').value !== 'times'; };   // 모아서 받을 시각 칸은 그 방식을 골랐을 때만
      $('tgOk').onclick = async () => {
        const am = hmOf($('tgAm').value), pm = hmOf($('tgPm').value), mode = $('tgMode').value === 'times' ? 'times' : 'now';
        const raw = $('tgTimes').value.split(/[\s,]+/).filter(Boolean), ts = raw.map(hmOf);
        if (!am || !pm) return toast('아침 요약·점수 발표 확인 시각을 골라 주세요.');
        if (am >= '12:00') return toast('아침 요약은 낮 12시 전으로 골라 주세요.');
        if (ts.indexOf('') >= 0) return toast('시각은 10:30 처럼 써 주세요: ' + esc(raw[ts.indexOf('')]));
        if (mode === 'times' && !ts.length) return toast('모아서 받을 시각을 하나 이상 적어 주세요.');
        const times = Array.from(new Set(ts)).sort().join(',');
        await T.upd('tsecret/tg', { am, pm, mode, times }, '알림 시각을 저장했어요.');
        T.tgCfg = Object.assign({}, T.tgCfg, { am, pm, mode, times }); $('tgTimes').blur(); T.render();
      };
      $('tgTest').onclick = () => tgCall('test').then((ok) => toast(ok ? '보냈어요. 텔레그램을 확인해 주세요. (1분에 한 번만 보낼 수 있어요)' : '중계기에 닿지 못했어요. 주소와 인터넷을 확인해 주세요.', 5000));
      $('tgNow').onclick = () => tgCall('now').then((ok) => toast(ok ? '요약을 부탁했어요. 텔레그램을 확인해 주세요. (1분에 한 번)' : '중계기에 닿지 못했어요. 주소와 인터넷을 확인해 주세요.', 5000));
      if (T.hasGemini == null) T.FB.get('tsecret/gemini').then((v) => { T.hasGemini = !!v; T.render(); }, () => { T.hasGemini = false; });
      $('gkOk').onclick = async () => {
        // 키 모양은 따지지 않는다(구글이 키 형식을 바꾸기도 함). 복사할 때 딸려 온 따옴표·띄어쓰기만 빼고, 저장한 뒤 진짜로 불러 봐서 확인
        const v = $('gk').value.replace(/[\s"'`]/g, '');
        if (v.length < 20) return toast('키가 너무 짧아요. 복사한 키를 통째로 붙여 넣어 주세요.');
        await T.save('tsecret/gemini', v); T.hasGemini = true; $('gk').value = ''; T.render();
        toast('저장했어요. 키가 되는지 확인하는 중…');
        const ok = await T.ai.testKey(v);
        toast(ok === true ? '✅ 키가 잘 돼요! 이제 알림장을 붙여 넣으면 퀴즈가 자동으로 만들어져요.' : '⚠️ 저장은 했지만 Gemini 가 이 키를 받지 않았어요: ' + ok, 7000);
      };
      if ($('gkDel')) $('gkDel').onclick = async () => { await T.save('tsecret/gemini', null, '키를 지웠어요.'); T.hasGemini = false; T.render(); };
      $('gr').onchange = () => T.save('meta/grade', $('gr').value ? +$('gr').value : null, $('gr').value ? $('gr').value + '학년으로 저장했어요.' : '학년을 비웠어요.');
      $('cp').onclick = () => navigator.clipboard.writeText(url).then(() => toast('복사했어요!'), () => toast('복사가 막혔어요. 주소를 길게 눌러 복사해 주세요.'));
      $('qrB').onclick = () => showQR(url, true);
      showQR(url, false);
      $('ty').onclick = T.typesManager;
      $('pw').onclick = changePw;
      $('sfx').onclick = () => { SFX.on = !SFX.on; store.set('sfx', SFX.on); T.render(); };
      $('bk').onclick = backup;
      $('rs').onchange = (e) => restore(e.target.files[0]);
      $('csv').onclick = () => T.exportCSV(T.M);
      $('reset').onclick = resetAll;
      $('lo').onclick = T.logout;
    }
  };

  function loadQR() {
    if (window.qrcode) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'vendor/qrcode-generator.js';   // qrcode-generator 1.4.4 (저장소 안 파일)
      s.onload = res; s.onerror = rej; document.head.appendChild(s);
    });
  }
  function showQR(url, big) {
    if (!big && qrCache.url === url && $('qr')) { $('qr').innerHTML = qrCache.svg; return; }   // 한 번 그린 QR은 기억해 둔 그림을 바로 (빈칸 깜빡임 없음)
    loadQR().then(() => {
      const q = window.qrcode(0, 'M'); q.addData(url); q.make();
      const svg = q.createSvgTag({ cellSize: big ? 12 : 4, margin: 2, scalable: true });
      if (big) T.modal('<div class="qr-big"><h2 class="jua">' + esc(T.d.meta.name || '우리반 체크보드') + '</h2><div class="qr-svg">' + svg + '</div><p class="muted">카메라로 찍고 → 내 이름 → PIN 4자리</p><div class="row end"><button class="btn primary" data-close>닫기</button></div></div>', 'wide');
      else { qrCache = { url, svg: q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) }; if ($('qr')) $('qr').innerHTML = qrCache.svg; }
    }, () => { if ($('qr')) $('qr').innerHTML = '<p class="small muted">QR 도구를 불러오지 못했어요 (인터넷 확인).</p>'; });
  }

  function changePw() {
    const m = T.modal('<h3>교사 비밀번호 바꾸기</h3><p class="small muted">바꾸면 다른 기기의 교사 화면은 새 비밀번호로 다시 로그인해야 해요.</p>' +
      '<input type="password" id="p1" placeholder="새 비밀번호 (4자 이상)" style="width:100%;margin-bottom:8px" maxlength="30"><input type="password" id="p2" placeholder="한 번 더" style="width:100%" maxlength="30">' +
      '<div class="row end" style="margin-top:14px"><button class="btn ghost" data-close>취소</button><button class="btn primary" id="ok">바꾸기</button></div>', 'small');
    m.querySelector('#ok').onclick = async () => {
      const a = m.querySelector('#p1').value.trim(), b = m.querySelector('#p2').value.trim();
      if (a.length < 4) return toast('4자 이상으로 정해 주세요.');
      if (a !== b) return toast('두 번 넣은 비밀번호가 달라요.');
      try {
        await T.FB.set('secret/pin', a);           // 규칙: 지금 내 hosts 값이 옛 비밀번호와 같아야 바꿀 수 있다
        await T.FB.set('hosts/' + T.FB.uid, a);
        toast('비밀번호를 바꿨어요.'); m.close();
      } catch (e) { toast('바꾸지 못했어요: ' + (e.code || e.message)); }
    };
  }

  async function backup() {
    const data = {};
    for (const k of KEYS) data[k] = await T.FB.get(k).catch(() => null);
    const name = (T.d.meta.name || '체크보드').replace(/[^\w가-힣 -]/g, '') + '_백업_' + todayStr() + '.json';
    download(name, JSON.stringify({ app: 'classcheck', v: 1, at: Date.now(), data }, null, 1), 'application/json');
    T.FB.set('meta/bkAt', Date.now()).catch(() => {});   // 마지막으로 백업한 때 — 홈의 '백업한 지 n일' 알림이 본다
  }
  T.backup = backup;
  /** 마지막 백업 뒤 며칠 지났나 (한 번도 안 했으면 -1) */
  T.backupAge = () => { const at = +((T.d.meta || {}).bkAt || 0); return at ? Math.floor((Date.now() - at) / 86400000) : -1; };
  async function restore(file) {
    if (!file) return;
    let j;
    try { j = JSON.parse(await file.text()); } catch (e) { return toast('백업 파일을 읽지 못했어요.'); }
    if (!j || j.app !== 'classcheck' || !j.data) return toast('우리반 체크보드 백업 파일이 아니에요.');
    if (!(await ask('백업(' + new Date(j.at).toLocaleString('ko-KR') + ')으로 지금 기록을 모두 바꿀까요?\n지금 기록은 사라져요.', '불러오기', true))) return;
    // 채팅 글·게시판 파일(chatmsg·pfile)은 따로: 예전 규칙에서는 통째로 쓰기가 막혀 있어, 같이 넣으면 불러오기 전체가 실패한다
    if (T.wipeTalk) await T.wipeTalk();
    const up = {}; KEYS.filter((k) => SIDE.indexOf(k) < 0).forEach((k) => { up[k] = j.data[k] == null ? null : j.data[k]; });
    T.upd('', up, '백업을 불러왔어요.').then(async () => {
      // 하나씩 따로 쓴다 — 하나가 막혀도(옛 규칙) 나머지는 들어가게
      const bad = [];
      for (const k of SIDE) { if (j.data[k] == null) continue; try { await T.FB.update('', { [k]: j.data[k] }); } catch (e) { bad.push({ chatmsg: '채팅 글', pfile: '게시판 파일', maniImg: '마니또 사진' }[k] || k); } }
      if (bad.length) toast(bad.join('·') + '은(는) 불러오지 못했어요. 보안 규칙을 새로 게시한 뒤 다시 해 주세요.');
    }).catch(() => {});
  }
  async function resetAll() {
    if (!(await ask('새 학년 초기화: 명단·PIN·체크보드·증빙·모둠·자리·출석부·MKL 장부를 모두 지울까요?\n(MKL을 보관하려면 먼저 💰 MKL → 목표·시즌 → 시즌 종료를 해 두세요)\n교사 비밀번호·체크 종류·MKL 상점·📚 지난 점수 기록은 남아요. 되돌릴 수 없어요.', '다음 단계', true))) return;
    const v = await T.askText('확인을 위해 "초기화"라고 써 주세요', '', 10);
    if (v !== '초기화') return toast('취소했어요.');
    if (T.wipeTalk) await T.wipeTalk();   // 채팅 글·게시판 파일 먼저(방·글 목록이 남아 있을 때)
    const up = {}; RESET.filter((k) => SIDE.indexOf(k) < 0).forEach((k) => { up[k] = null; }); BANK_RESET.forEach((k) => { up['bank/' + k] = null; }); PORTAL_RESET.forEach((k) => { up['portal/' + k] = null; });
    await T.upd('', up, '초기화했어요. 새 명단을 올려 주세요.');
    await T.FB.set('maniImg', null).catch(() => {});   // 🎁 마니또 사진 (옛 규칙이면 조용히 넘어감)
    for (const k of ['proofThumb', 'galpos', 'galhide', 'gheart', 'gcmt']) await T.FB.set(k, null).catch(() => {});   // 🖼️ 작품 전시판 (옛 규칙이면 조용히)
    // 학생 기기 로그인(bind)도 지운다
    await T.FB.set('bind', null).catch(() => {});
  }
})();
