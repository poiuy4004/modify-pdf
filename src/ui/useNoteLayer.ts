// 개체 층 한 쪽의 메모 몫(3단계 과제 16): 그 쪽의 메모 아이콘(끄는 중이면 끄는 모습 + 아직 넣지 않은 새 메모)과, 이 쪽에 열린 메모 창·창이
// 따라갈 아이콘 자리. 5단계 B1 과제 11b(M17): 적용된 가리기 영역에 걸친 메모는 redacted(흐리게 + 취소선 — 내려받은 파일에서는 지워진다).
import { useMemo } from "react";
import type { Box, Point, Rotation } from "../core/coords.ts";
import { noteOverApplied } from "../core/redact-objects.ts";
import type { PageId } from "../core/doc-state.ts";
import type { NoteIcon } from "./NoteIcons.tsx";
import { usePageRedactions, type ObjectHost, type PageItem } from "./object-host.ts";
import { useNoteSession, type NoteDraft } from "./note-session.ts";
import { getToolDefaults } from "./tool-defaults.ts";
import type { PointerView } from "./useObjectPointer.ts";

/**
 * 메모 아이콘(끄는 중이면 끄는 모습) + 아직 넣지 않은 새 메모. 보이는 그림이 없으면(스켈레톤) 그리지 않는다 — 덧그리기와 같다.
 * applied: 그 쪽의 적용된 가리기 영역(쪽 공간), rotation: 쪽의 그리는 회전 — 걸친 메모는 redacted(M17)
 */
export function noteIcons(items: readonly PageItem[], drawnContent: string | null, preview: PointerView["preview"], fresh: NoteIcon | null,
  applied: readonly Box[] = [], rotation: Rotation = 0): readonly NoteIcon[] {
  if (drawnContent === null) return [];
  const out: NoteIcon[] = [];
  const mark = (icon: NoteIcon): NoteIcon => (noteOverApplied(icon.at, applied, rotation) ? { ...icon, redacted: true } : icon);
  for (const it of items) {
    const o = preview?.[it.id] ?? it.obj;
    if (o.kind === "note") out.push(mark({ key: it.id, at: o.at, color: o.color }));
  }
  return fresh === null ? out : [...out, mark(fresh)];
}

export interface NoteLayer {
  readonly icons: readonly NoteIcon[];
  /** 이 쪽에 열린 메모 창 */
  readonly noting: NoteDraft | null;
  /** 창이 따라갈 아이콘 자리(고치는 메모는 개체의 지금 자리) */
  readonly anchor: Point | null;
}

export function useNoteLayer(host: ObjectHost, page: PageId, items: readonly PageItem[], drawnContent: string | null, preview: PointerView["preview"], drawRotation: Rotation): NoteLayer {
  const session = useNoteSession(host.notes);
  const areas = usePageRedactions(host, page);
  const applied = useMemo(() => areas.filter((r) => r.applied).map((r) => r.rect), [areas]);
  const noting = session !== null && session.page === page ? session : null;
  const freshAt = noting !== null && noting.id === null ? noting.at : null;
  const icons = useMemo(
    () => noteIcons(items, drawnContent, preview, freshAt === null ? null : { key: "note-new", at: freshAt, color: getToolDefaults().note.color }, applied, drawRotation),
    [items, drawnContent, preview, freshAt, applied, drawRotation],
  );
  const anchor = noting === null ? null : noting.id === null ? noting.at : icons.find((n) => n.key === noting.id)?.at ?? noting.at;
  return { icons, noting, anchor };
}
