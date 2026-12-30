// 첨부·문서 JS 세기(5단계 B3 과제 8 — 계획 D20): 첨부를 **자리로** 모은다 — 지우기(과제 13 dropAttachments)는 이 모은 자리를 처리하고
// 지우는 동안 다시 찾지 않는다(D15 N7).
//  - 이름 트리: 카탈로그 /Names 사전(tree — /EmbeddedFiles 를 지울 자리)과 그 /EmbeddedFiles 트리의 항목 수
//  - FileAttachment 주석: 결과 쪽(kept)의 /Annots 에 든 것과 그 쪽 잎 ref
//  - /AF: 트레일러에서 닿는 모든 사전(카탈로그·쪽 잎·그림·폼·구조 요소·주석)의 /AF 주인과 항목 수(배열이 아니면 1)
// 문서 JS 는 빼지 않고 수만 센다: 닿는 동작 사전 가운데 /S /JavaScript 인 것과 /S 없이 /JS 만 있는 것(이름 트리 /JavaScript 의 값도 여기 든다).
// XFA 스크립트는 D20 밖이라 세지 않는다.
// 이름 트리를 다 읽지 못하거나 닿음 걷기가 한도에 걸리면 limited — 트리가 있는데 읽지 못했으면 항목 수를 0 이 아닌 1 로 둔다(GC17).
// annotsOnly(미리보기 길 — D25 ⑤)면 FileAttachment 주석만 모은다: 트리·/AF·JS 는 화소와 무관해 훑지 않는다(보고에 쓰지 않는 길).
// 첨부 셈(files — 과제 13 조정자 판정 1)은 파일 명세 사전 하나를 하나로 센다: 트리 값·주석 /FS·/AF 항목 어디서 닿든 같은 사전이면 하나다.
// 사전이 아닌 것(문자열 명세·깨진 값, /FS 없는 주석)은 하나씩, 읽지 못한 트리는 1 로 센다(GC17 — 0 으로 숨기지 않는다).
// 고침 1(I-2 Ruling): 트레일러에서 닿는 모든 파일 명세 가운데 /EF·/RF 를 가진 것(efHolders — GoToR·Launch·GoToE 의 /F, RichMedia /Assets, Screen
// 미디어 클립 /D 등 어디서 닿든)도 첨부로 모아 같은 집합으로 센다. 빼기는 그 명세의 /EF·/RF 만 지운다(scrub-attachments.ts).
// 같은 닿음 걷기에서 다른 파일을 가리키는 GoToR·GoToE 동작(/D 가 있는 것)도 모은다(remote — 과제 13 판정 5: 바꾸지 않는 /D 에 걸린 말을 따로 센다).
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { annotsOn } from "./build-annots.ts";
import { treeEntries } from "./build-trees.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";
import { reachableDicts } from "./remnant-reach.ts";

/** 모은 첨부 자리. page 는 그 주석이 든 결과 쪽 잎 ref(kept 의 원소 — PageId 로는 부르는 쪽이 kept[i] ↔ order[i] 로 옮긴다) */
export interface AttachPlaces {
  readonly tree: PDFDict | null; readonly treeEntries: number;
  readonly annots: readonly { readonly dict: PDFDict; readonly page: PDFRef }[];
  readonly afHolders: readonly PDFDict[]; readonly afEntries: number;
  /** 닿는 파일 명세 가운데 /EF 나 /RF 를 가진 것(고침 1 I-2 — 미리보기 길은 빔) */
  readonly efHolders: readonly PDFDict[];
  /** 첨부 셈 — 파일 명세 사전 하나를 하나로(판정 1). 확인 창 셈·저장 셈·보고의 attachments 가 이것이다 */
  readonly files: number;
  /** 트리·닿음 걷기를 다 훑지 못했다(셈은 아래 한계값이다) */
  readonly limited: boolean;
}

/** 닿는 GoToR·GoToE 동작(/D 가 있는 것)과 닿음 걷기가 한도에 걸렸는가 */
export interface RemoteActions { readonly dicts: readonly PDFDict[]; readonly limited: boolean }

/** 첨부가 없는 자리 */
export const NO_ATTACHMENTS: AttachPlaces = Object.freeze({ tree: null, treeEntries: 0, annots: [], afHolders: [], afEntries: 0, efHolders: [], files: 0, limited: false });

