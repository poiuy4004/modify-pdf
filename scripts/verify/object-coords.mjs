// 3단계 검증(과제 19, 스펙 7.1-6 좌표): 자식 프로세스로 돈다(표준 출력 마지막 줄에 JSON 한 줄).
// 만든 문서(/Rotate 0·90·180·270, 원점이 아닌 CropBox, /UserUnit 2, 서로 다른 쪽 크기, 더한 회전)의 쪽마다 화면 점 몇 개를 고르고,
// 앱과 같은 길(엔진이 준 PageInfo + 더한 회전 → screenToPageSpace)로 쪽 공간 점을 얻어 그 점을 가운데로 한 작은 사각형을 넣는다.
// 저장본을 PDF.js 로 R 배 그려 사각형 색의 무게중심을 재고, 그 화면 점을 R 배 그림으로 옮긴 자리와 견준다 — 차이가 쪽 공간 0.5 단위 이하.
import { PDFName } from "@cantoo/pdf-lib";
import { normalizeRotation, pageScreenSize, pageSpaceScale, scaleForZoom, screenToPageSpace } from "../../src/core/coords.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { addObjects } from "../../src/core/object-ops.ts";
import { rotatePages } from "../../src/core/page-ops.ts";
import { buildSynthetic } from "../../src/engine/test-support/synthetic-pdf.ts";
import { hexColor } from "./object-bundle.mjs";
import { centroid } from "./object-checks.mjs";
import { editContents, fromLatin1, latin1, rasterPdfjs } from "./object-pdf.mjs";
import { engineSession } from "./object-session.mjs";

/** 대조 변형 ④(object-mutations.mjs): argv[2] 가 {"shift":1} 이면 저장본의 덧붙인 내용(마지막 스트림)을 x 로 1 단위 옮긴다 — 검사가 FAIL 이어야 한다 */
const SHIFT = JSON.parse(process.argv[2] ?? "{}").shift ?? 0;
// 덧붙인 스트림은 "\n{닫는 연산}Q\n{개체}" 꼴(page-append.ts) — 앞의 Q 가 cm 을 되돌리지 않게 마지막 Q 줄 뒤에 넣는다
const shiftTail = (b) => {
  const t = latin1(b);
  const at = t.indexOf("Q\n") + 2;
  return fromLatin1(`${t.slice(0, at)}1 0 0 1 ${SHIFT} 0 cm\n${t.slice(at)}`);
};
const shifted = (bytes, i) => editContents(bytes, i, (list) => list.map((b, j) => (j === list.length - 1 ? shiftTail(b) : b)));
const RGB = [0xd8, 0x1b, 0x60];
const HEX = hexColor(RGB);
const RENDER = 4;
const LIMIT = 0.5;
/** 쪽 모양: media, crop(없으면 media 와 같음), rotate(/Rotate), added(편집으로 더한 회전), userUnit */
const PAGES = [
  { media: [0, 0, 612, 792], rotate: 0 },
  { media: [0, 0, 595, 842], rotate: 90 },
  { media: [0, 0, 300, 500], rotate: 180 },
  { media: [0, 0, 842, 595], rotate: 270 },
  { media: [0, 0, 500, 700], crop: [50, 80, 450, 600], rotate: 0 },
  { media: [-200, 100, 400, 900], crop: [-150, 150, 350, 700], rotate: 90, added: 90 },
  { media: [0, 0, 200, 300], rotate: 270, userUnit: 2 },
];
/** 화면 점(쪽 화면 크기에 대한 비율) */
const POINTS = [[0.25, 0.3], [0.7, 0.2], [0.5, 0.75]];

async function syntheticDoc() {
  const doc = await buildSynthetic({ pages: PAGES.map(() => ({ content: "q 0.85 g 0 0 0 0 re f Q" })) });
  PAGES.forEach((p, i) => {
    const page = doc.getPage(i);
    page.node.set(PDFName.of("MediaBox"), doc.context.obj(p.media));
    if (p.crop) page.node.set(PDFName.of("CropBox"), doc.context.obj(p.crop));
    if (p.rotate) page.node.set(PDFName.of("Rotate"), doc.context.obj(p.rotate));
    if (p.userUnit) page.node.set(PDFName.of("UserUnit"), doc.context.obj(p.userUnit));
  });
  return doc.save({ useObjectStreams: false });
}

async function main() {
  const session = engineSession();
  const bytes = await syntheticDoc();
  const info = await session.open("base", bytes, null);
  let state = createDocState({ id: "base", name: "coords.pdf", byteLength: bytes.length, pageCount: PAGES.length });
  PAGES.forEach((p, i) => { if (p.added) state = rotatePages(state, [state.order[i]], p.added); });
  const scale = scaleForZoom(1.25);
  const cases = [];
  for (const [i, p] of PAGES.entries()) {
    // 앱의 docPageGeometry 와 같다: 엔진이 준 쪽 정보 + 더한 회전
    const g = { ...info.pages[i], rotation: normalizeRotation(info.pages[i].rotation + (p.added ?? 0)) };
    const screen = pageScreenSize(g, scale);
    const pts = POINTS.map(([fx, fy]) => ({ x: fx * screen.width, y: fy * screen.height }));
    for (const [j, sp] of pts.entries()) cases.push({ page: i, g, sp, at: screenToPageSpace(g, scale, sp), id: `c${i}-${j}` });
  }
  // 한 쪽에 점 셋을 한 번에 넣으면 무게중심이 섞인다 — 점마다 따로 저장해 그린다
  const results = [];
  for (const c of cases) {
    const obj = { kind: "shape", shape: "rect", frame: { cx: c.at.x, cy: c.at.y, w: 6, h: 6, angle: 0 }, opacity: 1, stroke: null, strokeWidth: 1, fill: HEX };
    const built = await session.build(addObjects(state, state.order[c.page], [{ id: c.id, obj }]));
    const r = await rasterPdfjs(SHIFT ? await shifted(built.bytes, c.page) : built.bytes, c.page + 1, RENDER);
    const got = centroid(r, RGB, 8);
    const k = RENDER / scale;
    const want = { x: c.sp.x * k, y: c.sp.y * k };
    const err = got ? Math.hypot(got.x - want.x, got.y - want.y) / pageSpaceScale(c.g, RENDER) : null;
    results.push({ page: c.page + 1, rotation: c.g.rotation, crop: !!PAGES[c.page].crop, userUnit: c.g.userUnit, screen: [+c.sp.x.toFixed(2), +c.sp.y.toFixed(2)], pixels: got?.n ?? 0, err: err === null ? null : +err.toFixed(4) });
  }
  const bad = results.filter((x) => !Number.isFinite(x.err) || x.err > LIMIT);
  const max = Math.max(...results.map((x) => x.err ?? Infinity));
  process.stdout.write(`${JSON.stringify({ shift: SHIFT, status: bad.length ? "FAIL" : "PASS", reason: bad.length ? bad.map((x) => `${x.page}쪽 ${JSON.stringify(x.screen)} 오차 ${x.err}`).join("; ") : null, limit: LIMIT, maxErr: +max.toFixed(4), cases: results })}\n`);
}

main().catch((e) => process.stdout.write(`${JSON.stringify({ status: "FAIL", reason: `좌표 검사 오류: ${e instanceof Error ? e.stack : e}` })}\n`));
