// 쪽의 줄 층(4단계 A 과제 12, 스펙 5.1·5.6): [글 고치기]로 켠 쪽, 고치는 줄이 있는 쪽, 그리고 글 편집이 있고 편집 표시 보기가 켜진 쪽에만
// 그린다(평소에는 DOM 이 없다). 과제 14: 고친 줄의 표시선·고친 줄 단추·상자(LineMarkTip.tsx) — 표시선만 있는 층은 포인터를 가로채지 않는다.
// 줄마다 포커스 가능한 단추(자리·크기 = 줄 상자, 이름 = 지금 글 + 고칠 수 없으면 까닭)를 읽는 차례로 두고, 탭 차례에는 하나만 든다(roving).
// 4단계 B 과제 10: P = 포커스 줄의 서식 묶음(속성 패널)으로(D22). 층 뿌리의 data-line-page 로 묶음의 Esc 가 그 줄 단추를 찾는다.
// 같은 자리에 네 상태: 로딩(층을 켜는 중 — 단추 안 스피너가 맡고 여기는 아무것도 덮지 않는다) / 오류(문구 + [다시 시도]) / 빈 결과(문구) / 정상.
// 층은 개체 층 위에 겹치고 포인터는 줄 단추만 받는다. 고치는 줄이 이 쪽에 있으면 입력 칸(LineEditor — 과제 13)을 그린다(층이 꺼져 있어도).
// data-object-layer-skip: 개체 층의 누르기·넣기 도구가 이 층의 요소를 건너뛴다.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent, type RefObject } from "react";
import type { AppStore } from "../app/app-store.ts";
import { LINE_BLOCK_TEXT, LINE_TEXT, refusalText } from "../app/line-text.ts";
import type { Matrix, PageGeometry } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { lineEditsOn } from "../core/line-edits.ts";
import { paragraphEditsOn } from "../core/paragraph-edits.ts";
import type { LineInfo } from "../core/line-info.ts";
import type { LineInfoEntry } from "../app/line-info-store.ts";
import { insideAfter, layerBodyNeeded, paragraphHoldsPage, reloadTries, shouldReload } from "./line-entry-rules.ts";
import { lineButtonStyle, lineMatrix, lineRect } from "./line-hit.ts";
import { firstLineOf, layerKeyOf, lineLayerKey } from "./line-layer-keys.ts";
import { layerView, lineLabel, openedNotice } from "./line-layer-text.ts";
import type { LineSessionSnapshot } from "./line-session.ts";
import { LINE_EDIT_BUTTON_ID } from "./LineEditButton.tsx";
import { LineEditor, type LinePageView } from "./LineEditor.tsx";
import { LineHitWait } from "./LineHitWait.tsx";
import { LineMarkLayer, LineMarkTip, type TipTarget } from "./LineMarkTip.tsx";
import { editedLines, editingRect, firstEditedLine, infoButtonRect } from "./line-marks.ts";
import { useLineMarksOn } from "./line-marks-pref.ts";
import { lineFocusRequest } from "./line-focus-request.ts";
import { focusFormatGroup, LINE_LAYER_PAGE_ATTR } from "./line-format-focus.ts";
import type { LineWiring, ObjectHost } from "./object-host.ts";
import { ParagraphSlot } from "./ParagraphSlot.tsx";
import { TOGGLE_TEXT } from "./paragraph-toggle-steps.ts";
import { useParagraphReopen } from "./useParagraphReopen.ts";
import { Spinner } from "./Spinner.tsx";
import { useDelayGate } from "./useDelayGate.ts";
import { useLineInfo, useLineSession } from "./useLineStores.ts";
import "./LineLayer.css";

type Lines = LineWiring;

interface Props {
  readonly page: PageId;
  /** 편집 순서의 자리(0부터) — 층 이름 "n쪽 글 줄" */
  readonly index: number;
  readonly geometry: PageGeometry;
  readonly scale: number;
  readonly host: ObjectHost;
  /** 입력 칸이 쪽에서 받는 것(과제 13 — 그림의 내용 판·미리보기 실패·캔버스·층 크기). 없으면(빈 쪽) 입력 칸을 그리지 않는다 */
  readonly view?: LinePageView;
}

