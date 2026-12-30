// 실험 (b) 부분 글꼴 — 결정 S2(계획 설계 결정 24·7). 글꼴에 없는 글자는 찍지 않고 따로 센다(설계 결정 7 — 앱은 다른 글꼴로 찍는다).
// 글꼴 후보마다 같은 글(KS X 1001 한글 2,350자, 라틴 A–Z a–z 0–9, 기호)을 embedFont(바이트, { subset: true, customName }) 와
// subset: false 로 넣은 한 쪽 PDF 를 만들고, PDF.js(Node 1배·2배)·poppler(72·144dpi) 그림이 부분/통째 사이에 화소까지 같은가,
// pdftotext 가 글을 그대로 돌려주는가(공백 정리 후 비교), 파일 크기를 잰다. 함께: postscriptName·unitsPerEm·ascent·descent·
// hasGlyphForCodePoint·version, fontkit.create 시간(3번의 가운데 값), 넣은 글꼴 프로그램의 PostScript 이름(가변 글꼴의 기본 인스턴스 확인).
// 받은 글꼴 파일은 믿지 않는 데이터 — fontkit·pdf-lib 로 파싱만 한다.
// 사용(spike/ 에서): node exp3/b-font-subset.mjs <글꼴 폴더>   (후보 하나 = 자식 프로세스 하나)
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { SPIKE, diffPixels, inChild, inkPixels, isChild, median, message, outDir, pdftotext, popplerRender, readBytes, round1, runChild, writeJson } from "./lib/tools.mjs";
import { pdfjsRenderBytes } from "./lib/pdfjs-render.mjs";
import { PDFDict, PDFDocument, PDFName, decodePDFRawStream, rgb } from "../exp2/lib/pdflib.mjs";

// 실험용 fontkit: spike/node_modules/@cantoo/fontkit 2.0.12(제품 package.json 에는 넣지 않는다 — 과제 7 의 일)
const fontkit = createRequire(join(SPIKE, "package.json"))("@cantoo/fontkit");

/** KS X 1001 완성형 한글 2,350자: EUC-KR 0xB0A1–0xC8FE(행 25 × 94) */
export function ksx1001Hangul() {
  const bytes = [];
  for (let hi = 0xb0; hi <= 0xc8; hi++) for (let lo = 0xa1; lo <= 0xfe; lo++) bytes.push(hi, lo);
  return new TextDecoder("euc-kr").decode(new Uint8Array(bytes));
}

const LATIN = ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789"];
const SYMBOLS = ".,;:!?'\"()[]{}<>-–—…·“”‘’%&@#*/\\+=~₩€";
const PER_LINE = 50;
const SIZE = 12, LEAD = 15, MARGIN = 36;

function lines() {
  const h = [...ksx1001Hangul()];
  if (h.length !== 2350) throw new Error(`한글 글자 수가 2350 이 아님: ${h.length}`);
  const out = [];
  for (let i = 0; i < h.length; i += PER_LINE) out.push(h.slice(i, i + PER_LINE).join(""));
  return [...out, ...LATIN, SYMBOLS];
}

const norm = (s) => s.replace(/\f/g, "").replace(/\s+/g, " ").trim();

/** 넣은 글꼴 프로그램(FontFile2/FontFile3)을 다시 풀어 PostScript 이름·가변 표 여부를 본다 */
async function embeddedProgram(bytes) {
  const d = await PDFDocument.load(bytes);
  for (const [, o] of d.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFDict) || o.get(PDFName.of("Type")) !== PDFName.of("FontDescriptor")) continue;
    const key = ["FontFile2", "FontFile3"].find((k) => o.get(PDFName.of(k)) !== undefined);
    const raw = decodePDFRawStream(d.context.lookup(o.get(PDFName.of(key)))).decode();
    let ps = null, fvar = false, gvar = false, err = null;
    try {
      const f = fontkit.create(raw);
      ps = f.postscriptName;
      fvar = Boolean(f.directory?.tables?.fvar);
      gvar = Boolean(f.directory?.tables?.gvar);
    } catch (e) {
      err = message(e).slice(0, 120); // 맨 CFF(FontFile3 /CIDFontType0C)는 fontkit 이 열지 못한다
    }
    return { key, programBytes: raw.length, ps, fvar, gvar, parseError: err, fontName: o.get(PDFName.of("FontName"))?.toString() };
  }
  return null;
}

