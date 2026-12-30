// 메모 아이콘 층(3단계 과제 16 — 덧붙임 A7 판정). 메모 아이콘은 /F NoRotate 라 규격 뷰어(poppler 실측)는 돌린 쪽에서도 /Rect 의 왼위 꼭짓점에
// 화면에 똑바로 세운다. PDF.js 는 쪽과 함께 돌려 다른 자리에 그리므로 화면 미리보기에서는 메모를 빼고(screenPreviewState) 이 층이 늘 그린다 —
// 캔버스와 두 번 보이지 않는다. 자리: 층 px 로 옮긴 at 이 아이콘의 왼위, 한 변 20 단위 × 배율(확대에 따라 커진다 — PDF.js 처럼 NoZoom 은
// 따르지 않는다). 맞힘·고름 테두리·개체 요소도 같은 자리(noteIconBox — 그리는 회전을 받는다)를 쓴다.
// 포인터는 받지 않는다(개체 요소가 받는다). 스크린 리더에는 숨긴다(개체 요소가 이름을 준다).
// 5단계 B1 과제 11b(M17): 적용된 가리기 영역에 걸친 메모(redacted)는 흐리게 + 대각 취소선 — 내려받은 파일에서는 지워진다(알림은 놓을 때 — D17).
import { memo } from "react";
import { applyMatrix, type Matrix, type Point } from "../core/coords.ts";
import { matrixScale } from "../core/object-layer-geometry.ts";
import { NOTE_ICON_SIZE, type Color } from "../core/objects.ts";
import { NoteIconShape } from "./sketch-shapes.tsx";

export interface NoteIcon {
  readonly key: string;
  readonly at: Point;
  readonly color: Color;
  /** 적용된 가리기 영역에 걸쳤다(M17) */
  readonly redacted?: boolean;
}

interface Props {
  readonly width: number;
  readonly height: number;
  readonly matrix: Matrix;
  readonly icons: readonly NoteIcon[];
}

function NoteIconsImpl({ width, height, matrix, icons }: Props) {
  if (icons.length === 0) return null;
  const k = matrixScale(matrix);
  return (
    <svg className="object-sketch" width={width} height={height} aria-hidden="true" focusable="false">
      {icons.map((n) => {
        const a = applyMatrix(matrix, n.at);
        // 아이콘 그림은 왼쪽 아래 원점·y 위로 — at(왼위)에서 아래로 20×k
        return (
          <g key={n.key} transform={`translate(${a.x} ${a.y}) scale(${k} ${-k}) translate(0 ${-NOTE_ICON_SIZE})`}
            className={n.redacted === true ? "note-icon--redacted" : undefined}>
            <NoteIconShape color={n.color} />
            {n.redacted === true && <line className="note-icon__strike" x1={0} y1={0} x2={NOTE_ICON_SIZE} y2={NOTE_ICON_SIZE} />}
          </g>
        );
      })}
    </svg>
  );
}

export const NoteIcons = memo(NoteIconsImpl);
