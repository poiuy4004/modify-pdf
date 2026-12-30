// 저장·미리보기 파이프라인의 양식 채우기(5단계 C 과제 10 — D8·D14·D24·D25). 자리: rebuildPages 바로 뒤, objectsThenRedact 앞(report·apply 두 모드에서 같게).
// 결과 쪽에 위젯이 남은 칸만 고른다 — 글꼴·짐 판정도 그 칸들로만(개정 1 C1). 위젯 자리는 다시 짜기 전 원본 쪽 ref 차례로 만든다(getPages() 는 다시 짠 뒤 옛 캐시 — I13).
// 채운 값이 없으면 아무것도 쓰지 않는다(GC16 ①).
import { PDFBool, PDFDict, type PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import type { DocState } from "../core/doc-state.ts";
import { dropXfa } from "./build-doc-rights.ts";
import type { PageRebuild } from "./build-pages.ts";
import { fillOne, newAccumulator, skipField, type FillTarget, type FilledField } from "./form-fill-one.ts";
import { prepareFormFonts } from "./form-fonts.ts";
import { placedWidgets, placements, type Placement } from "./form-place.ts";
import { scriptCount } from "./form-read-field.ts";
import { walkFields, type WalkedField } from "./form-walk.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import type { AssetPayload } from "./protocol.ts";

export type { FilledField } from "./form-fill-one.ts";

export interface FormFillReport {
  readonly filled: number; readonly substitute: number; readonly skipped: number; readonly undrawable: number;
  /** 채운 칸이 하나라도 있으면 문서의 스크립트 칸 수(D22 — 개정 1 I5) */ readonly scripted: number;
  readonly xfaRemoved: boolean;
  /** 결과에 위젯이 남았는데 채우지 못한 칸 이름(skipped·undrawable) — 미리보기 응답 D30 이 쓴다. 값은 싣지 않는다 */ readonly unfilled: readonly string[];
  readonly fields: readonly FilledField[];
  readonly acroForm: PDFDict | null;
  /** 이 채우기가 /DR 에 넣은 이름 → 글꼴 ref(D29) */ readonly registered: ReadonlyMap<string, PDFRef>;
}

export const NO_FILL: FormFillReport = Object.freeze({
  filled: 0, substitute: 0, skipped: 0, undrawable: 0, scripted: 0, xfaRemoved: false, unfilled: [], fields: [], acroForm: null, registered: new Map(),
});

/**
 * 이름마다: 같은 이름의 끝 칸이 정확히 하나면 결과 쪽에 남은 위젯과 함께 대상으로, 둘 이상이면(D28) 남은 위젯이 있을 때 skipped 로 셀 이름으로.
 * 남은 위젯이 없는 칸은 대상에서 뺀다(세지 않는다 — D25, 칸 자체가 기존 가지치기로 빠진다)
 */
function remainingFields(fields: readonly WalkedField[], names: readonly string[], place: Placement, pageRefs: readonly PDFRef[], kept: ReadonlySet<PDFRef>) {
  const byName = new Map<string, WalkedField[]>();
  for (const f of fields) { // 같은 이름 끝 칸이 많아도 선형(최종 고침 E5 — 펼쳐 베끼면 제곱 시간)
    const list = byName.get(f.name);
    if (list === undefined) byName.set(f.name, [f]); else list.push(f);
  }
  const left = (w: WalkedField) => placedWidgets(w, place).filter((p) => kept.has(pageRefs[place.get(p.w.dict)!.page]!));
  const targets: FillTarget[] = [], duplicates: string[] = [];
  for (const name of names) {
    const list = byName.get(name) ?? [];
    if (list.length > 1) { if (list.some((w) => left(w).length > 0)) duplicates.push(name); continue; }
    const remaining = list.length === 1 ? left(list[0]!) : [];
    if (remaining.length > 0) targets.push({ name, walked: list[0]!, remaining });
  }
  return { targets, duplicates };
}

/** 순수 XFA(/NeedsRendering 참) — 열 때 모든 칸이 xfa-only 로 막힌다(D14). 칸 걸음이 다 돌지 못한 것과 함께 채우지 않는다 */
const pureXfa = (pdf: PDFDocument, acro: PDFDict): boolean =>
  acro.has(N("XFA")) && pdf.context.lookup(pdf.catalog.get(N("NeedsRendering"))) === PDFBool.True;

export async function fillForms(pdf: PDFDocument, rebuilt: PageRebuild, state: DocState, assets: AssetPayload): Promise<FormFillReport> {
  const names = Object.keys(state.fieldValues).sort();
  if (names.length === 0) return NO_FILL; // 아무것도 쓰지 않는다(GC16 ①)
  const ctx = pdf.context;
  const acro = lookupAs(ctx, pdf.catalog.get(N("AcroForm")), PDFDict);
  if (acro === undefined) return NO_FILL; // 끼워 넣은 쪽 미리보기의 껍데기 바탕 등 — 위젯이 결과에 없는 칸은 세지 않는다(D25, 개정 2 m8)
  const walk = walkFields(ctx, acro);
  const pageRefs = rebuilt.sourcePageRefs.get(state.base) ?? [];
  const place = placements(ctx, pageRefs);
  const { targets, duplicates } = remainingFields(walk.fields, names, place, pageRefs, new Set(rebuilt.basePlaced));
  const acc = newAccumulator();
  for (const name of duplicates) skipField(acc, name);
  const refuse = !walk.complete || pureXfa(pdf, acro); // GC17 — 다 읽지 못한 칸 트리에는 쓰지 않는다
  const fonts = prepareFormFonts(pdf, acro, assets);
  for (const t of targets) {
    if (refuse) skipField(acc, t.name);
    else await fillOne(pdf, acro, t, state.fieldValues[t.name]!.value, place, fonts, acc); // 칸별 try — 던지면 skipped(D25)
  }
  const any = acc.fields.length > 0;
  const xfaRemoved = any && dropXfa(pdf); // D14
  const { filled, substitute, skipped, undrawable } = acc;
  return { filled, substitute, skipped, undrawable, scripted: any ? scriptCount(ctx, walk.fields) : 0, xfaRemoved, unfilled: acc.unfilled, fields: acc.fields, acroForm: acro, registered: fonts.registered };
}
