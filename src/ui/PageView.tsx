import { memo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { PageGeometry, Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { PageBox } from "../core/page-layout.ts";
import { pageBusy } from "../core/page-busy.ts";
import { textLayerFit } from "../core/text-layer-plan.ts";
import { EMPTY_PAGE_VIEW, type DrawSource, type PageRenderer } from "../viewer/page-renderer.ts";
import type { PreviewStore } from "../viewer/preview-store.ts";
import { hadReadyPreview, drawPending } from "../viewer/resolve-draw.ts";
import { redactSafe, shownPicture } from "../viewer/redact-view.ts";
import { noSubscribe } from "./no-subscribe.ts";
import { PageSkeleton } from "./Skeleton.tsx";
import { useFindHighlights, type PageFind } from "./useFindHighlights.ts";
import { LargeImageNote } from "./LargeImageNote.tsx";
import { PreviewWaitNote, usePreviewWait } from "./PreviewWaitNote.tsx";
import { useMountCanvas } from "./useMountCanvas.ts";
import { useTextLayer } from "./useTextLayer.ts";
import { ObjectLayer } from "./ObjectLayer.tsx";
import { LineLayer } from "./LineLayer.tsx";
import type { LinePageView } from "./LineEditor.tsx";
import type { ObjectHost } from "./object-host.ts";
import { showRedactReasons } from "./redact-bridge.ts";
import type { RedactFault } from "../engine/errors.ts";
import "./button.css";
import "./PageView.css";
import "./TextLayer.css";

interface Props {
  /** 그리기 관리자·썸네일의 쪽 주소 */
  id: PageId;
  /** 빈 쪽(개체가 있어 미리보기로 그리는 빈 쪽 — 미리보기가 오기 전에는 흰 쪽으로 보인다) */
  blank?: boolean;
  /** 그 쪽의 내용 판(개체 없으면 "") — 미리보기를 기다림·실패 표시에 쓴다(3단계 과제 9) */
  content?: string;
  /** 그 쪽의 더한 회전 — 미리보기 열쇠의 한 값(과제 9 수정 1회차) */
  rotation?: Rotation;
  /** 미리보기 저장소(문서마다 하나) */
  previews?: PreviewStore | null;
  /** 그리는 회전(원본 회전 + 더한 회전) */
  drawRotation: Rotation;
  /** 편집 순서의 자리(0부터). 이름·data-page-index·찾기 강조에 쓴다 */
  index: number;
  pageCount: number;
  box: PageBox;
  /** 쪽 크기(글자층을 쪽 상자에 맞출 때) */
  geometry: PageGeometry;
  /** 지금 배율(scaleForZoom) */
  scale: number;
  /** 선택의 시작·끝이 이 쪽에 있다 — 범위 밖으로 나가도 글자층을 둔다 */
  holdsSelection: boolean;
  renderer: PageRenderer | null;
  /** 쪽 크기를 쓸 수 없어(page-layout 의 isUsableGeometry) 그리지 않는 쪽. 다시 시도해도 소용없어 버튼을 두지 않는다 */
  unusable?: boolean;
  /** 찾기(과제 13): 이 쪽의 일치·현재 일치. 없으면 null */
  find?: PageFind | null;
  /** 지금 화면에 보이는 쪽인가 — aria-busy 는 보이는 쪽에만(core/page-busy) */
  onScreen?: boolean;
  /** 큰 그림 상한에 걸린 쪽(그 원본의 largeImagePages) — 쪽 위에 작은 알림 */
  largeImage?: boolean;
  /** 개체 층(3단계 과제 12)이 앱에서 받는 것. 없으면 개체 층을 두지 않는다(앱 없이 그리는 시험) */
  objectHost?: ObjectHost | null;
  /** 보기의 지금 쪽 — 그 쪽 개체 요소만 Tab 으로 들어온다 */
  current?: boolean;
}

/** 글자층 틀의 인라인 값: PDF.js 글자층 배율 변수와 viewport → 쪽 정수 상자 맞춤(core/text-layer-plan 의 textLayerFit) */
function textLayerStyle(geometry: PageGeometry, scale: number): CSSProperties {
  const fit = textLayerFit(geometry, scale);
  return { "--total-scale-factor": fit.totalScale, transform: `scale(${fit.x}, ${fit.y})` } as CSSProperties;
}

// 쪽 하나. 자리(위치·크기)는 배치가 처음부터 실제 크기로 잡고, 그 안의 층만 바뀐다:
//   .page__canvas — 다 그린 캔버스(없으면 같은 크기의 스켈레톤, 실패하면 안내와 [다시 시도])
//   .page__text — 글자층(useTextLayer). 그림이 생긴 뒤에 만들고, 배율이 바뀌면 CSS 변수·transform 만 바꾼다(다시 만들지 않아
//   확대 중에도 선택이 유지된다). 과제 13 의 찾기 강조는 이 글자층의 글자 노드에 건다.
// 캔버스는 그림이라 보조기기에 숨기고, 쪽은 "3쪽 / 전체 10쪽" 이름의 묶음으로 둔다(글자는 글자층이 준다).
// 2단계: 그림은 쪽 번호(id)로, 이름·자리는 편집 순서(index)로. 다른 회전으로 그린 캔버스는 보이지 않는다(돌린 직후 새 그림이
// 올 때까지 스켈레톤 — 옛 그림을 늘려 보이지 않는다).
// 3단계(과제 9): 글자층은 보이는 그림을 그린 원천(view.src — 개체 있는 쪽은 미리보기 PDF)으로 만든다. 그 쪽의 지금 판 미리보기를
// 기다리는 동안 보이던 그림(직전 판의 미리보기·원래 쪽·빈 쪽의 흰 바탕)을 지우지 않고 덧씌우는 표시를 얹고, 실패하면 그 위에 안내와
// [다시 시도](PreviewWaitNote). 빈 쪽은 미리보기가 오기 전에도 흰 쪽이다(스켈레톤 아님 — 처음부터 보이던 유효한 모습).
// 3단계(과제 12): 글자층 위에 개체 층(ObjectLayer — 덧그리기·개체 요소·손잡이)을 겹친다. content 는 끄는 동안 중간 판이다(DocumentPane).
// 4단계 A(과제 12): 그 위에 줄 층(LineLayer — [글 고치기]로 켠 쪽·고치는 줄이 있는 쪽에만 그려진다). 과제 13: 줄 입력 칸이 끝낸 뒤 새 그림을
// 기다리도록 보이는 그림의 내용 판·지금 판 미리보기의 실패와, 가리개 색을 읽을 캔버스를 넘긴다.
// 5단계 B1(과제 10 — 약속 ⑩): 가린 쪽은 같은 적용 영역을 담은 미리보기의 그림·글자층만 보인다. 기다리는 동안 쪽 크기 스켈레톤(aria-busy),
// 실패하면 그 자리 안내(redact-blocked 는 [까닭 보기] — RedactPreviewError). 원본·가리기 없는 앞 판으로 돌아가지 않는다.
function PageViewImpl(props: Props) {
  const { id, drawRotation, index, pageCount, box, geometry, scale, holdsSelection, renderer } = props;
  const { unusable = false, find = null, onScreen = false, largeImage = false, blank = false, content = "", rotation = 0, previews = null } = props;
  const { objectHost = null, current = false } = props;
  const view = useSyncExternalStore(renderer?.subscribe ?? noSubscribe, () => renderer?.view(id) ?? EMPTY_PAGE_VIEW);
  const layerRef = useRef<HTMLDivElement>(null);
  // 가린 쪽(5단계 B1 과제 10 — ⑩)은 같은 적용 영역을 담은 판의 그림만, 지금 판 미리보기가 실패했으면 그 자리 실패 안내(viewer/redact-view.ts)
  const { canvas, redacted, previewFailed } = shownPicture(view, { id, rotation, content, drawRotation, unusable }, previews);
  const failed = unusable || view.failed;
  const textSrc = useHeldSource(canvas === null ? null : view.src, content);
  const text = useTextLayer({ src: textSrc, drawn: canvas !== null, scale, holdsSelection });
  useFindHighlights(index, text.handle, find);

  useMountCanvas(layerRef, canvas, "page__canvas");

  // 개체 있는 빈 쪽을 돌려 새 방향 미리보기를 기다리면(그 판을 그리는 중도) 흰 바탕(개체가 빠진 그림) 대신 스켈레톤 — 원래 쪽과 같은 규칙
  const awaitingRotation = blank && previews !== null && hadReadyPreview(previews, id, rotation, content);
  const pending = drawPending({ drawn: canvas !== null, failed, blank, awaitingRotation, redacted, previewFailed });
  // 덧씌우는 스피너는 화면에 보이는 쪽에만 — 화면 밖에서 그림을 놓은 빈 쪽(흰 바탕만 남는다)이 기다림으로 남지 않게
  const shown = canvas !== null && view.src !== null && view.src.content === content;
  const wait = usePreviewWait(previews, { id, rotation, content }, shown, !pending && !failed && onScreen);
  // 개체 층이 덧그릴 기준: 보이는 그림의 판. 그림이 없으면 흰 빈 쪽은 ""(개체를 모두 덧그린다 — 가린 빈 쪽은 아니다: 가린 개체가 비친다), 스켈레톤·실패면 null
  const drawnContent = canvas !== null && view.src !== null ? view.src.content : blank && !redacted && !pending && !failed ? "" : null;
  // 누른 버튼은 다시 그리는 동안 사라지므로, 포커스를 감싼 문서 영역(키보드 스크롤 영역)으로 옮긴 뒤 다시 그린다
  const retry = (button: HTMLElement) => {
    button.closest<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
    renderer?.retry(id);
  };
  return (
    <div
      className="page"
      role="group"
      aria-label={`${index + 1}쪽 / 전체 ${pageCount}쪽`}
      aria-busy={pageBusy({ onScreen, drawn: canvas !== null || (blank && !awaitingRotation && !redacted), failed: failed || previewFailed }) || (onScreen && wait.waiting) || undefined}
      data-page-index={index}
      style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
    >
      <div className="page__canvas-layer" ref={layerRef} />
      {text.on && <div className="page__text" ref={text.hostRef} style={textLayerStyle(geometry, scale)} />}
      {objectHost !== null && (
        <EditLayers page={id} index={index} geometry={geometry} drawRotation={drawRotation} scale={scale} host={objectHost} current={current}
          view={{ drawnContent, content, previewFailed: wait.failed, retryPreview: wait.retry, canvas: () => canvas, width: box.width, height: box.height, onScreen, drawFailed: failed }} />
      )}
      {pending && <PageSkeleton className="page__skeleton" />}
      {largeImage && <LargeImageNote />}
      <PreviewWaitNote wait={wait} page={id} redacted={redacted} {...(objectHost === null ? {} : { showReasons: (f: RedactFault, fallback: () => void) => showRedactReasons(objectHost, id, f, fallback) })} />
      {failed && <PageError unusable={unusable} onRetry={retry} />}
    </div>
  );
}

/** 글자층 위의 편집 층: 개체 층(ObjectLayer) 위에 줄 층(LineLayer). 둘은 같은 보이는 그림의 내용 판(view.drawnContent)에 기댄다 */
function EditLayers(p: { page: PageId; index: number; geometry: PageGeometry; drawRotation: Rotation; scale: number; host: ObjectHost; current: boolean; view: LinePageView }) {
  return (
    <>
      <ObjectLayer page={p.page} geometry={p.geometry} drawRotation={p.drawRotation} scale={p.scale} drawnContent={p.view.drawnContent} host={p.host} current={p.current} />
      <LineLayer page={p.page} index={p.index} geometry={p.geometry} scale={p.scale} host={p.host} view={p.view} />
    </>
  );
}

/** 쪽을 그리지 못했을 때의 안내와 [다시 시도](쪽 크기를 쓸 수 없는 쪽은 다시 해도 소용없어 버튼이 없다) */
function PageError({ unusable, onRetry }: { unusable: boolean; onRetry: (button: HTMLElement) => void }) {
  return (
    <div className="page__error">
      <p>이 쪽을 표시하지 못했습니다</p>
      {!unusable && (
        <button type="button" className="btn" onClick={(e) => onRetry(e.currentTarget)}>
          다시 시도
        </button>
      )}
    </div>
  );
}

/**
 * 글자층의 원천: 그림이 있으면 그 원천, 그림이 없어지면(범위 밖으로 나가 놓임) 마지막 원천을 둔다 — 선택이 걸친 쪽은 그림이 없어도
 * 글자층을 두므로(keepsTextLayer) 원천을 잃지 않게. 렌더 중 상태 맞추기.
 * 가린 쪽(5단계 B1 과제 10 — ⑩): 남긴 원천이라도 판 content 와 같은 적용 영역의 판이 아니면 버린다(원본 글자층이 남지 않게 — redactSafe)
 */
function useHeldSource(src: DrawSource | null, content: string): DrawSource | null {
  const [held, setHeld] = useState(src);
  if (src !== null && src !== held) setHeld(src);
  const out = src ?? held;
  return out !== null && redactSafe(content, out.content) ? out : null;
}

export const PageView = memo(PageViewImpl);
