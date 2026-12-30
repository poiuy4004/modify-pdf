// 5단계 B1 과제 13(스펙 9.1 B1): 가린 결과를 읽어 판정 함수(redact-criteria.mjs)에 넘길 값을 만든다 — 글자(엔진 readGlyphs·judgeOf 를 직접),
// 추출(pdftotext -bbox·PDF.js getTextContent), 그림 스트림 해시, 주석 상자. 화소는 redact-paint.mjs, 흐름은 redact-child.mjs.
// 좌표: 영역은 상자 원점 기준 쪽 공간(상태 그대로), 글자·PDF.js 원점·주석 /Rect 는 사용자 공간(쪽 공간 + 상자 왼쪽 아래), pdftotext 는 화면(-cropbox, 72dpi,
// 쪽 /Rotate 를 적용하고 UserUnit 은 모른다 — 2026-12-28 실측: UserUnit 2 쪽의 낱말 좌표가 1 일 때와 같고, /Rotate 90·270 은 PDF.js viewport 와 같은 축).
import { resolve, join } from "node:path";
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFRef, decodePDFRawStream } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { applyMatrix, pageViewMatrix } from "../../src/core/coords.ts";
import { boxesOverlap } from "../../src/core/redact-geometry.ts";
import { GlyphFrames } from "../../src/engine/line-glyph-frames.ts";
import { readGlyphs } from "../../src/engine/line-glyphs.ts";
import { LineShelf } from "../../src/engine/line-shelf.ts";
import { openDocument } from "../../src/engine/open.ts";
import { glyphHits, judgeOf } from "../../src/engine/redact-glyphs.ts";
import { bboxOf, grow } from "./box-util.mjs";
import { poppler } from "./edit-checks.mjs";
import { sha256 } from "./object-checks.mjs";
import { nodeCMapLoader } from "./object-session.mjs";
import { fontBBoxOf, formAdvance, formGlyphBox } from "./redact-form-checks.mjs";
import { popplerGeometry, screenRect } from "./redact-paint.mjs";

const PDFJS = resolve(import.meta.dirname, "../../node_modules/pdfjs-dist");
const PATHS = { cMapUrl: `${join(PDFJS, "cmaps")}/`, cMapPacked: true, standardFontDataUrl: `${join(PDFJS, "standard_fonts")}/` };

/** 쪽 공간 사각형 ↔ 사용자 공간 */
export const toUser = (r, box) => [r[0] + box[0], r[1] + box[1], r[2] + box[0], r[3] + box[1]];
export const toPage = (r, box) => [r[0] - box[0], r[1] - box[1], r[2] - box[0], r[3] - box[1]];

/**
 * 문서 하나를 한 번 열어 쪽마다 글자를 읽는 함수: (index) → [{ k, x, y, ax, ay, sizePt, text, inForm, formRun, block, judge }] 또는 null(글 모형 없음).
 * judge: 쪽 수준 글자는 엔진의 판정 상자(judgeOf — 줄 묶기·잉크와 같은 행렬 GlyphFrames.inkFrame). 폼 안 글자는 5단계 B2 과제 11 부터 엔진의 행렬 없이
 * D38 상자(redact-form-checks.mjs formGlyphBox — 원점·전진·폭을 위 1.0em·아래 0.25em 넓힌 상자 ∪ 글꼴 사전에서 직접 읽은 FontBBox, 글자 방향은 전진의 부호로 — 과제 12 앞 고침).
 * block = 찍은 명령의 글자 묶음(BT…ET) 번호, 폼 안이면 "f" + 폼 실행 번호(흔들림 구역 — 폼 사본의 찍기도 같은 방법으로 다시 쓴다)
 */
export async function glyphBook(bytes, password, key) {
  const doc = await openDocument(bytes.slice(), password ?? undefined);
  const lines = await new LineShelf(nodeCMapLoader).of(key, doc);
  const ctx = doc.pdf.context, bboxes = new Map();
  const bboxOfFont = (id) => { if (!bboxes.has(id)) bboxes.set(id, fontBBoxOf(ctx, id)); return bboxes.get(id); };
  return async (index) => {
    const view = await lines.page(index);
    const read = view.model === null ? null : readGlyphs(view.model.content, view.model.deps.res);
    if (read === null) return null;
    const frames = new GlyphFrames(read);
    return read.glyphs.map((g) => ({
      k: g.k, x: g.x, y: g.y, ax: g.ax, ay: g.ay, sizePt: g.sizePt, text: g.text, inForm: g.inForm, formRun: g.formRun,
      block: g.inForm || g.show < 0 ? `f${g.formRun}` : read.shows[g.show].block,
      judge: g.inForm || g.show < 0
        ? { box: formGlyphBox(g, bboxOfFont(g.font.id), formAdvance(g)), segment: [{ x: g.x, y: g.y }, { x: g.x + g.ax, y: g.y + g.ay }] }
        : judgeOf(g, frames.inkFrame(g)),
    }));
  };
}

