// 화면용 정규화본(과제 2b). 저장(build.ts buildDocument)과 같은 읽기(reopenForRewrite)·같은 다시 짜기(rewritePipeline — 쪽 트리를
// 한 층으로, 상속 속성 내려 적기, 지운 쪽 없음, 닿지 않는 객체 버리기)·같은 쓰기(saveRewrite)를 지나므로, 화면(PDF.js)이 정규화본에서
// 보는 문서는 저장 결과가 담을 문서와 같다 — PDF.js 와 pdf-lib 가 꾸민 원본을 다르게 읽더라도 "보이는 것이 곧 저장되는 것"(전체 설계 3.4).
// 암호가 없거나 편집 제한만 걸린 문서는 아무것도 고치지 않은 저장(forceRewrite)과 now 가 같으면 바이트까지 같다.
import { createDocState } from "../core/doc-state.ts";
import { rewritePipeline } from "./build.ts";
import type { OpenedDocument } from "./open.ts";
import { saveRewrite } from "./rewrite-io.ts";

export { reopenForRewrite, saveRewrite } from "./rewrite-io.ts";

const NORMALIZE_ID = "normalize";

/**
 * 정규화본: 원본을 엔진이 읽어 원본 그대로의 상태로 다시 짜고 암호 없이 전체 다시 쓴 바이트. 화면 표시 전용이고 메모리에만 있다
 * (내려받기에 쓰지 않는다). 암호 문서도 풀어 읽은 채 encrypt() 를 부르지 않고 쓴다 — 풀어 연 문서의 트레일러 /Encrypt 는 pdf-lib 가 지운다.
 * now: /Info 가 있을 때 적는 /ModDate(저장과 같은 규칙). 기본은 지금.
 */
export async function normalizeDocument(doc: OpenedDocument, opts?: { now?: Date }): Promise<Uint8Array> {
  const state = createDocState({ id: NORMALIZE_ID, name: "", byteLength: doc.original.length, pageCount: doc.pages.length });
  const { pdf } = await rewritePipeline(new Map([[NORMALIZE_ID, doc]]), state, opts?.now ?? new Date());
  return saveRewrite(pdf);
}
