// 고친 줄의 표시와 상자(4단계 A 과제 14 — 스펙 5.3). 줄 층(LineLayer.tsx)이 그린다.
//  - LineMarkLayer: 표시선(aria-hidden — 뜻은 단추 이름이 전한다. 기존 셋은 CSS 테두리 div, 새 글자의 셋은 LineMarkSvg — 4단계 C 과제 12)과, 줄 층이 꺼졌을 때 고친 줄마다 투명한 단추(이름 = "고친 줄: 글. 갈래 문구").
//    단추는 줄 상자 크기(포커스 테두리)지만 포인터는 표시선 띠만 받는다 — 글자 위의 두 번 누르기·글 고르기·개체 누르기를 빼앗지 않는다.
//    선택 도구가 아니면 띠도 포인터를 받지 않는다(넣기 도구의 누르기를 빼앗지 않게). 포인터를 올리면 title 로 갈래 문구가 보인다.
//  - LineMarkTip: 줄 아래에 뜨는 작은 상자(role="dialog", aria-label="줄 편집 정보"): 갈래 문구(없으면 "글자 자리는 그대로입니다"), 형광펜·링크
//    안내, [원래대로]·[고치기]. 열리면(자리를 잰 뒤) 첫 단추에 포커스, Tab 은 상자 안에서 돈다, Esc·바깥 누름으로 닫히고 포커스는 연 단추로.
//    쪽 요소가 overflow: hidden 이라 문서 영역에 옮겨 그린다(createPortal — fixed 자리, 메모 창과 같은 방식). 움직임이 없다(reduced-motion 무관).
//  - [원래대로](4단계 B 과제 10): 되돌리기 연쇄가 엔진을 기다리므로(과제 8) 누르는 즉시 단추를 막고(aria-disabled·aria-busy — 그 줄이 서식
//    판정 등으로 바쁠 때도), 단추 안 스피너(지연·유지 — 단추 크기 그대로), 끝난 뒤 상자를 닫는다. 상자가 먼저 사라져도(편집이 없어져 줄 정보가
//    바뀜) 결과 알림은 흐름이 낸다. 거부(던짐)는 알린다.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from "react";
import { Spinner } from "./Spinner.tsx";
import { useDelayGate } from "./useDelayGate.ts";
import { useLineBusy } from "./useLineBusy.ts";
import { createPortal } from "react-dom";
import type { AppStore } from "../app/app-store.ts";
import { LINE_TEXT } from "../app/line-text.ts";
import type { Matrix, PageGeometry } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import { placeBelow, type Place } from "./float-place.ts";
import { lineRect } from "./line-hit.ts";
import { lineMarks, markStrokes, overMarks, svgMark, tipGeometry, tipLabel, tipLines } from "./line-marks.ts";
import { LineMarkSvg } from "./LineMarkSvg.tsx";
import type { LineWiring, ObjectHost } from "./object-host.ts";

type Lines = LineWiring;

const PANE = "[data-doc-pane]";
const GAP_PX = 8;

/** 열린 상자: 그 줄과 연 단추(고친 줄 단추 또는 줄 층의 [i]) */
export interface TipTarget {
  readonly line: number;
  readonly trigger: HTMLElement;
}

interface MarkLayerProps {
  readonly matrix: Matrix;
  /** 편집이 있는 줄(고치는 중인 줄은 뺀 것) */
  readonly edited: readonly LineInfo[];
  /** 표시선을 그린다(편집 표시 보기) */
  readonly showMarks: boolean;
  /** 고친 줄 단추를 둔다(표시 보기가 켜졌고 줄 층이 꺼졌을 때) */
  readonly showTips: boolean;
  readonly openLine: number | null;
  readonly onOpen: (line: number, trigger: HTMLElement) => void;
  /** 띠를 두 번 누름: 그 줄로 들어가기(줄의 두 번 누르기와 같게 — 수정 1 I3) */
  readonly onEdit: (line: LineInfo) => void;
}

