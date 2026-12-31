/**
 * 교사 화면 ③ 📋 출석부 → 📄 결석신고서 뽑기 (2026-12-22)
 *
 *   출석부(att)의 결석을 학생별·사유별로 묶어 학교 양식(forms/absence.hwpx, 「2026학년도 학생출결 관리 계획」 서식1)에 채워
 *   한 장씩 이어 붙인 한글 파일(hwpx) 하나로 내려받는다.
 *
 *   - 이어진 결석(사이에 학교 가는 날이 없음)이고 사유 종류·사유 글이 같으면 한 장. 달을 넘겨도 한 장.
 *   - 🔒 보호자 성명은 선생님 컴퓨터의 엑셀을 그때 골라 이 화면 안에서만 쓴다 — 서버(Firebase)·저장소·기기 저장 어디에도 남기지 않는다.
 *     창을 닫으면 사라진다. 새 기능을 붙이더라도 이 약속은 지킨다.
 *   - 읽기만 한다(출석 기록을 바꾸지 않음).
 *
 *   window.ATTDOC = 화면 없는 계산(시험용) · T.attDoc({M} | {sid, day}) = 창 열기
 */
(function () {
  'use strict';
  const R_NAME = { sick: '질병결석', unexc: '미인정결석', etc: '기타결석', ok: '출석인정결석' };
  const next = (d) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() + 1); return x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate()); };
  const isTrip = (g) => g.r === 'ok' && /체험\s*학습|가정\s*학습/.test(g.why);

  /** 결석 묶음: [{sid, r, why, days:[날짜…]}] 시작 날 순. isOff(날짜) = 학교 안 가는 날인가 */
  function groups(att, sids, isOff) {
    const out = [], days = Object.keys(att || {}).sort();
    sids.forEach((sid) => {
      let cur = null;
      days.forEach((d) => {
        const x = attOf(att, sid, d);
        if (!x || x.t !== 'abs') return;            // 그 사이에 출석한 날이 있으면 아래 joined 가 끊는다
        const why = String(x.why || '').trim();
        let joined = false;
        if (cur && cur.r === x.r && cur.why === why) {
          let y = next(cur.days[cur.days.length - 1]);
          while (y < d && isOff(y)) y = next(y);
          joined = y === d;
        }
        if (joined) cur.days.push(d); else { cur = { sid, r: x.r, why, days: [d] }; out.push(cur); }
      });
    });
    return out.sort((a, b) => (a.days[0] < b.days[0] ? -1 : a.days[0] > b.days[0] ? 1 : sids.indexOf(a.sid) - sids.indexOf(b.sid)));
  }

  /** 제출 날짜 기본값 = 결석이 끝난 뒤 그 학생이 처음 등교한 날(주말·공휴일·쉬는 날, 사유가 달라 이어진 다른 결석도 건너뜀) */
  function returnDay(att, g, isOff) {
    let d = next(g.days[g.days.length - 1]);
    for (let n = 0; n < 120; n++, d = next(d)) if (!isOff(d) && !absentOn(att, g.sid, d)) return d;
    return '';                                      // 넉 달 안에 등교일이 없으면 빈칸(손으로)
  }

  /** 엑셀 표(줄마다 칸 배열) → {map: {번호: {name, guard}}, err}. 첫 줄(들)에서 '보호자' 칸 제목을 찾는다 */
  function parseGuardians(rows) {
    const cell = (v) => String(v == null ? '' : v).trim();
    const h = rows.findIndex((r) => r.some((c) => /보호자|학부모/.test(cell(c))) && r.some((c) => /번호|^번$|연번/.test(cell(c))));
    if (h < 0) return { map: {}, err: "첫 줄에 '번호'와 '보호자 성명' 칸 제목이 있어야 해요." };
    const H = rows[h].map(cell), num = H.findIndex((c) => /번호|^번$|연번/.test(c) && !/전화|연락|휴대/.test(c));
    let gd = H.findIndex((c) => /보호자|학부모/.test(c) && /성명|이름/.test(c));
    if (gd < 0) gd = H.findIndex((c) => /보호자|학부모/.test(c) && !/전화|연락|휴대|관계|번호/.test(c));
    const nm = H.findIndex((c, i) => i !== gd && i !== num && /이름|성명|학생/.test(c) && !/보호자|학부모/.test(c));
    if (num < 0 || gd < 0) return { map: {}, err: "'번호'와 '보호자 성명' 칸을 찾지 못했어요." };
    const map = {};
    rows.slice(h + 1).forEach((r) => { const n = parseInt(cell(r[num]), 10); if (n > 0 && cell(r[gd])) map[n] = { name: nm >= 0 ? cell(r[nm]) : '', guard: cell(r[gd]) }; });
    return { map, err: Object.keys(map).length ? '' : '보호자 성명이 적힌 줄이 없어요.' };
  }
  /** 번호로 찾되, 엑셀에 학생 이름도 있으면 이름까지 같아야 쓴다(남의 보호자가 들어가지 않게) */
  function guardOf(map, s) {
    const g = map && map[s.no]; if (!g) return { v: '', bad: map ? '명단에 없음' : '' };
    const z = (t) => String(t).replace(/\s/g, '');
    return g.name && z(g.name) !== z(s.name) ? { v: '', bad: '번호와 이름이 안 맞음' } : { v: g.guard, bad: '' };
  }

  const xml = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const korDate = (d) => Number(d.slice(0, 4)) + '년 ' + Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일';
  /** 양식의 빈칸(띄어쓰기 w 칸) 안에 글을 넣는다 — 한글 한 글자 = 띄어쓰기 두 칸이라 뒤의 '(인)' 자리가 그대로 */
  const slot = (t, w) => { t = String(t || ''); if (!t) return ' '.repeat(w); const rest = Math.max(2, w - wide(t)), a = rest >> 1; return ' '.repeat(a) + t + ' '.repeat(rest - a); };

  /** 글 너비(띄어쓰기 칸 수): 한글 2, 숫자·영문·빈칸 1 */
  const wide = (t) => Array.from(String(t)).reduce((n, c) => n + (/[\u0000-\u00ff]/.test(c) ? 1 : 2), 0);
  /** 법정감염병으로 보는 사유 글(출석인정결석일 때만 본다) — 병 이름을 늘리려면 여기에 */
  const INFECT = /감염병|독감|인플루엔자|코로나|수두|볼거리|이하선염|홍역|풍진|백일해|성홍열|수족구|결핵|노로|장티푸스|A형\s*간염|유행성\s*(각?결막염|눈병)|엠폭스|마이코플라스마/i;
  const isInfect = (g) => g.r === 'ok' && INFECT.test(g.why || '');
  /** 담임이 결석 내용을 확인한 방법의 기본값(2026-12-31): 전화통화 · 출석인정결석이면서 법정감염병이면 진료확인서. 창에서 줄마다 고칠 수 있다 */
  const howOf = (g) => (isInfect(g) ? '진료확인서' : '전화통화');
  /** 담임확인서 '(사유)으로 인한 … (확인 방법)로 확인함' 의 두 빈칸 — 합이 26칸을 넘으면 줄이 밀려 아래 칸들이 내려가므로, 긴 사유는 '위 사유'로.
   *  how = 확인 방법(안 주면 기본값, 빈 글이면 손으로 쓰게 빈칸) */
  function confirmSlots(g, how) {
    how = how == null ? howOf(g) : String(how).trim();
    const kind = how ? ' ' + how + ' ' : ' '.repeat(10), room = Math.max(4, Math.min(15, 26 - wide(kind)));
    return [slot(!g.why ? '' : wide(g.why) + 2 <= room ? g.why : wide('위 사유') + 1 <= room ? '위 사유' : '', room), kind];
  }

  /** 한 장의 빈칸 값. o = {g, s, guard, grade, ban, teacher, date, school, how} */
  function values(o) {
    const g = o.g, ds = g.days, y = (o.date || ds[ds.length - 1]).slice(0, 4);
    const v = {
      반번호: '제 ' + (o.grade || '  ') + '학년 ' + (o.ban || '  ') + '반 ' + o.s.no + '번', 성명: o.s.name,
      시작: korDate(ds[0]), 끝: korDate(ds[ds.length - 1]), 일수: ds.length, 사유: g.why,
      제출일: o.date ? korDate(o.date) : y + '년    월     일', 확인일: o.date ? korDate(o.date) : y + '년     월     일',
      본인: slot(o.s.name, 10), 보호자: slot(o.guard, 10), 담임: slot(o.teacher, 11),
      확인사유: confirmSlots(g, o.how)[0], 확인구분: confirmSlots(g, o.how)[1],
      학교장: ((o.school || '한려초등학교') + '장').split('').join(' '),
    };
    ['ok', 'sick', 'unexc', 'etc'].forEach((k) => { v['표_' + k] = k === g.r ? '○' : ''; });
    return v;
  }
  /** 양식 본문(section0.xml) + 장마다 값 → 여러 장짜리 본문. 둘째 장부터는 쪽 설정을 빼고 새 쪽으로 시작 */
  function buildSection(tpl, list) {
    const i = tpl.indexOf('<hp:p '), j = tpl.lastIndexOf('</hs:sec>'), page = tpl.slice(i, j);
    let id = 1000;
    return tpl.slice(0, i) + list.map((v, n) => {
      let p = page;
      if (n) p = p.replace(/<hp:secPr [\s\S]*?<\/hp:secPr>/, '').replace(/<hp:ctrl><hp:colPr [^>]*\/><\/hp:ctrl>/, '');
      else p = p.replace('pageBreak="1"', 'pageBreak="0"');
      p = p.replace(/<hp:(rect|line|tbl) id="\d+"/g, (m, k) => '<hp:' + k + ' id="' + (++id) + '"').replace(/instid="\d+"/g, () => 'instid="' + (++id) + '"');   // 그림·표 번호가 장마다 겹치지 않게
      return p.replace(/\{\{([^}]+)\}\}/g, (m, k) => xml(v[k] == null ? '' : v[k]));
    }).join('') + tpl.slice(j);
  }
  async function makeHwpx(JSZip, buf, list) {
    const src = await JSZip.loadAsync(buf), out = new JSZip();
    for (const n of Object.keys(src.files)) {       // mimetype 이 맨 앞·압축 없이 있어야 한글이 연다 — 순서를 그대로 옮긴다
      if (src.files[n].dir) continue;
      if (n === 'Contents/section0.xml') out.file(n, buildSection(await src.file(n).async('string'), list), { createFolders: false });
      else out.file(n, await src.file(n).async('uint8array'), { compression: n === 'mimetype' ? 'STORE' : 'DEFLATE', createFolders: false });
    }
    return out.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/hwp+zip' });
  }
  window.ATTDOC = { groups, returnDay, parseGuardians, guardOf, values, buildSection, makeHwpx, isTrip, isInfect, howOf };
  if (typeof T === 'undefined') return;             // node 시험

  const loadZip = () => (window.JSZip ? Promise.resolve() : new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/jszip.min.js'; s.onload = res; s.onerror = () => rej(new Error('파일 만들기 도구를 불러오지 못했어요.')); document.head.appendChild(s); }));
  const mem = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch (e) { /* 저장이 막힌 기기 */ } return ''; };
  const short = (d) => Number(d.slice(5, 7)) + '. ' + Number(d.slice(8)) + '.';

  /** 선생님이 챙길 것 (학교 출결 관리 계획의 증빙 표) */
  function tips(g) {
    const n = g.days.length;
    if (isTrip(g)) return ['교외체험학습은 신청서·보고서로 처리 (신고서 대상 아님)'];
    if (g.r === 'sick') return [n >= 3 ? '진료확인서·소견서·진단서 필요 (3일 이상)' : '처방전·약봉투 등 (있으면)'];
    if (g.r === 'etc') return ['발생일에 따로 결재 (내부기안)'];
    if (isInfect(g)) return ['법정감염병 — 진료확인서·의사소견서 확인'];
    if (g.r === 'ok') return ['증빙서류 확인'];
    return [];
  }

  T.attDoc = function (o) {
    const st = T.students(true), byId = {}; st.forEach((s) => { byId[s.sid] = s; });
    const meta = T.d.meta || {}, isOff = (d) => offDay(d, Object.assign({}, meta, { allowOff: false }));
    let list = groups(T.d.att || {}, st.map((s) => s.sid), isOff);
    list = o.sid ? list.filter((g) => g.sid === o.sid && g.days.indexOf(o.day) >= 0) : list.filter((g) => g.days.some((d) => d.slice(0, 7) === o.M));
    if (!list.length) return toast('신고서로 뽑을 결석이 없어요.');
    // 처음부터 골라 둘 것: 체험학습은 빼고, 다음 달까지 이어지는 결석은 끝나는 달에 (한 명만 뽑을 때는 늘 고름)
    const later = (g) => !o.sid && g.days[g.days.length - 1].slice(0, 7) > o.M;
    let map = null;                                 // 🔒 보호자 명단: 이 창이 열려 있는 동안만
    const m = T.modal('<h3>📄 결석신고서 뽑기</h3>' +
      '<div class="tbl-wrap"><table class="tbl"><thead><tr><th></th><th>학생</th><th>기간</th><th>사유</th><th>제출 날짜</th><th>확인 방법</th><th>보호자</th></tr></thead><tbody id="adL"></tbody></table></div>' +
      '<datalist id="adHowL"><option value="전화통화"><option value="진료확인서"><option value="문자"><option value="상담"><option value="증빙서류"></datalist>' +
      '<div class="field"><span>보호자 성명 (선택 · 안 고르면 빈칸)</span><div class="row"><label class="btn sm">📁 보호자 명단 엑셀 고르기<input type="file" id="adF" accept=".xlsx,.xls,.csv" hidden></label><span class="small" id="adG"></span></div>' +
      "<p class=\"small muted\">첫 줄에 '번호 · 학생 이름 · 보호자 성명'이라고 적은 엑셀이에요. 🔒 이 화면에서만 읽고 어디에도 올리거나 저장하지 않아요. 창을 닫으면 사라져요.</p></div>" +
      '<div class="row ad-in"><label class="field"><span>학년</span><input id="adGr" inputmode="numeric" maxlength="1" value="' + esc(String(meta.grade || '')) + '"></label>' +
      '<label class="field"><span>반</span><input id="adB" maxlength="3" value="' + esc((/(\d+)\s*반/.exec(meta.name || '') || [])[1] || mem('cc_ad_ban')) + '"></label>' +
      '<label class="field"><span>담임 성명 (이 기기에만 기억)</span><input id="adT" maxlength="10" value="' + esc(mem('cc_ad_teacher')) + '"></label>' +
      '</div>' +
      '<p class="small muted">제출 날짜는 결석이 끝나고 처음 등교한 날이에요(쉬는 날은 건너뜀). 다르면 고치고, 지우면 손으로 쓰게 빈칸으로 나와요. 확인 방법은 담임확인서의 ( )로 확인함 칸에 들어가요 — 기본은 전화통화, 출석인정결석 중 법정감염병(사유 글에 독감·코로나·수두 같은 병 이름)은 진료확인서예요. 신고서는 결석을 시작한 날부터 5일 이내에 받아요. 내려받은 파일에는 개인정보가 들어 있으니 낸 뒤에는 지워 주세요.</p>' +
      '<div class="row end"><button class="btn ghost" data-close>닫기</button><button class="btn primary" id="adOk">내려받기</button></div>', 'wide');
    const q = (s) => m.querySelector(s), on = list.map((g) => !isTrip(g) && !later(g) || !!o.sid), dates = list.map((g) => returnDay(T.d.att || {}, g, isOff)), hows = list.map(howOf);
    const draw = () => {
      q('#adL').innerHTML = list.map((g, i) => {
        const s = byId[g.sid], p = guardOf(map, s), a = g.days[0], z = g.days[g.days.length - 1];
        return '<tr><td><input type="checkbox" data-i="' + i + '"' + (on[i] ? ' checked' : '') + ' aria-label="' + s.no + '번 고르기"></td><td>' + s.no + '번 ' + esc(s.name) + '</td>' +
          '<td>' + short(a) + (z !== a ? ' ~ ' + short(z) : '') + ' <span class="muted">(' + g.days.length + '일)</span></td>' +
          '<td>' + R_NAME[g.r] + (g.why ? ' · ' + esc(g.why) : ' <span class="warn-text">· 사유 글 없음</span>') +
          tips(g).concat(later(g) ? ['다음 달까지 이어짐 — 끝나는 달에 뽑기'] : []).map((t) => '<br><small class="muted">' + esc(t) + '</small>').join('') + '</td>' +
          '<td><input type="date" data-dt="' + i + '" value="' + dates[i] + '" aria-label="' + s.no + '번 제출 날짜"></td>' +
          '<td><input type="text" data-how="' + i + '" list="adHowL" maxlength="6" value="' + esc(hows[i]) + '" aria-label="' + s.no + '번 확인 방법"></td>' +
          '<td>' + (p.v ? esc(p.v) : p.bad ? '<b class="warn-text">' + p.bad + '</b>' : '<span class="muted">빈칸</span>') + '</td></tr>';
      }).join('');
      m.querySelectorAll('[data-i]').forEach((c) => { c.onchange = () => { on[+c.dataset.i] = c.checked; count(); }; });
      m.querySelectorAll('[data-dt]').forEach((c) => { c.onchange = () => { dates[+c.dataset.dt] = c.value; }; });
      m.querySelectorAll('[data-how]').forEach((c) => { c.oninput = () => { hows[+c.dataset.how] = c.value; }; });
      count();
    };
    const count = () => { const n = on.filter(Boolean).length; q('#adOk').disabled = !n; q('#adOk').textContent = n ? '한글 파일 ' + n + '장 내려받기' : '뽑을 결석을 골라 주세요'; };
    draw();
    q('#adF').onchange = async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try {
        await T.loadXLSX();
        const buf = await f.arrayBuffer(); let wb;
        if (/\.csv$/i.test(f.name)) {
          let t = new TextDecoder('utf-8').decode(buf); if (t.indexOf('\ufffd') >= 0) t = new TextDecoder('euc-kr').decode(buf);
          wb = window.XLSX.read(t, { type: 'string' });
        } else wb = window.XLSX.read(buf, { type: 'array' });
        const r = parseGuardians(window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' }));
        map = r.err ? null : r.map;
        q('#adG').textContent = r.err ? '⚠️ ' + r.err : '✅ 보호자 ' + Object.keys(r.map).length + '명 읽음';
      } catch (err) { map = null; q('#adG').textContent = '⚠️ 엑셀을 읽지 못했어요. 파일에 암호가 걸려 있으면 풀고 다시 골라 주세요.'; }
      draw();
    };
    q('#adOk').onclick = async () => {
      const b = q('#adOk'), val = (s) => q(s).value.trim(), pick = list.map((g, i) => ({ g, date: dates[i], how: hows[i] })).filter((x, i) => on[i]);
      mem('cc_ad_teacher', val('#adT')); mem('cc_ad_ban', val('#adB'));
      b.disabled = true;
      try {
        await loadZip();
        const res = await fetch('forms/absence.hwpx?v=1');   // 양식을 바꾸면 이 숫자를 올린다
        if (!res.ok) throw new Error('양식 파일을 불러오지 못했어요.');
        const school = (((T.d.portal || {}).cfg || {}).school || {}).n;
        const out = await makeHwpx(window.JSZip, await res.arrayBuffer(), pick.map(({ g, date, how }) => values({ g, date, how, s: byId[g.sid], guard: guardOf(map, byId[g.sid]).v, grade: val('#adGr'), ban: val('#adB'), teacher: val('#adT'), school })));
        const name = '결석신고서_' + (o.sid ? pick[0].g.days[0] + '_' + byId[o.sid].no + '번' : o.M) + '.hwpx';   // 파일 이름에는 학생 이름을 넣지 않는다
        download(name, out, 'application/hwp+zip');
        toast('📄 결석신고서 ' + pick.length + '장을 내려받았어요.');
      } catch (err) { toast(err.message || '파일을 만들지 못했어요.'); }
      count();
    };
  };
})();
