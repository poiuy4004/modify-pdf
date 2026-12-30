// 속성 패널의 줄 서식 묶음(4단계 B 과제 10 — 스펙 5.4, 계획 D21·D22): 색(ColorField), 크기(pt — PanelNumberRow), 굵게(aria-pressed 토글)와
// 그 아래 "굵게는 획을 더해 표현합니다". 바꿀 때마다 바꾼 칸 하나를 기존 서식에 합친 정규형(mergeFormat)을 onChange 로 넘긴다 — 줄 층이면
// 흐름의 판정(LineFormatPanel), 입력 중이면 초안.
//  - 뿌리 <fieldset data-line-format>: 입력 칸의 바깥 누르기·포커스 이탈이 이 안을 "안쪽"으로 본다(useLineOutside — D22).
//  - 입력 중(drafting)에는 단추(견본·굵게)와 고르기 창의 mousedown 기본 동작을 막아 포커스가 입력 칸에 남는다(누르기는 click 으로 그대로 —
//    pressKeepsInput). 계획은 pointerdown 을 적었지만 포커스 옮김은 mousedown 의 기본 동작이라 mousedown 에서 막는다(브라우저 확인). 크기 칸에서
//    Enter, 색 고르기 창·16진 칸에서 값을 넣으면 포커스를 입력 칸으로 돌려보낸다(줄 층에서 왔으면 그대로). 고르기 창을 값 없이 닫아 포커스를
//    잃었으면 입력 칸으로. 묶음 안 Esc(칸이 먼저 쓰지 않은 것) → 입력 칸 / 그 줄 단추.
//  - 견본 화살표는 포커스만 옮기고 Space·Enter·누르기로 고른다(ColorField confirmPick — 수정 1, D21: 끝난 값만 판정·이력에).
//  - 바쁨(busy — 줄 층에서 엔진 판정을 기다림): 묶음 aria-busy·aria-disabled 를 즉시, 바꿈은 받지 않는다, 묶음 제목 옆 스피너(지연·유지 —
//    useDelayGate). 고르기 창(<input type=color>)은 disabled 로 만들지 않는다 — 포커스가 body 로 빠지지 않게(aria-disabled 로 막는다).
//    바쁘거나 끝내는 중(locked — 스피너는 입력 칸 옆에 이미 있다)에 들어온 바꿈은 넣지 않고 그 사실을 알린다(formatGate — 조용히 버리지 않는다).
//  - 원본이 너무 작아 크기 범위가 비면 크기 칸만 막고 까닭을 보인다(view.sizeBlocked).
//  - 거절·실패 문구는 묶음 아래 role="status"(실패면 [다시 시도]).
import { useId, useState, type KeyboardEvent, type MouseEvent } from "react";
import { LINE_TEXT } from "../app/line-text.ts";
import type { LineFormat } from "../core/line-format.ts";
import { sameFormat } from "../core/line-format.ts";
import type { LineInfo } from "../core/line-info.ts";
import type { Color } from "../core/objects.ts";
import { ColorField } from "./ColorField.tsx";
import { focusInFormatGroup, focusLineInput, LINE_FORMAT_ATTR } from "./line-format-focus.ts";
import { formatGate, LINE_FORMAT_TEXT, LINE_SIZE_DECIMALS, lineFormatView, mergeFormat, pressKeepsInput, sizeRangeText, type FormatChange, type LineFormatView } from "./line-format-view.ts";
import { PanelNumberRow } from "./PanelNumberRow.tsx";
import { Spinner } from "./Spinner.tsx";
import { useDelayGate } from "./useDelayGate.ts";
import "./LineFormatRows.css";

export interface LineFormatRowsProps {
  readonly line: LineInfo;
  readonly format: LineFormat | undefined;
  /** 지금 글(입력 중이면 초안 글) — 비면 막힌다(D1) */
  readonly text: string;
  readonly userUnit: number;
  /** 엔진 판정을 기다린다(줄 층 — aria-busy·스피너) */
  readonly busy: boolean;
  /** 바꿀 수 없는 때(입력 칸이 끝내는 중) — 막기만 */
  readonly locked: boolean;
  /** 입력 중(초안) */
  readonly drafting: boolean;
  /** 패널 수준 막힘 문구(보기 전용·끼워 넣는 중). 없으면 null */
  readonly blocked: string | null;
  readonly onChange: (next: LineFormat | undefined) => void;
  readonly announce: (text: string) => void;
  /** 포커스 되살리기 열쇠의 앞부분(usePanelFocus) */
  readonly focusKey: string;
  /** 거절·실패 문구(없으면 null) */
  readonly status: string | null;
  /** 실패의 [다시 시도](없으면 단추가 없다) */
  readonly onRetry?: () => void;
  /** 묶음 안 Esc */
  readonly onEscape: () => void;
}

/** 값을 넣은 뒤(입력 중) 포커스가 아직 묶음 안이면 입력 칸으로 돌려보낸다 — 이미 다른 곳으로 나갔으면(blur 로 넣음) 빼앗지 않는다 */
const backToInput = (drafting: boolean) => void (drafting && focusInFormatGroup() && focusLineInput());

/** 고르기 창이 끝났다(blur — 값 없이 닫음 포함): 입력 중인데 포커스가 어디에도 없으면(body) 입력 칸으로. 다른 칸으로 옮겼으면 그대로 */
const pickerEnded = (drafting: boolean) =>
  drafting && requestAnimationFrame(() => (document.activeElement === null || document.activeElement === document.body) && focusLineInput());

