// 3단계 저장 알림(과제 8, 계획 설계 결정 29): text-fallback·text-missing·untagged-additions. 알림은 사실이어야 한다 —
// 켜진 알림이 말하는 일이 결과 파일에서 참인지 결과를 다시 읽어 확인한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { createDocState, type DocState, type PageId } from "../core/doc-state.ts";
import type { ObjectId, PageObject } from "../core/objects.ts";
import { setOwn } from "../core/own-record.ts";
import { deletePages } from "../core/page-ops.ts";
import { noticeText } from "../app/download-text.ts";
import { buildDocument } from "./build.ts";
import { EMPTY_DETAIL, dependentNotices, type RewriteReport } from "./build-notices.ts";
import { ownedKey } from "../core/glyph-font-key.ts";
import { FONT_KEYS } from "../core/objects.ts";
import { putParagraphEdit } from "../core/paragraph-edit-ops.ts";
import type { ParagraphEdit } from "../core/paragraph-edits.ts";
import type { AssetPayload } from "./protocol.ts";
import { mark, note, textDoc, WORD_QUAD } from "./test-support/annot-docs.ts";
import { session } from "./test-support/build-check.ts";
import { fontPayload } from "./test-support/fonts.ts";
import { rect } from "./test-support/object-docs.ts";
import { structDoc } from "./test-support/struct-docs.ts";
import { psNames, textObj } from "./test-support/text-docs.ts";
import { putLineEdit } from "../core/line-edits.ts";
import { lineDoc, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { built, lineSession } from "./test-support/line-session.ts";
import { addRewrite, emptyRewrite, emptyWhole, redactTotals, type RedactPlanResult } from "../core/redact-report.ts";
import { markApplied } from "../core/redactions.ts";
import { redactSession, withArea } from "./test-support/redact-docs.ts";
import { AREA_LEFT, GRAY8, IMG_DRAW, addFlateImage, addImage, imagePdf, inlineDraw } from "./test-support/redact-image-docs.ts";
import { BROKEN_JPEG } from "./test-support/image-codec-fixtures.ts";

const NOW = new Date(Date.UTC(2026, 11, 13, 4, 5, 6));
const N = (s: string): PDFName => PDFName.of(s);
const FONTS: AssetPayload = { images: {}, fonts: fontPayload("sans-400", "pen-400") };

function onPage(state: DocState, page: PageId, objs: readonly PageObject[]): DocState {
  const objects: Record<ObjectId, PageObject> = { ...state.objects };
  const ids = objs.map((o, k) => {
    setOwn(objects, `obj-${page}-${k}`, o);
    return `obj-${page}-${k}`;
  });
  const layers: Record<PageId, readonly ObjectId[]> = { ...state.layers };
  setOwn(layers, page, ids);
  return { ...state, objects, layers };
}

const nameOf = (id: string) => id;

test("EMPTY_DETAIL 의 글자 수는 0", () => {
  assert.equal(EMPTY_DETAIL.fallbackChars, 0);
  assert.equal(EMPTY_DETAIL.missingChars, 0);
});

test("대체 글자 2자 → text-fallback, detail.fallbackChars 2, 문구 그대로 — 결과에 본고딕 보통 글꼴이 실제로 들어 있다", async () => {
  const { sources, state } = await session([["a", await textDoc()]]);
  const s = onPage(state, "a:0", [textObj("가…나—다", { font: "pen-400" })]);
  const out = await buildDocument(sources, s, { now: NOW, assets: FONTS });
  assert.ok(out.notices.includes("text-fallback"), out.notices.join());
  assert.equal(out.notices.includes("text-missing"), false);
  assert.equal(out.detail.fallbackChars, 2);
  assert.equal(out.detail.missingChars, 0);
  assert.equal(noticeText("text-fallback", out.detail, nameOf), "고른 글꼴에 없는 글자 2자를 본고딕 보통으로 찍었습니다.");
  assert.deepEqual((await psNames(out.bytes)).sort(), ["NanumPen-Regular", "NotoSansKR-Regular"]);
});

test("어느 보유 글꼴에도 없는 글자 → text-missing, detail.missingChars 가 그 수, 문구 그대로", async () => {
  const { sources, state } = await session([["a", await textDoc()]]);
  const s = onPage(state, "a:0", [textObj("가✔나\u{1F600}")]);
  const out = await buildDocument(sources, s, { now: NOW, assets: FONTS });
  assert.ok(out.notices.includes("text-missing"), out.notices.join());
  assert.equal(out.notices.includes("text-fallback"), false);
  assert.equal(out.detail.missingChars, 2);
  assert.equal(noticeText("text-missing", out.detail, nameOf), "고른 글꼴과 본고딕 보통에 없는 글자 2자는 빈 네모로 찍었습니다.");
});

/** 결과의 카탈로그에 /StructTreeRoot 가 있는가, 우리가 더한 주석에 /StructParent 가 있는가, 덧붙인 꼬리 내용에 표시 내용(BDC·MCID)이 있는가 */
async function tagFacts(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const c = doc.context;
  const tagged = c.lookup(doc.catalog.get(N("StructTreeRoot"))) instanceof PDFDict;
  let annotTagged = false, tailTagged = false;
  for (const page of doc.getPages()) {
    const annots = c.lookup(page.node.get(N("Annots")));
    if (annots instanceof PDFArray) {
      for (const a of annots.asArray()) {
        const d = c.lookup(a) as PDFDict;
        if (d.has(N("NM")) && d.has(N("StructParent"))) annotTagged = true;
      }
    }
    const contents = c.lookup(page.node.get(N("Contents")));
    if (contents instanceof PDFArray && contents.size() > 1) {
      const tail = c.lookup(contents.get(contents.size() - 1)) as PDFRawStream;
      const text = new TextDecoder("latin1").decode(decodePDFRawStream(tail).decode());
      if (/BDC|MCID/.test(text)) tailTagged = true;
    }
  }
  return { tagged, annotTagged, tailTagged };
}

test("태그 문서에 개체(내용·주석) → untagged-additions. 결과에 태그가 남아 있고, 넣은 내용은 태그 밖이다", async () => {
  const { sources, state } = await session([["a", await structDoc(2)]]);
  const s = onPage(state, "a:1", [rect({}), mark("highlight", WORD_QUAD), note(10, 190, "x")]);
  const out = await buildDocument(sources, s, { now: NOW });
  assert.ok(out.notices.includes("untagged-additions"), out.notices.join());
  assert.equal(noticeText("untagged-additions", out.detail, nameOf), "넣은 내용에는 접근성 태그가 없습니다.");
  assert.deepEqual(await tagFacts(out.bytes), { tagged: true, annotTagged: false, tailTagged: false });
});

test("태그 문서: 쪽 하나를 지우고(일부 태그 뺌) 남은 쪽에 개체 → tags-removed 와 untagged-additions 둘 다", async () => {
  const { sources, state } = await session([["a", await structDoc(3)]]);
  const s = onPage(deletePages(state, ["a:0"]), "a:1", [rect({})]);
  const out = await buildDocument(sources, s, { now: NOW });
  assert.ok(out.notices.includes("tags-removed") && out.notices.includes("untagged-additions"), out.notices.join());
  assert.equal((await tagFacts(out.bytes)).tagged, true);
});

test("태그 문서라도 개체가 없으면, 태그 없는 문서에 개체를 넣으면 — 새 알림 없음, 글자 수 0", async () => {
  const tagged = await session([["a", await structDoc(2)]]);
  const noObjects = await buildDocument(tagged.sources, deletePages(tagged.state, ["a:0"]), { now: NOW });
  const plain = await session([["a", await textDoc()]]);
  const withObjects = await buildDocument(plain.sources, onPage(plain.state, "a:0", [rect({}), note(10, 190, "x"), textObj("가나다")]), { now: NOW, assets: FONTS });
  for (const out of [noObjects, withObjects]) {
    for (const n of ["untagged-additions", "text-fallback", "text-missing"] as const) assert.equal(out.notices.includes(n), false, n);
    assert.equal(out.detail.fallbackChars, 0);
    assert.equal(out.detail.missingChars, 0);
  }
  assert.equal((await tagFacts(withObjects.bytes)).tagged, false);
});

test("원본 그대로(identity) 결과의 detail 도 글자 수 0", async () => {
  const { sources, state } = await session([["a", await textDoc()]]);
  const out = await buildDocument(sources, state);
  assert.equal(out.identity, true);
  assert.equal(out.detail.fallbackChars, 0);
  assert.equal(out.detail.missingChars, 0);
});

test("글 편집(4단계 A 과제 10): 태그 문서에서 글을 고치면 line-edits-untagged, 고치지 않으면 없다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (ABA) Tj ET"], (c) => ({ F1: simpleFont(c, { widths: widthsOf({ A: 600, B: 600 }, 32, 126), embedded: true }) }));
  doc.catalog.set(N("StructTreeRoot"), doc.context.register(doc.context.obj({ Type: "StructTreeRoot" })));
  const t = await lineSession(await doc.save({ useObjectStreams: false }));
  const edited = built(await t.build(putLineEdit(t.state, "a:0", await t.edit(0, 0, "BAB"))));
  assert.ok(edited.notices.includes("line-edits"), edited.notices.join());
  assert.ok(edited.notices.includes("line-edits-untagged"), edited.notices.join());
  assert.equal(noticeText("line-edits-untagged", EMPTY_DETAIL, nameOf), "화면 낭독기가 읽는 글(구조 정보)은 고쳐지지 않았습니다.");
  const plain = built(await t.build(t.state));
  assert.equal(plain.notices.includes("line-edits-untagged"), false);
  const rotated = built(await t.build({ ...t.state, pages: { "a:0": { ...t.state.pages["a:0"]!, rotation: 90 } } as DocState["pages"] }));
  assert.equal(rotated.notices.includes("line-edits-untagged"), false, "글 편집 없는 다시 쓰기");
  assert.equal(rotated.notices.includes("line-edits"), false);
  assert.deepEqual(rotated.detail.lineEdits, { total: 0, erased: 0, shifted: 0, bold: 0, imported: 0, sameName: 0, fallback: 0 });
});

