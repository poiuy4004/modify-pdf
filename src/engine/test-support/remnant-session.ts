// 엔진 시험 전용(5단계 B3 과제 9): 남은 곳 찾기를 계획 요청(redact-plan)으로 돌리는 세션 도우미. 제품 코드가 import 하지 않는다.
// remnantDoc 의 줄은 x 100 에서 시작해 y 700, 670 …(글자 폭 10pt, 세로 판정 [695, 720]) — 첫 줄 "KIM 7731" 의 글자는 x 100~180.
import assert from "node:assert/strict";
import { PDFArray, PDFName, PDFString, type PDFDocument } from "@cantoo/pdf-lib";
import type { Box } from "../../core/coords.ts";
import { createDocState, type DocState, type PageId } from "../../core/doc-state.ts";
import type { RedactPlanResult } from "../../core/redact-report.ts";
import { addRedaction } from "../../core/redactions.ts";
import type { EngineRequest, EngineResponse, RedactPlanProgress } from "../protocol.ts";
import { DOC_SOURCE_DEPS } from "../remnant-source-deps.ts";
import { createSession } from "../session.ts";
import { yieldOnce } from "../yield-once.ts";
import { NODE_DECODER_ENV } from "./decoder-env.ts";
import { nodeCMaps } from "./line-docs.ts";

/** 첫 줄 "KIM 7731" 의 글자(x 100~180)를 덮는 영역(쪽 공간) */
export const AREA_KIM_7731: Box = [101, 690, 179, 725];

const EMPTY = { images: {}, fonts: {} };

/** 쪽 i 에 /Contents 가 texts 인 글 주석(Text)들을 더한다 */
export function addNotes(doc: PDFDocument, i: number, texts: readonly string[]): void {
  const c = doc.context;
  const page = doc.getPage(i);
  const refs = texts.map((t) => c.register(c.obj({ Type: "Annot", Subtype: "Text", Rect: [10, 10, 30, 30], P: page.ref, Contents: PDFString.of(t) })));
  page.node.set(PDFName.of("Annots"), c.obj(refs));
}

/** 쪽 i 에 FileAttachment 주석 하나를 더한다(이미 /Annots 가 있으면 뒤에 붙인다) */
export function addFileAnnot(doc: PDFDocument, i: number): void {
  const c = doc.context;
  const page = doc.getPage(i);
  const fs = c.obj({ Type: "Filespec", F: PDFString.of("a.txt"), EF: { F: c.register(c.stream(new Uint8Array([1, 2, 3]), { Type: "EmbeddedFile" })) } });
  const annot = c.register(c.obj({ Type: "Annot", Subtype: "FileAttachment", Rect: [0, 0, 10, 10], P: page.ref, FS: fs }));
  const old = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  if (old === undefined) page.node.set(PDFName.of("Annots"), c.obj([annot]));
  else old.push(annot);
}

/** 쪽마다(pages) 같은 회색 그림 Im0 하나를 at(사용자 공간 상자)에 그린다 — 나눠 쓰는 그림 스트림(D11 같은 그림의 다른 그리기) */
export function addImageDraws(doc: PDFDocument, pages: readonly number[], at: Box): void {
  const c = doc.context;
  const im = c.register(c.stream(new Uint8Array(4).fill(200), { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  const draw = `q ${at[2] - at[0]} 0 0 ${at[3] - at[1]} ${at[0]} ${at[1]} cm /Im0 Do Q`;
  for (const i of pages) {
    const node = doc.getPage(i).node;
    node.Resources()!.set(PDFName.of("XObject"), c.obj({ Im0: im }));
    node.lookup(PDFName.of("Contents"), PDFArray).push(c.register(c.stream(draw)));
  }
}

/** 문서를 연 세션(원본 "a")과 계획 요청 보내기. send 는 요청 번호를 함께 준다(진행 묻기·그만두기) */
export async function remnantSession(doc: PDFDocument) {
  const bytes = await doc.save({ useObjectStreams: false });
  const s = createSession({ loadCMap: nodeCMaps, now: () => new Date(0), decoders: NODE_DECODER_ENV });
  let id = 0;
  const send = (r: Record<string, unknown>): { id: number; reply: Promise<EngineResponse> } => {
    const n = ++id;
    return { id: n, reply: s.handle({ id: n, ...r } as EngineRequest).then((x) => x.response) };
  };
  const ask = (r: Record<string, unknown>) => send(r).reply;
  assert.equal((await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer })).ok, true);
  const state: DocState = createDocState({ id: "a", name: "a.pdf", byteLength: bytes.length, pageCount: doc.getPageCount() });
  const plan = (st: DocState, candidates: unknown) => send({ type: "redact-plan", sourceId: "a", state: st, candidates, assets: EMPTY });
  return { s, send, ask, state, plan };
}

/** 영역 하나를 후보로 더한 상태와 후보 */
export function withCandidate(state: DocState, page: PageId, rect: Box): { state: DocState; candidates: Record<PageId, number[]> } {
  const added = addRedaction(state, page, rect);
  assert.ok(added !== null, "영역을 더하지 못했다");
  return { state: added.state, candidates: { [page]: [added.id] } };
}

/** 계획 응답의 결과 */
export function planOf(r: EngineResponse): RedactPlanResult {
  assert.equal(r.ok, true, JSON.stringify(r));
  return (r as unknown as { result: RedactPlanResult }).result;
}

/** 계획이 끝날 때까지(또는 next 가 stopAt 에 닿을 때까지) 진행을 묻는다 — 양보마다 한 번 */
export async function pollPlan(ask: (r: Record<string, unknown>) => Promise<EngineResponse>, job: { id: number; reply: Promise<EngineResponse> }, stopAt?: number) {
  const seen: RedactPlanProgress[] = [];
  let done = false;
  void job.reply.then(() => (done = true));
  while (!done) {
    const p = (await ask({ type: "redact-plan-progress", job: job.id })) as unknown as { result: RedactPlanProgress };
    if (!done) seen.push(p.result);
    if (stopAt !== undefined && p.result.next >= stopAt) break;
    await yieldOnce();
  }
  return seen;
}

/** 출처 걸음(searchDocSources)이 몇 번 도는지 센다 — 계획 요청과 지우기 걸이가 같은 자리(DOC_SOURCE_DEPS)로 부른다. 끝나면 되돌린다 */
export async function countSourceWalks<T>(run: () => Promise<T>): Promise<{ value: T; walks: number }> {
  const real = DOC_SOURCE_DEPS.searchDocSources;
  let walks = 0;
  DOC_SOURCE_DEPS.searchDocSources = (...args) => (walks++, real(...args));
  try {
    return { value: await run(), walks };
  } finally {
    DOC_SOURCE_DEPS.searchDocSources = real;
  }
}
