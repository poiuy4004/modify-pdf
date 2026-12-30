// 쪽에 딸린 것 정리(과제 7, 스펙 5.2): 쪽 목록을 다시 짠 뒤, 빈 껍데기·자원 정리·버리기 전에 돈다.
// 차례: 쪽 이름표·정수 쪽 번호 목적지 고정(차례가 바뀌었을 때) → 끼워 넣은 층 합치기 → (바탕 쪽이 빠졌을 때만) 책갈피 → 링크 → 이름 있는 목적지·/OpenAction → 양식 → 주석 짝 →
// 동작(남은 칸·주석 기준이라 양식·주석 짝 뒤 — build-actions-base.ts) → 구조 정보 → 글 흐름 → XFA.
// 이름 있는 목적지를 지우기 전에 책갈피·링크가 이름을 풀어야 한다. 끼워 넣은 쪽의 딸린 것은 복사 전에 정리했다(build-inserted.ts).
// 바탕 쪽이 하나도 빠지지 않았으면(원본 그대로·순서·회전·끼워 넣기만) 바탕 문서의 딸린 것은 건드리지 않는다 — 정규화본(원본 그대로의
// 다시 쓰기)이 바뀌지 않아야 하고(rewrite.ts), 대상 쪽이 모두 남으니 지울 것이 없다.
// 가리기(5단계 B1 과제 6c — 계획 D12, 개정 1 I4·I14): 가리기가 주석·그림·MCID 를 지웠으면 바탕 쪽이 빠지지 않았어도 주석 짝·양식 칸·구조 정보를
// 그 지운 것만 기준으로 정리하고 그것을 가리키는 동작도 빼며(settleRedacted), 위젯을 하나라도 지웠으면 XFA 를 뺀다. 바탕 쪽이 빠졌으면 기존 정리가 지운 주석도 함께
// 다루고(결과 쪽 /Annots 기준), 구조 정리에 지운 그림·MCID 를 넘긴다. 적용된 가리기가 없으면(redaction null) 지금과 같다(약속 16-①).
import { PDFDict } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { sameSequenceAsBase } from "../core/doc-state.ts";
import type { DocState } from "../core/doc-state.ts";
import type { PageRebuild } from "./build-pages.ts";
import { makeBuildCtx } from "./build-context.ts";
import { pruneOutline } from "./build-outline.ts";
import { pruneLinks } from "./build-links.ts";
import { pruneNamedDests } from "./build-dests.ts";
import { pruneBaseFields } from "./build-forms.ts";
import { settleAnnotPairs } from "./build-annots.ts";
import { settleStructure } from "./build-structure.ts";
import type { StructureResult } from "./build-structure.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { dropXfa } from "./build-doc-rights.ts";
import { mergeInsertedLayers } from "./build-layers.ts";
import { pruneBaseActions } from "./build-actions-base.ts";
import { pinIntegerDests } from "./build-int-dests.ts";
import { redactedOf, type Redacted } from "./build-redacted.ts";
import type { RedactWriteResult } from "./redact-write.ts";

export interface Settled {
  readonly removedBookmarks: number;
  /** 바탕 쪽에서 뺀 링크 + 끼워 넣은 쪽에서 복사 전에 뺀 링크 */
  readonly removedLinks: number;
  readonly structure: StructureResult;
  /** 뺀 동작 수(바탕 + 끼워 넣은 쪽 — build-actions.ts) */
  readonly removedActions: number;
  /** /AcroForm /XFA 를 뺐다(build-doc-rights.ts) */
  readonly xfaRemoved: boolean;
}

const NOTHING: StructureResult = { tagsRemoved: false, whole: false };

/**
 * 쪽 지우기 없이 가리기만 지운 것의 딸린 것 정리: 주석 짝·양식 칸(지운 주석 기준)·구조 정보·XFA(위젯을 지웠을 때).
 * [찾은 것 지우기]의 정리 사슬도 같은 함수를 부른다(5단계 B3 과제 11 — 계획 D26, build-scrub-hook.ts)
 */
export function settleRedacted(pdf: PDFDocument, rebuilt: PageRebuild, redacted: Redacted | null): Pick<Settled, "structure" | "xfaRemoved" | "removedActions"> {
  if (redacted === null) return { structure: NOTHING, xfaRemoved: false, removedActions: 0 };
  const ctx = makeBuildCtx(pdf, rebuilt);
  let removedActions = 0;
  if (redacted.annots.size > 0) {
    settleAnnotPairs(pdf.context, rebuilt.kept, redacted.annots);
    const fields = pruneBaseFields(ctx, redacted.annots);
    removedActions = pruneBaseActions(ctx, false, new Set([...redacted.annots, ...fields])); // 남은 동작이 지운 위젯·칸을 붙잡지 않게
  }
  const structure = settleStructure(ctx, redacted);
  return { structure, xfaRemoved: redacted.widgetGone && dropXfa(pdf), removedActions };
}

/** 쪽에 딸린 것을 결과에 맞춘다. redaction = 이번 다시 쓰기의 가리기 쓰기 결과(적용된 영역이 없으면 null) */
export function settleDependents(pdf: PDFDocument, rebuilt: PageRebuild, state: DocState, redaction: RedactWriteResult | null = null): Settled {
  const insertedLinks = [...rebuilt.insertedNotes.values()].reduce((n, note) => n + note.droppedLinks, 0);
  if (!sameSequenceAsBase(state)) {
    pdf.catalog.delete(N("PageLabels"));
    pinIntegerDests(pdf, rebuilt.sourcePageRefs.get(state.base) ?? [], rebuilt.basePlaced); // 정수 쪽 번호 목적지(build-int-dests.ts)
  }
  if (rebuilt.inserted.length > 0) mergeInsertedLayers(pdf);
  const insertedActions = [...rebuilt.insertedNotes.values()].reduce((n, note) => n + note.removedActions, 0);
  const redacted = redactedOf(pdf.context, redaction, rebuilt.kept);
  if (rebuilt.removedBase.length === 0) {
    const r = settleRedacted(pdf, rebuilt, redacted);
    return { removedBookmarks: 0, removedLinks: insertedLinks, structure: r.structure, removedActions: insertedActions + r.removedActions, xfaRemoved: r.xfaRemoved };
  }
  const ctx = makeBuildCtx(pdf, rebuilt);
  const removedBookmarks = pruneOutline(ctx);
  const removedLinks = pruneLinks(ctx) + insertedLinks;
  pruneNamedDests(ctx);
  pruneBaseFields(ctx);
  settleAnnotPairs(pdf.context, rebuilt.kept);
  const threadsRemoved = pdf.catalog.has(N("Threads"));
  const removedActions = insertedActions + pruneBaseActions(ctx, threadsRemoved);
  const structure = settleStructure(ctx, redacted);
  if (threadsRemoved) {
    pdf.catalog.delete(N("Threads"));
    for (const ref of rebuilt.kept) lookupAs(pdf.context, ref, PDFDict)?.delete(N("B"));
  }
  const xfaRemoved = dropXfa(pdf);
  return { removedBookmarks, removedLinks, structure, removedActions, xfaRemoved };
}
