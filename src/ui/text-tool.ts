// 텍스트 도구(3단계 과제 15, 스펙 4.4): 도구 틀(tool-pointer.ts)에 얹는 처리기. 쪽을 누르면 그 점이 상자의 위 왼쪽(화면에 보이는
// 방향 — 덧붙임 A10), 끌면 끈 가로 길이가 너비(4pt 이상, 보이는 쪽 기준), 누르기만 하면 200pt(쪽 오른쪽까지). 놓으면 입력 칸이 열린다
// (text-editing.ts startNewText — 아직 commit 하지 않는다).
//  - 끄는 동안은 덧그리기 층에 빈 텍스트 상자(점선 테두리 — sketch-text.tsx)를 보인다.
//  - 틀이 pointerdown 기본 동작을 막아도 입력 칸 포커스는 TextEditor 가 열릴 때 스스로 옮긴다(포커스는 누르기의 기본 동작에 기대지 않는다).
//    쓰는 중의 바깥 누르기는 TextEditor 가 가로채기 단계에서 먼저 받아 끝내기만 한다(새 상자를 시작하지 않는다).
import type { ToolId } from "../app/app-store.ts";
import { pageSpaceSize, type Point } from "../core/coords.ts";
import { pageToVisible, visibleToPage } from "../core/object-panel.ts";
import type { TextObject } from "../core/objects.ts";
import type { GestureCtx } from "./object-gesture.ts";
import { startNewText } from "./text-editing.ts";
import type { ToolHandler, ToolSession } from "./tool-pointer.ts";

/** 끈 자리(보이는 쪽에서 왼쪽·위 — 쪽 공간)와 가로 길이(pt) */
export function draggedBox(a: Point, b: Point, ctx: Pick<GestureCtx, "geometry">): { at: Point; widthPt: number } {
  const g = ctx.geometry;
  const size = pageSpaceSize(g);
  const va = pageToVisible(a, size, g.rotation), vb = pageToVisible(b, size, g.rotation);
  const at = visibleToPage({ x: Math.min(va.x, vb.x), y: Math.min(va.y, vb.y) }, size, g.rotation);
  return { at, widthPt: Math.abs(vb.x - va.x) * g.userUnit };
}

function begin(ctx: GestureCtx, _tool: ToolId, at: Point): ToolSession {
  const { draft } = ctx.host;
  const flow = ctx.host.text?.flow;
  let last = at;
  const shown = (passed: boolean): TextObject | null => {
    if (!passed || flow === undefined) return null;
    const box = draggedBox(at, last, ctx);
    return flow.begin(ctx.page, box.at, box.widthPt)?.base ?? null;
  };
  return {
    move(points, _shift, passed) {
      last = points.at(-1) ?? last;
      draft.set(ctx.page, shown(passed));
    },
    finish(_shift, passed) {
      draft.set(ctx.page, null);
      if (flow === undefined) return;
      const box = passed ? draggedBox(at, last, ctx) : { at, widthPt: null };
      startNewText(ctx.host, flow.begin(ctx.page, box.at, box.widthPt));
    },
    cancel() {
      draft.set(ctx.page, null);
    },
  };
}

export const textTool: ToolHandler = { tools: new Set<ToolId>(["text"]), begin };
