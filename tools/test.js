/**
 * 우리반 체크보드 — 계산 시험 (node tools/test.js)
 *   ① 자리 배치: 12달 연속 배치해도 조건(동성 재조합 금지·이성 연달아 금지·혼자 연달아 금지)을 지키는지
 *   ② 명단 읽기: 머리글 있음/없음, 탭/쉼표, 성별 표기, 중복 번호
 *   ③ 모둠 점수: 과제·통신문 섞어서 달성률 계산
 *   ④ 보안 규칙 JSON 파싱
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/common.js');
const S = require('../js/seating.js');

let fails = 0;
const pend = [];   // 기다려야 하는 시험
const t = (name, fn) => { try { fn(); console.log('  ✓', name); } catch (e) { fails++; console.log('  ✗', name, '\n    ', e.message); } };

console.log('① 자리 배치');
function run(nM, nF, months, label) {
  t(label, () => {
    const st = [];
    for (let i = 0; i < nM; i++) st.push({ sid: 's' + C.pad2(i + 1), g: 'M' });
    for (let i = 0; i < nF; i++) st.push({ sid: 's' + C.pad2(nM + i + 1), g: 'F' });
    const hist = []; let perfectN = 0, worstSame = 0;
    for (let m = 0; m < months; m++) {
      const r = S.makeSeating(st, hist, { seed: 1000 + m });
      // 모든 학생이 딱 한 번씩 앉았는지
      const seen = {}; r.pairs.forEach((p) => p.forEach((x) => { if (x) { assert(!seen[x], '두 번 앉음 ' + x); seen[x] = 1; } }));
      assert.strictEqual(Object.keys(seen).length, st.length, '빠진 학생');
      // 조건 직접 다시 검사
      const v = S.checkPairs(r.pairs, st, hist).filter((x) => x.why);
      assert.strictEqual(v.length, r.violations.length, '검사 결과 불일치');
      if (r.perfect) perfectN++;
      worstSame = Math.max(worstSame, r.sameCount);
      hist.push({ month: '2027-' + C.pad2(m + 1), pairs: r.pairs });
    }
    console.log('     ' + months + '달 중 조건 완벽 ' + perfectN + '달, 동성 짝 최대 ' + worstSame + '쌍');
    assert(perfectN >= Math.min(months, 8), '조건을 지킨 달이 너무 적음');
  });
}
run(9, 9, 12, '남9 여9 (짝수, 같은 수) 12달');
run(10, 8, 12, '남10 여8 (동성 짝 필요) 12달');
run(10, 9, 10, '남10 여9 (홀수 → 한 명 혼자) 10달');
run(14, 10, 10, '남14 여10 10달');
run(3, 2, 1, '5명 소규모');

t('이성 짝 연달아 금지 + 두 달 뒤엔 다시 가능', () => {
  const st = [{ sid: 's01', g: 'M' }, { sid: 's02', g: 'F' }, { sid: 's03', g: 'M' }, { sid: 's04', g: 'F' }];
  const h1 = [{ month: '2027-01', pairs: [['s01', 's02'], ['s03', 's04']] }];
  const r = S.makeSeating(st, h1, { seed: 3 });
  r.pairs.forEach(([a, b]) => assert(!(a === 's01' && b === 's02') && !(a === 's02' && b === 's01')));
  assert(r.perfect && r.sameCount === 0);
  const v = S.checkPairs([['s01', 's02'], ['s03', 's04']], st, h1.concat([{ month: '2027-02', pairs: r.pairs }]));
  assert(v.every((x) => !x.why), '두 달 뒤 같은 이성 짝은 허용');
});
t('동성 짝은 한 번 하면 끝', () => {
  const st = [{ sid: 's01', g: 'M' }, { sid: 's02', g: 'M' }];
  const v = S.checkPairs([['s01', 's02']], st, [{ month: '2027-01', pairs: [['s01', 's02']] }, { month: '2027-02', pairs: [['s01', null], ['s02', null]] }]);
  assert(v[0].why);
});
t('불가능하면 가장 적게 어긴 배치 + 이유', () => {
  const st = [{ sid: 's01', g: 'M' }, { sid: 's02', g: 'M' }];
  const r = S.makeSeating(st, [{ month: '2027-01', pairs: [['s01', 's02']] }], { seed: 1 });
  assert(!r.perfect);
  assert(r.violations.length >= 0);
});
t('자리 → 모둠 (앞뒤 짝 4명)', () => {
  const pairs = [['a', 'b'], ['c', 'd'], ['e', 'f'], ['g', 'h'], ['i', 'j'], ['k', null]];
  const g = S.seatsToGroups(pairs, 2);
  assert.strictEqual(g.reduce((n, x) => n + x.length, 0), 11);
  // 👑 모둠 안 번호 순서로 나온다 — 칠판을 볼 때  4 3 / 2 1  (앞줄 a b, 뒷줄 e f → 1번 f · 2번 e · 3번 b · 4번 a)
  assert.deepStrictEqual(g[0], ['f', 'e', 'b', 'a']);
});
t('🗂️ 쪽지 줄에서 제출 기한 고르기 (PORTAL.dueOf)', () => {
  const P = require('../js/portal.js'), T0 = '2026-12-14';
  const line = '◁ [제출] 2026학년도 정보통신윤리교육 실적(2차) 제출 안내(수정) (12/8/박광호) 12/15(화)~12.23.(수) 교육행정데이터 통합관리시스템 제출';
  assert.deepStrictEqual(P.dueOf(line, T0), { date: '2026-12-23', start: '2026-12-15' });   // 기간이면 끝 날, 보낸 날(12/8)은 빼기
  assert.deepStrictEqual(P.dueOf(line.replace('박광호', '○○'), T0), { date: '2026-12-23', start: '2026-12-15' });   // 이름을 가린 뒤에도
  assert.strictEqual(P.dueOf('12월 18일(금)까지 교과 세특 입력', T0).date, '2026-12-18');
  assert.strictEqual(P.dueOf('12.31.(목) 17:00까지 제출, 12/10 회의', T0).date, '2026-12-31');   // '까지' 앞 날짜
  assert.strictEqual(P.dueOf('2026-12-23까지 제출', T0).date, '2026-12-23');
  assert.strictEqual(P.dueOf('방학 중 1/5~1/9 방과후', T0).date, '2027-01-09');   // 1~2월은 다음 해
  assert.strictEqual(P.dueOf('1~2학년 12/19까지', T0).date, '2026-12-19');
  assert.strictEqual(P.dueOf('(12/9/김교무) 안내만', T0), null);
});
t('🪑 자리대로 모둠 안 번호 (뒷줄 오른쪽 = 1번)', () => {
  // 한 줄에 짝 2개(cols 2), 첫 줄이 칠판 쪽. 모둠 A = 왼쪽 세로줄 두 짝(4인), 모둠 B = 오른쪽 세로줄 세 줄에 5명(맨 앞은 혼자)
  const pairs = [['a4', 'a3'], ['b5', null], ['a2', 'a1'], ['b4', 'b3'], [null, null], ['b2', 'b1']];
  assert.deepStrictEqual(S.ordBySeats(['a3', 'a1', 'a4', 'a2'], pairs, 2).ord, ['a1', 'a2', 'a3', 'a4']);
  assert.deepStrictEqual(S.ordBySeats(['b5', 'b1', 'b3', 'b2', 'b4'], pairs, 2).ord, ['b1', 'b2', 'b3', 'b4', 'b5']);   // 5 / 4 3 / 2 1
  assert.deepStrictEqual(S.ordBySeats(['a1', 'zz'], pairs, 2), { ord: ['a1'], noSeat: ['zz'] });
});
t('👑 모둠장: 번호순으로 등교일마다 돌아가고 결석이면 다음 번호', () => {
  const C = require('../js/common.js');
  const roster = { s01: { no: 1 }, s02: { no: 2 }, s03: { no: 3 }, s04: { no: 4 }, s05: { no: 5, active: false } };
  const g = { members: { s01: true, s02: true, s03: true, s04: true, s05: true }, ord: 's03,s01,s09' };
  assert.deepStrictEqual(C.groupOrd(g, roster), ['s03', 's01', 's02', 's04']);   // 순서에 있는 모둠원 먼저, 나머지는 번호순, 전학·없는 학생은 뺌
  // 2026-12-01(화) 첫 등교일 = 1번, 12-02 = 2번, 주말(12-05·06)은 건너뛰고 12-07(월) = 5번째 등교일 → 다시 1번
  assert.strictEqual(C.schoolIdx('2026-12-01', {}), 0);
  assert.strictEqual(C.schoolIdx('2026-12-07', {}), 4);
  assert.strictEqual(C.leaderOf(g, roster, '2026-12-01', {}), 's03');
  assert.strictEqual(C.leaderOf(g, roster, '2026-12-02', {}), 's01');
  assert.strictEqual(C.leaderOf(g, roster, '2026-12-07', {}), 's03');
  assert.strictEqual(C.schoolIdx('2026-12-07', { off: '2026-12-04 재량휴업일' }), 3);   // 선생님이 정한 쉬는 날도 건너뜀
  const att = { '2026-12-02': { s01: { t: 'abs', r: 'sick' }, s02: { t: 'late', r: 'sick' } } };
  assert.strictEqual(C.leaderOf(g, roster, '2026-12-02', {}, att), 's02');   // 결석이면 다음 번호(지각은 그대로)
  const all = { '2026-12-02': { s01: { t: 'abs', r: 'sick' }, s02: { t: 'abs', r: 'sick' }, s03: { t: 'abs', r: 'sick' }, s04: { t: 'abs', r: 'sick' } } };
  assert.strictEqual(C.leaderOf(g, roster, '2026-12-02', {}, all), null);
});

console.log('② 명단 읽기');
t('머리글(순서 바뀜) + 탭', () => {
  const r = C.parseRoster('이름\t번호\t성별\t모둠\n김하늘\t1\t여\t1\n박바다\t2\t남자\t2\n');
  assert.deepStrictEqual(r.rows.map((x) => [x.no, x.name, x.g, x.grp]), [[1, '김하늘', 'F', '1'], [2, '박바다', 'M', '2']]);
});
t('머리글 없음 + 쉼표', () => {
  const r = C.parseRoster('3,이산,M\n1,"최, 별",f');
  assert.deepStrictEqual(r.rows.map((x) => [x.no, x.name, x.g]), [[1, '최, 별', 'F'], [3, '이산', 'M']]);
});
t('중복 번호·빈 이름 오류', () => {
  const r = C.parseRoster('1,가\n1,나\n2,');
  assert.strictEqual(r.rows.length, 1); assert.strictEqual(r.errors.length, 2);
});

console.log('③ 모둠 점수');
t('과제 + 통신문 달성률', () => {
  const boards = {
    b1: { kind: 'hw', month: '2027-03' },
    b2: { kind: 'notice', month: '2027-03', items: { i1: '동의서', i2: '설문' } },
    b3: { kind: 'hw', month: '2027-04' }
  };
  const roster = { s01: { name: '가' }, s02: { name: '나' }, s03: { name: '다', active: false } };
  const checks = { b1: { s01: { d: true } }, b2: { s01: { i: { i1: true, i2: true } }, s02: { i: { i1: true } } }, b3: { s02: { d: true } } };
  const groups = { g1: { name: '1모둠', members: { s01: true, s03: true } }, g2: { name: '2모둠', members: { s02: true } } };
  const r = C.calcScores(boards, checks, groups, roster, '2027-03');
  assert.strictEqual(r[0].name, '1모둠'); assert.strictEqual(r[0].rate, 100); assert.strictEqual(r[1].rate, 33.3);
  assert.deepStrictEqual(r[0].members, ['가']);
});

t('매일 보드: 기록 있는 날마다 1칸', () => {
  const boards = { m: { kind: 'hw', daily: true, month: '2027-02' }, h: { kind: 'hw', month: '2027-03' } };
  const days = { m: { '2027-03-02': { s01: { d: true } }, '2027-03-03': { s02: { d: true } }, '2027-04-01': { s01: { d: true } } } };
  const roster = { s01: { name: '가' }, s02: { name: '나' } };
  const groups = { g1: { name: 'A', members: { s01: true, s02: true } } };
  const r = C.calcScores(boards, { h: { s01: { d: true } } }, groups, roster, '2027-03', days);
  // 3월: 매일 2일×2명=4칸(가 1, 나 1) + 과제 2칸(가 1) → 3/6
  assert.strictEqual(r[0].got, 3); assert.strictEqual(r[0].max, 6);
  assert.strictEqual(C.studentRate(boards, { h: { s01: { d: true } } }, days, 's01', '2027-03'), 67);
});

t('하루 점수: 체크 10점 만점 + 보너스, 누적', () => {
  const boards = { m: { kind: 'hw', daily: true }, h: { kind: 'hw', date: '2027-03-02', month: '2027-03' }, x: { kind: 'hw', date: '2027-03-03', month: '2027-03' } };
  const days = { m: { '2027-03-02': { s01: { d: true }, s02: { d: true } } } };
  const checks = { h: { s01: { d: true } } };
  const roster = { s01: { name: '가' }, s02: { name: '나' }, s03: { name: '다' } };
  const groups = { g1: { name: 'A', members: { s01: true, s02: true } }, g2: { name: 'B', members: { s03: true } } };
  const bonus = { '2027-03-02': { b1: { s: 's03', pts: 3, why: '착한 일' }, b2: { g: 'g1', pts: 1, why: '정리정돈' } } };
  const r = C.dayScores(boards, checks, days, groups, roster, bonus['2027-03-02'], '2027-03-02');
  const A = r.find((x) => x.gid === 'g1'), Bg = r.find((x) => x.gid === 'g2');
  // A: 우유 2/2 + 과제 1/2 = 3/4 → 7.5 + 보너스 1 = 8.5 / B: 0/2 → 0 + 3 = 3
  assert.strictEqual(A.check, 7.5); assert.strictEqual(A.total, 8.5); assert.strictEqual(Bg.total, 3); assert.strictEqual(r[0].gid, 'g1');
  const mo = C.monthScores(boards, checks, days, groups, roster, bonus, '2027-03');
  assert.deepStrictEqual(mo.days, ['2027-03-02', '2027-03-03']);   // 3일 보드는 아무도 안 했어도 검사 날짜라 들어감
  assert.strictEqual(mo.rows.find((x) => x.gid === 'g1').total, 8.5);
});
t('🤒 결석한 학생은 하루 점수 계산에서 빠짐 · 지각은 그대로', () => {
  const boards = { h: { kind: 'hw', date: '2027-03-02', month: '2027-03' } };
  const roster = { s01: { name: '가' }, s02: { name: '나' } };
  const groups = { g1: { name: 'A', members: { s01: true, s02: true } } };
  const checks = { h: { s01: { d: true } } };
  const no = C.dayScores(boards, checks, {}, groups, roster, {}, '2027-03-02')[0];
  assert.strictEqual(no.check, 5);
  const att = { '2027-03-02': { s02: { t: 'abs', r: 'sick', at: 1 } } };
  const r = C.dayScores(boards, checks, {}, groups, roster, {}, '2027-03-02', att)[0];
  assert.strictEqual(r.check, 10); assert.strictEqual(r.abs, 1); assert.strictEqual(r.max, 1);
  const late = C.dayScores(boards, checks, {}, groups, roster, {}, '2027-03-02', { '2027-03-02': { s02: { t: 'late', r: 'sick', at: 1 } } })[0];
  assert.strictEqual(late.check, 5); assert.strictEqual(late.abs, 0);
  assert.strictEqual(C.attLabel(att['2027-03-02'].s02), '질병결석'); assert.strictEqual(C.attShort({ t: 'abs', r: 'ok' }), '인결');
  assert.strictEqual(C.monthScores(boards, checks, {}, groups, roster, {}, '2027-03', att).rows[0].total, 10);
});
t('🔗 보드 링크 읽기', () => {
  assert.deepStrictEqual(C.boardLinks({ links: { l2: { n: 'B', u: 'https://b' }, l1: { n: 'A', u: 'https://a' }, l3: { n: '', u: '' } } }).map((x) => x.n), ['A', 'B']);
  assert.deepStrictEqual(C.boardLinks({}), []);
});
t('보드 순서', () => {
  const l = [{ created: 1 }, { created: 3 }, { order: 1, created: 0 }, { order: -1, created: 2 }].sort(C.boardSort);
  assert.deepStrictEqual(l.map((x) => x.created), [2, 0, 3, 1]);
});

console.log('④ 보안 규칙');
t('database.rules.json 파싱', () => { JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'database.rules.json'), 'utf8')); });

console.log('⑤ 📄 결석신고서 (t-attdoc.js)');
global.window = global.window || global; Object.assign(global, { attOf: C.attOf, pad2: C.pad2, absentOn: C.absentOn });
require('../js/t-attdoc.js');
const D = global.window.ATTDOC;
const off = (d) => !!C.offDay(d, {});
const ab = (r, why) => ({ t: 'abs', r, why });
t('묶기: 주말을 끼고 이어지면 한 장 · 사유가 다르거나 사이에 학교 간 날이 있으면 따로 · 달을 넘겨도 한 장', () => {
  const att = {
    '2026-11-27': { s01: ab('sick', '감기') }, '2026-11-30': { s01: ab('sick', '감기') }, '2026-12-01': { s01: ab('sick', '감기') },   // 금·월·화
    '2026-12-02': { s01: ab('etc', '감기'), s02: { t: 'late', r: 'sick' } }, '2026-12-04': { s01: ab('etc', '감기') },
  };
  const g = D.groups(att, ['s01', 's02'], off);
  assert.deepStrictEqual(g.map((x) => [x.r, x.days.length]), [['sick', 3], ['etc', 1], ['etc', 1]]);
});
t('제출 날짜: 다음 등교일 · 주말·공휴일·쉬는 날 건너뜀 · 이어진 다른 결석도 건너뜀 · 지각은 등교', () => {
  const one = (days, more, meta) => { const att = Object.assign({}, more); days.forEach((d) => { att[d] = { s01: ab('sick', '감기') }; });
    return D.returnDay(att, { sid: 's01', days }, (d) => !!C.offDay(d, meta || {})); };
  assert.strictEqual(one(['2026-12-08']), '2026-12-09');
  assert.strictEqual(one(['2026-12-18']), '2026-12-21');            // 금 → 월
  assert.strictEqual(one(['2026-12-24']), '2026-12-28');            // 성탄절(금)·주말
  assert.strictEqual(one(['2026-12-08'], { '2026-12-09': { s01: ab('etc', '가정 사정') }, '2026-12-10': { s01: { t: 'late', r: 'sick' } } }), '2026-12-10');
  assert.strictEqual(one(['2026-12-08'], {}, { off: '2026-12-09 재량휴업일' }), '2026-12-10');
});
t('보호자 명단: 칸 제목 찾기 · 이름이 안 맞으면 빈칸 · 없는 번호', () => {
  const r = D.parseGuardians([['5-1 명단'], ['번호', '학생 이름', '보호자 전화번호', '보호자 성명'], ['1', '가나다', '010', '라마바'], ['2', '사아자', '', '차카타']]);
  assert.strictEqual(r.err, '');
  assert.deepStrictEqual(D.guardOf(r.map, { no: 1, name: '가나다' }), { v: '라마바', bad: '' });
  assert.strictEqual(D.guardOf(r.map, { no: 2, name: '다른이' }).v, '');
  assert.strictEqual(D.guardOf(r.map, { no: 3, name: '없음' }).bad, '명단에 없음');
  assert(D.parseGuardians([['이름'], ['가']]).err);
});
t('양식 채우기: 두 장 · 빈칸 표시가 안 남음 · 특수문자 · 쪽 설정은 한 번', () => {
  const zip = require('../vendor/jszip.min.js');
  const mk = (r, why, no) => D.values({ g: { sid: 's0' + no, r, why, days: ['2026-12-07', '2026-12-08'] }, s: { no, name: '가나다' }, guard: no === 1 ? '라마바' : '', grade: '5', ban: '1', teacher: '', date: '' });
  pend.push(D.makeHwpx(zip, fs.readFileSync(path.join(__dirname, '..', 'forms', 'absence.hwpx')), [mk('sick', '감기 <고열> & 기침', 1), mk('unexc', '', 2)]).then(async (u) => {
    if (process.env.ATTDOC_OUT) fs.writeFileSync(process.env.ATTDOC_OUT, u);
    const x = await (await zip.loadAsync(u)).file('Contents/section0.xml').async('string');
    assert(!/\{\{/.test(x) && !/undefined/.test(x), '빈칸 표시가 남음');
    assert.strictEqual(x.split('<hp:secPr ').length, 2); assert.strictEqual(x.split('담임확인서').length, 3);
    assert(x.includes('감기 &lt;고열&gt; &amp; 기침') && x.includes('라마바') && x.split('○</hp:t>').length === 3);
    const ids = x.match(/<hp:(?:rect|line|tbl) id="\d+"/g).map((s) => s.match(/\d+/)[0]); assert.strictEqual(new Set(ids).size, ids.length, '번호 겹침');
    assert.strictEqual(Buffer.from(u.slice(30, 38)).toString(), 'mimetype'); assert.strictEqual(u[8], 0, 'mimetype 은 압축 없이');
  }));
});

t('담임확인서 확인 방법: 기본 전화통화 · 출석인정결석 + 법정감염병은 진료확인서 · 고친 값 · 줄이 안 밀림(26칸)', () => {
  const g = (r, why) => ({ sid: 's01', r, why, days: ['2026-12-07'] }), v = (gg, how) => D.values({ g: gg, s: { no: 1, name: '가나다' }, date: '', how });
  const w = (x) => Array.from(x).reduce((n, c) => n + (/[\u0000-\u00ff]/.test(c) ? 1 : 2), 0);
  assert.strictEqual(v(g('sick', '감기')).확인구분, ' 전화통화 ');
  assert.strictEqual(v(g('sick', '독감')).확인구분, ' 전화통화 ');             // 질병결석은 병 이름이 있어도 전화통화
  assert.strictEqual(v(g('unexc', '')).확인구분, ' 전화통화 ');
  assert.strictEqual(v(g('ok', '가족 경조사')).확인구분, ' 전화통화 ');
  ['법정감염병(A형 독감)', '코로나19 확진', '수두', '인플루엔자'].forEach((why) => assert.strictEqual(v(g('ok', why)).확인구분, ' 진료확인서 ', why));
  assert.strictEqual(v(g('ok', '독감'), '문자').확인구분, ' 문자 ');
  assert.strictEqual(v(g('sick', '감기'), '').확인구분.trim(), '');             // 지우면 빈칸
  [['sick', '감기'], ['ok', '법정감염병(A형 독감)'], ['ok', '수두'], ['etc', '아주 아주 긴 가정 사정으로 인한 결석']].forEach(([r, why]) => ['', '문자', '전화통화', '진료확인서', '가나다라마바'].forEach((how) => {
    const x = v(g(r, why), how || undefined); assert(w(x.확인사유) + w(x.확인구분) <= 27, r + why + how + ' 줄 밀림 ' + (w(x.확인사유) + w(x.확인구분)));
  }));
});

// 📨 텔레그램 알림 중계기(gas/notify.gs): 구글 도구를 가짜로 끼워 진짜 파일을 그대로 돌린다 — 계산(무엇을 보낼지)과 10분마다 도는 흐름
{
  const vm = require('vm'), src = fs.readFileSync(path.join(__dirname, '..', 'gas', 'notify.gs'), 'utf8');
  /** 가짜 구글 앱스 스크립트 한 벌. db = Firebase 내용, clock = {t: Date}, opt.pin = 진짜 교사 비밀번호 */
  const gas = (db, clock, props, opt) => {
    opt = opt || {};
    const P = Object.assign({ TG_TOKEN: 'TOK', TG_CHAT: '111', FB_CODE: 'key.proj.asia-southeast1', T_PW: 'pw1234', APP_URL: 'https://x.github.io/classcheck' }, props || {});
    const cache = {}, sent = [], reads = [], hosts = {};
    const res = (code, body) => ({ getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)) });
    const at = (pth) => pth.split('/').reduce((o, k) => (o == null ? null : o[k]), db);
    const fmt = (d, tz, f) => { const k = new Date(d.getTime() + 9 * 3600000), p2 = (n) => String(n).padStart(2, '0');
      return f === 'u' ? String(k.getUTCDay() || 7) : f === 'HH:mm' ? p2(k.getUTCHours()) + ':' + p2(k.getUTCMinutes()) : k.toISOString().slice(0, 10); };
    const ctx = {
      console: { log() {}, warn() {}, error() {} }, JSON, Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t.getTime()); } static now() { return clock.t.getTime(); } },
      PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in P ? P[k] : null), setProperty: (k, v) => { P[k] = String(v); } }) },
      CacheService: { getScriptCache: () => ({ get: (k) => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = v; }, remove: (k) => { delete cache[k]; } }) },
      Utilities: { formatDate: fmt },
      ContentService: { createTextOutput: (x) => x },
      ScriptApp: {},
      UrlFetchApp: { fetch: (url, o) => {
        o = o || {};
        if (/accounts:signUp/.test(url)) return res(200, { idToken: 'ID1', refreshToken: 'R1', localId: 'gasUID' });
        if (/securetoken/.test(url)) return res(200, { id_token: 'ID2', refresh_token: 'R1', user_id: 'gasUID' });
        if (/api\.telegram\.org/.test(url)) { if (opt.tgDown) return res(500, 'down'); sent.push(JSON.parse(o.payload)); return res(200, { ok: true }); }
        const m = url.match(/firebasedatabase\.app\/(.*)\.json\?auth=([^&]*)(&shallow=true)?/);
        if (!m) throw new Error('모르는 주소 ' + url);
        if (o.method === 'put') { hosts[m[1].replace('hosts/', '')] = JSON.parse(o.payload); return res(200, o.payload); }
        reads.push(m[1]);
        if (hosts.gasUID !== (opt.pin || 'pw1234')) return res(401, { error: 'Permission denied' });   // 규칙: hosts 값이 교사 비밀번호와 같아야 읽힘
        const v = at(m[1]);
        return res(200, v == null ? null : m[3] ? Object.keys(v).reduce((a, k) => { a[k] = true; return a; }, {}) : v);
      } }
    };
    vm.createContext(ctx); vm.runInContext(src, ctx);
    return { g: ctx, P, sent, reads, hosts, cache };
  };
  const KST = (ds, hm) => new Date(ds + 'T' + hm + ':00+09:00');
  const DAY = '2026-12-24';   // 목요일
  const mkdb = () => ({
    tsecret: { tg: {} },
    tasks: {
      a: { k: 'task', title: '정보보안 점검표 제출', date: '2026-12-22', to: '교육지원청', what: '붙임 서식 <비공개>', at: 1 },
      b: { k: 'task', title: '방과후 수요조사 회신', date: DAY, at: 2 },
      c: { k: 'task', title: '생기부 점검', date: '2026-12-30', to: '교무부', at: 3 },
      d: { k: 'task', title: '끝낸 일', date: DAY, done: 5, at: 4 },
      e: { k: 'task', title: '먼 일', date: '2027-02-01', at: 5 },
      f: { k: 'ev', title: '교직원 회의', date: DAY, time: '15:30', place: '시청각실', at: 6 },
      g: { k: 'ev', title: '내일 연수', date: '2026-12-25', at: 7 }
    },
    bank: { orders: { s01: { o1: { item: 'seat', name: '자리 선택권', state: 'wait', at: 1 }, o0: { item: 'x', name: '간식', state: 'ok', at: 1 } }, s02: { o2: { item: 'dj', name: 'DJ 신청곡', state: 'wait', song: '비밀 노래', at: 1 } } } },
    portal: { chat: { r1: { name: '김철수와 친구들', st: 'wait', by: 's03', m: { s03: true } }, r2: { name: '열린 방', st: 'open', by: 't' } },
      suggest: { s04: { g1: { text: '자리 바꿔 주세요 비밀', at: 1 }, g2: { text: '답한 글', re: '네', at: 1 } } } },
    boards: {
      B1: { title: '잔반 통과', daily: true, dual: true, dualFrom: '2026-12-01' },
      B2: { title: '독서록', dual: true, dualAt: 100, date: DAY },
      B3: { title: '보관한 보드', dual: true, archived: true },
      B4: { title: '통신문', dual: true, kind: 'notice' },
      B5: { title: '보통 과제', date: DAY }
    },
    days: { B1: { [DAY]: { s01: { d: true, at: 9 }, s02: { d: true, t: true, at: 9 }, s05: { d: true, at: 9 } } } },
    checks: { B2: { s01: { d: true, at: 200 }, s03: { d: true, at: 50 } }, B3: { s01: { d: true, at: 200 } }, B4: { s01: { d: true } }, B5: { s02: { d: true, at: 1 } } },
    months: { '2026-12': { groups: { g1: { name: '1모둠' } } } }
  });

  t('중계기: 설정 다듬기 · 할 일 묶음 · 날짜 글', () => {
    const { g } = gas(mkdb(), { t: KST(DAY, '08:00') });
    const c = g.cfgOf(null);
    assert(c.on.task && c.on.pub && c.am === '08:10' && c.pm === '14:40' && c.mode === 'now');
    const c2 = g.cfgOf({ on: { box: false }, am: '7시', mode: 'times', times: '15:00,abc,09:40' });
    assert(c2.on.box === false && c2.on.task && c2.am === '08:10' && c2.mode === 'times'); assert.strictEqual(c2.times.join(), '09:40,15:00');
    assert.strictEqual(g.addDays('2026-12-28', 7), '2027-01-04'); assert.strictEqual(g.md('2026-12-30'), '12/30(수)');
    const P = g.taskParts(mkdb().tasks, DAY);
    assert.strictEqual(P.late.map((x) => x.title).join(), '정보보안 점검표 제출'); assert.strictEqual(P.td.map((x) => x.title).join(), '방과후 수요조사 회신');
    assert.strictEqual(P.wk.map((x) => x.title).join(), '생기부 점검'); assert.strictEqual(P.ev.map((x) => x.title).join(), '교직원 회의');
    assert.strictEqual(g.slotOf(['09:40', '12:40'], '09:39'), ''); assert.strictEqual(g.slotOf(['09:40', '12:40'], '12:45'), '12:40');
  });
  t('중계기: 아침 요약 — 할 일은 제목·기한·제출처, 신청은 품목·건수만 (학생 이름·글 내용 없음)', () => {
    const db = mkdb(), G = gas(db, { t: KST(DAY, '08:10') });
    G.g.tick();
    assert.strictEqual(G.sent.length, 1); const m = G.sent[0].text;
    assert(G.sent[0].chat_id === '111' && /12\/24\(목\) 체크보드 아침 요약/.test(m));
    assert(/기한 지남\n · 12\/22\(화\) 정보보안 점검표 제출 → 교육지원청/.test(m) && /오늘까지\n · 방과후 수요조사 회신/.test(m) && /7일 안\n · 12\/30\(수\) 생기부 점검 → 교무부/.test(m), m);
    assert(/15:30 교직원 회의 \(시청각실\)/.test(m) && !/끝낸 일|먼 일|내일 연수/.test(m));
    assert(/구매 신청 <b>2건<\/b>: 자리 선택권, DJ 신청곡/.test(m) && /채팅방 신청 <b>1건<\/b>/.test(m) && /건의함 새 글 <b>1건<\/b>/.test(m) && /확인·승인 대기 <b>3명<\/b>: 잔반 통과 2명 · 독서록 1명/.test(m), m);
    assert(!/비밀|김철수|s0\d|간식|보관한|통신문|비공개/.test(m), '보내면 안 되는 글이 들어감: ' + m);
    assert(/teacher\.html\?fb=key\.proj\.asia-southeast1">체크보드 열기/.test(m));
    assert.strictEqual(G.hosts.gasUID, 'pw1234'); assert.strictEqual(G.P.FB_REFRESH, 'R1'); assert.strictEqual(G.P.AM_DAY, DAY);
  });
  t('중계기: 낮 — 새로 들어온 것만 · 같은 것은 다시 안 보냄 · 처리되면 잊음', () => {
    const db = mkdb(), clock = { t: KST(DAY, '08:10') }, G = gas(db, clock);
    G.g.tick(); assert.strictEqual(G.sent.length, 1);
    clock.t = KST(DAY, '08:20'); G.g.tick(); assert.strictEqual(G.sent.length, 1, '아침에 알린 것을 또 보냄');
    db.bank.orders.s03 = { o9: { name: '자리 선택권', state: 'wait' } }; db.days.B1[DAY].s07 = { d: true, at: 9 };
    clock.t = KST(DAY, '08:30'); G.g.tick();
    assert.strictEqual(G.sent.length, 2); const m = G.sent[1].text;
    assert(/새 알림<\/b> \(08:30\)/.test(m) && /구매 신청 <b>1건<\/b>: 자리 선택권/.test(m) && /확인·승인 대기 <b>1명<\/b>: 잔반 통과 1명/.test(m) && /모두 9건/.test(m) && !/채팅|건의/.test(m), m);
    clock.t = KST(DAY, '08:40'); G.g.tick(); assert.strictEqual(G.sent.length, 2);
    db.bank.orders.s03.o9.state = 'ok'; clock.t = KST(DAY, '08:50'); G.g.tick(); assert.strictEqual(G.sent.length, 2, '승인한 것은 알림 없음');
    assert.strictEqual(G.P.SEEN.split(',').length, 8);
  });
  t('중계기: 끈 항목은 읽지도 보내지도 않음 · 아무것도 없으면 조용히', () => {
    const db = mkdb(); db.tsecret.tg = { on: { task: false, ev: false, order: false, dual: false, pub: false } };
    const G = gas(db, { t: KST(DAY, '08:10') }); G.g.tick();
    const m = G.sent[0].text;
    assert(!/할 일|일정|구매|확인/.test(m) && /채팅방 신청/.test(m) && /건의함/.test(m), m);
    assert(G.reads.indexOf('tasks') < 0 && G.reads.indexOf('bank/orders') < 0 && G.reads.indexOf('boards') < 0, '끈 항목을 읽음: ' + G.reads.join());
    const G2 = gas({ tsecret: {} }, { t: KST(DAY, '08:10') }); G2.g.tick();
    assert.strictEqual(G2.sent.length, 0); assert.strictEqual(G2.P.AM_DAY, DAY);
  });
  t('중계기: 정한 시각에만 모아서 · 주말·밤에는 쉼', () => {
    const db = mkdb(); db.tsecret.tg = { mode: 'times', times: '10:30,12:40', on: { pub: false } };
    const clock = { t: KST(DAY, '08:10') }, G = gas(db, clock);
    G.g.tick(); assert.strictEqual(G.sent.length, 1);
    db.bank.orders.s03 = { o9: { name: '간식', state: 'wait' } };
    clock.t = KST(DAY, '09:00'); G.g.tick(); clock.t = KST(DAY, '10:20'); G.g.tick(); assert.strictEqual(G.sent.length, 1, '정한 시각 전에 보냄');
    clock.t = KST(DAY, '10:31'); G.g.tick(); assert.strictEqual(G.sent.length, 2); assert(/간식/.test(G.sent[1].text));
    db.bank.orders.s04 = { o8: { name: '간식', state: 'wait' } };
    clock.t = KST(DAY, '10:41'); G.g.tick(); clock.t = KST(DAY, '12:30'); G.g.tick(); assert.strictEqual(G.sent.length, 2);
    clock.t = KST(DAY, '12:50'); G.g.tick(); assert.strictEqual(G.sent.length, 3);
    const n0 = G.reads.length;
    clock.t = KST('2026-12-26', '10:31'); G.g.tick(); clock.t = KST(DAY, '21:00'); G.g.tick(); clock.t = KST(DAY, '06:30'); G.g.tick();
    assert.strictEqual(G.reads.length, n0, '주말·밤에 Firebase 를 읽음'); assert.strictEqual(G.sent.length, 3);
  });
  t('중계기: 점수 발표 안 함 — 오늘 체크가 있고 발표가 없을 때 하루 한 번', () => {
    const db = mkdb(); db.tsecret.tg = { on: { task: false, ev: false, order: false, chat: false, box: false, dual: false } };
    const clock = { t: KST(DAY, '14:30') }, G = gas(db, clock);
    G.g.tick(); assert.strictEqual(G.sent.length, 0);
    clock.t = KST(DAY, '14:40'); G.g.tick(); assert.strictEqual(G.sent.length, 1); assert(/모둠 점수를 아직 발표하지 않았어요/.test(G.sent[0].text));
    clock.t = KST(DAY, '14:50'); G.g.tick(); assert.strictEqual(G.sent.length, 1);
    const db2 = mkdb(); db2.tsecret.tg = db.tsecret.tg; db2.pub = { [DAY]: { at: 1 } };
    const G2 = gas(db2, { t: KST(DAY, '14:40') }); G2.g.tick(); assert.strictEqual(G2.sent.length, 0, '발표했는데 보냄');
    const db3 = mkdb(); db3.tsecret.tg = db.tsecret.tg; db3.days = {}; db3.checks = {};
    const G3 = gas(db3, { t: KST(DAY, '14:40') }); G3.g.tick(); assert.strictEqual(G3.sent.length, 0, '오늘 체크가 없는데 보냄');
  });
  t('중계기: 교사 비밀번호가 다르면 하루 한 번만 안내 · 텔레그램이 막히면 다음에 다시', () => {
    const clock = { t: KST(DAY, '09:00') }, G = gas(mkdb(), clock, {}, { pin: '바뀐비번' });
    G.g.tick(); clock.t = KST(DAY, '09:10'); G.g.tick();
    assert.strictEqual(G.sent.length, 1); assert(/알림이 멈췄어요/.test(G.sent[0].text) && /T_PW/.test(G.sent[0].text));
    const db = mkdb(), c2 = { t: KST(DAY, '09:00') }, o = { tgDown: true }, G2 = gas(db, c2, { AM_DAY: DAY }, o);
    G2.g.tick(); assert(!G2.P.SEEN, '못 보냈는데 본 것으로 기억함');
    o.tgDown = false; G2.P.ERR_DAY = ''; c2.t = KST(DAY, '09:10'); G2.g.tick();
    assert.strictEqual(G2.sent.length, 1); assert(/구매 신청 <b>2건/.test(G2.sent[0].text));
  });
  t('중계기: 설정 화면에서 부르기 — 시험 알림·지금 요약은 1분에 한 번, 모르는 말은 거절', () => {
    const G = gas(mkdb(), { t: KST(DAY, '20:00') }), post = (ev) => G.g.doPost({ postData: { contents: JSON.stringify({ ev }) } });
    assert.strictEqual(post('test'), 'ok'); assert(/시험 알림/.test(G.sent[0].text) && /체크보드 읽기: 성공/.test(G.sent[0].text));
    assert.strictEqual(post('test'), 'too often'); assert.strictEqual(post('hack'), 'bad ev'); assert.strictEqual(G.g.doPost({ postData: { contents: '{' } }), 'bad json');
    assert.strictEqual(post('now'), 'ok'); assert(/아침 요약/.test(G.sent[1].text)); assert.strictEqual(G.sent.length, 2);
    const G2 = gas({ tsecret: {} }, { t: KST(DAY, '20:00') }); G2.g.doPost({ postData: { contents: '{"ev":"now"}' } });
    assert(/할 일도, 기다리는 신청도 없어요/.test(G2.sent[0].text));
    const K = ['task', 'ev', 'order', 'chat', 'box', 'dual', 'pub'], js = fs.readFileSync(path.join(__dirname, '..', 'js', 't-settings.js'), 'utf8');
    assert.strictEqual(Array.from(G.g.ITEMS).join(), K.join()); K.forEach((k) => assert(js.includes("['" + k + "', '"), '설정 화면에 없는 항목 ' + k));
  });
}

