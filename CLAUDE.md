# CLAUDE.md — 우리반 체크보드 (Firebase + GitHub Pages)

학생이 **자기 기기에서 스스로** 과제·가정통신문을 체크하고, 달마다 **모둠 점수**가 자동 계산되며(공개는 교사가 할 때만),
**짝 자리 배치**를 조건에 맞게 자동으로 해 주는 학급 관리 웹앱. 술술체크(sulsul.pe.kr/sulsulcheck)를 모티브로 2026-12에 만들었다.

**MKL WORLD 학급 은행 허브**이기도 하다(2026-12-06~): 명단·학생 PIN·로그인(공통 ID = sid)과 **MKL 코인 장부·상점·앱별 상한**이 여기에 있다.
다른 앱(MKL WORLD=monstudy, 마음 쑥쑥, 골든벨)은 이 프로젝트에 학생 로그인(bind)을 하고 `bank/ledger`에 적립한다. 전체 설계: `wonri-engine/PLAN.md` §5·§6.

## 1. 한눈에 보기

| 파일 | 하는 일 |
|---|---|
| `index.html` + `js/student.js` + `css/student.css` | 학생 화면 (QR → 이름 → PIN(처음이면 직접 정함) → 🚀 바로가기(글쓰기·몽몽 카드섬·골든벨 혼자 연습, 새 탭) + 보드 탭 / 우리 모둠 / 💰 MKL(통장·상점), 증빙 올리기) — 아이들의 **MKL WORLD 접속 허브** |
| `teacher.html` + `js/t-*.js` + `css/teacher.css` | 교사 화면. 교사 비밀번호로 입장 |
| `js/t-core.js` | 교사 화면 뼈대: 로그인, 데이터 듣기(`T.d`), 메뉴 전환, 기준 달(`T.M`), `T.save/T.upd/T.modal` |
| `js/t-boards.js` | ① 체크보드 탭(◀ ▶ 순서 바꾸기)·학생 칸 대리 체크·매일 보드 날짜·증빙 보기/모아보기·마감·보관·수정·삭제·안 한 학생 크게·**체크 종류 관리** |
| `js/t-score.js` | ② 점수: 하루 점수(체크 10점 + 🎁 보너스) 매일 발표·이번 달 누적·큰 화면 발표·CSV |
| `js/t-roster.js` | ③ 명단 올리기(붙여넣기·CSV·xlsx)·PIN·전학·월별 모둠 |
| `js/t-seats.js` | ④ 자리 배치(자동·바꾸기·책상 수 −/＋·저장·기록표·자리로 모둠) |
| `js/t-bank.js` | ⑥ 💰 MKL: 학생 통장(보너스·장부·취소)·구매 신청 승인/반려(효과: 모둠점수·자리 우선권)·상점 관리·앱 상한·반 목표·시즌 종료 |
| `js/bank.js` | 학생·교사 공용 MKL 도구 `window.BANK`: 기본 앱 상한·기본 상점·`earn()`·잔액·기간 키·날 번호(dn). **다른 앱용 쌍둥이: `wonri-engine/v1/bank-client.js`** — 적립 규약을 바꾸면 둘 다 고친다 |
| `js/t-settings.js` | ⑦ 반 이름·QR·비밀번호·백업/복원·새 학년 초기화 |
| `js/seating.js` | 짝 배치 알고리즘 (화면 없음, node 시험 가능) |
| `js/common.js` | 공통 도구 + 명단 읽기 `parseRoster` + 점수 계산 `calcScores/studentRate` + 기본 체크 종류 `DEFAULT_TYPES` + 효과음 `SFX`(음메·냠냠·딩동·슥·뽁·빰빠밤, 파일 없이 WebAudio) + 사진 줄이기 `shrinkImage` |
| `js/fb.js` | Firebase 연결(모듈). 다른 파일은 SDK 대신 `window.FB`만 쓴다 |
| `js/config.js` | `DEFAULT_FB` 연결 코드 (비밀 아님) |
| `setup.html` + `js/setup.js` + `css/setup.css` | 다른 선생님용 Firebase 연결 안내 |
| `database.rules.json` | 보안 규칙 — setup.html이 이 파일을 그대로 복사해 준다 |
| `tools/test.js` | 계산 시험 (배치 12달 연속·명단 읽기·점수) |
| `tools/sim.test.js` | jsdom 화면 시뮬레이션 (교사 1 + 학생 2, 가짜 FB가 규칙 핵심 흉내) |

