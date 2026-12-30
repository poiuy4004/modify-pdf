// 항목 3: 원본 폰트 조각에 없는 글자를, 같은 폰트 파일로 만든 두 번째 폰트 조각으로 넣는다.
// 원본 폰트는 건드리지 않는다. 낱말이 한 글자 조각 안에 있으면 'single', 여러 조각에 걸치면 'multi' 경로.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import * as fontkit from '@cantoo/fontkit';
import { PDFName, PDFDict } from '@cantoo/pdf-lib';
import { FIXTURES, FIXTURE_DIR, OUT_DIR, findFontFile } from '../lib/targets.mjs';
import { loadPdf, savePdf } from '../lib/pdf-io.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { lineBand, diffOutsideBand, diffInsideBand } from '../lib/edit.mjs';
import { editAddFont } from '../lib/add-font-edit.mjs';
import { renderPage, readPpm } from '../lib/render.mjs';

// 대조 실험(EXP5_CONTROL=1): 같은 글자를 새 폰트 조각으로 다시 찍어 원문과 비교한다. 배치·크기가 아니라
// 폰트 조각의 형식이 만드는 그림 차이가 얼마인지 재는 용도라서, 판정 결과(FAIL)는 의미가 없다.
const CONTROL = process.env.EXP5_CONTROL === '1';
// 판정 해상도는 150 dpi 로 고정이다. EXP5_DPI 로 바꾸면 결과가 달라지므로(ko-pretendard 는 300 dpi 에서 0화소) 조사용으로만 쓴다.
const VERDICT_DPI = 150;
const DPI = Number(process.env.EXP5_DPI ?? VERDICT_DPI);
// 기본값이 아닌 실행(대조 모드, 다른 해상도)은 PASS 를 내지 않고 종료 코드 1 로 끝낸다.
// EXP5_RAW_RATIO=1: 폭 비율의 중앙값을 반올림 허용 없이 그대로 크기에 쓴다(비교용, 판정 아님).
const RAW_RATIO = process.env.EXP5_RAW_RATIO === '1';
const PROBE = CONTROL || DPI !== VERDICT_DPI || RAW_RATIO;
const PROBE_LABEL = '조사용(판정 아님)';
const NEW_FONT = 'MPF1'; // 쪽 자원에 등록할 새 폰트 이름
const CHECKS = 8; // 판정 항목 수. 모두 실행되지 않으면 PASS 로 두지 않는다.
const dir = join(OUT_DIR, `exp5${CONTROL ? '-control' : ''}${DPI !== VERDICT_DPI ? `-dpi${DPI}` : ''}${RAW_RATIO ? '-rawratio' : ''}`);
mkdirSync(dir, { recursive: true });
const results = [];
const hash = (b) => createHash('sha256').update(b).digest('hex');
const compact = (t) => t.replace(/\s+/g, '');
const count = (t, w) => compact(t).split(w).length - 1;
const pdffontRows = (p) => execFileSync('pdffonts', [p], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean);

// 원래 폰트들의 폰트 프로그램 바이트(없으면 Type3 글자 그림 항목 수)를 지문으로 만든다.
async function fontFingerprints(path) {
  const doc = await loadPdf(path);
  const out = new Map();
  for (const [key, info] of pageFonts(doc.getPage(0))) {
    const prog = info.fontProgram();
    if (prog) out.set(key, `프로그램 ${prog.length}B sha256 ${hash(prog)}`);
    else {
      const dict = doc.context.lookup(info.ref, PDFDict);
      const procs = dict.lookupMaybe(PDFName.of('CharProcs'), PDFDict);
      out.set(key, `CharProcs ${procs ? procs.keys().length : '없음'}`);
    }
  }
  return out;
}

