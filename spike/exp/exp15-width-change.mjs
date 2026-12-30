// 1A-2 Task 6: 폭이 달라지는 수정과 낱말 일부 수정(결정 E). 사용: node spike/exp/exp15-width-change.mjs
//
// 미리 고정한 것(측정 전에 커밋, 결과를 본 뒤 바꾸지 않는다):
// - 편집: lib/edit.mjs replaceSpan → lib/edit-width.mjs(규칙은 그 파일 머리). 새 글자 커닝 정책 = 'font'(그 문서를 만든 폰트 파일을
//   fontkit 으로 배치한 쌍 커닝, 기능은 fontkit 기본). 새 쌍에 0 이 아닌 커닝이 하나라도 있으면 정책 'none' 도 돌려 기록만 한다.
// - 대상(브리프가 정한 것 = 판정 대상): Step 3 6종 × 넓어짐·좁아짐(정답 pdf2/w-<id>-wide|narrow.pdf, 원문 w-<id>-base.pdf,
//   같은 프로그램이 같은 실행에서 만듦), Step 4 Chrome 2종 '기간'→'기준일'('준' 은 새 폰트: 나눔고딕은 pdf-lib CID 부분 내장,
//   Pretendard Type 3 문서는 Task 2 방식 Type 3).
// - 확인(케이스마다): ① pdftotext -raw 가 정답과 같은 글(빈칸 묶음은 하나로) ② 줄 밖 화소가 원본과 같음(poppler 150dpi, 띠 =
//   기준선 위 1.2em ~ 아래 0.4em) ③ 같은 줄 뒤 글자(새 낱말 뒤, 빈칸 제외) 원점이 정답과 TOL_FOLLOW 이내(우리 추출기
//   extractPageRuns) ③b PDF.js 그리기 경로 펜 원점(Task 5 기준 A)으로 그 줄 전체(앞·새 낱말·뒤) TOL_PEN 이내
//   ③c poppler 낱말 상자(-bbox-layout) 그 줄 낱말의 시작·끝 TOL_POPPLER 이내 ④ 세 엔진(poppler·mac·pdfjs) judgeSpan 으로 그 줄
//   전체(빈칸 뺀 글자열) NOT_VISIBLE + compareGlyphOrigins ok — instrument-notes.md 규칙: spanLimits·positionSuspect 가 붙은 칸은
//   비교 그림을 직접 본 결과(EYE)가 있어야 하고 '구별됨'이면 실패, 없으면 NEEDS_EYE ⑤ 폰트 수 = 원본(Step 4 는 원본 + 1)
//   ⑥ 옛 낱말·새 낱말 횟수(빈칸 뺀 pdftotext)가 정답과 같음. poppler 띠 안 화소 차이(결과 대 정답)는 기록만.
// - 양성 대조: 같은 편집을 밀기 끔(shift:false, 뒤 글자를 제자리에 둠)으로 만든 결과는 ③ 에서 걸려야 한다(검출 = ③ 실패).
//   ③b·③c·④ 도 돌려 기록만 한다.
// - 판정: 브리프 대상 14개가 모두 ①~⑥ 통과이고 대조 14개가 모두 검출이면 PASS. 하나라도 ERROR 면 ERROR, NEEDS_EYE 면 NEEDS_EYE.
// - 추가(판정 밖, 같은 확인으로 기록): kern(양쪽 경계 쌍이 커닝 쌍, 넓어짐 'DAY'→'DAVAY'·좁아짐 'DAVAY'→'DAY'),
//   tz(Tz 90·Tc −2, 한컴 식 합성), tc(Tc 0.6 합성). tz 는 판정 도구(word-box)가 Tz 쪽을 다루지 않아 ④ 가 ERROR 로 남는다(예상).
// - 거절 확인(판정 밖, 기대 고정): 아래 REFUSALS 의 기대 코드와 같으면 AS_EXPECTED.
// - 양쪽 정렬(판정 밖): w-just-base 첫 줄 'three'→'thirteen' 을 밀었을 때 오른쪽 여백을 넘는 양(pt)을 잰다.
// - 실제 문서(판정 밖, 탐색): REAL 의 쪽마다 고정 규칙으로 고른 낱말에 좁히기(둘째 글자 빼기)·넓히기(둘째 글자 겹치기).
//   결과: 편집+위치 확인(PDF.js 펜 원점으로 앞 글자 그대로·뒤 글자 +d·다음 구획 그대로, TOL_PEN) / 거절(이유) / 틀림.
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT, findFontFile } from '../lib/targets.mjs';
import { runWidthEdit } from '../lib/width-edit-run.mjs';
import { textCheck, wordCountCheck, fontCount, lineOf, followerCheck, penCheck, popplerCheck, pixelCheck, ourGlyphs } from '../lib/width-check.mjs';
import { judgeEdit, JUDGE_ENGINES } from '../lib/exp12-edit.mjs';
import { realDocEdits } from '../lib/width-real.mjs';

