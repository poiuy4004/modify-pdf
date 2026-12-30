// 스트림을 믿을 수 있는가(4단계 A 과제 16 A-1 — 과제 3 재검토 5 N1·N2·M1): pdf-lib 가 PDF.js 와 다른 바이트를 읽은 스트림은 열기에서 보기 전용,
// 풀기에서 읽지 못함. 재기(과제 16, 고치기 전): 간접 /Length + 내용 안의 `% endstream` 인 두 줄 쪽 — PDF.js "AAABBB", 엔진의 줄 ["AAA"],
// 첫 줄을 고쳐 저장하면 결과 PDF.js "ABA"(뒤 줄이 파일에서 빠짐). Predictor 12 가 걸린 내용 스트림 — PDF.js "AAA", 엔진의 줄 없음,
// 자원을 나눠 쓰는 둘째 쪽을 지우고 저장하면 첫 쪽의 /Font 가 비었다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { sameBytesAsPdfJs, streamTrusted } from "./stream-trust.ts";
import { decodeCapped } from "./scan-decode.ts";
import { decodeContentStream } from "./content-balance.ts";
import { openDocument } from "./open.ts";
import { EngineError } from "./errors.ts";
import { createFontReader } from "./line-font.ts";
import { createSession } from "./session.ts";
import { rawPdf } from "./test-support/raw-pdf.ts";
import { nodeCMaps } from "./test-support/line-docs.ts";
import { createDocState } from "../core/doc-state.ts";
import { deletePages } from "../core/page-ops.ts";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { normalizeDocument } from "./rewrite.ts";

const PAGE = "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>";
const FONT = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /FirstChar 65 /LastChar 66 /Widths [667 667] >>";
const TWO_LINES = "BT /F1 12 Tf 72 700 Td (AAA) Tj ET\n% endstream\nBT /F1 12 Tf 72 680 Td (BBB) Tj ET";

/** 쪽 하나, 내용 스트림 5 번은 /Length 6 0 R(값 length) */
function indirectLengthDoc(content: string, length = content.length, extraObjs: Record<number, string> = {}): Uint8Array {
  return rawPdf({
    1: "<< /Type /Catalog /Pages 2 0 R >>", 2: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", 3: PAGE, 4: FONT,
    5: `<< /Length 6 0 R >>\nstream\n${content}\nendstream`, 6: String(length), ...extraObjs,
  });
}

const contentsOf = async (bytes: Uint8Array): Promise<PDFRawStream> => {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const s = pdf.context.lookup(pdf.getPage(0).node.get(PDFName.of("Contents")));
  assert.ok(s instanceof PDFRawStream);
  return s;
};

test("sameBytesAsPdfJs: 간접 /Length + 내용 안의 endstream 낱말 — pdf-lib 가 잘라 읽은 스트림은 맞지 않는다", async () => {
  const s = await contentsOf(indirectLengthDoc(TWO_LINES));
  assert.ok(s.contents.length < TWO_LINES.length - 2); // 재현이 살아 있다(설치본이 앞에서 자른다)
  assert.equal(sameBytesAsPdfJs(s), false);
  assert.equal(streamTrusted(s), false);
});

test("sameBytesAsPdfJs: 간접 /Length 가 맞으면, 또는 표본처럼 /Length 가 1·2 크면 맞는다. 3 크면 맞지 않는다", async () => {
  const plain = "BT /F1 12 Tf 72 700 Td (AAA) Tj ET";
  assert.equal(sameBytesAsPdfJs(await contentsOf(indirectLengthDoc(plain))), true);
  for (const extra of [1, 2]) assert.equal(sameBytesAsPdfJs(await contentsOf(indirectLengthDoc(plain, plain.length + extra))), true, `+${extra}`);
  assert.equal(sameBytesAsPdfJs(await contentsOf(indirectLengthDoc(plain, plain.length + 3))), false);
});

test("sameBytesAsPdfJs: 우리가 만든 스트림(/Length 없음)과 /Length 가 수가 아닌 스트림은 견줄 것이 없어 맞는 것으로 본다", async () => {
  const doc = await PDFDocument.create();
  const s = doc.context.stream(new Uint8Array(10));
  assert.equal(sameBytesAsPdfJs(s), true);
  s.dict.set(PDFName.of("Length"), PDFName.of("Ten"));
  assert.equal(sameBytesAsPdfJs(s), true);
});

