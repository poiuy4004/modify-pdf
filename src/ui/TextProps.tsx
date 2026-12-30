// 텍스트 상자 속성 칸(3단계 과제 15, 스펙 4.4 — props-sections.tsx 의 KIND_ROWS.text·TOOL_ROWS.text):
//  글꼴(<select> 다섯), 크기(pt — 도구 기본값은 4~400, 고른 상자는 그 쪽의 [4·u, 400·u] — fontSizeRangePt, 최종 검토 A2.M1), 색(ColorField), 정렬(라디오 왼쪽·가운데·오른쪽), 줄 간격(배수 0.8~3, 0.1 단위). 불투명도는 공통 칸.
//  - 고른 상자: text-flow restyle 로 바꾼다 — 글꼴·크기·줄 간격은 글꼴을 받은 뒤 높이를 다시 재 넣는다(위 가장자리 고정).
//    고른 글꼴을 받는 동안 글꼴 줄 아래에 진행률 바 + [취소](FontProgress). 취소하면 바꾸지 않는다. 받지 못하면 오류 + [다시 시도].
//  - 고른 것 없이 텍스트 도구가 켜져 있으면(쓰는 중인 새 상자 포함) 도구 기본값(tool-defaults.ts). 글꼴을 고르면 미리 받기 시작한다.
//  - 이력: 같은 개체·같은 칸을 1초 안에 이어 바꾸면 한 칸(prop:{번호}:{칸}), 색 고르기 창 끌기는 끌기 한 번이 한 칸(colorMerges).
import { useId, useMemo, useState, useSyncExternalStore, type JSX } from "react";
import { FONT_FILES } from "../app/font-manifest.ts";
import { TextFlowError, type TextStylePatch } from "../app/text-flow.ts";
import { FONT_KEYS, FONT_SIZE_RANGE, LINE_HEIGHT_RANGE, fontSizeRangePt, type Color, type FontKey, type TextAlign } from "../core/objects.ts";
import { ColorField } from "./ColorField.tsx";
import { FontProgress } from "./FontProgress.tsx";
import { PanelNumberRow } from "./PanelNumberRow.tsx";
import type { PropsSectionProps, TargetProps } from "./props-sections.tsx";
import { changeFailedText, colorMerges } from "./shape-style.ts";
import { TEXT_FONT_FAILED_TEXT, type TextHost } from "./text-editing.ts";
import { getToolDefaults, setToolDefaults, subscribeToolDefaults } from "./tool-defaults.ts";
import "./TextProps.css";

/** 칸이 보일 값(크기는 pt) */
interface TextView {
  readonly font: FontKey;
  readonly size: number;
  readonly color: Color;
  readonly align: TextAlign;
  readonly lineHeight: number;
}

/** 바꿈 하나(field: merge 키의 칸, live: 색 고르기 창에서 끄는 중). 크기는 pt */
type Apply = (patch: TextStylePatch, field: string, live?: boolean) => void;

const ALIGNS: readonly (readonly [TextAlign, string])[] = [["left", "왼쪽"], ["center", "가운데"], ["right", "오른쪽"]];
const SIZE_DECIMALS = 1;
const LINE_DECIMALS = 1;

interface EditorProps {
  readonly view: TextView;
  readonly blockedBy: string | null;
  readonly announce: (text: string) => void;
  readonly apply: Apply;
  readonly text: TextHost | undefined;
  /** 받는 중·받지 못한 글꼴(고른 상자에서 고른 것). 없으면 보이는 글꼴 */
  readonly pendingFont: FontKey | null;
  readonly onCancelFont?: () => void;
  readonly onRetryFont?: () => void;
  /** 글자 색 고르기 창을 떠남 — 끌기(이력 hold)를 끝낸다(고른 상자만) */
  readonly onPickerEnd?: () => void;
  /** 크기 칸의 범위(pt). 없으면 FONT_SIZE_RANGE(도구 기본값 — 넣을 때 쪽 단위로 죈다) */
  readonly sizeRange?: readonly [number, number];
}