/**
 * 세션과 표시 조건만 읽는 얇은 겉: 이 쪽에 층이 켜졌거나 고치는 줄이 있거나 표시할 편집이 있을 때만 몸통(줄 정보 구독)을 그린다 — 다른 쪽은
 * 줄 정보를 구독하지 않는다
 */
export function LineLayer({ page, index, geometry, scale, host, view }: Props) {
  const lines = host.lines;
  const snap = useLineSession(lines?.session);
  const { marking, paragraphs } = useMarking(host.store, page);
  const session = host.paragraphs?.session; // 열린 문단 편집의 쪽에도 층을 둔다 — 문단 자리(ParagraphSlot)가 그 안에 있다(5단계 D)
  const paragraphOn = useSyncExternalStore(session?.subscribe ?? NO_SUB, () => session?.getState()?.page === page);
  if (lines === undefined || !layerBodyNeeded(page, snap.layer, snap.draft?.page, marking, paragraphOn, paragraphs)) return null;
  return <LineLayerBody page={page} index={index} geometry={geometry} scale={scale} host={host} lines={lines} snap={snap} view={view} marking={marking} paragraphOn={paragraphOn} paragraphs={paragraphs} />;
}

/**
 * marking = 이 쪽에 글 편집(줄·문단 — 5단계 D 과제 15)이 있고 편집 표시 보기가 켜졌는가(과제 14). paragraphs = 이 쪽에 문단 편집이 있는가 —
 * 설정과 상관없이 몸통을 둔다(받아지지 않는 문단 편집의 표시 — 고침 1 I2)
 */
function useMarking(store: Pick<AppStore, "getState" | "subscribe">, page: PageId): { readonly marking: boolean; readonly paragraphs: boolean } {
  const on = useLineMarksOn();
  const present = () => store.getState().doc?.history.present;
  const has = useSyncExternalStore(store.subscribe, () => { const p = present(); return p !== undefined && lineEditsOn(p, page).length > 0; });
  const paragraphs = useSyncExternalStore(store.subscribe, () => { const p = present(); return p !== undefined && paragraphEditsOn(p, page).length > 0; });
  return { marking: on && (has || paragraphs), paragraphs };
}

const NO_LINES: readonly LineInfo[] = Object.freeze([]);
const NO_SUB = () => () => {};

/**
 * 고친 줄과 열린 상자(과제 14): 지금 판 줄 정보의 편집이 있는 줄(고치는 중인 줄은 뺀다 — 입력 칸이 덮는다). 열린 상자의 줄이 더는 고친
 * 줄이 아니면(실행 취소·다른 판) 상자를 닫는다. 읽는 중에는 표시하지 않는다(덧그림이라 자리를 차지하지 않는다)
 */
function useEditedTips(entry: LineInfoEntry | undefined, editing: number | null) {
  const all = entry?.status === "ready" ? entry.info.lines : NO_LINES;
  const edited = useMemo(() => editedLines(all).filter((l) => l.line !== editing), [all, editing]);
  const [tip, setTip] = useState<TipTarget | null>(null);
  const tipLine = tip === null ? undefined : edited.find((l) => l.line === tip.line);
  if (tip !== null && tipLine === undefined) setTip(null);
  const openTip = useCallback((line: number, trigger: HTMLElement) => setTip((t) => (t?.line === line ? null : { line, trigger })), []);
  const closeTip = useCallback(() => setTip(null), []);
  return { edited, tip: tipLine === undefined ? null : { target: tip!, line: tipLine }, openTip, closeTip };
}

/**
 * 줄 층에서 줄로 들어가기: 고칠 수 없으면 까닭을 알리고, 글을 고칠 수 없는 때(보기 전용·끼워 넣는 중)도 그 까닭을. 이미 고치는 줄이
 * 있으면 덮지 않는다(친 글을 원래 글로 되돌리지 않게 — 수정 1). 문단 편집에 든 줄은 줄 칸 대신 그 문단을 다시 연다(reopen — 5단계 D 과제 15)
 */