빌드 도구 없음. 파일을 고치고 푸시하면 GitHub Pages에 그대로 올라간다.
**GitHub Pages는 파일을 최대 10분 캐시한다** → js/css를 고치면 세 html의 `?v=날짜+글자`를 모두 함께 올린다(예 `20261205a` → `20261205b`).

## 2. 상태 흐름

```
학생:  boot ─▶ bind/{uid} 있고 PIN 유효? ─예─▶ main(보드 탭들 + 🏆우리 모둠)
                                      └아니오─▶ pick(이름) ─▶ pinset 있음? ─예─▶ pin(4자리) ─▶ main
                                                                   └아니오─▶ newPin(정하기→한 번 더) ─▶ main
       PIN이 초기화되거나 전학 처리되면 → pick 으로 돌아감
       증빙 필수 보드: [체크] → 증빙 창(사진·링크·메모) → 증빙+체크 함께 저장

교사:  boot ─▶ students 읽힘? ─예─▶ shell(5개 메뉴)
                           └아니오─▶ login (처음이면 비밀번호 정하기)

점수(매일): 교사 화면에서 계산만(비공개) ─[🎁 보너스]…─[📣 학생에게 발표]─▶ pub/{YYYY-MM-DD}
            발표 뒤 점수 변동 → [다시 발표] / [발표 취소] → pub/{날짜} 삭제
            [누적] 그 달 하루 점수 합 ─[📣 누적 발표]─▶ pub/{YYYY-MM}
            학생 '우리 모둠': 오늘까지 가장 최근 하루 발표 + 이 달 누적 발표
자리:       (없음) ─[자동 배치|번호순]─▶ 초안(drafts, 저장 안 됨) ─[자리 바꾸기]…─[저장]─▶ seats/{달}
```

## 3. Firebase 데이터 구조

