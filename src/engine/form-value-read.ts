// 칸의 지금 값·선택지·켬 이름 읽기(5단계 C 과제 5). 모두 상속·간접 참조를 풀어 읽고 던지지 않는다.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFStream, PDFString } from "@cantoo/pdf-lib";
import { FORM_OPT_MAX, FORM_VALUE_BYTES_MAX } from "../core/form-limits.ts";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { FormFieldKind, FormOption } from "../core/form-fields.ts";
import type { FieldValue } from "../core/form-values.ts";
import { inherited, textOf, type PlacedWidget, type WalkedField } from "./form-walk.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { streamText } from "./remnant-stream-text.ts";

/** 위젯의 켬 상태 이름: /AP /N 사전의 Off 아닌 첫 열쇠 */
export function onStateOf(ctx: PDFContext, widget: PDFDict): string | null {
  const n = lookupAs(ctx, lookupAs(ctx, widget.get(N("AP")), PDFDict)?.get(N("N")), PDFDict);
  return n?.keys().map((k) => k.decodeText()).find((k) => k !== "Off") ?? null;
}

const nameOf = (o: unknown): string | null => (o instanceof PDFName ? o.decodeText() : null);

/** /Opt: 문자열이면 값=라벨, [내보내기 값, 라벨] 배열이면 각각 */
export function optionsOf(ctx: PDFContext, walked: WalkedField): FormOption[] {
  const out: FormOption[] = [];
  for (const raw of lookupAs(ctx, inherited(ctx, walked.chain, "Opt"), PDFArray)?.asArray() ?? []) {
    const o = ctx.lookup(raw);
    const s = textOf(o);
    if (s !== null) { out.push({ value: s, label: s }); continue; }
    if (!(o instanceof PDFArray)) continue;
    const e = textOf(ctx.lookup(o.get(0))), d = textOf(ctx.lookup(o.get(1)));
    if (e !== null) out.push({ value: e, label: d ?? e });
  }
  return out;
}

/** 풀지 못하는 /V 스트림의 표지 */
export const UNREADABLE: unique symbol = Symbol("unreadable");

/** 글 칸 /V: 문자열이면 그 글, 스트림이면 풀어 읽는다(풀지 못하거나 FORM_VALUE_BYTES_MAX 를 넘으면 UNREADABLE — E7), 없으면 "" */
function textValue(v: PDFObject | undefined): string | typeof UNREADABLE {
  if (v instanceof PDFStream) {
    const t = streamText(v, false, FORM_VALUE_BYTES_MAX);
    if (typeof t === "string") return t;
    return Array.isArray(t) ? t[0]! : UNREADABLE;
  }
  const bytes = v instanceof PDFString ? v.asString().length : v instanceof PDFHexString ? v.asString().length / 2 : 0; // 이스케이프·16진 꼴 그대로의 대략 크기
  return bytes > FORM_VALUE_BYTES_MAX ? UNREADABLE : textOf(v) ?? "";
}

/** /Opt 항목 수가 상한(FORM_OPT_MAX)을 넘는가 — 넘으면 그 칸은 unreadable-value(최종 고침 E6) */
export const tooManyOptions = (ctx: PDFContext, walked: WalkedField): boolean =>
  (lookupAs(ctx, inherited(ctx, walked.chain, "Opt"), PDFArray)?.size() ?? 0) > FORM_OPT_MAX;

/** 체크·라디오의 /Opt: 위젯(원래 /Kids 차례)마다 하나. 쪽에 없는 아이가 있어도 위젯 차례와 맞는다. /Opt 가 없으면 [] */
export function buttonOptions(ctx: PDFContext, walked: WalkedField, placed: readonly PlacedWidget[], ons: readonly (string | null)[]): FormOption[] {
  const opt = optionsOf(ctx, walked);
  if (opt.length === 0) return [];
  return placed.map((p, i) => opt[walked.widgets.indexOf(p.w)] ?? { value: ons[i] ?? "", label: ons[i] ?? "" });
}

function choiceValues(ctx: PDFContext, v: unknown): string[] {
  const s = textOf(v as never);
  if (s !== null) return [s];
  if (!(v instanceof PDFArray)) return [];
  return v.asArray().map((x) => textOf(ctx.lookup(x))).filter((x): x is string => x !== null);
}

/** 문서가 지금 가진 값. 종류를 모르면 null */
export function originalOf(ctx: PDFContext, kind: FormFieldKind, walked: WalkedField, placed: readonly PlacedWidget[], ons: readonly (string | null)[]): FieldValue | null | typeof UNREADABLE {
  const v = inherited(ctx, walked.chain, "V");
  switch (kind) {
    case "text": { const t = textValue(v); return t === UNREADABLE ? t : { kind: "text", text: t }; }
    case "combo": case "list": return { kind: "choice", values: choiceValues(ctx, v) };
    case "check": { const n = nameOf(v); return { kind: "check", on: n !== null && n !== "Off" && ons.includes(n) }; }
    case "radio": {
      const as = placed.findIndex((p) => { const a = nameOf(ctx.lookup(p.w.dict.get(N("AS")))); return a !== null && a !== "Off" && a === ons[p.index]; });
      if (as >= 0) return { kind: "radio", widget: as };
      const n = nameOf(v), byV = n === null || n === "Off" ? -1 : ons.indexOf(n);
      return { kind: "radio", widget: byV >= 0 ? byV : null };
    }
    default: return null;
  }
}