function enterLine(host: ObjectHost, lines: Lines, page: PageId, l: LineInfo, reopen?: (l: LineInfo) => boolean): void {
  lines.session.focus(l.line);
  if (l.block !== null) return lines.status(LINE_BLOCK_TEXT[l.block]);
  const why = host.objects.blockReason();
  if (why !== null) return lines.status(why);
  if (paragraphHoldsPage(host.paragraphs, page, lines.status)) return; // 문단을 고치는 쪽(과제 14 검토 I1)
  if (lines.session.get() === null && reopen?.(l) !== true) lines.session.start(page, l);
}

/**
 * 켜진 층의 줄 정보가 판이 바뀌어(편집·회전) 아직 없으면 읽는다. 끊기면 RELOAD_TRIES 번까지 다시 읽는다 — 횟수는 그 판의 읽기를 마쳤을
 * 때만 되돌린다(reloadTries). 끊김은 몸통이 붙어 있는 동안만 센다(읽는 중 칸이 들어와 효과가 다시 돌아도 놓치지 않게)
 */
function useLayerLoad(open: boolean, status: LineInfoEntry["status"] | undefined, lines: Lines, page: PageId): void {
  const [tries, setTries] = useState(0);
  const settled = reloadTries(tries, status);
  if (settled !== tries) setTries(settled);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
  const due = shouldReload(open, status, settled);
  useEffect(() => {
    if (due) lines.flow.load(page).catch(() => void (mounted.current && setTries((t) => t + 1)));
  }, [due, settled, lines, page]);
}

/**
 * 포커스가 층 안에 있었는가 — 판이 바뀌어 단추가 새로 생기면 그때만 포커스를 되돌린다(밖의 포커스는 빼앗지 않는다 — 과제 12 수정 1, Minor 2).
 * 층이 새로 켜지면 참으로 되돌린다(insideAfter): 고친 줄이 있는 쪽은 몸통이 층이 닫혀도 붙어 있어, Esc 로 나갈 때의 거짓이 남았다(과제 14 수정 1 I1)
 */
function useLayerInside(open: boolean) {
  const inside = useRef(true);
  const wasOpen = useRef(open);
  // 렌더 중에 고친다 — 같은 렌더에서 붙는 줄 단추(useLineFocus 의 처음 값)가 이 값을 읽는다
  inside.current = insideAfter(wasOpen.current, open, inside.current);
  wasOpen.current = open;
  const onFocus = () => void (inside.current = true);
  const onBlur = (e: FocusEvent<HTMLDivElement>) => void (e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget) && (inside.current = false));
  return { inside, onFocus, onBlur };
}

/**
 * 속성 패널 쪽 항목의 요청(line-focus-request.ts — 스펙 5.3 "누르면 그 줄로"): 이 쪽의 줄 정보가 오면 첫 고친 줄(읽는 차례)의 단추(층이
 * 켜졌으면 줄 단추, 아니면 고친 줄 단추)에 포커스를 둔다. 상자는 열지 않는다. 단추가 아직 없으면(읽는 중·표시 보기 꺼짐) 기다린다
 */
function useLineFocusRequest(page: PageId, edited: readonly LineInfo[], open: boolean, rootRef: RefObject<HTMLDivElement | null>, lines: Lines): void {
  const asked = useSyncExternalStore(lineFocusRequest.subscribe, () => lineFocusRequest.pending(page));
  useEffect(() => {
    const first = asked ? firstEditedLine(edited) : null;
    if (first === null) return;
    const el = rootRef.current?.querySelector<HTMLElement>(open ? `[data-line="${first.line}"]` : `[data-line-tip="${first.line}"]`);
    if (el == null || !lineFocusRequest.take(page)) return;
    if (open) lines.session.focus(first.line);
    el.focus();
  }, [asked, edited, open, rootRef, lines, page]);
}