export function LineMarkLayer({ matrix, edited, showMarks, showTips, openLine, onOpen, onEdit }: MarkLayerProps) {
  const strokes = useMemo(
    () => (showMarks ? lineMarks(edited).flatMap((m) => markStrokes(matrix, m.box, m.styles).map((s, i) => ({ key: `${m.line}:${i}`, s }))) : []),
    [showMarks, edited, matrix],
  );
  return (
    <>
      {strokes.map(({ key, s }) => (svgMark(s.style) ? <LineMarkSvg key={key} stroke={s} /> : (
        <div key={key} className={`line-mark line-mark--${s.axis} line-mark--${s.style}`} aria-hidden="true" style={{ left: s.left, top: s.top, width: s.width, height: s.height }} />
      )))}
      {showTips && edited.map((l) => <TipButton key={l.line} matrix={matrix} line={l} open={openLine === l.line} onOpen={onOpen} onEdit={onEdit} />)}
    </>
  );
}

/**
 * 고친 줄 단추 하나. 누름 띠는 갈래가 있는 줄(표시선이 있는 줄)에만 — "그대로" 줄에 보이지 않는 띠를 두지 않는다(키보드 단추는 그대로, 검토
 * Minor 6). 띠의 두 번 누르기는 첫 누름이 연 상자를 둘째 누름이 닫은 뒤 그 줄로 들어간다
 */
function TipButton({ matrix, line, open, onOpen, onEdit }: { readonly matrix: Matrix; readonly line: LineInfo; readonly open: boolean } & Pick<MarkLayerProps, "onOpen" | "onEdit">) {
  const g = tipGeometry(matrix, line.box);
  const label = tipLabel(line);
  const marked = line.verdict !== null && line.verdict.tags.length > 0;
  return (
    <button type="button" className="line-tip" data-line-tip={line.line} aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open}
      style={g.button} onClick={(e) => {
        e.currentTarget.focus({ preventScroll: true });
        onOpen(line.line, e.currentTarget);
      }}
      onDoubleClick={() => onEdit(line)}>
      {marked && <span className="line-tip__strip" style={g.strip} />}
    </button>
  );
}

interface TipProps {
  readonly host: ObjectHost;
  readonly lines: Lines;
  readonly page: PageId;
  readonly line: LineInfo;
  readonly target: TipTarget;
  readonly matrix: Matrix;
  /** 보이는 상자(PDF 좌표) — 그 원점으로 글자 표시 개체의 쪽 공간과 견준다 */
  readonly pageBox: PageGeometry["box"];
  /** 줄 층 요소(자리 재기·포커스 되돌리기의 기준) */
  readonly layer: HTMLElement;
  readonly layerOpen: boolean;
  readonly onClose: () => void;
  /** [고치기]: 그 줄로 들어가기(줄 층의 들어가기 길) */
  readonly onEdit: (line: LineInfo) => void;
}

export function LineMarkTip(p: TipProps) {
  const popRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const place = useTipPlace(popRef, p.layer, p.matrix, p.line.box);
  const overMark = useMarkOverlap(p.host.store, p.page, p.line.box, p.pageBox);
  // 문서 영역은 열 때 잡아 둔다 — 쪽의 마지막 편집을 돌리면 줄 층째 떨어져 나가 거기서 찾을 수 없다(수정 1 I2)
  const [pane] = useState(() => p.layer.closest<HTMLElement>(PANE));
  const back = () => restoreFocus(p.target, p.layer, pane, p.line.line, p.layerOpen);
  const close = (restore: boolean) => {
    p.onClose();
    if (restore) back();
  };
  useTipOutside(popRef, p.target.trigger, () => close(true));
  useFocusWhenPlaced(place !== null, firstRef);
  useRestoreOnVanish(back);
  const revert = useRevertPress(p, close, back);
  if (pane === null) return null;
  return createPortal(
    <div ref={popRef} className="line-tip-pop" role="dialog" aria-label={LINE_TEXT.tipDialog} data-object-layer-skip="" onKeyDown={(e) => tipKey(e, popRef, () => close(true))}
      style={place === null ? { visibility: "hidden" } : { left: place.left, top: place.top }}>
      {tipLines(p.line, overMark).map((t) => <p key={t} className="line-tip-pop__text">{t}</p>)}
      <div className="line-tip-pop__row">
        {/* data-paragraph-block: 문단을 고치는 동안 막는다(writing-gate.ts PARAGRAPH_BLOCK_ATTR) */}
        <button ref={firstRef} type="button" className={revert.busy ? "btn btn--busy" : "btn"} aria-label={LINE_TEXT.revert} aria-disabled={revert.busy || undefined} data-paragraph-block=""
          aria-busy={revert.busy || undefined} onClick={revert.press}>
          {revert.spin && <span className="btn__spinner"><Spinner /></span>}
          {LINE_TEXT.revert}
        </button>
        {/* 알림 영역은 처음부터 붙여 두고 내용만 바꾼다(새로 끼운 live 영역은 일부 낭독기가 읽지 않는다 — 수정 1) */}
        <span className="visually-hidden" role="status" aria-live="polite">{revert.spin ? LINE_TEXT.settling : ""}</span>
        <button type="button" className="btn" onClick={() => editLine(p, back)}>{LINE_TEXT.edit}</button>
      </div>
    </div>,
    pane,
  );
}

