// 기존 그림 층(5단계 A 과제 6 — 계획 D18·D19, 개정 1 D18′). 개체 손잡이 위에 둔다(그림 고름과 개체 고름은 함께 있지 않다 — D16).
//  - 고친 그림(옮김·크기·돌림·갈기)의 결과 사각형 네 모서리에 L 자 표시(MARK_CORNER_PX, 선 2px). "편집 표시 보기"가 꺼지면 숨긴다. 지운 그림은 표시하지 않는다.
//  - 고른 그림: 결과 사각형 윤곽 + 손잡이(옮길 수 없는 그림은 윤곽만, 옮기기만 되는 그림은 크기·돌리기 손잡이 없이), 클립 상자에 걸린 그림은 그 상자를 옅게.
//  - 끄는 동안·판정 동안: 윤곽과 손잡이가 끈 자리로(점선 — 그림 화소는 원래 자리. 받을 수 없는 자리는 경고색), 판정 동안은 손잡이를 숨기고
//    윤곽 가운데 200ms 지연 스피너(LineHitWait — useDelayGate).
// 도형은 모두 aria-hidden(키보드는 ImageDrawElements, 상태는 스피너의 숨은 문구가 전한다).
import { memo } from "react";
import { IMAGE_TEXT } from "../app/image-edit-text.ts";
import { applyMatrix, type Box, type Matrix, type Point } from "../core/coords.ts";
import { MARK_CORNER_PX } from "../core/image-edit-limits.ts";
import { handlePoint } from "../core/object-drag.ts";
import type { Handle } from "../core/object-geometry.ts";
import { cursorForDirection, rotateHandlePoint } from "../core/object-layer-geometry.ts";
import type { Frame } from "../core/objects.ts";
import type { ImageBusy } from "./image-draw-busy.ts";
import { cornerMarkPath, layerQuad, markedEdit, type ImageTarget } from "./image-draw-view.ts";
import type { ImageView } from "./image-gesture.ts";
import { LineHitWait } from "./LineHitWait.tsx";
import { useLineMarksOn } from "./line-marks-pref.ts";
import type { ImageDrawing } from "./useImageDrawing.ts";
import { ROTATE_GAP_PX } from "./ObjectHandles.tsx";

interface Props {
  readonly width: number;
  readonly height: number;
  /** 쪽 공간 → 층 px(layerMatrix) */
  readonly matrix: Matrix;
  /** 쪽 위에 보이는 그림(지운 그림·넓이 없는 그림 뺌) */
  readonly targets: readonly ImageTarget[];
  readonly selected: number | null;
  readonly preview: ImageView["drag"];
  readonly busy: ImageBusy | null;
  readonly marksOn: boolean;
  /** 쪽 상자(사용자 공간). 결과 사각형은 쪽 회전을 받지 않는다(갈기 맞춤은 편집의 fitRotation — 손잡이 상자는 targets 의 frame 이 이미 회전을 반영) */
  readonly box: Box;
}

const HANDLES: readonly Handle[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
const pts = (q: readonly Point[]): string => q.map((p) => `${p.x},${p.y}`).join(" ");

/** 클립 상자(사용자 공간)의 층 px 꼭짓점 */
function clipQuad(clip: Box, box: Box, m: Matrix): Point[] {
  const [x0, y0, x1, y1] = [clip[0] - box[0], clip[1] - box[1], clip[2] - box[0], clip[3] - box[1]];
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }].map((p) => applyMatrix(m, p));
}

function Handles({ frame, matrix }: { frame: Frame; matrix: Matrix }) {
  const c = applyMatrix(matrix, { x: frame.cx, y: frame.cy });
  const top = applyMatrix(matrix, handlePoint(frame, "n"));
  const rot = rotateHandlePoint(frame, matrix, ROTATE_GAP_PX);
  return (
    <>
      <svg className="object-handles__stem" aria-hidden="true" focusable="false"><line x1={top.x} y1={top.y} x2={rot.x} y2={rot.y} /></svg>
      {HANDLES.map((h) => {
        const p = applyMatrix(matrix, handlePoint(frame, h));
        return <div key={h} className="object-handle" data-image-handle={h} aria-hidden="true" style={{ left: p.x, top: p.y, cursor: cursorForDirection({ x: p.x - c.x, y: p.y - c.y }) }} />;
      })}
      <div className="object-handle object-handle--rotate" data-image-handle="rotate" aria-hidden="true" style={{ left: rot.x, top: rot.y, cursor: "grab" }} />
    </>
  );
}