test("EMPTY_DETAIL 의 글 편집 수는 0", () => {
  assert.deepEqual(EMPTY_DETAIL.lineEdits, { total: 0, erased: 0, shifted: 0, bold: 0, imported: 0, sameName: 0, fallback: 0 });
});

test("detail.lineEdits.bold(4단계 B 과제 6): 흉내 굵게 편집을 저장하면 bold 를 세고 안내 문구에 갈래가 든다", async () => {
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET"], (c) => ({ F1: simpleFont(c, { widths: widthsOf({ A: 600, B: 600 }, 32, 126), embedded: true }) }));
  const t = await lineSession(await doc.save({ useObjectStreams: false }));
  const bold = await t.edit(0, 0, "ABA", { bold: true });
  const both = await t.edit(0, 1, "AB", { bold: true }, [bold]);
  const out = built(await t.build(putLineEdit(putLineEdit(t.state, "a:0", bold), "a:0", both)));
  assert.deepEqual(out.detail.lineEdits, { total: 2, erased: 0, shifted: 0, bold: 2, imported: 0, sameName: 0, fallback: 0 });
  assert.match(noticeText("line-edits", out.detail as typeof EMPTY_DETAIL, nameOf), /흉내 굵게 2곳/);
});

// ---- 5단계 B2 과제 9: 저장 알림의 가리기 합계(RedactTotals)에 쪽 rewrite·whole 합 — 확인 창(redact-plan)의 합계와 같다 ----

