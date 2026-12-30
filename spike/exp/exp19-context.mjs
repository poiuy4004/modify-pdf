// Task 6 수정 1차 B·C3·D: 맥락이 있는 줄(위첨자·장식·정렬)과 Tz 쪽 눈 판정, 작은 오류 대조. 실행: node spike/exp/exp19-context.mjs <b1|b2|b3|c3|d>
// fixture: spike/fixtures/context-fixtures.mjs(c-*.pdf, LibreOffice 26.8.1.1 이 다시 조판한 정답)와 Task 6 의 w-*.pdf.
// 기준(측정 전 고정. 엔진 규칙은 lib/edit-context.mjs 머리 주석):
//  B1 위·아래첨자: 결과와 정답 쪽의 모든 글자(빈칸 제외, 첨자 포함) 원점 차 최대 ≤ 0.1pt(E 의 새 기준, 0.05pt 수도 적음) 이고
//     ④(세 엔진 판정, exp15 judgeStatus 와 같은 읽기)가 VISIBLE 아님이면 PASS. 대조: band 끔(지금까지의 엔진) — 첨자가 편집 뒤인
//     narrow 두 건에서 > 0.1pt 여야 대조가 선다. 첨자가 편집 앞인 sup-wide 는 band 와 무관해야 함(특이성).
//  B2 장식·주석: 아래 DEC 표의 기대 코드(null = 편집되어야 함)와 같으면 AS_EXPECTED. 링크는 LibreOffice 가 밑줄 선도 그리므로
//     decoration 또는 annotation 둘 다 기대에 맞는 것으로 친다(어느 쪽인지 적음). 실제 문서의 헛거절은 exp18 a3·a4 를 새 엔진으로
//     다시 돌려 decoration/annotation/off-baseline 거절 수를 센다(진짜 장식인지 아닌지는 따로 보지 않으면 모름 — 그렇게 적는다).
//  B3 정렬: al-{start,end,center,justify} × {wide three→thirteen, narrow contract→pact}. 판정 없음. 적는 것:
//     편집 줄 글자들의 정답과의 원점 차 최대(줄 글자열이 정답과 다르면 '줄바꿈이 바뀜'과 두 글자열), 엔진의 정렬 추정과 맞는지.
//     정렬 추정 정확도 = fixture 8건 중 맞은 수. 실제 문서: exp18 a4(22건)·a3(낱말) 의 추정 분포. hanabank p1 머리줄 끝·본문 오른쪽 끝.
//  C3 Tz 쪽 판정(word-box 가 Tz 를 받아들이도록 입력만 넓힌 뒤): 대조를 먼저 고정 —
//     (i) w-tz-wide 를 자기 자신과: 세 엔진 모두 NOT_VISIBLE, (ii) w-tz-base 에 3일→30일 을 뒤 글자 +1pt 더 밀어 만든 결과 대 w-tz-wide:
//     세 엔진 모두 VISIBLE, (iii) Tz 없는 쪽(w-ko-nanumgothic wide·narrow, w-en-times wide·narrow 의 exp15 결과 파일)의 세 엔진 판정이
//     out/exp15/results.json 에 적힌 것과 같음. 셋 다 서면 tz-wide·tz-narrow 의 세 엔진 판정을 낸다. 하나라도 안 서면 판정을 내지 않는다.
//     (이웃 굵기 대조는 Tz 쪽 굵은 글꼴 fixture 가 없어 하지 않음 — 계획과 달라진 점.)
//  D 작은 오류 대조: 뒤 글자를 일부러 extra 만큼 더 민 결과를 정답과 견준다. ③ = 우리 추출기 뒤 글자(0.05pt)·PDF.js 펜(0.1pt), ④ = 세 엔진.
//     D1 공백 하나(Times 12pt 공백 폭), D2 0.1·0.25·0.5pt(커닝 조정 하나 크기), D3 Tz 무시(d/Tz − d), D4 Tc 무시(−Δ글자수·Tc·Tz·배율),
//     D5 새 쌍 자간 0(w-kern DAY→DAVAY 를 커닝 정책 없이). 각 대조가 ③·④ 에서 각각 잡혔는지(FAIL/VISIBLE) 적는다. 판정 없음.
import { mkdirSync, writeFileSync, readFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, OUT_DIR } from '../lib/targets.mjs';
import { runWidthEdit } from '../lib/width-edit-run.mjs';
import { ourGlyphs, lineOf, followerCheck, penCheck } from '../lib/width-check.mjs';
import { judgeEdit, JUDGE_ENGINES } from '../lib/exp12-edit.mjs';
import { FONT, judgeStatus, lineTextOf } from './exp15-width-change.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { flatGlyphs, scaleOf } from '../lib/edit-width.mjs';
import { pageSegments } from '../lib/edit-context.mjs';

