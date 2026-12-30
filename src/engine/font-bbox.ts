// 글꼴 상자(5단계 B1 과제 2 — 계획 D5): 글꼴 사전의 /FontBBox 를 1/1000 글자 공간(폭과 같은 단위)으로 읽는다. 가리기의 글자 판정 상자가 쓴다.
// 단순 글꼴 = /FontDescriptor /FontBBox, Type0 = /DescendantFonts[0] 의 서술자, Type3 = 글꼴 사전의 /FontBBox 를 /FontMatrix 로 옮기고 1000 배.
// 근거가 없으면(4개 유한 수가 아님·넓이 0·Type3 행렬이 6개 유한 수가 아님) null — 부르는 쪽이 대체 상자를 쓴다.
// pdf-lib 설치본(2.11.1) 확인: PDFArray.size()·get(i)(src/core/objects/PDFArray.ts), PDFContext.lookup(src/core/PDFContext.ts — 참조가 아니면 그대로).
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { dictAt, get, nameOf, numbersOf } from "./line-font-dict.ts";

export type FontBBox = readonly [number, number, number, number];

/** 배열에서 꼭 n 개의 유한 수. 아니면 null */
function exactNumbers(ctx: PDFContext, raw: unknown, n: number): number[] | null {
  if (!(raw instanceof PDFArray) || raw.size() !== n) return null;
  const v = numbersOf(ctx, raw);
  return v.every((x): x is number => x !== null) ? v : null;
}

/** 네 점의 경계 상자. 유한하지 않거나 넓이가 0 이면 null */
function boxOf(xs: readonly number[], ys: readonly number[]): FontBBox | null {
  const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
  return b.every(Number.isFinite) && b[0] < b[2] && b[1] < b[3] ? b : null;
}

/** 글꼴 사전 font 의 글꼴 상자(1/1000 글자 공간 [x0, y0, x1, y1], x0 < x1·y0 < y1). 근거가 없으면 null */
export function readFontBBox(ctx: PDFContext, font: PDFDict): FontBBox | null {
  const subtype = nameOf(ctx, font, "Subtype");
  if (subtype === "Type3") {
    const b = exactNumbers(ctx, get(ctx, font, "FontBBox"), 4);
    const m = exactNumbers(ctx, get(ctx, font, "FontMatrix"), 6);
    if (b === null || m === null) return null;
    const [a, bb, c, d, e, f] = m as [number, number, number, number, number, number];
    const corners = [[b[0]!, b[1]!], [b[2]!, b[1]!], [b[0]!, b[3]!], [b[2]!, b[3]!]] as const;
    return boxOf(corners.map(([x, y]) => (a * x + c * y + e) * 1000), corners.map(([x, y]) => (bb * x + d * y + f) * 1000));
  }
  let owner: PDFDict | undefined = font;
  if (subtype === "Type0") {
    const kids = get(ctx, font, "DescendantFonts");
    const kid = kids instanceof PDFArray && kids.size() > 0 ? ctx.lookup(kids.get(0)) : undefined;
    owner = kid instanceof PDFDict ? kid : undefined;
  }
  const b = exactNumbers(ctx, get(ctx, dictAt(ctx, owner, "FontDescriptor"), "FontBBox"), 4);
  return b === null ? null : boxOf([b[0]!, b[2]!], [b[1]!, b[3]!]);
}
