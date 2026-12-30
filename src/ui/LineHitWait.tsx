import { useState } from "react";
import { LINE_TEXT } from "../app/line-text.ts";
import type { Point } from "../core/coords.ts";
import { Spinner } from "./Spinner.tsx";
import { useDelayGate } from "./useDelayGate.ts";
import "./LineLayer.css";

// 두 번 누른 자리의 작은 스피너(4단계 A 과제 12 — 줄 정보를 처음 읽는 동안, 스펙 5.6). 늘 그려 두고(useDelayGate 가 최소 유지 시간을 지키게)
// 보일 때만 마지막 누른 자리에 스피너를 둔다. 의미는 숨은 문구가 전한다(스피너는 장식). 쪽 내용은 덮지 않는다.
// 5단계 A 과제 6 이 기존 그림 목록 기다림·판정 중 표시에 같은 꼴을 쓴다(label 로 숨은 문구만 바꾼다).
export function LineHitWait({ at, label = LINE_TEXT.loading }: { readonly at: Point | null; readonly label?: string }) {
  const show = useDelayGate(at !== null);
  // 마지막 누른 자리를 쥔다(기다림이 끝나도 최소 유지 시간 동안 같은 자리에 — 렌더 중 상태 맞추기)
  const [p, setP] = useState(at);
  if (at !== null && at !== p) setP(at);
  if (!show || p === null) return null;
  return (
    <div className="line-hit-wait" role="status" aria-busy="true" style={{ left: p.x, top: p.y }}>
      <Spinner />
      <span className="visually-hidden">{label}</span>
    </div>
  );
}
