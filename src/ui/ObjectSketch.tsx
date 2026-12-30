// 덧그리기 층(3단계 과제 12, 계획 설계 결정 21·22): 보이는 캔버스 그림에 아직 없는 개체(sketchTargets)와 끄는 중인 개체를 캔버스 위에 그린다.
// 그리는 순서(아래 → 위)를 지키려고 같은 매체끼리 이어진 묶음마다 요소 하나: 보통 SVG(도형·선·그리기·밑줄·취소선·메모), 곱하기 섞기
// SVG(형광펜 — SVG 안의 섞기는 브라우저마다 SVG 안에서만 섞일 수 있어 SVG 요소째 섞는다), 이미지는 개체마다 <canvas>(AssetStore 의
// ImageBitmap — blob: 주소를 쓰지 않아 CSP img-src 를 바꾸지 않는다). 텍스트는 개체마다 글자 요소(sketch-text.tsx — 과제 15, 등록한 보유 글꼴).
// 포인터는 받지 않는다(개체 요소·손잡이가 받는다). 스크린 리더에는 숨긴다(개체 요소가 이름을 준다).
import { memo, useLayoutEffect, useReducer, useRef, useSyncExternalStore, type CSSProperties } from "react";
import type { Matrix, Rotation } from "../core/coords.ts";
import { matrixScale, objectHitRect } from "../core/object-layer-geometry.ts";
import type { ImageObject, TextObject } from "../core/objects.ts";
import type { ObjectHost, PageItem } from "./object-host.ts";
import { SketchShape, blendsMultiply } from "./sketch-shapes.tsx";
import { SketchText } from "./sketch-text.tsx";
import { useDevicePixelRatio } from "./useDevicePixelRatio.ts";
import { sketchBitmaps } from "./sketch-bitmaps.ts";
import "./Skeleton.css";

/** 이미지 캔버스 한 변의 화소 상한(큰 배율에서 메모리가 터지지 않게 — 넘으면 줄여 그리고 CSS 로 늘린다) */
const MAX_IMAGE_CANVAS_PX = 4096;

interface Props {
  /** 층 크기(쪽 상자 px) */
  readonly width: number;
  readonly height: number;
  /** 쪽 공간 → 층 px(object-layer-geometry.ts layerMatrix) */
  readonly matrix: Matrix;
  readonly drawRotation: Rotation;
  /** 그릴 개체(그리는 순서) */
  readonly items: readonly PageItem[];
  readonly assets: ObjectHost["assets"];
}

type Run = { readonly medium: "svg" | "multiply"; readonly items: PageItem[] } | { readonly medium: "image"; readonly item: PageItem } | { readonly medium: "text"; readonly item: PageItem };

/** 같은 매체끼리 이어진 묶음 */
function runsOf(items: readonly PageItem[]): Run[] {
  const runs: Run[] = [];
  for (const it of items) {
    if (it.obj.kind === "image") {
      runs.push({ medium: "image", item: it });
      continue;
    }
    if (it.obj.kind === "text") {
      runs.push({ medium: "text", item: it });
      continue;
    }
    const medium = blendsMultiply(it.obj) ? "multiply" : "svg";
    const last = runs.at(-1);
    if (last !== undefined && last.medium === medium) last.items.push(it);
    else runs.push({ medium, items: [it] });
  }
  return runs;
}

function SvgRun({ width, height, matrix, items, multiply }: { width: number; height: number; matrix: Matrix; items: readonly PageItem[]; multiply: boolean }) {
  return (
    <svg className={multiply ? "object-sketch object-sketch--multiply" : "object-sketch"} width={width} height={height} viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <g transform={`matrix(${matrix.join(" ")})`}>
        {items.map((it) => <SketchShape key={it.id} obj={it.obj} />)}
      </g>
    </svg>
  );
}

/**
 * 이미지 하나: 돌린 상자 자리의 캔버스에 그림을 상자 크기로 늘려 그린다(엔진의 단위 정사각형 → w×h 와 같다).
 * 원본이 아니라 캔버스 크기로 줄인 비트맵(sketch-bitmaps.ts — 비동기로 만든다)을 그린다: 원본을 곧바로 그리면 큰 그림 여럿에서 긴 작업이
 * 생긴다(최종 검토 B.M1). 줄인 것이 아직 없으면 그 자리에 스켈레톤(같은 상자), 크기만 다른 옛 것이 있으면 그것을 늘려 그리고 새 크기를 기다린다.
 */
function SketchImage({ o, matrix, drawRotation, assets }: { o: ImageObject; matrix: Matrix; drawRotation: Rotation; assets: ObjectHost["assets"] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const bitmap = useSyncExternalStore(assets.subscribe, () => assets.get(o.asset)?.bitmap ?? null);
  const dpr = useDevicePixelRatio();
  const [ready, bump] = useReducer((n: number) => n + 1, 0);
  const r = objectHitRect(o, matrix, drawRotation);
  const pw = Math.max(1, Math.min(MAX_IMAGE_CANVAS_PX, Math.round(r.w * dpr)));
  const ph = Math.max(1, Math.min(MAX_IMAGE_CANVAS_PX, Math.round(r.h * dpr)));
  const shown = bitmap === null ? null : sketchBitmaps.best(bitmap, pw, ph);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (bitmap === null) return;
    const now = sketchBitmaps.best(bitmap, pw, ph);
    if (now !== null) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(now.image, 0, 0, canvas.width, canvas.height);
    }
    if (now?.exact === true) return;
    let alive = true;
    void sketchBitmaps.request(bitmap, pw, ph).then(() => void (alive && bump()));
    return () => void (alive = false);
  }, [bitmap, pw, ph, ready]);
  const style: CSSProperties = {
    left: r.cx - r.w / 2, top: r.cy - r.h / 2, width: r.w, height: r.h, transform: `rotate(${r.deg}deg)`, opacity: o.opacity,
  };
  const waiting = bitmap !== null && shown === null;
  return <canvas ref={ref} className={waiting ? "object-sketch__image skeleton" : "object-sketch__image"} width={pw} height={ph} style={style} aria-hidden="true" />;
}

function ObjectSketchImpl({ width, height, matrix, drawRotation, items, assets }: Props) {
  if (items.length === 0 || matrixScale(matrix) === 0) return null;
  return (
    <>
      {runsOf(items).map((run) =>
        run.medium === "image" ? (
          <SketchImage key={run.item.id} o={run.item.obj as ImageObject} matrix={matrix} drawRotation={drawRotation} assets={assets} />
        ) : run.medium === "text" ? (
          <SketchText key={run.item.id} o={run.item.obj as TextObject} matrix={matrix} drawRotation={drawRotation} />
        ) : (
          <SvgRun key={`${run.medium}-${run.items[0]!.id}`} width={width} height={height} matrix={matrix} items={run.items} multiply={run.medium === "multiply"} />
        ),
      )}
    </>
  );
}

export const ObjectSketch = memo(ObjectSketchImpl);
