// 줄 입력 칸(4단계 A 과제 13, 스펙 5.1·5.2·5.6·6.5): 줄 층 안, 고치는 줄의 지금 상자 자리에 ① 가리개(둘레 화소의 중앙값 색 — 원래 글이 입력
// 글과 겹쳐 보이지 않게) ② 한 줄 <input>(원래 크기, 가장 가까운 보유 글꼴 — 새로 받지 않는다, 본문색, 바탕 투명, 너비는 글에 맞춰 쪽 끝까지)
// ③ 칸 아래 "입력 중 모습은 실제 글꼴과 다를 수 있습니다"와 판정 자리(LineVerdictNote). 칸 아래 자리가 없으면 위에 둔다. 입력 칸의 설명
// (aria-describedby)은 안내 문장만이다 — 판정·글꼴 고르기는 스스로 알림 영역이 있고 단추 라벨을 설명으로 읽지 않게(과제 11 수정 1).
// 쪽이 돌려져 있으면 칸 전체가 쪽의 그리는 회전만큼 돈다(왼쪽 위 기준 — line-editor-geometry.ts).
//  - Enter·칸 밖 누르기 = 끝내기(line-finish.ts), Esc = 버리고 닫기. 한글 조합 중에는 둘 다 조합에 넘긴다(line-editor-keys.ts).
//  - 끝낸 뒤 엔진이 그 쪽을 실제로 고친 미리보기가 그려질 때까지 칸을 읽기 전용으로 둔다(포커스를 지킨다 — disabled 가 아니다) + 칸 옆 스피너.
//    미리보기가 실패하면 [다시 시도](미리보기 다시 요청)·[원래대로](그 줄의 편집을 없앰).
//  - 닫히면 포커스: 줄 층이 켜져 있으면 그 줄의 단추로, 아니면 문서 영역으로(칸 안에 포커스가 있었을 때만 — 다른 곳의 포커스는 빼앗지 않는다).
//  - 입력 중 서식(4단계 B 과제 10 — D28): 초안의 서식을 칸 모습에 — 색 = color, 크기 = 칸 글자 크기 × 배율(칸 높이·너비 셈도 그 크기로),
//    굵게 = 고른 글꼴의 굵은 판을 받아 두었으면 그 얼굴, 아니면 font-weight 700. 글이 비면 서식을 보이지 않는다(D1 — draftFormat).
//    가리개는 원래 줄 상자 그대로(원래 글을 가린다). "입력 중 모습은 실제 글꼴과 다를 수 있습니다"는 그대로.
//  - 글꼴 고르기(4단계 C 과제 11): 미리 판정이 새 글자 때문에 거절되면 판정 자리 아래에 글꼴 고르기(LineFontChooser — 같은 안내 상자 안이라
//    칸 밖 누르기·Tab 으로 가도 끝내지 않는다). 고른 글꼴은 초안의 font 로 미리 판정·끝내기에 실린다.
//  - 쌓임: 칸 전체가 z-index 2 — 줄 단추의 원래 상자 자리(::before, z-index 1 — LineLayer.css)보다 위라 칸 안 누르기·낱말 고르기를 빼앗기지 않는다.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { LINE_TEXT } from "../app/line-text.ts";
import type { Matrix } from "../core/coords.ts";
import type { LineInfo, PageBlock } from "../core/line-info.ts";
import { LINE_SETTLE_MAX_MS } from "../core/limits.ts";
import { matrixScale } from "../core/object-layer-geometry.ts";
import { FONT_KEYS, type FontKey } from "../core/objects.ts";
import { lineEditorKey } from "./line-editor-keys.ts";
import { coverRect, coverSampleRect, editorPlace } from "./line-editor-geometry.ts";
import { awaitStep, closeFocus, contentOfStore, finishLineDraft, retryPlan } from "./line-finish.ts";
import { lineFontCss, pickLineFont } from "./line-font-pick.ts";
import { draftFormat } from "./line-format-view.ts";
import { lineRect } from "./line-hit.ts";
import type { LineDraft, LineEndOutcome } from "./line-session.ts";
import { LineFontChoiceSlot } from "./LineFontChooser.tsx";
import { LineVerdictNote } from "./LineVerdictNote.tsx";
import type { ObjectHost } from "./object-host.ts";
import { ParagraphToggle } from "./ParagraphToggle.tsx";
import { Spinner } from "./Spinner.tsx";
import { useDelayGate } from "./useDelayGate.ts";
import { useLineDraftInput } from "./useLineDraftInput.ts";
import { useCoverColor, useInputWidth, useLineOutside } from "./useLineEditorEvents.ts";
import { useLineJudge } from "./useLineJudge.ts";
import { useFocusAtEnd } from "./useTextEditorEvents.ts";
import "./LineEditor.css";

