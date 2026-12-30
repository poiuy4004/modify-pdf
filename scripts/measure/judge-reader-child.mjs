// 판정 경로 재측정(4단계 C 과제 2)의 자식 프로세스 — 문서 하나를 맡는다(문서마다 새로 띄워 끝날 때 메모리를 모두 돌려준다).
// 입력: argv[2] 의 JSON. 출력: 표준 출력 마지막 줄에 JSON 한 줄.
//  - mode "product": 제품 판정 길(계획 개정 1 — 부모가 플래그 없이 띄운다). 엔진의 조각·폭 표(runLineFontSample — /BaseFont 가 name 인 사전,
//    여럿이면 코드가 가장 많은 것) + 판정 워커 모듈의 PDF.js 글자표(loadPdfjsFloat32 가 스스로 Float16Array 를 지운다 → readPdfGlyphTable →
//    sampleFromPdf)로 판정 입력을 짓고, 후보 행마다 글꼴 파일을 다시 열어(모음이면 label 과 같은 PS 이름의 얼굴) 글리프 수가 faceGlyphs 와 같으면 judgeSameFont.
//  - mode "pdfjs": 선행 측정 꼴의 길 — PDF.js(Node, legacy 빌드 — 부모가 --no-js-float16array 로 띄운다)로 앞 5쪽을 열어 name 폰트의 글자 경로
//    (page.commonObjs 의 `${loadedName}_path_${fontChar}` — 설치본 pdf.mjs getPathGenerator 와 pdf.worker.mjs 의 같은 열쇠)를 낸다.
// 문서와 글꼴 파일은 신뢰하지 않는 데이터다 — 읽기만 하고 실행하지 않는다. 경로는 출력에 파일 이름만 남긴다.
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import * as fontkit from "@cantoo/fontkit";
import { PDFDict, PDFRef } from "@cantoo/pdf-lib";
import { dropDegenerate } from "../../src/core/em-path.ts";
import { OUTLINE_STEP } from "../../src/core/glyph-font-limits.ts";
import { openDocument } from "../../src/engine/open.ts";
import { LineShelf } from "../../src/engine/line-shelf.ts";
import { get, nameText } from "../../src/engine/line-font-dict.ts";
import { runLineFontSample, slotOf } from "../../src/engine/line-font-sample.ts";
import { INVISIBLE_MODES, samplePages } from "../../src/core/glyph-sample.ts";
import { sampleFromPdf } from "../../src/judge/pdf-font-match.ts";
import { readPdfGlyphTable } from "../../src/judge/pdf-glyph-table.ts";
import { loadPdfjsFloat32 } from "../../src/judge/pdfjs-float32.ts";
import { refTail } from "../../src/engine/line-font-sample-slot.ts";
import { samplePermille } from "../../src/judge/outline-distance.ts";
import { judgeSameFont } from "../../src/judge/same-font.ts";
import { nodeCMapLoader } from "../verify/object-session.mjs";
import { twoPathDistance } from "./judge-reader-report.mjs";

const job = JSON.parse(process.argv[2]);
const out = (r) => process.stdout.write(`${JSON.stringify({ ...r, selfRss: process.resourceUsage().maxRSS * 1024 })}\n`);
const LETTER = { moveTo: "M", lineTo: "L", quadraticCurveTo: "Q", bezierCurveTo: "C", closePath: "Z" };

/** 원본 앞 5쪽에서 /BaseFont 가 name 인 간접 사전 가운데 보이게 찍힌 코드가 가장 많은 것의 조각 열쇠(없으면 null) */
async function pickSlot(lines, name) {
  const found = new Map(); // id → { font, page, res, codes } | null(이름이 다름)
  for (const i of samplePages(0, lines.builder.total)) {
    const model = (await lines.page(i)).model;
    for (const g of model?.read.glyphs ?? []) {
      const tail = refTail(g.font.id);
      if (tail === null || INVISIBLE_MODES.has(g.state.mode)) continue;
      if (!found.has(g.font.id)) {
        const [n, gen] = tail.split(" ").map(Number);
        const dict = lines.doc.context.lookup(PDFRef.of(n, gen));
        const ok = dict instanceof PDFDict && nameText(get(lines.doc.context, dict, "BaseFont")) === name;
        found.set(g.font.id, ok ? { font: g.font, page: i, res: g.fontName ?? "", codes: new Set() } : null);
      }
      found.get(g.font.id)?.codes.add(g.unit.code * 8 + g.unit.bytes);
    }
  }
  const best = [...found.values()].filter(Boolean).sort((a, b) => b.codes.size - a.codes.size);
  return { key: best.length === 0 ? null : slotOf("a", best[0].font, best[0].page, best[0].res).key, sameName: best.length };
}