type BodyProps = Props & { readonly lines: Lines; readonly snap: LineSessionSnapshot; readonly marking: boolean; readonly paragraphOn: boolean; readonly paragraphs: boolean };

function LineLayerBody({ page, index, geometry, scale, host, lines, snap, view: pageView, marking, paragraphOn, paragraphs }: BodyProps) {
  const entry = useLineInfo(host.store, lines.infos, page);
  const open = snap.layer === page;
  const matrix = useMemo(() => lineMatrix(geometry, scale), [geometry, scale]);
  const view = layerView(entry);
  // 표시할 편집이 있는 쪽은 화면에 보일 때만 줄 정보를 읽는다(다시 보이면 읽는다 — 과제 14 수정 1, 검토 Minor 1).
  // 문단 세션이 열린 쪽도 읽는다 — 판이 바뀌면 문단 입력 칸(ParagraphSlot)이 줄 정보를 기다린다(5단계 D 과제 14 — 과제 13 검토 c2)
  useLayerLoad(open || paragraphOn || ((marking || paragraphs) && pageView?.onScreen === true), entry?.status, lines, page);
  const rootRef = useRef<HTMLDivElement>(null);
  const selecting = useSyncExternalStore(host.store.subscribe, () => host.store.getState().tool === "select");
  const { inside, onFocus, onBlur } = useLayerInside(open);
  const draft = snap.draft?.page === page ? snap.draft : null;
  const { edited, tip, openTip, closeTip } = useEditedTips(entry, draft?.line.line ?? null);
  const editedSet = useMemo(() => new Set(edited.map((l) => l.line)), [edited]);
  useLineFocusRequest(page, edited, open, rootRef, lines);
  const reopening = useParagraphReopen(host, page, matrix, entry?.status === "ready" ? entry.info.lines : NO_LINES);
  const enter = (l: LineInfo) => enterLine(host, lines, page, l, reopening.reopen);
  // Esc: 줄 단추가 처리하지 않은 Esc(오류·빈 결과 상태 포함)는 층을 닫고 [글 고치기]로(수정 1 — Minor 7)
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented || !open || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    lines.session.closeLayer();
    document.getElementById(LINE_EDIT_BUTTON_ID)?.focus();
  };
  return (
    <div ref={rootRef} className="line-layer" data-object-layer-skip="" data-pointer={selecting ? undefined : "off"} {...{ [LINE_LAYER_PAGE_ATTR]: page }}
      onKeyDown={onKeyDown} onFocus={onFocus} onBlur={onBlur}>
      {marking && <LineMarkLayer matrix={matrix} edited={edited} showMarks showTips={!open} openLine={tip?.line.line ?? null} onOpen={openTip}
        onEdit={enter} />}
      {open && view.kind === "lines" && (
        <LineButtons index={index} matrix={matrix} host={host} list={view.lines} focused={snap.focused} editing={draft?.line.line ?? null} inside={inside}
          edited={editedSet} openLine={tip?.line.line ?? null} onInfo={openTip} enter={enter} />
      )}
      {open && view.kind === "empty" && <p className="line-layer__note" role="status">{view.text}</p>}
      {open && (view.kind === "failed" || view.kind === "loading") && <LineFailure page={page} lines={lines} failed={view.kind === "failed" ? view.text : null} />}
      {!open && draft !== null && <div className="line-layer__line line-layer__line--editing line-layer__line--shown" aria-hidden="true" style={editingRect(matrix, draft.line)} />}
      {draft !== null && pageView !== undefined && (
        <LineEditor host={host} lines={lines} draft={draft} matrix={matrix} view={pageView} pageBlock={entry?.status === "ready" ? (entry.info.block ?? undefined) : undefined}
          infos={entry?.status === "ready" ? entry.info.lines : NO_LINES} />
      )}
      {entry?.status === "ready" && <ParagraphSlot page={page} host={host} matrix={matrix} view={entry.info} marks={marking} />}
      <LineHitWait at={reopening.at} label={TOGGLE_TEXT.busy} />
      {tip !== null && rootRef.current !== null && (
        <LineMarkTip host={host} lines={lines} page={page} line={tip.line} target={tip.target} matrix={matrix} pageBox={geometry.box} layer={rootRef.current}
          layerOpen={open} onClose={closeTip} onEdit={enter} />
      )}
    </div>
  );
}