/** 세 쪽: 0 = Flate 그림 일부(다시 씀), 1 = 깨진 DCT 그림 일부(통째로 — decode-failed), 2 = 인라인 그림 일부(다시 씀) */
const b2Doc = () => imagePdf((ctx) => [
  { content: IMG_DRAW, xobjects: { Im0: addFlateImage(ctx, GRAY8, { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray" }) } },
  { content: IMG_DRAW, xobjects: { Im0: addImage(ctx, BROKEN_JPEG, { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "DCTDecode" }) } },
  { content: inlineDraw(), xobjects: {} as Record<string, never> },
]);
const B2_PAGES: readonly PageId[] = ["a:0", "a:1", "a:2"];

test("가리기 합계(과제 9): detail.redactions 의 rewrite·whole 은 쪽 보고의 합, loaderFailed 는 하나라도 — 확인 창 결과로 낸 redactTotals 와 같다(결정적)", async () => {
  const bytes = await b2Doc();
  const t = await redactSession(bytes);
  let pending: DocState = t.state;
  for (const page of B2_PAGES) pending = withArea(pending, page, AREA_LEFT, false);
  const candidates = Object.fromEntries(B2_PAGES.map((page) => [page, pending.redactions[page]!.map((a) => a.id)]));
  const r = await t.ask({ type: "redact-plan", sourceId: "a", state: pending, candidates, assets: { images: {}, fonts: {} } });
  assert.equal(r.ok, true, JSON.stringify(r));
  const plan = (r as unknown as { result: RedactPlanResult }).result;
  const out = built(await t.build(markApplied(pending, candidates)));
  const reports = out.detail.redactionReports ?? [];
  const totals = out.detail.redactions!;
  assert.deepEqual(totals.rewrite, reports.reduce((sum, p) => addRewrite(sum, p.rewrite), emptyRewrite()));
  assert.equal(totals.rewrite.images, 2, "Flate 와 인라인 둘을 다시 썼다");
  assert.deepEqual(totals.whole, { ...emptyWhole(), "decode-failed": 1 });
  assert.equal(totals.loaderFailed, false);
  assert.deepEqual(totals, redactTotals(plan), "확인 창 합계 = 저장 알림 합계");
});

// ---- 5단계 D 과제 11: 문단 편집의 알림·셈(D24 — 상태에서 센다) ----

test("문단 편집(D24): 상태의 문단 편집 수가 paragraph-edits 알림과 detail.paragraphEdits 로 나온다, 없으면 알림이 없다", () => {
  const P = "0123456789abcdef";
  const mk = (lines: number[], over: Partial<ParagraphEdit> = {}): ParagraphEdit => ({ lines, prints: lines.map(() => P), text: "가", verdict: { lines: lines.length, grown: 0, overlap: false }, ...over });
  const font = { key: ownedKey(FONT_KEYS[0]!), tag: "fallback", name: "Noto Sans KR" } as const;
  let state = createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 1 });
  // dependentNotices 가 읽는 칸만 채운 보고(다른 알림은 모두 꺼진 값)
  const report = {
    settled: { structure: { tagsRemoved: false, whole: false }, removedBookmarks: 0, removedLinks: 0, removedActions: 0, xfaRemoved: false },
    rebuilt: { insertedNotes: new Map(), removedBase: [] }, baseSignatures: 0, usageRightsRemoved: false, objects: null, tagged: false,
    lineEdits: { edits: 0, erased: 0, shifted: 0, bold: 0, imported: 0, sameName: 0, fallback: 0 }, images: { transformed: 0, removed: 0, replaced: 0, dataKept: 0 },
    redactions: null, scrubs: null,
  } as unknown as RewriteReport;
  const none = dependentNotices(report, new Map(), state);
  assert.equal(none.notices.includes("paragraph-edits"), false);
  assert.deepEqual(none.detail.paragraphEdits, EMPTY_DETAIL.paragraphEdits);
  state = putParagraphEdit(state, "s:0", mk([1, 2], { font, verdict: { lines: 2, grown: 0, overlap: false, added: 1, fontName: "Noto Sans KR" } }));
  state = putParagraphEdit(state, "s:0", mk([5, 6], { verdict: { lines: 3, grown: 1, overlap: true } }));
  const some = dependentNotices(report, new Map(), state);
  assert.ok(some.notices.includes("paragraph-edits"));
  assert.deepEqual(some.detail.paragraphEdits, { total: 2, fallback: 1, overlap: 1 });
  assert.deepEqual(EMPTY_DETAIL.paragraphEdits, { total: 0, fallback: 0, overlap: 0 });
});