/** 글자들 가운데 판정이 영역(사용자 공간)들에 걸친 것: 영역마다의 글자 목록과 합집합(k 집합) */
export function hitsOf(glyphs, areas) {
  const per = areas.map((a) => glyphs.filter((g) => g.judge !== null && glyphHits(g.judge, a)));
  return { per, union: new Set(per.flat().map((g) => g.k)) };
}

const inside = (b, x, y) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];

const ENTITY = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const unescape = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (m, e) => (e[0] === "#" ? String.fromCodePoint(Number(e[1] === "x" || e[1] === "X" ? `0${e.slice(1)}` : e.slice(1))) : ENTITY[e] ?? m));

/** pdftotext -cropbox -bbox 의 쪽 하나(1부터) 낱말: [{ text, box(화면 72dpi) }]. 실패하면 null */
export function popplerWords(path, pageNo, password) {
  const r = poppler("pdftotext", [...(password ? ["-upw", password] : []), "-cropbox", "-bbox", "-f", String(pageNo), "-l", String(pageNo), path, "-"]);
  if (!r.ok) return null;
  const num = "([-+0-9.eE]+)";
  const re = new RegExp(`<word xMin="${num}" yMin="${num}" xMax="${num}" yMax="${num}">([^<]*)</word>`, "gu");
  return [...r.stdout.matchAll(re)].map((m) => ({ text: unescape(m[5]), box: [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] }));
}

/** PDF.js getTextContent 의 쪽 하나(1부터) 글 조각: [{ text, x, y }](원점 = transform 의 이동 — 사용자 공간). 실패하면 null */
export async function pdfjsItems(bytes, pageNo, password) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...PATHS, ...(password ? { password } : {}) });
  try {
    const page = await (await task.promise).getPage(pageNo);
    const items = (await page.getTextContent()).items.filter((it) => "str" in it).map((it) => ({ text: it.str, x: it.transform[4], y: it.transform[5] }));
    page.cleanup();
    return items;
  } catch {
    return null;
  } finally {
    await task.destroy();
  }
}

/**
 * 원점이 영역 안인 추출 글 수(공백뿐인 조각은 뺀다): 낱말은 화면 상자 가운데(poppler 화면 — UserUnit 을 곱하지 않는다), PDF.js 조각은 사용자 공간 원점.
 * ② 는 이것을 결과와 가리기 없는 저장(양성 대조) 둘 다에 쓴다
 */
export function insideCounts(words, items, g, areas) {
  const screens = areas.map((a) => screenRect(popplerGeometry(g), 1, a));
  const users = areas.map((a) => toUser(a, g.box));
  const real = (t) => t.trim().length > 0;
  const pdftotext = words === null ? null : words.filter((w) => real(w.text) && screens.some((b) => inside(b, (w.box[0] + w.box[2]) / 2, (w.box[1] + w.box[3]) / 2))).length;
  const pdfjs = items === null ? null : items.filter((it) => real(it.text) && users.some((b) => inside(b, it.x, it.y))).length;
  return { pdftotext, pdfjs };
}

/** 원점이 같다고 볼 거리(pt — 추출 도구가 쓰는 좌표의 끝자리) */
const ORIGIN_MATCH = 0.01;

/**
 * ② 양성 대조의 기대(수정 2차): 걸친 글자(crossed — 엔진 readGlyphs, 판정 상자가 영역에 걸친 것) 가운데 원점(사용자 공간)이 영역 안이고 글이 있는 것만 본다
 * (판정 상자만 걸치고 원점은 밖인 글자는 원점 기준 추출에 잡히지 않는다 — 전체 코퍼스 samsung-sr-2025-kr).
 * pdftotext: 그 원점을 poppler 화면으로 옮겨 담는 낱말(상자 ± ORIGIN_MATCH) 가운데 상자 가운데가 영역 안인 것의 수 — 낱말 상자는 글자 높이라 줄 상자보다 커서
 *   가운데가 밖일 수 있다(ko-chrome-pretendard). located: 그 원점들 수(glyphs)와 어느 낱말에라도 든 수(found — 0 이면 좌표 변환이 어긋남).
 * PDF.js: 그 원점에서 시작하는 글 조각의 수(조각 원점은 첫 글자의 원점). words·items 가 null(추출 실패)이면 그 도구의 기대는 null
 */
