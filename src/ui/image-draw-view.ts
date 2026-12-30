// 기존 그림 화면(ImageDrawElements·ImageDrawLayer — 5단계 A 과제 6)의 순수 부분: 키보드 요소 이름(D20), 고를 수 있는 그림과 그 손잡이 상자,
// 고친 그림의 모서리 표시(D19) 경로. 좌표는 쪽 공간(상자·손잡이)과 층 px(표시 경로).
import { applyMatrix, type Box, type Matrix, type Point, type Rotation } from "../core/coords.ts";
import { imageFrame, imagePageMatrix, isFlatImage } from "../core/image-drag.ts";
import type { ImageDrawInfo } from "../core/image-draw-info.ts";
import type { ImageEdit } from "../core/image-edits.ts";
import { classifyMatrix, effectiveMatrix, mulM, placeInPage, quadOf } from "../core/image-matrix.ts";
import type { Frame } from "../core/objects.ts";

/** 키보드 요소 이름: "그림 n — 가로×세로"(픽셀) */
export function imageDrawLabel(n: number, info: ImageDrawInfo): string {
  return `그림 ${n} — ${info.width}×${info.height}`;
}

/** 쪽 위에 보이는 그림 하나: 목록 정보·편집·목록 안 차례(1 부터)·결과 행렬(쪽 공간)·손잡이 상자 */
export interface ImageTarget {
  readonly info: ImageDrawInfo;
  readonly edit: ImageEdit | undefined;
  readonly n: number;
  readonly frame: Frame;
}

/** 쪽 위에 보이는 그림(그리는 차례): 지운 그림·넓이 없는 그림(CTM 모름)은 뺀다 */
export function imageTargets(draws: readonly ImageDrawInfo[], edits: readonly ImageEdit[], box: Box, rotation: Rotation): ImageTarget[] {
  const out: ImageTarget[] = [];
  draws.forEach((info, i) => {
    const edit = edits.find((e) => e.draw === info.draw);
    if (edit?.removed === true || isFlatImage(info)) return;
    const m = imagePageMatrix(info, edit, box);
    if (classifyMatrix(m) === "degenerate") return;
    out.push({ info, edit, n: i + 1, frame: imageFrame(m, rotation) });
  });
  return out;
}

/** 모서리 표시를 하는 편집: 옮김·크기·돌림(delta)이나 갈기. 지운 그림은 쪽에 표시하지 않는다(D19) */
export function markedEdit(edit: ImageEdit | undefined): boolean {
  return edit !== undefined && edit.removed !== true && (edit.delta !== undefined || edit.replacement !== undefined);
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

/** 꼭짓점(둘레 차례) 마다 두 이웃 변을 따라 길이 len(변이 짧으면 변의 절반)의 L 자 — SVG 경로 */
export function cornerMarkPath(quad: readonly Point[], len: number): string {
  const n = quad.length;
  let d = "";
  for (let i = 0; i < n; i++) {
    const p = quad[i]!, prev = quad[(i + n - 1) % n]!, next = quad[(i + 1) % n]!;
    const toward = (q: Point): Point => {
      const l = Math.hypot(q.x - p.x, q.y - p.y);
      const k = l > 0 ? Math.min(len, l / 2) / l : 0;
      return { x: r2(p.x + (q.x - p.x) * k), y: r2(p.y + (q.y - p.y) * k) };
    };
    const a = toward(prev), b = toward(next);
    d += `M${a.x},${a.y}L${r2(p.x)},${r2(p.y)}L${b.x},${b.y}`;
  }
  return d;
}

/** 그 그림의 결과 사각형(delta 가 있으면 이번 변환을 곱한 자리) — 층 px 꼭짓점 넷(m = 쪽 공간 → 층 px). 그림 층과 막대가 함께 쓴다 */
export function layerQuad(t: ImageTarget, delta: Matrix | null, box: Box, m: Matrix): Point[] {
  const page = delta === null ? imagePageMatrix(t.info, t.edit, box) : placeInPage(mulM(effectiveMatrix(t.info.ctm, t.edit), delta), box);
  return quadOf(page).map((p) => applyMatrix(m, p));
}

/** 그림 요소 층의 DOM(= Tab) 차례 한 칸: 그림 요소 또는 고른 그림의 막대 */
export type ImageFocusSlot = { readonly kind: "image"; readonly draw: number } | { readonly kind: "bar" };

/**
 * 그림 요소 층의 차례(과제 7 수정 1): 그림 요소는 그리는 차례, 고른 그림의 막대는 그 그림 요소 바로 뒤 — 고른 그림에서 Tab 을 누르면
 * 다음 그림(포커스 = 고름이라 고름이 바뀐다)이 아니라 그 그림의 막대로 간다. 고른 그림이 쪽 위 요소가 아니면(넓이 없는 그림) 막대는 맨 뒤,
 * 고른 그림이 없으면 막대 칸이 없다
 */
export function imageFocusOrder(draws: readonly number[], selected: number | null): ImageFocusSlot[] {
  const out: ImageFocusSlot[] = [];
  for (const draw of draws) {
    out.push({ kind: "image", draw });
    if (draw === selected) out.push({ kind: "bar" });
  }
  if (selected !== null && !draws.includes(selected)) out.push({ kind: "bar" });
  return out;
}
