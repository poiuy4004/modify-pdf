// 고른 개체의 테두리와 손잡이(3단계 과제 12, 스펙 4.2). 테두리는 SVG(밝은 바탕선 위에 강조색 선 — 어떤 그림 위에서도 보이는 두 겹 대비),
// 손잡이는 누를 자리 24px 의 요소(가운데 작은 네모가 보인다). 하나만 골랐을 때:
//  - 상자 개체(이미지·텍스트·도형·그리기): 손잡이 8개(n ne e se s sw w nw) + 회전 손잡이(위 변 가운데에서 화면 24px 바깥)
//  - 선: 두 끝 손잡이. 글자 표시·메모: 테두리만
// 여럿을 골랐으면 테두리만(선은 경계 상자). 손잡이는 aria-hidden(키보드는 속성 패널 숫자 칸으로 같은 일을 한다). 누르기는 개체 층이 data-handle 로 가른다.
import { memo, type CSSProperties } from "react";
import { applyMatrix, type Matrix, type Point, type Rotation } from "../core/coords.ts";
import { handlePoint } from "../core/object-drag.ts";
import type { Handle } from "../core/object-geometry.ts";
import { cursorForDirection, rotateHandlePoint, selectionOutline } from "../core/object-layer-geometry.ts";
import { isBoxed, type PageObject } from "../core/objects.ts";
import type { PageItem } from "./object-host.ts";

const HANDLES: readonly Handle[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];
/** 회전 손잡이와 위 변 사이(화면 px) */
export const ROTATE_GAP_PX = 24;

interface Props {
  readonly width: number;
  readonly height: number;
  readonly matrix: Matrix;
  /** 고른 개체(끄는 중이면 끄는 모습) */
  readonly selected: readonly PageItem[];
  /** 쪽의 그리는 회전(메모 아이콘 테두리는 화면에 똑바로 선 아이콘 자리 — 과제 16) */
  readonly drawRotation?: Rotation;
}

const handleStyle = (p: Point, cursor: string): CSSProperties => ({ left: p.x, top: p.y, cursor });

function BoxHandles({ o, matrix }: { o: PageObject; matrix: Matrix }) {
  if (!isBoxed(o)) return null;
  const c = applyMatrix(matrix, { x: o.frame.cx, y: o.frame.cy });
  const top = applyMatrix(matrix, handlePoint(o.frame, "n"));
  const rot = rotateHandlePoint(o.frame, matrix, ROTATE_GAP_PX);
  return (
    <>
      <svg className="object-handles__stem" aria-hidden="true" focusable="false">
        <line x1={top.x} y1={top.y} x2={rot.x} y2={rot.y} />
      </svg>
      {HANDLES.map((h) => {
        const p = applyMatrix(matrix, handlePoint(o.frame, h));
        return <div key={h} className="object-handle" data-handle={h} style={handleStyle(p, cursorForDirection({ x: p.x - c.x, y: p.y - c.y }))} />;
      })}
      <div className="object-handle object-handle--rotate" data-handle="rotate" style={handleStyle(rot, "grab")} />
    </>
  );
}

function LineHandles({ o, matrix }: { o: PageObject; matrix: Matrix }) {
  if (o.kind !== "line") return null;
  return (
    <>
      {(["from", "to"] as const).map((end) => (
        <div key={end} className="object-handle object-handle--end" data-handle={end} style={handleStyle(applyMatrix(matrix, o[end]), "crosshair")} />
      ))}
    </>
  );
}

function ObjectHandlesImpl({ width, height, matrix, selected, drawRotation = 0 }: Props) {
  if (selected.length === 0) return null;
  const one = selected.length === 1 ? selected[0]!.obj : null;
  // 선 하나는 두 끝 손잡이로 보이고, 여럿 가운데의 선은 경계 상자 테두리
  const outlined = one?.kind === "line" ? [] : selected;
  return (
    <div className="object-handles" aria-hidden="true">
      {outlined.length > 0 && (
        <svg className="object-handles__outline" width={width} height={height} focusable="false">
          {outlined.map((it) => {
            const pts = selectionOutline(it.obj, matrix, drawRotation).map((p) => `${p.x},${p.y}`).join(" ");
            return (
              <g key={it.id}>
                <polygon className="object-handles__under" points={pts} />
                <polygon className="object-handles__over" points={pts} />
              </g>
            );
          })}
        </svg>
      )}
      {one !== null && <BoxHandles o={one} matrix={matrix} />}
      {one !== null && <LineHandles o={one} matrix={matrix} />}
    </div>
  );
}

export const ObjectHandles = memo(ObjectHandlesImpl);
