// 바탕 문서의 양식 칸 굳히기(5단계 C 과제 11 — D15·D16, 개정 2 N1·m7): 내려받을 때 고르는 선택. 위젯 모양을 쪽 내용으로 그려 넣고(build-flatten.ts 의
// flattenLeafWidgets — 끼워 넣은 문서의 굳히기와 같은 판정) 위젯을 /Annots 에서 뺀다. 서명 칸(/FT /Sig 와 그 아이)은 서명 사전을 지키려고 굳히지 않는다.
// 칸 걸음이 다 돌지 못하면 서명 칸을 가를 수 없으므로 아무것도 굳히지 않는다(stopped — M7). 굳힌 위젯의 딸린 것(주석 짝·칸·동작·구조·XFA)은 B1 정리 사슬
// (settleRedacted)이 맡는다. /Fields 가 비면 /AcroForm 과 /NeedsRendering 을 뺀다. 채우기 쪽 글꼴 정리·쓸기는 form-finish.ts 가 이 뒤에 돈다.
import { PDFArray, PDFBool, PDFDict, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { settleRedacted } from "./build-dependents.ts";
import { flattenLeafWidgets } from "./build-flatten.ts";
import { defaultOffLayers } from "./build-layers.ts";
import { EMPTY_REDACTED } from "./build-redacted.ts";
import type { PageRebuild } from "./build-pages.ts";
import { inherited, walkFields } from "./form-walk.ts";
import type { WalkedField } from "./form-walk.ts";
import { inheritedRaw } from "./page-geometry.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

export interface FormFlattenReport {
  readonly flattened: number;
  /** 모양이 없어 그리지 못한 위젯(I6) */ readonly lost: number;
  readonly signaturesKept: number;
  readonly acroFormRemoved: boolean; readonly xfaRemoved: boolean;
  /** NeedAppearances 참(I6) */ readonly stale: boolean;
  /** 칸 걸음이 다 돌지 못해 굳히지 않음(M7) */ readonly stopped: boolean;
}

export const NO_FLATTEN: FormFlattenReport = Object.freeze({ flattened: 0, lost: 0, signaturesKept: 0, acroFormRemoved: false, xfaRemoved: false, stale: false, stopped: false });

/** 서명 칸(상속한 /FT 가 /Sig)의 위젯 사전 → 그 칸 */
function signatureWidgets(pdf: PDFDocument, fields: readonly WalkedField[]): Map<PDFDict, WalkedField> {
  const out = new Map<PDFDict, WalkedField>();
  for (const f of fields) {
    if (inherited(pdf.context, f.chain, "FT") !== N("Sig")) continue;
    for (const w of f.widgets) out.set(w.dict, f);
  }
  return out;
}

/** 결과 쪽(바탕 문서의 쪽)의 위젯을 굳힌다. AcroForm 이 없으면 아무것도 하지 않는다 */
export function flattenBaseForms(pdf: PDFDocument, rebuilt: PageRebuild): FormFlattenReport {
  const c = pdf.context;
  const acro = lookupAs(c, pdf.catalog.get(N("AcroForm")), PDFDict);
  if (acro === undefined) return NO_FLATTEN;
  const walk = walkFields(c, acro);
  if (!walk.complete) return { ...NO_FLATTEN, stopped: true };
  const signed = signatureWidgets(pdf, walk.fields), keptFields = new Set<WalkedField>();
  const keep = (w: PDFDict): boolean => { const f = signed.get(w); if (f !== undefined) keptFields.add(f); return f !== undefined; };
  const need = c.lookup(acro.get(N("NeedAppearances"))), hadXfa = acro.has(N("XFA"));
  const off = defaultOffLayers(c, pdf.catalog), gone: PDFDict[] = [];
  const lostWidgets: PDFDict[] = [];
  let touched = 0;
  for (const ref of rebuilt.basePlaced) {
    const leaf = lookupAs(c, ref, PDFDict);
    if (leaf === undefined) continue;
    const rotation = lookupAs(c, inheritedRaw(leaf, "Rotate"), PDFNumber)?.asNumber() ?? 0;
    const r = flattenLeafWidgets(c, leaf, rotation, off, keep);
    touched += r.touched; gone.push(...r.gone); lostWidgets.push(...r.lostWidgets);
  }
  // 셈은 칸 단위(D22 "굳힌 칸 N개", signaturesKept 와 같은 단위): 위젯이 하나라도 못 그려진 칸은 lost, 나머지가 굳힌 칸. 칸에 안 달린 위젯은 위젯 하나가 한 칸
  const fieldOf = new Map<PDFDict, WalkedField | PDFDict>();
  for (const f of walk.fields) for (const w of f.widgets) fieldOf.set(w.dict, f);
  const unit = (w: PDFDict): WalkedField | PDFDict => fieldOf.get(w) ?? w;
  const lostFields = new Set(lostWidgets.map(unit)), goneFields = new Set(gone.map(unit));
  const done = { ...NO_FLATTEN, flattened: goneFields.size - lostFields.size, lost: lostFields.size, signaturesKept: keptFields.size, stale: touched > 0 && need instanceof PDFBool && need.asBoolean() };
  if (gone.length === 0) return done;
  settleRedacted(pdf, rebuilt, { ...EMPTY_REDACTED, annots: new Set(gone), widgetGone: true }); // 주석 짝 → 칸 가지치기 → 동작 → 구조 → XFA
  const fields = lookupAs(c, acro.get(N("Fields")), PDFArray);
  const emptied = fields === undefined || fields.size() === 0;
  if (emptied) { pdf.catalog.delete(N("AcroForm")); pdf.catalog.delete(N("NeedsRendering")); }
  return { ...done, acroFormRemoved: emptied, xfaRemoved: hadXfa && (emptied || !acro.has(N("XFA"))) };
}