async function makePdf(fontBytes, opts, text) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes, opts);
  const page = doc.addPage([MARGIN * 2 + PER_LINE * SIZE, MARGIN * 2 + text.length * LEAD]);
  text.forEach((line, k) => page.drawText(line, { x: MARGIN, y: page.getHeight() - MARGIN - SIZE - k * LEAD, size: SIZE, font, color: rgb(0, 0, 0) }));
  return doc.save({ useObjectStreams: false });
}

async function child(job) {
  const fontBytes = readBytes(job.file);
  const full = lines();
  const all = [...full.join("")];
  // 글꼴 정보
  const createMs = [];
  let font;
  for (let k = 0; k < 3; k++) {
    const t = performance.now();
    font = fontkit.create(fontBytes);
    createMs.push(round1(performance.now() - t));
  }
  // fontkit.create 는 표를 늦게 읽으므로(0.1ms 안팎) 첫 쓰임 시간도 잰다: 새로 create → 첫 한글 줄 layout(50자)
  const firstUseMs = [];
  for (let k = 0; k < 3; k++) {
    const t = performance.now();
    fontkit.create(fontBytes).layout(full[0]);
    firstUseMs.push(round1(performance.now() - t));
  }
  const view = job.variation ? font.getVariation(job.variation) : font;
  const missing = all.filter((ch) => !view.hasGlyphForCodePoint(ch.codePointAt(0)));
  // 글꼴에 없는 글자는 빼고 찍는다: 앱은 그 글자를 본고딕 보통(sans-400)으로 찍는다(계획 설계 결정 7) — 이 실험은 글꼴에 있는 글자의
  // 부분/통째 차이만 본다. 없는 글자는 missing 으로 따로 적는다
  const has = (ch) => view.hasGlyphForCodePoint(ch.codePointAt(0));
  const text = full.map((line) => [...line].filter(has).join("")).filter((line) => line.length > 0);
  const info = {
    type: font.type, postscriptName: font.postscriptName, version: font.version, unitsPerEm: font.unitsPerEm, ascent: font.ascent, descent: font.descent,
    numGlyphs: font.numGlyphs, axes: font.variationAxes, cff: Boolean(font.cff), hasGlyphForCodePoint: typeof font.hasGlyphForCodePoint === "function",
    createMs, createMedianMs: median(createMs), firstUseMs, firstUseMedianMs: median(firstUseMs), missing: missing.length, missingSample: missing.slice(0, 20).join(""),
  };
  const dir = job.dir;
  const runs = {};
  for (const subset of [true, false]) {
    const tag = subset ? "subset" : "full";
    const opts = { subset, customName: `${job.tag}+${font.postscriptName}`, ...(job.variation ? { postscriptName: job.variation } : {}) };
    try {
      const t = performance.now();
      const bytes = await makePdf(fontBytes, opts, text);
      const ms = round1(performance.now() - t);
      const path = join(dir, `${job.id}-${tag}.pdf`);
      writeFileSync(path, bytes);
      const txt = pdftotext(path);
      runs[tag] = { ok: true, ms, bytes: bytes.length, path, program: await embeddedProgram(bytes), textSame: norm(txt.text) === norm(text.join("\n")), textStderr: txt.stderr.slice(0, 200) };
      if (!runs[tag].textSame) {
        const a = [...norm(txt.text)], b = [...norm(text.join("\n"))];
        const at = a.findIndex((c, i) => c !== b[i]);
        runs[tag].textDiff = { at, got: a.slice(Math.max(0, at - 5), at + 15).join(""), want: b.slice(Math.max(0, at - 5), at + 15).join(""), gotLen: a.length, wantLen: b.length };
      }
    } catch (e) {
      runs[tag] = { ok: false, error: message(e).slice(0, 300) };
    }
  }
  const cmp = {};
  if (runs.subset?.ok && runs.full?.ok) {
    const [sb, fb] = [readBytes(runs.subset.path), readBytes(runs.full.path)];
    for (const scale of [1, 2]) {
      const a = await pdfjsRenderBytes(sb, 1, undefined, scale), b = await pdfjsRenderBytes(fb, 1, undefined, scale);
      const d = diffPixels(a, b);
      cmp[`pdfjs@${scale}x`] = { same: d.same, count: d.count, bbox: d.bbox, inkSubset: inkPixels(a), inkFull: inkPixels(b) };
    }
    for (const dpi of [72, 144]) {
      const a = popplerRender(runs.subset.path, 1, join(dir, `${job.id}-ps`), undefined, dpi);
      const b = popplerRender(runs.full.path, 1, join(dir, `${job.id}-pf`), undefined, dpi);
      const d = diffPixels(a, b);
      cmp[`poppler@${dpi}`] = { same: d.same, count: d.count, bbox: d.bbox, inkSubset: inkPixels(a), inkFull: inkPixels(b), stderrSubset: a.stderr.slice(0, 200), stderrFull: b.stderr.slice(0, 200) };
    }
  } else {
    // 한쪽만 만들어졌으면 그 쪽의 잉크만 잰다(굵기 비교용)
    for (const tag of ["subset", "full"]) {
      if (!runs[tag]?.ok) continue;
      const a = await pdfjsRenderBytes(readBytes(runs[tag].path), 1, undefined, 1);
      cmp[`pdfjs@1x-${tag}-ink`] = inkPixels(a);
      cmp[`poppler@72-${tag}-ink`] = inkPixels(popplerRender(runs[tag].path, 1, join(dir, `${job.id}-p1`), undefined, 72));
    }
  }
  for (const r of Object.values(runs)) delete r?.path;
  return { info, runs, cmp };
}

