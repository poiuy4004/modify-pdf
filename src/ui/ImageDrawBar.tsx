// 고른 기존 그림의 작은 막대(5단계 A 과제 7 — 계획 D21·D22′): 결과 사각형 위(쪽 위 자리가 없으면 아래) [지우기] [갈아 끼우기].
//  - 막힌 단추는 aria-disabled + 옆 문구(까닭 — aria-describedby). 누르면 두 단추 즉시 막힘, [지우기]는 단추 안 200ms 지연 스피너(판정 —
//    단추 크기 그대로). 갈기: 파일 창 → 진행률 바(그림 변환 → 확인, 끝난 단계 수 / 2 — 끝나면 곧 닫힘) + [취소]. 실패 문구 + [다시 시도].
//  - 넓이 없는 그림(CTM 모름 — 「이 쪽의 그림」에서만 고를 수 있다)은 쪽 위 가운데에 붙는다.
//  - 키는 막대 안에서 끝낸다(문서 영역의 그림 키가 화살표·Enter 를 가로채지 않게): ←·→ 는 단추 사이(useRovingToolbar),
//    Esc 는 갈기 중이면 취소, 아니면 고른 그림 요소로 돌아간다. 끄는 중·다른 판정 중에는 막대를 숨긴다(ImageBarSlot).
import { useId, useLayoutEffect, useRef, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { IMAGE_BAR_TEXT, IMAGE_TEXT } from "../app/image-edit-text.ts";
import type { Box, Matrix } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { ImageDrawInfo } from "../core/image-draw-info.ts";
import { barPlacement, imageBarButtons, type BarButton, type BarPlace } from "./image-draw-bar-state.ts";
import { layerQuad } from "./image-draw-view.ts";
import type { ImageDrawWiring, ObjectHost } from "./object-host.ts";
import { ProgressBar } from "./ProgressBar.tsx";
import { Spinner } from "./Spinner.tsx";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { useDelayGate } from "./useDelayGate.ts";
import { useImageBarActions, type BarPhase } from "./useImageBarActions.ts";
import type { ImageDrawing } from "./useImageDrawing.ts";
import { useRovingToolbar } from "./useRovingToolbar.ts";
import "./ImageDrawBar.css";

interface Props {
  readonly host: ObjectHost;
  readonly drawn: ImageDrawWiring;
  readonly page: PageId;
  readonly info: ImageDrawInfo;
  readonly place: BarPlace;
  /** 이 쪽의 판정 중 표시가 있다(막대가 시작한 것 포함) */
  readonly busy: boolean;
}

function BarBtn({ label, state, spin, describedBy, onPress }: { label: string; state: BarButton; spin?: boolean; describedBy?: string; onPress: () => void }) {
  const show = useDelayGate(spin === true);
  return (
    // data-paragraph-block: [삭제]·[바꾸기]는 문단을 고치는 동안 막는다(writing-gate.ts PARAGRAPH_BLOCK_ATTR — 그림 편집이 줄 정보 판을 바꾼다)
    <button type="button" className="btn image-bar__btn" data-paragraph-block="" aria-label={state.why === null ? label : `${label} — ${state.why}`}
      aria-describedby={state.why === null ? undefined : describedBy} {...toolbarButtonProps({ disabled: state.disabled, onPress })}>
      <span className={show ? "image-bar__label image-bar__label--hidden" : "image-bar__label"}>{label}</span>
      {show && <span className="image-bar__spin" role="status"><Spinner /><span className="visually-hidden">{IMAGE_BAR_TEXT.removing}</span></span>}
    </button>
  );
}

/** 단계에 따른 아래 줄: 실패 문구 + [다시 시도] */
function BarNote({ phase }: { phase: BarPhase }) {
  if (phase.kind === "failed") {
    return (
      <p className="image-bar__note image-bar__note--warn">
        {phase.text}
        {phase.retry !== null && <button type="button" className="btn image-bar__retry" onClick={phase.retry}>{IMAGE_TEXT.retry}</button>}
      </p>
    );
  }
  return null;
}

/** 단계가 바뀌어 포커스한 단추가 사라졌으면(갈기 시작·끝) 막대 안 첫 단추로 */
function useKeepBarFocus(barRef: RefObject<HTMLDivElement | null>, had: { current: boolean }, kind: BarPhase["kind"]): void {
  useLayoutEffect(() => {
    const bar = barRef.current, active = document.activeElement;
    if (bar === null || !had.current || (active !== null && active !== document.body && active.isConnected)) return;
    (bar.querySelector<HTMLButtonElement>("button:not([aria-disabled='true'])") ?? bar.querySelector<HTMLButtonElement>("button"))?.focus({ preventScroll: true });
  }, [barRef, had, kind]);
}

export function ImageDrawBar({ host, drawn, page, info, place, busy }: Props) {
  const barRef = useRef<HTMLDivElement>(null);
  const had = useRef(false);
  const { phase, remove, pick, cancel } = useImageBarActions(host, drawn, page, info.draw, barRef);
  const blocked = useSyncExternalStore(host.store.subscribe, () => host.objects.blockReason());
  const working = phase.kind === "removing" || phase.kind === "replacing";
  const b = imageBarButtons(info, blocked, busy || working);
  const whyId = useId();
  const whys = [...new Set([b.remove.why, b.replace.why].filter((w): w is string => w !== null))];
  useRovingToolbar(barRef);
  useKeepBarFocus(barRef, had, phase.kind);
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    // 문서 영역의 그림·개체 키가 막대 안의 화살표·Enter·Space·Delete 를 가로채지 않게. ⌘/Ctrl 단축키(실행 취소 등)는 그대로 창으로 보낸다
    if (!e.metaKey && !e.ctrlKey) e.stopPropagation();
    if (e.key !== "Escape") return;
    e.preventDefault();
    if (phase.kind === "replacing") return cancel();
    const el = barRef.current?.closest(".object-layer")?.querySelector<HTMLElement>(`[data-image-draw="${info.draw}"]`);
    (el ?? barRef.current?.closest<HTMLElement>("[data-doc-pane]"))?.focus({ preventScroll: true });
  };
  return (
    <div ref={barRef} className={`image-bar image-bar--${place.side}`} role="toolbar" aria-label={IMAGE_BAR_TEXT.bar} data-object-layer-skip="" data-image-bar=""
      style={{ left: place.x, top: place.y }} onKeyDown={onKey} onFocus={() => (had.current = true)}
      onBlur={(e) => void (e.relatedTarget !== null && !e.currentTarget.contains(e.relatedTarget) && (had.current = false))}>
      {phase.kind === "replacing" ? (
        <div className="image-bar__progress" aria-busy="true">
          <ProgressBar label={IMAGE_BAR_TEXT.replacing} value={phase.progress.value} max={phase.progress.max} detail={phase.progress.detail} />
          <button type="button" className="btn image-bar__btn" onClick={cancel}>{IMAGE_BAR_TEXT.cancel}</button>
        </div>
      ) : (
        <div className="image-bar__row">
          <BarBtn label={IMAGE_BAR_TEXT.remove} state={b.remove} spin={phase.kind === "removing"} describedBy={whyId} onPress={remove} />
          <BarBtn label={IMAGE_BAR_TEXT.replace} state={b.replace} describedBy={whyId} onPress={pick} />
          {whys.length > 0 && <span className="image-bar__why" id={whyId}>{whys.join(" · ")}</span>}
        </div>
      )}
      <BarNote phase={phase} />
    </div>
  );
}