for (const f of FIXTURES) {
  const [find, replace] = f.id.startsWith('en-') ? ['term', CONTROL ? 'term' : 'JUMBO'] : ['기간', CONTROL ? '기간' : '해지'];
  const src = join(FIXTURE_DIR, `${f.id}.pdf`);
  const truth = CONTROL ? src : join(FIXTURE_DIR, `${f.id}-new.pdf`);
  const out = join(dir, `${f.id}.pdf`);
  const r = { id: f.id, status: 'PASS', checks: 0, notes: [], dpi: DPI, control: CONTROL, rawRatio: RAW_RATIO, probe: PROBE };
  const fail = (msg) => { r.status = 'FAIL'; r.notes.push(msg); };
  try {
    const doc = await loadPdf(src);
    doc.registerFontkit(fontkit);
    const page = doc.getPage(0);
    // 같은 폰트 파일에서 필요한 글자만 담은 조각을 만든다. 파일·얼굴을 못 고르면 ERROR.
    const fontPath = findFontFile(f.family, f.style);
    r.fontFile = fontPath;
    const fontBytes = readFileSync(fontPath);
    // fontkit 의 create 는 두 번째 인자를 "가변 폰트 변형 이름"으로도 쓰므로, 폰트 묶음일 때만 PostScript 이름을 넘긴다.
    const isCollection = Array.isArray(fontkit.create(fontBytes).fonts);
    r.collection = isCollection;
    const faceName = isCollection ? f.ps : undefined;
    // 편집 절차(구간 찾기·새 글자 분할·크기 유도·명령 교체)는 lib/add-font-edit.mjs 의 editAddFont(1A-2 Task 3 에서 옮김, 동작 같음).
    const ed = await editAddFont(doc, { find, replace, fontBytes, faceName, control: CONTROL, rawRatio: RAW_RATIO, newFontName: NEW_FONT });
    Object.assign(r, ed.record);
    r.notes.push(...ed.notes);
    const first = ed.first;
    const before = await fontFingerprints(src);
    await savePdf(doc, out);

    // 1) 다른 도구가 바뀐 글자를 읽는가
    const text = execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' });
    if (!text.includes(replace)) fail('pdftotext 결과에 바꾼 글자가 없음');
    r.checks++;
    // 2) 폰트가 정확히 하나 늘었는가
    r.fonts = [pdffontRows(src).length, pdffontRows(out).length];
    if (r.fonts[1] !== r.fonts[0] + 1) fail(`폰트 정확히 +1 이어야 하는데 pdffonts ${r.fonts[0]} → ${r.fonts[1]}`);
    r.checks++;
    // 3) 그 줄 밖은 원본과 화소까지 같은가
    const band = lineBand(first, page.getSize().height, DPI);
    const a = readPpm(renderPage(src, 1, join(dir, `${f.id}.orig`), { dpi: DPI }));
    const b = readPpm(renderPage(out, 1, join(dir, `${f.id}.out`), { dpi: DPI }));
    const outside = diffOutsideBand(a, b, band);
    r.outside = outside;
    if (outside !== 0) fail(`줄 밖에서 화소 ${outside}개 다름`);
    r.checks++;
    // 4) 정답 PDF와 그 줄이 같은가
    const t = readPpm(renderPage(truth, 1, join(dir, `${f.id}.truth`), { dpi: DPI }));
    const inside = diffInsideBand(b, t, band);
    r.truthDiffRatio = inside.diff / inside.total;
    r.truthDiffPx = inside.diff;
    if (r.truthDiffRatio > 0.01) fail(`정답과 줄 안 화소 ${(r.truthDiffRatio * 100).toFixed(2)}% 다름`);
    r.checks++;
    // 5) 정답과 줄 밖도 같은가
    const truthOutside = diffOutsideBand(b, t, band);
    r.truthOutside = truthOutside;
    if (truthOutside !== 0) fail(`정답과 줄 밖 화소 ${truthOutside}개 다름`);
    r.checks++;
    // 6) 확인: 편집이 실제로 일어났는가
    const base = diffInsideBand(a, t, band).diff;
    r.base = base;
    r.baseRatio = base > 0 ? inside.diff / base : null;
    if (!(base > 0)) fail('원문과 정답의 줄 안 차이가 0이라 편집 효과를 확인할 수 없음');
    else if (inside.diff > base * 0.1) fail(`편집 효과 부족: 결과-정답 ${inside.diff} 화소가 원문-정답 ${base} 의 10% 초과`);
    r.checks++;
    // 7) 확인: 낱말 횟수
    const textSrc = execFileSync('pdftotext', [src, '-'], { encoding: 'utf8' });
    r.counts = { 새: [count(textSrc, replace), count(text, replace)], 원래: [count(textSrc, find), count(text, find)] };
    if (count(text, replace) !== count(textSrc, replace) + 1) fail(`바꾼 낱말 횟수 ${count(textSrc, replace)} -> ${count(text, replace)} (+1 아님)`);
    if (count(text, find) !== count(textSrc, find) - 1) fail(`원래 낱말 횟수 ${count(textSrc, find)} -> ${count(text, find)} (-1 아님)`);
    r.checks++;
    // 8) 확인: 원본 폰트 조각을 건드리지 않았는가
    const after = await fontFingerprints(out);
    for (const [key, v] of before) if (after.get(key) !== v) fail(`원본 폰트 ${key} 가 달라짐: ${v} → ${after.get(key)}`);
    r.untouched = [...before.entries()].length;
    r.checks++;
    r.sizeGrowth = readFileSync(out).length - readFileSync(src).length;
  } catch (e) {
    r.status = 'ERROR';
    r.notes.push(String(e.stack ?? e));
  }
  if (r.status === 'PASS' && r.checks !== CHECKS) { r.status = 'ERROR'; r.notes.push(`판정 ${r.checks}/${CHECKS}개만 실행됨`); }
  if (PROBE && r.status === 'PASS') r.status = PROBE_LABEL; // 기본이 아닌 실행은 PASS 를 내지 않는다
  if (PROBE) r.notes.push(`기본이 아닌 실행(대조 모드 ${CONTROL}, ${DPI}dpi, 원시 비율 ${RAW_RATIO}): 판정으로 쓰지 않음`);
  results.push(r);
  console.log(r.status, r.id, `${DPI}dpi`, `경로 ${r.path ?? '-'}`, `새 글자 "${r.newChars ?? ''}"`, `판정 ${r.checks}/${CHECKS}`);
  console.log('   ', `폰트 ${r.fonts?.join('→') ?? '-'}`, `줄 밖 ${r.outside ?? '-'}/${r.truthOutside ?? '-'}화소`,
    r.truthDiffRatio !== undefined ? `정답 대비 ${r.truthDiffPx}화소 (${(r.truthDiffRatio * 100).toFixed(3)}%)` : '',
    r.base !== undefined ? `원문-정답 ${r.base}화소, 결과/원문 ${r.baseRatio === null ? '-' : (r.baseRatio * 100).toFixed(1) + '%'}` : '',
    `크기 증가 ${r.sizeGrowth ?? '-'}B`, `보존한 조정값 ${r.keptAdj ?? '-'}`);
  console.log('   ', `폭 차이 ${r.widthDiffPt?.toFixed(3) ?? '-'}pt`, r.sizeCalc ? `Tf 크기 ${r.sizeCalc}` : '', r.fontMatch ?? '', r.counts ? JSON.stringify(r.counts) : '');
  if (r.notes.length) console.log('   ', r.notes.join(' / '));
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2));
if (PROBE || results.some((x) => x.status !== 'PASS')) process.exitCode = 1;