export const TOL_FOLLOW = 0.05;
export const TOL_PEN = 0.1;
export const TOL_POPPLER = 0.1;
const P2 = (n) => join(ROOT, 'spike/fixtures/pdf2', `${n}.pdf`);
const dir = join(OUT_DIR, 'exp15');
const sheets = join(dir, 'sheets');

export const FONT = {
  nanumgothic: { file: findFontFile('Nanum Gothic', 'Regular'), ps: 'NanumGothic' },
  nanummyeongjo: { file: findFontFile('Nanum Myeongjo', 'Regular'), ps: 'NanumMyeongjo' },
  pretendard: { file: findFontFile('Pretendard', 'Regular') },
  times: { file: findFontFile('Times New Roman', 'Regular') },
};
export const kernFont = { 'ko-nanumgothic': 'nanumgothic', 'ko-nanummyeongjo': 'nanummyeongjo', 'ko-pretendard': 'pretendard', 'en-times': 'times', 'ko-chrome-nanumgothic': 'nanumgothic', 'ko-chrome-pretendard': 'pretendard', tz: 'nanumgothic', tc: 'nanumgothic', kern: 'times', just: 'times' };
const WORDS = { ko: { wide: ['3일', '30일'], narrow: ['이내로', '내로'] }, en: { wide: ['three', 'thirteen'], narrow: ['contract', 'pact'] } };
const C = (group, id, dirn, find, replace, src, truth, extra = {}) => ({ group, id, dirn, find, replace, src, truth, tag: `${id}-${dirn}`, ...extra });
export function cases() {
  const out = [];
  for (const id of ['ko-nanumgothic', 'ko-nanummyeongjo', 'ko-pretendard', 'en-times', 'ko-chrome-nanumgothic', 'ko-chrome-pretendard']) {
    for (const dirn of ['wide', 'narrow']) { const [f, r] = WORDS[id.startsWith('en-') ? 'en' : 'ko'][dirn]; out.push(C('step3', id, dirn, f, r, P2(`w-${id}-base`), P2(`w-${id}-${dirn}`))); }
  }
  out.push(C('step4', 'ko-chrome-nanumgothic', 'mixed', '기간', '기준일', P2('w-ko-chrome-nanumgothic-base'), P2('w-ko-chrome-nanumgothic-mixed'), { newFont: { kind: 'cid', ...FONT.nanumgothic, name: 'MPF1', chars: '준' }, extraFonts: 1 }));
  out.push(C('step4', 'ko-chrome-pretendard', 'mixed', '기간', '기준일', P2('w-ko-chrome-pretendard-base'), P2('w-ko-chrome-pretendard-mixed'), { newFont: { kind: 'type3', ...FONT.pretendard, name: 'MPT3', chars: '준' }, extraFonts: 1 }));
  out.push(C('extra', 'kern', 'wide', 'DAY', 'DAVAY', P2('w-kern-base'), P2('w-kern-wide')));
  out.push(C('extra', 'kern', 'narrow', 'DAVAY', 'DAY', P2('w-kern-wide'), P2('w-kern-base')));
  for (const id of ['tz', 'tc']) for (const dirn of ['wide', 'narrow']) { const [f, r] = WORDS.ko[dirn]; out.push(C('extra', id, dirn, f, r, P2(`w-${id}-base`), P2(`w-${id}-${dirn}`))); }
  return out;
}
// 거절 확인: 기대 코드(null = 편집되어야 함, 그때 keep 의 글자들은 원래 자리)
export const REFUSALS = [
  { tag: 'refuse-form', src: P2('w-refuse-form'), find: 'contract', replace: 'pact', expect: 'follower-in-form' },
  { tag: 'refuse-unknown', src: P2('w-refuse-unknown'), find: 'contract', replace: 'pact', expect: 'follower-unsupported' },
  { tag: 'refuse-cols-overlap', src: P2('w-refuse-cols'), find: 'term', replace: 'termination', expect: 'overlap-next-segment' },
  { tag: 'refuse-cols-ok', src: P2('w-refuse-cols'), find: 'term', replace: 'terms', expect: null, keep: 'threedays.' },
  { tag: 'refuse-r2', src: P2('w-ko-nanumgothic-base'), find: '기간', replace: '기준', expect: 'glyph-missing' },
];
export const REAL = [
  { file: 'mois-2025plan-coop.pdf', family: 'Hancom', pages: [1, 2] },
  { file: 'wsu-rules-2-1-1a.pdf', family: 'Hancom', pages: [1, 2] },
  { file: 'kiri-trend20250929_6.pdf', family: 'Hancom', pages: [2] },
  { file: 'hanabank-pdf_230411_1.pdf', family: 'MS Word', pages: [1, 2] },
  { file: 'icbc-seoul-I311649828041848.pdf', family: 'MS Word', pages: [1] },
  { file: 'kdi-leaflet-kr-2026.pdf', family: 'InDesign', pages: [1, 2] },
  { file: 'nps-2024-sr-kor.pdf', family: 'InDesign', pages: [3] },
];
// 비교 그림을 직접 열어 본 결과. 키 `${태그}:${엔진}` → '구별 안 됨 — …' | '구별됨 — …' | '판단 어려움 — …'. 측정 뒤에 채운다.
export const EYE = {
  // 2026-12-04 run2 비교 그림(sheets/*-poppler.png, 결과·정답·겹침)을 직접 봄. 표시는 poppler stderr 경고(Type 3 'Bad bounding box', 1A 부터 알려진 것).
  'ko-chrome-pretendard-wide:poppler': '구별 안 됨 — "계약 기간은 30일 이내로 한다." 결과·정답 글자 모양·간격 같고 겹침에 어긋난 테두리 없음',
  'ko-chrome-pretendard-narrow:poppler': '구별 안 됨 — "계약 기간은 3일 내로 한다." 결과·정답 같고 겹침에 어긋남 없음',
  'ko-chrome-pretendard-mixed:poppler': '구별 안 됨 — "계약 기준일은 3일 이내로 한다." 새 Type 3 글자 \'준\' 포함 결과·정답 같고 겹침에 어긋남 없음',
};

