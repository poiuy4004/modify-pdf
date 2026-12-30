// 개체 키보드의 순수 부분(3단계 과제 12 — 스펙 4.2 "끌기로만 되는 일은 없다", WCAG 2.5.7). 듣는 쪽은 ui/useObjectKeys.ts·useKeyboardPlace.ts.
//  - objectKeyCommand: 개체를 골랐을 때 문서 영역의 키 → 할 일. Tab(개체 순회)은 브라우저 기본 포커스 이동, Esc 는 과제 11 의 runEscape 길이다.
//  - keyboardPlacement: 도구 단추를 키보드로 눌렀을 때 지금 쪽 가운데에 놓을 기본 개체(사각형·타원 100×60pt, 선·화살표 가로 100pt).
//  - movePen: "키보드 그리기"의 펜을 화면 방향으로 옮긴다.
import { pageSpaceSize, type PageGeometry, type Point } from "./coords.ts";
import { nudgeVector } from "./object-geometry.ts";
import { inkFromStrokes } from "./ink.ts";
import { INK_DEFAULTS, SHAPE_DEFAULTS, type InkObject, type PageObject } from "./objects.ts";

export type ArrowKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

export interface ObjectKeyLike {
  readonly key: string;
  readonly code: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}

export type ObjectKeyCommand =
  | { readonly type: "nudge"; readonly key: ArrowKey; readonly big: boolean }
  | { readonly type: "remove" }
  | { readonly type: "duplicate" }
  /** Enter(edit) = 텍스트·메모 고치기 시작(과제 15·16), Space = 고르기. 포커스한 개체를 아직 고르지 않았으면 둘 다 고르기 */
  | { readonly type: "activate"; readonly edit: boolean };

const ARROWS: ReadonlySet<string> = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/** 플랫폼 수정 키(mac ⌘, 그 밖 Ctrl)만 눌렸는가(Alt 없음) */
function modOnly(e: ObjectKeyLike, platform: "mac" | "other"): boolean {
  if (e.altKey) return false;
  return platform === "mac" ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

const noMods = (e: ObjectKeyLike): boolean => !e.ctrlKey && !e.metaKey && !e.altKey;

/** 개체 키의 할 일. 해당 없으면 null(브라우저·다른 단축키에 맡긴다) */
export function objectKeyCommand(e: ObjectKeyLike, platform: "mac" | "other"): ObjectKeyCommand | null {
  if (ARROWS.has(e.key)) return noMods(e) ? { type: "nudge", key: e.key as ArrowKey, big: e.shiftKey } : null;
  if (e.key === "Delete" || e.key === "Backspace") return noMods(e) && !e.shiftKey ? { type: "remove" } : null;
  if (e.key === "Enter") return noMods(e) && !e.shiftKey ? { type: "activate", edit: true } : null;
  if (e.key === " ") return noMods(e) && !e.shiftKey ? { type: "activate", edit: false } : null;
  // ⌘/Ctrl+D: 한글 자판에서는 key 가 자모라 물리 키로 본다
  if ((e.key === "d" || e.key === "D" || e.code === "KeyD") && modOnly(e, platform) && !e.shiftKey) return { type: "duplicate" };
  return null;
}

export type PlaceTool = "rect" | "ellipse" | "line" | "arrow";

/** 키보드로 넣을 때의 기본 크기(pt) — 사각형·타원 너비·높이, 선·화살표 길이 */
export const KEYBOARD_SHAPE_PT = { w: 100, h: 60 } as const;
export const KEYBOARD_LINE_PT = 100;

/** 돌린 쪽(그리는 회전 R)에 새로 넣는 상자 개체가 화면에서 똑바로 보이는 개체 각(덧붙임 A10): (360 − R) mod 360 */
export function uprightAngle(drawRotation: number): number {
  return (360 - (((drawRotation % 360) + 360) % 360)) % 360;
}

/**
 * 도구 단추를 키보드로 눌렀을 때 지금 쪽 가운데에 놓을 개체. 크기는 화면에서 본 pt(상자는 너비·높이가 보이는 방향 기준이고 개체 각이
 * uprightAngle — 덧붙임 A10, 선은 화면 가로로). 이 과제가 맡지 않는 도구(텍스트·이미지·서명·그리기·글자 표시·메모)는 null
 */
export function keyboardPlacement(tool: string, g: PageGeometry): PageObject | null {
  const size = pageSpaceSize(g);
  const c = { x: size.width / 2, y: size.height / 2 };
  if (tool === "rect" || tool === "ellipse") {
    const w = KEYBOARD_SHAPE_PT.w / g.userUnit, h = KEYBOARD_SHAPE_PT.h / g.userUnit;
    return {
      kind: "shape", shape: tool, frame: { cx: c.x, cy: c.y, w, h, angle: uprightAngle(g.rotation) },
      opacity: SHAPE_DEFAULTS.opacity, stroke: SHAPE_DEFAULTS.stroke, strokeWidth: SHAPE_DEFAULTS.strokeWidth, fill: SHAPE_DEFAULTS.fill,
    };
  }
  if (tool === "line" || tool === "arrow") {
    const half = nudgeVector("ArrowRight", KEYBOARD_LINE_PT / 2, g.rotation, g.userUnit);
    return {
      kind: "line", arrow: tool === "arrow", from: { x: c.x - half.x, y: c.y - half.y }, to: { x: c.x + half.x, y: c.y + half.y },
      opacity: SHAPE_DEFAULTS.opacity, stroke: SHAPE_DEFAULTS.stroke, strokeWidth: SHAPE_DEFAULTS.strokeWidth,
    };
  }
  return null;
}

/** 키보드 그리기 중 상태 알림(과제 12 brief 문구 그대로) */
export const KEYBOARD_INK_TEXT = "키보드로 그리는 중입니다. 화살표로 옮기고 Enter 로 끝냅니다";
/** 키보드 그리기에서 Enter 로 획을 시작할 때·Esc 로 버릴 때 읽는다(과제 12 수정 1회차 — 검토 Minor 5) */
export const KEYBOARD_INK_START_TEXT = "획을 시작했습니다. 쪽 가운데에서 화살표로 그리고 Enter 로 넣거나 Esc 로 버립니다";
export const KEYBOARD_INK_DISCARD_TEXT = "획을 버렸습니다";

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** 펜을 화면 방향으로 1pt(big 이면 10pt) 옮긴다. 쪽 밖으로 나가지 않는다 */
export function movePen(pen: Point, key: ArrowKey, big: boolean, g: PageGeometry): Point {
  const d = nudgeVector(key, big ? 10 : 1, g.rotation, g.userUnit);
  const size = pageSpaceSize(g);
  return { x: clamp(pen.x + d.x, 0, size.width), y: clamp(pen.y + d.y, 0, size.height) };
}

/** 키보드 그리기 한 획(쪽 공간 점 x,y,…)의 그리기 개체. 서로 다른 점이 둘 미만이면 null(넣을 것 없음) */
export function keyboardInk(points: readonly number[]): InkObject | null {
  const distinct = new Set<string>();
  for (let i = 0; i + 1 < points.length; i += 2) distinct.add(`${points[i]},${points[i + 1]}`);
  if (distinct.size < 2) return null;
  const { frame, strokes } = inkFromStrokes([points], INK_DEFAULTS.width);
  return { kind: "ink", frame, strokes, color: INK_DEFAULTS.color, width: INK_DEFAULTS.width, opacity: INK_DEFAULTS.opacity };
}
