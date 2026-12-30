// 겹쳐 뜬 속성 패널이 고른 개체를 가릴 때 문서 영역을 얼마나 밀지(usePanelReveal.ts). 좁은 창(≤860px)에서는 패널이 오른쪽에 뜨고
// (가로로 민다), 아주 좁은 창(≤700px — 최종 검토 B.M5: 620px 에서 오른쪽 패널이 문서를 약 180px 만 남겼다)에서는 아래에 뜬다(세로로 민다).
interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export type PanelPlacement = "side" | "sheet";

/** 개체와 패널 사이에 둘 틈(px) */
export const REVEAL_GAP_PX = 16;

/** 밀 방향과 양(px). 가리지 않으면 null */
export function revealShift(target: Box, panel: Box, placement: PanelPlacement): { axis: "x" | "y"; amount: number } | null {
  if (placement === "side") {
    const overlap = target.right + REVEAL_GAP_PX - panel.left;
    return overlap <= 0 || target.bottom < panel.top || target.top > panel.bottom ? null : { axis: "x", amount: overlap };
  }
  const overlap = target.bottom + REVEAL_GAP_PX - panel.top;
  return overlap <= 0 || target.right < panel.left || target.left > panel.right ? null : { axis: "y", amount: overlap };
}
