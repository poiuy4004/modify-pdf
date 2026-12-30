// 기존 그림의 키보드 요소(5단계 A 과제 6 — 계획 D20, WCAG 2.5.7): 쪽 위에 보이는 그림마다 그 손잡이 상자를 덮는 투명한 role="button" 요소 하나.
// 이름 "그림 n — 가로×세로", 고른 그림은 aria-pressed. DOM 차례 = 개체 요소 뒤·그리는 차례라 Tab 이 개체 다음 그림으로 간다.
// Tab 정지·포커스로 고르기는 개체 요소와 같은 규칙(object-focus-rules — 선택 도구에서 지금 쪽이거나 포커스가 그 쪽 안일 때, 조용한 포커스와
// 그림 판정·갈기 중의 포커스는 고르지 않음 — 최종 검토 앱 I1).
// 누르기는 받지 않는다(pointer-events: none) — 그림 맞추기는 자리 계산(object-gesture imagePress)이라 요소가 글자 고르기를 막지 않고,
// 쪽 거의 전체를 덮는 그림(90% — 누름으로 잡지 않음)도 이 요소로는 고를 수 있다.
// 과제 7 수정 1: 고른 그림의 막대(bar)를 그 그림 요소 바로 뒤에 그린다 — 고른 그림에서 Tab 이 다음 그림(포커스 = 고름)이 아니라 막대로 간다.
// 고름이 바뀌고 포커스가 문서 영역 안이면 그 그림 요소로 포커스를 옮긴다(개체 요소의 useFollowSelection 과 같은 규칙).
import { Fragment, memo, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { ToolId } from "../app/app-store.ts";
import { applyMatrix, type Matrix, type Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { matrixScale, screenAngle } from "../core/object-layer-geometry.ts";
import { imageDrawLabel, imageFocusOrder, type ImageTarget } from "./image-draw-view.ts";
import { focusQuietly } from "./ObjectElements.tsx";
import { objectTabStop, selectsOnFocus } from "./object-focus-rules.ts";
import type { ObjectHost } from "./object-host.ts";

interface Props {
  readonly host: ObjectHost;
  readonly page: PageId;
  readonly targets: readonly ImageTarget[];
  readonly selected: number | null;
  readonly matrix: Matrix;
  readonly drawRotation: Rotation;
  readonly current: boolean;
  readonly quietFocus: { current: boolean };
  readonly tool: ToolId;
  /** 고른 그림의 막대(ImageBarSlot — 없으면 null). 고른 그림 요소 바로 뒤 DOM 자리에 둔다(Tab 차례 — imageFocusOrder) */
  readonly bar: ReactNode;
}

/** 고른 그림이 바뀌었고 포커스가 문서 영역 안이면 그 요소로(조용히 — 다시 고르지 않는다) */
function useFollowImage(rootRef: RefObject<HTMLDivElement | null>, selected: number | null, quiet: { current: boolean }): void {
  useLayoutEffect(() => {
    if (selected === null) return;
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-image-draw="${selected}"]`) ?? null;
    const active = document.activeElement;
    if (el === null || active === el || active?.closest("[data-doc-pane]") == null) return;
    focusQuietly(el, quiet, false);
  }, [selected, rootRef, quiet]);
}

function ImageDrawElementsImpl({ host, page, targets, selected, matrix, drawRotation, current, quietFocus, tool, bar }: Props) {
  const byDraw = new Map(targets.map((t) => [t.info.draw, t]));
  const rootRef = useRef<HTMLDivElement>(null);
  const [inside, setInside] = useState(false);
  useFollowImage(rootRef, selected, quietFocus);
  const k = matrixScale(matrix);
  const onFocus = (draw: number) => {
    if (!selectsOnFocus(tool, quietFocus.current, host.drawn?.busy.get() != null)) return; // 판정·갈기 중에는 고르지 않는다(막대가 남는다)
    const sel = host.store.getState().imageSel;
    if (!(sel !== null && sel.page === page && sel.draw === draw)) host.drawn?.select({ page, draw });
  };
  return (
    <div className="image-draw-elements" ref={rootRef} data-image-page={page} onFocus={() => setInside(true)}
      onBlur={(e) => setInside(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))}>
      {imageFocusOrder(targets.map((t) => t.info.draw), bar === null ? null : selected).map((slot) => {
        if (slot.kind === "bar") return <Fragment key="bar">{bar}</Fragment>;
        const { info, n, frame } = byDraw.get(slot.draw)!;
        const c = applyMatrix(matrix, { x: frame.cx, y: frame.cy });
        const w = frame.w * k, h = frame.h * k, deg = screenAngle(frame.angle, drawRotation);
        return (
          <div key={info.draw} className="image-draw-el" role="button" tabIndex={objectTabStop(tool, current, inside)} aria-label={imageDrawLabel(n, info)}
            aria-pressed={selected === info.draw} data-image-draw={info.draw} onFocus={() => onFocus(info.draw)}
            style={{ left: c.x - w / 2, top: c.y - h / 2, width: w, height: h, transform: deg === 0 ? undefined : `rotate(${deg}deg)` }} />
        );
      })}
    </div>
  );
}

export const ImageDrawElements = memo(ImageDrawElementsImpl);
