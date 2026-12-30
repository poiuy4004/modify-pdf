// 굵게 획 비율 재기(4단계 B 과제 4 — 계획 D20, 스펙 5.4 "획 굵기는 글자 크기에 비례 — 시험 문서의 굵은 판과 견줘 기록").
// 쪽 하나에 줄 넷: 본고딕 보통·굵게, 본명조 보통·굵게("가나다라 ABCabc", 12pt — 보유 글꼴 public/fonts/ 를 부분 글꼴로 내장, 내려받지 않는다).
// 보통 줄 둘에 엔진 함수로 굵게를 건다(modelOf + applyLineFormats — 실제 쓰기 길). 후보 비율은 엔진의 상수(BOLD_STROKE_EM)가 정한 획 굵기
// 원문 `{w} w 1 j [] 0 d 2 Tr` 의 w 만 후보 값으로 바꿔 넣는다(엔진은 상수 하나만 쓰므로 — 상수 값의 후보는 엔진 출력 그대로).
// poppler(pdftoppm -r 300 -gray)와 PDF.js(화면과 같은 렌더러 — src/engine/test-support/pdfjs-raster.ts)로 그려 줄 상자 안 잉크 화소(회색 < 128)를
// 센다. 비 = 흉내 굵게 줄 잉크 ÷ 같은 글꼴 굵게 판 줄 잉크. 두 글꼴 poppler 비의 평균이 1 에 가장 가까운 후보가 pick.
// PDF.js 와 poppler 가 획 굵기 w 를 같은 공간으로 읽는지는 흉내 굵게 줄의 두 렌더러 잉크 차(inkGap)와 비의 차로 본다.
// 사용: node scripts/verify/line-bold-measure.mjs → verification-out/stage4b/bold.json(커밋하지 않는다). pdftoppm 은 자식 한도(CHILD_LIMITS) 안에서.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { PDFDocument, beginText, endText, setFontAndSize, setTextMatrix, showText } from "@cantoo/pdf-lib";
import { create } from "@cantoo/fontkit";
import { FONT_FILES } from "../../src/app/font-manifest.ts";
import { modelOf } from "../../src/engine/test-support/line-docs.ts";
import { rasterPage } from "../../src/engine/test-support/pdfjs-raster.ts";
import { applyLineFormats } from "../../src/engine/line-format-apply.ts";
import { relayoutLine } from "../../src/engine/line-apply.ts";
import { readPageContent, writePageContent } from "../../src/engine/page-content.ts";
import { BOLD_LINE_JOIN, BOLD_STROKE_EM } from "../../src/engine/line-limits.ts";
import { fmt } from "../../src/engine/content-ops.ts";
import { CHILD_LIMITS, OUT, ROOT } from "./common.mjs";
import { runWatched } from "./proc.mjs";

export const CANDIDATES = [0.02, 0.025, 0.03, 0.035, 0.04];
const TEXT = "가나다라 ABCabc";
const SIZE = 12;
const DPI = 300;
const PAGE = [612, 792];
const X = 72;
/** 줄 넷: 글꼴 열쇠(font-manifest), 기준선 y. 보통 줄(굵게를 걸 줄)과 그 굵게 판 줄을 짝으로 */
const PAIRS = [
  { font: "sans", regular: { key: "sans-400", y: 700 }, bold: { key: "sans-700", y: 650 } },
  { font: "serif", regular: { key: "serif-400", y: 600 }, bold: { key: "serif-700", y: 550 } },
];
/**
 * 공간 확인 줄: 본고딕 보통을 Tf 1 + 글자 행렬 12 배(12 0 0 12 x y Tm)로 찍은 줄 — 사용자 공간 글자 크기는 같은 12pt 다. 엔진은 w = 비율 × 1 × 12 로
 * 적는다(w 는 사용자 공간). 어느 렌더러가 w 를 글자 공간으로 읽으면 이 줄의 획만 12 배가 되어 잉크가 크게 다르다. 비는 본고딕 굵게 판 줄과 견준다
 */
const SCALED = { font: "sans-tm12", key: "sans-400", y: 500, ref: PAIRS[0].bold.y };
/** 굵게를 걸 줄의 기준선 */
const BOLDED = [...PAIRS.map((p) => p.regular.y), SCALED.y];

/** 줄 상자(PDF 좌표, 기준선 기준 — 줄 사이 50pt 라 겹치지 않는다) */
const boxOf = (y) => [X - 6, y - 8, X + 170, y + 16];

