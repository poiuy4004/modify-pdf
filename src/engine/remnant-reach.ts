// 트레일러에서 닿는 사전 가운데 조건에 맞는 것 모으기(5단계 B3 과제 8 — 계획 D10 "닿는 객체만"): 문서 정보·XMP(/Metadata 주인)와
// 첨부(/AF 주인)·문서 JS(/S /JavaScript 동작)가 같이 쓴다. 쓸기와 같은 닿음 걷기(build-sweep.ts reachableFrom — 사전·배열·스트림 사전·참조,
// 본 객체는 다시 보지 않음)를 트레일러 /Root·/Info 에서 시작하고, 한도는 STRUCT_MAX_NODES 다. 한도를 넘거나 걷다 오류가 나면 그때까지 모은 것과
// limited 를 돌려준다(GC17·GC18 — 0 으로 숨기지 않는다). 쓸기 뒤 문서이므로 닿음 = 남아 있는 것이다.
import { PDFDict, PDFStream } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { reachableFrom } from "./build-sweep.ts";
import { STRUCT_MAX_NODES } from "./build-structure-walk.ts";
import { N } from "./pdf-name.ts";

export interface ReachedHolders { readonly holders: readonly PDFDict[]; readonly limited: boolean }

/** 트레일러에서 닿는 사전(스트림이면 그 사전) 가운데 pick 이 참인 것, 닿은 차례로. max 는 시험용 */
export function reachableDicts(pdf: PDFDocument, pick: (d: PDFDict) => boolean, max: number = STRUCT_MAX_NODES): ReachedHolders {
  const t = pdf.context.trailerInfo;
  const holders: PDFDict[] = [];
  const visit = (obj: PDFObject): boolean => {
    const d = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : undefined;
    if (d !== undefined && pick(d)) holders.push(d);
    return false;
  };
  try {
    reachableFrom(pdf.context, [t.Root, t.Info], { maxObjects: max, stopAt: visit });
  } catch {
    return { holders, limited: true };
  }
  return { holders, limited: false };
}

/** 열쇠 key 를 가진 닿는 사전들(브리프의 reachableHolders) */
export const reachableHolders = (pdf: PDFDocument, key: string, max?: number): ReachedHolders =>
  reachableDicts(pdf, (d) => d.has(N(key)), max);