/**
 * [원래대로] 단추의 바쁨과 누르기: 바쁨 = 이 상자에서 누른 되돌리기가 진행 중이거나 그 줄이 흐름에서 바쁨(서식 판정·다른 되돌리기). 바쁘면
 * 누르기를 받지 않는다(즉시 막힘). spin = 단추 안 스피너(200ms 지연·최소 유지 — useDelayGate)
 */
function useRevertPress(p: TipProps, close: (restore: boolean) => void, back: () => void) {
  const [pending, setPending] = useState(false);
  const flowBusy = useLineBusy(p.lines.flow, p.page, p.line.line);
  const busy = pending || flowBusy;
  const spin = useDelayGate(busy);
  const press = () => {
    if (busy) return;
    revertLine(p, setPending, close, back);
  };
  return { busy, spin, press };
}

/**
 * [원래대로]: 고치는 줄이 있거나 글을 고칠 수 없으면(보기 전용·끼워 넣는 중) 까닭만 알린다. 아니면 되돌리기 연쇄(flow.revert — 이력 한 칸,
 * 알림도 흐름이 낸다)를 기다린 뒤 닫는다. 던지면 알리고 단추를 푼다(상자는 열린 채 — 다시 누를 수 있다)
 */
function revertLine(p: TipProps, setPending: (on: boolean) => void, close: (restore: boolean) => void, back: () => void): void {
  if (p.lines.session.get() !== null) return p.lines.status(LINE_TEXT.writingBlocked);
  const why = p.host.objects.blockReason();
  if (why !== null) return p.lines.status(why);
  setPending(true);
  p.lines.flow.revert(p.page, p.line.line).then(
    () => {
      setPending(false);
      close(false);
      // 줄 정보가 새 판으로 바뀐 뒤 — 연 단추가 사라졌으면(고친 줄 단추) 줄 단추나 문서 영역으로
      requestAnimationFrame(back);
    },
    () => {
      setPending(false);
      p.lines.status(LINE_TEXT.revertFailed);
    },
  );
}

/** [고치기]: 상자를 닫고 줄 층의 들어가기 길로. 들어가지 못했으면(까닭은 들어가기 길이 알린다) 포커스를 연 단추로 */
function editLine(p: TipProps, back: () => void): void {
  p.onClose();
  p.onEdit(p.line);
  const d = p.lines.session.get();
  if (d === null || d.page !== p.page || d.line.line !== p.line.line) back();
}

/**
 * 포커스 되돌리기: 연 단추 → (없어졌으면) 줄 층의 그 줄 단추 → 줄 층이 켜진 채 붙어 있으면 층에 맡김(줄 단추를 다시 읽는 중 — 층이
 * 되살린다) → 문서 영역(열 때 잡아 둔 것 — 줄 층이 떨어져 나가도 남는다, 수정 1 I2)
 */
function restoreFocus(t: TipTarget, layer: HTMLElement, pane: HTMLElement | null, line: number, layerOpen: boolean): void {
  const opts = { preventScroll: true };
  if (t.trigger.isConnected) return t.trigger.focus(opts);
  const button = layer.isConnected ? layer.querySelector<HTMLElement>(`[data-line="${line}"]`) : null;
  if (button !== null) return button.focus(opts);
  if (layerOpen && layer.isConnected) return;
  if (pane?.isConnected === true) pane.focus(opts);
}

/**
 * 상자가 스스로 닫히지 않고 사라질 때(상자를 연 채 ⌘Z 로 그 편집이 없어짐 등 — 검토 Minor 2): 포커스가 상자와 함께 사라져 BODY 로 빠졌으면
 * 되돌린다. 닫기 길(Esc·바깥 누름·[원래대로]·[고치기])은 이미 옮겼으므로 건드리지 않는다
 */
function useRestoreOnVanish(back: () => void): void {
  const latest = useRef(back);
  useEffect(() => void (latest.current = back));
  useEffect(() => () => {
    const a = document.activeElement;
    if (a === null || a === document.body) latest.current();
  }, []);
}

