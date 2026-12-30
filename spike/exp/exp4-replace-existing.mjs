// 항목 1: 원본 폰트 조각에 이미 있는 글자로 바꿔 저장한다.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURES, FIXTURE_DIR, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { findSpan, replaceSpan, lineBand, diffOutsideBand, diffInsideBand } from '../lib/edit.mjs';
import { renderPage, readPpm } from '../lib/render.mjs';

const DPI = 150;
// 기본은 TJ 조정값 보존. EXP4_KEEP_ADJ=0 이면 버린다(비교용).
const KEEP_ADJ = process.env.EXP4_KEEP_ADJ !== '0';
const CHECKS = 7; // 판정 항목 수(기준 5 + 확인 2). 모두 실행되지 않으면 PASS 로 두지 않는다.
const dir = join(OUT_DIR, 'exp4');
mkdirSync(dir, { recursive: true });
const fontList = (p) => execFileSync('pdffonts', [p], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean).length;
const results = [];
const compact = (t) => t.replace(/\s+/g, '');
const count = (t, w) => compact(t).split(w).length - 1;

for (const f of FIXTURES) {
  const [find, replace] = f.id.startsWith('en-') ? ['term', 'mert'] : ['계약', '약계'];
  const src = join(FIXTURE_DIR, `${f.id}.pdf`);
  const truth = join(FIXTURE_DIR, `${f.id}-swap.pdf`);
  const out = join(dir, `${f.id}.pdf`);
  const r = { id: f.id, status: 'PASS', checks: 0, notes: [] };
  const fail = (msg) => { r.status = 'FAIL'; r.notes.push(msg); };
  try {
    const doc = await loadPdf(src);
    const page = doc.getPage(0);
    const fonts = pageFonts(page);
    const parsed = parseContent(readPageContent(page));
    const runs = extractRuns(parsed.ops, fonts);
    const span = findSpan(runs, find);
    if (!span) throw new Error(`"${find}"을 찾지 못함`);
    const run = runs[span[0].runIndex]; // 줄 띠 계산에는 구간 첫 글자의 조각을 쓴다
    r.path = replaceSpan(parsed, runs, fonts, span, replace, { keepAdjustments: KEEP_ADJ }).path;
    writePageContent(page, serializeContent(parsed));
    await savePdf(doc, out);

    // 1) 다른 도구가 바뀐 글자를 읽는가
    const text = execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' });
    if (!text.includes(replace)) fail('pdftotext 결과에 바꾼 글자가 없음');
    r.checks++;
    // 2) 폰트가 늘지 않았는가
    if (fontList(out) !== fontList(src)) fail('폰트 개수가 달라짐');
    r.checks++;
    // 3) 그 줄 밖은 원본과 화소까지 같은가
    const band = lineBand(run, page.getSize().height, DPI);
    const a = readPpm(renderPage(src, 1, join(dir, `${f.id}.orig`), { dpi: DPI }));
    const b = readPpm(renderPage(out, 1, join(dir, `${f.id}.out`), { dpi: DPI }));
    const outside = diffOutsideBand(a, b, band);
    if (outside !== 0) fail(`줄 밖에서 화소 ${outside}개 다름`);
    r.checks++;
    // 4) 정답 PDF와 그 줄이 같은가
    const t = readPpm(renderPage(truth, 1, join(dir, `${f.id}.truth`), { dpi: DPI }));
    const inside = diffInsideBand(b, t, band);
    r.truthDiffRatio = inside.diff / inside.total;
    if (r.truthDiffRatio > 0.01) fail(`정답과 줄 안 화소 ${(r.truthDiffRatio * 100).toFixed(2)}% 다름`);
    r.checks++;
    if (diffOutsideBand(b, t, band) !== 0) fail('정답과 줄 밖 화소가 다름');
    r.checks++;
    // 6) 확인: 편집이 실제로 일어났는가 — 기준 4 는 원문과 정답이 거의 같으면 아무것도 안 해도 통과하므로 보완한다.
    const base = diffInsideBand(a, t, band).diff;
    r.base = base;
    r.baseRatio = base > 0 ? inside.diff / base : null;
    if (!(base > 0)) fail('원문과 정답의 줄 안 차이가 0이라 편집 효과를 확인할 수 없음');
    else if (inside.diff > base * 0.1) fail(`편집 효과 부족: 결과-정답 ${inside.diff} 화소가 원문-정답 ${base} 의 10% 초과`);
    r.checks++;
    // 7) 확인: 원래 낱말이 지워졌는가(횟수 비교)
    const textSrc = execFileSync('pdftotext', [src, '-'], { encoding: 'utf8' });
    if (count(text, replace) !== count(textSrc, replace) + 1) fail(`바꾼 낱말 횟수 ${count(textSrc, replace)} -> ${count(text, replace)} (+1 아님)`);
    if (count(text, find) !== count(textSrc, find) - 1) fail(`원래 낱말 횟수 ${count(textSrc, find)} -> ${count(text, find)} (-1 아님)`);
    r.checks++;
  } catch (e) {
    r.status = 'ERROR';
    r.notes.push(String(e.message ?? e));
  }
  if (r.status === 'PASS' && r.checks !== CHECKS) { r.status = 'ERROR'; r.notes.push(`판정 ${r.checks}/${CHECKS}개만 실행됨`); }
  results.push(r);
  console.log(r.status, r.id, `경로 ${r.path ?? '-'}`, `판정 ${r.checks}/${CHECKS}`, r.base !== undefined ? `원문-정답 ${r.base}화소, 결과-정답/원문-정답 ${r.baseRatio === null ? '-' : (r.baseRatio * 100).toFixed(1) + '%'}` : '',
  r.truthDiffRatio !== undefined ? `정답 대비 ${(r.truthDiffRatio * 100).toFixed(3)}%` : '', r.notes.join(' / '));
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2));
if (results.some((x) => x.status !== 'PASS')) process.exitCode = 1;