function TextStyleEditor({ view, blockedBy, announce, apply, text, pendingFont, onCancelFont, onRetryFont, onPickerEnd, sizeRange = FONT_SIZE_RANGE }: EditorProps) {
  const fontId = useId();
  const alignName = useId();
  const blocked = blockedBy !== null;
  const watched = pendingFont ?? view.font;
  return (
    <div className="props__style text-props">
      <div className="props__field">
        <label className="props__label" htmlFor={fontId}>글꼴</label>
        <select id={fontId} className="props__select" value={pendingFont ?? view.font} disabled={blocked} aria-describedby={blockedBy ?? undefined}
          data-panel-focus="text:font" onChange={(e) => apply({ font: e.target.value as FontKey }, "font")}>
          {FONT_KEYS.map((k) => <option key={k} value={k}>{FONT_FILES[k].label}</option>)}
        </select>
        {text !== undefined && (
          <FontProgress fonts={text.fonts} fontKey={watched} {...(onCancelFont === undefined ? {} : { onCancel: onCancelFont })}
            {...(onRetryFont === undefined ? {} : { onRetry: onRetryFont })} />
        )}
      </div>
      <ColorField label="글자 색" value={view.color} onChange={(c, live) => c !== null && apply({ color: c }, "color", live)} blockedBy={blockedBy}
        announce={announce} focusKey="text:color" onPickerEnd={onPickerEnd} />
      <fieldset className="props__radios" disabled={blocked}>
        <legend className="props__label">정렬</legend>
        {ALIGNS.map(([value, label]) => (
          <label key={value} className="props__radio">
            <input type="radio" name={alignName} value={value} checked={view.align === value} onChange={() => apply({ align: value }, "align")} />
            {label}
          </label>
        ))}
      </fieldset>
      <div className="props__fields">
        <PanelNumberRow label="크기" unit="pt" step={1} decimals={SIZE_DECIMALS} value={view.size} range={sizeRange} blockedBy={blockedBy} focusKey="text:size"
          announce={announce} onValue={(v) => apply({ size: v }, "size")} />
        <PanelNumberRow label="줄 간격" unit="배" step={0.1} decimals={LINE_DECIMALS} value={view.lineHeight} range={LINE_HEIGHT_RANGE} blockedBy={blockedBy}
          focusKey="text:lineHeight" announce={announce} onValue={(v) => apply({ lineHeight: v }, "lineHeight")} />
      </div>
    </div>
  );
}

/** 고른 텍스트 상자의 줄(KIND_ROWS.text) */
export function TextObjectRows(p: TargetProps): JSX.Element | null {
  const { id, obj: o } = p.target;
  const merges = useMemo(() => colorMerges(id), [id]);
  // 받는 중·받지 못한 글꼴 바꿈(취소하면 걷는다 — 바꾸지 않는다)
  const [pending, setPending] = useState<FontKey | null>(null);
  if (o.kind !== "text") return null;
  const u = p.page.userUnit;
  const flow = p.text?.flow;
  const apply: Apply = (patch, field, live = false) => {
    if (flow === undefined) return;
    const merge = merges(field, live);
    const next: TextStylePatch = patch.size === undefined ? patch : { ...patch, size: patch.size / u };
    if (next.font !== undefined) setPending(next.font === o.font ? null : next.font);
    flow.restyle([id], next, live, merge).then(
      (note) => {
        if (next.font !== undefined) setPending((cur) => (cur === next.font ? null : cur));
        p.quietStatus();
        if (note !== null) p.announce(note); // 글자 서명을 쪽에 맞춰 줄였다(과제 17 수정 3회차)
      },
      (e: unknown) => p.announce(e instanceof TextFlowError && e.reason === "font" ? TEXT_FONT_FAILED_TEXT : (p.objects.blockReason() ?? changeFailedText("텍스트 상자"))),
    );
  };
  const view: TextView = { font: o.font, size: o.size * u, color: o.color, align: o.align, lineHeight: o.lineHeight };
  const cancelFont = pending === null || p.text === undefined ? undefined : () => {
    p.text!.fonts.cancel(pending);
    setPending(null);
  };
  const retryFont = pending === null ? undefined : () => apply({ font: pending }, "font");
  return (
    <TextStyleEditor key={id} view={view} blockedBy={p.blockedBy} announce={p.announce} apply={apply} text={p.text} pendingFont={pending} onPickerEnd={merges.end}
      sizeRange={fontSizeRangePt(u)}
      {...(cancelFont === undefined ? {} : { onCancelFont: cancelFont })} {...(retryFont === undefined ? {} : { onRetryFont: retryFont })} />
  );
}

/** 텍스트 도구의 기본값 줄(TOOL_ROWS.text) — 고른 것이 없을 때, 쓰는 중인 새 상자도 이 값을 따른다 */
export function TextToolRows(p: PropsSectionProps): JSX.Element {
  const d = useSyncExternalStore(subscribeToolDefaults, getToolDefaults).text;
  const apply: Apply = (patch) => {
    const all = getToolDefaults();
    setToolDefaults({ ...all, text: { ...all.text, ...patch } });
    if (patch.font !== undefined) void p.text?.fonts.ensure(patch.font);
  };
  return <TextStyleEditor view={d} blockedBy={p.blockedBy} announce={p.announce} apply={apply} text={p.text} pendingFont={null} />;
}