test("sameBytesAsPdfJs: 암호 문서(트레일러 /Encrypt)는 AES 로 짧아지는 만큼(32 + 2)까지 받는다(간접 /Length)", async () => {
  const doc = await PDFDocument.create();
  const s = doc.context.stream(new Uint8Array(100), { Length: doc.context.register(doc.context.obj(134)) });
  assert.equal(sameBytesAsPdfJs(s), false); // 암호 없는 문서
  doc.context.trailerInfo.Encrypt = doc.context.obj({});
  assert.equal(sameBytesAsPdfJs(s), true);
  s.dict.set(PDFName.of("Length"), doc.context.register(doc.context.obj(135)));
  assert.equal(sameBytesAsPdfJs(s), false);
  s.dict.set(PDFName.of("Length"), doc.context.register(doc.context.obj(97)));
  assert.equal(sameBytesAsPdfJs(s), false); // 길어지는 쪽은 암호 문서에서도 2 까지
  // 직접 /Length 가 어긋난 암호 문서: 푼 바이트만 있어 원본의 낱말을 볼 수 없다 — 믿지 않는다
  s.dict.set(PDFName.of("Length"), doc.context.obj(200));
  assert.equal(sameBytesAsPdfJs(s), false);
});

test("열기: 닿는 스트림의 길이가 맞지 않으면 보기 전용(structure-mismatch), 닿지 않는 스트림이면 연다", async () => {
  await assert.rejects(openDocument(indirectLengthDoc(TWO_LINES)), (e: unknown) => e instanceof EngineError && e.code === "structure-mismatch" && /다른 바이트로 읽을 수 있습니다/.test(e.message));
  const plain = "BT /F1 12 Tf 72 700 Td (AAA) Tj ET";
  const orphan = `<< /Length 8 0 R >>\nstream\n${TWO_LINES}\nendstream`;
  const opened = await openDocument(indirectLengthDoc(plain, plain.length, { 7: orphan, 8: String(TWO_LINES.length) }));
  assert.equal(opened.pages.length, 1);
});

test("풀기: 길이가 맞지 않거나 Predictor 가 걸린 스트림은 decodeCapped 가 던진다(내용·폰트 스트림 모두 이 한 곳을 거친다)", async () => {
  const cut = await contentsOf(indirectLengthDoc(TWO_LINES));
  assert.throws(() => decodeCapped(cut, 1024), RangeError);
  assert.throws(() => decodeContentStream(cut), RangeError);
  const doc = await PDFDocument.create();
  const pred = doc.context.stream(deflateSync(Uint8Array.of(0, 0x42, 0x54)), { Filter: "FlateDecode", DecodeParms: { Predictor: 12, Columns: 2 } });
  assert.throws(() => decodeCapped(pred, 1024), RangeError);
  const ok = doc.context.stream(deflateSync(Uint8Array.of(0x42, 0x54)), { Filter: "FlateDecode" });
  assert.deepEqual([...decodeCapped(ok, 1024)], [0x42, 0x54]);
});

const TU = (extra: string): string => ["/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def",
  "1 begincodespacerange <00> <FF> endcodespacerange", "2 beginbfchar <41> <AC00> <42> <AC01> endbfchar", extra,
  "endcmap CMapName currentdict /CMap defineresource pop end end"].join("\n");

/** ToUnicode(7 번, /Length 8 0 R) 를 단 폰트 4 번의 글자 0x41·0x42 */
async function toUnicodeRead(tu: string): Promise<string> {
  const bytes = rawPdf({
    1: "<< /Type /Catalog /Pages 2 0 R >>", 2: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", 3: PAGE,
    4: FONT.replace(">>", "/ToUnicode 7 0 R >>"), 5: { dict: "", data: "BT /F1 12 Tf (AB) Tj ET" },
    7: `<< /Length 8 0 R >>\nstream\n${tu}\nendstream`, 8: String(tu.length),
  });
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const fontRef = (pdf.context.lookup(pdf.getPage(0).node.Resources()!.get(PDFName.of("Font")), PDFDict)).get(PDFName.of("F1"));
  const f = await createFontReader(pdf.context, nodeCMaps).read(fontRef as never);
  return [0x41, 0x42].map((code) => f.text({ code, bytes: 1 }) ?? "?").join("");
}

