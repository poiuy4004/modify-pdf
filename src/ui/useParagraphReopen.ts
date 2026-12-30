// 줄 층에서 문단 편집에 든 줄을 눌렀을 때의 다시 열기와 기다림 자리(5단계 D 과제 15). 첫 화면 번들에 든다(LineLayer.tsx 의 걸이).
// 기다리는 동안(조각 받기 + 후보 계산) 누른 줄 가운데에 두 번 누르기와 같은 작은 스피너(LineHitWait — 200ms 지연·300ms 유지)를 두고,
// 그동안의 누름은 곧바로 삼킨다(컨트롤 막기는 지연 없이 — 두 번째 열기를 보내지 않는다). 쪽 내용은 덮지 않는다.
import { useRef, useState } from "react";
import type { Matrix, Point } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import { lineRect } from "./line-hit.ts";
import { reopenParagraph, type ReopenHost } from "./paragraph-reopen.ts";

/** at = 기다림 스피너 자리(층 px, 없으면 null). reopen = 넘겨받았으면 참(문단에 든 줄이거나 기다리는 중) — 거짓이면 줄 칸으로 */
export function useParagraphReopen(host: ReopenHost, page: PageId, matrix: Matrix, infos: readonly LineInfo[]) {
  const [at, setAt] = useState<Point | null>(null);
  const busy = useRef(false);
  const reopen = (l: LineInfo): boolean => {
    if (busy.current) return true;
    const run = reopenParagraph(host, page, l.line, infos);
    if (run === null) return false;
    busy.current = true;
    const r = lineRect(matrix, l.box, 0);
    setAt({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    void run.finally(() => {
      busy.current = false;
      setAt(null);
    });
    return true;
  };
  return { at, reopen };
}
