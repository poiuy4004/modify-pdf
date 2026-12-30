// 개체 요소의 접근 가능한 이름·설명(3단계 과제 12 수정 1회차 — 검토 Minor 6). 같은 쪽에 같은 종류가 여럿이면 이름만으로는 가릴 수 없다:
//  - 이름(aria-label): 짧게 — 종류와 그 쪽 안의 차례("사각형 2/5", 개체가 하나면 종류만). 낭독기가 Tab 마다 읽는다.
//  - 설명(aria-description): 자리·크기(속성 패널과 같은 보이는 쪽 기준 pt — 덧붙임 A10, 반올림). 이름 뒤에 읽히거나 따로 물을 때.
import { pageSpaceSize, type PageGeometry } from "../core/coords.ts";
import { lineEndOf } from "../core/line-panel.ts";
import { pageToVisible, panelBoxOf } from "../core/object-panel.ts";
import { objectLabel, type PageObject } from "../core/objects.ts";

export function objectName(o: PageObject, index: number, count: number): string {
  const label = objectLabel(o);
  return count > 1 ? `${label} ${index + 1}/${count}` : label;
}

const r = (v: number) => Math.round(v);

/** 자리·크기 설명. 글자 표시처럼 자리 칸이 없는 개체는 undefined */
export function objectDescription(o: PageObject, g: PageGeometry): string | undefined {
  const size = pageSpaceSize(g);
  const box = panelBoxOf(o, size, g.userUnit, g.rotation);
  if (box !== null) {
    const turn = r(box.angle) % 360 === 0 ? "" : `, ${r(box.angle)}도 회전`;
    return `위치 ${r(box.x)}, ${r(box.y)} pt, 크기 ${r(box.w)}×${r(box.h)} pt${turn}`;
  }
  if (o.kind === "line") {
    const a = lineEndOf(o, "from", size, g.userUnit, g.rotation), b = lineEndOf(o, "to", size, g.userUnit, g.rotation);
    return `시작 ${r(a.x)}, ${r(a.y)} pt, 끝 ${r(b.x)}, ${r(b.y)} pt`;
  }
  if (o.kind === "note") {
    const v = pageToVisible(o.at, size, g.rotation);
    return `위치 ${r(v.x * g.userUnit)}, ${r(v.y * g.userUnit)} pt`;
  }
  return undefined;
}