const P2 = (n) => join(ROOT, 'spike/fixtures/pdf2', `${n}.pdf`);
const dir = join(OUT_DIR, 'exp19');
const sheets = join(dir, 'sheets');
mkdirSync(sheets, { recursive: true });
export const TOL = 0.1, TOL_OLD = 0.05;
const blank = (t) => /^[\s\u0000-\u001f]*$/.test(t);

// 쪽 전체 글자(빈칸 제외) 원점 비교
async function pageDiff(a, b) {
  const A = (await ourGlyphs(a)).glyphs.filter((g) => !blank(g.text)), B = (await ourGlyphs(b)).glyphs.filter((g) => !blank(g.text));
  const ta = A.map((g) => g.text).join(''), tb = B.map((g) => g.text).join('');
  if (ta !== tb) return { error: `글자열 다름 '${ta}' / '${tb}'` };
  const d = A.map((g, k) => Math.hypot(g.o[0] - B[k].o[0], g.o[1] - B[k].o[1]));
  const k = d.indexOf(Math.max(...d));
  return { maxPt: d[k], at: A[k].text, over01: d.filter((x) => x > TOL).length, over005: d.filter((x) => x > TOL_OLD).length };
}
async function judge(tag, out, truth, find) {
  const L = await lineOf(truth, find);
  const lineText = await lineTextOf(truth, L.y);
  try {
    const j = await judgeEdit(tag, out, truth, sheets, lineText);
    return judgeStatus(tag, { pos: j.pos, cells: Object.fromEntries(Object.entries(j.cells).map(([en, x]) => [en, { verdict: x.verdict, spanLimits: x.spanLimits, positionSuspect: x.positionSuspect }])) });
  } catch (e) { return { status: 'ERROR', detail: String(e.message ?? e).slice(0, 160) }; }
}
const verdicts = (s) => s.detail;
const times = () => ({ ...FONT.times });

// ---------- B1 ----------
const B1 = [
  { tag: 'sup-narrow', src: 'c-sup-base', truth: 'c-sup-narrow', find: 'contract', replace: 'pact', control: true },
  { tag: 'sub-narrow', src: 'c-sub-base', truth: 'c-sub-narrow', find: 'contract', replace: 'pact', control: true },
  { tag: 'sup-wide', src: 'c-sup-base', truth: 'c-sup-wide', find: 'three', replace: 'thirteen', control: true },
];
async function b1() {
  for (const c of B1) {
    for (const band of [true, false]) {
      if (!band && !c.control) continue;
      const tag = `${c.tag}${band ? '' : '-noband'}`;
      const out = join(dir, `${tag}.pdf`);
      let line = `${tag.padEnd(18)} `;
      try {
        const r = await runWidthEdit({ src: P2(c.src), out, find: c.find, replace: c.replace, kern: times(), band });
        const pd = await pageDiff(out, P2(c.truth));
        const j = band ? await judge(tag, out, P2(c.truth), c.replace) : null;
        const ok = !pd.error && pd.maxPt <= TOL && (!j || (j.status !== 'FAIL' && j.status !== 'ERROR'));
        line += `d ${r.shiftPt.toFixed(3)} 함께 민 첨자 '${r.bandFollowers}' | 원점 최대 ${pd.error ?? `${pd.maxPt.toFixed(4)}pt('${pd.at}') >0.1:${pd.over01} >0.05:${pd.over005}`}${j ? ` | ④ ${j.status} ${verdicts(j)}` : ''} → ${band ? (ok ? 'PASS' : 'FAIL') : (pd.maxPt > TOL ? '대조 섬(차이 드러남)' : '대조 안 섬')}`;
      } catch (e) { line += `거절/오류 ${e.code ?? ''} ${String(e.message).slice(0, 140)}`; }
      console.log(line);
    }
  }
}

