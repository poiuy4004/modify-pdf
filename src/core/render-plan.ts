// 무엇을 그리고, 무엇을 취소하고, 무엇을 놓을지 정한다. 캔버스·PDF.js 에 기대지 않는 순수 함수.
// 실제 그리기·취소·캔버스 해제는 viewer/page-renderer.ts 가 이 결정을 따라 한다.

import type { Rotation } from "./coords.ts";
import type { PageId } from "./doc-state.ts";

/** 쪽 하나의 그리기 상태. key 는 그 그리기의 배율·회전 묶음(renderKey) */
export interface SlotState { kind: "rendering" | "done" | "failed"; key: string }

export interface RenderPlan {
  /** 새로 그릴 쪽. 보이는 쪽이 먼저다 */
  start: PageId[];
  /** 진행 중인 그리기를 취소할 쪽 */
  cancel: PageId[];
  /** 캔버스·상태를 버릴 쪽(범위 밖, 또는 회전이 바뀌어 옛 그림을 쓸 수 없는 쪽) */
  release: PageId[];
}

/**
 * 같은 키면 같은 그림이다: 배율(scale)·요청한 출력 배율(devicePixelRatio)·그리는 회전(ViewPage.drawRotation)·내용 판이 같다.
 * 화소 상한으로 낮추기 전의 dpr 을 쓴다 — 낮춘 값은 쪽 크기·scale·dpr 로 정해지므로(canvasSizeFor) 같은 값이면 같은 결과다.
 * 쪽 주소(PageId)는 순서와 무관하므로 순서만 바뀐 쪽은 키도 그대로다(다시 그리지 않는다, 설계 결정 5).
 */
export function renderKey(scale: number, dpr: number, rotation: Rotation, content: string): string {
  return `${scale}@${dpr}@${rotation}@${content}`;
}

/**
 * 두 그림 키의 회전이 같은가(renderKey 의 세 번째 칸). 회전이 다르면 옛 그림은 종횡비가 달라 늘려 보일 수 없다.
 * 3단계(과제 9): 네 번째 칸은 내용 판(그 그림이 보이는 미리보기의 contentKey, 개체 없는 쪽 "") — 내용 판만 바뀐 쪽은 회전이 같으므로
 * 놓지 않고 옛 그림을 보이며 새로 그린다(설계 결정 16). 내용 판은 [0-9a-z._] 라 "@" 가 없다
 */
export function sameRotation(a: string, b: string): boolean {
  return a.split("@")[2] === b.split("@")[2];
}

/**
 * @param wanted 그려 둘 쪽(보이는 쪽과 앞뒤)
 * @param visible 화면에 보이는 쪽. 이 쪽들을 먼저 그린다
 * @param keyOf 그 쪽을 지금 그릴 때의 키
 * 규칙: 같은 쪽·같은 키는 다시 그리지 않는다(실패도 — 다시 시도는 사용자가 누른다).
 * 배율·내용 판만 바뀐 그린 쪽은 놓지 않고 새로 그린다(새 그림이 올 때까지 옛 그림을 늘려 보인다). 회전이 바뀐 쪽은 바로 놓는다
 * (설계 결정 6 — 스켈레톤으로 돌아간다). cancel·release 는 slots 를 넘겨받은 순서다.
 */
export function planRenders(
  wanted: readonly PageId[],
  visible: readonly PageId[],
  slots: ReadonlyMap<PageId, SlotState>,
  keyOf: (id: PageId) => string,
): RenderPlan {
  const want = new Set(wanted);
  const cancel: PageId[] = [];
  const release: PageId[] = [];
  for (const [id, slot] of slots) {
    const key = want.has(id) ? keyOf(id) : null;
    const drop = key === null || !sameRotation(slot.key, key);
    if (slot.kind === "rendering" && slot.key !== key) cancel.push(id);
    if (drop) release.push(id);
  }
  const needs = wanted.filter((id) => slots.get(id)?.key !== keyOf(id));
  const seen = new Set(visible);
  const start = [...needs.filter((id) => seen.has(id)), ...needs.filter((id) => !seen.has(id))];
  return { start, cancel, release };
}