/** P5(PGM, 최댓값 255) 바이트 → { width, height, data }. 머리말의 # 주석을 건너뛴다 */
export function readPgm(bytes) {
  let pos = 0;
  const token = () => {
    for (;;) {
      if (bytes[pos] === 0x23) while (pos < bytes.length && bytes[pos] !== 0x0a) pos++;
      else if (pos < bytes.length && bytes[pos] <= 0x20) pos++;
      else break;
    }
    const start = pos;
    while (pos < bytes.length && bytes[pos] > 0x20) pos++;
    return String.fromCharCode(...bytes.subarray(start, pos));
  };
  const magic = token();
  if (magic !== "P5") throw new Error(`P5 형식이 아님: ${magic}`);
  const width = Number(token()), height = Number(token()), max = Number(token());
  if (max !== 255) throw new Error(`최댓값이 255 가 아님: ${max}`);
  pos++;
  if (bytes.length - pos < width * height) throw new Error(`화소 자료가 모자람: ${bytes.length - pos} < ${width * height}`);
  return { width, height, data: bytes.subarray(pos, pos + width * height) };
}

/** 회색 화소 gray(px, py) 가 128 미만인 화소 수 — 상자 [x0, y0, x1, y1)(화소)을 그림 안으로 자른다 */
function countInk(width, height, gray, [x0, y0, x1, y1]) {
  let n = 0;
  for (let py = Math.max(0, y0); py < Math.min(height, y1); py++) for (let px = Math.max(0, x0); px < Math.min(width, x1); px++) if (gray(px, py) < 128) n++;
  return n;
}

/** pdftoppm -gray 의 PGM 바이트에서 상자 안 잉크 화소 수 */
export function inkCount(pgmBytes, box) {
  const g = readPgm(pgmBytes);
  return countInk(g.width, g.height, (px, py) => g.data[py * g.width + px], box);
}

/** PDF.js RGBA 그림에서 상자 안 잉크 화소 수(회색 = 0.299r + 0.587g + 0.114b, 투명은 흰 바탕) */
function rgbaInk(r, box) {
  return countInk(r.width, r.height, (px, py) => {
    const i = (py * r.width + px) * 4, a = r.data[i + 3] / 255;
    return (0.299 * r.data[i] + 0.587 * r.data[i + 1] + 0.114 * r.data[i + 2]) * a + 255 * (1 - a);
  }, box);
}

/** 후보마다 두 글꼴 비(ratio — poppler)의 평균이 1 에 가장 가까운 후보(같은 거리면 앞 후보). 행이 없으면 null */
export function pickCandidate(rows) {
  const by = new Map();
  for (const r of rows) by.set(r.candidate, [...(by.get(r.candidate) ?? []), r.ratio]);
  let best = null, gap = Infinity;
  for (const [candidate, ratios] of by) {
    const d = Math.abs(ratios.reduce((a, b) => a + b, 0) / ratios.length - 1);
    if (d < gap) [best, gap] = [candidate, d];
  }
  return best;
}

/** 줄 넷을 찍은 원본 문서(부분 글꼴 내장) */
async function baseDoc(fontDir) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit({ create });
  const page = pdf.addPage(PAGE);
  const fonts = new Map();
  for (const p of PAIRS) {
    for (const { key, y } of [p.regular, p.bold]) {
      const font = await pdf.embedFont(readFileSync(join(fontDir, basename(FONT_FILES[key].path))), { subset: true });
      fonts.set(key, font);
      page.drawText(TEXT, { x: X, y, size: SIZE, font });
    }
  }
  const font = fonts.get(SCALED.key);
  const name = page.node.newFontDictionary(font.name, font.ref);
  page.pushOperators(beginText(), setFontAndSize(name, 1), setTextMatrix(SIZE, 0, 0, SIZE, X, SCALED.y), showText(font.encodeText(TEXT)), endText());
  return pdf.save({ useObjectStreams: false });
}

/** 엔진이 굵게 줄 앞에 적는 획 원문(굵기 w) */
const boldHead = (em) => `${fmt(em * SIZE)} w ${BOLD_LINE_JOIN} j [] 0 d 2 Tr`;

/** 보통 줄 둘에 엔진으로 굵게를 건 문서 바이트(후보 em 의 획 굵기). candidate null 이면 굵게 없이 원본 그대로 */
async function boldBytes(base, candidate) {
  const doc = await PDFDocument.load(base, { updateMetadata: false });
  if (candidate === null) return doc.save({ useObjectStreams: false });
  const m = await modelOf(doc);
  const ys = new Set(BOLDED);
  const edits = m.lines.filter((l) => ys.has(Math.round(m.read.glyphs[l.first].y))).map((l) => ({ line: l.n, print: l.print, text: l.text, format: { bold: true } }));
  if (edits.length !== BOLDED.length) throw new Error(`보통 줄을 ${BOLDED.length}개 찾지 못함: ${edits.length}`);
  const r = applyLineFormats(m, edits, relayoutLine);
  if (!r.outcomes.every((o) => o.ok && o.verdict.tags.includes("bold"))) throw new Error(`엔진이 굵게를 받지 않음: ${JSON.stringify(r.outcomes)}`);
  let swapped = 0;
  const from = boldHead(BOLD_STROKE_EM), to = boldHead(candidate);
  const patches = r.patches.map((p) => {
    const text = String.fromCharCode(...p.bytes);
    if (!text.includes(from)) return p;
    swapped++;
    return { ...p, bytes: Uint8Array.from(text.replace(from, to), (c) => c.charCodeAt(0)) };
  });
  if (swapped !== BOLDED.length) throw new Error(`획 원문을 ${BOLDED.length}곳에서 찾지 못함: ${swapped}`);
  const leaf = doc.getPage(0).node;
  writePageContent(doc.context, leaf, readPageContent(doc.context, leaf), patches);
  return doc.save({ useObjectStreams: false });
}

