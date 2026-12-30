// 5단계 C 과제 17: verify:forms 자식의 화소 사실 — c5(채운 칸 위젯 사각형 2px 여유 밖 화소 차 0)·c6(굳힌 결과와 채운 결과의 쪽마다 화소 차).
// 그리기는 화면과 같은 해석기(PDF.js legacy — 시험 도우미 rasterPage·diffPixels). Chrome 단계(chrome-stage.mjs)는 위젯 밖만 세는 가림이 없어 쓰지 않는다(보고에 적음).
import { diffPixels, rasterPage } from "../../src/engine/test-support/pdfjs-raster.ts";

/** 문서마다 그리는 쪽 수 상한(표본이 커도 이 PC 를 지킨다) */
export const PIXEL_PAGES = 4;
const MARGIN = 2;

/** 위젯 사각형(쪽 공간) → 화소 상자(회전·보이는 영역 반영, 2px 여유) */
function pixelBox(raster, rect) {
  const pts = [[rect[0], rect[1]], [rect[2], rect[1]], [rect[0], rect[3]], [rect[2], rect[3]]].map(([x, y]) => raster.pixelOf(x, y));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs) - MARGIN, Math.min(...ys) - MARGIN, Math.max(...xs) + 1 + MARGIN, Math.max(...ys) + 1 + MARGIN];
}

/** 쪽 번호(0부터)들 가운데 앞 PIXEL_PAGES 개 */
const firstPages = (pages) => [...new Set(pages)].sort((a, b) => a - b).slice(0, PIXEL_PAGES);

/** c5: 바꾼 칸 위젯이 있는 쪽마다 기준(채우지 않은 다시 쓰기)과 채운 결과의 위젯 밖 화소 차. rects = [{ page, rect }](바꾼 칸의 위젯) */
export async function outsideDiffs(baseBytes, filledBytes, rects) {
  const out = [];
  for (const page of firstPages(rects.map((r) => r.page))) {
    const a = await rasterPage(baseBytes, page + 1), b = await rasterPage(filledBytes, page + 1);
    const boxes = rects.filter((r) => r.page === page).map((r) => pixelBox(b, r.rect));
    const inside = (px, py) => boxes.some(([x0, y0, x1, y1]) => px >= x0 && px <= x1 && py >= y0 && py <= y1);
    out.push({ page: page + 1, outside: diffPixels(a, b, inside) });
  }
  return out;
}

/** c6: 위젯이 있는 쪽마다 굳힌 결과와 채운 결과의 화소 차(쪽 전체) */
export async function flattenDiffs(filledBytes, flatBytes, pages) {
  const out = [];
  for (const page of firstPages(pages)) out.push(diffPixels(await rasterPage(filledBytes, page + 1), await rasterPage(flatBytes, page + 1)));
  return out;
}
