import { memo } from "react";
import type { PageGeometry, Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { PageBox } from "../core/page-layout.ts";
import type { ObjectHost } from "./object-host.ts";
import { ObjectLayer } from "./ObjectLayer.tsx";
import { LineLayer } from "./LineLayer.tsx";

interface Props {
  /** 편집 순서의 자리(0부터) */
  index: number;
  box: PageBox;
  // 개체 층(3단계 과제 12 — 넣기 도구가 빈 쪽에도 넣는다). objectHost 가 없으면 두지 않는다
  id?: PageId;
  geometry?: PageGeometry;
  drawRotation?: Rotation;
  scale?: number;
  objectHost?: ObjectHost | null;
  /** 보기의 지금 쪽 */
  current?: boolean;
}

// 빈 쪽(2단계 스펙 4.2, 과제 9 규칙 6): 다른 쪽과 같은 그림자·테두리의 흰 쪽 상자. 그릴 것이 없어 기다림도 없다(로딩 표시
// 없음). 글자층·찾기 대상이 아니다. data-page-index 는 자리(글자 선택 범위를 셀 때 자리를 건너뛰지 않게), data-blank 는
// 복사 안내(text-copy)가 "글자층이 아직 없는 쪽"으로 세지 않게 한다.
// 3단계(과제 12): 개체가 없는 빈 쪽에도 개체 층을 둔다(보이는 그림은 흰 바탕 — 내용 판 "").
function BlankPageViewImpl({ index, box, id, geometry, drawRotation = 0, scale = 1, objectHost = null, current = false }: Props) {
  return (
    <div
      className="page page--blank"
      role="group"
      aria-label={`${index + 1}쪽, 빈 쪽`}
      data-page-index={index}
      data-blank=""
      style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
    >
      {objectHost !== null && id !== undefined && geometry !== undefined && (
        <ObjectLayer page={id} geometry={geometry} drawRotation={drawRotation} scale={scale} drawnContent="" host={objectHost} current={current} />
      )}
      {/* 4단계 A(과제 12): 빈 쪽에서 [글 고치기]를 누르면 "고칠 수 있는 글이 없습니다"를 이 자리에 */}
      {objectHost !== null && id !== undefined && geometry !== undefined && <LineLayer page={id} index={index} geometry={geometry} scale={scale} host={objectHost} />}
    </div>
  );
}

export const BlankPageView = memo(BlankPageViewImpl);
