// 표시된 내용 대체 글 출처 찾기(5단계 B3 과제 8 — 계획 D10 marked·D17): 쪽 내용의 BDC 속성(인라인 사전, 또는 /Properties 이름 사전)의
// /ActualText·/Alt·/E(ALT_KEYS). 곳은 지우기(과제 10)가 쓴다:
//  - 인라인 사전: owner 쪽 잎, key 그 대체 글 열쇠, index 이은 쪽 내용(readPageContent — 스트림 사이 "\n") 안 `<<` 의 바이트 자리
//  - 이름 사전: owner 그 속성 사전, key 그 열쇠(index 없음)
// 폼(Do 로 들어가는 폼 내용, 깊이 FORM_DEPTH_LIMIT)·Type 3 글리프 절차·주석 모양 스트림 안의 표시된 내용은 지우지 않으므로 곳으로 싣지 않고
// 걸린 수만 altKept 로 센다(D17). Type 3 는 자원에 든 글꼴을 모두 본다(쓰지 않는 글꼴까지 — 더 세는 쪽).
// 같은 seen(markedSeen)을 넘기면 폼·글리프 스트림을 한 번만 센다(쪽 걸음이 쪽마다 같은 seen 을 쓴다). 속성 사전 읽기와 셈별 "본 것"은
// remnant-marked-props.ts(고침 1 I1·M3). DP 도 BDC 와 같이 센다(M3). 읽지 못한 내용(풀기 실패·문법 오류·읽지 못한 인라인 사전)은 unreadable,
// 깊이 한도는 limited(GC17).
import { PDFDict, PDFName, PDFStream } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { TermIndex } from "../core/remnant-match.ts";
import { appearanceStreams, isType3, ownResources, pageResources, subdict } from "./build-resource-graph.ts";
import { decodeContentStream } from "./content-balance.ts";
import { iterateContentOps } from "./content-tokens.ts";
import { FORM_DEPTH_LIMIT } from "./line-limits.ts";
import { readPageContent } from "./page-content.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { finishMarked, markedProps, markedSeen, unusedProps, type MarkedSeen, type MarkedWalk } from "./remnant-marked-props.ts";
import { SourceTally, type SourceScan } from "./remnant-place.ts";

/** 안쪽 내용 스트림 하나(폼·글리프 절차·모양)를 한 번만 풀어 훑는다 */
function innerStream(w: MarkedWalk, s: PDFStream, res: PDFDict | undefined, depth: number): void {
  if (w.seen.streams.has(s)) return;
  w.seen.streams.add(s);
  if (depth > FORM_DEPTH_LIMIT) return w.inner.limit();
  let bytes: Uint8Array;
  try {
    bytes = decodeContentStream(s);
  } catch {
    return w.inner.unreadable();
  }
  scanContent(w, w.inner, bytes, ownResources(w.c, s) ?? res, depth);
}

/** 자원의 Type 3 글꼴마다 글리프 절차를 훑는다 */
function type3Procs(w: MarkedWalk, res: PDFDict | undefined, depth: number): void {
  for (const [, raw] of subdict(w.c, res, "Font")?.entries() ?? []) {
    const font = w.c.lookup(raw);
    if (!isType3(font) || w.seen.streams.has(font)) continue;
    w.seen.streams.add(font);
    const fontRes = lookupAs(w.c, font.get(N("Resources")), PDFDict) ?? res;
    for (const [, p] of lookupAs(w.c, font.get(N("CharProcs")), PDFDict)?.entries() ?? []) {
      const proc = lookupAs(w.c, p, PDFStream);
      if (proc !== undefined) innerStream(w, proc, fontRes, depth + 1);
    }
  }
}

/** 내용 바이트 하나를 훑는다: BDC 는 t 로, Do 로 그리는 폼은 안쪽 셈으로 */
function scanContent(w: MarkedWalk, t: SourceTally, bytes: Uint8Array, res: PDFDict | undefined, depth: number): void {
  type3Procs(w, res, depth);
  try {
    for (const op of iterateContentOps(bytes, { spans: true })) {
      if (op.op === "BDC" || op.op === "DP") markedProps(w, t, bytes, op, res);
      else if (op.op === "Do" && op.operands[0]?.kind === "name") {
        const x = lookupAs(w.c, subdict(w.c, res, "XObject")?.get(PDFName.of(op.operands[0].value)), PDFStream);
        const subtype = x?.dict.lookup(N("Subtype"));
        if (x !== undefined && (subtype === N("Form") || subtype === undefined)) innerStream(w, x, res, depth + 1);
      }
    }
  } catch {
    t.unreadable(); // 문법 오류(ContentSyntaxError)·풀 수 없는 값 — 이 내용의 나머지는 읽지 못함
  }
}

/**
 * 쪽 하나의 표시된 내용 대체 글을 t(marked)에 더하고 폼·Type 3·모양 안의 걸린 수(altKept — 이름 사전 쓰임은 빼고)를 돌려준다. 쪽 걸음이 쪽마다 같은 t·seen 으로
 * 부르고, 다 돈 뒤 finishMarked 로 안쪽에서만 쓰인 이름 사전의 셈을 더한다(과제 10 고침 1)
 */
export function scanMarkedInto(t: SourceTally, pdf: PDFDocument, leaf: PDFDict, seen: MarkedSeen = markedSeen()): number {
  const c = pdf.context;
  const w: MarkedWalk = { c, leaf, page: t, inner: new SourceTally("marked", t.index), seen, usedHere: new Set() };
  const res = pageResources(c, leaf);
  const content = readPageContent(c, leaf);
  if (content === null) t.unreadable();
  else scanContent(w, t, content.bytes, res, 0);
  unusedProps(w, res);
  for (const ap of appearanceStreams(c, leaf)) innerStream(w, ap, undefined, 1);
  const inner = w.inner.result();
  if (inner.limited) t.limit();
  for (let i = 0; i < inner.unreadable; i++) t.unreadable();
  return inner.hits;
}

/** 쪽 하나의 표시된 내용 대체 글(scan)과 폼 안 등에서 걸린 수(altKept) */
export function scanMarked(pdf: PDFDocument, leaf: PDFDict, index: TermIndex, seen: MarkedSeen = markedSeen()): { scan: SourceScan; altKept: number } {
  const t = new SourceTally("marked", index);
  const altKept = scanMarkedInto(t, pdf, leaf, seen) + finishMarked(t, seen);
  return { scan: t.result(), altKept };
}

export { finishMarked, markedSeen, type MarkedSeen };
