// 엔진 시험 전용(4단계 A 과제 10): 세션을 열고 화면의 두 걸음(줄 정보 → 판정)으로 글 편집 값을 만들어 저장·미리보기를 부르는 도우미.
// text-edit-write·page-preview·build-notices 시험이 함께 쓴다. 제품 코드가 import 하지 않는다.
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { createDocState, type DocState, type PageId } from "../../core/doc-state.ts";
import type { LineEdit } from "../../core/line-edits.ts";
import type { LineFormat } from "../../core/line-format.ts";
import { screenPreviewState } from "../../core/preview-state.ts";
import { readPageContent } from "../page-content.ts";
import type { BuildDetail } from "../build-notices.ts";
import type { EngineRequest, EngineResponse } from "../protocol.ts";
import { createSession, type SessionOptions } from "../session.ts";
import { nodeCMaps, textOf } from "./line-docs.ts";

const EMPTY = { images: {}, fonts: {} };

export interface BuiltOut {
  readonly bytes: ArrayBuffer;
  readonly identity: boolean;
  readonly notices: string[];
  readonly detail: BuildDetail;
}

/** 문서 바이트로 세션을 열고(원본 번호 "a") 편집 값 만들기·저장·미리보기를 준다 */
export async function lineSession(bytes: Uint8Array, opts: Omit<SessionOptions, "loadCMap" | "lines" | "now"> = {}, password?: string) {
  const s = createSession({ ...opts, loadCMap: nodeCMaps, now: () => new Date(0) });
  let id = 0;
  const ask = async (r: Record<string, unknown>): Promise<EngineResponse> => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  const opened = await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer, ...(password === undefined ? {} : { password }) });
  assert.equal(opened.ok, true, JSON.stringify(opened));
  const pageCount = (opened as unknown as { result: { pages: unknown[] } }).result.pages.length; // 암호 문서도 열린 결과로 센다
  const state = createDocState({ id: "a", name: "a.pdf", byteLength: bytes.length, pageCount });
  /**
   * 판정을 받아 편집 값을 만든다(화면의 두 걸음과 같다). format(4단계 B)은 있을 때만 싣는다 — `format: undefined` 키는 엔진이 MALFORMED 로 본다.
   * others: 같은 쪽의 다른 편집(판정의 others 로 — 상태에 함께 넣을 편집)
   */
  const edit = async (index: number, line: number, text: string, format?: LineFormat, others: readonly LineEdit[] = []): Promise<LineEdit> => {
    const info = (await ask({ type: "line-info", sourceId: "a", index, rotation: 0, edits: [] })) as unknown as { result: { lines: { print: string }[] } };
    const print = info.result.lines[line]!.print;
    const fmt = format === undefined ? {} : { format };
    const rest = others.map((o) => ({ line: o.line, print: o.print, text: o.text, ...(o.format === undefined ? {} : { format: o.format }) }));
    const j = (await ask({ type: "line-judge", sourceId: "a", index, edit: { line, print, text, ...fmt }, others: rest })) as unknown as { result: { ok: boolean; verdict: LineEdit["verdict"]; text?: string } };
    assert.equal(j.result.ok, true, JSON.stringify(j));
    return { line, print, text: j.result.text ?? text, verdict: j.result.verdict, ...fmt }; // 남는 글(text)이 있으면 그것을 편집 값으로(보강 4 약속)
  };
  const build = (st: DocState) => ask({ type: "build", sourceId: "a", state: st, assets: EMPTY });
  const preview = (st: DocState, page: PageId) => ask({ type: "preview", sourceId: "a", state: screenPreviewState(st, page), assets: EMPTY });
  return { ask, state, edit, build, preview };
}

/** 결과 PDF 의 i 번째 쪽 내용(풀어 이은 글) */
export async function contentOf(bytes: ArrayBuffer | Uint8Array, i: number): Promise<string> {
  const pdf = await PDFDocument.load(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), { updateMetadata: false });
  return textOf(readPageContent(pdf.context, pdf.getPage(i).node)!.bytes);
}

/** 저장 응답이 성공인지 보고 결과를 준다 */
export function built(r: EngineResponse): BuiltOut {
  assert.equal(r.ok, true, JSON.stringify(r));
  return (r as unknown as { result: BuiltOut }).result;
}
