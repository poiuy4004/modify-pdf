// 형광펜·밑줄·취소선 도구의 영역 칠하기(3단계 과제 16, 스펙 4.6). 글자가 없는 곳에서 끌면 덧그리기 층에 반투명 사각형이 보이고, 놓으면
// 그 영역의 글자 표시 하나를 넣는다(objects.add 한 번 — 이력 한 칸). 글자(span) 위 누르기는 이 처리기가 받지 않는다(yields): 브라우저 글
// 선택이 맡고, 놓을 때 mark-select.ts 가 선택으로 넣는다.
//  - 문턱(3px)보다 작게 끌면 아무것도 넣지 않는다. 끈 영역의 한 축이 0.5 단위 미만이면(넓이 0 — 덧붙임 A7) 넣지 않고 한 번 읽는다.
//  - 끄는 동안의 사각형은 어느 도구든 형광펜 모양(반투명 채움 — 곱하기)이고 색은 그 도구의 기본 색이다. 놓은 뒤는 그 도구의 모양.
//  - 꼭짓점 차례는 보이는 방향(quadFromArea — 돌린 쪽에서도 밑줄이 화면 아래 변에 선다).
//  - 도구는 켜진 채로 남는다(STICKY_TOOLS). 넣은 표시는 고르지 않는다(그리기 도구와 같다).
//  - 넣지 못하면 까닭을 알린다(덧붙임 A9). 여러 쪽을 한 번에 넣는 것(insertMarks)은 글 선택 길과 표시 막대가 함께 쓴다.
import type { ToolId } from "../app/app-store.ts";
import { insertFailedText } from "../app/object-text.ts";
import type { PageGeometry, Point } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { quadFromArea, quadsFromGlyphRects, type GlyphRect } from "../core/mark-geometry.ts";
import { objectLabel, type MarkObject, type MarkStyle, type ObjectId } from "../core/objects.ts";
import type { ObjectHost } from "./object-host.ts";
import { onGlyph, type GestureCtx } from "./object-gesture.ts";
import { addOrReport } from "./insert-object.ts";
import { getToolDefaults } from "./tool-defaults.ts";
import type { ToolHandler, ToolSession } from "./tool-pointer.ts";

/** 끈 영역이 너무 얇아 넣지 않았을 때 읽는 글(host.status) */
export const MARK_AREA_EMPTY_TEXT = "칠할 영역이 너무 얇아 넣지 않았습니다";

/** 글자 표시 도구 → 모양 */
export const MARK_TOOL_STYLE: Readonly<Partial<Record<ToolId, MarkStyle>>> = { highlight: "highlight", underline: "underline", strike: "strike" };

export const MARK_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(["highlight", "underline", "strike"]);

/** 지금 도구 기본값의 그 모양 색 */
export const markColor = (style: MarkStyle): string => getToolDefaults().mark[style];

function begin(ctx: GestureCtx, tool: ToolId, at: Point): ToolSession {
  const { host, page } = ctx;
  const style = MARK_TOOL_STYLE[tool] ?? "highlight";
  const color = markColor(style);
  const rotation = ctx.geometry.rotation;
  let last = at;
  const sketch = (): MarkObject | null => {
    const quads = quadFromArea(at, last, rotation);
    return quads.length === 0 ? null : { kind: "mark", style: "highlight", quads, color };
  };
  return {
    move(points, _shift, passed) {
      last = points.at(-1) ?? last;
      host.draft.set(page, passed ? sketch() : null);
    },
    finish(_shift, passed) {
      host.draft.set(page, null);
      if (!passed) return;
      const quads = quadFromArea(at, last, rotation);
      if (quads.length === 0) return host.status(MARK_AREA_EMPTY_TEXT);
      if (addOrReport(host, page, { kind: "mark", style, quads, color }) !== null) host.objects.select(null, []);
    },
    cancel() {
      host.draft.set(page, null);
    },
  };
}

export const markTool: ToolHandler = { tools: MARK_TOOLS, begin, yields: onGlyph };

/** 한 쪽에서 모은 선택 사각형(그 쪽 개체 층 기준 px — 조각마다 보이는 글 각)과 그 쪽의 기하 */
export interface PageRects {
  readonly page: PageId;
  readonly rects: readonly GlyphRect[];
  readonly geometry: PageGeometry;
  readonly scale: number;
}

/** 쪽마다 글자 표시 하나(같은 각·같은 줄 합침 — quadsFromGlyphRects). 사각 영역이 없는 쪽은 빼고, 문서 차례(order)로 둔다 */
export function marksFromPages(pages: readonly PageRects[], order: readonly PageId[], style: MarkStyle, color: string): { page: PageId; obj: MarkObject }[] {
  const rank = new Map(order.map((p, i) => [p, i]));
  return pages
    .map((p) => ({ page: p.page, quads: quadsFromGlyphRects(p.rects, p.geometry, p.scale) }))
    .filter((p) => p.quads.length > 0)
    .sort((a, b) => (rank.get(a.page) ?? Infinity) - (rank.get(b.page) ?? Infinity))
    .map(({ page, quads }) => ({ page, obj: { kind: "mark", style, quads, color } }));
}

/** 글자 표시 여럿(쪽마다 하나)을 한 번에 넣는다 — 이력 한 칸(objects.addAcross). 거절되면 까닭을 알리고 빈 배열 */
export function insertMarks(host: Pick<ObjectHost, "objects" | "report">, items: readonly { page: PageId; obj: MarkObject }[]): ObjectId[] {
  if (items.length === 0) return [];
  const ids = host.objects.addAcross(items);
  if (ids.length === 0) host.report(host.objects.blockReason() ?? insertFailedText(objectLabel(items[0]!.obj)));
  return ids;
}
