// 가리기의 앞당긴 차례가 다른 걸음을 바꾸지 않는가(5단계 B1 과제 6a — 개정 1 I1 차례 동등 시험, 계획 D4).
// 상태마다(개체·쪽 지우기·위젯 쪽·4단계 줄 편집) 아무것도 걸치지 않는 적용 영역 하나를 더해, 새 차례 결과(적용된 영역 있음 — 개체 써넣기를
// 앞당기고 flush·가리기)와 옛 차례 결과(영역 없음)를 견준다: 그 쪽 내용 = 옛 내용을 감싼 것 + 검은 상자 꼬리, 다른 쪽 내용·주석·칸 같음, 상자 밖 화소 같음.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { putLineEdit } from "../core/line-edits.ts";
import { deletePages, insertSource } from "../core/page-ops.ts";
import { readPageContent } from "./page-content.ts";
import { boxOps } from "./redact-write.ts";
import { mark, note, WORD_QUAD } from "./test-support/annot-docs.ts";
import { fontPayload } from "./test-support/fonts.ts";
import { bytesOf } from "./test-support/image-session.ts";
import { simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";
import { image, jpegOf, rect } from "./test-support/object-docs.ts";
import { diffPixels } from "./test-support/pdfjs-raster.ts";
import { drawPage, withObjects } from "./test-support/preview-docs.ts";
import { TEXT, redactDoc, redactSession, reopen, withArea } from "./test-support/redact-docs.ts";
import { structDoc } from "./test-support/struct-docs.ts";
import { textObj } from "./test-support/text-docs.ts";
import { widgetDoc } from "./test-support/widget-docs.ts";

type Built = (s: DocState) => Promise<Uint8Array>;

/** 결과 문서의 쪽마다 [풀어 이은 내용, 주석들의 (Subtype, Rect)] 와 AcroForm /Fields 수, 구조 트리 최상위 요소 수 */
async function facts(bytes: Uint8Array) {
  const pdf = await reopen(bytes);
  const pages = pdf.getPages().map((p) => {
    const annots = p.node.lookupMaybe(PDFName.of("Annots"), PDFArray)?.asArray() ?? [];
    const list = annots.map((a) => {
      const d = pdf.context.lookup(a, PDFDict);
      return `${String(d.get(PDFName.of("Subtype")))} ${String(d.get(PDFName.of("Rect")))}`;
    });
    return { content: textOf(readPageContent(pdf.context, p.node)!.bytes), annots: list };
  });
  const form = pdf.catalog.lookupMaybe(PDFName.of("AcroForm"), PDFDict);
  const struct = pdf.catalog.lookupMaybe(PDFName.of("StructTreeRoot"), PDFDict)?.lookupMaybe(PDFName.of("K"), PDFArray)?.size() ?? null;
  return { pages, fields: form?.lookupMaybe(PDFName.of("Fields"), PDFArray)?.size() ?? null, struct };
}

/** 옛 차례(영역 없음)와 새 차례(아무것도 걸치지 않는 적용 영역 하나)를 견준다. index = 결과에서 그 쪽의 자리 */
async function assertSameOrder(build: Built, state: DocState, page: PageId, index: number, area: Box): Promise<void> {
  const old = await build(state);
  const now = await build(withArea(state, page, area));
  const [a, b] = [await facts(old), await facts(now)];
  assert.equal(b.pages.length, a.pages.length);
  a.pages.forEach((p, i) => {
    const want = i === index ? `q\n\n${p.content}\nQ\n${boxOps([area])}\n\n` : p.content; // 상자 원점 0 인 쪽만 쓴다
    assert.equal(b.pages[i]!.content, want, `쪽 ${i} 내용`);
    assert.deepEqual(b.pages[i]!.annots, p.annots, `쪽 ${i} 주석`);
  });
  assert.equal(b.fields, a.fields);
  assert.equal(b.struct, a.struct);
  const [ra, rb] = [await drawPage(old, index + 1), await drawPage(now, index + 1)];
  const [x0, y1] = ra.pixelOf(area[0], area[1]);
  const [x1, y0] = ra.pixelOf(area[2], area[3]);
  assert.equal(diffPixels(ra, rb, (px, py) => px >= x0 - 2 && px <= x1 + 2 && py >= y0 - 2 && py <= y1 + 2), 0, "상자 밖 화소가 달라졌다");
}

test("I1 개체: 글상자·그림·도형·표시·메모가 있는 쪽", async () => {
  const t = await redactSession(await redactDoc([TEXT]));
  const objects = [
    textObj("HELLO", { frame: { cx: 300, cy: 300, w: 200, h: 60, angle: 0 } }), image("img1", { cx: 400, cy: 500, w: 40, h: 40 }),
    rect({ cx: 200, cy: 200 }), mark("highlight", WORD_QUAD), note(450, 700, "memo"),
  ];
  const build: Built = async (s) => bytesOf(await t.build(s, { img1: jpegOf("#ff0000") }, fontPayload("sans-400")));
  await assertSameOrder(build, withObjects(t.state, { "a:0": objects }), "a:0", 0, [520, 20, 560, 60]);
});

test("I1 쪽 지우기: 지운 쪽이 있는 문서의 남은 쪽", async () => {
  const t = await redactSession(await redactDoc([TEXT, "BT /F1 20 Tf 100 300 Td (DEL) Tj ET", TEXT]));
  const build: Built = async (s) => bytesOf(await t.build(s));
  await assertSameOrder(build, deletePages(t.state, ["a:1"]), "a:2", 1, [520, 20, 560, 60]);
});

test("I1 구조: 태그 문서에서 쪽을 지운 뒤 남은 쪽", async () => {
  // 폭 없는 Helvetica 는 쪽 전체를 막으므로(D6′) 폭이 있는 글꼴로 바꾼다
  const t = await redactSession(await structDoc(3, ({ ctx, pages }) => {
    for (const p of pages) ctx.lookup(p, PDFDict).set(PDFName.of("Resources"), ctx.obj({ Font: { F1: simpleFont(ctx, { widths: widthsOf({}, 32, 126) }) } }));
  }));
  const build: Built = async (s) => bytesOf(await t.build(s));
  await assertSameOrder(build, deletePages(t.state, ["a:1"]), "a:0", 0, [150, 10, 190, 40]);
});

test("I1 위젯 쪽: 칸·위젯이 있는 쪽", async () => {
  const t = await redactSession(await widgetDoc({ widgets: [{ tag: "W1" }, { tag: "W2", rect: [40, 60, 100, 90] }] }));
  const build: Built = async (s) => bytesOf(await t.build(s));
  await assertSameOrder(build, withObjects(t.state, { "a:0": [rect({ cx: 150, cy: 170, w: 20, h: 10 })] }), "a:0", 0, [150, 10, 190, 40]);
});

test("I1 줄 편집: 4단계 줄 편집이 있는 쪽", async () => {
  const t = await redactSession(await redactDoc([TEXT]));
  const build: Built = async (s) => bytesOf(await t.build(s));
  await assertSameOrder(build, putLineEdit(t.state, "a:0", await t.edit(0, 0, "BAX")), "a:0", 0, [300, 300, 320, 320]);
});

test("I1 조합: 쪽 지우기 + 남은 쪽에 글상자·메모 + 적용 영역", async () => {
  const t = await redactSession(await redactDoc([TEXT, "BT /F1 20 Tf 100 300 Td (DEL) Tj ET", TEXT]));
  const objects = [textObj("HELLO", { frame: { cx: 300, cy: 300, w: 200, h: 60, angle: 0 } }), note(450, 700, "memo")];
  const build: Built = async (s) => bytesOf(await t.build(s, {}, fontPayload("sans-400")));
  await assertSameOrder(build, withObjects(deletePages(t.state, ["a:1"]), { "a:2": objects }), "a:2", 1, [520, 20, 560, 60]);
});

test("I1 조합: 끼워 넣은 쪽 + 개체 + 적용 영역", async () => {
  const t = await redactSession(await redactDoc([TEXT]));
  const other = await redactDoc(["BT /F1 20 Tf 100 300 Td (INS) Tj ET"]);
  const added = await t.ask({ type: "add-source", sourceId: "b", bytes: other.slice().buffer });
  assert.equal(added.ok, true, JSON.stringify(added));
  const inserted = insertSource(t.state, { id: "b", name: "b.pdf", byteLength: other.length, pageCount: 1 }, 1);
  const objects = [rect({ cx: 200, cy: 200 }), image("img1", { cx: 400, cy: 500, w: 40, h: 40 }), note(450, 700, "memo")];
  const build: Built = async (s) => bytesOf(await t.build(s, { img1: jpegOf("#ff0000") }));
  await assertSameOrder(build, withObjects(inserted, { "b:0": objects }), "b:0", 1, [520, 20, 560, 60]);
});