// 후보: 파일 이름은 받은 그대로(내려받기 폴더 안). variation 은 embedFont 의 postscriptName(가변 글꼴의 이름 붙은 인스턴스)
const CANDIDATES = [
  { id: "gf-sans-vf-default", file: "gf-NotoSansKR-wght.ttf", tag: "MPSNSR" },
  { id: "gf-sans-vf-Regular", file: "gf-NotoSansKR-wght.ttf", tag: "MPSNSR", variation: "Regular" },
  { id: "gf-sans-vf-Bold", file: "gf-NotoSansKR-wght.ttf", tag: "MPSNSB", variation: "Bold" },
  { id: "gf-serif-vf-default", file: "gf-NotoSerifKR-wght.ttf", tag: "MPSRFR" },
  { id: "gf-serif-vf-Regular", file: "gf-NotoSerifKR-wght.ttf", tag: "MPSRFR", variation: "Regular" },
  { id: "gf-serif-vf-Bold", file: "gf-NotoSerifKR-wght.ttf", tag: "MPSRFB", variation: "Bold" },
  { id: "gf-pen-400", file: "gf-NanumPenScript-Regular.ttf", tag: "MPPENR" },
  { id: "nc-sans-400-otf", file: "nc-Sans_SubsetOTF_KR_NotoSansKR-Regular.otf", tag: "MPSNSR" },
  { id: "nc-sans-700-otf", file: "nc-Sans_SubsetOTF_KR_NotoSansKR-Bold.otf", tag: "MPSNSB" },
  { id: "nc-serif-400-otf", file: "nc-Serif_SubsetOTF_KR_NotoSerifKR-Regular.otf", tag: "MPSRFR" },
  { id: "nc-serif-700-otf", file: "nc-Serif_SubsetOTF_KR_NotoSerifKR-Bold.otf", tag: "MPSRFB" },
];

async function main() {
  const fontDir = process.argv[2];
  if (!fontDir) throw new Error("글꼴 폴더를 주세요");
  const only = process.argv[3] ? new Set(process.argv[3].split(",")) : null;
  const dir = outDir("b");
  const results = [];
  for (const c of CANDIDATES) {
    if (only && !only.has(c.id)) continue;
    const r = await inChild(import.meta.url, { ...c, file: join(fontDir, c.file), dir }, { timeoutMs: 900_000 });
    results.push({ ...c, file: basename(c.file), ...r });
    if (r.error) { console.log(`${c.id}: 오류 ${r.error}`); continue; }
    const s = r.runs.subset, f = r.runs.full;
    const show = (x) => (x?.ok ? `${x.bytes}B 글${x.textSame ? "같음" : "다름"} 프로그램 ${x.program?.ps ?? x.program?.parseError}` : `실패 ${x?.error}`);
    console.log(`${c.id}: ps ${r.info.postscriptName} 없는 글자 ${r.info.missing} create ${r.info.createMedianMs}ms | 부분 ${show(s)} | 통째 ${show(f)} | ${JSON.stringify(Object.fromEntries(Object.entries(r.cmp).map(([k, v]) => [k, typeof v === "number" ? v : v.same ? "같음" : `다름 ${v.count}`])))} maxRSS ${Math.round((r.selfMaxRss ?? 0) / 2 ** 20)}MiB`);
  }
  writeJson(join(dir, only ? `results-${[...only].join("_")}.json` : "results.json"), results);
}

if (isChild()) runChild(child);
else main();