/** 상자 안의 키: Tab 은 상자 안에서 돈다. Esc 는 닫는다. 수정 키 없는 키는 상자 밖(줄 층·개체 키·도구 키)으로 넘기지 않는다 */
function tipKey(e: KeyboardEvent<HTMLDivElement>, popRef: RefObject<HTMLDivElement | null>, close: () => void): void {
  if (e.key === "Tab") {
    const items = [...(popRef.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (first === undefined || last === undefined) return;
    if (e.shiftKey && active === first) (e.preventDefault(), last.focus());
    else if (!e.shiftKey && active === last) (e.preventDefault(), first.focus());
    return;
  }
  if (e.metaKey || e.ctrlKey) return;
  e.stopPropagation();
  if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
  e.preventDefault();
  close();
}

/** 자리를 잰 뒤(보이게 된 뒤) 한 번 첫 단추에 포커스 — visibility: hidden 인 요소는 포커스를 받지 않는다(메모 창과 같다) */
function useFocusWhenPlaced(placed: boolean, firstRef: RefObject<HTMLButtonElement | null>): void {
  const done = useRef(false);
  useEffect(() => {
    if (!placed || done.current) return;
    done.current = true;
    firstRef.current?.focus({ preventScroll: true });
  }, [placed, firstRef]);
}

/** 상자의 자리(fixed — 화면 px): 줄 아래(자리가 없으면 위), 줄 가운데에 맞추고 문서 영역 안에 가둔다. 스크롤·창 크기가 바뀌면 다시 잰다 */
function useTipPlace(popRef: RefObject<HTMLElement | null>, layer: HTMLElement, matrix: Matrix, box: LineInfo["box"]): Place | null {
  const [place, setPlace] = useState<Place | null>(null);
  useLayoutEffect(() => {
    const pop = popRef.current, pane = layer.closest<HTMLElement>(PANE);
    if (pop === null || pane === null) return;
    const measure = () => {
      const L = layer.getBoundingClientRect(), B = pane.getBoundingClientRect(), r = lineRect(matrix, box, 0);
      const anchor = { left: L.left + r.left, top: L.top + r.top, right: L.left + r.left + r.width / 2, bottom: L.top + r.top + r.height };
      const next = placeBelow(anchor, { width: pop.offsetWidth, height: pop.offsetHeight }, B, GAP_PX);
      setPlace((old) => (old !== null && old.left === next.left && old.top === next.top ? old : next));
    };
    measure();
    let frame: number | null = null;
    const soon = () => void (frame === null && (frame = requestAnimationFrame(() => ((frame = null), measure()))));
    pane.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      pane.removeEventListener("scroll", soon);
      window.removeEventListener("resize", soon);
    };
  }, [popRef, layer, matrix, box]);
  return place;
}

/** 바깥 누르기로 닫는다(상자와 연 단추 안은 빼고 — 연 단추를 다시 누르면 층이 닫는다). 누르기는 삼키지 않는다 */
function useTipOutside(popRef: RefObject<HTMLElement | null>, trigger: HTMLElement, onOutside: () => void): void {
  const latest = useRef(onOutside);
  useEffect(() => void (latest.current = onOutside));
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target;
      if (t instanceof Node && (popRef.current?.contains(t) === true || trigger.contains(t))) return;
      latest.current();
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [popRef, trigger]);
}

/** 그 쪽에 화면에서 넣은 글자 표시(형광펜·밑줄·취소선 — 개체 종류 mark)가 줄 상자와 겹치는가(문서 상태를 구독한다) */
function useMarkOverlap(store: Pick<AppStore, "getState" | "subscribe">, page: PageId, box: LineInfo["box"], pageBox: PageGeometry["box"]): boolean {
  const present = useSyncExternalStore(store.subscribe, () => store.getState().doc?.history.present);
  return useMemo(() => {
    if (present === undefined) return false;
    const ids = Object.hasOwn(present.layers, page) ? (present.layers[page] ?? []) : [];
    const quads = ids.flatMap((id) => {
      const o = Object.hasOwn(present.objects, id) ? present.objects[id] : undefined;
      return o?.kind === "mark" ? [o.quads] : [];
    });
    return overMarks(box, [pageBox[0], pageBox[1]], quads);
  }, [present, page, box, pageBox]);
}
