// 끝낼 때의 미리보기(5단계 D — 브리프 ④): 판정이 받아졌으면 다시 나눈 줄 상자(judgement.flow[i].box)의 아래 변에 가는 가로줄을 문단 상자 안에 그린다.
// 장식이다(aria-hidden — 판정 자리의 「n줄로 다시 흘립니다」가 같은 뜻을 낭독한다). 포인터를 받지 않는다. 문단 조각에만 든다.
import type { JSX } from "react";
import type { Matrix } from "../core/coords.ts";
import type { ParagraphJudgement } from "../core/paragraph-info.ts";
import { lineRect, type LayerRect } from "./line-hit.ts";

/** origin = 문단 입력 칸 뿌리의 층 자리(가로줄은 그 안에서 놓인다) */
export function ParagraphFlowLines({ judgement, matrix, origin }: { readonly judgement: ParagraphJudgement | null; readonly matrix: Matrix; readonly origin: LayerRect }): JSX.Element | null {
  if (judgement === null || !judgement.ok || judgement.unchanged) return null;
  return (
    <div className="paragraph-editor__flow" aria-hidden="true">
      {judgement.flow.map((l, i) => {
        const r = lineRect(matrix, l.box, 0);
        return <span key={i} style={{ left: r.left - origin.left, top: r.top + r.height - origin.top, width: r.width }} />;
      })}
    </div>
  );
}