/** 줄 층의 키(line-layer-keys.ts) 말고도 삼키는 키: 개체 단축키(화살표 옮기기·지우기·Enter 고치기)가 줄 층 포커스에서 돌지 않게(스펙 5.1) */
const SWALLOWED = new Set(["ArrowLeft", "ArrowRight", "Delete", "Backspace", "Enter", "F2", "p"]);


/** 들어가기·서식 키가 받아지지 않은 줄의 까닭: 고칠 수 없는 줄은 그 까닭, 서식 키에서 글을 모두 지운 줄은 서식을 둘 수 없다는 까닭(D1) */
function refuseKey(lines: Lines, at: LineInfo | undefined, format: boolean): void {
  if (at === undefined) return;
  if (at.block !== null) return lines.status(LINE_BLOCK_TEXT[at.block]);
  if (format && at.text === "") lines.status(refusalText({ ok: false, reason: "format-empty" }));
}

interface ButtonsProps {
  readonly index: number;
  readonly matrix: Matrix;
  readonly host: ObjectHost;
  readonly list: readonly LineInfo[];
  readonly focused: number | null;
  /** 이 쪽에서 고치는 중인 줄(테두리) */
  readonly editing: number | null;
  /** 포커스가 층 안에 있었는가(LineLayerBody) */
  readonly inside: RefObject<boolean>;
  /** 편집이 있는 줄(과제 14 — 줄 단추 옆 [i] 단추가 상자를 연다. 같은 줄에 단추를 둘 겹치지 않는다) */
  readonly edited: ReadonlySet<number>;
  readonly openLine: number | null;
  readonly onInfo: (line: number, trigger: HTMLElement) => void;
  /** 줄로 들어가기(enterLine — 문단에 든 줄이면 다시 열기) */
  readonly enter: (l: LineInfo) => void;
}

function LineButtons({ index, matrix, host, list, focused, editing, inside, edited, openLine, onInfo, enter }: ButtonsProps) {
  const lines = host.lines!;
  const ordered = useMemo(() => [...list].sort((a, b) => a.order - b.order), [list]);
  const stop = ordered.some((l) => l.line === focused) ? focused : (firstLineOf(list)?.line ?? null);
  const rootRef = useLineFocus(focused, inside);
  // Esc(leave)는 층(LineLayerBody)이 받는다 — 여기서는 막지 않고 올려 보낸다
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing || e.key === "Escape") return;
    const key = layerKeyOf(e.key, e.code);
    const act = lineLayerKey(key, list, focused);
    if (act !== null || SWALLOWED.has(key)) e.preventDefault();
    if (act?.kind === "focus") lines.session.focus(act.line);
    else if (act?.kind === "enter") enter(ordered.find((l) => l.line === act.line)!);
    else if (act?.kind === "format") focusFormatGroup(); // 묶음은 이 줄이 포커스 줄이라 이미 속성 패널에 있다(useLineFormatTarget)
    else if (key === "Enter" || key === "F2" || key === "p") refuseKey(lines, ordered.find((l) => l.line === focused), key === "p");
  };
  return (
    <div ref={rootRef} className="line-layer__group" role="group" aria-label={`${index + 1}쪽 글 줄`} onKeyDown={onKeyDown}>
      {ordered.map((l) => (
        <Fragment key={l.line}>
          <button type="button" data-line={l.line} tabIndex={l.line === stop ? 0 : -1}
            className={l.line === editing ? "line-layer__line line-layer__line--editing" : "line-layer__line"}
            aria-label={lineLabel(l)} aria-disabled={l.block !== null || undefined} title={l.block === null ? undefined : LINE_BLOCK_TEXT[l.block]}
            style={lineButtonStyle(matrix, l.box)} onFocus={() => lines.session.focus(l.line)} onClick={() => enter(l)} />
          {edited.has(l.line) && <InfoButton line={l} matrix={matrix} tabbable={l.line === stop} open={openLine === l.line} onInfo={onInfo} />}
        </Fragment>
      ))}
    </div>
  );
}

