// 시험 전용(4단계 C 과제 8): 새 글자 편집을 세션으로 판정해 편집 값을 만들고, 결과 파일의 새 조각·도달성을 읽는 도우미.
// line-glyph-write·page-preview 시험이 함께 쓴다. 제품 코드가 import 하지 않는다.
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import type { LineFontChoice } from "../../core/glyph-font-key.ts";
import type { LineEdit } from "../../core/line-edits.ts";
import { decodeContentStream } from "../content-balance.ts";
import { embeddedLines, registerOwned } from "./glyph-plan-docs.ts";
import { textOf } from "./line-docs.ts";
import { lineSession } from "./line-session.ts";

/**
 * 두 줄("가나다" / "나다가", sans-400 부분 집합)짜리 쪽. indirect 면 쪽 /Resources 와 그 /Font 를 간접 객체로, pages 가 2 면 같은 /Resources(간접)를
 * 함께 쓰는 둘째 쪽을 붙인다. catalog 는 저장 전에 문서를 고친다
 */
export async function ganaBytes(opts: { pages?: 1 | 2; indirect?: boolean; catalog?: (doc: PDFDocument) => void } = {}): Promise<Uint8Array> {
  const doc = await embeddedLines(["sans-400"], (show) => `BT 50 700 Td ${show("sans-400", "가나다")} 0 -40 Td ${show("sans-400", "나다가")} ET`);
  const ctx = doc.context;
  const first = doc.getPage(0).node;
  if (opts.indirect === true || opts.pages === 2) {
    const raw = first.get(PDFName.of("Resources"))!;
    const ref = raw instanceof PDFRef ? raw : ctx.register(raw);
    first.set(PDFName.of("Resources"), ref);
    const res = ctx.lookup(ref, PDFDict);
    const font = res.get(PDFName.of("Font"))!;
    if (!(font instanceof PDFRef)) res.set(PDFName.of("Font"), ctx.register(font));
  }
  if (opts.pages === 2) {
    const ref = first.get(PDFName.of("Resources"))!;
    const second = doc.addPage([612, 792]).node;
    second.set(PDFName.of("Resources"), ref);
    second.set(PDFName.of("Contents"), ctx.register(ctx.stream(textOf(readContents(ctx, first)))));
  }
  opts.catalog?.(doc);
  return doc.save({ useObjectStreams: false });
}

function readContents(ctx: PDFContext, leaf: PDFDict): Uint8Array {
  return decodeContentStream(ctx.lookup(leaf.get(PDFName.of("Contents"))) as PDFStream);
}

/** 세션(원본 "a") + 글꼴 선택을 싣는 판정. others 의 font 도 싣는다(line-session.ts 의 edit 는 싣지 않는다) */
export async function glyphSession(bytes: Uint8Array, password?: string) {
  await registerOwned("sans-400");
  const t = await lineSession(bytes, {}, password);
  const judge = async (index: number, line: number, text: string, font?: LineFontChoice, others: readonly LineEdit[] = []): Promise<LineEdit> => {
    const info = (await t.ask({ type: "line-info", sourceId: "a", index, rotation: 0, edits: [] })) as unknown as { result: { lines: { print: string }[] } };
    const print = info.result.lines[line]!.print;
    const f = font === undefined ? {} : { font };
    const rest = others.map((o) => ({ line: o.line, print: o.print, text: o.text, ...(o.font === undefined ? {} : { font: o.font }) }));
    const j = (await t.ask({ type: "line-judge", sourceId: "a", index, edit: { line, print, text, ...f }, others: rest })) as unknown as { result: { ok: boolean; verdict: LineEdit["verdict"] } };
    assert.equal(j.result.ok, true, JSON.stringify(j));
    return { line, print, text, verdict: j.result.verdict, ...f };
  };
  return { ...t, judge };
}

/** 결과 문서 쪽 i 의 /Font 하위 사전(상속은 보지 않는다 — 시험 문서는 쪽에 둔다) */
export function pageFonts(doc: PDFDocument, i: number): PDFDict {
  return doc.getPage(i).node.Resources()!.lookup(PDFName.of("Font"), PDFDict);
}

// 트레일러에서 닿지 않는 객체 걷기는 pdf-reach.ts 한 곳(과제 14 — 검증 스크립트 line-checks-erase.mjs 와 함께 쓴다)
export { unreachedObjects } from "./pdf-reach.ts";

/** Type0 사전의 ToUnicode 를 푼 글 */
export function toUnicodeText(ctx: PDFContext, type0: PDFDict): string {
  return textOf(decodeContentStream(type0.lookup(PDFName.of("ToUnicode"), PDFStream)));
}
