// 1A-2 Task 3 수정 2차 — "실제로 모양이 다른 글리프 하나를 단독 구간으로 넣으면 보이는가" 독립 관찰.
// 사용: node spike/exp/exp12f-single.mjs
// 방법: 원래 문서의 글자 하나(문서 안 첫 번째)를 같은 글자로 바꾸되, 다른 파일의 글리프로 다시 찍는다(편집기 control 모드 =
//   원본 폰트에 있는 글자도 새 폰트로). 글자 수가 같으므로 원래 TJ 조정값이 그대로 옮겨지고, 정답은 편집 전 문서 그 자체다.
//   판정 구간 = 그 글자 하나(단독 구간). 도구(세 엔진 judgeSpan + 위치) + 비교 그림 눈 확인(엔진별로 따로 적음).
// 관찰(서로 다른 글자·거리대·글꼴 쌍). 판정 도구(pageGeometry)는 문서에 한 번만 나오는 글자만 다루므로 그런 글자만 고른다
// (첫 실행에서 '은'·'t' 는 "글자 묶음이 2곳" 으로 ERROR — 그래서 바꿈):
//   ko-notoserifkr(Noto Serif KR 1.001 문서)에 Source Han Serif KR 2.003 의 '일'(12.0‰), '3'(12.0‰), '6'(24.3‰), 'r'(22.5‰), 'N'(31.6‰), '1'(>50‰)
//   ko-notosanskr(Noto Sans KR 2.004 문서, pdf3)에 Source Han Sans KR 2.005 의 'C'(5.4‰)
// 대조(기대 고정, 측정 전): 같은 파일로 다시 찍기 '일' → 세 엔진 NOT_VISIBLE; 이웃 굵기(Noto Serif 1.001 Medium)의 '일' → 세 엔진 VISIBLE.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { ext, FIXTURE_PDF } from '../lib/exp12-candidates.mjs';
import { makeEdit, judgeEdit, JUDGE_ENGINES } from '../lib/exp12-edit.mjs';
import { openFace, glyphEm } from '../lib/font-match.mjs';
import { filledDistance } from '../lib/filled-shape.mjs';

const dir = join(OUT_DIR, 'exp12', 'single');
const P4 = (id) => join(ROOT, 'spike/fixtures/pdf4', `${id}.pdf`);
const serifDoc = { id: 'ko-notoserifkr', pdf: P4('ko-notoserifkr'), orig: ext('noto-cjk-notoserifkr-regular') };
const sansDoc = { id: 'ko-notosanskr', pdf: FIXTURE_PDF('ko-notosanskr'), orig: ext('noto-cjk-notosanskr-regular') };
const O = (kind, doc, ch, spec) => ({ kind, doc, ch, spec });
const OBS = () => [
  O('control-same', serifDoc, '일', serifDoc.orig),
  O('control-neighbor', serifDoc, '일', ext('noto-cjk-notoserifkr-medium')),
  O('obs', serifDoc, '일', ext('source-han-serif-kr-regular')),
  O('obs', serifDoc, '3', ext('source-han-serif-kr-regular')),
  O('obs', serifDoc, '6', ext('source-han-serif-kr-regular')),
  O('obs', serifDoc, 'r', ext('source-han-serif-kr-regular')),
  O('obs', serifDoc, 'N', ext('source-han-serif-kr-regular')),
  O('obs', serifDoc, '1', ext('source-han-serif-kr-regular')),
  O('obs', sansDoc, 'C', ext('source-han-sans-kr-regular')),
];
// 비교 그림(spike/out/exp12/single/sheets/<태그>-all.png, 행 = poppler, mac, pdfjs)을 엔진별로 본 결과. 키 `${태그}:${엔진}`.
// 2026-12-03 수정 2차, 쌓은 시트(행 = poppler 150dpi, mac 1600dpi 축소, pdfjs 150dpi)를 열어 행마다 결과·정답 칸을 나란히 보고 적음.
const T = (ch, label) => `ko-notoserifkr--${ch}--${label}`;
const SH = 'source-han-serif-kr-regular';
export const EYE = {
  [`${T('일', SH)}:poppler`]: '구별 못 함 — 차이 칸은 ㅇ 테두리 고리만 빨강, 결과·정답의 일은 같아 보임',
  [`${T('일', SH)}:mac`]: '구별 못 함 — 작은 그림에서 ㅇ 위에 점 몇 개',
  [`${T('일', SH)}:pdfjs`]: '구별 못 함 — poppler 와 같은 ㅇ 고리, 획 모양은 같아 보임',
  [`${T('3', SH)}:poppler`]: '구별 못 함 — 차이 칸은 3 테두리 전체 점선(폭 557/539 로 글자 자체 크기 차), 나란히 보면 같아 보임',
  [`${T('3', SH)}:mac`]: '구별 못 함 — 작은 그림, 3 에 가는 빨강',
  [`${T('3', SH)}:pdfjs`]: '구별 못 함 — 3 테두리 점선, 모양 차이는 눈에 안 띔',
  [`${T('6', SH)}:poppler`]: '구별 못 함(글자) — 6 은 테두리 점선, 뒤 0 이 0.23pt 밀려 굵게 빨강(폭 558/539 — 모양이 아니라 위치)',
  [`${T('6', SH)}:mac`]: '구별 못 함 — 작은 그림, 뒤 "001" 전체가 빨강(밀림)',
  [`${T('6', SH)}:pdfjs`]: '구별 못 함(글자) — 뒤 001 테두리 빨강(밀림)',
  [`${T('r', SH)}:poppler`]: '구별 못 함 — r 의 꼭지(왼쪽 위 세리프)에 빨강, 나란히 보면 같아 보임',
  [`${T('r', SH)}:mac`]: '구별 못 함 — 작은 그림, r 과 뒤 N 일부 빨강(밀림 0.1pt)',
  [`${T('r', SH)}:pdfjs`]: '구별 못 함(글자) — 뒤 "act N" 테두리 빨강(밀림)',
  [`${T('N', SH)}:poppler`]: '판단 어려움 — 차이 칸은 N 전체 빨강(대각선 획), 결과·정답 칸을 나란히 보면 거의 같아 보임',
  [`${T('N', SH)}:mac`]: '판단 어려움 — 작은 그림, N 전체 빨강',
  [`${T('N', SH)}:pdfjs`]: '판단 어려움 — N 대각선 획이 빨강, 뒤 o 테두리도 빨강(밀림 0.024pt)',
  [`${T('1', SH)}:poppler`]: '구별 못 함 — 차이 칸은 1 전체 빨강(아래 받침), 결과·정답 칸에서는 같아 보임. 400dpi 로 따로 그려 봐도(pdftoppm) 구별 못 함',
  [`${T('1', SH)}:mac`]: '구별 못 함 — 작은 그림, 1 전체 빨강',
  [`${T('1', SH)}:pdfjs`]: '판단 어려움 — 1 이 진하게 빨강(받침 포함)',
  ['ko-notosanskr--C--source-han-sans-kr-regular:poppler']: '구별 못 함 — C 끝 점 몇 개',
  ['ko-notosanskr--C--source-han-sans-kr-regular:mac']: '구별 못 함 — C 끝 점 한두 개',
  ['ko-notosanskr--C--source-han-sans-kr-regular:pdfjs']: '구별 못 함 — C 위·아래 끝 점',
};

