// 지우기 묶음(5단계 B3 과제 10 — 계획 D15 N7): ① 켜진 깃발마다 대상을 **먼저 다 모은다**(지우기 전 문서의 DocScan) ② 정한 차례로 처리한다.
// 차례: 목적지 이름(과제 12 — 아무것도 빼지 않으므로 맨 먼저. 뒤에서 빼는 책갈피·링크가 바꾼 이름을 가리켜도 무해) → 문서 정보 → 대체 글
//       → 찾은 것(과제 11) → 첨부(과제 13). 각 걸음은 자기 깃발의 모은 대상만 처리하고, 처리한 대상을 그 깃발의 done 으로 센다
//       (앞 걸음이 이미 뺀 대상도 그 깃발이 처리한 것으로 — 확인 창의 셈 scrubCountsOf 와 같게).
// 찾은 것 걸음은 과제 11(scrub-found.ts — 통째로 뺀 주석은 gone 으로, 칸을 고쳤는가는 fieldTouched 로 걸이의 정리 사슬 D26 에 넘긴다).
// 목적지 이름 걸음은 과제 12(scrub-dests.ts — 찾은 것의 dest 몫. 바꾼 곳 수를 done.found 의 bySource.dest·destsRenamed 에 넣고, 바꾼 뒤의 걸음은
// 이름 표를 새로 읽은 문맥으로 돈다). 첨부 걸음은 과제 13(scrub-attachments.ts — 뺀 FileAttachment 주석·팝업을 gone 에 합쳐 정리 사슬 D26 에 넘긴다).
import type { PDFDict, PDFRef } from "@cantoo/pdf-lib";
import { SCRUB_FLAGS, type ScrubCounts, type ScrubFlag } from "../core/remnant-report.ts";
import type { Scrubs } from "../core/scrubs.ts";
import type { BuildCtx } from "./build-context.ts";
import { nameLookup } from "./build-dest-names.ts";
import type { DocScan } from "./remnant-sources.ts";
import { scrubAltText } from "./scrub-alt.ts";
import { dropAttachments } from "./scrub-attachments.ts";
import { scrubFound } from "./scrub-found.ts";
import { destCounts } from "./scrub-dest-targets.ts";
import { renameDests } from "./scrub-dests.ts";
import { scrubDocInfo } from "./scrub-meta.ts";
import { collectTargets, type TargetsOf } from "./scrub-targets.ts";

export { collectTargets, countTargets, scrubCountsOf, type ScrubTargets } from "./scrub-targets.ts";

export interface ScrubOutcome {
  /** 켜진 깃발마다 처리하며 센 셈(아직 걸음이 없는 깃발은 없음) */
  readonly done: Partial<Record<ScrubFlag, ScrubCounts>>;
  /** 통째로 뺀 주석·위젯 사전(과제 11 — D26 정리 사슬의 재료) */
  readonly gone: ReadonlySet<PDFDict>;
  /** 칸 곳(값·/Opt·/TU)을 하나라도 지웠다(정리 사슬이 XFA 를 뺀다 — D26, 고침 1 I3: 값뿐 아니라 툴팁·항목의 사본도 XFA 에 있다) */
  readonly fieldTouched: boolean;
  /** 한도에 걸려 (다) 지우지 못한 출처 수(책갈피 — 나무를 그대로 둔다 M13, 목적지, 첨부 — 고침 1 M-3) */
  readonly limited: number;
  /** PDF/A 표시를 뺐다(문서 정보 지우기 — XMP 를 빼기 전 판정, N6) */
  readonly pdfaStripped: boolean;
  /** 셈에 들지 않게 고친 것이 있다(카탈로그 /Metadata·/Collection 열쇠를 뗌 — 쓸기가 그 객체를 버려야 한다, 최종 고침 M4·T13 R-1) */
  readonly touched?: boolean;
}

/** 시험용: 걸음 기록(차례 시험) */
export interface ScrubDeps { readonly trace?: string[] }

type Steps = { [F in ScrubFlag]?: TargetsOf<F> };

/** 지우기 묶음: 켜진 깃발마다 대상을 모은 뒤 정한 차례로 처리한다(D15 N7) */
export function applyScrubs(before: BuildCtx, scrubs: Scrubs, scan: DocScan, kept: readonly PDFRef[], deps: ScrubDeps = {}): ScrubOutcome {
  const t: Steps = {};
  for (const f of SCRUB_FLAGS) if (scrubs[f]) (t as Record<ScrubFlag, unknown>)[f] = collectTargets(before.pdf, scan, f); // ① 지우기 전에 다 모음
  const done: Partial<Record<ScrubFlag, ScrubCounts>> = {};
  const gone = new Set<PDFDict>();
  const mark = (step: string): void => void deps.trace?.push(step);
  let ctx = before;
  let dests: number | "limited" = 0;
  if (t.found !== undefined) {
    mark("dests"); // 찾은 것의 dest 몫 이름 바꾸기 — 맨 먼저
    dests = renameDests(ctx, t.found.dests);
    if (typeof dests === "number" && dests > 0) ctx = { ...ctx, names: nameLookup(ctx.pdf.context, ctx.pdf.catalog) }; // 바꾼 뒤 이름 표를 새로(D19 — 지금 뒤 걸음은 names 를 쓰지 않지만 옛 표로 풀 걸음이 생기지 않게)
  }
  let pdfaStripped = false, touched = false;
  if (t.docInfo !== undefined) {
    mark("docInfo");
    const meta = scrubDocInfo(ctx, t.docInfo);
    done.docInfo = meta.counts;
    [pdfaStripped, touched] = [meta.pdfaStripped, meta.touched];
  }
  if (t.altText !== undefined) {
    mark("altText");
    done.altText = scrubAltText(ctx, t.altText, kept);
  }
  let fieldTouched = false, limited = 0;
  if (t.found !== undefined) {
    mark("found");
    const f = scrubFound(ctx, t.found, kept);
    const dest = dests === "limited" ? 0 : dests; // 한도면 0(대상 모으기가 이미 셈에서 뺐다)
    done.found = { ...f.counts, bySource: { ...f.counts.bySource, dest }, destsRenamed: dest > 0 ? destCounts(t.found.dests).destsRenamed : 0 };
    for (const a of f.gone) gone.add(a);
    fieldTouched = f.fieldTouched;
    limited = f.limited + (dests === "limited" ? 1 : 0);
  }
  if (t.attachments !== undefined) {
    mark("attachments");
    const a = dropAttachments(ctx, t.attachments.attach, kept);
    done.attachments = a.counts;
    touched ||= a.touched;
    for (const x of a.gone) gone.add(x);
    if (t.attachments.attach.limited) limited++; // 트리·닿음 걷기를 다 훑지 못했다 — 닿지 못한 첨부는 남을 수 있다(고침 1 M-3)
  }
  return { done, gone, fieldTouched, limited, pdfaStripped, touched };
}

/** 처리한 셈이 하나라도 있는가(없으면 걸이가 두 번째 쓸기를 하지 않는다 — 과제 9 M3) */
export function removedAny(o: ScrubOutcome): boolean {
  if (o.gone.size > 0 || o.pdfaStripped || o.touched === true) return true;
  return Object.values(o.done).some((c) => c !== undefined && (Object.values(c.bySource).some((n) => n > 0) || c.destsRenamed + c.attachments + c.fieldsEmptied + c.annotsRemoved > 0));
}
