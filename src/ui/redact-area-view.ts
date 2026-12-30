// 영역 층(RedactLayer)과 「이 쪽의 가리기」 목록(RedactList)이 함께 쓰는 영역 하나의 보일 값(5단계 B1 과제 11b — 계획 D20·D21·D22·D26).
//  - 상태: 적용 전 / 적용됨 / 막힘. 막힘 까닭은 적용 전 영역이면 마지막 계산의 앱 기억(redactUi.blocked — D20), 적용된 영역이면 그 쪽 미리보기의
//    redact-blocked 오류(redactFaults — D17). 문구는 redact-text.ts 한 곳.
//  - 번호 n 은 그 쪽의 영역 차례(1부터 — 그린 차례).
import { useCallback, useSyncExternalStore } from "react";
import { blockReasonText, REDACT_AREA_TEXT, redactAreaLabel } from "../app/redact-text.ts";
import type { PageId } from "../core/doc-state.ts";
import type { RedactBlockReason } from "../core/redact-report.ts";
import type { Redaction } from "../core/redactions.ts";
import type { ObjectHost } from "./object-host.ts";
import { redactFaults } from "./redact-bridge.ts";

export interface AreaView {
  readonly area: Redaction;
  /** 그 쪽의 차례(1부터) */
  readonly n: number;
  /** 막힌 까닭(없으면 null) */
  readonly reason: RedactBlockReason | null;
  /** "적용 전"·"적용됨"·"막힘"·"적용됨 — 막힘" */
  readonly status: string;
  /** 요소·줄의 이름 "가리기 영역 n — 상태" */
  readonly label: string;
  /** 까닭 문구(없으면 null) */
  readonly reasonText: string | null;
}

const NO_BLOCKED: Readonly<Record<number, RedactBlockReason>> = Object.freeze({});

/** 영역들의 보일 값 */
export function areaViews(areas: readonly Redaction[], pendingBlocked: Readonly<Record<number, RedactBlockReason>>, faults: ReadonlyMap<number, RedactBlockReason>): AreaView[] {
  return areas.map((area, i) => {
    const reason = area.applied ? (faults.get(area.id) ?? null) : (Object.hasOwn(pendingBlocked, area.id) ? pendingBlocked[area.id]! : null);
    const status = area.applied ? (reason === null ? REDACT_AREA_TEXT.applied : `${REDACT_AREA_TEXT.applied} — ${REDACT_AREA_TEXT.blocked}`)
      : reason === null ? REDACT_AREA_TEXT.pending : REDACT_AREA_TEXT.blocked;
    return { area, n: i + 1, reason, status, label: redactAreaLabel(i + 1, status), reasonText: reason === null ? null : blockReasonText(reason) };
  });
}

/** 그 쪽의 적용 전 영역 막힘 기억(앱 기억 — 바뀌지 않으면 같은 객체) */
function usePendingBlocked(host: Pick<ObjectHost, "store">, page: PageId): Readonly<Record<number, RedactBlockReason>> {
  const get = useCallback(() => {
    const blocked = host.store.getState().redactUi.blocked;
    return Object.hasOwn(blocked, page) ? blocked[page]! : NO_BLOCKED;
  }, [host, page]);
  return useSyncExternalStore(host.store.subscribe, get);
}

/** 그 쪽 영역들의 보일 값(앱 기억·미리보기 막힘을 구독) */
export function useAreaViews(host: Pick<ObjectHost, "store">, page: PageId, areas: readonly Redaction[]): AreaView[] {
  const pending = usePendingBlocked(host, page);
  const faults = useSyncExternalStore(redactFaults.subscribe, () => redactFaults.get(page));
  return areaViews(areas, pending, faults);
}

/** 영역 하나를 지운 뒤 포커스를 옮길 이웃: 그 자리의 다음 영역, 없으면 앞 영역, 하나뿐이었으면 null */
export function neighborAfterRemove(ids: readonly number[], id: number): number | null {
  const i = ids.indexOf(id);
  if (i < 0) return null;
  return ids[i + 1] ?? ids[i - 1] ?? null;
}

/** 쪽의 영역 층에서 그 영역 요소를 찾는다(문서 전체에서 — 목록이 쪽 위의 영역으로 포커스를 옮길 때) */
export function findAreaElement(page: PageId, id: number): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-redact-page="${CSS.escape(page)}"] [data-redact-id="${id}"]`);
}
