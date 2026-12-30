// 4단계 A 검증(과제 15)의 기준 4(읽히는 글 — 스펙 8.1-4, D24)·5(화면 = 저장 — 8.1-5)·6(다른 쪽 불변 — 8.1-6).
import { resolve, join } from "node:path";
import { PDFArray, PDFDict, PDFName, PDFRawStream, PDFStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { diffOutside } from "./object-checks.mjs";
import { SCALE } from "./object-criteria.mjs";
import { contentsOf, openLib, rasterPdfjs } from "./object-pdf.mjs";
import { checkRetypeBytes, ORIGIN_TOL } from "./line-checks-keep.mjs";
import { penPages } from "./line-pen.mjs";
import { judgeRegroup } from "./line-regroup.mjs";

const PDFJS = resolve(import.meta.dirname, "../../node_modules/pdfjs-dist");
const PATHS = { cMapUrl: `${join(PDFJS, "cmaps")}/`, cMapPacked: true, standardFontDataUrl: `${join(PDFJS, "standard_fonts")}/` };
/**
 * 공백을 모두 뺀 글(src/engine/test-support/text-docs.ts squash 의 "공백 무시" 비교와 같은 뜻 — 여기서는 모든 공백을 뺀다). 줄 끝 낱말 잇기의
 * 부드러운 붙임표(U+00AD)도 뺀다: PDF.js 의 글자층은 그것을 지우고 낱말을 잇는다(govinfo 표본 — 원본 글자층에도 원래 줄 글이 나오지 않았다)
 */
export const bare = (s) => s.replace(/[\s\u00ad]+/gu, "");

/** PDF.js getTextContent 를 이은 쪽 글: Map(쪽 → 글) */
export async function pdfjsTexts(bytes, pages, password = null) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...PATHS, ...(password ? { password } : {}) });
  try {
    const pdf = await task.promise;
    const out = new Map();
    for (const i of pages) {
      const page = await pdf.getPage(i + 1);
      out.set(i, (await page.getTextContent()).items.map((it) => ("str" in it ? it.str : "")).join(""));
      page.cleanup();
    }
    return out;
  } finally {
    await task.destroy();
  }
}

/**
 * 8.1-4: 편집마다 PDF.js 글자층(공백 뺌)에 새 줄 글이 있다(줄 전부 지움은 견줄 글이 없어 건너뛴 수로). 원본 글자층에 원래 줄 글이 없던 편집의 수도
 * 적는다(기록). pdftotext(-layout — 보이는 행을 한 줄로 낸다)는 원본에 그 줄의 원래 글이 이어진 글로 있던 편집만 통과 조건, 나머지는 건수.
 * edits: [{ page, line, from, text }], 나머지: Map(쪽 → 글)
 */
export function checkReadable(edits, pdfjsBefore, pdfjsAfter, popplerBefore, popplerAfter) {
  const misses = [], popplerMisses = [];
  let empty = 0, pdfjsOrigMissing = 0, popplerChecked = 0, popplerUnchecked = 0;
  for (const e of edits) {
    const want = bare(e.text);
    if (want.length === 0) { empty++; continue; }
    if (!bare(pdfjsBefore.get(e.page) ?? "").includes(bare(e.from))) pdfjsOrigMissing++;
    if (!bare(pdfjsAfter.get(e.page) ?? "").includes(want)) misses.push({ page: e.page, line: e.line, text: e.text });
    if (bare(popplerBefore.get(e.page) ?? "").includes(bare(e.from))) {
      popplerChecked++;
      if (!bare(popplerAfter.get(e.page) ?? "").includes(want)) popplerMisses.push({ page: e.page, line: e.line, text: e.text });
    } else popplerUnchecked++;
  }
  return { pass: misses.length === 0 && popplerMisses.length === 0, detail: { edits: edits.length, empty, pdfjsOrigMissing, misses, popplerChecked, popplerUnchecked, popplerMisses } };
}

/** 줄 정보의 (줄 번호, 지문, 지금 글) 목록 */
const lineKeys = (info) => (info?.lines ?? []).map((l) => `${l.line}|${l.print}|${l.text}`);

