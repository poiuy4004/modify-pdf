// 도형·선·그리기의 속성 칸(3단계 과제 13 — props-sections.tsx 의 KIND_ROWS·TOOL_ROWS 에 한 줄씩):
//  - 고른 개체: 선 색(사각형·타원만 "선 없음"), 선 굵기(pt), 채움 색("채움 없음") — 불투명도는 공통 칸에 이미 있다. 선·화살표는 끝점
//    네 칸(시작·끝의 가로·세로 위치 — 보이는 쪽 기준 pt, core/line-panel.ts — 덧붙임 A10, 스펙 4.2 "끌기로만 되는 일은 없다").
//  - 고른 것 없이 도구가 켜져 있으면 그 도구의 기본값(tool-defaults.ts): 위 칸 + 불투명도. 바꾼 값이 다음에 넣는 개체에 쓰인다.
//  - 선·채움이 모두 없어지는 바꿈은 받지 않고 칸 아래에 "선과 채움을 모두 없앨 수는 없습니다"를 보이고 알린다.
//  - 이력: 같은 개체·같은 칸을 1초 안에 이어 바꾸면 한 칸(merge 키 prop:{번호}:{칸}). 색 고르기 창에서 끄는 동안은 멈춰도 끌기 한 번이
//    한 칸(hold 키 — shape-style.ts colorMerges, 과제 13 검토 Minor 1).
//  - 둘 다 없음 경고는 고른 개체·도구가 바뀌면 지운다(칸 묶음을 대상마다 새로 그린다 — 검토 Minor 5).
//    속성 칸에서 난 바꿈은 「바꿨습니다」를 읽지 않는다(quietStatus — 과제 11 의 숫자 칸 규칙과 같다: 숫자 칸은 값을, 견본은 고름 상태를
//    스스로 읽고, 16진 칸·고르기 창은 값이 칸에 보인다. 과제 13 브라우저 확인에서 견본 한 번에 「바꿨습니다」가 겹쳐 읽혀 맞췄다).
import { useId, useMemo, useState, useSyncExternalStore, type JSX } from "react";
import { applyLineEnd, lineEndOf, lineEndRange, type Axis, type LineEnd } from "../core/line-panel.ts";
import { STROKE_WIDTH_RANGE, objectLabel, type Color, type InkObject, type LineObject, type ShapeObject } from "../core/objects.ts";
import { ColorField } from "./ColorField.tsx";
import { PanelNumberField } from "./PanelNumberField.tsx";
import { FIELD_LABELS, OPACITY_PERCENT_RANGE, adjustedText, formatNumber, invalidText, opacityFromPercent, parseField } from "./panel-fields.ts";
import type { PropsSectionProps, TargetProps } from "./props-sections.tsx";
import {
  BOTH_NONE_TEXT, WIDTH_DECIMALS, colorMerges, type ColorMerges, WIDTH_STEP, adjustedLabelText, changeFailedText, invalidLabelText, leavesNoPaint, patchDefaults, patchObject,
  sameEndsText, styleKindOfTool, widthCommit, type StyleKind, type StylePatch,
} from "./shape-style.ts";
import { getToolDefaults, setToolDefaults, subscribeToolDefaults, type ToolDefaults } from "./tool-defaults.ts";

/** 칸이 보일 모양 값. width 는 pt, opacity 가 null 이면 불투명도 칸을 두지 않는다(공통 칸에 있다) */
interface StyleView {
  readonly kind: StyleKind;
  readonly stroke: Color | null;
  readonly fill: Color | null;
  readonly width: number;
  readonly widthRange: readonly [number, number];
  readonly opacity: number | null;
}

/** 바꿈 하나를 넣는다(field: merge 키의 칸 이름, quiet: 「바꿨습니다」를 읽지 않음, live: 색 고르기 창에서 끄는 중). 받았으면 true */
type Apply = (patch: StylePatch, field: string, quiet: boolean, live?: boolean) => boolean;

interface EditorProps {
  readonly view: StyleView;
  readonly blockedBy: string | null;
  readonly announce: (text: string) => void;
  readonly apply: Apply;
  /** 색 고르기 창을 떠남 — 끌기(이력 hold)를 끝낸다(고른 개체만) */
  readonly onPickerEnd?: () => void;
}

const STROKE_LABEL: Readonly<Record<StyleKind, string>> = { shape: "선 색", line: "선 색", ink: "색" };
const WIDTH_LABEL: Readonly<Record<StyleKind, string>> = { shape: "선 굵기", line: "선 굵기", ink: "굵기" };