```
secret/pin                 교사 비밀번호 (아무도 못 읽음)
hosts/{uid}                이 기기가 입력한 비밀번호 → 규칙이 secret/pin과 비교해 '교사'로 인정
meta                       {name: 반 이름, month: 기준 달 'YYYY-MM', grade: 우리 반 학년 1~6, off: 선생님이 정한 쉬는 날 글('2027-03-02 재량휴업일' / 'a~b 겨울방학', 한 줄에 하나), allowOff: true면 쉬는 날에도 체크, hub: {writing|island|bell: false면 숨김, code: 몽몽 카드섬 반 코드 → '../monstudy/?code=' }}   누구나 읽기 (grade 는 MKL WORLD 가 '이보다 낮은 학년은 보상 없음' 기준으로 읽는다 — 설정 메뉴)
types/{tid}                체크 종류 {name, icon(전), done(후), sound, kind, daily, proof, items[], order}   누구나 읽기
                           처음 교사 화면을 열 때 비어 있으면 DEFAULT_TYPES(우유·잔반 통과·과제 제출·가정통신문)로 채움
roster/{sid}               {no, name, active}  sid = 's' + 두 자리 번호           누구나 읽기 (이름 고르기용)
students/{sid}             {g: 'M'|'F'|''}                                       교사만
pins/{sid}                 '1234'   교사만 읽기. 학생은 '아직 없을 때만' 한 번 쓸 수 있음(처음 PIN 정하기)
pinset/{sid}               true     PIN을 정했는지 (학생도 읽음 → 정하기/입력 화면 고르기). pins와 함께 쓰고 함께 지운다
bind/{uid}                 {s: sid, p: pin}  ← 학생이 씀. 규칙이 '쓴 뒤의' pins/{s}와 같을 때만 허락(newData.parent… — PIN 정하기와 한 번에 쓰려고)
boards/{bid}               {title, kind:'hw'|'notice', items:{i1..i5}, memo, date, month, emoji(전), done(후), sound,
                            daily, proof:'none'|'opt'|'req', type, order(작을수록 앞, 새 보드는 맨 앞), closed, archived, created}
                           date = '검사 날짜' — 이날 점수에 들어간다
checks/{bid}/{sid}         {d:true} | {i:{i1:true}} + at + by('s'|'t')   ← 보통 보드
days/{bid}/{YYYY-MM-DD}/{sid}  {d, at, by}                                ← 매일 보드(daily). 학생은 기기 날짜의 '오늘' 칸에 쓴다
proofs/{bid}/{sid}         {at, img:true?, url?, memo?}  증빙 정보(작음 — 교사 화면이 통째로 듣는다)
proofImg/{bid}/{sid}       'data:image/jpeg…'  사진(긴 변 1024px로 줄임, 70만 자 이하). 볼 때만 따로 불러온다
                           학생: bind가 유효할 때 '자기 것만' 읽기/쓰기(checks·days·proofs·proofImg), 마감 보드는 쓰기 금지
months/{달}/groups/{gid}   {name, members:{sid:true}}                           누구나 읽기
bonus/{YYYY-MM-DD}/{id}    {g: 모둠 | s: 학생, pts(-10~10), why, at}            교사만 (학생 보너스는 그 학생 모둠에 더함)
pub/{YYYY-MM-DD}           {at, kind:'day', rows:[{gid,name,members,check,bonusPts,bonus[이유 글],total,rank}]}   누구나 읽기 (교사가 발표할 때만 씀)
pub/{YYYY-MM}              {at, kind:'month', rows:[…, days]}                    이 달 누적 발표
seats/{달}                 {cols, pairs:['s01|s02','s05|'], at}                  교사만
bank/apps/{app}            {name, cap(하루 상한), max(한 번 최대), on, order}      누구나 읽기, 교사만 쓰기   app = check·wonri·writing·goldenbell
bank/ledger/{sid}/{eid}    {app, amt, why, at, day, dn, ref?}                     학생: 자기 것 읽기 + '적립 한 줄 추가'만 / 교사: 전부
bank/ledger/{sid}/u_{eid}  {…, amt: −그 줄 amt, undo: eid}  되돌리기 줄(체크를 풀 때). 학생도 '자기가 받은 그 줄'만 정확히 반대로, 줄마다 한 번
bank/daily/{sid}/{dn}/{app}  그날 그 앱에서 받은 합                              학생: 자기 것, 늘리기만(상한까지)
bank/shop/{item}           {icon, name, price, stock(0=무제한), period:none|week|month, effect:''|groupPoint|seatPick, order, on}   누구나 읽기
bank/sold/{item}/{기간키}   승인된 개수 (기간키: 주=그 주 월요일 날짜, 달='YYYY-MM', none='all')   누구나 읽기
bank/orders/{sid}/{oid}    {item, name, price, at, state:wait|ok|no, pk}          학생: 자기 신청 추가(가격이 상점과 같아야)·대기 중 취소
bank/goal                  {title, target, from, now, at}  반 목표 (now 는 교사 기기가 계산해 올림)   누구나 읽기
bank/perks/{sid}           {seatPick:'YYYY-MM'}  자리선택 우선권                    교사만
bank/season                {last, start}  지난 시즌 이름·뉴 시즌 시작 시각(소급 적립 기준)   누구나 읽기
archive/{시즌}/bank        시즌 종료 때 옮긴 장부·주문·목표                        교사만
```
### MKL 규칙 (보안 규칙이 직접 막는 것)
- 잔액 칸은 없다. 잔액 = 장부 합계(`BANK.balance`). 취소는 지우지 않고 반대 줄을 더한다.
- 학생 적립 한 줄은 **같은 update 안에서** `bank/daily/{sid}/{dn}/{app}` 을 정확히 `옛 값 + amt` 로 올려야 통과하고, 그 값은 `cap` 이하.
  `amt` 는 1 ~ `max`, 앱이 켜져 있어야, `at` 은 서버 시각 ±2분, `app` 은 teacher·shop 불가(교사만).