type Lines = NonNullable<ObjectHost["lines"]>;

/** 입력 칸이 쪽(PageView)에서 받는 것: 보이는 그림의 내용 판·지금 판·그 판 미리보기의 실패, 캔버스, 층 크기 */
export interface LinePageView {
  /** 보이는 그림의 내용 판(그림이 없으면 null) */
  readonly drawnContent: string | null;
  /** 그 쪽의 지금 내용 판 */
  readonly content: string;
  /** 지금 판의 미리보기가 실패했다 */
  readonly previewFailed: boolean;
  readonly retryPreview: () => void;
  /** 지금 보이는 쪽 캔버스(없으면 null) */
  readonly canvas: () => HTMLCanvasElement | null;
  /** 층(쪽 상자) 크기 CSS px */
  readonly width: number;
  readonly height: number;
  /** 그 쪽이 화면에 보인다(아니면 그리지 않는다 — 끝낸 뒤 그림을 기다리지 않고 닫는다, 과제 13 수정 1 I2) */
  readonly onScreen: boolean;
  /** 그 쪽 그리기가 실패했다(쪽의 오류 안내·[다시 시도]가 보인다 — 끝낸 뒤 기다림을 닫는다, 과제 13 수정 2 N1) */
  readonly drawFailed: boolean;
}

interface Props {
  readonly host: ObjectHost;
  readonly lines: Lines;
  readonly draft: LineDraft;
  readonly matrix: Matrix;
  readonly view: LinePageView;
  readonly pageBlock?: PageBlock;
  /** 그 쪽의 줄 정보 목록([문단으로 편집]의 처음 글 — 5단계 D) */
  readonly infos: readonly LineInfo[];
}

const PANE = "[data-doc-pane]";
/** 키운 글자가 칸 높이에 잘리지 않게 두는 칸 높이의 하한(글자 크기 배 — line-height: normal 의 흔한 값) */
const LINE_HEIGHT_EM = 1.2;
const noSubscribe = () => () => {};

/** 이미 받아 둔 보유 글꼴 열쇠(바뀔 때만 다른 문자열) */
function useReadyFonts(host: ObjectHost): readonly FontKey[] {
  const fonts = host.text?.fonts;
  const joined = useSyncExternalStore(fonts?.subscribe ?? noSubscribe, () =>
    fonts === undefined ? "" : FONT_KEYS.filter((k) => fonts.state(k).status === "ready").join(","),
  );
  return joined === "" ? [] : (joined.split(",") as FontKey[]);
}

/**
 * 닫기(포커스를 옮김 — closeFocus)·끝내기·끝낸 뒤 기다림(awaitStep). 미리보기 실패면 previewFail(→ [다시 시도]·[원래대로]).
 * 닫는 까닭을 세션에 남긴다: 끝내기로 닫으면 "done", Esc·[원래대로]는 "dropped" — 쓰는 중 문이 미뤄 둔 동작을 끝내기 뒤에만 돌린다(수정 1 I1)
 */