test("N1: 간접 /Length 인 ToUnicode 안의 endstream 낱말 — 앞부분(가각)으로 틀리게 읽지 않고 읽지 못함", async () => {
  assert.equal(await toUnicodeRead(TU("")), "가각"); // 대조
  // 재검토 5 재현: 고치기 전에는 "가각"(PDF.js 는 뒤 대응 XY)
  assert.equal(await toUnicodeRead(TU("% endstream\n2 beginbfchar <41> <0058> <42> <0059> endbfchar")), "??");
});

test("N2: ToUnicode 가 읽지 못한 객체(내용 안의 stream 낱말)면 인코딩으로 읽지 않고 읽지 못함", async () => {
  // 재검토 5 재현: 고치기 전에는 인코딩으로 "AB"(PDF.js 는 가각)
  assert.equal(await toUnicodeRead(TU("% stream")), "??");
});

/** 두 쪽이 자원 사전 하나를 나눠 쓰고, 첫 쪽 내용은 Flate + Predictor 12(행마다 Up 필터) */
async function predictorDoc(): Promise<Uint8Array> {
  const cols = 8;
  const raw = Buffer.from("BT /F1 24 Tf 72 700 Td (AAA) Tj ET\n".padEnd(40, " "), "latin1");
  const rows: number[] = [];
  for (let r = 0; r < raw.length / cols; r++) {
    rows.push(2);
    for (let i = 0; i < cols; i++) rows.push(((raw[r * cols + i] ?? 0) - (r > 0 ? (raw[(r - 1) * cols + i] ?? 0) : 0)) & 255);
  }
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const f1 = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding", FirstChar: 65, LastChar: 66, Widths: [667, 667] }));
  const f2 = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Courier", FirstChar: 65, LastChar: 66, Widths: [600, 600] }));
  const res = ctx.register(ctx.obj({ Font: { F1: f1, F2: f2 } }));
  const first = ctx.register(ctx.stream(deflateSync(Uint8Array.from(rows)), { Filter: "FlateDecode", DecodeParms: { Predictor: 12, Columns: cols } }));
  const second = ctx.register(ctx.stream(Buffer.from("BT /F2 24 Tf 72 600 Td (BBB) Tj ET", "latin1")));
  for (const s of [first, second]) {
    const p = doc.addPage([612, 792]);
    p.node.set(PDFName.of("Contents"), s);
    p.node.set(PDFName.of("Resources"), res);
  }
  return doc.save({ useObjectStreams: false });
}

test("Predictor 가 걸린 내용 스트림: 쪽 읽기가 틀린 줄을 내지 않고 고칠 수 없는 쪽, 자원 정리가 쓰는 글꼴을 빼지 않는다", async () => {
  const bytes = await predictorDoc();
  const s = createSession({ loadCMap: nodeCMaps, now: () => new Date(0) });
  let id = 0;
  const ask = async (r: Record<string, unknown>) => (await s.handle({ id: ++id, ...r } as never)).response as { ok: boolean; result?: unknown };
  assert.equal((await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer })).ok, true);
  const info = await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] });
  // 고치기 전: 줄 없음(까닭 없이 — 화면에는 AAA 가 보인다). 이제 읽지 못한 쪽으로 알린다
  assert.deepEqual(info.result, { lines: [], block: "unreadable" }, JSON.stringify(info));
  const state = createDocState({ id: "a", name: "a.pdf", byteLength: bytes.length, pageCount: 2 });
  const out = await ask({ type: "build", sourceId: "a", state: deletePages(state, [state.order[1]!]), assets: { images: {}, fonts: {} } });
  // 읽지 못한 내용이 정리 대상 사전에 닿으므로 저장 실패(build-resource-walk.ts — 무엇이 안 쓰이는지 확신할 수 없다). 고치기 전에는 저장되고
  // 첫 쪽의 /Font 가 비었다
  assert.equal(out.ok, false, JSON.stringify(out));
});

const PLAIN_TWO = "BT /F1 12 Tf 72 700 Td (AAA) Tj ET\nBT /F1 12 Tf 72 680 Td (BBB) Tj ET";

