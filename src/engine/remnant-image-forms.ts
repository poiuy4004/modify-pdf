// 남은 곳 찾기(스펙 6.5 — 5단계 B3 과제 6, 고침 1) — build-remnant.ts 와 무관. 같은 그림의 다른 그리기(D11) 가운데 자리를 정하지 않고 세는 것.
// 쪽 내용에서 닿는 폼·Type3 글리프·타일 무늬·소프트 마스크 그룹 안, 그리고 결과 쪽 주석 모양 안의 대상 그리기와 대상을 마스크로 쓰는 그림을 센다
// (걷기 규칙은 remnant-image-walk.ts). 한도(FORM_MAX_DEPTH·FORM_MAX_NODES)를 넘으면 그때까지 센 수 + 1(모르면 센다 — GC17).
import { PDFDict, type PDFContext, type PDFStream } from "@cantoo/pdf-lib";
import { appearanceStreams, ownResources } from "./build-resource-graph.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { reachesTarget } from "./remnant-image-reach.ts";
import { enter, Limited, walk, type Walk } from "./remnant-image-walk.ts";

/** 걷기 하나를 돌린다 — 한도를 넘으면 그때까지 센 수 + 1. run 이 던지는 그 밖의 오류는 그대로 */
function counted(ctx: PDFContext, targets: ReadonlySet<PDFStream>, run: (w: Walk) => void): number {
  const w: Walk = { ctx, targets, memo: new Map(), open: new Set(), once: new Map(), found: 0, nodes: 0 };
  try {
    run(w);
  } catch (e) {
    if (e instanceof Limited) return w.found + 1;
    throw e;
  }
  return w.found;
}

/**
 * 쪽 내용 content(자원 resources)에서 자리를 정하지 않고 세는 대상 그리기 수(폼·글리프·무늬·그룹 안, 대상을 마스크로 쓰는 그림).
 * 쪽 내용 자체의 문법 오류는 던진다(부르는 쪽이 쪽 전체를 읽지 못한 것으로 다룬다)
 */
export function formImageDraws(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined, targets: ReadonlySet<PDFStream>): number {
  return counted(ctx, targets, (w) => walk(w, content, resources, 0));
}

/**
 * 쪽 잎 leaf 의 주석 모양 스트림들 안의 대상 그리기 수(자기 /Resources 가 없으면 쪽 자원 — 안전 쪽). 읽지 못한 모양은 enter 가 센다.
 * 자원 없는 모양이 있고 AcroForm /DR 이 대상에 닿으면 + 1(미뤄 둔 T6 m1 — /DR 로 이름을 푸는 뷰어가 있을 수 있다, 넘게 세는 쪽).
 * 한 모양 스트림을 여러 주석이 함께 쓰면 한 번만 걷는다 — 셈은 하한이다(0 은 아니다, GC17 — 미뤄 둔 T6 m2)
 */
export function appearanceImageDraws(ctx: PDFContext, leaf: PDFDict, resources: PDFDict | undefined, targets: ReadonlySet<PDFStream>): number {
  const streams = [...new Set(appearanceStreams(ctx, leaf))];
  const bare = streams.some((s) => ownResources(ctx, s) === undefined);
  const dr = bare ? lookupAs(ctx, lookupAs(ctx, lookupAs(ctx, ctx.trailerInfo.Root, PDFDict)?.get(N("AcroForm")), PDFDict)?.get(N("DR")), PDFDict) : undefined;
  return counted(ctx, targets, (w) => {
    for (const s of streams) enter(w, s, ownResources(ctx, s) ?? resources, 1);
  }) + (dr !== undefined && reachesTarget(ctx, dr, targets) ? 1 : 0);
}