/**
 * 4단계 B 기준 5(조정자 판정 — 스펙 10장 기준 5 "화소가 같고 … 같은 줄 번호", 과제 12 수정 1 에서 판정 문구대로): 저장본을 다시 연 줄 정보를
 * 줄 번호·글·첫 글자 원점(ORIGIN_TOL)으로 견준다. firsts = { before: Map(원본 줄 번호 → [x, y]), saved: Map(저장본 줄 번호 → [x, y]) } — 줄 첫 글자
 * 원점(기본 사용자 공간, line-first-origin.mjs). 편집한 줄은 글만(A 와 같다). 지문만 다른 고치지 않은 줄은 실패가 아니라 printDiffs 에 기록한다 — 지문은
 * 첫 글자 원점을 0.01pt 격자로 반올림하므로 격자 반 지점의 원점이 1e-13 흔들리면 갈린다(govinfo-1936 15쪽, 과제 12). 줄 전부 지움은 savedLinesAgree 와
 * 같게 빼고 번호를 당긴다. 첫 글자 원점을 어느 쪽에서든 모르면 실패. 결과: { ok, printDiffs: [원본 줄 번호] }
 */
export function savedLinesByOrigin(info, savedInfo, edited, firsts) {
  const gone = new Set([...edited].filter(([, t]) => t === "").map(([n]) => n));
  const a = (info?.lines ?? []).filter((l) => !gone.has(l.line)), b = savedInfo?.lines ?? [];
  if (a.length !== b.length) return { ok: false, printDiffs: [] };
  const shift = (n) => [...gone].filter((g) => g < n).length;
  const same = (p, q) => p !== undefined && q !== undefined && Math.abs(p[0] - q[0]) <= ORIGIN_TOL && Math.abs(p[1] - q[1]) <= ORIGIN_TOL;
  const printDiffs = [];
  const ok = a.every((l, i) => {
    if (edited.has(l.line)) return b[i].text === edited.get(l.line);
    if (b[i].line !== l.line - shift(l.line) || b[i].text !== l.text || !same(firsts.before.get(l.line), firsts.saved.get(b[i].line))) return false;
    if (b[i].print !== l.print) printDiffs.push(l.line);
    return true;
  });
  return { ok, printDiffs: ok ? printDiffs : [] };
}

/**
 * 8.1-5: 편집이 있는 쪽마다 화면 미리보기의 첫 쪽과 저장본의 그 쪽을 PDF.js 로 그려 화소가 모두 같고, 줄 정보 요청·미리보기 응답·저장본을 다시
 * 연 줄 정보가 같은 (줄 번호, 지문) 을 낸다(저장본은 편집하지 않은 줄의 번호·지문과, 편집한 줄의 글). pages: [{ id, index, info(line-info 응답),
 * preview(미리보기 응답 — bytes·lines), savedInfo(저장본을 연 line-info), edited(줄 → 새 글), firsts(byOrigin 일 때 — savedLinesByOrigin) }].
 * byOrigin 이면 저장본 줄을 savedLinesByOrigin 으로 견주고 쪽 행에 printDiffs 를 싣는다(4단계 B — A 기준 5 는 지문까지 그대로)
 */
export async function checkScreenEqualsSave(pages, saved, password, { byOrigin = false } = {}) {
  const rows = [];
  for (const p of pages) {
    const d = diffOutside(await rasterPdfjs(p.preview.bytes, 1, SCALE), await rasterPdfjs(saved, p.index + 1, SCALE, password));
    const viaPreview = lineKeys(p.preview.lines).join("\n") === lineKeys(p.info).join("\n");
    const loose = byOrigin ? savedLinesByOrigin(p.info, p.savedInfo, p.edited, p.firsts) : null;
    const savedOk = loose ? loose.ok : savedLinesAgree(p.info, p.savedInfo, p.edited);
    // 지움 뒤 다시 묶임(조정자 판정 — 허용하되 따로 센다): 저장본 줄이 다를 때만, 펜 글자까지 견준다
    const regroup = savedOk ? null : judgeRegroup({
      before: p.info?.lines ?? [], saved: p.savedInfo?.lines ?? [], edited: p.edited, pixels: d.count,
      screenPen: (await penPages(p.preview.bytes, [0])).get(0), savedPen: (await penPages(saved, [p.index], password)).get(p.index),
    });
    rows.push({ page: p.index + 1, pixels: d.count, bbox: d.bbox, viaPreview, savedOk, ...(loose ? { printDiffs: loose.printDiffs } : {}), regroup, ok: d.count === 0 && viaPreview && (savedOk || regroup.ok), subsetFallback: p.subsetFallback ?? null });
  }
  return { pass: rows.every((r) => r.ok), detail: { pages: rows } };
}

