// 그림을 읽고 바꾸는 동안 놓일 자리의 스켈레톤(3단계 스펙 4.5, 과제 14). 머리에서 크기를 안 그림만 — 넣은 뒤의 덧그리기
// (ObjectSketch 의 SketchImage)와 같은 상자 계산(objectHitRect)으로 같은 자리·크기·회전을 차지한다(바뀔 때 튀지 않는다).
// 지연 없이 바로 보인다. 도형은 aria-hidden, 감싼 요소는 aria-busy(기다린다는 사실은 상태 알림 "그림을 읽는 중"이 읽는다).
// 변환이 끝나 넣기를 기다리는 자리(ready)는 반짝이지 않는다 — 여럿을 넣을 때 끝난 것과 읽는 중인 것을 가른다.
// prefers-reduced-motion 에서는 반짝임을 끈다(Skeleton.css).
import { memo, useCallback, useSyncExternalStore } from "react";
import type { ImageProgress, PendingImage } from "../app/image-progress.ts";
import type { Matrix, Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { objectHitRect } from "../core/object-layer-geometry.ts";
import "./Skeleton.css";

interface Props {
  readonly page: PageId;
  readonly progress: Pick<ImageProgress, "get" | "subscribe">;
  readonly matrix: Matrix;
  readonly drawRotation: Rotation;
}

const NONE: readonly PendingImage[] = Object.freeze([]);

function ImagePlaceholderImpl({ page, progress, matrix, drawRotation }: Props) {
  const all = useSyncExternalStore(progress.subscribe, useCallback(() => progress.get().items, [progress]));
  const mine = all.length === 0 ? NONE : all.filter((p) => p.page === page);
  if (mine.length === 0) return null;
  return (
    <div className="image-pending" aria-busy="true">
      {mine.map((p, i) => {
        const r = objectHitRect({ kind: "image", frame: p.frame, opacity: 1, asset: "-" }, matrix, drawRotation);
        return (
          <div key={i} className={p.ready ? "image-pending__box image-pending__box--ready" : "skeleton image-pending__box"} aria-hidden="true"
            style={{ left: r.cx - r.w / 2, top: r.cy - r.h / 2, width: r.w, height: r.h, transform: `rotate(${r.deg}deg)` }} />
        );
      })}
    </div>
  );
}

export const ImagePlaceholder = memo(ImagePlaceholderImpl);