// ---------- B2 ----------
export const DEC = [
  { tag: 'u-in', src: 'c-dec-u-in-base', find: 'contract', replace: 'pact', expect: ['decoration'] },
  { tag: 'u-after', src: 'c-dec-u-after-base', find: 'contract', replace: 'pact', expect: ['decoration'] },
  { tag: 'u-before', src: 'c-dec-u-after-base', find: 'days', replace: 'day', expect: [null] },
  { tag: 'strike-after', src: 'c-dec-strike-after-base', find: 'contract', replace: 'pact', expect: ['decoration'] },
  { tag: 'strike-before', src: 'c-dec-strike-after-base', find: 'three', replace: 'thirteen', expect: [null] },
  { tag: 'hl-after', src: 'c-dec-hl-after-base', find: 'contract', replace: 'pact', expect: ['decoration'] },
  { tag: 'hl-after2', src: 'c-dec-hl-after-base', find: 'three', replace: 'thirteen', expect: ['decoration'] },
  { tag: 'link-after', src: 'c-dec-link-after-base', find: 'contract', replace: 'pact', expect: ['decoration', 'annotation'] },
  { tag: 'link-before', src: 'c-dec-link-after-base', find: 'days', replace: 'day', expect: [null] },
  { tag: 'plain', src: 'c-sup-base', find: 'days', replace: 'day', expect: [null] },
];
async function b2() {
  let ok = 0;
  for (const c of DEC) {
    let got;
    try { await runWidthEdit({ src: P2(c.src), out: join(dir, `dec-${c.tag}.pdf`), find: c.find, replace: c.replace, kern: times() }); got = null; } catch (e) { got = e.code ?? `throw:${String(e.message).slice(0, 80)}`; }
    const s = c.expect.includes(got) ? 'AS_EXPECTED' : 'NOT_AS_EXPECTED';
    if (s === 'AS_EXPECTED') ok++;
    console.log(`${c.tag.padEnd(14)} ${c.find}→${c.replace}: 기대 ${c.expect.join('|')} / 결과 ${got} → ${s}`);
  }
  console.log(`B2: ${ok}/${DEC.length} 기대대로`);
}