const eyeVerdict = (s) => (!s ? null : s.startsWith('구별됨') ? 'seen' : s.startsWith('구별 안 됨') ? 'unseen' : 'unsure');
export async function checks(c, out, { lineText, step4, newWord }) {
  const res = {};
  const L = await lineOf(c.src, c.find);
  res.text = textCheck(out, c.truth);
  res.pixel = pixelCheck(c.src, out, c.truth, L.y, L.em, L.height, dir, c.tagRun ?? c.tag);
  res.follow = await followerCheck(out, c.truth, L.y, newWord, TOL_FOLLOW);
  res.pen = await penCheck(out, c.truth, L.y, newWord, TOL_PEN);
  res.poppler = popplerCheck(out, c.truth, L.height - L.y, TOL_POPPLER);
  res.fonts = { result: fontCount(out), orig: fontCount(c.src), want: fontCount(c.src) + (step4 ? 1 : 0) };
  res.fonts.ok = res.fonts.result === res.fonts.want;
  res.words = wordCountCheck(out, c.truth, [c.find, c.replace]);
  try {
    const j = await judgeEdit(c.tagRun ?? c.tag, out, c.truth, sheets, lineText);
    res.judge = { pos: j.pos, cells: Object.fromEntries(Object.entries(j.cells).map(([en, x]) => [en, { verdict: x.verdict, spanLimits: x.spanLimits, positionSuspect: x.positionSuspect, reasons: x.reasons, metrics: x.metrics, sheet: x.sheet }])), stacked: j.stacked };
  } catch (e) { res.judge = { error: String(e.message ?? e) }; }
  return res;
}
// ④ 판정 읽기(instrument-notes 규칙)
export function judgeStatus(tag, j) {
  if (!j || j.error || j.pos?.error) return { status: 'ERROR', detail: j?.error ?? j?.pos?.error ?? '없음' };
  const cells = JUDGE_ENGINES.map((en) => ({ en, ...j.cells[en], eye: EYE[`${tag}:${en}`] }));
  if (cells.some((x) => x.verdict === 'ERROR')) return { status: 'ERROR', detail: cells.map((x) => `${x.en} ${x.verdict}`).join(', ') };
  let status = j.pos.ok ? 'PASS' : 'FAIL';
  for (const x of cells) {
    if (x.verdict === 'VISIBLE') status = 'FAIL';
    const needEye = x.spanLimits?.length || x.positionSuspect;
    if (needEye) {
      const v = eyeVerdict(x.eye);
      if (v === 'seen' || v === 'unsure') status = 'FAIL';
      else if (!v && status !== 'FAIL') status = 'NEEDS_EYE';
    }
  }
  return { status, detail: cells.map((x) => `${x.en} ${x.verdict}${x.spanLimits?.length ? `[${x.spanLimits}]` : ''}${x.positionSuspect ? ' 위치의심' : ''}${x.eye ? ` 눈:${x.eye}` : ''}`).join(' | ') + ` | 원점 ${j.pos.maxDistPt.toFixed(4)}pt` };
}
export const lineTextOf = async (truth, y) => (await ourGlyphs(truth)).glyphs.filter((g) => Math.abs(g.o[1] - y) <= 0.5 && !/^[\s\u0000-\u001f]*$/.test(g.text)).sort((a, b) => a.o[0] - b.o[0]).map((g) => g.text).join('');