function WidthField({ view, blockedBy, announce, apply }: EditorProps) {
  const label = WIDTH_LABEL[view.kind];
  const onCommit = (text: string) => {
    const r = widthCommit(text, view.width, view.widthRange);
    if (r.kind === "invalid") return announce(invalidLabelText(label));
    if (r.kind === "same") return;
    if (apply({ width: r.value }, "width", true) && r.adjusted) announce(adjustedLabelText(label, r.shown, "pt"));
  };
  return (
    <PanelNumberField label={label} unit="pt" step={WIDTH_STEP} decimals={WIDTH_DECIMALS} value={Number(formatNumber(view.width, WIDTH_DECIMALS))}
      range={view.widthRange} blockedBy={blockedBy} focusKey="style:width" onCommit={onCommit} />
  );
}

/** 도구 기본값의 불투명도(고른 개체는 공통 칸이 맡는다) */
function OpacityField({ value, blockedBy, announce, apply }: { value: number } & Omit<EditorProps, "view">) {
  const onCommit = (text: string) => {
    const typed = parseField(text);
    if (typed === null) return announce(invalidText("opacity"));
    const next = opacityFromPercent(typed);
    if (Math.round(next * 100) === Math.round(value * 100)) return;
    if (apply({ opacity: next }, "opacity", true) && Math.round(typed) !== Math.round(next * 100)) announce(adjustedText("opacity", String(Math.round(next * 100))));
  };
  return (
    <PanelNumberField label={FIELD_LABELS.opacity} unit="%" step={5} decimals={0} value={Math.round(value * 100)} range={OPACITY_PERCENT_RANGE}
      blockedBy={blockedBy} focusKey="style:opacity" onCommit={onCommit} />
  );
}

/** 선 색·(채움 색)·굵기·(불투명도). 선·채움이 모두 없어지는 바꿈은 받지 않고 칸 아래에 알린다 */
function StyleEditor(props: EditorProps) {
  const { view, blockedBy, announce, apply, onPickerEnd } = props;
  const warnId = useId();
  const [warn, setWarn] = useState(false);
  const color = (field: "stroke" | "fill") => (c: Color | null, live: boolean) => {
    const patch: StylePatch = field === "stroke" ? { stroke: c } : { fill: c };
    if (leavesNoPaint(view.kind, view, patch)) {
      setWarn(true);
      return announce(BOTH_NONE_TEXT);
    }
    setWarn(false);
    apply(patch, field, true, live);
  };
  const described = warn ? warnId : undefined;
  return (
    <div className="props__style">
      <ColorField label={STROKE_LABEL[view.kind]} value={view.stroke} allowNone={view.kind === "shape" ? "선 없음" : undefined} onChange={color("stroke")}
        blockedBy={blockedBy} announce={announce} focusKey="style:stroke" describedBy={described} onPickerEnd={onPickerEnd} />
      {view.kind === "shape" && (
        <ColorField label="채움 색" value={view.fill} allowNone="채움 없음" onChange={color("fill")} blockedBy={blockedBy} announce={announce} focusKey="style:fill"
          describedBy={described} onPickerEnd={onPickerEnd} />
      )}
      {warn && <p id={warnId} className="props__warn">{BOTH_NONE_TEXT}</p>}
      <div className="props__fields">
        <WidthField {...props} />
        {view.opacity !== null && <OpacityField value={view.opacity} blockedBy={blockedBy} announce={announce} apply={apply} />}
      </div>
    </div>
  );
}

type Styled = ShapeObject | LineObject | InkObject;

function objectView(o: Styled, userUnit: number): StyleView {
  const widthRange = [STROKE_WIDTH_RANGE[0] * userUnit, STROKE_WIDTH_RANGE[1] * userUnit] as const;
  if (o.kind === "shape") return { kind: "shape", stroke: o.stroke, fill: o.fill, width: o.strokeWidth * userUnit, widthRange, opacity: null };
  if (o.kind === "line") return { kind: "line", stroke: o.stroke, fill: null, width: o.strokeWidth * userUnit, widthRange, opacity: null };
  return { kind: "ink", stroke: o.color, fill: null, width: o.width * userUnit, widthRange, opacity: null };
}

/** 고른 개체 하나에 넣는다: 바뀌었으면 objects.change(merge 키 prop:{번호}:{칸}), 받지 않으면 까닭을 알린다 */
function objectApply(p: TargetProps, o: Styled, merges: ColorMerges): Apply {
  return (patch, field, quiet, live = false) => {
    const merge = merges(field, live); // 값이 같아 넣지 않는 바꿈(창을 닫을 때)도 먼저 불러 끌기를 끝낸다
    const next = patchObject(o, patch, p.page.userUnit);
    if (next === o) return true;
    const id = p.target.id;
    if (!p.objects.change({ [id]: next }, merge)) {
      p.announce(p.objects.blockReason() ?? changeFailedText(objectLabel(o)));
      return false;
    }
    if (quiet) p.quietStatus();
    return true;
  };
}

