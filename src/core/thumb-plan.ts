// 썸네일 그리기 순서와 버리기 결정. 캔버스·PDF.js 에 기대지 않는 순수 함수(viewer/thumbnail-renderer 가 따른다).
// 우선순위: PDF.js 워커는 하나라 썸네일이 문서 영역의 큰 쪽 그리기를 밀어내면 안 된다. 그래서
//  - 문서 영역의 그리기가 대기·진행 중이면(docIdle 거짓) 새 썸네일을 시작하지 않는다(조용해지면 다시 계획한다).
//  - 썸네일은 한 번에 하나씩 차례로 그린다.
// 그린 썸네일은 화면 밖으로 나가도 유지하고, 개수(THUMB_KEEP_LIMIT)나 화소 합(THUMB_PIXEL_BUDGET) 가운데 하나라도 넘으면
// 보이는 곳에서 먼 것부터 버린다. 거리는 목록 순번으로 잰다(2단계에서 순서를 바꿔도 "화면에서 먼 것"이 맞게).
// 2단계: 쪽 주소는 PageId(편집해도 따라가는 쪽 번호). 회전이 바뀐 그린 썸네일은 옛 그림을 바로 버린다(discard).
import type { PageId } from "./doc-state.ts";
import { sameRotation, type SlotState } from "./render-plan.ts";

/** 그린 썸네일(캔버스)을 유지하는 최대 개수 */
export const THUMB_KEEP_LIMIT = 300;

/**
 * 그린 썸네일 캔버스의 화소 합 상한. RGBA 4바이트로 약 64MB. A4 썸네일(132×187)이 dpr 1 에서 약 2.5만 화소라
 * 300개(약 740만)는 개수 한도가 먼저 걸리고, dpr 2(264×374, 약 9.9만)에서는 약 160개에서 이 예산이 먼저 걸린다.
 * 개수만 세면 dpr 에 따라 메모리가 4배로 뛰고, 아주 긴 쪽과 A4 쪽을 같은 하나로 센다.
 */
export const THUMB_PIXEL_BUDGET = 16_000_000;

export interface ThumbPlanInput {
  /** 보이는(여유 포함) 썸네일. 앞에 있을수록 먼저 그린다 */
  wanted: readonly PageId[];
  slots: ReadonlyMap<PageId, SlotState>;
  /** 그 쪽을 지금 그릴 때의 키(renderKey). null 이면 그리지 않는다(크기를 아직 모르거나 쓸 수 없는 쪽) */
  keyOf: (id: PageId) => string | null;
  /** 문서 영역에 대기·진행 중인 그리기가 없다 */
  docIdle: boolean;
  /** 버릴 때의 거리 기준(목록 순번·화소 수) — EvictInput */
  evict: Omit<EvictInput, "protect">;
}

export interface ThumbPlan {
  /** 새로 시작할 썸네일(없으면 null) */
  start: PageId | null;
  /** 진행 중인 그리기를 취소할 쪽: 보이지 않게 됐거나 키가 바뀌었다 */
  cancel: PageId[];
  /** 회전이 바뀌어 옛 그림(또는 실패 표시)을 바로 버릴 쪽. 늘려 보이지 않고 스켈레톤으로 돌아간다 */
  discard: PageId[];
  /** 그린 캔버스를 버릴 쪽(한도) */
  evict: PageId[];
}

export function planThumbnails({ wanted, slots, keyOf, docIdle, evict }: ThumbPlanInput): ThumbPlan {
  const want = new Set(wanted);
  const cancel: PageId[] = [];
  const discard: PageId[] = [];
  const kept: PageId[] = [];
  let busy = false;
  // 넘겨받은 순서대로 본다(쪽 주소의 글자 순서에 기대지 않는다)
  for (const [id, slot] of slots) {
    const key = keyOf(id);
    if (slot.kind === "rendering") {
      if (!want.has(id) || key !== slot.key) cancel.push(id);
      else busy = true;
    } else if (key !== null && !sameRotation(slot.key, key)) discard.push(id);
    else if (slot.kind === "done") kept.push(id);
  }
  let start: PageId | null = null;
  if (docIdle && !busy) {
    start = wanted.find((id) => {
      const key = keyOf(id);
      return key !== null && slots.get(id)?.key !== key;
    }) ?? null;
  }
  return { start, cancel, discard, evict: pagesToEvict(kept, { ...evict, protect: want }) };
}

export interface EvictInput {
  /** 버리지 않을 쪽(보이는 것) */
  protect: ReadonlySet<PageId>;
  /** 패널에서 보이는 곳의 가운데 순번 */
  center: number;
  /** 쪽의 목록 순번 */
  positionOf: (id: PageId) => number;
  /** 그 쪽 캔버스의 화소 수(폭×높이) */
  pixelsOf: (id: PageId) => number;
  limit?: number;
  pixelBudget?: number;
}

/**
 * 버릴 쪽: 개수가 limit 이하이고 화소 합이 pixelBudget 이하가 될 때까지, protect 밖에서 center 와 (목록 순번으로) 먼 것부터,
 * 거리가 같으면 뒤쪽 먼저. 보호할 것이 많아 그 아래로 못 내려가면 보호하지 않는 것만 모두 버린다.
 */
export function pagesToEvict(kept: readonly PageId[], input: EvictInput): PageId[] {
  const { protect, center, positionOf, pixelsOf, limit = THUMB_KEEP_LIMIT, pixelBudget = THUMB_PIXEL_BUDGET } = input;
  let count = kept.length;
  let pixels = kept.reduce((sum, p) => sum + pixelsOf(p), 0);
  const over = () => count > Math.max(0, limit) || pixels > pixelBudget;
  if (!over()) return [];
  const candidates = kept.filter((p) => !protect.has(p)).map((p) => ({ p, pos: positionOf(p) }));
  candidates.sort((a, b) => Math.abs(b.pos - center) - Math.abs(a.pos - center) || b.pos - a.pos);
  const out: PageId[] = [];
  for (const { p } of candidates) {
    if (!over()) break;
    out.push(p);
    count--;
    pixels -= pixelsOf(p);
  }
  return out;
}