/** fontkit 얼굴을 판정의 JudgeFace 로(em = v × (1 / unitsPerEm) — 선행 측정 glyphEm 과 같은 꼴, 폭은 글리프 단위) */
function judgeFace(face) {
  const k = 1 / face.unitsPerEm;
  return {
    unitsPerEm: face.unitsPerEm, numGlyphs: face.numGlyphs,
    glyphForCodePoint: (cp) => { const g = face.glyphForCodePoint(cp); return g ? { id: g.id } : null; },
    advance: (id) => face.getGlyph(id).advanceWidth,
    path: (id) => {
      try { return face.getGlyph(id).path.commands.map((c) => (c.command === "closePath" ? ["Z"] : [LETTER[c.command], ...c.args.map((v) => v * k)])); } catch { return null; }
    },
  };
}

/** 후보 파일 열기: 없으면 missing, 열지 못하면 error, 얼굴의 글리프 수가 다르면 changed */
function openFace(row, cache) {
  if (!existsSync(row.file)) return { status: "missing" };
  try {
    if (!cache.has(row.file)) cache.set(row.file, fontkit.create(readFileSync(row.file)));
    const top = cache.get(row.file);
    const face = Array.isArray(top.fonts) ? (top.fonts.find((f) => f.postscriptName === row.label) ?? null) : top;
    if (face === null || face.numGlyphs !== row.faceGlyphs) return { status: "changed", faceGlyphs: face?.numGlyphs ?? null };
    return { status: "ok", face };
  } catch (e) {
    return { status: "error", error: String(e?.message ?? e).slice(0, 200) };
  }
}

/** 점 수 상한(OUTLINE_MAX_POINTS)에 걸리는가 — 0.5‰ 표본이 null 이면(좌표 상한은 실제 글리프에서 닿지 않는다) */
const pointCap = (p) => p !== null && samplePermille(dropDegenerate(p), OUTLINE_STEP) === null;
const pointCount = (p) => (p === null ? 0 : (samplePermille(dropDegenerate(p), OUTLINE_STEP)?.length ?? 0) / 2);

/** 글자마다 후보 대응 글리프와의 폭 차·윤곽 거리 — 어긋난 것만 큰 차례로 6개(바뀐 행의 원인 보기용) */
function diagnose(sample, jf, capSeen, caps) {
  const rows = [];
  for (const g of sample.glyphs) {
    const cps = g.text === null ? [] : [...g.text];
    const id = cps.length === 1 ? (jf.glyphForCodePoint(cps[0].codePointAt(0))?.id ?? 0) : sample.identity ? (g.cid ?? g.code) : 0;
    if (!(id > 0 && id < jf.numGlyphs) || g.width === null || g.path === null) continue;
    const cand = jf.path(id);
    if (!capSeen.has(id)) { capSeen.add(id); if (pointCap(cand)) caps.cand++; caps.maxCand = Math.max(caps.maxCand, pointCount(cand)); }
    const wd = Math.abs(g.width - jf.advance(id) * (1000 / jf.unitsPerEm));
    const d = twoPathDistance(g.path, cand === null ? null : dropDegenerate(cand));
    if (wd > 1 || d > 2) rows.push({ key: g.text ?? `#${g.code}`, wd: Number(wd.toFixed(3)), d: Number.isFinite(d) ? Number(d.toFixed(3)) : "Infinity" });
  }
  return rows.sort((a, b) => (b.d === "Infinity" ? 1e9 : b.d) - (a.d === "Infinity" ? 1e9 : a.d)).slice(0, 6);
}

/** 판정하지 않을 때 행마다(파일 상태는 그대로 세고 판정은 unknown) */
function unknownRows(why) {
  const cache = new Map();
  return job.rows.map((row) => { const o = openFace(row, cache); return o.status !== "ok" ? { status: o.status, faceGlyphs: o.faceGlyphs, error: o.error } : { status: "ok", verdict: "unknown", why, diag: [] }; });
}

