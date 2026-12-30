// [문서 정보 지우기](5단계 B3 과제 10 — 계획 D16): 모은 대상(collectTargets "docInfo")만 처리하며 센다.
//  - /Info: 늘 지우는 네 열쇠와 걸린 열쇠(배열·사전 안이 걸린 곳도 맨 위 열쇠 — 과제 8 고침 1 M2)를 지운다. 그 밖의 열쇠(Producer 등)는 둔다.
//    /Info 값 아래 간접 글 객체 가운데 말이 걸린 것(ModDate 포함)은 빈 글로 바꾼다(다른 주인이 가리켜도 남지 않게 — 과제 17 고침 1 E2·고침 2 N2·N6).
//  - XMP: 스트림마다 그것을 가리키는 모든 주인(카탈로그 포함)에서 /Metadata 를 뺀다 — 하나라도 남기면 쓸기가 치우지 못한다(조정자 판정 3).
//    스트림 안을 부분 편집하지 않는다. 셈은 스트림 하나에 하나.
//  - PDF/A(N6): 카탈로그 XMP 를 빼기 **전에** 판정한다 — catalogClaimsPdfa(벗기지 못하는 꼴도) 를 먼저 보고 stripPdfaIdentification 을 부른다.
//    빼고 나면 buildDocument 의 기존 판정은 거짓이 되므로 pdfaStripped 를 RewriteReport.scrubs 로 넘겨 알림을 한 번 낸다.
// 앞 걸음이 이미 뺀 대상도 처리한 것으로 센다(N7 — 셈이 확인 창과 같게).
import type { BuildCtx } from "./build-context.ts";
import { catalogClaimsPdfa, stripPdfaIdentification } from "./build-pdfa.ts";
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { N } from "./pdf-name.ts";
import type { LeafSlot } from "./remnant-leaves.ts";
import { sourceCounts, type TargetsOf } from "./scrub-targets.ts";
import type { ScrubCounts } from "../core/remnant-report.ts";

/**
 * 말이 걸린 /Info 간접 글 객체(훑기가 같은 대조로 고른 것 — ModDate 포함)를 빈 글로 바꾼다(과제 17 고침 1 E2·고침 2 N2·N6): 다른 주인이 같은 객체를
 * 가리키면 열쇠만 지워서는 쓸기가 남긴다. 말이 없는 공유 값은 두고 열쇠만 지운다 — 칸 이름 /T·모양 /DA·링크 /Dest 등이 망가지지 않는다.
 * 말이 걸린 공유 값은 비우므로 그 칸 이름 등이 빈 글이 될 수 있다 — 말이 들어 있었으므로 누출 방지가 우선이다. 셈은 그대로 열쇠 단위
 */
function emptyHitText(c: PDFContext, refs: readonly PDFRef[], slots: readonly LeafSlot[]): void {
  for (const ref of refs) {
    const o = c.lookup(ref);
    if (o instanceof PDFString || o instanceof PDFHexString) c.assign(ref, PDFString.of(""));
  }
  // 간접 배열·사전 안의 직접 글(최종 고침 T17 m5): 그 자리가 아직 그 글을 들고 있을 때만 바꾼다
  for (const s of slots) {
    if (!(s.raw instanceof PDFString || s.raw instanceof PDFHexString)) continue;
    if (s.holder instanceof PDFArray && typeof s.key === "number" && s.holder.get(s.key) === s.raw) s.holder.set(s.key, PDFString.of(""));
    else if (s.holder instanceof PDFDict && s.key instanceof PDFName && s.holder.get(s.key) === s.raw) s.holder.set(s.key, PDFString.of(""));
  }
}

/** 문서 정보 지우기: 처리한 셈, PDF/A 표시를 뺐는가, 카탈로그 /Metadata 열쇠를 뗐는가(셈에 들지 않아도 쓸기가 돌아야 한다 — 최종 고침 M4) */
export function scrubDocInfo(ctx: BuildCtx, t: TargetsOf<"docInfo">): { counts: ScrubCounts; pdfaStripped: boolean; touched: boolean } {
  let info = 0;
  emptyHitText(ctx.pdf.context, t.emptyRefs, t.emptySlots);
  for (const key of t.infoKeys) {
    for (const k of (t.info?.keys() ?? []).filter((n) => n.decodeText() === key)) t.info?.delete(k);
    info++;
  }
  const claimed = catalogClaimsPdfa(ctx.pdf);
  const pdfaStripped = stripPdfaIdentification(ctx.pdf, false) || claimed;
  const touched = ctx.pdf.catalog.has(N("Metadata"));
  ctx.pdf.catalog.delete(N("Metadata"));
  let xmp = 0;
  for (const target of t.xmp) {
    for (const owner of target.owners) owner.delete(N("Metadata"));
    xmp++;
  }
  return { counts: sourceCounts({ info, xmp }), pdfaStripped, touched };
}
