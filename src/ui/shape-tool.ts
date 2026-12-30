// 사각형·타원·선·화살표 도구(3단계 과제 13, 스펙 4.3): 누른 곳에서 끌어 그리고 놓으면 objects.add 한 번(이력 한 칸·낭독 한 번 —
// "넣었습니다: 사각형"). 끄는 동안의 모습은 덧그리기 층(host.draft)에 같은 개체로 보인다(core/shape-draw.ts — 그리는 중 = 놓은 뒤).
//  - Shift = 정사각형·원(보이는 쪽 기준)·선 15°. 문턱(3px)보다 작게 끌면 누른 곳에 기본 크기(상자 100×60pt, 선 화면 오른쪽 100pt).
//  - 끝은 쪽 안에 둔다: Shift 맞춤(정사각형·15°)은 죄기 전 포인터로 방향을 정한 뒤 쪽 안으로 줄인다(과제 13 검토 I1). 돌린 쪽에서도
//    화면에서 똑바른 상자(덧붙임 A10).
//  - 모양 값은 누를 때의 도구 기본값(tool-defaults.ts). 넣으면 선택 도구로 돌아가고(과제 10) 새 개체를 고른다.
//  - 넣지 못하면(objects.add 가 null) 조용히 지나가지 않고 화면에 까닭을 알린다(덧붙임 A9).
// 포인터 틀은 tool-pointer.ts(useToolPointer — 개체 층이 단다). 이 파일은 처리기만 둔다.
import type { ToolId } from "../app/app-store.ts";
import type { Point } from "../core/coords.ts";
import type { PageObject } from "../core/objects.ts";
import { clickedLine, clickedShape, drawnLine, drawnShape } from "../core/shape-draw.ts";
import type { GestureCtx } from "./object-gesture.ts";
import { addOrReport } from "./insert-object.ts";
import { getToolDefaults } from "./tool-defaults.ts";
import type { ToolHandler, ToolSession } from "./tool-pointer.ts";

type ShapeTool = "rect" | "ellipse" | "line" | "arrow";

/** 지금 포인터 자리의 개체(끈 것) */
function dragged(ctx: GestureCtx, tool: ShapeTool, a: Point, b: Point, shift: boolean): PageObject | null {
  const d = getToolDefaults();
  if (tool === "rect" || tool === "ellipse") return drawnShape(tool, a, b, shift, ctx.geometry, d.shape);
  return drawnLine(tool === "arrow", a, b, shift, ctx.geometry, d.line);
}

/** 클릭으로 넣는 개체 */
function clicked(ctx: GestureCtx, tool: ShapeTool, at: Point): PageObject {
  const d = getToolDefaults();
  if (tool === "rect" || tool === "ellipse") return clickedShape(tool, at, ctx.geometry, d.shape);
  return clickedLine(tool === "arrow", at, ctx.geometry, d.line);
}

function begin(ctx: GestureCtx, tool: ToolId, at: Point): ToolSession {
  const t = tool as ShapeTool;
  const { draft } = ctx.host;
  let last = at;
  const shown = (shift: boolean, passed: boolean): PageObject | null => (passed ? dragged(ctx, t, at, last, shift) : null);
  return {
    move(_points, shift, passed, raw) {
      last = raw.at(-1) ?? last; // 죄기 전 점 — 쪽 안으로 줄이는 것은 drawnShape·drawnLine 이 맞춘 뒤에 한다(검토 I1)
      draft.set(ctx.page, shown(shift, passed));
    },
    finish(shift, passed) {
      // 끈 선의 두 끝이 같으면(쪽 모서리에서 죄여 겹침) 클릭과 같이 기본 크기로
      const obj = shown(shift, passed) ?? clicked(ctx, t, at);
      addOrReport(ctx.host, ctx.page, obj);
      draft.set(ctx.page, null); // 넣은 개체와 같은 차례에 걷는다(덧그리기가 끄는 모습 → 넣은 개체로 바로 바뀐다)
    },
    cancel() {
      draft.set(ctx.page, null);
    },
  };
}

export const shapeTool: ToolHandler = { tools: new Set<ToolId>(["rect", "ellipse", "line", "arrow"]), begin };