- **dn(날 번호) = floor((서버 시각 + 9시간) / 하루)**. 규칙에 floor 가 없어서 `dn × 하루 ≤ now + 9시간 < (dn+1) × 하루` 로 확인한다 → 날짜를 지어내 상한을 피할 수 없다. `day`('YYYY-MM-DD')는 보여 주기용.
- 구매 신청은 가격이 상점 가격과 같고 품목이 켜져 있어야 한다. 잔액·재고 확인은 **교사 승인 때**(학생 화면도 미리 막음).
- 체크보드 적립: 학생이 보드를 다 채우면 +1, **다 채운 걸 풀면(잘못 체크) 되돌리기 줄(−)**, 다시 채우면 다시 받음. **선생님 대리 체크도 똑같이**(매일 보드는 '오늘' 칸일 때만). 되돌려도 하루 합계(daily)는 줄지 않음 → 껐다 켜기로 상한을 넘지 못함(대신 잘못 눌렀다 다시 채우면 상한을 하나 더 씀 — 필요하면 선생님 보너스로 보정).
  보드 단위: **매일 보드(우유·잔반)는 하루 한 번**(ref `board:{bid}`, perDay), **한 번짜리 보드(과제·통신문)는 평생 한 번**(ref `board:{bid}:once`). 하루 상한 3.
- 소급 적립(`syncEarn`): 학생 화면이 열릴 때·MKL 설정이 바뀔 때, **오늘·이번 시즌 시작 뒤에** 다 채운 보드인데 MKL이 없으면 조용히 적립(규칙 게시 전·MKL 꺼짐 동안 채운 것 구제). 여러 듣기가 섞여 오므로 0.8초 모았다가 확인.
- 기본 앱 상한·상점은 **교사 화면이 열리면 바로**(t-core) 채운다. bank 읽기가 막히면 = 콘솔의 보안 규칙이 옛것 → 💰 MKL 메뉴에 '규칙 게시' 안내 + 규칙 복사 버튼.
- 학생 화면 MKL 탭의 '규칙 게시' 안내는 장부·상한을 못 읽을 때만. 시즌(bank/season)을 못 읽는 건(규칙이 조금 옛것) 오류로 보지 않는다.
- 학생은 남의 체크를 못 읽는다 → 모둠 점수는 **교사 기기가 계산해서 pub에 올려야만** 학생이 볼 수 있다(개발자도구로도 못 봄). 반 목표 합계(bank/goal/now)도 같은 방식.
- 자리 `pairs`는 글자 `'a|b'`로 저장한다 (Firebase가 배열 속 null을 지워서).
- 통신문 항목 키(i1~i5)는 고쳐도 유지된다. 지운 항목의 체크는 저장할 때 함께 지운다(규칙이 없는 항목 체크를 거절하므로).
- Firebase는 배열을 객체로 돌려주기도 한다 → 읽을 때 `arr()`.