/** 쪽 하나, 내용 스트림 5 번은 직접 /Length length */
const directLengthDoc = (content: string, length: number): Uint8Array =>
  rawPdf({ 1: "<< /Type /Catalog /Pages 2 0 R >>", 2: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", 3: PAGE, 4: FONT, 5: `<< /Length ${length} >>\nstream\n${content}\nendstream` });

/** PDF.js(legacy)가 본 첫 쪽 글자 */
async function pdfjsText(bytes: Uint8Array): Promise<string> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const page = await (await task.promise).getPage(1);
    return (await page.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join("");
  } finally {
    await task.destroy();
  }
}

test("직접 /Length 가 틀렸을 뿐 두 해석기가 같은 바이트를 읽으면 편집 가능으로 연다(검토 I1 의 다섯 꼴 — 2단계와 같게)", async () => {
  assert.equal(PLAIN_TWO.length, 69);
  for (const delta of [-10, -3, 3, 10, 40]) {
    const bytes = directLengthDoc(PLAIN_TWO, 69 + delta);
    assert.equal(await pdfjsText(bytes), "AAABBB", `${delta}: PDF.js 는 endstream 을 찾아 다 읽는다`);
    const s = await contentsOf(bytes);
    assert.equal(s.contents.length, 69, `${delta}: pdf-lib 도 첫 endstream 까지`);
    assert.equal(sameBytesAsPdfJs(s), true, `${delta}`);
    const doc = await openDocument(bytes.slice());
    assert.equal(await pdfjsText(await normalizeDocument(doc)), "AAABBB", `${delta}: 정규화본(화면)도 같다`);
    const s2 = createSession({ loadCMap: nodeCMaps, now: () => new Date(0) });
    await s2.handle({ id: 1, type: "open", sourceId: "a", bytes: bytes.slice().buffer } as never);
    const info = (await s2.handle({ id: 2, type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] } as never)).response as { result?: { lines: { text: string }[]; block?: unknown } };
    assert.deepEqual(info.result?.lines.map((l) => l.text), ["AAA", "BBB"], `${delta}: 줄 층이 두 줄을 고칠 수 있게 낸다`);
  }
});

test("직접 /Length 가 틀리고 내용에 endstream 낱말이 있어도 두 해석기가 같은 곳(첫 endstream)에서 끊으면 연다", async () => {
  const bytes = directLengthDoc(TWO_LINES, 3);
  assert.equal(await pdfjsText(bytes), "AAA");
  assert.equal(sameBytesAsPdfJs(await contentsOf(bytes)), true);
  assert.equal(await pdfjsText(await normalizeDocument(await openDocument(bytes.slice()))), "AAA");
});

test("직접 /Length 가 틀리고 두 해석기의 끝 찾기가 갈리면 보기 전용 — stream 낱말(pdf-lib 만 중첩으로 셈), endsteam·endstrea+공백(PDF.js 만 끝으로 봄)", async () => {
  const cases: [string, string][] = [
    ["stream 낱말", "BT /F1 12 Tf 72 700 Td (AAA stream) Tj ET\nendstream\nBT /F1 12 Tf 72 680 Td (BBB) Tj ET"],
    ["endsteam", "BT /F1 12 Tf 72 700 Td (AAA) Tj ET\n% endsteam \nBT /F1 12 Tf 72 680 Td (BBB) Tj ET"],
    ["endstrea", "BT /F1 12 Tf 72 700 Td (AAA) Tj ET\n% endstrea\nBT /F1 12 Tf 72 680 Td (BBB) Tj ET"],
  ];
  for (const [name, content] of cases) {
    const bytes = directLengthDoc(content, 3);
    const s = await contentsOf(bytes).catch(() => null); // stream 낱말 꼴은 pdf-lib 가 객체를 읽지 못할 수도 있다(그것은 invalid-visibility.ts 가 막는다)
    if (s !== null) assert.equal(sameBytesAsPdfJs(s), false, name);
    await assert.rejects(openDocument(bytes.slice()), (e: unknown) => e instanceof EngineError && e.code === "structure-mismatch", name);
  }
});

