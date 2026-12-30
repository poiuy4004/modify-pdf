// 문서 정보·XMP 출처 찾기(5단계 B3 과제 8 — 계획 D9·D10):
//  - info: 트레일러 /Info 의 열쇠 이름과 모든 값 — 배열·사전 안의 글까지(고침 1 M2, 깊이 TREE_MAX_DEPTH. 곳: /Info 사전, 맨 위 열쇠)
//  - xmp: 트레일러에서 닿는 모든 사전의 /Metadata 스트림(카탈로그·쪽·그림·폼·구조 요소 — remnant-reach.ts). 같은 스트림은 한 번 세고, 그 스트림을
//    가리키는 주인마다 곳을 둔다(D16 이 일치한 스트림을 주인마다 빼야 닿지 않게 된다). 글은 streamText(xml) — 상한 REMNANT_XMP_MAX_BYTES 넘으면
//    limited, 풀지 못하면 unreadable(GC17·B2-18). 닿음 걷기가 한도에 걸리면 xmp 를 limited 로 둔다.
import { PDFDict, PDFNull, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { REMNANT_SOURCE_STRINGS_MAX } from "../core/redact-limits.ts";
import { indexSpent, type TermIndex } from "../core/remnant-match.ts";
import { N } from "./pdf-name.ts";
import { leafSlots, type LeafSlot } from "./remnant-leaves.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { scanString, SourceTally, textOf, type PlaceText, type SourceScan } from "./remnant-place.ts";
import { reachableHolders } from "./remnant-reach.ts";
import { streamText } from "./remnant-stream-text.ts";

/**
 * /ModDate 는 곳이 아니다(과제 17 고침 1 E1): 저장은 지우기 뒤 마지막 걸음에서 늘 새 값으로 덮는다(build.ts touchModDate). 그래서 원래 값은
 * 지우든 말든 저장 바이트에 남지 않는다. 계획(report 길)은 덮은 뒤를 훑고 저장은 덮기 전을 훑으므로, 세면 확인 창 셈과 저장 셈이 어긋난다(D15)
 */
const REWRITTEN_INFO_KEYS = new Set(["ModDate"]);

/** 값 글에 말이 걸리는가(셈과 같은 대조 — scanString. 다르게 읽은 글이 여럿이면 하나라도) */
const matches = (index: TermIndex, text: PlaceText): boolean =>
  typeof text === "string" ? scanString(index, text) > 0 : Array.isArray(text) && text.some((t) => scanString(index, t) > 0);

/**
 * /Info 의 열쇠 이름과 모든 값(배열·사전 안 글 포함 — 고침 1 M2). 곳은 맨 위 열쇠(D16 이 그 열쇠를 지운다). REWRITTEN_INFO_KEYS 는 세지 않는다.
 * hitRefs: 값 아래 간접 글 객체 가운데 그 글에 말이 걸린 것(ModDate 포함 — 과제 17 고침 2 N2·N6). 문서 정보 지우기가 이 객체만 빈 글로 바꾼다.
 * hitSlots: 간접 배열·사전을 거쳐 닿은 직접 글 가운데 말이 걸린 것의 자리(최종 고침 T17 m5) — 지우기가 그 자리를 빈 글로 바꾼다
 */
function scanInfo(pdf: PDFDocument, index: TermIndex): { scan: SourceScan; hitRefs: readonly PDFRef[]; hitSlots: readonly LeafSlot[] } {
  const c = pdf.context;
  const t = new SourceTally("info", index);
  const hitRefs = new Set<PDFRef>(); // 겹침 확인을 표로(최종 고침 I3 — includes 는 제곱)
  const hitSlots: LeafSlot[] = []; // 간접 배열·사전을 거쳐 닿은 직접 글 가운데 말이 걸린 것(최종 고침 T17 m5 — 그 자리에서 비운다)
  let unCounted = 0; // 세지 않는 열쇠(ModDate)의 대조 수 — 문자열 상한을 함께 지킨다
  const info = lookupAs(c, c.trailerInfo.Info, PDFDict);
  for (const [k, v] of info?.entries() ?? []) {
    const counted = !REWRITTEN_INFO_KEYS.has(k.decodeText());
    const place = { source: "info", owner: info as PDFDict, key: k.decodeText() } as const;
    if (counted) t.add(place, textOf(c, k));
    for (const s of leafSlots(c, v, () => counted && t.limit())) {
      const x = s.raw, text = textOf(c, x), ref = x instanceof PDFRef;
      // 센 글은 셈의 결과를 그대로 쓴다(같은 글을 두 번 찾지 않는다). 상한에 걸려 세지 않은 글은 찾지 않는다 — 출처가 limited(최종 고침 I3)
      const n = counted ? t.add(place, text) : 0;
      if (ref ? hitRefs.has(x) : !s.shared) continue; // /Info 만 가진 직접 글은 열쇠를 지우면 사라진다
      if (!counted && unCounted++ >= REMNANT_SOURCE_STRINGS_MAX) t.limit();
      else if (n > 0 || (!counted && matches(index, text))) {
        if (ref) hitRefs.add(x);
        else hitSlots.push(s);
      }
      if (!counted && indexSpent(index)) t.limit(); // 세지 않는 대조가 일 예산을 다 써도 limited(재검토 N-M1 — SourceTally.add 를 거치지 않는다)
    }
  }
  return { scan: t.result(), hitRefs: [...hitRefs], hitSlots };
}

/** 훑은 XMP 와 카탈로그 XMP 스트림을 가리키는 모든 주인(카탈로그 포함 — 걸리든 말든. D16 이 통째로 빼려면 모든 주인에서 끊어야 한다, 과제 10 고침 1 I1) */
function scanXmp(pdf: PDFDocument, index: TermIndex, max?: number): { xmp: SourceScan; catalogXmpOwners: readonly PDFDict[] } {
  const c = pdf.context;
  const t = new SourceTally("xmp", index);
  const { holders, limited } = reachableHolders(pdf, "Metadata", max);
  if (limited) t.limit();
  const byStream = new Map<PDFStream, PDFDict[]>();
  for (const holder of holders) {
    const s = lookupAs(c, holder.get(N("Metadata")), PDFStream);
    if (s === undefined) {
      if (c.lookup(holder.get(N("Metadata"))) !== PDFNull) t.unreadable(); // 스트림이 아닌 /Metadata(깨진 문서) — 0 으로 세지 않는다(최종 고침 M4, GC17)
      continue;
    }
    const list = byStream.get(s);
    if (list === undefined) byStream.set(s, [holder]);
    else list.push(holder);
  }
  for (const [s, [first, ...rest]] of byStream) {
    if (t.add({ source: "xmp", owner: first as PDFDict, key: "Metadata" }, streamText(s, true)) === 0) continue;
    for (const owner of rest) t.also({ source: "xmp", owner, key: "Metadata" });
  }
  const cat = lookupAs(c, pdf.catalog.get(N("Metadata")), PDFStream);
  return { xmp: t.result(), catalogXmpOwners: cat === undefined ? [] : (byStream.get(cat) ?? [pdf.catalog]) };
}

/** /Info 와 닿는 모든 XMP 에서 말을 찾는다(+ 카탈로그 XMP 의 주인들). max 는 닿음 걷기 한도(시험용 — 기본 STRUCT_MAX_NODES) */
export function scanMeta(
  pdf: PDFDocument, index: TermIndex, max?: number,
): Record<"info" | "xmp", SourceScan> & { catalogXmpOwners: readonly PDFDict[]; infoHitRefs: readonly PDFRef[]; infoHitSlots: readonly LeafSlot[] } {
  const { scan, hitRefs, hitSlots } = scanInfo(pdf, index);
  return { info: scan, ...scanXmp(pdf, index, max), infoHitRefs: hitRefs, infoHitSlots: hitSlots };
}