### 점수 (매일 발표 — `dayScores` / `monthScores`)
- **그날 보드** = 검사 날짜(date)가 그날인 보통 보드 + 그날 기록이 하나라도 있는 매일 보드(우유·잔반). 보관한 보드도 센다.
- **체크 점수(만점 10점)** = 모둠원이 그날 채운 칸 ÷ 채워야 할 칸 × 10 (칸: 과제 1, 통신문 항목 수, 매일 보드 1). 모둠 인원이 달라도 공정.
- **보너스** = 그날 bonus 합 (모둠 보너스 + 그 모둠 학생들의 보너스). 이유 버튼: 정리정돈·착한 일·발표 참여·협동·바른 자세·독서 + 직접 쓰기, -1/+1/+2/+3/+5.
- 하루 점수 = 체크 점수 + 보너스 (소수 첫째 자리). 누적 = 그 달 점수가 있는 날(scoreDays)의 하루 점수 합.
- 모둠은 그날이 속한 달의 모둠(months/{달}/groups). 전학(active=false) 학생은 뺀다. 증빙은 점수와 무관(체크만 셈).
- 옛 방식 `calcScores`/`studentRate`(달 달성률)는 CSV 체크표의 학생 달성률에만 쓴다.

### 자리 배치 조건 (`js/seating.js`)
1. 동성 짝: 기준 달 **이전** 기록에서 한 번이라도 짝이었으면 금지
2. 이성 짝: **바로 전** 기록과 같은 짝이면 금지 (두 달 뒤엔 가능)
3. 홀수: 한 명 혼자 — 바로 전에 혼자였던 학생은 제외
4. 남녀 짝 우선(선택): 동성 짝 수를 최소로 (이론상 최소 = 남녀 차이의 절반)
- 책상 수: −/＋로 학생 수보다 여유 있게. 빈 책상은 뒤쪽에 생기고 `'|'`로 저장돼 교실 모양이 남는다. 빈자리로 옮겨 혼자 앉힐 수 있다(그 경우 '지난번에도 혼자' 검사만 적용).
- 방법: 후보가 가장 적은 학생부터 짝을 정하는 백트래킹을 무작위 순서로 여러 번 → 가장 좋은 것. 불가능하면 '가장 적게 어긴' 배치 + 어긴 짝 빨강 표시.
- 성별을 모르는 학생('')은 동성 조건에서 빠진다(연달아 조건만 적용).

## 4. 고칠 때 지킬 것
- 코드 응답은 **전체 파일**로. 주석은 한국어로 "무엇을, 왜".
- 화면 문구는 존댓말, 초등 5학년이 읽을 수 있게.
- 새 Firebase 경로를 만들면 `database.rules.json`과 `tools/sim.test.js`의 가짜 규칙(canRead/canWrite)도 함께 고친다.
- Firebase SDK가 거부하는 것: `undefined` 값, 한 `update` 안에서 겹치는 경로, 키에 `. # $ [ ] /`. 가짜 FB도 똑같이 거부한다.
- 학생 화면에서 PIN·성별·다른 학생 체크를 읽으려 하지 않는다 (규칙이 막음).
- PIN은 교사 명단 표에서 기본으로 가린다(교실 TV 노출 방지).

### 검증 (푸시 전)
1. `node --check js/*.js` + `node tools/test.js` (배치 12달·명단·점수·규칙 JSON)
2. `npm i jsdom` 후 `node tools/sim.test.js` → "모두 통과" (node_modules는 커밋하지 않음) — ⑨ MKL: 적립·상한·위조 거절 6종·보너스·구매·승인·효과·상점 편집·시즌 종료