rmSync(dir, { recursive: true, force: true });
mkdirSync(join(dir, 'sheets'), { recursive: true });
const rows = [], checks = [];
for (const o of OBS()) {
  const tag = `${o.doc.id}--${o.ch === '.' ? 'dot' : o.ch}--${o.spec.label}`;
  const out = join(dir, `${tag}.pdf`);
  const r = { kind: o.kind, doc: o.doc.id, ch: o.ch, label: o.spec.label, tag };
  try {
    const of = openFace(o.doc.orig).face, cf = openFace(o.spec).face, cp = o.ch.codePointAt(0);
    r.filled = filledDistance(glyphEm(of, of.glyphForCodePoint(cp)), glyphEm(cf, cf.glyphForCodePoint(cp)), { stopAbove: 50 });
    r.adv = [(cf.glyphForCodePoint(cp).advanceWidth / cf.unitsPerEm) * 1000, (of.glyphForCodePoint(cp).advanceWidth / of.unitsPerEm) * 1000];
    const ed = await makeEdit({ fixturePdf: o.doc.pdf, spec: o.spec, type3: false, control: true }, out, { find: o.ch, replace: o.ch });
    r.path = ed.record.path;
    const j = await judgeEdit(tag, out, o.doc.pdf, join(dir, 'sheets'), o.ch);
    r.pos = j.pos; r.cells = Object.fromEntries(JUDGE_ENGINES.map((en) => [en, { verdict: j.cells[en]?.verdict, spanLimits: j.cells[en]?.spanLimits, reasons: j.cells[en]?.reasons }]));
  } catch (err) { r.error = String(err.stack ?? err); }
  rows.push(r);
  const vis = r.cells ? JUDGE_ENGINES.map((en) => r.cells[en].verdict) : [];
  let status = 'INFO';
  if (r.error || vis.includes('ERROR') || r.pos?.error) status = 'ERROR';
  else if (o.kind === 'control-same') status = vis.every((v) => v === 'NOT_VISIBLE') ? 'PASS' : 'ERROR';
  else if (o.kind === 'control-neighbor') status = vis.every((v) => v === 'VISIBLE') ? 'PASS' : 'ERROR';
  else if (JUDGE_ENGINES.some((en) => !EYE[`${tag}:${en}`])) status = 'NEEDS_EYE';
  else status = 'INFO';
  checks.push({ name: tag, kind: o.kind, status });
  console.log(`${status.padEnd(9)} ${o.kind.padEnd(16)} ${o.doc.id.padEnd(15)} '${o.ch}' ← ${o.spec.label.padEnd(30)} | 칠한 모양 ${r.filled === undefined ? '-' : r.filled > 50 ? '>50' : r.filled.toFixed(2)}‰ 폭 ${r.adv?.map((v) => v.toFixed(1)).join('/') ?? '-'} | 위치 ${r.pos?.maxDistPt?.toFixed(4) ?? '-'}pt | ${JUDGE_ENGINES.map((en, k) => `${en} ${vis[k]}${r.cells?.[en]?.spanLimits?.length ? `[${r.cells[en].spanLimits}]` : ''}${EYE[`${tag}:${en}`] ? ` 눈:${EYE[`${tag}:${en}`]}` : ''}`).join(' | ')}${r.error ? ' | ' + r.error.split('\n')[0] : ''}`);
}
writeFileSync(join(OUT_DIR, 'exp12', 'results-f.json'), JSON.stringify({ at: new Date().toISOString(), checks, rows }, null, 1));
const tally = {};
for (const c of checks) tally[c.status] = (tally[c.status] ?? 0) + 1;
console.log(`results-f.json: ${JSON.stringify(tally)}`);
if (checks.some((c) => ['ERROR', 'NEEDS_EYE'].includes(c.status))) process.exitCode = 1;
