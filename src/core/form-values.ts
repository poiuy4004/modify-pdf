// 채운 칸 값(5단계 C D3·D4). 키 = 칸 전체 이름. 원래 값과 같아지면 항목을 지운다.
import { setOwn } from "./own-record.ts";
import type { FormField } from "./form-fields.ts";
import { valueKindOf } from "./form-fields.ts";
import { needsSans } from "./form-font.ts";

export type FieldValue =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "check"; readonly on: boolean }
  | { readonly kind: "radio"; readonly widget: number | null }
  | { readonly kind: "choice"; readonly values: readonly string[] };
export interface FieldEntry { readonly value: FieldValue; readonly pages: readonly number[]; readonly sans: boolean }
export type FieldValues = Readonly<Record<string, FieldEntry>>;

export const NO_FIELD_VALUES: FieldValues = Object.freeze({});

export function sameFieldValue(a: FieldValue, b: FieldValue): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "text": return a.text === (b as typeof a).text;
    case "check": return a.on === (b as typeof a).on;
    case "radio": return a.widget === (b as typeof a).widget;
    case "choice": { const v = (b as typeof a).values; return a.values.length === v.length && a.values.every((x, i) => x === v[i]); }
  }
}

export function currentValue(values: FieldValues, field: FormField): FieldValue | null {
  return Object.hasOwn(values, field.name) ? values[field.name]!.value : field.original;
}

export function setFieldValue(values: FieldValues, field: FormField, value: FieldValue): FieldValues {
  if (field.block !== null || field.original === null || value.kind !== valueKindOf(field.kind)) return values;
  const cur = currentValue(values, field);
  if (cur !== null && sameFieldValue(cur, value)) return values;
  const out: Record<string, FieldEntry> = {};
  for (const k of Object.keys(values)) if (k !== field.name) setOwn(out, k, values[k]!);
  if (!sameFieldValue(value, field.original)) {
    const pages = [...new Set(field.widgets.map((w) => w.page))].sort((x, y) => x - y);
    setOwn(out, field.name, { value, pages, sans: needsSans(field, value) });
  }
  return Object.keys(out).length === 0 ? NO_FIELD_VALUES : out;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function isFieldValue(v: unknown): v is FieldValue {
  if (!isObj(v)) return false;
  const keys = Object.keys(v).length;
  switch (v["kind"]) {
    case "text": return keys === 2 && typeof v["text"] === "string";
    case "check": return keys === 2 && typeof v["on"] === "boolean";
    case "radio": return keys === 2 && (v["widget"] === null || (Number.isInteger(v["widget"]) && (v["widget"] as number) >= 0));
    case "choice": return keys === 2 && Array.isArray(v["values"]) && v["values"].every((x) => typeof x === "string");
    default: return false;
  }
}

/** 워커 경계의 꼴 검사: 종류 없는 값·남는 필드는 거짓 */
export function isFieldValues(v: unknown): v is FieldValues {
  if (!isObj(v)) return false;
  return Object.keys(v).every((k) => {
    const e = v[k];
    return isObj(e) && Object.keys(e).length === 3 && isFieldValue(e["value"]) && typeof e["sans"] === "boolean"
      && Array.isArray(e["pages"]) && e["pages"].every((p) => Number.isInteger(p) && p >= 0);
  });
}