/** 쪽 하나, 내용 스트림 5 번의 /Length 항목을 그대로(빈 글이면 /Length 없음) */
const lengthEntryDoc = (content: string, entry: string): Uint8Array =>
  rawPdf({ 1: "<< /Type /Catalog /Pages 2 0 R >>", 2: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", 3: PAGE, 4: FONT, 5: `<< ${entry} >>\nstream\n${content}\nendstream` });

const NESTED = "BT /F1 12 Tf 72 700 Td (AAA) Tj ET\n% stream\n% endstream\nBT /F1 12 Tf 72 680 Td (BBB) Tj ET";

test("직접 /Length 가 1·2바이트 다르거나 /Length 가 없거나 수가 아니어도, 끝 찾기가 갈리는 낱말이 있으면 보기 전용(재검토 R-I1 의 네 꼴)", async () => {
  for (const entry of [`/Length ${NESTED.length - 2}`, `/Length ${NESTED.length + 2}`, "", "/Length /X"]) {
    const bytes = lengthEntryDoc(NESTED, entry);
    assert.equal(await pdfjsText(bytes), "AAA", `${entry}: PDF.js 는 첫 endstream 에서 끊는다`);
    const s = await contentsOf(bytes);
    assert.equal(s.contents.length, NESTED.length, `${entry}: pdf-lib 는 중첩으로 세어 끝까지 읽는다`);
    assert.equal(sameBytesAsPdfJs(s, { parsed: true }), false, entry);
    await assert.rejects(openDocument(bytes.slice()), (e: unknown) => e instanceof EngineError && e.code === "structure-mismatch", entry);
  }
});

test("직접 /Length 가 맞거나 1·2바이트 다르고 낱말이 없으면, /Length 가 없거나 수가 아니고 낱말이 없으면 연다", async () => {
  for (const entry of [`/Length ${PLAIN_TWO.length}`, `/Length ${PLAIN_TWO.length + 1}`, `/Length ${PLAIN_TWO.length - 2}`, "", "/Length /X"]) {
    const bytes = lengthEntryDoc(PLAIN_TWO, entry);
    assert.equal(sameBytesAsPdfJs(await contentsOf(bytes), { parsed: true }), true, entry);
    assert.equal(await pdfjsText(await normalizeDocument(await openDocument(bytes.slice()))), "AAABBB", entry);
  }
  // 직접 /Length 가 맞으면 두 해석기 모두 /Length 를 쓴다 — 내용 안의 낱말과 무관하다
  assert.equal(sameBytesAsPdfJs(await contentsOf(lengthEntryDoc(NESTED, `/Length ${NESTED.length}`)), { parsed: true }), true);
});

test("부분 낱말은 뒤에 공백이 올 때만 갈린다: endstreaX 는 PDF.js 도 끝으로 보지 않아 연다(재검토 m-a)", async () => {
  const content = "BT /F1 12 Tf 72 700 Td (AAA) Tj ET\n% endstreaX\nBT /F1 12 Tf 72 680 Td (BBB) Tj ET";
  const bytes = directLengthDoc(content, 3);
  assert.equal(await pdfjsText(bytes), "AAABBB");
  assert.equal(sameBytesAsPdfJs(await contentsOf(bytes)), true);
  assert.equal(await pdfjsText(await normalizeDocument(await openDocument(bytes.slice()))), "AAABBB");
});

test("/Length 가 없는 스트림은 열기 검사(parsed)에서만 낱말을 본다 — 우리가 만든 스트림(쓸 때 /Length 를 채운다)은 늘 같은 것으로 본다", async () => {
  const doc = await PDFDocument.create();
  const s = doc.context.stream(Buffer.from("BT (stream) Tj ET", "latin1"));
  assert.equal(sameBytesAsPdfJs(s), true);
  assert.equal(sameBytesAsPdfJs(s, { parsed: true }), false);
});

test("간접 /Length 가 실제보다 1·2 짧으면 PDF.js 도 끝 찾기를 탄다 — 낱말이 있으면 보기 전용, 없으면 연다(최종 검토 I2)", async () => {
  for (const short of [1, 2]) {
    const nested = indirectLengthDoc(NESTED, NESTED.length - short);
    assert.equal(await pdfjsText(nested), "AAA", `-${short}: PDF.js 는 첫 endstream 에서 끊는다`);
    assert.equal(sameBytesAsPdfJs(await contentsOf(nested), { parsed: true }), false, `-${short}`);
    await assert.rejects(openDocument(nested.slice()), (e: unknown) => e instanceof EngineError && e.code === "structure-mismatch", `-${short}`);
    const plain = indirectLengthDoc(PLAIN_TWO, PLAIN_TWO.length - short);
    assert.equal(sameBytesAsPdfJs(await contentsOf(plain), { parsed: true }), true, `-${short} 낱말 없음`);
    assert.equal(await pdfjsText(await normalizeDocument(await openDocument(plain.slice()))), "AAABBB", `-${short} 낱말 없음`);
  }
});