console.log('🫂 마음 살피기 — 이유까지 보고');
{
  const { moodWhy } = require('../js/common.js'), w = (c, i, r) => moodWhy({ c, i, r, e: 'x' });
  const all = (want, list) => list.forEach((a) => assert.strictEqual(w(a[0], a[1], a[2]), want, a.join(' / ') + ' → ' + w(a[0], a[1], a[2])));
  t('날마다 있는 일은 강해도 살피기에서 뺌', () => all('light', [['red', 5, '화요일이어서 짜증난다'], ['red', 4, '졸려요'], ['blue', 5, '배고파 죽겠다'], ['red', 5, '수학 숙제가 너무 많아서'], ['blue', 4, '월요일이라 학교 가기 싫다'], ['red', 5, '게임에서 죽었어요']]));
  t('친구·가족·아픔·혼남은 살핌(날마다 있는 일과 섞여도)', () => all('care', [['blue', 4, '친구랑 다퉈서 속상해요'], ['red', 3, '화요일인데 친구랑 싸웠다'], ['blue', 3, '할머니가 돌아가셨다'], ['blue', 5, '엄마 생각이 나서'], ['red', 4, '아침에 혼났다'], ['blue', 4, '배가 아파요']]));
  t('위험한 말은 감정·강도와 상관없이 살핌', () => all('care', [['green', 1, '그냥 사라지고 싶다'], ['yellow', '', '죽고 싶어요'], ['blue', 1, '친구가 괴롭혀요'], ['red', 1, '형이 때렸어요']]));
  t('강한데 이유가 없거나 애매하면 이유 확인', () => all('ask', [['red', 5, ''], ['blue', 4, undefined], ['red', 5, '그냥'], ['blue', 5, '월요일에 엄마가 안 와서']]));
  t('좋은 마음·약한 마음은 그대로', () => all('', [['yellow', 5, '친구랑 놀아서'], ['green', 3, ''], ['blue', 2, ''], ['yellow', 5, '게임에서 몬스터를 때려서'], ['red', 3, '그냥']]));
}

