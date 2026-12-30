// 화면이 원하는 쪽의 미리보기 요청(3단계 과제 9). 훅(ui/usePreviewDemand.ts·usePreviewWiring.ts)이 부르는 순수 본문 — 돌린 쪽은 그 쪽의
// 더한 회전으로 요청하는지를 node 시험이 지킨다(과제 9 수정 2회차 m3)

import type { Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { ViewPage } from "../core/view-pages.ts";

/** 그 쪽·그 판(더한 회전 + 내용 판)의 미리보기를 요청하는 함수(app/preview-flow.ts RequestPreview 와 같은 꼴) */
export type PreviewRequest = (page: PageId, rotation: Rotation, content: string) => void;

/** 그 쪽의 지금 판을 요청한다 — 개체가 없는 쪽(content "")은 요청하지 않는다 */
export function requestPageDemand(page: ViewPage, request: PreviewRequest): void {
  if (page.content !== "") request(page.id, page.rotation, page.content);
}

const NO_OVERRIDE: ReadonlyMap<PageId, string> = new Map();

/**
 * 원하는 쪽(wanted 의 순서가 요청 순서) 가운데 지금 문서에 있는 쪽마다 requestPageDemand. override(조작 중의 중간 판 — 설계 결정 21,
 * 과제 12)가 있는 쪽은 그 판을 먼저 요청한다 — 끄는 동안 캔버스가 그 판을 보이고, 놓은 뒤에는 지금 판(목표 판)이 준비되면 중간 판을 걷는다
 */
export function requestWantedPreviews(
  pages: readonly ViewPage[],
  wanted: ReadonlySet<PageId>,
  request: PreviewRequest,
  override: ReadonlyMap<PageId, string> = NO_OVERRIDE,
): void {
  const byId = new Map(pages.map((p) => [p.id, p]));
  for (const id of wanted) {
    const p = byId.get(id);
    if (p === undefined) continue;
    const over = override.get(id);
    if (over !== undefined && over !== "" && over !== p.content) request(p.id, p.rotation, over);
    requestPageDemand(p, request);
  }
}
