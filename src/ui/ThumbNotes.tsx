// 썸네일 그림 위의 메모 아이콘(3단계 과제 16 — 판단은 thumb-notes.ts). 문서 영역의 NoteIcons 를 썸네일 배율로 그린다.
// 그림이 보이는 동안(shown — 캔버스가 그렸거나 개체 없는 흰 빈 쪽) 지금 상태의 메모를 그린다. 그림이 없으면(스켈레톤·실패·다른 회전)
// 아무것도 그리지 않는다. 장식이다(aria-hidden — 쪽 이름이 알린다).
import { useMemo, useSyncExternalStore } from "react";
import type { PageGeometry } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { layerMatrix } from "../core/object-layer-geometry.ts";
import { thumbScale } from "../core/thumbnails.ts";
import { NoteIcons } from "./NoteIcons.tsx";
import type { NotesSource } from "./thumb-notes.ts";

interface Props {
  readonly notes: NotesSource | null;
  readonly page: PageId;
  /** 그림이 보이는가 */
  readonly shown: boolean;
  readonly geometry: PageGeometry;
  readonly width: number;
  readonly height: number;
}

const noSubscribe = () => () => {};

export function ThumbNotes({ notes, page, shown, geometry, width, height }: Props) {
  const key = useSyncExternalStore(notes?.subscribe ?? noSubscribe, () => notes?.key(page) ?? "");
  const icons = useMemo(() => (key === "" || notes === null ? [] : notes.icons(page)), [key, notes, page]);
  const matrix = useMemo(() => layerMatrix(geometry, thumbScale(geometry)), [geometry]);
  if (!shown || icons.length === 0) return null;
  return (
    <span className="thumb__notes" aria-hidden="true">
      <NoteIcons width={width} height={height} matrix={matrix} icons={icons} />
    </span>
  );
}