async function runCase(c) {
  const row = { ...c, src: c.src.replace(ROOT, ''), truth: c.truth.replace(ROOT, '') };
  const kern = { ...FONT[kernFont[c.id]] };
  const base = { src: c.src, find: c.find, replace: c.replace, kern, newFont: c.newFont };
  const L = await lineOf(c.src, c.find);
  const lineText = await lineTextOf(c.truth, L.y);
  const newWord = c.replace;
  try {
    const out = join(dir, `${c.tag}.pdf`);
    row.edit = await runWidthEdit({ ...base, out });
    row.checks = await checks(c, out, { lineText, step4: c.group === 'step4', newWord });
  } catch (e) { row.error = String(e.stack ?? e); return row; }
  try {
    const out = join(dir, `${c.tag}-noshift.pdf`);
    row.control = { edit: await runWidthEdit({ ...base, out, shift: false }) };
    row.control.checks = await checks({ ...c, tagRun: `${c.tag}-noshift` }, out, { lineText, step4: c.group === 'step4', newWord });
  } catch (e) { row.control = { error: String(e.stack ?? e) }; }
  if (row.edit.kernPairs?.some((p) => p.value !== 0)) {
    try {
      const out = join(dir, `${c.tag}-kernnone.pdf`);
      row.kernNone = { edit: await runWidthEdit({ ...base, out, kern: null }) };
      row.kernNone.checks = await checks({ ...c, tagRun: `${c.tag}-kernnone` }, out, { lineText, step4: c.group === 'step4', newWord });
    } catch (e) { row.kernNone = { error: String(e.stack ?? e) }; }
  }
  return row;
}