function useLineClose(host: ObjectHost, lines: Lines, draft: LineDraft, view: LinePageView, rootRef: { readonly current: HTMLElement | null }) {
  const [previewFail, setPreviewFail] = useState(false);
  if (previewFail && draft.status !== "failed") setPreviewFail(false);
  const close = useCallback((outcome: LineEndOutcome) => {
    const root = rootRef.current, d = lines.session.get();
    if (d === null) return;
    const to = closeFocus(root !== null && root.contains(document.activeElement), lines.session.layer() === d.page);
    const layer = root?.closest(".line-layer");
    lines.session.end(outcome);
    if (to === "pane") document.querySelector<HTMLElement>(PANE)?.focus({ preventScroll: true });
    if (to !== "line") return;
    lines.session.focus(d.line.line);
    layer?.querySelector<HTMLElement>(`[data-line="${d.line.line}"]`)?.focus({ preventScroll: true });
  }, [lines, rootRef]);
  const contentOf = useMemo(() => contentOfStore(host.store), [host]);
  const finish = useCallback(
    () => void finishLineDraft({ flow: lines.flow, session: lines.session, contentOf, close: () => close("done") }), [lines, contentOf, close],
  );
  const onStep = useCallback((step: "close" | "failed") => {
    if (step === "close") return close("done");
    setPreviewFail(true);
    lines.session.patch({ status: "failed", awaiting: null });
  }, [close, lines]);
  useSettleWait(draft, view, onStep);
  const retry = () => {
    const plan = retryPlan(previewFail, contentOf(draft.page)); // 판정·끝내기 실패면 쓰는 중으로(useLineJudge 가 다시 판정한다)
    lines.session.patch(plan.patch);
    if (plan.refetch) view.retryPreview();
  };
  const revert = () => {
    // 미리보기 실패의 [원래대로]: 칸은 곧바로 닫고(쓰는 중 문을 풀게) 되돌리기 연쇄는 흐름이 끝까지 한다 — 결과 알림도 흐름이 낸다(과제 8).
    // 거부(던짐)는 조용히 삼키지 않고 알린다(4단계 B 과제 10)
    lines.flow.revert(draft.page, draft.line.line).catch(() => lines.status(LINE_TEXT.revertFailed));
    close("dropped");
  };
  return { close, finish, retry, revert: previewFail ? revert : undefined };
}

/**
 * 끝낸 뒤 기다림(awaitStep — 판단은 line-finish.ts): 기다리기 시작할 때(awaiting 이 정해진 때) 보이던 그림과 시각을 적어 두고, 그 쪽의
 * 그림·실패·화면 안팎이 바뀔 때마다, 그리고 상한(LINE_SETTLE_MAX_MS)이 되는 때 한 번 더 본다(과제 13 수정 2 N1)
 */
function useSettleWait(draft: LineDraft, view: LinePageView, onStep: (step: "close" | "failed") => void): void {
  const mark = useRef<{ readonly awaiting: string; readonly drawn: string | null; readonly at: number } | null>(null);
  const [tick, setTick] = useState(0);
  const { drawnContent, content, previewFailed, onScreen, drawFailed } = view;
  useEffect(() => {
    const awaiting = draft.status === "settling" ? draft.awaiting : null;
    if (awaiting === null) return void (mark.current = null);
    if (mark.current?.awaiting !== awaiting) mark.current = { awaiting, drawn: drawnContent, at: performance.now() };
    const waited = performance.now() - mark.current.at;
    const page = { drawn: drawnContent, content, failed: previewFailed, onScreen, drawFailed, drawnBefore: mark.current.drawn, waited };
    const step = awaitStep(draft, page);
    if (step !== null) return onStep(step);
    const timer = setTimeout(() => setTick((n) => n + 1), Math.max(0, LINE_SETTLE_MAX_MS - waited));
    return () => clearTimeout(timer);
  }, [draft, drawnContent, content, previewFailed, onScreen, drawFailed, onStep, tick]);
}