export function extractExpect(crossed, words, items, g, areas) {
  const users = areas.map((a) => toUser(a, g.box));
  const screens = areas.map((a) => screenRect(popplerGeometry(g), 1, a));
  const real = (t) => t !== null && t.trim().length > 0;
  const inArea = crossed.filter((x) => real(x.text) && users.some((u) => inside(u, x.x, x.y)));
  const m = pageViewMatrix(popplerGeometry(g), 1);
  const pts = inArea.map((x) => applyMatrix(m, { x: x.x, y: x.y }));
  const holds = (w, p) => inside(grow(w.box, ORIGIN_MATCH), p.x, p.y);
  const located = { glyphs: inArea.length, found: words === null ? 0 : pts.filter((p) => words.some((w) => holds(w, p))).length };
  const pdftotext = words === null ? null : words.filter((w) => real(w.text) && pts.some((p) => holds(w, p)) && screens.some((s) => inside(s, (w.box[0] + w.box[2]) / 2, (w.box[1] + w.box[3]) / 2))).length;
  const near = (a, b) => Math.abs(a.x - b.x) <= ORIGIN_MATCH && Math.abs(a.y - b.y) <= ORIGIN_MATCH;
  const pdfjs = items === null ? null : items.filter((it) => real(it.text) && inArea.some((x) => near(x, it))).length;
  return { expected: { pdftotext, pdfjs }, located };
}

/** 90°의 배수 회전(반시계)의 cos·sin */
const TURN = { 90: [0, 1], 180: [-1, 0], 270: [0, -1] };

/**
 * NoRotate(/F 의 16) 주석이 돌린 쪽에서 보이는 상자들(수정 1차 — 검토 Minor 4, 개정 1 M7): 규격 뷰어는 /Rect 의 왼쪽 위 꼭짓점을 축으로 쪽 회전만큼 돌려
 * 똑바로 세운다. 돌리는 방향을 따지지 않고 +R·−R 둘 다(빼는 자리는 넓을수록 안전)
 */
export function noRotateBoxes(b, rotation) {
  const r = ((rotation % 360) + 360) % 360;
  if (r === 0) return [];
  const [x0, , , y1] = b;
  return [...new Set([r, 360 - r])].map((deg) => {
    const [cos, sin] = TURN[deg];
    const corners = [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]];
    return bboxOf(corners.map(([x, y]) => ({ x: x0 + (x - x0) * cos - (y - y1) * sin, y: y1 + (x - x0) * sin + (y - y1) * cos })));
  });
}

/**
 * 쪽 i(0부터) /Annots 가운데 보이는 상자(/Rect, NoRotate 면 돌린 쪽에서 보이는 상자도 — rotation 은 쪽 /Rotate)가 영역(사용자 공간)들과 겹치는 것의
 * 상자들 — 지워진 주석이 그리던 자리(④ 비교에서 뺀다)
 */
export function annotBoxes(doc, i, areas, rotation = 0) {
  const c = doc.context;
  const list = c.lookup(doc.getPage(i).node.get(PDFName.of("Annots")));
  if (!(list instanceof PDFArray)) return [];
  const out = [];
  for (const raw of list.asArray()) {
    const a = c.lookup(raw);
    const rect = a instanceof PDFDict ? c.lookup(a.get(PDFName.of("Rect"))) : undefined;
    if (!(rect instanceof PDFArray) || rect.size() !== 4) continue;
    const v = rect.asArray().map((x) => c.lookup(x));
    if (!v.every((x) => x instanceof PDFNumber)) continue;
    const [x0, y0, x1, y1] = v.map((x) => x.asNumber());
    const b = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
    const flags = c.lookup(a.get(PDFName.of("F")));
    const seen = [b, ...(flags instanceof PDFNumber && (Math.trunc(flags.asNumber()) & 16) !== 0 ? noRotateBoxes(b, rotation) : [])];
    if (seen.some((x) => areas.some((r) => boxesOverlap(x, r)))) out.push(...seen);
  }
  return out;
}

/** 문서의 스트림 해시 셈표: 날바이트와 풀린 바이트의 SHA-256 → 그 해시를 가진 스트림 객체 수(한 객체는 한 번만) */
export function hashTable(doc) {
  const table = new Map();
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const hs = new Set([sha256(obj.contents)]);
    try { hs.add(sha256(decodePDFRawStream(obj).decode())); } catch { /* 풀지 못하는 필터 — 날바이트만 */ }
    for (const h of hs) table.set(h, (table.get(h) ?? 0) + 1);
  }
  return table;
}

/** 원래 문서에서 그림 객체("N G")의 스트림 날바이트 SHA-256(없으면 null) */
export function streamHash(doc, ref) {
  const [num, gen] = ref.split(" ").map(Number);
  const s = doc.context.lookup(PDFRef.of(num, gen));
  return s instanceof PDFRawStream ? sha256(s.contents) : null;
}