function caseStatus(r) {
  if (r.error) return { status: 'ERROR', fails: [r.error.split('\n')[0]] };
  const k = r.checks, fails = [];
  if (!k.text.ok) fails.push('① 글');
  if (!k.pixel.ok) fails.push(`② 줄 밖 ${k.pixel.outside}화소`);
  if (!k.follow.ok) fails.push(`③ ${k.follow.error ?? k.follow.maxFollowerPt.toFixed(4) + 'pt'}`);
  if (!k.pen.ok) fails.push(`③b ${k.pen.error ?? 'pen'}`);
  if (!k.poppler.ok) fails.push(`③c ${k.poppler.error ?? k.poppler.maxPt.toFixed(4) + 'pt'}`);
  const j = judgeStatus(r.tag, k.judge);
  if (j.status !== 'PASS') fails.push(`④ ${j.status}`);
  if (!k.fonts.ok) fails.push(`⑤ ${k.fonts.result}≠${k.fonts.want}`);
  if (!k.words.ok) fails.push('⑥ 횟수');
  const status = j.status === 'ERROR' ? 'ERROR' : fails.length === 1 && j.status === 'NEEDS_EYE' ? 'NEEDS_EYE' : fails.length ? 'FAIL' : 'PASS';
  return { status, fails, judge: j };
}
const controlDetected = (r) => (r.control?.checks ? !r.control.checks.follow.ok : null);

async function runRefusals() {
  const out = [];
  for (const x of REFUSALS) {
    const row = { tag: x.tag, expect: x.expect };
    try {
      const o = join(dir, `${x.tag}.pdf`);
      row.edit = await runWidthEdit({ src: x.src, out: o, find: x.find, replace: x.replace, kern: FONT.times });
      row.got = null;
      if (x.keep) {
        // 다른 칸(마지막 글자들)이 제자리에 남았는가
        const tail = async (p) => (await ourGlyphs(p)).glyphs.filter((g) => !/^\s*$/.test(g.text)).slice(-[...x.keep].length);
        const a = await tail(x.src), b = await tail(o);
        row.keepText = b.map((g) => g.text).join('');
        row.keepMaxPt = Math.max(...a.map((g, k) => Math.hypot(g.o[0] - b[k].o[0], g.o[1] - b[k].o[1])));
      }
    } catch (e) { row.got = e.code ?? `throw:${String(e.message).slice(0, 80)}`; row.message = String(e.message); }
    row.status = row.got === x.expect && (!x.keep || (row.keepText === x.keep && row.keepMaxPt < 1e-3)) ? 'AS_EXPECTED' : 'NOT_AS_EXPECTED';
    out.push(row);
  }
  return out;
}

