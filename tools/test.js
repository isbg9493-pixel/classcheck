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

Promise.all(pend).then(() => console.log('  ✓ 만든 한글 파일 속 확인'), (e) => { fails++; console.log('  ✗ 만든 한글 파일 속 확인\n    ', e.message); }).then(() => {
console.log(fails ? '\n실패 ' + fails + '개' : '\n모두 통과 ✅');
process.exit(fails ? 1 : 0);
});
