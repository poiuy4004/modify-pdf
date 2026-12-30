// 문단 요청 시험의 세션 도우미(5단계 D 과제 10): 문단 둘 + 떨어진 한 줄 문서(TWO)를 연 세션과 그 원본 모형, 문단 편집 입력 짓기.
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import { createSession } from "../session.ts";
import type { EngineRequest, EngineResponse, ParagraphEditInput } from "../protocol.ts";
import { LineShelf, type SourceLines } from "../line-shelf.ts";
import { openDocument } from "../open.ts";
import type { PageModel } from "../line-apply.ts";
import { lineDoc, nodeCMaps, simpleFont, widthsOf } from "./line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, Z: 600, " ": 600 }, 32, 126);
/** 줄 0·1 = 문단 하나("AAA BBB"/"CCC"), 줄 2·3 = 문단 하나("ABC ABC"/"AB"), 줄 4 = 떨어진 한 줄("ABC") */
export const TWO =
  "BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj ET BT /F1 10 Tf 100 600 Td (ABC ABC) Tj 0 -12 Td (AB) Tj ET BT /F1 10 Tf 300 400 Td (ABC) Tj ET";
/** 줄 1("CCC" — 기준선 688, x 100~118)을 덮는 쪽 공간 사각형 */
export const REDACT_LINE_1: readonly [number, number, number, number] = [95, 685, 130, 693];

/** image: 쪽 자원에 1×1 그림 Im0 을 단다(본문이 /Im0 Do 로 그린다) */
export async function twoBytes(body = TWO, image = false): Promise<Uint8Array> {
  const doc = await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  if (image) {
    const ctx = doc.context;
    const img = ctx.register(ctx.stream(Uint8Array.of(0), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
    doc.getPage(0).node.Resources()!.set(PDFName.of("XObject"), ctx.obj({ Im0: img }));
  }
  return doc.save({ useObjectStreams: false });
}

/** 원본 선반(computeLines 를 바로 부르는 시험용) */
export async function twoShelf(body = TWO, image = false): Promise<SourceLines> {
  return new LineShelf(nodeCMaps).of("a", await openDocument(await twoBytes(body, image)));
}

/** 문서를 연 세션: ask(요청 → 응답), 원본 모형(지문을 읽는다) */
export async function openTwo(body = TWO, image = false): Promise<{ ask: (r: Record<string, unknown>) => Promise<EngineResponse>; model: PageModel; cancel: (id: number) => void; send: (r: Record<string, unknown>) => { id: number; reply: Promise<EngineResponse> } }> {
  const bytes = await twoBytes(body, image);
  const s = createSession({ now: () => new Date(0), loadCMap: nodeCMaps, onInternalError: () => undefined });
  let id = 0;
  const send = (r: Record<string, unknown>) => { const n = ++id; return { id: n, reply: s.handle({ id: n, ...r } as EngineRequest).then((x) => x.response) }; };
  const ask = (r: Record<string, unknown>) => send(r).reply;
  assert.equal((await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer })).ok, true);
  const model = (await (await twoShelf(body, image)).page(0)).model!;
  return { ask, model, cancel: (n) => s.cancel(n), send };
}

export const okOf = <T,>(r: EngineResponse): T => {
  assert.equal(r.ok, true, JSON.stringify(r));
  return (r as unknown as { result: T }).result;
};

/** 원본 줄 numbers 의 지문을 단 문단 편집 입력 */
export const para = (model: PageModel, numbers: readonly number[], text: string): ParagraphEditInput =>
  ({ lines: [...numbers], prints: numbers.map((n) => model.lines[n]!.print), text });
