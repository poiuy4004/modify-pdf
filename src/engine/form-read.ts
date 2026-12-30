// 열 때 양식 칸 읽기(5단계 C 과제 5, 스펙 7.2). 칸 하나의 오류는 그 칸만 막고, 전체가 실패하면 complete 거짓(GC17).
// XFA 판정은 null 을 돌려주기 전에 한다(개정 1 I12).
import { PDFBool, PDFDict, PDFArray, PDFName } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { FormField, FormSummary, TabsOrder } from "../core/form-fields.ts";
import { createDeadline, deadlinePassed, type Deadline } from "./deadline.ts";
import { blockedField, readField } from "./form-read-field.ts";
import { placements } from "./form-place.ts";
import { walkFields } from "./form-walk.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { pdfOf } from "./pdf-handle.ts";
import type { OpenedDocument } from "./open.ts";
import { FORM_READ_TIME_LIMIT_MS } from "../core/form-limits.ts";

export { placements, placedWidgets, type Placement } from "./form-place.ts";
export { readField, scriptCount } from "./form-read-field.ts";

const INCOMPLETE: FormSummary = { fields: [], xfa: "none", tabs: {}, complete: false };

function tabsOf(pdf: PDFDocument): Record<number, TabsOrder> {
  const out: Record<number, TabsOrder> = {};
  pdf.getPages().forEach((p, i) => {
    const t = lookupAs(pdf.context, p.node.get(N("Tabs")), PDFName)?.decodeText();
    out[i] = t === "R" || t === "C" || t === "S" ? t : null;
  });
  return out;
}

/** 같은 전체 이름의 끝 칸이 둘 이상이면 duplicate-name(앞선 까닭이 있으면 그것을 지킨다) */
function markDuplicates(fields: readonly FormField[]): FormField[] {
  const count = new Map<string, number>();
  for (const f of fields) count.set(f.name, (count.get(f.name) ?? 0) + 1);
  return fields.map((f) => (count.get(f.name)! > 1 ? { ...f, block: f.block ?? "duplicate-name" } : f));
}

function summarize(pdf: PDFDocument, acro: PDFDict, deadline: Deadline): FormSummary | null {
  const ctx = pdf.context;
  const hasXfa = acro.has(N("XFA"));
  const tabs = tabsOf(pdf);
  const rawFields = lookupAs(ctx, acro.get(N("Fields")), PDFArray);
  if (rawFields === undefined || rawFields.size() === 0) return hasXfa ? { fields: [], xfa: "pure", tabs, complete: true } : null;
  const walk = walkFields(ctx, acro, deadline);
  const place = placements(ctx, pdf.getPages().map((p) => p.ref));
  let complete = walk.complete;
  const read: FormField[] = [];
  for (const w of walk.fields) {
    if (deadlinePassed(deadline)) { complete = false; break; }
    try { read.push(readField(ctx, w, place, acro)); } catch { read.push(blockedField(w.name, "direct-object")); }
  }
  const pure = hasXfa && (ctx.lookup(pdf.catalog.get(N("NeedsRendering"))) === PDFBool.True || (walk.complete && walk.fields.length === 0));
  const fields = markDuplicates(read).map((f) => (pure ? { ...f, block: "xfa-only" as const } : f));
  return { fields, xfa: !hasXfa ? "none" : pure ? "pure" : "hybrid", tabs, complete };
}

/** AcroForm 이 없으면(또는 /XFA 도 칸도 없으면) null */
export function readForms(pdf: PDFDocument, deadline: Deadline): FormSummary | null {
  try {
    const acro = lookupAs(pdf.context, pdf.catalog.get(N("AcroForm")), PDFDict);
    return acro === undefined ? null : summarize(pdf, acro, deadline);
  } catch { return INCOMPLETE; }
}

/** 열기 응답용: 시간 한도를 걸고, 예외는 잡아 "다 읽지 못함"으로 바꾼다(GC17). 오류 이름만 경고한다 — 값은 남기지 않는다(GC21) */
export function readFormsSafe(doc: OpenedDocument, deadline: Deadline = createDeadline({ timeLimitMs: FORM_READ_TIME_LIMIT_MS })): FormSummary | null {
  try {
    return readForms(pdfOf(doc), deadline);
  } catch (e) {
    // readForms 는 자체로 잡지만, pdfOf 가 던지는 경우(엔진이 연 문서가 아님)와 예상 밖 예외가 열기 전체를 깨뜨리지 않게 막는다
    console.warn("양식 칸 읽기 실패:", e instanceof Error ? e.name : "unknown");
    return INCOMPLETE;
  }
}
