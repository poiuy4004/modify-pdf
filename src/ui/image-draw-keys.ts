// 고른 기존 그림의 키(5단계 A 과제 6 — 계획 D20, 개정 1 D18′). 개체 키(useObjectKeys)가 먼저 이것을 부른다:
//  - 화살표 1pt·Shift 10pt(화면 방향 — 3단계 nudgeVector) → 쪽 공간 평행 이동 → 끌기와 같은 거름(능력·클립) → 판정(flow.change)
//  - Delete·Backspace 지우기(막대와 같은 길 removeImageDraw — 같은 그림이 다른 곳에도 그려져 있으면 보이는 알림 host.report), Esc 고름 풀기("선택을 해제했습니다")
//  - Enter·Space: 포커스한 그림 요소를 아직 고르지 않았으면 고른다
// 판정 중에는 다른 키를 받지 않는다(먹기만 한다). 편집이 막혔으면 그 까닭을 읽는다. 거절·실패 문구도 읽는다.
// 화살표·Delete 는 포커스가 개체 요소나 다른 그림 요소에 있으면 받지 않는다(그 요소의 키 — 최종 검토 앱 M7).
import type { AppState } from "../app/app-store.ts";
import { tellFailure } from "../app/image-edit-flow.ts";
import { imageRefusalText } from "../app/image-edit-text.ts";
import type { ImageSelection } from "../app/image-reduce.ts";
import { docPageGeometry } from "../app/object-edit.ts";
import { imageDragPreview } from "../core/image-drag.ts";
import { imageEditOf } from "../core/image-edits.ts";
import { nudgeVector } from "../core/object-geometry.ts";
import type { ArrowKey, ObjectKeyCommand } from "../core/object-keys.ts";
import { removeImageDraw } from "./image-draw-remove.ts";
import { focusedObject } from "./object-focus-rules.ts";
import type { ImageDrawWiring, ObjectHost } from "./object-host.ts";
import { SELECTION_CLEARED_TEXT } from "./tool-meta.ts";

export interface ImageKeyDeps {
  readonly host: Pick<ObjectHost, "store" | "objects" | "drawn" | "report">;
  readonly announce: (text: string) => void;
}

export type ImageKeyCommand = ObjectKeyCommand | { readonly type: "escape" };

/** 포커스한 그림 요소(ImageDrawElements)의 쪽·그리기. 아니면 null */
export function focusedImage(target: EventTarget | null): ImageSelection | null {
  const el = target !== null && target instanceof Element ? target.closest("[data-image-draw]") : null;
  const page = el?.closest("[data-image-page]")?.getAttribute("data-image-page");
  const draw = Number(el?.getAttribute("data-image-draw"));
  return el != null && page != null && Number.isInteger(draw) ? { page, draw } : null;
}

/**
 * 고른 그림의 화살표·Delete 를 받을 포커스인가(최종 검토 앱 M7): 개체 요소나 다른 그림 요소에 포커스가 있으면 그 요소의 키다(그림을 고른 채
 * 고르지 않은 개체 요소에 포커스가 있으면 화살표가 그림을 옮겼다). 고른 그림 요소·막대·그 밖(문서 영역 등)이면 받는다
 */
function keyForSelected(target: EventTarget | null, sel: ImageSelection): boolean {
  if (target === null) return true;
  if (focusedObject(target) !== null) return false;
  const f = focusedImage(target);
  return f === null || (f.page === sel.page && f.draw === sel.draw);
}

/** 화살표: 끌기와 같은 거름을 지나면 판정 → 이력 */
function nudge(drawn: ImageDrawWiring, state: AppState, sel: ImageSelection, key: ArrowKey, big: boolean, say: (t: string) => void): void {
  const g = docPageGeometry(state, sel.page), entry = drawn.draws.get(sel.page), present = state.doc?.history.present;
  const info = entry.state === "ready" ? entry.list.draws.find((x) => x.draw === sel.draw) : undefined;
  if (g === undefined || info === undefined || present === undefined) return;
  const v = nudgeVector(key, big ? 10 : 1, g.rotation, g.userUnit);
  const r = imageDragPreview(info, imageEditOf(present, sel.page, sel.draw), g.box, { kind: "move" }, { x: 0, y: 0 }, v, false, g.rotation);
  if (r.blocked !== null) return say(imageRefusalText(r.blocked));
  drawn.busy.run({ ...sel, delta: r.delta }, () => drawn.flow.change(sel.page, sel.draw, r.delta))?.then((res) => tellFailure(res, say));
}

/** 지우기: 막대의 [지우기]와 같은 길(image-draw-remove — 알림 문구·고름 풀기·포커스) */
function remove(d: ImageKeyDeps, drawn: ImageDrawWiring, sel: ImageSelection, target: EventTarget | null): void {
  const pane = target !== null && target instanceof Element ? target.closest<HTMLElement>("[data-doc-pane]") : null;
  void removeImageDraw(drawn, sel, pane, { say: d.announce, notice: d.host.report });
}

/** 그림 키를 처리한다. 처리했으면(가로챔) true, 그림과 무관하면 null(개체 키로 넘긴다) */
export function runImageKey(cmd: ImageKeyCommand, target: EventTarget | null, d: ImageKeyDeps): boolean | null {
  const drawn = d.host.drawn;
  if (drawn === undefined) return null;
  const state = d.host.store.getState(), sel = state.imageSel;
  if (cmd.type === "activate") {
    const f = focusedImage(target);
    if (f === null) return null;
    if (!(sel !== null && sel.page === f.page && sel.draw === f.draw)) drawn.select(f);
    return true;
  }
  if (sel === null || cmd.type === "duplicate") return null;
  if (cmd.type === "escape") return (drawn.select(null), d.announce(SELECTION_CLEARED_TEXT), true);
  if (!keyForSelected(target, sel)) return null; // 개체 키로 넘긴다
  const why = d.host.objects.blockReason();
  if (why !== null) return (d.announce(why), true);
  if (drawn.busy.get() !== null) return true; // 판정 중 — 받지 않는다(개정 1 D18′)
  if (cmd.type === "nudge") nudge(drawn, state, sel, cmd.key, cmd.big, d.announce);
  else remove(d, drawn, sel, target);
  return true;
}