async function runJustified() {
  const o = join(dir, 'just-wide.pdf');
  const row = { tag: 'just-wide' };
  try {
    row.edit = await runWidthEdit({ src: P2('w-just-base'), out: o, find: 'three', replace: 'thirteen', kern: FONT.times });
    const L = await lineOf(P2('w-just-base'), 'three');
    const nbEnd = async (p, y) => Math.max(...(await ourGlyphs(p)).glyphs.filter((g) => Math.abs(g.o[1] - y) <= 0.5 && !/^\s*$/.test(g.text)).map((g) => g.o[0] + g.adv));
    const all = (await ourGlyphs(P2('w-just-base'))).glyphs.filter((g) => !/^\s*$/.test(g.text));
    row.rightMarginPt = Math.max(...all.map((g) => g.o[0] + g.adv));
    row.lineEndBefore = await nbEnd(P2('w-just-base'), L.y);
    row.lineEndAfter = await nbEnd(o, L.y);
    row.overflowPt = row.lineEndAfter - row.rightMarginPt;
    row.truthText = textCheck(o, P2('w-just-wide'));
  } catch (e) { row.error = String(e.stack ?? e); }
  return row;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(sheets, { recursive: true });
  const rows = [];
  for (const c of cases()) {
    const r = await runCase(c);
    r.verdict = caseStatus(r);
    r.detected = controlDetected(r);
    rows.push(r);
    const k = r.checks;
    const f = (v, n = 4) => (v === null || v === undefined ? '-' : v.toFixed(n));
    console.log(`${r.verdict.status.padEnd(9)} ${r.group.padEnd(5)} ${r.tag.padEnd(28)} ${c.find}→${c.replace} | d ${f(r.edit?.shiftPt, 3)}pt 뒤글자 ${r.edit?.followers ?? '-'} | ③ ${k ? f(k.follow.maxFollowerPt) : '-'} (낱말 ${k ? f(k.follow.maxNewWordPt) : '-'}) ③b ${k ? (k.pen.error ?? f(Math.max(k.pen.maxFollowerPt, k.pen.maxNewWordPt ?? 0, k.pen.maxBeforePt ?? 0))) : '-'} ③c ${k ? (k.poppler.error ?? f(k.poppler.maxPt)) : '-'} | ② ${k?.pixel.outside ?? '-'} 띠안 ${k?.pixel.insideVsTruth ? (k.pixel.insideVsTruth.ratio * 100).toFixed(2) + '%' : '-'} | ① ${k?.text.ok ?? '-'} ⑤ ${k ? `${k.fonts.result}/${k.fonts.want}` : '-'} ⑥ ${k?.words.ok ?? '-'} | ④ ${r.verdict.judge?.detail ?? '-'} | 커닝 ${JSON.stringify(r.edit?.kernPairs?.filter((p) => p.value) ?? [])} | 대조(밀기 끔) ③ ${r.control?.checks ? f(r.control.checks.follow.maxFollowerPt, 3) : r.control?.error ?? '-'} → ${r.detected ? '검출' : '못 잡음'}${r.kernNone?.checks ? ` | 커닝 없음 ③ ${f(r.kernNone.checks.follow.maxFollowerPt)} ③b ${r.kernNone.checks.pen.error ?? f(r.kernNone.checks.pen.maxNewWordPt)} ④ ${judgeStatus(`${r.tag}-kernnone`, r.kernNone.checks.judge).detail}` : ''}${r.verdict.fails.length ? ' | 실패: ' + r.verdict.fails.join(', ') : ''}`);
  }
  const refusals = await runRefusals();
  for (const x of refusals) console.log(`${x.status} 거절 ${x.tag}: 기대 ${x.expect} / 결과 ${x.got}${x.keepText !== undefined ? ` (남길 글자 '${x.keepText}' 최대 이동 ${x.keepMaxPt.toFixed(5)}pt)` : ''}${x.message ? ' — ' + x.message : ''}`);
  const just = await runJustified();
  console.log(`양쪽 정렬: ${just.error ?? `d ${just.edit.shiftPt.toFixed(3)}pt, 줄 끝 ${just.lineEndBefore.toFixed(2)} → ${just.lineEndAfter.toFixed(2)}, 오른쪽 여백 ${just.rightMarginPt.toFixed(2)}, 넘침 ${just.overflowPt.toFixed(2)}pt`}`);
  const real = await realDocEdits(REAL, join(dir, 'real'), TOL_PEN);
  for (const x of real) console.log(`실제 ${x.family.padEnd(8)} ${x.file} p${x.page} ${x.dirn ?? ''} ${x.word ? `'${x.word}'→'${x.replace}'` : ''}: ${x.outcome}${x.detail ? ' — ' + x.detail : ''}`);

  const brief = rows.filter((r) => r.group !== 'extra');
  const st = brief.map((r) => r.verdict.status);
  const det = brief.map((r) => r.detected);
  let verdict = st.every((s) => s === 'PASS') && det.every((d) => d === true) ? 'PASS' : 'FAIL';
  if (st.includes('ERROR') || det.some((d) => d === null)) verdict = 'ERROR';
  else if (verdict === 'FAIL' && st.every((s) => s === 'PASS' || s === 'NEEDS_EYE') && det.every((d) => d === true)) verdict = 'NEEDS_EYE';
  const tally = (xs) => xs.reduce((m, s) => ({ ...m, [s]: (m[s] ?? 0) + 1 }), {});
  console.log(`브리프 대상 ${brief.length}: ${JSON.stringify(tally(st))}, 양성 대조 검출 ${det.filter((d) => d === true).length}/${det.length}`);
  console.log(`추가(판정 밖): ${rows.filter((r) => r.group === 'extra').map((r) => `${r.tag} ${r.verdict.status}`).join(', ')}`);
  console.log(`판정: ${verdict}`);
  writeFileSync(join(dir, 'results.json'), JSON.stringify({ at: new Date().toISOString(), tolerances: { TOL_FOLLOW, TOL_PEN, TOL_POPPLER }, verdict, rows, refusals, just, real }, null, 1));
  if (verdict !== 'PASS') process.exitCode = 1;
}