export function LineEditor({ host, lines, draft, matrix, view, pageBlock, infos }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const notesId = useId();
  const place = editorPlace(matrix, draft.line.box, view.width, view.height);
  // 가리개는 줄 잉크 상자(결합 점·꼬리까지 — 4단계 B 과제 12b)를 덮고, 색도 그 둘레에서 읽는다(수정 1)
  const coverAt = coverRect(matrix, draft.line.box, draft.line.ink);
  const cover = useCoverColor(view.canvas, coverSampleRect(matrix, draft.line), view.width, view.drawnContent);
  const format = draftFormat(draft);
  const fontPx = draft.line.size * matrixScale(matrix) * (format?.scale ?? 1);
  const font = lineFontCss(pickLineFont(draft.line.fontName, useReadyFonts(host), format?.bold === true));
  const input = useLineDraftInput(lines.session, draft.text, inputRef);
  const settling = draft.status === "settling";
  const spin = useDelayGate(settling);
  const { close, finish, retry, revert } = useLineClose(host, lines, draft, view, rootRef);
  useLineJudge(lines.flow, lines.session);
  useFocusAtEnd(inputRef);
  useInputWidth(inputRef, input.value, font.fontFamily, place.width, fontPx, place.room);
  const canFinish = useCallback(() => !input.composing.current && ["editing", "judging"].includes(lines.session.get()?.status ?? ""), [input.composing, lines]);
  useLineOutside(rootRef, canFinish, finish);
  const above = useNotesAbove(rootRef, place.below);
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const ev = { key: e.key, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode, shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey };
    const act = lineEditorKey(ev, input.composing.current, settling);
    if (act === null) return;
    e.preventDefault();
    e.stopPropagation();
    if (act === "finish") finish();
    else if (act === "cancel") close("dropped");
  };
  return (
    <div ref={rootRef} className="line-editor" aria-busy={settling || undefined}
      style={{ left: place.left, top: place.top, transform: place.deg === 0 ? undefined : `rotate(${place.deg}deg)` }}>
      <div className="line-editor__cover" aria-hidden="true" style={{ ...coverAt, background: cover }} />
      <input ref={inputRef} type="text" className="line-editor__input" aria-label={LINE_TEXT.toolLabel} aria-describedby={input.clipped ? `${notesId} ${notesId}-clip` : notesId}
        value={input.value} readOnly={settling} spellCheck={false} autoComplete="off"
        style={{ height: Math.max(place.height, Math.ceil(fontPx * LINE_HEIGHT_EM)), fontSize: fontPx, fontFamily: font.fontFamily, fontWeight: font.fontWeight, color: format?.color }}
        onChange={input.onChange} onPaste={input.onPaste} onKeyDown={onKeyDown}
        onCompositionStart={input.onCompositionStart} onCompositionEnd={input.onCompositionEnd} />
      {spin && <span className="line-editor__settle" role="status"><Spinner /><span className="visually-hidden">{LINE_TEXT.settling}</span></span>}
      <div className="line-editor__notes" data-above={above ? "" : undefined}>
        <p id={notesId} className="line-editor__note">{LINE_TEXT.previewNote}</p>
        {input.clipped && <p id={`${notesId}-clip`} className="line-editor__note" role="status">{LINE_TEXT.clipped}</p>}
        <LineVerdictNote draft={draft} pageBlock={pageBlock} onRetry={retry} onRevert={revert} />
        <ParagraphToggle host={host} page={draft.page} line={draft.line.line} infos={infos} dirty={draft.text !== draft.line.text} onOpened={() => close("dropped")} />
        {lines.glyphFonts !== undefined && <LineFontChoiceSlot fonts={lines.glyphFonts} session={lines.session} draft={draft} inputRef={inputRef} />}
      </div>
    </div>
  );
}

/** 칸 아래(돌린 방향의 아래)에 판정 자리가 들어갈 자리가 없으면 위에 둔다(쪽 아래 끝 — 쪽은 넘친 것을 잘라 보인다) */
function useNotesAbove(rootRef: { readonly current: HTMLElement | null }, below: number): boolean {
  const [height, setHeight] = useState(0);
  // 안내 상자의 높이는 자식(판정 자리·글꼴 고르기 — 목록이 펼쳐짐 등)만 바뀌어도 바뀐다 — 그리기마다가 아니라 크기 변화를 지켜본다(과제 11 수정 1)
  useLayoutEffect(() => {
    const notes = rootRef.current?.querySelector<HTMLElement>(".line-editor__notes");
    if (notes === null || notes === undefined) return;
    setHeight(notes.offsetHeight);
    const watch = new ResizeObserver(() => setHeight(notes.offsetHeight));
    watch.observe(notes);
    return () => watch.disconnect();
  }, [rootRef]);
  return below < height + 4;
}
