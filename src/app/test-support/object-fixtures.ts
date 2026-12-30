// 개체 편집 시험(과제 10)이 함께 쓰는 개체·스토어·쪽 크기. 개체 값은 isPageObject 를 통과하는 모양이다.
import type { PageGeometry } from "../../core/coords.ts";
import type { DocState, PageId } from "../../core/doc-state.ts";
import type { Frame, ImageObject, LineObject, PageObject, ShapeObject, TextObject } from "../../core/objects.ts";
import { createAppStore, type AppStore, type OpenDocument } from "../app-store.ts";
import { makeOpenDoc } from "./open-doc.ts";

export const frameAt = (cx: number, cy: number, w = 50, h = 30): Frame => ({ cx, cy, w, h, angle: 0 });

export function rect(cx = 100, cy = 100, w = 50, h = 30): ShapeObject {
  return { kind: "shape", shape: "rect", frame: frameAt(cx, cy, w, h), opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null };
}

export function image(asset: string, cx = 200, cy = 200): ImageObject {
  return { kind: "image", frame: frameAt(cx, cy, 80, 60), opacity: 1, asset };
}

export function text(font: TextObject["font"] = "serif-400", cx = 150, cy = 300): TextObject {
  return { kind: "text", frame: frameAt(cx, cy, 120, 20), opacity: 1, text: "안녕하세요", font, size: 12, color: "#000000", align: "left", lineHeight: 1.4 };
}

export function line(x0 = 10, y0 = 10, x1 = 60, y1 = 40): LineObject {
  return { kind: "line", arrow: false, from: { x: x0, y: y0 }, to: { x: x1, y: y1 }, opacity: 1, stroke: "#000000", strokeWidth: 2 };
}

/** A4(595×842), userUnit 1, 회전 0 */
export const A4_GEOMETRY: PageGeometry = { box: [0, 0, 595, 842], userUnit: 1, rotation: 0 };

/** 문서를 연 스토어(열기 흐름의 동작 차례 그대로) */
export function openedStore(doc: OpenDocument = makeOpenDoc({ sourceId: "a", pageCount: 3 })): AppStore {
  const store = createAppStore();
  store.dispatch({ type: "check-started", name: doc.name });
  store.dispatch({ type: "read-started", name: doc.name, total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc });
  return store;
}

export const presentOf = (store: AppStore): DocState => store.getState().doc!.history.present;

/** 시험용 시계: now() 가 돌려줄 값을 바꾼다 */
export function fakeClock(start = 0): { now: () => number; set(t: number): void } {
  let t = start;
  return { now: () => t, set: (v) => void (t = v) };
}

/** 모든 쪽을 A4 로 보는 쪽 크기 */
export const allA4 = (_page: PageId): PageGeometry => A4_GEOMETRY;

export type { PageObject };
