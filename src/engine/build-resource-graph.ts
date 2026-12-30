// 자원 정리(build-resources.ts)의 정리 대상 고르기 — 내용은 읽지 않고 객체 그래프만 본다(과제 6 검토 C1).
// 지운 쪽이 그리던 것은 쪽 /Resources 의 하위 사전에만 있지 않다: 쪽이 그리는 양식 XObject·무늬·Type3 글꼴(글리프가 쓰는 자원)·
// 소프트 마스크 그룹·주석 모양 스트림은 저마다 /Resources 를 가질 수 있고, 그 사전(또는 하위 사전)을 남긴 쪽의 것과 나눠 쓰면
// 지운 쪽만 그리던 그림이 남긴 쪽의 이름으로 계속 닿는다. 그래서 정리 대상 = 지운 쪽의 자원에서 이 길들을 따라 닿는 모든 자원 사전의
// 범주 하위 사전(/XObject·/Font·/ExtGState·/Shading·/Pattern).
// 그 하위 사전들에 든 간접 값(그림·양식·글꼴 등의 ref)도 모은다(과제 6 재검토 6-I2): 쪽마다 따로인 자원 사전이 같은 값 목록을
// 복사해 들고 있으면 사전 객체는 나눠 쓰지 않아도 지운 쪽만 그리던 값이 남긴 쪽의 이름으로 닿는다 — 정리는 값 기준으로도 한다.
// 주석 모양에서만 닿는 하위 사전(과 거기 든 값)은 정리는 하되 "버리기 뒤에 닿으면 실패" 확인(assertTargetsGone)에서는 뺀다: 지운 쪽의
// 주석은 양식 /Fields·구조 정보·/IRT 로 아직 닿을 수 있고 그것을 지우는 일은 과제 7 몫이라, 확인에 넣으면 양식 문서의 쪽 삭제가
// 모두 거짓으로 실패한다.
// pdf-lib 설치본(2.11.1) 확인: PDFDict.get·entries, PDFContext.lookup·lookupMaybe, PDFStream.dict.
import { PDFArray, PDFDict, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { inheritedRaw } from "./page-geometry.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

export const RESOURCE_CATEGORIES = ["XObject", "Font", "ExtGState", "Shading", "Pattern"] as const;
export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

const SUBTYPE = N("Subtype");
const RESOURCES = N("Resources");

/** 쪽(잎)의 자원 사전: 자기 것 또는 물려받은 것(page-geometry 와 같은 상속 규칙 — 가장 가까운 조상 하나) */
export function pageResources(ctx: PDFContext, leaf: PDFDict): PDFDict | undefined {
  return lookupAs(ctx, inheritedRaw(leaf, "Resources"), PDFDict);
}

/** 자원 사전 r 의 범주 하위 사전 */
export function subdict(ctx: PDFContext, r: PDFDict | undefined, cat: ResourceCategory): PDFDict | undefined {
  return r === undefined ? undefined : lookupAs(ctx, r.get(N(cat)), PDFDict);
}

export const isType3 = (font: PDFObject | undefined): font is PDFDict => font instanceof PDFDict && font.get(SUBTYPE) === N("Type3");

/** 스트림의 자기 /Resources */
export const ownResources = (ctx: PDFContext, s: PDFStream): PDFDict | undefined => lookupAs(ctx, s.dict.get(RESOURCES), PDFDict);

/** 범주 하위 사전의 값 하나가 그릴 때 쓰는 자기 자원 사전(양식·무늬·Type3 글꼴·소프트 마스크 그룹의 /Resources) */
export function nestedResources(ctx: PDFContext, cat: ResourceCategory, target: PDFObject | undefined): PDFDict | undefined {
  if (cat === "XObject" || cat === "Pattern") return target instanceof PDFStream ? ownResources(ctx, target) : undefined;
  if (cat === "Font") return isType3(target) ? lookupAs(ctx, target.get(RESOURCES), PDFDict) : undefined;
  if (cat !== "ExtGState" || !(target instanceof PDFDict)) return undefined;
  const group = ctx.lookup(lookupAs(ctx, target.get(N("SMask")), PDFDict)?.get(N("G")));
  return group instanceof PDFStream ? ownResources(ctx, group) : undefined;
}

/**
 * 쪽 주석의 모양 스트림들(/AP 의 N·D·R — 스트림이거나 상태별 사전)과 위젯 /MK 의 아이콘(/I·/RI·/IX — 뷰어가 버튼 모양을 만들 때
 * 그린다. 과제 7 고침 1: 남는 위젯의 아이콘이 지운 쪽 주석 모양과 같은 스트림이면 정당한 쓰임 — 검토 Minor 3)
 */
export function appearanceStreams(ctx: PDFContext, leaf: PDFDict): PDFStream[] {
  const out: PDFStream[] = [];
  for (const a of lookupAs(ctx, leaf.get(N("Annots")), PDFArray)?.asArray() ?? []) {
    const annot = lookupAs(ctx, a, PDFDict);
    const ap = lookupAs(ctx, annot?.get(N("AP")), PDFDict);
    for (const key of ["N", "D", "R"]) {
      const v = ctx.lookup(ap?.get(N(key)));
      if (v instanceof PDFStream) out.push(v);
      else if (v instanceof PDFDict) for (const [, x] of v.entries()) { const s = ctx.lookup(x); if (s instanceof PDFStream) out.push(s); }
    }
    const mk = lookupAs(ctx, annot?.get(N("MK")), PDFDict);
    for (const key of ["I", "RI", "IX"]) {
      const v = ctx.lookup(mk?.get(N(key)));
      if (v instanceof PDFStream) out.push(v);
    }
  }
  return out;
}

export interface TargetSet {
  /** 정리 대상 하위 사전 전부(지운 쪽의 내용과 주석 모양에서 닿는 것 — 과제 7 부터 주석 모양 쪽도 버리기 뒤 확인한다) */
  readonly subdicts: Set<PDFDict>;
  /** 정리 대상 하위 사전에 든 간접 값 전부 */
  readonly values: Set<PDFRef>;
}

/**
 * 지운 쪽(잎)들의 자원에서 양식·무늬·Type3·마스크·주석 모양을 따라 닿는 모든 자원 사전의 범주 하위 사전과 거기 든 간접 값.
 * 반복문, 방문 기록으로 순환을 끊는다
 */
export function collectTargets(ctx: PDFContext, removedLeaves: readonly PDFDict[]): TargetSet {
  const subdicts = new Set<PDFDict>();
  const values = new Set<PDFRef>();
  const visited = new Set<PDFDict>();
  const queue: PDFDict[] = [];
  const push = (r: PDFDict | undefined): void => {
    if (r === undefined || visited.has(r)) return;
    visited.add(r);
    queue.push(r);
  };
  for (const leaf of removedLeaves) {
    push(pageResources(ctx, leaf));
    for (const ap of appearanceStreams(ctx, leaf)) push(ownResources(ctx, ap));
  }
  for (let r = queue.pop(); r !== undefined; r = queue.pop()) {
    for (const cat of RESOURCE_CATEGORIES) {
      const sub = subdict(ctx, r, cat);
      if (sub === undefined) continue;
      subdicts.add(sub);
      for (const [, v] of sub.entries()) {
        if (v instanceof PDFRef) values.add(v);
        push(nestedResources(ctx, cat, ctx.lookup(v)));
      }
    }
  }
  return { subdicts, values };
}
