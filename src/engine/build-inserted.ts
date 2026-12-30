// 끼워 넣는 원본의 딸린 것(과제 7): copyPages 전에 원본 사본(이 저장 한 번만 쓰고 버린다)에서 정리하고, 복사 뒤 링크를 다시 적는다.
//  복사 전: 서명 세기(굳히기 전) → 위젯 굳히기(build-flatten.ts) → 층 표시(build-layers.ts) → 동작 정리(URI·GoToR·맨 앞 GoTo 만,
//  /AA 는 뺌 — build-actions.ts) → 쪽 이동 링크 정리·표시(이름·쪽 번호 목적지는 원본에서 풀어 — build-link-remap.ts) → 주석 짝 끊기(복사하지 않는
//  쪽의 주석을 가리키는 /IRT·/Popup — build-annots.ts) → 쪽의 /StructParents·주석의 /StructParent(바탕 구조 정보 번호와 겹친다)·
//  글 흐름 구슬 /B(글 흐름은 가져오지 않는다) 지우기.
// 그래서 복사기가 복사하지 않은 쪽의 메모·위젯 모양·칸 값·링크 대상 쪽을 끌고 오지 않는다(과제 6 검토 "과제 7 로 넘길 것").
import { PDFDict } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import { countSignatures } from "./diagnose.ts";
import { annotsOn, settleAnnotPairs } from "./build-annots.ts";
import { flattenSourceWidgets } from "./build-flatten.ts";
import { markSourceLayers } from "./build-layers.ts";
import { cleanActionAt, cleanAdditionalActions, dropAll, sourceJudge } from "./build-actions.ts";
import type { FlattenReport } from "./build-flatten.ts";
import { finishSourceLinks, prepareSourceLinks } from "./build-link-remap.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

export interface InsertedNote {
  readonly flatten: FlattenReport;
  /** 복사 전에 뺀 쪽 이동 링크 수(함께 들어오지 않은 쪽을 가리킴·이름을 풀지 못함) */
  readonly droppedLinks: number;
  /** 서명 값이 있는 서명 칸 수(diagnose.ts countSignatures). 셀 수 없으면 null */
  readonly signatures: number | null;
  /** 뺀 동작 수(URI·GoTo·GoToR 밖의 동작과 /AA — build-actions.ts) */
  readonly removedActions: number;
}

/** 복사할 쪽(refs)의 주석 동작은 URI·GoToR·맨 앞 GoTo 만 남기고, 주석·쪽의 /AA 는 뺀다(스펙 5.2 — build-actions.ts). 뺀 동작 수 */
function cleanSourceActions(src: PDFDocument, refs: readonly PDFRef[]): number {
  const c = src.context;
  let n = 0;
  for (const a of annotsOn(c, refs).keys()) n += cleanActionAt(c, a, "A", sourceJudge) + cleanAdditionalActions(c, a, dropAll);
  for (const ref of refs) {
    const leaf = lookupAs(c, ref, PDFDict);
    if (leaf !== undefined) n += cleanAdditionalActions(c, leaf, dropAll);
  }
  return n;
}

/** 복사 전 정리. copied: 복사할 원본 쪽 번호(오름차순), rotation: 원본 쪽 번호 → 결과 쪽 회전 */
export function prepareInserted(src: PDFDocument, copied: readonly number[], rotation: ReadonlyMap<number, number>): InsertedNote {
  let signatures: number | null;
  try {
    signatures = countSignatures(src.context, src.catalog);
  } catch {
    signatures = null;
  }
  const flatten = flattenSourceWidgets(src, copied, rotation);
  markSourceLayers(src); // 복사된 층을 결과 /OCProperties 에 합칠 표시(build-layers.ts — 합치기는 build-dependents.ts)
  const pages = src.getPages();
  const refs = copied.map((i) => pages[i]?.ref).filter((r): r is PDFRef => r !== undefined);
  const stripped = cleanSourceActions(src, refs);
  const { droppedLinks, removedActions } = prepareSourceLinks(src, copied);
  settleAnnotPairs(src.context, refs);
  for (const ref of refs) {
    const leaf = lookupAs(src.context, ref, PDFDict);
    leaf?.delete(N("StructParents"));
    leaf?.delete(N("B"));
  }
  for (const a of annotsOn(src.context, refs).keys()) a.delete(N("StructParent"));
  return { flatten, droppedLinks, signatures, removedActions: stripped + removedActions };
}

/** 복사 뒤: 결과의 끼워 넣은 쪽(refs)의 링크 대상을 결과 쪽 ref 로 */
export function finishInserted(pdf: PDFDocument, refs: readonly PDFRef[], placed: ReadonlyMap<number, PDFRef>): void {
  finishSourceLinks(pdf, refs, placed);
}
