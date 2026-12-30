// 덧그리기 층(ObjectSketch)이 그릴 수 있는 개체인가(3단계 과제 12 수정 1회차 — 검토 I2·Minor 1). 캔버스를 원래 쪽으로 바꾸고
// 개체를 모두 덧그리는 판 바꿈(viewer/draw-override.ts)은 그 쪽의 개체를 모두 그릴 수 있을 때만 한다 — 못 그리는 개체가 사라지지 않게.
//  - 글 개체: 과제 15 부터 덧그리기 층이 등록한 보유 글꼴의 글자 요소로 그린다(sketch-text.tsx) — 늘 그릴 수 있다. 상태의 텍스트 글꼴은
//    늘 받아 둔 것이고(설계 결정 17), 등록(FontFace)이 끝나기 전 잠깐은 본고딕 보통으로 보인다. 줄 나눔은 엔진과 조금 다를 수 있다(스펙 8장).
//  - 그림: 자산 창고에 비트맵이 있어야 그린다(과제 14 의 그림은 늘 있다 — 없으면 덧그리지 못한다).
//  - 글 편집(4단계 A): 덧그리기 층은 고친 줄을 그리지 못한다 — 원래 쪽("")으로 바꾸면 고치기 전 글이 보인다. 그래서 글 편집이 있는 쪽은
//    바꾸지 않는다(새 판이 올 때까지 옛 판을 그대로 보인다 — 못 그리는 개체가 있는 쪽과 같은 규칙).
//  - 문단 편집(5단계 D): 줄 편집과 같은 까닭 — 문단 편집이 있는 쪽도 바꾸지 않는다.
//  - 그림 편집(5단계 A): 같은 까닭 — 원래 쪽으로 바꾸면 옮기거나 지운 그림이 원래 자리에 보인다. 그림 편집이 있는 쪽도 바꾸지 않는다.
//  - 적용된 가리기 영역(5단계 B1 — 계획 D24): 원래 쪽으로 바꾸면 가린 내용이 비친다. 적용된 영역이 있는 쪽도 바꾸지 않는다.
//    적용하지 않은 영역은 표시일 뿐이라 상관없다.
//  - 채운 양식 칸(5단계 C 개정 1 I9): 원래 쪽으로 바꾸면 채운 값이 사라진다. 위젯이 있는 채운 칸이 있는 쪽도 바꾸지 않는다.
//  - 지우기(5단계 B3 — 계획 D25): 효력이 있고 그 쪽을 건드리면 원래 쪽으로 바꿀 때 지울 주석·위젯이 보인다. 그런 쪽도 바꾸지 않는다.
import type { AssetStore } from "../app/asset-store.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { formKeyOn } from "../core/form-key.ts";
import { imageEditsOn } from "../core/image-edits.ts";
import { lineEditsOn } from "../core/line-edits.ts";
import { paragraphEditsOn } from "../core/paragraph-edits.ts";
import { appliedOn } from "../core/redactions.ts";
import { scrubKeyOn } from "../core/scrubs.ts";
import type { PageObject } from "../core/objects.ts";

type Assets = Pick<AssetStore, "get">;

export function canSketch(o: PageObject, assets: Assets): boolean {
  if (o.kind === "image") return assets.get(o.asset)?.bitmap != null;
  return true;
}

/** 그 쪽(state 기준)의 개체를 모두 덧그릴 수 있는가. 개체가 없으면 참. 글 편집(4단계 A)·그림 편집(5단계 A)·적용된 가리기 영역(5단계 B1)이 있거나 지우기가 건드리는(5단계 B3)·채운 양식 칸의 위젯이 있는(5단계 C) 쪽은 거짓 */
export function pageSketchable(state: DocState, page: PageId, assets: Assets): boolean {
  if (lineEditsOn(state, page).length > 0 || paragraphEditsOn(state, page).length > 0 || imageEditsOn(state, page).length > 0 || appliedOn(state, page).length > 0 || scrubKeyOn(state, page) !== "" || formKeyOn(state, page) !== "") return false;
  const ids = Object.hasOwn(state.layers, page) ? (state.layers[page] ?? []) : [];
  return ids.every((id) => {
    const o = state.objects[id];
    return o === undefined || canSketch(o, assets);
  });
}
