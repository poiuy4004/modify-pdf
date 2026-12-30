// 「비율 고정」 칸(기본 켬 — 덧붙임 A10): 공통 너비·높이 칸이 다른 쪽도 비율대로 바꾼다. 손잡이 끌기는 늘 비율 고정이고 Shift 로 푼다는 안내.
// 키보드로도 비율을 풀 수 있게(스펙 4.2 "끌기로만 되는 일은 없다") 이 칸을 끄면 너비·높이를 따로 바꾼다. 개체를 바꿔 고르면 다시 켬.
// 그림(과제 14 — ImageRows)과 그린 서명(과제 17 — 서명 표시가 있는 그린 선만. 자유 그리기는 아니다: 수정 1회차)이 함께 쓴다. 막혔으면 읽기 전용(aria-disabled)이고 까닭을 가리킨다.
import { useId } from "react";
import { IMAGE_RATIO_HINT } from "../app/image-text.ts";
import type { TargetProps } from "./props-sections.tsx";

export function RatioLockRow(p: Pick<TargetProps, "ratio" | "blockedBy">) {
  const hintId = useId();
  const blocked = p.blockedBy !== null;
  return (
    <>
      <label className="props__check">
        <input type="checkbox" checked={p.ratio.locked} aria-describedby={blocked ? `${hintId} ${p.blockedBy}` : hintId} aria-disabled={blocked || undefined}
          onChange={(e) => {
            if (!blocked) p.ratio.set(e.currentTarget.checked);
          }} />
        비율 고정
      </label>
      <p id={hintId} className="props__hint">{IMAGE_RATIO_HINT}</p>
    </>
  );
}
