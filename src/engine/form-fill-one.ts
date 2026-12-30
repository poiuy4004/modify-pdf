// 칸 하나 채우기와 값 검사(5단계 C 과제 10 — D25·GC17). 칸마다 지금 문서에서 요약을 다시 읽어(readField) 막힘·종류·값을 보고,
// 맞지 않으면 바꾸지 않고 skipped 로 센다. 칸 하나의 예외는 그 칸만 skipped — 다만 짐에 대체 글꼴이 없는 것(font-unavailable)은 값 탓이 아니라
// 다시 던진다(D24, 개정 2 N3). 셈에 값을 싣지 않는다 — 이름만(GC21).
import type { PDFDict, PDFDocument, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { valueKindOf, type FormField } from "../core/form-fields.ts";
import { FORM_TEXT_MAX } from "../core/form-limits.ts";
import type { FieldValue } from "../core/form-values.ts";
import { EngineError } from "./errors.ts";
import { fillButtons } from "./form-fill-buttons.ts";
import { fillTextLike } from "./form-fill-text.ts";
import type { FormFonts } from "./form-fonts.ts";
import type { Placement } from "./form-place.ts";
import { readField } from "./form-read-field.ts";
import type { PlacedWidget, WalkedField } from "./form-walk.ts";

export interface FilledField {
  readonly name: string; readonly dict: PDFDict; readonly outcome: "filled" | "substitute";
  /** 결과 쪽에 남은 위젯 사전 */ readonly widgets: readonly PDFDict[];
  /** 칸·위젯 사전 → 원래 /DA(없던 열쇠 = undefined) — 우리 모양이 사라진 위젯을 되돌릴 때(D29·D31) */ readonly originalDa: ReadonlyMap<PDFDict, PDFObject | undefined>;
  /** 위젯 사전 → 우리가 단 /AP /N ref(개정 2 N2). 단추는 빈 Map */ readonly apRefs: ReadonlyMap<PDFDict, PDFRef>;
  /** /V 없이 채운 칸(선택을 모두 지운 고르기 — E8): 판정이 /V 없음을 지우기로 세지 않는다 */ readonly valueless?: boolean;
}
/** 채울 칸: 이름이 하나뿐인 끝 칸과 결과 쪽에 남은 위젯(열 때와 같은 차례 번호) */
export interface FillTarget { readonly name: string; readonly walked: WalkedField; readonly remaining: readonly PlacedWidget[] }
export interface FillAccumulator {
  filled: number; substitute: number; skipped: number; undrawable: number;
  readonly unfilled: string[]; readonly fields: FilledField[];
}

/**
 * 시험 대리 자리(개정 2 N1 failField — 글꼴을 넣고 등록한 뒤 던지는 칸). 시험 외 대입 금지: 제품 코드는 이 값을 바꾸지 않는다
 * (바꾸는 곳은 test-support/form-session-fail.ts 의 failingField 하나뿐이고, 끝나면 되돌린다)
 */
export const FORM_FILL_DEPS: { fillTextLike: typeof fillTextLike } = { fillTextLike };

export const newAccumulator = (): FillAccumulator => ({ filled: 0, substitute: 0, skipped: 0, undrawable: 0, unfilled: [], fields: [] });

export function skipField(acc: FillAccumulator, name: string): void {
  acc.skipped++;
  acc.unfilled.push(name);
}

/** 값 검사(D25): 막힌 칸·종류 불일치·MaxLen(없으면 FORM_TEXT_MAX, UTF-16 단위) 초과·목록에 없는 값·다중 아닌데 둘 이상·없는 위젯 번호 */
function valueFits(field: FormField, value: FieldValue): boolean {
  if (field.block !== null || valueKindOf(field.kind) !== value.kind) return false;
  switch (value.kind) {
    case "text": return value.text.length <= (field.maxLen ?? FORM_TEXT_MAX);
    case "choice": return (field.multiSelect || value.values.length <= 1) && value.values.every((v) => field.options.some((o) => o.value === v));
    case "radio": return value.widget === null || (Number.isInteger(value.widget) && value.widget >= 0 && value.widget < field.widgets.length);
    case "check": return true;
  }
}

const NONE = new Map<never, never>();

async function fillChecked(pdf: PDFDocument, acro: PDFDict, t: FillTarget, field: FormField, value: FieldValue, fonts: FormFonts, acc: FillAccumulator): Promise<void> {
  const widgets = t.remaining.map((p) => p.w.dict);
  if (value.kind === "check" || value.kind === "radio") {
    if (fillButtons(t.walked, field, value, t.remaining) === "skipped") return skipField(acc, t.name);
    acc.filled++;
    acc.fields.push({ name: t.name, dict: t.walked.dict, outcome: "filled", widgets, originalDa: NONE, apRefs: NONE });
    return;
  }
  const r = await FORM_FILL_DEPS.fillTextLike(pdf, acro, t.walked, field, value, t.remaining, fonts);
  if (r.outcome === "undrawable") {
    acc.undrawable++;
    acc.unfilled.push(t.name);
    return;
  }
  acc[r.outcome]++;
  acc.fields.push({ name: t.name, dict: t.walked.dict, outcome: r.outcome, widgets, originalDa: r.originalDa, apRefs: r.apRefs, valueless: r.valueless });
}

/** 칸 하나: 지금 문서로 요약을 다시 읽어 검사하고 종류별로 채운다. 던지면 skipped(font-unavailable 은 다시 던진다) */
export async function fillOne(pdf: PDFDocument, acro: PDFDict, t: FillTarget, value: FieldValue, place: Placement, fonts: FormFonts, acc: FillAccumulator): Promise<void> {
  try {
    const field = readField(pdf.context, t.walked, place, acro);
    if (!valueFits(field, value)) return skipField(acc, t.name);
    await fillChecked(pdf, acro, t, field, value, fonts, acc);
  } catch (e) {
    if (e instanceof EngineError && e.code === "font-unavailable") throw e;
    skipField(acc, t.name);
  }
}
