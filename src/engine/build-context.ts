// 딸린 것 정리(과제 7)의 공용 자리: 결과에 든 쪽인가, 목적지가 가리키는 쪽(배열·이름·문자열·/D 를 가진 사전).
// 이름 풀기는 build-dest-names.ts(이름 트리 먼저·디코드한 글로 비교 — PDF.js 와 같게, 엔진 재검토 r4 Minor 4·5·12).
// pdf-lib 설치본(2.11.1) 확인: PDFContext.lookup.
import { PDFArray, PDFDict, PDFRef } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import type { PageRebuild } from "./build-pages.ts";
import { isPageObject } from "./build-sweep.ts";
import { nameKey, nameLookup } from "./build-dest-names.ts";
import type { NameLookup } from "./build-dest-names.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

export interface BuildCtx {
  readonly pdf: PDFDocument;
  readonly rebuilt: PageRebuild;
  /** 결과에 든 쪽인가 */
  isLive(ref: PDFRef): boolean;
  /** 끼워 넣은 쪽인가 */
  isInserted(ref: PDFRef): boolean;
  /** 이름 있는 목적지 찾기(build-dest-names.ts — 끼워 넣기 다시 적기와 같은 규칙) */
  readonly names: NameLookup;
}

export type DestTarget = { kind: "page"; ref: PDFRef } | { kind: "unresolved" };

const UNRESOLVED: DestTarget = { kind: "unresolved" };

export function makeBuildCtx(pdf: PDFDocument, rebuilt: PageRebuild): BuildCtx {
  const live = new Set(rebuilt.kept);
  const inserted = new Set(rebuilt.inserted);
  const names = nameLookup(pdf.context, pdf.catalog);
  return {
    pdf,
    rebuilt,
    isLive: (ref) => live.has(ref),
    isInserted: (ref) => inserted.has(ref),
    names,
  };
}

/** 배열 목적지(또는 /D 를 가진 사전)의 쪽 */
function explicitTarget(ctx: BuildCtx, value: PDFObject | undefined): DestTarget {
  const c = ctx.pdf.context;
  let v = c.lookup(value);
  if (v instanceof PDFDict) v = c.lookup(v.get(N("D")));
  if (!(v instanceof PDFArray)) return UNRESOLVED;
  const first = v.get(0);
  return first instanceof PDFRef && isPageObject(c.lookup(first)) ? { kind: "page", ref: first } : UNRESOLVED;
}

/** 목적지(배열·이름·문자열·/D 를 가진 사전)가 가리키는 쪽. 쪽 참조가 아니거나 못 찾으면 unresolved */
export function destTarget(ctx: BuildCtx, dest: PDFObject | undefined): DestTarget {
  const v = ctx.pdf.context.lookup(dest);
  if (v === undefined) return UNRESOLVED;
  const key = nameKey(v);
  if (key === undefined) return explicitTarget(ctx, v);
  return explicitTarget(ctx, ctx.names.find(key));
}

/** 주석·책갈피의 쪽 이동 대상: /Dest, 또는 /A 가 /S /GoTo 일 때 그 /D. 없으면 undefined(URI 등 — 건드리지 않는다) */
export function gotoDest(ctx: BuildCtx, holder: PDFDict): PDFObject | undefined {
  return gotoDestIn(ctx.pdf.context, holder);
}

/** gotoDest 를 문서 하나(끼워 넣는 원본 사본 등)에서 */
export function gotoDestIn(c: PDFContext, holder: PDFDict): PDFObject | undefined {
  const dest = holder.get(N("Dest"));
  if (dest !== undefined) return dest;
  const action = lookupAs(c, holder.get(N("A")), PDFDict);
  return hasName(action, "S", "GoTo") ? action?.get(N("D")) : undefined;
}

/** 대상이 결과에 없는 쪽인가(unresolved·대상 없음은 거짓 — 그대로 둔다) */
export function pointsToRemoved(ctx: BuildCtx, dest: PDFObject | undefined): boolean {
  if (dest === undefined) return false;
  const t = destTarget(ctx, dest);
  return t.kind === "page" && !ctx.isLive(t.ref);
}
