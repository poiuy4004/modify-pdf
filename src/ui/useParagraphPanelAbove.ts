// 문단 입력 칸 아래 도구·판정 자리를 위에 둘지(5단계 D 과제 14 — 줄 입력 칸의 useNotesAbove 와 같은 까닭): 쪽 아래 끝 가까운 문단이면 자리가 쪽 밖으로 나가
// 다음 쪽에 가려 누를 수 없다(브라우저 확인에서 봄). 칸 아래 남은 쪽 높이가 자리 높이보다 작으면 위에 둔다. 자리 높이는 자식(글꼴 고르기 등)만 바뀌어도
// 바뀌므로 크기 변화를 지켜본다. 문단 조각에만 든다.
import { useLayoutEffect, useState, type RefObject } from "react";

/** root = 입력 칸 뿌리(쪽 층 안), bottom = 문단 상자 아래 변의 층 px */
export function useParagraphPanelAbove(root: RefObject<HTMLElement | null>, bottom: number): boolean {
  const [room, setRoom] = useState({ panel: 0, below: Infinity });
  useLayoutEffect(() => {
    const el = root.current, panel = el?.querySelector<HTMLElement>(".paragraph-editor__panel"), layer = el?.closest<HTMLElement>(".line-layer");
    if (panel == null || layer == null) return;
    const measure = () => setRoom({ panel: panel.offsetHeight, below: layer.clientHeight - bottom });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(panel);
    return () => watch.disconnect();
  }, [root, bottom]);
  return room.below < room.panel + 8;
}
