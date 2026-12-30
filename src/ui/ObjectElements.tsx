// 개체 층의 개체 요소(3단계 과제 12, 스펙 4.2·WCAG 2.5.7): 개체마다 그 경계(돌린 상자)를 덮는 투명한 요소 하나 — role="button",
// 이름 = 종류와 쪽 안 차례, 설명 = 자리·크기(object-describe.ts — 수정 1회차 검토 Minor 6), aria-pressed = 고름 여부. 그리는 순서대로 DOM 에
// 두어 Tab/Shift+Tab 이 그 쪽의 다음·이전 개체로 간다(지금 쪽과, 포커스가 들어와 있는 쪽만 tabIndex 0 — 다른 쪽 개체를 눌러 포커스해도
// 다음 Tab 이 그 쪽 안에서 이어진다, 검토 Minor 4. 그 밖의 쪽은 -1). 포커스를 받으면 그 개체 하나를 고른다 — 단 포인터로 누른
// 포커스(이미 고름을 정했다)와 포커스 되살리기는 빼고.
// 넣기 도구가 켜진 동안에는 Tab 정지점에서 빠지고 포커스로 고르지 않는다(object-focus-rules.ts — 최종 검토 B.I1).
// 포커스 모델:
//  - 개체 하나만 고르게 되고(붙여넣기·복제·실행 취소·영역 고르기 뒤 하나) 포커스가 문서 영역 안이면 그 개체 요소로 옮긴다(화면 밖이면 보이게 스크롤)
//  - 포커스를 가진 개체가 사라지면(지우기·잘라내기·실행 취소·롤백) 그 쪽의 같은 자리 다음(없으면 앞) 개체로, 개체가 없으면 문서 영역으로.
//    이때는 고르지 않는다(지운 뒤 Delete 를 한 번 더 눌러 다른 개체가 지워지지 않게) — Space·Enter 로 고른다
// 개체 요소 목록은 memo — 끄는 동안 다시 그리지 않는다(개체 값이 바뀔 때만).
import { memo, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Matrix, PageGeometry, Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { objectHitRect } from "../core/object-layer-geometry.ts";
import type { ObjectId } from "../core/objects.ts";
import { objectDescription, objectName } from "./object-describe.ts";
import type { ObjectHost, PageItem } from "./object-host.ts";
import type { ToolId } from "../app/app-store.ts";
import { objectTabStop, selectsOnFocus } from "./object-focus-rules.ts";

interface Props {
  readonly host: ObjectHost;
  readonly page: PageId;
  readonly items: readonly PageItem[];
  readonly selected: readonly ObjectId[];
  readonly matrix: Matrix;
  readonly drawRotation: Rotation;
  /** 그 쪽의 크기·그리는 회전(설명의 자리·크기 — 보이는 쪽 기준 pt) */
  readonly geometry: PageGeometry;
  /** 지금 쪽(Tab 으로 들어올 수 있는 쪽) */
  readonly current: boolean;
  /** 참인 동안의 포커스는 고르지 않는다(포인터·되살리기) */
  readonly quietFocus: { current: boolean };
  /** 지금 도구(선택 도구가 아니면 Tab 정지점에서 빠지고 포커스로 고르지 않는다) */
  readonly tool: ToolId;
}

/** 고르지 않고 포커스만 옮긴다 */
export function focusQuietly(el: HTMLElement | null, quiet: { current: boolean }, preventScroll: boolean): void {
  if (el === null) return;
  quiet.current = true;
  try {
    el.focus({ preventScroll });
  } finally {
    quiet.current = false;
  }
}

const elementOf = (root: HTMLElement | null, id: ObjectId): HTMLElement | null => root?.querySelector<HTMLElement>(`[data-object-id="${CSS.escape(id)}"]`) ?? null;

/** 포커스를 가진 개체가 사라지면 같은 쪽 이웃 개체(없으면 문서 영역)로 */
function useFocusRecovery(rootRef: { current: HTMLElement | null }, items: readonly PageItem[], quiet: { current: boolean }): { current: ObjectId | null } {
  const focused = useRef<ObjectId | null>(null);
  const order = useRef<readonly ObjectId[]>([]);
  useLayoutEffect(() => {
    const prev = order.current;
    order.current = items.map((it) => it.id);
    const lost = focused.current;
    if (lost === null || order.current.includes(lost)) return;
    focused.current = null;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return; // 다른 곳으로 이미 옮겨 갔다
    const at = prev.indexOf(lost);
    const next = prev.slice(at + 1).find((id) => order.current.includes(id)) ?? prev.slice(0, Math.max(0, at)).reverse().find((id) => order.current.includes(id));
    const root = rootRef.current;
    if (next !== undefined) focusQuietly(elementOf(root, next), quiet, false);
    else root?.closest<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
  }, [items, rootRef, quiet]);
  return focused;
}

/** 하나만 고르게 되었고 포커스가 문서 영역 안이면 그 개체로 */
function useFollowSelection(rootRef: { current: HTMLElement | null }, selected: readonly ObjectId[], quiet: { current: boolean }): void {
  useLayoutEffect(() => {
    if (selected.length !== 1) return;
    const el = elementOf(rootRef.current, selected[0]!);
    const active = document.activeElement;
    if (el === null || active === el || active?.closest("[data-doc-pane]") == null) return;
    focusQuietly(el, quiet, false);
  }, [selected, rootRef, quiet]);
}

function ObjectElementsImpl({ host, page, items, selected, matrix, drawRotation, geometry, current, quietFocus, tool }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [inside, setInside] = useState(false);
  const focused = useFocusRecovery(rootRef, items, quietFocus);
  useFollowSelection(rootRef, selected, quietFocus);
  const onFocus = (id: ObjectId) => {
    focused.current = id;
    if (!selectsOnFocus(tool, quietFocus.current, host.drawn?.busy.get() != null)) return; // 그림 판정·갈기 중에는 개체도 고르지 않는다(고르면 그림 고름이 풀려 막대가 사라진다)
    const sel = host.store.getState().objectSel;
    if (!(sel.page === page && sel.ids.length === 1 && sel.ids[0] === id)) host.objects.select(page, [id]);
  };
  return (
    <div className="object-elements" ref={rootRef} data-object-page={page} onFocus={() => setInside(true)}
      onBlur={(e) => setInside(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))}>
      {items.map(({ id, obj }, i) => {
        const r = objectHitRect(obj, matrix, drawRotation);
        const style: CSSProperties = { left: r.cx - r.w / 2, top: r.cy - r.h / 2, width: r.w, height: r.h, transform: r.deg === 0 ? undefined : `rotate(${r.deg}deg)` };
        return (
          <div key={id} className="object-el" role="button" tabIndex={objectTabStop(tool, current, inside)} aria-label={objectName(obj, i, items.length)}
            aria-description={objectDescription(obj, geometry)} aria-pressed={selected.includes(id)}
            data-object-id={id} data-kind={obj.kind} style={style} onFocus={() => onFocus(id)} onBlur={(e) => void (e.currentTarget.isConnected && focused.current === id && (focused.current = null))} />
        );
      })}
    </div>
  );
}

export const ObjectElements = memo(ObjectElementsImpl);