/** PDF 좌표 상자 → 그림 화소 상자(배율 s = DPI/72, 위아래 뒤집기) */
const pixelBox = ([x0, y0, x1, y1], s) => [Math.floor(x0 * s), Math.floor((PAGE[1] - y1) * s), Math.ceil(x1 * s), Math.ceil((PAGE[1] - y0) * s)];

/** 두 렌더러로 그려 줄마다(y → 잉크) 센다 */
async function inks(bytes, path, prefix) {
  writeFileSync(path, bytes);
  const run = await runWatched("pdftoppm", ["-r", String(DPI), "-gray", "-f", "1", "-l", "1", "-singlefile", path, prefix], { timeoutMs: CHILD_LIMITS.baseTimeoutMs, rssLimitBytes: CHILD_LIMITS.engineRss });
  if (run.code !== 0) throw new Error(`pdftoppm 실패(${run.code}${run.timedOut ? ", 시간 초과" : ""}${run.rssExceeded ? ", RSS 초과" : ""}): ${run.stderr.slice(0, 300)}`);
  const pgm = new Uint8Array(readFileSync(`${prefix}.pgm`));
  rmSync(`${prefix}.pgm`, { force: true });
  const s = DPI / 72;
  const raster = await rasterPage(bytes, 1, s);
  const out = new Map();
  for (const y of [...PAIRS.flatMap((p) => [p.regular.y, p.bold.y]), SCALED.y]) out.set(y, { poppler: inkCount(pgm, pixelBox(boxOf(y), s)), pdfjs: rgbaInk(raster, pixelBox(boxOf(y), s)) });
  return out;
}

/**
 * 후보마다 문서를 만들어 재고 { rows, pick, plain } 을 낸다. rows: { font, candidate, ratio(poppler), pdfjsRatio, ink: { poppler, pdfjs, boldPoppler,
 * boldPdfjs }, inkGap(흉내 굵게 줄의 |PDF.js − poppler| ÷ poppler) }. plain: 굵게를 걸지 않은 보통 줄의 비(후보 0 의 기준).
 * scaled: 공간 확인 줄(SCALED)의 후보별 행 — 고르기에는 넣지 않는다
 */
export async function measureBold({ fontDir, outDir, candidates = CANDIDATES }) {
  mkdirSync(outDir, { recursive: true });
  const base = await baseDoc(fontDir);
  const rowsOf = async (candidate) => {
    const tag = candidate === null ? "plain" : String(candidate);
    const ink = await inks(await boldBytes(base, candidate), join(outDir, `bold-${tag}.pdf`), join(outDir, `bold-${tag}`));
    const row = (font, simY, refY) => {
      const sim = ink.get(simY), ref = ink.get(refY);
      return {
        font, candidate: candidate ?? 0, ratio: sim.poppler / ref.poppler, pdfjsRatio: sim.pdfjs / ref.pdfjs,
        ink: { poppler: sim.poppler, pdfjs: sim.pdfjs, boldPoppler: ref.poppler, boldPdfjs: ref.pdfjs }, inkGap: Math.abs(sim.pdfjs - sim.poppler) / sim.poppler,
      };
    };
    return { pairs: PAIRS.map((p) => row(p.font, p.regular.y, p.bold.y)), scaled: row(SCALED.font, SCALED.y, SCALED.ref) };
  };
  const plain = await rowsOf(null);
  const rows = [], scaled = [];
  for (const c of candidates) { // 하나씩(메모리)
    const r = await rowsOf(c);
    rows.push(...r.pairs);
    scaled.push(r.scaled);
  }
  return { rows, pick: pickCandidate(rows), plain: [...plain.pairs, plain.scaled], scaled, constant: BOLD_STROKE_EM, text: TEXT, size: SIZE, dpi: DPI };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const outDir = join(OUT, "stage4b");
  const result = await measureBold({ fontDir: join(ROOT, "public/fonts"), outDir, candidates: CANDIDATES });
  writeFileSync(join(outDir, "bold.json"), `${JSON.stringify(result, null, 2)}\n`);
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  for (const r of [...result.plain, ...result.rows, ...result.scaled]) {
    console.log(`${r.font}\t${r.candidate}\tpoppler ${r.ratio.toFixed(3)}\tPDF.js ${r.pdfjsRatio.toFixed(3)}\t잉크 차 ${pct(r.inkGap)}`);
  }
  console.log(`pick ${result.pick}(지금 상수 ${result.constant}) → ${join("verification-out/stage4b", "bold.json")}`);
}
