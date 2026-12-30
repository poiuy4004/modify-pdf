// 양식 칸 입력 층(5단계 C 과제 15, 스펙 5.3·D17·D21). 양식 화면 덩어리(form-ui)에 들어 있고, FormSlot 이 덩어리를 받은 뒤에만 그린다.
//  - 칸마다 쪽 위 절대 위치 요소 하나: 칸 테두리(양식 표시), 꼬리표(필수 *·대체 글꼴·스크립트 실행 안 함·채우지 못함), 투명 입력 자리.
//    쪽 그림에 채운 모양을 그리는 것은 엔진 미리보기다(D21) — 이 층의 입력은 포커스를 받을 때만 불투명하다.
//  - 막힌 칸은 점선 테두리만 두고 입력은 없다(까닭의 셈은 양식 알림 줄이 낸다).
//  - 기다리는 데이터가 없다(값은 문서 상태, 채우지 못한 칸은 창고에서 바로 읽는다) — 이 층의 로딩 표시는 없다.
import { Fragment, useMemo, useState, useSyncExternalStore } from "react";
import { FORM_TEXT } from "../app/form-text.ts";
import { matrixScale } from "../core/object-layer-geometry.ts";
import type { PageGeometry } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { FormSummary } from "../core/form-fields.ts";
import { pageFieldOrder } from "../core/form-order.ts";
import { NO_FIELD_VALUES } from "../core/form-values.ts";
import { fieldBoxes, type FieldBox, type FieldMark } from "./form-layer-view.ts";
import type { FieldProps } from "./form-nav.ts";
import { FormChoice } from "./FormChoice.tsx";
import { FormTextInput } from "./FormTextInput.tsx";
import { FormToggle } from "./FormToggle.tsx";
import { lineMatrix } from "./line-hit.ts";
import type { FormWiring, ObjectHost } from "./object-host.ts";
import "./FormLayer.css";

export interface FormLayerProps {
  readonly page: PageId; readonly host: ObjectHost; readonly forms: FormWiring; readonly summary: FormSummary;
  /** 이 쪽이 바탕 원본의 몇 번째 쪽인가(0부터) */ readonly sourceIndex: number;
  readonly geometry: PageGeometry; readonly scale: number;
}

const NONE: readonly string[] = Object.freeze([]);
const MARK_TEXT: Readonly<Record<FieldMark, string>> = {
  required: FORM_TEXT.required, substitute: FORM_TEXT.substitute, script: FORM_TEXT.script, unfilled: FORM_TEXT.unfilled,
};

/** 꼬리표 글: 필수는 "*" 로 줄여 보이고(낭독용 이름에는 "필수") 나머지는 그대로 */
const tagText = (m: FieldMark) => (m === "required" ? "*" : MARK_TEXT[m]);

function Field(p: FieldProps & { readonly box: FieldBox }) {
  const { field, box } = p;
  if (field.block !== null) return <div className="form-box form-box--blocked" aria-hidden="true" style={boxStyle(box)} />;
  const input = field.kind === "text" ? <FormTextInput {...p} /> : field.kind === "check" || field.kind === "radio" ? <FormToggle {...p} /> : <FormChoice {...p} />;
  return (
    <div className="form-box" style={boxStyle(box)} data-unfilled={box.marks.includes("unfilled") ? "" : undefined}>
      {input}
      {box.marks.length > 0 && (
        <span className="form-box__tags" aria-hidden="true">
          {box.marks.map((m) => <span key={m} className="form-box__tag" data-mark={m}>{tagText(m)}</span>)}
        </span>
      )}
    </div>
  );
}

/** 같은 칸의 위젯 상자끼리 묶는다(fieldBoxes 는 칸 차례대로 내므로 이어진 것만 모으면 된다) */
function groupByField(boxes: readonly FieldBox[]): FieldBox[][] {
  const groups: FieldBox[][] = [];
  for (const b of boxes) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last[0]!.field === b.field) last.push(b);
    else groups.push([b]);
  }
  return groups;
}

/** 낭독 이름: 칸 이름. 라디오는 위젯마다 구분한다 — /Opt 가 있으면 그 라벨, 없으면 켬 이름(I2) */
function labelOf({ field, widget }: FieldBox): string {
  if (field.kind !== "radio") return field.name;
  return `${field.name}, ${field.options[widget]?.label ?? field.widgets[widget]?.onState ?? widget + 1}`;
}

const boxStyle = (b: FieldBox) => ({ left: b.left, top: b.top, width: b.width, height: b.height });

export function FormLayer({ page, host, forms, summary, sourceIndex, geometry, scale }: FormLayerProps) {
  const values = useSyncExternalStore(host.store.subscribe, () => host.store.getState().doc?.history.present.fieldValues ?? NO_FIELD_VALUES);
  const names = useSyncExternalStore(forms.store.subscribe, () => {
    const all = forms.store.getState().unfilled;
    return Object.hasOwn(all, page) ? all[page]! : NONE;
  });
  const [clipped, setClipped] = useState(false);
  const unfilled = useMemo(() => new Set(names), [names]);
  const pxPerPt = useMemo(() => matrixScale(lineMatrix(geometry, scale)), [geometry, scale]);
  const present = useSyncExternalStore(host.store.subscribe, () => host.store.getState().doc?.history.present);
  const order = useMemo(() => pageFieldOrder(summary, sourceIndex, present), [summary, sourceIndex, present]); // DOM 차례 = Tab 차례(I3·A7 — 남은 첫 위젯 기준)
  const boxes = fieldBoxes(summary, values, sourceIndex, geometry, scale, unfilled, order);
  return (
    <div className="form-layer" role="group" aria-label={FORM_TEXT.layerLabel} data-object-layer-skip=""
      onKeyDown={(e) => void (!e.ctrlKey && !e.metaKey && e.key !== "Tab" && e.stopPropagation())}>
      {groupByField(boxes).map((group) => {
        const first = group[0]!;
        const items = group.map((box) => {
          const label = [labelOf(box), ...box.marks.map((m) => MARK_TEXT[m])].join(", ");
          const props = { field: box.field, widget: box.widget, page, host, forms, label, width: box.width, height: box.height, pxPerPt, onClip: setClipped, box };
          return <Field key={box.widget} {...props} />;
        });
        // 라디오는 같은 칸의 위젯을 한 그룹으로 묶어 낭독한다
        return first.field.kind === "radio" && first.field.block === null
          ? <div key={first.field.name} className="form-group" role="radiogroup" aria-label={first.field.name}>{items}</div>
          : <Fragment key={first.field.name}>{items}</Fragment>;
      })}
      <p className="visually-hidden" role="status" aria-live="polite">{clipped ? FORM_TEXT.clipped : ""}</p>
    </div>
  );
}
