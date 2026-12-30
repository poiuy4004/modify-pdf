// 시험 전용(5단계 C 과제 10): 칸 값을 상태에 넣는 길 — 앱과 같은 setFieldValue, 또는 검사 없이 직접(raw — 엔진의 값 검사를 시험할 때).
import { PDFDict, PDFDocument, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import type { DocState } from "../../core/doc-state.ts";
import type { FormSummary } from "../../core/form-fields.ts";
import { needsSans } from "../../core/form-font.ts";
import { setFieldValue, type FieldEntry, type FieldValue } from "../../core/form-values.ts";
import { createDeadline } from "../deadline.ts";
import { readForms } from "../form-read.ts";

export type Values = Readonly<Record<string, FieldValue>>;

/** 바이트(암호 문서는 password)의 칸 요약 */
export async function summaryOf(bytes: Uint8Array, password?: string): Promise<FormSummary> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, ...(password === undefined ? {} : { password }) });
  const s = readForms(pdf, createDeadline({ timeLimitMs: 10_000 }));
  if (s === null) throw new Error("양식이 없는 문서입니다");
  return s;
}

/** 상태에 칸 값을 넣는다. raw 면 검사 없이 항목을 직접(pages·sans 는 요약에서 — 요약에 없는 이름은 빈 쪽·sans 거짓) */
export function withValues(state: DocState, summary: FormSummary, values: Values, raw = false): DocState {
  let out = state.fieldValues;
  for (const [name, value] of Object.entries(values)) {
    const field = summary.fields.find((f) => f.name === name);
    if (!raw) {
      if (field === undefined) throw new Error(`칸이 없습니다: ${name}`);
      out = setFieldValue(out, field, value);
      continue;
    }
    const pages = field === undefined ? [] : [...new Set(field.widgets.map((w) => w.page))].sort((a, b) => a - b);
    const entry: FieldEntry = { value, pages, sans: field !== undefined && field.kind !== "other" && needsSans(field, value) };
    out = { ...out, [name]: entry };
  }
  return { ...state, fieldValues: out };
}

/**
 * 가리기 시험용 사본: formDoc 쪽 내용의 글꼴 /F1(표준 Helvetica, /Widths 없음)에 /Widths 를 단다. 가리기는 너비를 모르는 글자가 있는 쪽을 통째로 막으므로
 * (redact-glyphs.ts glyph-width — 채우기와 무관한 시험 문서의 성질) 이 사본으로 영역을 적용한다. 같은 사전이 /DR /Helv 라 글꼴 판정(표준 14)은 그대로다
 */
export async function redactableFormDoc(bytes: Uint8Array): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const res = pdf.getPage(0).node.Resources();
  const f1 = res?.lookup(PDFName.of("Font"), PDFDict).lookup(PDFName.of("F1"), PDFDict);
  if (f1 === undefined) throw new Error("쪽 1 에 /F1 이 없습니다");
  f1.set(PDFName.of("FirstChar"), PDFNumber.of(32));
  f1.set(PDFName.of("LastChar"), PDFNumber.of(126));
  f1.set(PDFName.of("Widths"), pdf.context.obj(new Array(95).fill(600)));
  return pdf.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}
