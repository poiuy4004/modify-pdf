// 엔진 시험 전용(5단계 A 과제 4): 세션을 열고 그림 목록(image-draws)에서 지문을 받아 그림 편집 값을 만들고 저장·미리보기를 부르는 도우미.
// build-images·page-preview 시험이 함께 쓴다. 제품 코드가 import 하지 않는다.
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { DocState, PageId } from "../../core/doc-state.ts";
import type { ImageDrawInfo, ImageDrawList } from "../../core/image-draw-info.ts";
import type { ImageEdit } from "../../core/image-edits.ts";
import { screenPreviewState } from "../../core/preview-state.ts";
import { pageResources } from "../build-resource-graph.ts";
import type { ImagePayload } from "../draw-images.ts";
import { listImageDraws } from "../image-draws.ts";
import { readPageContent } from "../page-content.ts";
import type { EngineResponse } from "../protocol.ts";
import { lineSession } from "./line-session.ts";

export type ImageAssets = Readonly<Record<string, ImagePayload>>;

/** 문서 바이트로 세션을 열고(원본 번호 "a") 그림 편집 값 만들기·저장·미리보기를 준다 */
export async function imageSession(bytes: Uint8Array, password?: string, opts: Parameters<typeof lineSession>[1] = {}) {
  const t = await lineSession(bytes, opts, password);
  const draws = async (index: number, sourceId = "a"): Promise<ImageDrawList> => {
    const r = await t.ask({ type: "image-draws", sourceId, index });
    assert.equal(r.ok, true, JSON.stringify(r));
    return (r as unknown as { result: ImageDrawList }).result;
  };
  /** 그 쪽 draw 번째 그리기의 편집(지문은 목록에서) */
  const editOf = async (index: number, draw: number, rest: Omit<ImageEdit, "draw" | "print">, sourceId = "a"): Promise<ImageEdit> => {
    const info = (await draws(index, sourceId)).draws[draw];
    assert.ok(info !== undefined, `그리기 ${draw} 가 목록에 없다`);
    return { draw, print: info.print, ...rest };
  };
  const build = (state: DocState, images: ImageAssets = {}) => t.ask({ type: "build", sourceId: "a", state, assets: { images, fonts: {} } });
  const preview = (state: DocState, page: PageId, images: ImageAssets = {}) =>
    t.ask({ type: "preview", sourceId: "a", state: screenPreviewState(state, page), assets: { images, fonts: {} } });
  return { ...t, draws, editOf, build, preview };
}

/** 응답이 성공이면 결과 바이트(build·preview 모두 result.bytes) */
export function bytesOf(r: EngineResponse): Uint8Array {
  assert.equal(r.ok, true, JSON.stringify(r));
  return new Uint8Array((r as unknown as { result: { bytes: ArrayBuffer } }).result.bytes);
}

/** 결과 PDF 의 i 번째 쪽을 다시 읽은 그림 그리기 목록 */
export async function drawsIn(bytes: Uint8Array, i: number, password?: string): Promise<ImageDrawInfo[]> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, ...(password === undefined ? {} : { password }) });
  const leaf = pdf.getPage(i).node;
  const listed = listImageDraws(pdf.context, readPageContent(pdf.context, leaf)!.bytes, pageResources(pdf.context, leaf));
  assert.notEqual(listed, "too-many");
  return listed as ImageDrawInfo[];
}

/** 두 행렬이 성분마다 eps 안 */
export function near(actual: readonly number[], expected: readonly number[], eps = 1e-6): void {
  assert.equal(actual.length, expected.length);
  actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]!) <= eps, `성분 ${i}: ${v} ≠ ${expected[i]} (${JSON.stringify(actual)} vs ${JSON.stringify(expected)})`));
}