/**
 * 저장본을 다시 연 줄 정보: 편집하지 않은 줄의 (번호·지문)이 줄 정보 요청의 것과 같고, 편집한 줄의 글이 새 글과 같다. 줄 전부 지움("")이 있으면
 * 그 줄은 저장본에서 빠지므로 빼고 차례대로 견주되, 번호는 앞에서 빠진 줄 수만큼 당겨진 것과 견준다
 */
export function savedLinesAgree(info, savedInfo, edited) {
  const gone = new Set([...edited].filter(([, t]) => t === "").map(([n]) => n));
  const a = (info?.lines ?? []).filter((l) => !gone.has(l.line)), b = savedInfo?.lines ?? [];
  if (a.length !== b.length) return false;
  const shift = (n) => [...gone].filter((g) => g < n).length;
  return a.every((l, i) => (edited.has(l.line) ? b[i].text === edited.get(l.line) : b[i].print === l.print && b[i].line === l.line - shift(l.line)));
}

/** 쪽 i 의 그림 XObject 들의 바이트(이름 차례) */
function imagesOf(doc, i) {
  const res = doc.getPage(i).node.Resources();
  const xo = res?.lookup(PDFName.of("XObject"));
  if (!(xo instanceof PDFDict)) return [];
  return [...xo.entries()].sort(([a], [b]) => (a.asString() < b.asString() ? -1 : 1)).flatMap(([, ref]) => {
    const s = doc.context.lookup(ref);
    return s instanceof PDFStream && s.dict.get(PDFName.of("Subtype")) === PDFName.of("Image") ? [s instanceof PDFRawStream ? s.contents : s.getContents()] : [];
  });
}

const joined = (list) => Buffer.concat(list.map((b) => Buffer.from(b)));

/** 8.1-6: 편집하지 않은 쪽마다 풀린 내용 바이트·그림 XObject 바이트가 기준(같은 저장 길의 편집 없는 결과)과 같다. 쪽은 limit 까지 */
export async function checkOtherPages(ref, out, password, edited, limit = 200) {
  const [a, b] = [await openLib(ref, password), await openLib(out, password)];
  const bad = [];
  let checked = 0;
  for (let i = 0; i < a.getPageCount() && checked < limit; i++) {
    if (edited.has(i)) continue;
    checked++;
    const c = checkRetypeBytes(joined(contentsOf(a, i)), joined(contentsOf(b, i)));
    const ia = imagesOf(a, i), ib = imagesOf(b, i);
    const imagesSame = ia.length === ib.length && ia.every((x, j) => checkRetypeBytes(x, ib[j]).pass);
    if (!c.pass || !imagesSame) bad.push({ page: i + 1, content: c.pass, images: imagesSame });
  }
  return { pass: bad.length === 0, detail: { checked, bad } };
}

/** 쪽 /Contents 가 다른 쪽과 같은 스트림(참조)을 쓰는 쪽의 수(공유 내용 — 8.1-6 표본에 넣었는지 적으려고) */
export async function sharedContentPages(bytes, password) {
  const doc = await openLib(bytes, password);
  const seen = new Map();
  for (let i = 0; i < doc.getPageCount(); i++) {
    const raw = doc.getPage(i).node.get(PDFName.of("Contents"));
    const refs = raw instanceof PDFArray ? raw.asArray() : raw ? [raw] : [];
    for (const r of refs) seen.set(String(r), (seen.get(String(r)) ?? 0) + 1);
  }
  return [...seen.values()].filter((n) => n > 1).length;
}