const ENDS: readonly (readonly [LineEnd, Axis, string])[] = [
  ["from", "x", "시작 가로 위치"], ["from", "y", "시작 세로 위치"], ["to", "x", "끝 가로 위치"], ["to", "y", "끝 세로 위치"],
];

/** 끝점 칸 하나에 받은 글을 넣는다 */
function commitEnd(p: TargetProps, o: LineObject, end: LineEnd, axis: Axis, label: string, text: string): void {
  const { size, userUnit, rotation } = p.page;
  const typed = parseField(text);
  if (typed === null) return p.announce(invalidLabelText(label));
  const value = Number(formatNumber(typed, 1));
  const next = applyLineEnd(o, end, axis, value, size, userUnit, rotation);
  if (next === null) return p.announce(sameEndsText(label));
  const before = formatNumber(lineEndOf(o, end, size, userUnit, rotation)[axis], 1);
  const shown = formatNumber(lineEndOf(next, end, size, userUnit, rotation)[axis], 1);
  if (shown === before) return;
  if (!p.objects.change({ [p.target.id]: next }, { key: `prop:${p.target.id}:${end}.${axis}` })) return p.announce(p.objects.blockReason() ?? changeFailedText(objectLabel(o)));
  p.quietStatus();
  if (shown !== formatNumber(value, 1)) p.announce(adjustedLabelText(label, shown, "pt"));
}

/** 선·화살표의 끝점 네 칸(보이는 쪽 기준 pt) */
function LineEnds({ p, o }: { p: TargetProps; o: LineObject }) {
  const { size, userUnit, rotation } = p.page;
  return (
    <div className="props__fields">
      {ENDS.map(([end, axis, label]) => (
        <PanelNumberField key={`${end}.${axis}`} label={label} unit="pt" step={0.1} decimals={1} focusKey={`end:${end}.${axis}`}
          value={Number(formatNumber(lineEndOf(o, end, size, userUnit, rotation)[axis], 1))} range={lineEndRange(o, end, axis, size, userUnit, rotation)}
          blockedBy={p.blockedBy} onCommit={(text) => commitEnd(p, o, end, axis, label, text)} />
      ))}
    </div>
  );
}

/** 고른 도형·선·그리기의 줄(KIND_ROWS 의 shape·line·ink) */
export function ObjectStyleRows(p: TargetProps): JSX.Element | null {
  const o = p.target.obj;
  const id = p.target.id;
  // 색 고르기 창 끌기 번호는 개체마다 이어 센다(그리기마다 새로 만들면 끌기가 끊긴다) — 고른 개체가 바뀌면 새로(재검토 Minor 2: useMemo)
  const merges = useMemo(() => colorMerges(id), [id]);
  if (o.kind !== "shape" && o.kind !== "line" && o.kind !== "ink") return null;
  return (
    <>
      <StyleEditor key={id} view={objectView(o, p.page.userUnit)} blockedBy={p.blockedBy} announce={p.announce} apply={objectApply(p, o, merges)} onPickerEnd={merges.end} />
      {o.kind === "line" && <LineEnds p={p} o={o} />}
    </>
  );
}

function defaultsView(kind: StyleKind, d: ToolDefaults): StyleView {
  const widthRange = STROKE_WIDTH_RANGE;
  if (kind === "shape") return { kind, stroke: d.shape.stroke, fill: d.shape.fill, width: d.shape.strokeWidth, widthRange, opacity: d.shape.opacity };
  if (kind === "line") return { kind, stroke: d.line.stroke, fill: null, width: d.line.strokeWidth, widthRange, opacity: d.line.opacity };
  return { kind, stroke: d.ink.color, fill: null, width: d.ink.width, widthRange, opacity: d.ink.opacity };
}

/** 도구 기본값의 줄(TOOL_ROWS 의 rect·ellipse·line·arrow·draw) — 고른 것이 없을 때 */
export function ToolStyleRows(p: PropsSectionProps): JSX.Element | null {
  const d = useSyncExternalStore(subscribeToolDefaults, getToolDefaults);
  const kind = styleKindOfTool(p.tool);
  if (kind === null) return null;
  const apply: Apply = (patch) => {
    setToolDefaults(patchDefaults(getToolDefaults(), kind, patch));
    return true;
  };
  return <StyleEditor key={kind} view={defaultsView(kind, d)} blockedBy={p.blockedBy} announce={p.announce} apply={apply} />;
}
