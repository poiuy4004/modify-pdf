// 서명 그리기 칸(3단계 과제 17): 480×180 CSS px 캔버스에 포인터(마우스·펜·터치)로 그린다.
//  - 누르면 포인터를 칸에 붙잡는다(setPointerCapture — 칸 밖으로 나가도 획이 이어지고, 점은 칸 가장자리로 죈다). 떼거나·취소되거나·붙잡힘을
//    잃으면 그 획까지를 받는다(그린 것을 잃지 않는다). 펜·빠른 마우스의 합친 이동(getCoalescedEvents)도 모두 받는다.
//  - 마우스는 왼쪽 단추만. 터치로 그려도 화면이 움직이지 않게 touch-action: none(CSS).
//  - 점 수는 서명 전체에 과제 13 의 획 상한(INK_MAX_POINTS)을 건다. 넘으면 더 받지 않고 "획이 너무 길어 여기까지만 그렸습니다"를 한 번 보인다.
//  - 고해상도 화면에서 선명하게: 캔버스 화소 = CSS 크기 × devicePixelRatio, 그릴 때 그 배율로 늘린다(화면 배율이 바뀌면 다시 그린다).
//  - 선 굵기는 넣은 결과와 같은 비율(padLineWidth — 넣으면 서명 상자가 150pt 로 줄거나 늘고 선은 2pt: 과제 17 수정 1회차, 검토 Minor 6).
//    그리는 동안 상자가 커지면 굵기가 바뀌므로 그때는 칸 전체를 다시 그린다.
//  - 칸은 role="img"(이름 "서명 그리기 칸")이고 포커스를 받지 않는다 — 키보드 사용자는 글자로·그림 올리기 탭을 쓴다(아래 안내).
// 브라우저 API 근거: 설치본 lib.dom.d.ts 의 MDN 설명(setPointerCapture·getCoalescedEvents·lostpointercapture·devicePixelRatio).
import { useEffect, useRef, useState, type ComponentProps, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { padPoint, pointRoom, type PadSize } from "../core/signature-ink.ts";
import { padLineWidth } from "../app/signature-place.ts";
import { INK_TOO_LONG_TEXT } from "./ink-tool.ts";
import { SIGNATURE_KEYBOARD_HINT, SIGNATURE_PAD_LABEL } from "./signature-logic.ts";
import { useDevicePixelRatio } from "./useDevicePixelRatio.ts";

export const SIGNATURE_PAD: PadSize = Object.freeze({ width: 480, height: 180 });

interface Props {
  readonly strokes: readonly (readonly number[])[];
  /** 획 하나를 다 그렸다 */
  readonly onStroke: (stroke: number[]) => void;
  readonly onClear: () => void;
}

interface Live {
  readonly id: number;
  readonly points: number[];
  full: boolean;
}

/** 선 하나(점 하나면 둥근 점) */
function drawStroke(c: CanvasRenderingContext2D, s: readonly number[]): void {
  if (s.length < 2) return;
  c.beginPath();
  if (s.length === 2) {
    c.arc(s[0]!, s[1]!, c.lineWidth / 2, 0, Math.PI * 2);
    c.fill();
    return;
  }
  c.moveTo(s[0]!, s[1]!);
  for (let i = 2; i + 1 < s.length; i += 2) c.lineTo(s[i]!, s[i + 1]!);
  c.stroke();
}

function context(canvas: HTMLCanvasElement | null, dpr: number, lineWidth: number): CanvasRenderingContext2D | null {
  const c = canvas?.getContext("2d") ?? null;
  if (c === null || canvas === null) return null;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.lineWidth = lineWidth;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.strokeStyle = c.fillStyle = getComputedStyle(canvas).color;
  return c;
}

/** 칸 전체를 그 굵기로 다시 그린다 */
function redraw(c: CanvasRenderingContext2D, strokes: readonly (readonly number[])[]): void {
  c.clearRect(0, 0, SIGNATURE_PAD.width, SIGNATURE_PAD.height);
  for (const s of strokes) drawStroke(c, s);
}

/** 이벤트 → 칸 점(CSS 크기가 줄어 보여도 480×180 좌표로) */
function padAt(canvas: HTMLCanvasElement, e: { clientX: number; clientY: number }): { x: number; y: number } {
  const r = canvas.getBoundingClientRect();
  const kx = r.width > 0 ? SIGNATURE_PAD.width / r.width : 1;
  const ky = r.height > 0 ? SIGNATURE_PAD.height / r.height : 1;
  return padPoint((e.clientX - r.left) * kx, (e.clientY - r.top) * ky, SIGNATURE_PAD);
}

export function SignaturePad({ strokes, onStroke, onClear }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef<Live | null>(null);
  const [full, setFull] = useState(false);
  const dpr = useDevicePixelRatio();
  useEffect(() => {
    const c = context(ref.current, dpr, padLineWidth(strokes));
    if (c !== null) redraw(c, strokes);
    if (strokes.length === 0) setFull(false);
  }, [strokes, dpr]);
  const handlers = usePadPointer(ref, live, strokes, dpr, onStroke, () => setFull(true));
  return (
    <div className="signature-pad">
      <canvas ref={ref} className="signature-pad__canvas" width={Math.round(SIGNATURE_PAD.width * dpr)} height={Math.round(SIGNATURE_PAD.height * dpr)}
        role="img" aria-label={SIGNATURE_PAD_LABEL} {...handlers} />
      <div className="signature-pad__row">
        <p className="signature-dialog__hint">{SIGNATURE_KEYBOARD_HINT}</p>
        <button type="button" className="btn" aria-disabled={strokes.length === 0 || undefined} onClick={() => strokes.length > 0 && onClear()}>지우기</button>
      </div>
      {full && <p className="signature-dialog__hint" role="status">{INK_TOO_LONG_TEXT}</p>}
    </div>
  );
}

/** 움직임 하나: 합친 이동까지 점을 잇고(상한에서 멈춤) 새 토막을 그린다. 상자가 커져 굵기가 바뀌었으면 칸 전체를 다시 그린다 */
function extendLive(canvas: HTMLCanvasElement, l: Live, strokes: Props["strokes"], dpr: number, e: ReactPointerEvent, onFull: () => void): void {
  const list = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [];
  const from = l.points.length;
  for (const pe of list.length > 0 ? list : [e]) {
    if (pointRoom([...strokes, l.points]) === 0) {
      l.full = true;
      onFull();
      break;
    }
    const p = padAt(canvas, pe);
    l.points.push(p.x, p.y);
  }
  if (l.points.length === from) return;
  const all = [...strokes, l.points];
  const width = padLineWidth(all);
  const c = context(canvas, dpr, width);
  if (c === null) return;
  if (width !== padLineWidth([...strokes, l.points.slice(0, from)])) redraw(c, all);
  else drawStroke(c, l.points.slice(Math.max(0, from - 2)));
}

type PadHandlers = Pick<ComponentProps<"canvas">, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onLostPointerCapture">;

/** 누르기·움직임·떼기. 그리는 동안의 획은 캔버스에 바로 잇고, 다 그리면 onStroke 로 넘긴다 */
function usePadPointer(
  ref: RefObject<HTMLCanvasElement | null>, live: RefObject<Live | null>, strokes: Props["strokes"], dpr: number,
  onStroke: (s: number[]) => void, onFull: () => void,
): PadHandlers {
  const end = (e: ReactPointerEvent) => {
    const l = live.current;
    if (l === null || l.id !== e.pointerId) return;
    live.current = null;
    onStroke(l.points);
  };
  return {
    onPointerDown(e) {
      const canvas = ref.current;
      if (canvas === null || live.current !== null || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.preventDefault();
      if (pointRoom(strokes) === 0) return onFull();
      canvas.setPointerCapture(e.pointerId);
      const p = padAt(canvas, e);
      live.current = { id: e.pointerId, points: [p.x, p.y], full: false };
      const c = context(canvas, dpr, padLineWidth(strokes.length === 0 ? [] : [...strokes, live.current.points]));
      if (c !== null) drawStroke(c, [p.x, p.y]);
    },
    onPointerMove(e) {
      const l = live.current, canvas = ref.current;
      if (l === null || canvas === null || l.id !== e.pointerId || l.full) return;
      extendLive(canvas, l, strokes, dpr, e, onFull);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  };
}