## 5. 엣지케이스 (처리됨)
- 쉬는 날(주말·공휴일·meta.off) → 학생 체크 단추 잠금·안내, 저장도 막음(`offDay()`, common.js). 공휴일은 2026~2027년 표(설·추석·부처님오신날·선거일·대체공휴일 포함, 우주항공청 월력요항), 표가 없는 해는 양력 공휴일+대체공휴일만 계산 → 음력 명절은 선생님이 설정에 더함. 선생님 대리 체크는 막지 않음. 날짜는 학생 기기 기준
- MKL: 같은 보드 껐다 켜기 → 하루 한 번만 / 상한 넘으면 남은 만큼만, 0이면 '다 모았어요' / 가격 위조 신청 거절 / 신청 중 금액만큼 학생 화면에서 미리 막음 / 잔액 부족·재고 초과 승인은 교사에게 한 번 더 묻기 / 품목 삭제해도 지난 기록 유지 / 시즌 종료는 archive 로 옮기고 상점·상한은 유지 / 새 학년 초기화도 MKL 장부를 비움(상점은 유지)
- 처음 PIN: 1111·1234 같은 쉬운 숫자 거절, 두 번 확인. 이미 정한 학생의 PIN은 다른 기기가 못 덮어씀(규칙)
- 틀린 PIN → 거절·흔들림 / 교사 PIN 초기화 → 예전 기기 자동 로그아웃 → 다음에 새로 정함
- 매일 보드를 '매일 아님'으로 바꾸면(또는 반대로) 기존 체크 기록을 지운다고 묻고 지움
- 증빙 필수 보드도 교사는 증빙 없이 대리 체크 가능 / 학생 사진은 자동으로 줄여서 저장
- 전학 처리 → 학생 화면에서 사라지고 그 기기 로그아웃, 기록·점수 계산에서 제외(기록은 남음)
- 같은 번호로 다시 올리면 같은 학생(체크 기록 유지), 이름만 바뀐 번호는 미리보기에서 경고
- 마감 보드 → 학생 쓰기 규칙 거절, 교사는 계속 고칠 수 있음
- 발표 뒤 점수 변동 → "다시 발표" 안내 / 모둠 없는 학생 → 경고 문구, 그 학생에게 보너스를 주려 하면 막고 안내
- 보드 순서: ◀ ▶를 누르면 보이는 보드 전체에 order를 0,1,2…로 다시 매김 (학생 탭도 같은 순서)
- 자리 저장 뒤 새 학생 → "빈자리에 넣기", 전학 간 학생 자리는 빈자리로
- 성별 없는 명단 → 미리보기에서 안내 / 홀수 인원 → 혼자 앉는 자리(맨 뒤)
- 옛 엑셀 CSV(EUC-KR) 자동 인식, xlsx는 SheetJS를 필요할 때만 불러옴

## 6. 알려진 한계
- 학생 PIN 4자리는 여러 번 시도해 볼 수 있다(속도 제한 없음). 초등 교실용으로 감수.
- 아직 PIN을 안 정한 학생 이름으로 다른 아이가 먼저 PIN을 정할 수 있다 → 교사가 초기화하면 됨. 첫날 다 같이 정하게 안내.
- 영상 파일 증빙은 못 올린다(무료 Firebase에 파일 저장소 없음) → 링크로. 사진은 RTDB에 저장(무료 1GB, 사진 1장 ≈ 100~300KB).
- 매일 보드의 '오늘'은 학생 기기 날짜 기준.
- 교사 비밀번호도 마찬가지 → 4자리 숫자보다 긴 비밀번호 권장.
- 같은 기기를 여러 학생이 쓰면 쓸 때마다 로그아웃해야 한다.
- 글꼴(Pretendard·Jua), QR·엑셀 도구는 CDN에서 불러온다 — 인터넷 필요.
- 학생 화면 📱 휴대폰 대응(2026-12-06): `css/student.css` 끝의 `@media (max-width:560px)`·`(max-width:360px)`·가로 눕힘. 기준 폭 390px — 이름 두 줄, 숫자판·큰 체크 단추·제목 축소, 바로가기 세 칸(그림 위·글자 아래), 상점 두 칸, 증빙 창은 아래에서. 아이패드 크기는 그대로.

## 7. 배포
GitHub Pages: Settings → Pages → Deploy from a branch → `main` / `(root)`.
주소: `https://isbg9493-pixel.github.io/classcheck/` (학생) · `…/teacher.html` (교사) · `…/setup.html` (연결 안내)
내 Firebase 연결 코드를 `js/config.js`의 `DEFAULT_FB`에 넣어 두면 QR 주소가 짧아진다.
