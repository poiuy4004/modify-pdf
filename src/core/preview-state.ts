// 쪽 미리보기(3단계 계획 설계 결정 9)에 보내는 한 쪽짜리 상태. 쪽의 더한 회전을 그대로 둔다(덧붙임 A6 — 계획 결정 9 의 "0 으로 둔다"를
// 바꿈): 저장 경로의 굳히기는 결과 쪽이 돌아 있으면 NoRotate 위젯을 그리지 않으므로(build-flatten.ts) 회전을 지우면 저장과 갈린다
// (과제 6 검토 I3). 그래서 미리보기 PDF 의 쪽 /Rotate 는 저장 결과와 같고, 화면은 미리보기를 그 PDF 자체의 회전으로 그린다.

import type { DocState, PageId } from "./doc-state.ts";
import { removeObjects } from "./object-ops.ts";
import { subsetState } from "./page-ops.ts";
import { previewScrubs } from "./scrubs.ts";

/**
 * 한 쪽짜리 미리보기 상태: subsetState(state, [page]) — 그 쪽(더한 회전 그대로)과 그 쪽의 개체, 바탕(base)·그 쪽의 원본만 sources 에 남는다.
 * 지우기는 그 쪽을 건드릴 때만 scope "preview" 로 싣는다(5단계 B3 D25 ④ — 아니면 NO_SCRUBS 라 B2 와 같은 호출)
 */
export function previewState(state: DocState, page: PageId): DocState {
  if (!state.order.includes(page)) throw new RangeError(`상태에 없는 쪽입니다: ${page}`);
  const one = subsetState(state, [page]);
  const scrubs = previewScrubs(state, page);
  return one.scrubs === scrubs ? one : { ...one, scrubs };
}

/**
 * 화면용 미리보기 상태(3단계 과제 16 — 덧붙임 A7 판정): previewState 에서 그 쪽의 메모를 뺀다. 메모 아이콘은 /F NoRotate 라 규격 뷰어는
 * 돌린 쪽에서도 /Rect 왼위에 똑바로 세우지만 PDF.js 는 쪽과 함께 돌려 다른 자리에 그린다(poppler 실측 — 회전 90 에서 겹침 0%). 그래서 화면은
 * 메모를 캔버스에 맡기지 않고 개체 층의 덧그리기가 규격 뷰어 자리에 똑바로 그린다 — 캔버스에도 그리면 두 번 보인다. 저장(엔진 굳히기)은
 * 이 함수를 쓰지 않는다. 미리보기 열쇠(contentKey)에도 메모가 들지 않는다(과제 16 수정 1회차) — 메모만 바꾸면 새 판을 요청하지 않는다
 */
export function screenPreviewState(state: DocState, page: PageId): DocState {
  const one = previewState(state, page);
  const notes = (one.layers[page] ?? []).filter((id) => one.objects[id]?.kind === "note");
  return notes.length === 0 ? one : removeObjects(one, notes);
}
