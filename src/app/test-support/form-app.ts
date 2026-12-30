// 시험용: 바탕 원본에 양식 칸 요약(forms)이 달린 열린 문서 상태. 요약은 PDF 를 읽지 않고 손으로 짓는다(동기 시험용).
import type { FormSummary } from "../../core/form-fields.ts";
import { textField } from "../../core/test-support/form-fields.ts";
import { initialAppState, type AppState, type LoadedSource } from "../app-store.ts";
import { makeOpenDoc } from "./open-doc.ts";

export const FORM_SUMMARY: FormSummary = {
  fields: [
    textField({ name: "person.name" }),
    textField({ name: "fixed", block: "read-only" }),
  ],
  xfa: "none", tabs: {}, complete: true,
};

export function openedWithForms(opts: { forms?: FormSummary; viewOnly?: boolean } = {}): AppState {
  const doc = makeOpenDoc({ pageCount: 2, viewOnly: opts.viewOnly === true ? "page-count-mismatch" : null });
  const base = doc.sources.get(doc.sourceId)!;
  const withForms: LoadedSource = { ...base, forms: opts.forms ?? FORM_SUMMARY };
  return { ...initialAppState, doc: { ...doc, sources: new Map([[doc.sourceId, withForms]]) } };
}