export function LineFormatRows(p: LineFormatRowsProps) {
  const ids = { reason: useId(), busy: useId(), range: useId(), note: useId(), size: useId() };
  const view = lineFormatView(p.line, p.format, p.userUnit, p.text);
  const reason = p.blocked ?? view.blocked;
  const off = reason !== null || p.busy || p.locked;
  const spin = useDelayGate(p.busy);
  const change = (c: FormatChange) => {
    const refused = formatGate(reason, p.busy, p.locked);
    if (refused !== null) return p.announce(refused);
    const next = mergeFormat(p.line, p.format, c, p.userUnit);
    if (!sameFormat(next, p.format)) p.onChange(next);
  };
  const onMouseDown = (e: MouseEvent<HTMLFieldSetElement>) => {
    if (pressKeepsInput(p.drafting, e.target instanceof Element ? e.target : null)) e.preventDefault();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLFieldSetElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    p.onEscape();
  };
  const describe = { reason: reason === null ? null : ids.reason, busy: off && reason === null ? ids.busy : null };
  // data-paragraph-block: 문단을 고치는 동안 누르기를 막는다(writing-gate.ts PARAGRAPH_BLOCK_ATTR — 키로 바꾸면 지킴이 닫고 알린다)
  return (
    <fieldset className="line-format" {...{ [LINE_FORMAT_ATTR]: "" }} data-paragraph-block="" aria-busy={p.busy || undefined} aria-disabled={off || undefined}
      onMouseDown={onMouseDown} onKeyDown={onKeyDown}>
      <legend className="line-format__legend">
        <span>{LINE_FORMAT_TEXT.legend}</span>
        {spin && <span className="line-format__spin"><Spinner /></span>}
      </legend>
      <span id={ids.busy} hidden>{LINE_FORMAT_TEXT.applying}</span>
      {reason !== null && <p id={ids.reason} className="props__reason">{reason}</p>}
      {reason === null && view.sizeBlocked !== null && <p id={ids.size} className="props__reason">{view.sizeBlocked}</p>}
      <LineColorRow {...p} view={view} blockedBy={describe.reason} change={change} />
      <div className="props__fields" onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && backToInput(p.drafting)}>
        <PanelNumberRow label={LINE_FORMAT_TEXT.size} unit="pt" step={1} decimals={LINE_SIZE_DECIMALS} value={view.sizePt} range={view.sizeRange}
          blockedBy={describe.reason ?? (view.sizeBlocked === null ? describe.busy : ids.size)} focusKey={`${p.focusKey}:size`} announce={p.announce} onValue={(v) => change({ sizePt: v })}
          describedBy={ids.range} />
        <span id={ids.range} hidden>{sizeRangeText(view.sizeRange)}</span>
      </div>
      <BoldToggle on={view.bold} off={off} describedBy={[describe.reason, describe.busy, ids.note].filter((x) => x !== null).join(" ")} noteId={ids.note}
        focusKey={`${p.focusKey}:bold`} onToggle={() => change({ bold: !view.bold })} />
      <LineFormatStatus status={p.status} busy={p.busy} onRetry={p.onRetry} />
    </fieldset>
  );
}

/**
 * 색 칸: 고르기 창에서 끄는 동안(live)은 판정·이력에 넣지 않고(D21) 칸에만 보이며, 창을 닫거나(change) 견본·16진으로 넣은 끝난 값만 바꾼다.
 * 끄는 값을 칸에 두지 않으면 React 가 창의 값을 옛 값으로 되돌려 닫을 때의 change 가 옛 값이 된다
 */
function LineColorRow(p: LineFormatRowsProps & { readonly view: LineFormatView; readonly blockedBy: string | null; readonly change: (c: FormatChange) => void }) {
  const [live, setLive] = useState<Color | null>(null);
  const onChange = (c: Color | null, isLive: boolean) => {
    if (isLive) return setLive(c);
    setLive(null);
    p.change({ color: c });
    backToInput(p.drafting);
  };
  return (
    <ColorField label={LINE_FORMAT_TEXT.color} value={live ?? p.view.color} onChange={onChange} blockedBy={p.blockedBy} announce={p.announce}
      focusKey={`${p.focusKey}:color`} confirmPick onPickerEnd={() => {
        setLive(null);
        pickerEnded(p.drafting);
      }} />
  );
}

/** 굵게 토글(aria-pressed)과 그 아래 흉내 굵게 안내(스펙 3.2 문구와 같은 뜻) */
function BoldToggle({ on, off, describedBy, noteId, focusKey, onToggle }: {
  readonly on: boolean; readonly off: boolean; readonly describedBy: string; readonly noteId: string; readonly focusKey: string; readonly onToggle: () => void;
}) {
  return (
    <div className="line-format__bold">
      <button type="button" className="btn line-format__toggle" aria-pressed={on} aria-disabled={off || undefined} aria-describedby={describedBy}
        data-focus-key={focusKey} onClick={onToggle}>
        {LINE_FORMAT_TEXT.bold}
      </button>
      <p id={noteId} className="props__hint">{LINE_FORMAT_TEXT.boldNote}</p>
    </div>
  );
}

/** 거절·실패 문구(role="status" — 바뀌면 읽힌다). 실패면 [다시 시도](바쁜 동안 즉시 막힘 — 스피너는 묶음 제목 옆 하나) */
function LineFormatStatus({ status, busy, onRetry }: { readonly status: string | null; readonly busy: boolean; readonly onRetry: (() => void) | undefined }) {
  return (
    <div className="line-format__status" role="status" aria-live="polite">
      {status !== null && <p className="line-format__status-text">{status}</p>}
      {status !== null && onRetry !== undefined && (
        <button type="button" className="btn props__btn" aria-disabled={busy || undefined} onClick={() => !busy && onRetry()}>{LINE_TEXT.retry}</button>
      )}
    </div>
  );
}