// ---------- B3 ----------
const ALIGN = { start: 'left', end: 'right', center: 'center', justify: 'justify' };
async function lineGlyphsAt(p, y) { return (await ourGlyphs(p)).glyphs.filter((g) => Math.abs(g.o[1] - y) <= 0.5 && !blank(g.text)).sort((a, b) => a.o[0] - b.o[0]); }
async function b3() {
  let right = 0, n = 0;
  for (const al of Object.keys(ALIGN)) for (const [dirn, find, replace] of [['wide', 'three', 'thirteen'], ['narrow', 'contract', 'pact']]) {
    const tag = `al-${al}-${dirn}`, src = P2(`c-al-${al}-base`), truth = P2(`c-al-${al}-${dirn}`), out = join(dir, `${tag}.pdf`);
    let line = `${tag.padEnd(18)} `;
    try {
      const r = await runWidthEdit({ src, out, find, replace, kern: times() });
      n++; if (r.alignment === ALIGN[al]) right++;
      const L = await lineOf(src, find);
      const a = await lineGlyphsAt(out, L.y), b = await lineGlyphsAt(truth, L.y);
      const ta = a.map((g) => g.text).join(''), tb = b.map((g) => g.text).join('');
      const diff = ta === tb ? `원점 최대 ${Math.max(...a.map((g, k) => Math.hypot(g.o[0] - b[k].o[0], g.o[1] - b[k].o[1]))).toFixed(3)}pt` : `줄바꿈이 바뀜: 결과 줄 ${[...ta].length}자 '${ta.slice(-24)}' / 정답 줄 ${[...tb].length}자 '${tb.slice(-24)}'`;
      line += `추정 ${r.alignment}(정답 ${ALIGN[al]})${r.alignmentUncertain ? ' [alignment-uncertain]' : ''} | d ${r.shiftPt.toFixed(3)} | ${diff}`;
    } catch (e) { line += `거절/오류 ${e.code ?? ''} ${String(e.message).slice(0, 140)}`; }
    console.log(line);
  }
  console.log(`정렬 추정(fixture): ${right}/${n} 맞음`);
  // hanabank p1 머리줄 [검토 확인]
  const doc = await loadPdf(join(ROOT, 'samples/public/hanabank-pdf_230411_1.pdf'));
  const page = doc.getPage(0);
  const G = flatGlyphs(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page)));
  const segs = pageSegments(G, { dir: [1, 0], along: (p) => p[0], perp: (p) => p[1] });
  const head = segs.find((s) => s.glyphs.map((g) => g.text).join('').includes('준법감시인'));
  const ends = segs.filter((s) => s !== head).map((s) => s.end).filter((e) => Math.abs(e - head.end) <= 1);
  console.log(`hanabank p1 '준법감시인' 줄: 시작 ${head.start.toFixed(2)} 끝 ${head.end.toFixed(2)} | 끝이 ±1pt 안인 다른 줄 ${ends.length}개: ${ends.map((e) => e.toFixed(2)).join(', ')} | 본문 줄 끝 최댓값 ${Math.max(...segs.map((s) => s.end)).toFixed(2)}`);
}

// ---------- C3 ----------
const exp15Out = (t) => join(OUT_DIR, 'exp15', `${t}.pdf`);
async function c3() {
  const ctl = {};
  // (i)
  copyFileSync(P2('w-tz-wide'), join(dir, 'tz-self.pdf'));
  const i = await judge('tz-self', join(dir, 'tz-self.pdf'), P2('w-tz-wide'), '30일');
  ctl.i = i.detail.split('|').slice(0, 3).every((x) => /NOT_VISIBLE/.test(x));
  console.log(`(i) 같은 문서: ${i.status} ${i.detail} → ${ctl.i ? '섬' : '안 섬'}`);
  // (ii)
  const o2 = join(dir, 'tz-move1.pdf');
  await runWidthEdit({ src: P2('w-tz-base'), out: o2, find: '3일', replace: '30일', kern: { ...FONT.nanumgothic }, extraD: 1 });
  const ii = await judge('tz-move1', o2, P2('w-tz-wide'), '30일');
  ctl.ii = ii.detail.split('|').slice(0, 3).every((x) => /\bVISIBLE/.test(x.replace('NOT_VISIBLE', '')));
  console.log(`(ii) 뒤 글자 +1pt: ${ii.status} ${ii.detail} → ${ctl.ii ? '섬' : '안 섬'}`);
  // (iii)
  const prev = JSON.parse(readFileSync(join(OUT_DIR, 'exp15', 'results.json'), 'utf8'));
  const rows = (prev.cases ?? prev.rows ?? prev).filter?.((r) => ['ko-nanumgothic-wide', 'ko-nanumgothic-narrow', 'en-times-wide', 'en-times-narrow'].includes(r.tag)) ?? [];
  let same = rows.length === 4;
  for (const r of rows) {
    const before = JUDGE_ENGINES.map((en) => r.checks?.judge?.cells?.[en]?.verdict).join(',');
    const j = await judge(`reg-${r.tag}`, exp15Out(r.tag), join(ROOT, r.truth), r.replace);
    const after = (j.detail.match(/(NOT_VISIBLE|VISIBLE|ERROR|UNDECIDED)/g) ?? []).slice(0, 3).join(',');
    if (before !== after) same = false;
    console.log(`(iii) ${r.tag}: 전 ${before} / 후 ${after}`);
  }
  ctl.iii = same;
  console.log(`(iii) → ${same ? '섬' : '안 섬'}(${rows.length}건)`);
  if (!(ctl.i && ctl.ii && ctl.iii)) { console.log('C3: 대조가 서지 않아 Tz 편집 판정을 내지 않음'); return; }
  for (const t of ['tz-wide', 'tz-narrow']) {
    const [find, replace] = t.endsWith('wide') ? ['3일', '30일'] : ['이내로', '내로'];
    const j = await judge(`c3-${t}`, exp15Out(t), P2(`w-${t}`), replace);
    console.log(`C3 ${t} (${find}→${replace}): ④ ${j.status} ${j.detail}`);
  }
}

