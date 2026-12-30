// 글자 표시·메모의 속성 칸(3단계 과제 16 — props-sections.tsx 의 KIND_ROWS·TOOL_ROWS 에 한 줄씩):
//  - 고른 글자 표시·메모: 「색」 하나(글자 표시는 고르기·색 바꾸기·지우기만 — 옮기기·크기 바꾸기 칸이 없다, 메모는 자리를 끌어 옮긴다).
//    색 고르기 창에서 한 번 끄는 것은 이력 한 칸(colorMerges — 과제 13 과 같다).
//  - 글자 표시 도구(고른 것 없음): 그 도구의 기본 색 + 「영역으로 칠하기」(키보드 길 — 가로 위치·세로 위치·너비·높이 pt, 보이는 쪽 기준·
//    왼위 원점, 덧붙임 A10) + [칠하기]. 칠하면 지금 쪽에 글자 표시 하나(objects.add — 넣지 못하면 까닭을 알린다). 칠한 뒤에는 새 표시를
//    고르지 않고 포커스를 [칠하기]에 둔다 — 키보드로 잇달아 칠한다(area-paint.ts, 최종 검토 B.I1).
//  - 메모 도구(고른 것 없음): 기본 색.
import { useId, useMemo, useRef, useState, useSyncExternalStore, type JSX } from "react";
import { MARK_AREA_DEFAULT, areaQuads, clampArea, type MarkArea } from "../core/mark-area.ts";
import { objectLabel, type Color, type MarkStyle } from "../core/objects.ts";
import { ColorField } from "./ColorField.tsx";
import { paintArea } from "./area-paint.ts";
import { MARK_TOOL_STYLE } from "./mark-tool.ts";
import { PanelNumberField } from "./PanelNumberField.tsx";
import { formatNumber, parseField } from "./panel-fields.ts";
import type { PropsSectionProps, TargetProps } from "./props-sections.tsx";
import { changeFailedText, colorMerges, invalidLabelText } from "./shape-style.ts";
import { getToolDefaults, setToolDefaults, subscribeToolDefaults } from "./tool-defaults.ts";
import "./MarkBar.css";

/** 영역이 쪽과 겹치지 않거나 너무 얇아 칠하지 못했을 때 */
export const AREA_EMPTY_TEXT = "칠할 영역이 쪽 안에 없거나 너무 얇습니다";

/** 고른 글자 표시·메모의 색(KIND_ROWS 의 mark·note) */
export function ColorObjectRows(p: TargetProps): JSX.Element | null {
  const { id, obj } = p.target;
  const merges = useMemo(() => colorMerges(id), [id]);
  if (obj.kind !== "mark" && obj.kind !== "note") return null;
  const onChange = (c: Color | null, live: boolean) => {
    const merge = merges("color", live); // 값이 같아도 먼저 불러 끌기를 끝낸다
    if (c === null || c === obj.color) return;
    if (!p.objects.change({ [id]: { ...obj, color: c } }, merge)) return p.announce(p.objects.blockReason() ?? changeFailedText(objectLabel(obj)));
    p.quietStatus();
  };
  return (
    <div className="props__style">
      <ColorField key={id} label="색" value={obj.color} onChange={onChange} blockedBy={p.blockedBy} announce={p.announce} focusKey="style:color" onPickerEnd={merges.end} />
    </div>
  );
}

const AREA_FIELDS: readonly (readonly [keyof MarkArea, string])[] = [["x", "가로 위치"], ["y", "세로 위치"], ["w", "너비"], ["h", "높이"]];

/** 영역으로 칠하기: 네 칸과 [칠하기] */
function AreaPaint({ p, style }: { p: PropsSectionProps; style: MarkStyle }) {
  const headId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const page = p.page;
  const [area, setArea] = useState<MarkArea>(() => (page === null ? MARK_AREA_DEFAULT : clampArea(MARK_AREA_DEFAULT, page.visibleSize)));
  if (page === null || page.id === undefined) return null;
  const vis = page.visibleSize;
  const range = (k: keyof MarkArea): readonly [number, number] => (k === "x" ? [0, vis.width] : k === "y" ? [0, vis.height] : [0, k === "w" ? vis.width : vis.height]);
  const commit = (k: keyof MarkArea, label: string, text: string) => {
    const typed = parseField(text);
    if (typed === null) return p.announce(invalidLabelText(label));
    const [lo, hi] = range(k);
    setArea((a) => ({ ...a, [k]: Math.min(hi, Math.max(lo, Number(formatNumber(typed, 1)))) }));
  };
  const paint = () => {
    const quads = areaQuads(area, page.size, page.userUnit, page.rotation);
    if (quads.length === 0) return p.announce(AREA_EMPTY_TEXT);
    if (!paintArea({ objects: p.objects, report: p.announce }, page.id!, { kind: "mark", style, quads, color: getToolDefaults().mark[style] })) return;
    if (document.activeElement !== button.current) button.current?.focus({ preventScroll: true });
  };
  return (
    <section className="props__area" aria-labelledby={headId}>
      <h4 id={headId} className="props__subheading">영역으로 칠하기</h4>
      <div className="props__fields">
        {AREA_FIELDS.map(([k, label]) => (
          <PanelNumberField key={k} label={label} unit="pt" step={1} decimals={1} value={Number(formatNumber(area[k], 1))} range={range(k)} blockedBy={p.blockedBy}
            focusKey={`area:${k}`} onCommit={(text) => commit(k, label, text)} />
        ))}
      </div>
      <div className="props__actions">
        <button ref={button} type="button" className="btn props__btn" onClick={paint} disabled={p.blockedBy !== null} aria-describedby={p.blockedBy ?? undefined}>칠하기</button>
      </div>
    </section>
  );
}

/** 글자 표시 도구의 기본 색과 영역으로 칠하기(TOOL_ROWS 의 highlight·underline·strike) */
export function MarkToolRows(p: PropsSectionProps): JSX.Element | null {
  const d = useSyncExternalStore(subscribeToolDefaults, getToolDefaults);
  const style = MARK_TOOL_STYLE[p.tool];
  if (style === undefined) return null;
  const onChange = (c: Color | null) => void (c !== null && setToolDefaults({ mark: { ...getToolDefaults().mark, [style]: c } }));
  return (
    <>
      <div className="props__style">
        <ColorField key={style} label="색" value={d.mark[style]} onChange={onChange} blockedBy={p.blockedBy} announce={p.announce} focusKey="style:color" />
      </div>
      <AreaPaint key={`${style}:${p.page?.id ?? ""}`} p={p} style={style} />
    </>
  );
}

/** 메모 도구의 기본 색(TOOL_ROWS 의 note) */
export function NoteToolRows(p: PropsSectionProps): JSX.Element | null {
  const d = useSyncExternalStore(subscribeToolDefaults, getToolDefaults);
  const onChange = (c: Color | null) => void (c !== null && setToolDefaults({ note: { color: c } }));
  return (
    <div className="props__style">
      <ColorField label="색" value={d.note.color} onChange={onChange} blockedBy={p.blockedBy} announce={p.announce} focusKey="style:color" />
    </div>
  );
}