interface SelectedProps extends Omit<Props, "targets" | "selected" | "marksOn"> { readonly target: ImageTarget }

/** 고른 그림의 윤곽·클립 상자·손잡이(끄는 동안·판정 동안은 그 자리로) */
function Selected({ target, matrix, preview, busy, box, width, height }: SelectedProps) {
  const drag = preview !== null && preview.draw === target.info.draw ? preview.result : null;
  const judging = busy !== null && busy.draw === target.info.draw;
  const q = layerQuad(target, drag?.delta ?? (judging ? busy.delta : null), box, matrix);
  const { transform } = target.info.abilities;
  const clip = target.info.clip.kind === "rect" && transform !== "none" ? clipQuad(target.info.clip.box, box, matrix) : null;
  const moving = drag !== null || judging;
  const cls = `image-draw__over${moving ? " image-draw__over--moving" : ""}${drag?.blocked != null ? " image-draw__over--blocked" : ""}`;
  return (
    <>
      <svg className="image-draw__svg" width={width} height={height} aria-hidden="true" focusable="false">
        {clip !== null && <polygon className="image-draw__clip" points={pts(clip)} />}
        <polygon className="object-handles__under" points={pts(q)} />
        <polygon className={cls} points={pts(q)} />
      </svg>
      {!judging && (transform === "free" || transform === "inside-clip") && <Handles frame={drag?.frame ?? target.frame} matrix={matrix} />}
    </>
  );
}

function ImageDrawLayerImpl(p: Props) {
  const { targets, selected, busy, matrix, box, marksOn, width, height } = p;
  const chosen = selected === null ? undefined : targets.find((t) => t.info.draw === selected);
  const marks = marksOn ? targets.filter((t) => markedEdit(t.edit)).map((t) => cornerMarkPath(layerQuad(t, null, box, matrix), MARK_CORNER_PX)).join("") : "";
  // 막대가 시작한 판정(quiet)은 막대가 단추 안에 표시한다 — 여기서는 가운데 스피너를 그리지 않는다
  const busyTarget = busy === null || busy.quiet === true ? undefined : targets.find((t) => t.info.draw === busy.draw);
  const center = busyTarget === undefined ? null : centerOf(layerQuad(busyTarget, busy!.delta, box, matrix));
  return (
    <div className="image-draw-layer">
      {marks !== "" && (
        <svg className="image-draw__svg image-draw__marks" width={width} height={height} aria-hidden="true" focusable="false">
          <path className="image-draw__mark-under" d={marks} />
          <path className="image-draw__mark" d={marks} />
        </svg>
      )}
      {chosen !== undefined && <Selected target={chosen} {...p} />}
      <LineHitWait at={center} label={IMAGE_TEXT.judging} />
    </div>
  );
}

const centerOf = (q: readonly Point[]): Point => ({ x: q.reduce((s, p) => s + p.x, 0) / q.length, y: q.reduce((s, p) => s + p.y, 0) / q.length });

export const ImageDrawLayer = memo(ImageDrawLayerImpl);

interface OverlayProps { readonly img: ImageDrawing; readonly width: number; readonly height: number; readonly matrix: Matrix; readonly box: Box }

/** 개체 층의 한 자리에 두는 그림 층 묶음: 그림 층(편집 표시 보기를 따른다), 목록을 기다리는 누른 자리 스피너, 목록 읽기 실패 문구 */
export function ImageDrawOverlay({ img, width, height, matrix, box }: OverlayProps) {
  const marksOn = useLineMarksOn();
  if (img.images === null) return null;
  const { selected, busy } = img.images;
  return (
    <>
      <ImageDrawLayer width={width} height={height} matrix={matrix} targets={img.targets} selected={selected} preview={img.view.drag} busy={busy} marksOn={marksOn} box={box} />
      <LineHitWait at={img.view.wait} label={IMAGE_TEXT.listLoading} />
      <ImageListFailed failed={img.view.failed} />
    </>
  );
}

/** 누른 뒤 그림 목록을 읽지 못했다: 누른 자리(층 px)에 문구와 [다시 시도](개정 1 D18′) */
export function ImageListFailed({ failed }: { readonly failed: ImageView["failed"] }) {
  if (failed === null) return null;
  return (
    <div className="image-list-failed" data-object-layer-skip="" style={{ left: failed.at.x, top: failed.at.y }}>
      <span role="status" aria-live="polite">{IMAGE_TEXT.listFailed}</span>
      <button type="button" className="image-list-failed__retry" onClick={failed.retry}>{IMAGE_TEXT.retry}</button>
    </div>
  );
}