// ---------- D ----------
async function runOf(src, find) {
  const doc = await loadPdf(src); const page = doc.getPage(0);
  const G = flatGlyphs(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page)));
  const s = G.map((g) => g.text).join(''); const k = [...s.slice(0, s.indexOf(find))].length;
  return G[k].run;
}
async function d() {
  const C = [];
  const en = { src: 'w-en-times-base', truth: 'w-en-times-wide', find: 'three', replace: 'thirteen', kern: times() };
  C.push({ tag: 'D1-space', ...en, extra: (250 / 1000) * 12 });
  for (const x of [0.1, 0.25, 0.5]) C.push({ tag: `D2-${x}pt`, ...en, extra: x });
  const tz = { src: 'w-tz-base', truth: 'w-tz-wide', find: '3일', replace: '30일', kern: { ...FONT.nanumgothic } };
  C.push({ tag: 'D3-ignoreTz', ...tz, extraFrom: (r, run) => r.shiftPt / run.hScale - r.shiftPt });
  const tc = { src: 'w-tc-base', truth: 'w-tc-wide', find: '3일', replace: '30일', kern: { ...FONT.nanumgothic } };
  C.push({ tag: 'D4-ignoreTc', ...tc, extraFrom: (r, run) => -1 * (run.charSpacing ?? 0) * run.hScale * scaleOf(run) });
  C.push({ tag: 'D5-pair0', src: 'w-kern-base', truth: 'w-kern-wide', find: 'DAY', replace: 'DAVAY', kern: null, extra: 0 });
  for (const c of C) {
    let extra = c.extra ?? 0;
    if (c.extraFrom) { const r0 = await runWidthEdit({ src: P2(c.src), out: join(dir, `${c.tag}-ref.pdf`), find: c.find, replace: c.replace, kern: c.kern }); extra = c.extraFrom(r0, await runOf(P2(c.src), c.find)); }
    const out = join(dir, `${c.tag}.pdf`);
    try {
      await runWidthEdit({ src: P2(c.src), out, find: c.find, replace: c.replace, kern: c.kern, extraD: extra });
      const L = await lineOf(P2(c.src), c.find);
      const f = await followerCheck(out, P2(c.truth), L.y, c.replace, 0.05), p = await penCheck(out, P2(c.truth), L.y, c.replace, 0.1);
      const j = await judge(c.tag, out, P2(c.truth), c.replace);
      const caught4 = /\bVISIBLE/.test(j.detail.replace(/NOT_VISIBLE/g, ''));
      console.log(`${c.tag.padEnd(12)} 일부러 더 민 양 ${extra.toFixed(3)}pt | ③ 뒤 글자 ${f.maxFollowerPt?.toFixed(3) ?? f.error} → ${f.ok ? '못 잡음' : '잡음'} · 펜 ${p.ok ? '못 잡음' : '잡음'} | ④ ${j.status} ${j.detail} → ${caught4 ? '잡음' : j.status === 'ERROR' ? '판정 못 함' : '못 잡음'}`);
    } catch (e) { console.log(`${c.tag} 오류 ${e.code ?? ''} ${String(e.message).slice(0, 160)}`); }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const step = process.argv[2];
  const f = { b1, b2, b3, c3, d }[step];
  if (!f) console.log('b1 | b2 | b3 | c3 | d'); else await f();
}
