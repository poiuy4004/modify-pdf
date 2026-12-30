// [찾은 대체 글 지우기](5단계 B3 과제 10 — 계획 D17, 고침 1 개정): 모은 대상(collectTargets "altText")만 처리하며 센다.
//  - 구조 요소: 그 열쇠만 지운다(요소는 둔다).
//  - /Properties 이름 사전(곳의 owner = 그 사전): **원본 사전에서** 그 열쇠만 제자리에서 지운다(고침 1 C1·I2 — 사본·새 이름을 만들지 않는다).
//    같은 원본을 폼·다른 /Resources 가 가리켜도 한 번에 비고(사본 길로는 원본이 다른 길로 닿아 글이 남았다), /OC 의 OCG·OCMD 사전도
//    그대로라 /OCGs 등록이 끊기지 않는다. 그 사전의 안쪽 쓰임은 훑기가 altKept 로 세지 않는다(finishMarked) — 셈과 지운 결과가 같다.
//    지우기는 문서 전체에서 그 글을 없애는 일이라 가리기(B1)의 "다른 쓰임은 남긴다" 사본 원칙이 필요 없다.
//  - 쪽 내용의 BDC·DP 인라인 사전(곳의 index = 이은 쪽 내용 안 `<<` 자리): 그 열쇠·값 바이트를 뺀 패치(inline-dict.ts dropInlineKeys)로
//    **쪽 내용 사본**을 건다(writePageContent — 닿은 스트림만 새 스트림, 원본 스트림·배열은 고치지 않는다: GC25). 훑기가 같은 렉서로 읽은
//    사전만 곳이 되므로(고침 1 I3) 다시 쓰지 못하면 엔진의 잘못이다 — 던진다(조용히 남기지 않는다, M1).
//  - 폼·Type 3·주석 모양 안의 인라인 대체 글은 지우지 않는다(altKept).
// 셈: 구조 열쇠 하나, 이름 사전 열쇠 하나, 인라인 열쇠 하나(패치를 건 것). 쪽 내용을 다시 읽다 문법 오류가 나면 그 앞까지만 고친다
// (훑기도 거기서 멈춰 그 뒤에는 곳이 없다).
import { PDFDict, type PDFContext, type PDFRef } from "@cantoo/pdf-lib";
import type { ScrubCounts } from "../core/remnant-report.ts";
import type { BuildCtx } from "./build-context.ts";
import { ContentSyntaxError, iterateContentOps } from "./content-tokens.ts";
import { dropInlineKeys } from "./inline-dict.ts";
import type { Patch } from "./line-patch.ts";
import { readPageContent, writePageContent } from "./page-content.ts";
import { N } from "./pdf-name.ts";
import type { RemnantPlace } from "./remnant-place.ts";
import { sourceCounts, type TargetsOf } from "./scrub-targets.ts";

/** 곳들을 index(인라인 사전 자리)마다 열쇠 묶음으로 */
function keysByIndex(places: readonly RemnantPlace[]): Map<number, Set<string>> {
  const out = new Map<number, Set<string>>();
  for (const p of places) out.set(p.index!, (out.get(p.index!) ?? new Set()).add(p.key));
  return out;
}

/** 쪽 하나의 인라인 대체 글 빼기: 패치를 쪽 내용 사본으로 걸고 처리한 열쇠 수를 돌려준다 */
function scrubPageInline(c: PDFContext, leaf: PDFDict, keys: Map<number, Set<string>>): number {
  const content = readPageContent(c, leaf);
  if (content === null) return 0; // 읽지 못한 쪽에는 곳이 없다(훑기가 unreadable 로 셌다)
  const patches: Patch[] = [];
  let done = 0;
  try {
    for (const op of iterateContentOps(content.bytes, { spans: true })) {
      const at = op.at?.[1];
      const want = at === undefined || (op.op !== "BDC" && op.op !== "DP") || op.operands.length !== 2 ? undefined : keys.get(at[0]);
      if (want === undefined || at === undefined) continue;
      const patch = dropInlineKeys(content.bytes, at[0], at[1], want);
      if (patch === null) throw new Error("훑기가 찾은 대체 글 열쇠를 다시 찾지 못했다");
      patches.push(patch);
      done += want.size;
    }
  } catch (e) {
    if (!(e instanceof ContentSyntaxError)) throw e;
  }
  writePageContent(c, leaf, content, patches);
  return done;
}

/** 대체 글 지우기: 처리한 셈(구조 · 표시된 내용) */
export function scrubAltText(ctx: BuildCtx, t: TargetsOf<"altText">, kept: readonly PDFRef[]): ScrubCounts {
  const c = ctx.pdf.context;
  let alt = 0;
  let marked = 0;
  for (const p of t.struct) p.owner.delete(N(p.key)), alt++;
  for (const p of t.named) p.owner.delete(N(p.key)), marked++;
  const live = new Set(kept.map((ref) => c.lookup(ref, PDFDict)));
  const byLeaf = new Map<PDFDict, RemnantPlace[]>(); // 쪽마다 한 번 묶는다(최종 고침 I3 — 쪽마다 전체를 거르면 제곱)
  for (const p of t.inline) {
    const list = byLeaf.get(p.owner);
    if (list === undefined) byLeaf.set(p.owner, [p]);
    else list.push(p);
  }
  for (const [leaf, ps] of byLeaf) if (live.has(leaf)) marked += scrubPageInline(c, leaf, keysByIndex(ps));
  return sourceCounts({ alt, marked });
}