async function productMode() {
  const bytes = new Uint8Array(readFileSync(job.pdf));
  const lines = await new LineShelf(nodeCMapLoader).of("a", await openDocument(bytes));
  const { key, sameName } = await pickSlot(lines, job.name);
  if (key === null) return out({ slot: null, sameName, rows: unknownRows("조각 없음(엔진 길에서 같은 이름 사전을 찾지 못함)"), glyphs: [], float16: 0, float32: 0 });
  const t0 = performance.now();
  const { slot, names, nonEmbeddedNames, identity, widths, unreadable } = await runLineFontSample(lines, "a", 0, key);
  if (!slot.judgeable) return out({ slot: { ...slot, key: undefined }, sameName, rows: unknownRows("판정할 수 없는 조각"), glyphs: [], float16: 0, float32: 0 });
  // 지우기 전에 Float16Array 가 정말 있었는가 — 없었다면(V8 플래그·다른 Node) "Float32 만 나옴" 은 증명이 아니다
  const hadFloat16 = typeof globalThis.Float16Array === "function";
  const pdfjs = await loadPdfjsFloat32();
  const dir = join(resolve(import.meta.dirname, "../.."), "node_modules/pdfjs-dist/");
  const table = await readPdfGlyphTable(pdfjs, bytes, { pages: samplePages(0, lines.builder.total), assets: { cMapUrl: `${dir}cmaps/`, standardFontDataUrl: `${dir}standard_fonts/` } });
  const made = sampleFromPdf(table, { names, nonEmbeddedNames, identity, widths });
  const sampleMs = Math.round(performance.now() - t0);
  // 단계별 메모리: 글자표까지(엔진 열기 + PDF.js 글자표)의 최대 RSS — 이후는 후보 판정(fontkit 으로 후보 파일을 열고 윤곽 견주기)
  const rssTable = process.resourceUsage().maxRSS * 1024;
  const base = { slot: { ...slot, key: undefined }, sameName, identity, unreadable, sampleMs, rssTable, hadFloat16, float16: table.float16, float32: table.float32, widthCount: widths.length };
  if (!made.ok) return out({ ...base, why: made.why, rows: unknownRows(made.why), glyphs: [] });
  const sample = made.sample;
  const caps = { sample: sample.glyphs.filter((g) => pointCap(g.path)).length, cand: 0, maxSample: Math.max(0, ...sample.glyphs.map((g) => pointCount(g.path))), maxCand: 0 };
  const cache = new Map(), capSeen = new Map(), rows = [];
  for (const row of job.rows) {
    const o = openFace(row, cache);
    if (o.status !== "ok") { rows.push({ status: o.status, faceGlyphs: o.faceGlyphs, error: o.error }); continue; }
    const t1 = performance.now();
    const r = judgeSameFont(sample, judgeFace(o.face), () => undefined);
    if (!capSeen.has(row.file + row.label)) capSeen.set(row.file + row.label, new Set());
    rows.push({ status: "ok", ...r, outlineMax: Number.isFinite(r.outlineMax) ? r.outlineMax : "Infinity", widthMax: Number.isFinite(r.widthMax) ? r.widthMax : "Infinity", ms: Math.round(performance.now() - t1), diag: diagnose(sample, judgeFace(o.face), capSeen.get(row.file + row.label), caps) });
  }
  out({ ...base, agree: made.agree, total: made.total, caps, glyphs: sample.glyphs, rows });
}

async function pdfjsMode() {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const dir = join(resolve(import.meta.dirname, "../.."), "node_modules/pdfjs-dist/");
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(job.pdf)), verbosity: 0, disableFontFace: true, fontExtraProperties: true, cMapUrl: `${dir}cmaps/`, standardFontDataUrl: `${dir}standard_fonts/` });
  const doc = await task.promise;
  const fonts = new Map(); // loadedName → { glyphs: { code: ops | [] | null } }
  let arrayType = null;
  for (let pn = 1; pn <= Math.min(5, doc.numPages); pn++) {
    const page = await doc.getPage(pn);
    const ol = await page.getOperatorList();
    let cur = null;
    for (let i = 0; i < ol.fnArray.length; i++) {
      const fn = ol.fnArray[i], args = ol.argsArray[i];
      if (fn === pdfjs.OPS.setFont) {
        const fo = page.commonObjs.get(args[0]);
        cur = fo.name === job.name && !fo.isType3Font ? (fonts.get(args[0]) ?? fonts.set(args[0], { glyphs: {} }).get(args[0])) : null;
        if (cur) cur.ln = args[0];
      } else if (fn === pdfjs.OPS.showText && cur) {
        for (const g of args[0]) {
          if (!g || typeof g !== "object" || g.originalCharCode === undefined || g.originalCharCode in cur.glyphs) continue;
          const id = `${cur.ln}_path_${g.fontChar}`;
          const has = g.isInFont && page.commonObjs.has(id);
          if (has) arrayType ??= page.commonObjs.get(id).path?.constructor?.name ?? null;
          cur.glyphs[g.originalCharCode] = !g.isInFont ? [] : has ? Array.from(page.commonObjs.get(id).path) : null;
        }
      }
    }
  }
  await task.destroy();
  const best = [...fonts.values()].sort((a, b) => Object.keys(b.glyphs).length - Object.keys(a.glyphs).length)[0] ?? null;
  out({ arrayType, fontCount: fonts.size, glyphs: best?.glyphs ?? {} });
}

try {
  await (job.mode === "product" ? productMode() : pdfjsMode());
} catch (e) {
  out({ error: `${basename(job.pdf)}: ${String(e?.message ?? e).slice(0, 300)}` });
}