console.log('🎡 순서 뽑기 엔진');
{
  const R = require('../js/roulette.js');
  t('1·18·80명 모두 도착, 한 번씩만, 순위 1..n', () => {
    [1, 18, 80].forEach((n) => {
      const names = Array.from({ length: n }, (_, i) => '학생' + (i + 1)), S = R.newState(names);
      assert(R.runToEnd(S, 600), n + '명: 끝까지 못 감');
      assert.strictEqual(S.order.map((m) => m.name).sort().join(), names.slice().sort().join());
      S.order.forEach((m, i) => assert.strictEqual(m.rank, i + 1));
      assert(S.marbles.every((m) => isFinite(m.x) && isFinite(m.y)), '좌표가 숫자가 아님');
    });
  });
  t('이름 나누기(쉼표·줄바꿈·빈칸) · 워프 입구와 출구가 코스 안', () => {
    assert.deepStrictEqual(R.parseNames(' 가, 나\n\n다 ,,라 '), ['가', '나', '다', '라']);
    const C = R.buildCourse(); assert(C.warps.length >= 4 && C.warps.some((w) => w.kind === 'fwd') && C.warps.some((w) => w.kind === 'back'));
    C.warps.forEach((w) => { assert(w.x > 0 && w.x < R.W && w.tx > 20 && w.tx < R.W - 20 && w.ty < R.FIN_Y); assert(w.kind === 'fwd' ? w.ty > w.y : w.ty < w.y); });
  });
}

