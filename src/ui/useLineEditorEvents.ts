// 줄 입력 칸(LineEditor — 4단계 A 과제 13)의 바깥 사건·화면 재기:
//  - useLineOutside: 칸 밖 누르기·포커스 이탈로 끝내기(3단계 useOutsideFinish 의 꼴). 문서 영역 안의 누르기는 끝내기만 하고 삼킨다(가로채기
//    단계 — 도구 틀·줄 두 번 누르기가 새로 시작하지 않게). 조합 중이거나 쓰는 중(editing·judging)이 아니면(끝내는 중·거절·실패) 끝내지 않는다.
//    속성 패널의 줄 서식 묶음([data-line-format] — 4단계 B 과제 10, D22)은 칸 안쪽으로 본다: 입력 중 서식을 바꿔도 칸이 닫히지 않는다.
//  - useCoverColor: 지금 보이는 쪽 캔버스에서 줄 상자 둘레 2 CSS px 띠의 화소를 읽어 가리개 색을 정한다(line-cover.ts — 자리·그림이 바뀔
//    때마다). 캔버스를 얻지 못하거나 읽지 못하면 반투명 흰. 띠가 캔버스 밖이면 안쪽으로 자른다.
//  - useInputWidth: 칸 너비 = max(상자, 글 + 2em), 쪽 끝까지(line-editor-geometry.ts editorWidth).
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { COVER_FALLBACK, coverColor, ringOf } from "./line-cover.ts";
import { editorWidth } from "./line-editor-geometry.ts";
import { insideFormatGroup } from "./line-format-view.ts";
import type { LayerRect } from "./line-hit.ts";

const PANE = "[data-doc-pane]";
/** 가리개 색을 읽는 띠의 폭(CSS px — 계획 D19) */
const COVER_BAND_PX = 2;

/** 칸 밖 누르기·포커스 이탈 → finish. canFinish: 지금 끝내기를 시작해도 되는가(조합 중이 아니고 쓰는 중) */
export function useLineOutside(rootRef: RefObject<HTMLElement | null>, canFinish: () => boolean, finish: () => void): void {
  useEffect(() => {
    const inside = (t: EventTarget | null) =>
      t instanceof Node && (rootRef.current?.contains(t) === true || insideFormatGroup(t instanceof Element ? t : null));
    const down = (e: PointerEvent) => {
      if (inside(e.target)) return;
      if (e.target instanceof Element && e.target.closest(PANE) !== null) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (canFinish()) finish();
    };
    const focusout = (e: FocusEvent) => {
      const to = e.relatedTarget;
      if (!inside(e.target) || to === null || inside(to) || !canFinish()) return;
      finish();
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("focusout", focusout, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("focusout", focusout, true);
    };
  }, [rootRef, canFinish, finish]);
}

/** 캔버스의 둘레 띠 → 가리개 색. rect = 줄 상자의 층 px 사각형(돌린 쪽은 네 꼭짓점을 덮는 상자), layerWidth = 층(쪽 상자) 폭 */
function readCover(canvas: HTMLCanvasElement | null, rect: LayerRect, layerWidth: number): string {
  if (canvas === null || layerWidth <= 0 || canvas.width === 0) return COVER_FALLBACK;
  const r = canvas.width / layerWidth;
  const band = Math.max(1, Math.round(COVER_BAND_PX * r));
  const ix = Math.round(rect.left * r), iy = Math.round(rect.top * r), iw = Math.round(rect.width * r), ih = Math.round(rect.height * r);
  const x0 = Math.max(0, ix - band), y0 = Math.max(0, iy - band);
  const x1 = Math.min(canvas.width, ix + iw + band), y1 = Math.min(canvas.height, iy + ih + band);
  if (x1 <= x0 || y1 <= y0) return COVER_FALLBACK;
  try {
    const img = canvas.getContext("2d")?.getImageData(x0, y0, x1 - x0, y1 - y0);
    if (img === undefined) return COVER_FALLBACK;
    return coverColor(ringOf(img.data, img.width, img.height, { x: ix - x0, y: iy - y0, w: iw, h: ih }));
  } catch {
    return COVER_FALLBACK;
  }
}

/**
 * 가리개 색: 칸을 열 때, 자리가 바뀔 때, 보이는 그림이 바뀔 때(drawn — 그림의 내용 판: 캔버스가 아직 없던 쪽에 그림이 오거나 미리보기가
 * 바뀜, 과제 13 수정 1 Minor 5) 읽는다. 둘레 띠는 줄 상자 밖이라 고친 글이 그려진 그림에서 읽어도 바탕색이다
 */
export function useCoverColor(canvasOf: () => HTMLCanvasElement | null, rect: LayerRect, layerWidth: number, drawn: string | null): string {
  const [color, setColor] = useState(COVER_FALLBACK);
  const { left, top, width, height } = rect;
  useLayoutEffect(() => {
    setColor(readCover(canvasOf(), { left, top, width, height }, layerWidth));
    // canvasOf 는 그릴 때마다 새 함수다 — 자리·그림이 바뀔 때만 다시 읽는다(의존에 넣지 않는다)
  }, [left, top, width, height, layerWidth, drawn]);
  return color;
}

/** 칸 너비를 글에 맞춘다(오른쪽으로 자라고, 쪽 끝에서 멈춘 뒤에는 칸 안에서 가로로 흐른다) */
export function useInputWidth(ref: RefObject<HTMLInputElement | null>, value: string, font: string, boxWidth: number, em: number, room: number): void {
  const [fontsDone, setFontsDone] = useState(0);
  useEffect(() => {
    if (typeof document === "undefined" || document.fonts === undefined) return;
    const bump = () => setFontsDone((n) => n + 1);
    document.fonts.addEventListener("loadingdone", bump);
    return () => document.fonts.removeEventListener("loadingdone", bump);
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    el.style.width = "0px";
    const text = el.scrollWidth;
    el.style.width = `${editorWidth(boxWidth, text, em, room)}px`;
  }, [ref, value, font, boxWidth, em, room, fontsDone]);
}
