// 이미지의 속성 줄(3단계 과제 14 — props-sections.tsx KIND_ROWS.image). 불투명도는 공통 칸에 있다.
//  - 「비율 고정」(기본 켬 — RatioLockRow, 그린 서명과 함께 쓴다).
//  - 넣을 때 줄였으면 "원래 W×H 화소를 줄여 넣었습니다"(창고의 downscaledFrom).
// 막혔으면(보기 전용·끼워 넣는 중) 칸은 읽기 전용(aria-disabled)이고 까닭을 가리킨다.
import { useCallback, useSyncExternalStore } from "react";
import { downscaledFromText } from "../app/image-text.ts";
import { RatioLockRow } from "./RatioLockRow.tsx";
import type { TargetProps } from "./props-sections.tsx";
import { noSubscribe } from "./no-subscribe.ts";

export function ImageRows(p: TargetProps) {
  const asset = p.target.obj.kind === "image" ? p.target.obj.asset : null;
  const { assets } = p;
  const from = useSyncExternalStore(
    assets?.subscribe ?? noSubscribe,
    useCallback(() => (asset === null ? null : (assets?.get(asset)?.downscaledFrom ?? null)), [assets, asset]),
  );
  return (
    <div className="props__image">
      <RatioLockRow ratio={p.ratio} blockedBy={p.blockedBy} />
      {from !== null && <p className="props__hint">{downscaledFromText(from.width, from.height)}</p>}
    </div>
  );
}