console.log('📚 문구 은행 (알림장 학교폭력 예방·안전 교육)');
{
  const B = require('../js/memo-bank.js'), MC = require('../js/memo-cards.js');
  const all = []; MC.PARTS.forEach((p) => B[p].forEach((c) => all.push(c)));
  t('부분마다 230장 이상 · 번호가 겹치지 않고 모양이 맞음(예방 3줄·안전 1줄, 끝 마침표 없음, 60자 안)', () => {
    const seen = {}, evKeys = MC.EV.map((e) => e.key);
    MC.PARTS.forEach((p) => assert(B[p].length >= 230, p + ' ' + B[p].length));
    all.forEach((c) => {
      assert(/^[vabc]\d{3}$/.test(c.id) && c.id[0] === { sv: 'v', s1: 'a', s2: 'b', s3: 'c' }[c.part], '번호 ' + c.id); assert(!seen[c.id], '겹친 번호 ' + c.id); seen[c.id] = 1;
      assert(c.k && c.tag && c.lines.length === (c.part === 'sv' ? 3 : 1), '모양 ' + c.id);
      c.lines.forEach((l) => assert(l && l.length <= 60 && !/[.。|]\s*$/.test(l) && l.indexOf('|') < 0, '줄 ' + c.id + ' ' + l));
      assert(!c.ev || evKeys.indexOf(c.ev) >= 0, '모르는 행사 ' + c.id + ' ' + c.ev); c.m.forEach((m) => assert(m >= 1 && m <= 12, '달 ' + c.id));
    });
    assert.strictEqual(Object.keys(B.byId).length, all.length);
  });
  t('언제나 쓸 수 있는 카드(달·행사 조건 없음)가 예방·등하교 줄은 191장 이상', () => {
    ['sv', 's3'].forEach((p) => { const n = B[p].filter((c) => !c.ev && !c.m.length).length; assert(n >= 191, p + ' ' + n); });
  });
  t('은행 안에 서로 닮은 문장이 없음(다른 카드끼리 50% 미만) · 같은 부분에 같은 제목 없음', () => {
    const L = MC.lib().idx.filter((x) => !x.title), bad = [];
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) if (L[i].id !== L[j].id && MC.sim(L[i].g, L[j].g) >= 0.5) bad.push(L[i].id + '~' + L[j].id);
    assert.deepStrictEqual(bad, []);
    const ks = {}; all.forEach((c) => { const k = c.part + ':' + c.k; assert(!ks[k], '같은 제목 ' + ks[k] + ' ' + c.id); ks[k] = c.id; });
  });
  // 한 해 돌려 보기: 2027학년도 달력(주말·공휴일·방학 빼고)으로 날마다 4줄을 뽑아 알림장을 '올린다' → 쓴 카드는 글에서 다시 찾는다
  const OFF = '2027-07-22~2027-08-24 여름방학\n2027-12-31~2028-02-01 겨울방학\n2028-02-12~2028-02-29 봄방학', meta = { off: OFF };
  const TT = { 1: '국어,수학,사회,체육,영어,창체', 2: '과학,과학,국어,수학,음악,미술', 3: '국어,체육,수학,사회,영어', 4: '수학,국어,실과,실과,과학,도덕', 5: '체육,국어,수학,사회,미술' };
  const events = [{ date: '2027-04-08', title: '화재 대피 훈련' }, { date: '2027-04-23', title: '현장체험학습' }, { date: '2027-05-07', title: '체육대회' }, { date: '2027-06-10', title: '생존수영' }, { date: '2027-10-14', title: '수학여행' }, { date: '2027-11-12', title: '학예회' }];
  const year = (seed, noTT) => {
    let x = seed; const rnd = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
    const days = []; for (let d = '2027-03-02'; d <= '2028-02-11'; d = MC.addDays(d, 1)) if (!C.offDay(d, meta)) days.push(d);
    const boards = {}, seen = {}, evDays = {}; let dup = 0, reused = 0, miss = 0, wrong = 0;
    days.forEach((D, i) => {
      let N = MC.addDays(D, 1); while (C.offDay(N, meta)) N = MC.addDays(N, 1);
      const evs = MC.eventsFor({ date: D, next: N, events, offWhy: (ds) => C.offDay(ds, meta) }); Object.keys(evs).forEach((k) => { evDays[k] = (evDays[k] || 0) + 1; });
      const ctx = { month: MC.monthOf(D, N), evs, subjects: noTT ? null : MC.subjectsOf(TT[new Date(N).getDay()]), used: MC.usedMap(boards, null), rnd }, c = {};
      MC.PARTS.forEach((p) => { const r = MC.pick(p, ctx); if (!r.card) { miss++; return; } if (r.reused) reused++; if (seen[r.card.id]) dup++; seen[r.card.id] = 1; c[p] = r.card; if (r.card.ev && !evs[r.card.ev]) wrong++; if (r.card.m.length && r.card.m.indexOf(ctx.month) < 0) wrong++; if (p === 's2' && !noTT && MC.SUBJ.indexOf(r.card.tag) >= 0 && ctx.subjects.indexOf(r.card.tag) < 0) wrong++; });
      const f = MC.format(''); let text = '1️⃣ 안내\n▬ 내일 시간표 : ' + TT[new Date(N).getDay()];
      text = MC.putBlock(text, 'sv', (n) => MC.block('sv', c, f, n)); text = MC.putBlock(text, 'safe', (n) => MC.block('safe', c, f, n, ctx.month));
      const ids = MC.detect(text); if (ids.join() !== MC.PARTS.map((p) => c[p].id).sort().join()) wrong++;
      boards['b' + i] = Object.assign({ kind: 'memo', memo: text, date: D }, i % 2 ? { cards: ids.join(',') } : {});   // 절반은 옛 알림장처럼 기록 없이(글에서 찾기)
    });
    return { n: days.length, dup, reused, miss, wrong, evDays };
  };
  t('한 해(2027학년도 등교일 모두) 돌려도 같은 문구가 한 번도 다시 안 나옴 — 시간표가 있을 때 3번 · 시간표를 모를 때 1번', () => {
    [[11, false], [23, false], [37, false], [41, true]].forEach(([seed, noTT]) => {
      const r = year(seed, noTT);
      assert(r.n >= 185 && r.n <= 200, '등교일 ' + r.n);
      assert.deepStrictEqual([r.dup, r.reused, r.miss, r.wrong], [0, 0, 0, 0], '씨앗 ' + seed + ' 겹침·다시 씀·못 뽑음·조건 어김 ' + JSON.stringify(r));
      ['훈련', '체험', '운동회', '수영', '수련', '학예', '방학', '개학', '명절'].forEach((k) => assert(r.evDays[k] >= 1, '행사 안 걸림 ' + k));
    });
  });
  t('다 쓴 뒤에는 가장 오래전에 쓴 카드부터 다시(♻️) · 방금 넘긴 카드는 빼고', () => {
    const used = {}; B.sv.forEach((c, i) => { used[c.id] = '2027-' + String(3 + (i % 9)).padStart(2, '0') + '-' + String(1 + (i % 27)).padStart(2, '0'); });
    const oldest = B.sv.filter((c) => !c.ev && !c.m.length).sort((a, b) => (used[a.id] < used[b.id] ? -1 : 1))[0];
    const r = MC.pick('sv', { month: 6, evs: {}, used });
    assert(r.reused && used[r.card.id] === used[oldest.id]);
    const r2 = MC.pick('sv', { month: 6, evs: {}, used, skip: { [r.card.id]: true } }); assert(r2.card && r2.card.id !== r.card.id);
  });
  t('지난 알림장의 꾸밈을 따름(줄 머리표·제목 앞말·그림·마침표) · 칸 넣기/바꾸기/빼기 · 빈 번호 칸 앞에 넣기', () => {
    const past = '12월 1일\n\n1️⃣ 내일 안내 📋\n- 시간표 : 국어\n\n2️⃣ 친구 사랑 교육 (학교폭력 예방) : [연계] 제목 💛\n- 첫째 줄\n- 둘째 줄 🌈\n\n3️⃣ 안전 : [연계] 제목\n- 안전 줄';
    const f = MC.format(past);
    assert.deepStrictEqual([f.bul, f.svHead, f.svEmo, f.safeHead, f.safeEmo, f.dot, f.svTail], ['-', '친구 사랑 교육 (학교폭력 예방) :', '💛', '안전 :', '', false, '🌈']);
    const c = { sv: B.sv[0], s1: B.s1[0], s2: B.s2[0], s3: B.s3[0] };
    assert.strictEqual(MC.block('sv', c, f, 2).split('\n')[0], '2️⃣ 친구 사랑 교육 (학교폭력 예방) : [언어 예절] 별명 대신 이름 부르기 💛');
    assert(/^- .+[^.] 🌈$/.test(MC.block('sv', c, f, 2).split('\n')[3]));
    let x = MC.putBlock(past, 'sv', (n) => MC.block('sv', c, f, n));
    assert(x.indexOf('첫째 줄') < 0 && x.indexOf('별명 대신 이름 부르기') > 0 && /\n\n3️⃣ 안전 : \[연계\] 제목\n- 안전 줄$/.test(x), '있던 칸은 그 자리에서 바뀌고 뒤 칸은 그대로');
    x = MC.dropBlocks(x); assert(!/2️⃣|3️⃣/.test(x) && /시간표 : 국어$/.test(x));
    const blank = '1️⃣ 안내\n▬ 줄\n\n4️⃣\n▬\n▬\n\n5️⃣\n▬';
    x = MC.putBlock(blank, 'safe', (n) => MC.block('safe', c, MC.format(''), n, 12)); x = MC.putBlock(x, 'sv', (n) => MC.block('sv', c, MC.format(''), n));
    assert(/^1️⃣ 안내\n▬ 줄\n\n2️⃣ 학교폭력 예방 교육 : [^\n]+\n(▬ [^\n]+\n){3}\n3️⃣ 안전 교육 : \[체육 수업 연계\] [^\n]+\n(▬ [^\n]+\n){3}\n4️⃣\n▬\n▬\n\n5️⃣\n▬$/.test(x), '예방은 안전 앞에(안전 번호가 하나 밀림) · 빈 번호 칸은 뒤에 그대로\n' + x);
  });
  t('예고 시점: 다음 등교일의 일정 · 일주일 전(그날이 쉬는 날이면 그 앞 등교일) · 그 밖은 꼭은 아님', () => {
    const ev = [{ date: '2027-04-23', title: '현장체험학습' }, { date: '2027-04-25', title: '일요일 행사' }, { date: '2027-05-03', title: '멀리 있는 일' }];
    assert.deepStrictEqual(MC.mustEvents('2027-04-22', '2027-04-23', ev).map((e) => e.title + e.when), ['현장체험학습next']);
    assert.deepStrictEqual(MC.mustEvents('2027-04-16', '2027-04-19', ev).map((e) => e.title + e.when + (e.days || '')), ['현장체험학습week7', '일요일 행사week9'], '금요일 알림장: 주말에 일주일 전이 되는 일정을 미리');
    assert.deepStrictEqual(MC.mustEvents('2027-04-20', '2027-04-21', ev), []);
  });
}

Promise.all(pend).then(() => console.log('  ✓ 만든 한글 파일 속 확인'), (e) => { fails++; console.log('  ✗ 만든 한글 파일 속 확인\n    ', e.message); }).then(() => {
console.log(fails ? '\n실패 ' + fails + '개' : '\n모두 통과 ✅');
process.exit(fails ? 1 : 0);
});