function fileAnnots(pdf: PDFDocument, kept: readonly PDFRef[]): AttachPlaces["annots"] {
  return [...annotsOn(pdf.context, kept)].filter(([d]) => hasName(d, "Subtype", "FileAttachment")).map(([dict, page]) => ({ dict, page }));
}

/** 카탈로그 /Names 사전과 /EmbeddedFiles 항목 값들. 트리를 읽지 못하면 values null(항목 1 로 센다)과 limited */
function embeddedTree(pdf: PDFDocument): { tree: PDFDict | null; values: readonly PDFObject[] | null; limited: boolean } {
  const c = pdf.context;
  const names = lookupAs(c, pdf.catalog.get(N("Names")), PDFDict);
  const root = names?.get(N("EmbeddedFiles"));
  if (names === undefined || lookupAs(c, root, PDFDict) === undefined) return { tree: null, values: [], limited: false };
  const entries = treeEntries(c, root, "Names");
  return { tree: names, values: entries === null ? null : entries.map(([, v]) => v), limited: entries === null };
}

/** 파일 명세 수(판정 1): 사전은 정체로 하나, 사전이 아닌 값은 하나씩, 읽지 못한 트리는 1 */
function fileCount(c: PDFContext, tree: readonly PDFObject[] | null, specs: readonly (PDFObject | undefined)[]): number {
  const dicts = new Set<PDFDict>();
  let loose = tree === null ? 1 : 0;
  for (const v of [...(tree ?? []), ...specs]) {
    const d = lookupAs(c, v, PDFDict);
    if (d === undefined) loose++;
    else dicts.add(d);
  }
  return dicts.size + loose;
}

/** /AF 값의 항목들(배열이 아니면 그 값 하나) */
const afItems = (c: PDFContext, d: PDFDict): readonly PDFObject[] => lookupAs(c, d.get(N("AF")), PDFArray)?.asArray() ?? [d.get(N("AF")) as PDFObject];

/** 내장·관련 파일을 품은 파일 명세(/EF 또는 /RF) */
const hasFileData = (d: PDFDict): boolean => d.has(N("EF")) || d.has(N("RF"));

/** 다른 파일을 가리키는 동작(GoToR·GoToE)이고 /D 가 있다 */
const isRemote = (d: PDFDict): boolean => (hasName(d, "S", "GoToR") || hasName(d, "S", "GoToE")) && d.has(N("D"));

/** 문서 JS 동작: /S /JavaScript, 또는 /S 없이 /JS 를 가진 사전(고침 1 M4 — 너그러운 뷰어가 실행할 수 있다) */
const isScript = (d: PDFDict): boolean => hasName(d, "S", "JavaScript") || (!d.has(N("S")) && d.has(N("JS")));

/** 첨부 자리·문서 JS 수·바깥 목적지 동작(remote — 닿음 걷기가 한도면 limited 가 함께 참)을 모은다. max 는 닿음 걷기 한도(시험용 — 기본 STRUCT_MAX_NODES) */
export function countAttachments(pdf: PDFDocument, kept: readonly PDFRef[], annotsOnly = false, max?: number): { attachments: AttachPlaces; scripts: number; remote: RemoteActions } {
  const c = pdf.context;
  const annots = fileAnnots(pdf, kept);
  const annotSpecs = annots.map((a) => a.dict.get(N("FS")));
  if (annotsOnly) return { attachments: { ...NO_ATTACHMENTS, annots, files: fileCount(c, [], annotSpecs) }, scripts: 0, remote: { dicts: [], limited: false } };
  const tree = embeddedTree(pdf);
  const reached = reachableDicts(pdf, (d) => d.has(N("AF")) || isScript(d) || isRemote(d) || hasFileData(d), max);
  const afHolders = reached.holders.filter((d) => d.has(N("AF")));
  const afEntries = afHolders.reduce((n, d) => n + afItems(c, d).length, 0);
  const efHolders = reached.holders.filter(hasFileData);
  const files = fileCount(c, tree.values, [...annotSpecs, ...afHolders.flatMap((d) => afItems(c, d)), ...efHolders]);
  const treeCount = tree.values === null ? 1 : tree.values.length;
  const attachments: AttachPlaces = { tree: tree.tree, treeEntries: treeCount, annots, afHolders, afEntries, efHolders, files, limited: tree.limited || reached.limited };
  return { attachments, scripts: reached.holders.filter(isScript).length, remote: { dicts: reached.holders.filter(isRemote), limited: reached.limited } };
}
