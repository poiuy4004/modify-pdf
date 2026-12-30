import { memo, useRef, useSyncExternalStore, type CSSProperties } from "react";
import type { PageGeometry, Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { EMPTY_PAGE_VIEW } from "../viewer/render-slots.ts";
import type { PreviewStore } from "../viewer/preview-store.ts";
import { hadReadyPreview, drawPending } from "../viewer/resolve-draw.ts";
import { redactFaultOf, shownPicture } from "../viewer/redact-view.ts";
import { REDACT_VIEW_TEXT } from "../app/redact-text.ts";
import type { ThumbnailRenderer } from "../viewer/thumbnail-renderer.ts";
import { thumbOptionName } from "../app/edit-text.ts";
import { noSubscribe } from "./no-subscribe.ts";
import { PageSkeleton } from "./Skeleton.tsx";
import { usePreviewWait, type PreviewWait } from "./PreviewWaitNote.tsx";
import { Spinner } from "./Spinner.tsx";
import { ThumbNotes } from "./ThumbNotes.tsx";
import type { NotesSource } from "./thumb-notes.ts";
import { useMountCanvas } from "./useMountCanvas.ts";

interface Props {
  /** 목록 안의 순번(0부터). 이름("3쪽")과 이동에 쓴다 */
  pos: number;
  /** 쪽 번호(그리기 주소) */
  id: PageId;
  /** 빈 쪽: 흰 상자(개체가 있으면 미리보기가 오는 대로 그 그림) */
  blank: boolean;
  /** 그 쪽의 내용 판(3단계 과제 9 — 개체 없으면 "") */
  content: string;
  /** 그 쪽의 더한 회전 — 미리보기 열쇠의 한 값(과제 9 수정 1회차) */
  rotation: Rotation;
  /** 미리보기 저장소: 기다림·실패 표시와 다시 시도 */
  previews: PreviewStore | null;
  /** 그리는 회전. 다른 회전으로 그린 그림(돌린 직후)은 보이지 않는다 */
  drawRotation: Rotation;
  width: number;
  height: number;
  /** 그 쪽 크기(메모 아이콘 자리 — 과제 16) */
  geometry: PageGeometry;
  /** 그 판의 메모 아이콘(과제 16). 없으면 그리지 않는다 */
  notes: NotesSource | null;
  current: boolean;
  /** 선택됨(aria-selected). 테두리·바탕색과 체크 표시로 보인다 */
  selected: boolean;
  tabStop: boolean;
  renderer: ThumbnailRenderer | null;
  /** 쪽 크기를 쓸 수 없어 그리지 않는 쪽(다시 시도해도 소용없다) */
  unusable: boolean;
  /** 누름(클릭·Enter). e 의 수정 키로 선택 방식을 가른다(ThumbnailPanel) */
  onActivate: (pos: number, id: PageId, failed: boolean, e: ActivateModifiers) => void;
}

/** 누를 때의 수정 키 */
export interface ActivateModifiers {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

// 썸네일 하나: 버튼 안에 쪽 그림 자리(실제 종횡비)와 쪽 번호. 자리는 처음부터 실제 크기로 잡고 그 안의 층만 바뀐다:
// 그리기 전 스켈레톤(버튼 안이라 span) → 캔버스, 실패하면 안내(누르면 그 쪽으로 이동하면서 다시 그린다 — 버튼 안에 버튼을 둘 수 없다).
// 기다림(aria-busy)은 항목마다가 아니라 패널이 보이는 것 기준으로 알린다(ThumbnailPanel 의 usePanelBusy).
// 빈 쪽은 흰 상자(그릴 것도 기다릴 것도 없다).
// 3단계(과제 9): 개체 있는 쪽은 미리보기로 그린다. 지금 판을 기다리는 동안 보이던 그림을 두고 오른쪽 아래에 작은 스피너를 덧씌우고
// (200ms 뒤·300ms 유지), 미리보기가 실패하면 "!" 표시와 이름표("…미리보기를 표시하지 못했습니다")로 알리고 누르면 미리보기를 다시 요청한다.
// 2단계(과제 10): 목록은 listbox, 항목의 버튼이 option(aria-selected 는 참·거짓 모두). li 는 presentation.
// 선택 표시의 체크는 장식(aria-hidden) — 선택 여부는 aria-selected 로 전한다.
// 과제 11: 브라우저 기본 끌기에 걸리지 않게 draggable=false(끌어 옮기기는 포인터 이벤트로 — useThumbDrag).
// 5단계 B1 과제 10: 가린 쪽은 같은 적용 영역의 판만 그리고(없으면 스켈레톤), redact-blocked 실패는 "!" 와 title 안내 — 눌러도 다시 요청하지 않는다.
// 과제 16: 미리보기는 메모를 빼고 그리므로 그림이 보이는 동안 지금 상태의 메모 아이콘을 그림 위에 얹는다(ThumbNotes — 메모는 판에 들지 않는다).
/** 썸네일 하나의 그림 상태: 붙일 캔버스·그린 판·실패·스켈레톤·미리보기 기다림 */
function useThumbView(props: Props) {
  const { id, blank, content, rotation, previews, drawRotation, renderer, unusable } = props;
  const plain = blank && content === "";
  const view = useSyncExternalStore(renderer?.subscribe ?? noSubscribe, () => (plain ? EMPTY_PAGE_VIEW : (renderer?.view(id) ?? EMPTY_PAGE_VIEW)));
  const layerRef = useRef<HTMLSpanElement>(null);
  // 가린 쪽(5단계 B1 과제 10 — ⑩·M18)은 문서 영역과 같은 규칙: 같은 적용 영역을 담은 판의 그림만, 없으면 스켈레톤, 실패면 "!" 표시
  const { canvas, redacted, previewFailed } = shownPicture(view, { id, rotation, content, drawRotation, unusable }, previews);
  const failed = !plain && (unusable || view.failed);
  // 개체 있는 빈 쪽을 돌려 새 방향 미리보기를 기다리면(그 판을 그리는 중도) 흰 바탕 대신 스켈레톤(PageView 와 같은 규칙)
  const awaitingRotation = blank && previews !== null && hadReadyPreview(previews, id, rotation, content);
  const pending = drawPending({ drawn: canvas !== null, failed, blank, awaitingRotation, redacted, previewFailed });
  // 캔버스가 그린 판(그림이 없으면 null)
  const drawn = canvas !== null && view.src !== null ? view.src.content : null;
  // 그림이 없는 빈 쪽(아직 그리지 않았거나 놓은 것)은 흰 바탕이 자리를 채운다 — 그 위에 스피너를 얹지 않는다(그려질 때까지 남는 표시 방지)
  const wait = usePreviewWait(previews, { id, rotation, content }, drawn === content, !pending && !failed && (canvas !== null || !blank));
  useMountCanvas(layerRef, canvas, "thumb__canvas");
  return { plain, layerRef, failed, pending, drawn, wait };
}

function ThumbnailItemImpl(props: Props) {
  const { pos, id, width, height, current, selected, tabStop, unusable, onActivate, geometry, notes } = props;
  const { plain, layerRef, failed, pending, drawn, wait } = useThumbView(props);
  // 가린 쪽이 redact-blocked 로 실패했으면 다시 해도 같다 — 누르면 다시 요청하지 않고 그 쪽으로만 간다(문서 영역의 [까닭 보기] — 과제 10 수정 1)
  const blocked = wait.failed && redactFaultOf(wait.error) !== null;

  return (
    <li className="thumbs__item" role="presentation" data-thumb-pos={pos} data-thumb-id={id} style={{ "--thumb-h": `${height}px` } as CSSProperties}>
      <button
        type="button"
        role="option"
        className="thumb"
        aria-label={thumbOptionName(pos + 1, { blank: plain, failed: failed || wait.failed })}
        aria-selected={selected}
        aria-current={current ? "page" : undefined}
        tabIndex={tabStop ? 0 : -1}
        draggable={false}
        title={blocked ? REDACT_VIEW_TEXT.blocked : undefined}
        onClick={(e) => {
          if (wait.failed && !blocked && !e.shiftKey && !e.ctrlKey && !e.metaKey) wait.retry();
          onActivate(pos, id, failed && !unusable, e);
        }}
      >
        <span className="thumb__frame" style={{ width, height }}>
          <span className="thumb__layer" ref={layerRef} />
          <ThumbNotes notes={notes} page={id} shown={drawn !== null || plain} geometry={geometry} width={width} height={height} />
          {pending && <PageSkeleton as="span" className="thumb__skeleton" />}
          {failed && (
            <span className="thumb__error" aria-hidden="true">
              {unusable ? "표시 못 함" : "다시 시도"}
            </span>
          )}
          <PreviewMarks wait={wait} failed={failed} />
          {selected && <SelectedMark />}
        </span>
        <span className="thumb__num" aria-hidden="true">
          {pos + 1}
        </span>
      </button>
    </li>
  );
}

/** 미리보기 기다림(작은 스피너)·실패("!") 표시. 장식이다 — 실패는 이름표가, 기다림은 패널의 aria-busy 가 아니라 문서 영역이 알린다 */
function PreviewMarks({ wait, failed }: { wait: PreviewWait; failed: boolean }) {
  if (wait.failed && !failed) {
    return (
      <span className="thumb__preview-error" aria-hidden="true">
        !
      </span>
    );
  }
  if (!wait.spinner || wait.failed) return null;
  return (
    <span className="thumb__preview-wait" aria-hidden="true">
      <Spinner />
    </span>
  );
}

/** 선택 표시(색이 아닌 표시 — 스펙 4.1): 그림 오른쪽 위 모서리의 체크. 장식이다 */
function SelectedMark() {
  return (
    <span className="thumb__check" aria-hidden="true">
      <svg viewBox="0 0 16 16" focusable="false">
        <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export const ThumbnailItem = memo(ThumbnailItemImpl);
