// [첨부 파일 모두 빼기](5단계 B3 과제 13 — 계획 D20): 지우기 **전에** 모은 자리(과제 8 AttachPlaces — 대상 모으기 collectTargets "attachments")를
// 그대로 처리한다. 다시 찾지 않는다(D15 N7).
//  - 카탈로그 /Names 사전에서 /EmbeddedFiles 를 뺀다.
//  - FileAttachment 주석은 짝 팝업과 함께 결과 쪽 /Annots 에서 뺀다(쪽마다 새 배열 — scrub-found.ts 의 dropAnnotsFromPages). 앞 걸음(found)이 이미 뺀
//    주석은 지나가지만 셈에는 든다(N7 — 확인 창 셈과 같게). 실제로 뺀 사전을 gone 으로 돌려 정리 사슬(D26)이 남은 주석의 /IRT·/Popup·구조 OBJR 을 끊게 한다.
//  - 닿는 파일 명세 가운데 /EF·/RF 를 가진 것(고침 1 I-2)에서 /EF·/RF 만 지운다 — 명세 사전과 /F 이름은 남아 동작(GoToR·Launch·미디어)의 구조가
//    그대로이고, 다른 파일을 가리키는 동작은 계속 바깥 파일을 가리킨다. 포트폴리오 표시 /Collection 은 트리가 없어도 지운다(M-1·R-1 — 빈 포트폴리오가 되지 않게).
//    /F·/UF 없이 /EF 만 있던 명세에는 빈 이름 /F 를 단다(R-2).
//  - 모아 둔 /AF 주인(카탈로그·쪽 잎·그림·폼·구조 요소·주석 — 앞 걸음이 뺀 주석 것도)에서 /AF 를 뺀다. 모든 주인에서 빼므로 나눠 쓰는 사전도 사본을 뜨지 않는다.
// /AF 가 가리키던 파일 명세(/EF)와 끊긴 주석·트리는 걸이의 두 번째 쓸기가 치운다. 문서 JavaScript 는 건드리지 않는다(D20).
// 셈 = 모은 자리의 파일 명세 수(AttachPlaces.files — 판정 1). 미리보기 길(scope "preview")은 훑기가 주석만 모았으므로(tree null·afHolders 빔) 주석만 뺀다.
import { PDFString, type PDFDict, type PDFRef } from "@cantoo/pdf-lib";
import type { ScrubCounts } from "../core/remnant-report.ts";
import type { BuildCtx } from "./build-context.ts";
import { N } from "./pdf-name.ts";
import type { AttachPlaces } from "./remnant-attach.ts";
import { dropAnnotsFromPages, withPopups } from "./scrub-found.ts";
import { sourceCounts } from "./scrub-targets.ts";

/**
 * 모은 첨부 자리를 뺀다. counts.attachments = 모은 파일 명세 수, gone = 이 걸음이 결과 쪽에서 실제로 뺀 주석·팝업,
 * touched = 셈 밖에서 고친 것(/Collection — 걸이가 쓸기를 돌게)이 있다
 */
export function dropAttachments(ctx: BuildCtx, places: AttachPlaces, kept: readonly PDFRef[]): { counts: ScrubCounts; gone: Set<PDFDict>; touched: boolean } {
  const c = ctx.pdf.context;
  places.tree?.delete(N("EmbeddedFiles"));
  const touched = ctx.pdf.catalog.has(N("Collection")); // 트리가 없어도 지운다(미뤄 둔 T13 R-1 — 포트폴리오 표시만 남지 않게)
  ctx.pdf.catalog.delete(N("Collection"));
  for (const spec of places.efHolders) {
    spec.delete(N("EF"));
    spec.delete(N("RF"));
    if (!spec.has(N("F")) && !spec.has(N("UF"))) spec.set(N("F"), PDFString.of("")); // 이름 없는 명세로 남지 않게(미뤄 둔 T13 R-2)
  }
  const gone = dropAnnotsFromPages(c, kept, withPopups(c, kept, new Set(places.annots.map((a) => a.dict))));
  for (const holder of places.afHolders) holder.delete(N("AF"));
  return { counts: sourceCounts({}, { attachments: places.files }), gone, touched };
}