/**
 * 줄 층의 [i] 단추(과제 14): 고친 줄의 줄 단추 오른쪽 바깥. 탭 차례에는 포커스 줄의 것만(줄 단추 다음). Enter·Space 는 상자를 연다 — 줄 층의
 * Enter(들어가기)로 올려 보내지 않는다. 포커스를 받아도 세션의 포커스 줄은 바꾸지 않는다(바꾸면 포커스가 줄 단추로 옮겨진다)
 */
function InfoButton({ line, matrix, tabbable, open, onInfo }: { readonly line: LineInfo; readonly matrix: Matrix; readonly tabbable: boolean; readonly open: boolean; readonly onInfo: ButtonsProps["onInfo"] }) {
  return (
    <button type="button" className="line-layer__info" data-line-info={line.line} tabIndex={tabbable ? 0 : -1} aria-label={LINE_TEXT.infoButton} title={LINE_TEXT.infoButton}
      aria-haspopup="dialog" aria-expanded={open} style={infoButtonRect(lineRect(matrix, line.box))}
      onClick={(e) => {
        e.currentTarget.focus({ preventScroll: true });
        onInfo(line.line, e.currentTarget);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        onInfo(line.line, e.currentTarget);
      }}>
      <span aria-hidden="true">i</span>
    </button>
  );
}

/**
 * 세션의 포커스 줄이 바뀌면 그 단추에 포커스를 옮긴다. 단추가 아직 없으면 생기는 대로 옮긴다. 단추들이 새로 생길 때(층을 켬·판이 바뀜)는
 * 포커스가 층 안에 있었을 때만 — 미리보기가 줄 정보를 새로 넣거나 쪽을 넘겨 층이 따라와도 다른 곳의 포커스를 빼앗지 않게
 */
function useLineFocus(focused: number | null, inside: RefObject<boolean>) {
  const rootRef = useRef<HTMLDivElement>(null);
  const want = useRef<number | null>(inside.current ? focused : null);
  const prev = useRef(focused);
  useEffect(() => {
    if (prev.current === focused) return;
    prev.current = focused;
    want.current = focused;
  }, [focused]);
  useEffect(() => {
    if (want.current === null) return;
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-line="${want.current}"]`);
    if (el == null) return;
    want.current = null;
    if (document.activeElement !== el) el.focus();
  });
  return rootRef;
}

/** 오류(문구 + [다시 시도]). 다시 읽는 동안에는 단추 안 스피너(지연·유지)와 즉시 막기 — 읽는 중(loading)이면서 다시 시도한 게 아니면 그리지 않는다 */
function LineFailure({ page, lines, failed }: { readonly page: PageId; readonly lines: Lines; readonly failed: string | null }) {
  const [retrying, setRetrying] = useState(false);
  const spin = useDelayGate(retrying);
  const retry = useCallback(() => {
    if (retrying) return;
    setRetrying(true);
    lines.flow.retry(page).then(
      (entry) => {
        setRetrying(false);
        const first = entry.status === "ready" ? firstLineOf(entry.info.lines) : null;
        if (first !== null) lines.session.focus(first.line);
        const notice = openedNotice(entry);
        if (notice !== null) lines.status(notice);
      },
      () => setRetrying(false),
    );
  }, [retrying, lines, page]);
  if (failed === null && !retrying) return null;
  return (
    <div className="line-layer__note" aria-busy={retrying || undefined}>
      <span>{failed ?? LINE_TEXT.failed}</span>
      <button type="button" className="btn line-layer__retry" aria-disabled={retrying || undefined} onClick={retry}>
        <span className="line-layer__retry-label" data-hidden={spin ? "" : undefined}>{LINE_TEXT.retry}</span>
        {spin && <span className="line-layer__retry-spin"><Spinner /></span>}
      </button>
    </div>
  );
}