/** 막대가 차지할 높이(위 자리를 가를 때 — 단추 줄 + 띄움) */
const BAR_ROOM_PX = 48;

interface SlotProps { readonly host: ObjectHost; readonly page: PageId; readonly img: ImageDrawing; readonly width: number; readonly height: number; readonly matrix: Matrix; readonly box: Box }

/**
 * 개체 층 안 막대 자리: 이 쪽에서 고른 그림이 있고 지우지 않았으면 막대를 둔다(넓이 없는 그림 포함 — 쪽 위 가운데). 그 그림을 끄는 중이거나
 * 막대가 아닌 판정(끌기·화살표·키 지우기)이 도는 동안은 숨긴다. 고른 그림이 바뀌면 새 막대(key — 진행 중인 갈기는 취소된다)
 */
export function ImageBarSlot({ host, page, img, width, height, matrix, box }: SlotProps) {
  const drawn = host.drawn, images = img.images;
  if (drawn === undefined || images === null || images.selected === null || images.entry.state !== "ready" || images.entry.list.block !== undefined) return null;
  const sel = images.selected, busy = images.busy;
  const info = images.entry.list.draws.find((d) => d.draw === sel);
  const edit = images.edits.find((e) => e.draw === sel);
  if (info === undefined || edit?.removed === true || img.view.drag?.draw === sel || (busy !== null && busy.quiet !== true)) return null;
  const target = img.targets.find((t) => t.info.draw === sel);
  const quad = target === undefined ? null : layerQuad(target, null, box, matrix);
  const place = barPlacement(quad, { width, height }, BAR_ROOM_PX);
  return <ImageDrawBar key={`${page}\u0000${sel}`} host={host} drawn={drawn} page={page} info={info} place={place} busy={busy !== null} />;
}
