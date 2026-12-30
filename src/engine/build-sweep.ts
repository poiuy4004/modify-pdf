// 지운 쪽의 내용을 결과에서 버리기(스펙 5.2 "지운 쪽의 내용", 설계 결정 10 ①③).
//  ① hollowStrayPages: 결과 쪽 목록에 없는 쪽 객체를 /Type 만 남긴 빈 껍데기로 — 어디서 아직 가리켜도 내용에 닿지 못한다.
//  ③ sweepUnreachable: 트레일러에서 닿는 간접 객체만 남긴다. pdf-lib 의 쓰기는 context 의 간접 객체 전부를 쓰므로
//     (설치본 core/writers/PDFWriter.ts:230·PDFStreamWriter.ts:90 enumerateIndirectObjects) 지우지 않으면 파일에 남는다.
// pdf-lib 설치본(2.11.1) 확인: PDFContext.enumerateIndirectObjects·delete·lookup·trailerInfo(core/PDFContext.ts),
// PDFRef.of 는 "번호 세대" 마다 객체 하나를 돌려준다(core/objects/PDFRef.ts 의 pool) — 그래서 Set<PDFRef> 를 쓸 수 있다
// (같은 번호면 다른 문서의 ref 도 같은 객체이므로 한 집합에 두 문서를 섞지 않는다).
import { PDFArray, PDFDict, PDFName, PDFPageLeaf, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { EngineError } from "./errors.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** 훑는 객체 수 한도(닿는 간접 객체 + 닿는 사전·배열·스트림). 표본 최대는 수만 개 — 넘으면 저장 실패 */
export const SWEEP_MAX_OBJECTS = 5_000_000;

/** 안전 실패의 이유(화면이 문구를 고른다 — errors.ts). internal 은 엔진의 잘못(결과 쪽이 가리키는 것을 버림 등) */
export type UnsafeCode = "unsafe-unreadable" | "unsafe-limit" | "unsafe-remnant" | "internal";

/** 결과를 안전하게 만들 수 없을 때의 오류(스펙 7장 — 남긴 채 저장하지 않는다). 원인은 cause 에만 싣는다(화면 문구는 이유 코드로) */
export function unsafeResult(cause: string, code: UnsafeCode = "unsafe-remnant"): EngineError {
  const error = new EngineError(code, "결과 파일을 안전하게 만들지 못했습니다");
  error.cause = cause;
  return error;
}

const TYPE = N("Type");
const PAGE = N("Page");

/** 쪽 객체인가: pdf-lib 가 쪽으로 읽은 것(PDFPageLeaf) 또는 /Type /Page 사전 */
export function isPageObject(obj: PDFObject | undefined): obj is PDFDict {
  return obj instanceof PDFPageLeaf || (obj instanceof PDFDict && obj.get(TYPE) === PAGE);
}

/** 사전의 키를 /Type /Page 하나만 남기고 모두 지운다 */
function hollow(dict: PDFDict): void {
  for (const key of dict.keys()) if (key !== TYPE) dict.delete(key);
  dict.set(TYPE, PAGE);
}

/**
 * 카탈로그 /Names /Templates 이름 트리가 가리키는 쪽(쪽 트리 밖에서 스크립트가 찍어 내는 쪽 템플릿 — ISO 32000-1 12.7.6).
 * 바탕 문서의 스크립트·템플릿은 그대로 두므로(스펙 5.2) 빈 껍데기로 만들지 않는다. 반복문, 방문 집합으로 순환을 끊는다.
 */
function templatePages(ctx: PDFContext): Set<PDFRef> {
  const out = new Set<PDFRef>();
  const catalog = lookupAs(ctx, ctx.trailerInfo.Root, PDFDict);
  const names = lookupAs(ctx, catalog?.get(N("Names")), PDFDict);
  const stack: PDFObject[] = [names?.get(N("Templates"))].filter((x): x is PDFObject => x !== undefined);
  const seen = new Set<PDFObject>();
  while (stack.length > 0) {
    const node = ctx.lookup(stack.pop());
    if (!(node instanceof PDFDict) || seen.has(node)) continue;
    seen.add(node);
    const pairs = lookupAs(ctx, node.get(N("Names")), PDFArray)?.asArray() ?? [];
    for (let i = 1; i < pairs.length; i += 2) if (pairs[i] instanceof PDFRef) out.add(pairs[i] as PDFRef);
    stack.push(...(lookupAs(ctx, node.get(N("Kids")), PDFArray)?.asArray() ?? []));
  }
  return out;
}

/**
 * 결과 쪽 목록에 없는 모든 쪽 객체(/Type /Page)를 빈 껍데기로 만든다(쪽 템플릿은 빼고). 만든 개수.
 * also: /Type 이 없더라도 껍데기로 만들 쪽 ref(바탕 문서에서 빠진 쪽 — 손상 문서는 /Type 이 빠진 잎이 있다). 템플릿이어도 만든다.
 */
export function hollowStrayPages(pdf: PDFDocument, kept: readonly PDFRef[], also: readonly PDFRef[] = []): number {
  const ctx = pdf.context;
  const keep = new Set(kept);
  const templates = templatePages(ctx);
  let count = 0;
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (keep.has(ref) || templates.has(ref) || !isPageObject(obj)) continue;
    hollow(obj);
    count++;
  }
  for (const ref of also) {
    const obj = ctx.lookup(ref);
    if (keep.has(ref) || !(obj instanceof PDFDict) || (isPageObject(obj) && !templates.has(ref))) continue; // 쪽 객체는 위에서 이미 했다
    hollow(obj);
    count++;
  }
  return count;
}

export interface Reach {
  readonly refs: Set<PDFRef>;
  /** 닿은 사전·배열·스트림(객체 동일성). 직접 객체도 든다 */
  readonly objects: Set<PDFObject>;
}

export interface ReachOptions {
  maxObjects?: number;
  /** 참이면 이 객체 안으로 들어가지 않는다(객체 자체는 objects 에 넣는다) */
  stopAt?: (obj: PDFObject) => boolean;
  /** 참이면 이 사전의 이 키는 따라가지 않는다 */
  skipKey?: (dict: PDFDict, key: PDFName) => boolean;
}

/** 넣을 것을 스택에 쌓는다: 사전·배열·스트림의 안쪽 값 */
function pushChildren(obj: PDFObject, stack: PDFObject[], skipKey: ReachOptions["skipKey"]): void {
  const dict = obj instanceof PDFStream ? obj.dict : obj instanceof PDFDict ? obj : null;
  if (dict !== null) {
    for (const [key, value] of dict.entries()) if (skipKey === undefined || !skipKey(dict, key)) stack.push(value);
  } else if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i++) stack.push(obj.get(i));
  }
}

/** roots 에서 사전·배열·스트림 사전·참조를 따라 닿는 것. 반복문(재귀 없음), 방문 집합으로 순환을 끊는다. 한도를 넘으면 unsafeResult */
export function reachableFrom(ctx: PDFContext, roots: readonly (PDFObject | undefined)[], options: ReachOptions = {}): Reach {
  const max = options.maxObjects ?? SWEEP_MAX_OBJECTS;
  const refs = new Set<PDFRef>();
  const objects = new Set<PDFObject>();
  const stack: PDFObject[] = roots.filter((r): r is PDFObject => r !== undefined);
  while (stack.length > 0) {
    let obj = stack.pop() as PDFObject;
    if (obj instanceof PDFRef) {
      if (refs.has(obj)) continue;
      refs.add(obj);
      const target = ctx.lookup(obj);
      if (target === undefined) continue;
      obj = target;
    }
    if (!(obj instanceof PDFDict || obj instanceof PDFArray || obj instanceof PDFStream) || objects.has(obj)) continue;
    objects.add(obj);
    if (refs.size + objects.size > max) throw unsafeResult(`훑는 객체가 한도(${max})를 넘음`, "unsafe-limit");
    if (options.stopAt?.(obj) === true) continue;
    pushChildren(obj, stack, options.skipKey);
  }
  return { refs, objects };
}

/** 트레일러(Root·Info·Encrypt, 그리고 ID 가 참조이면 그것)에서 닿는 것 */
export function reachableFromTrailer(pdf: PDFDocument, maxObjects?: number): Reach {
  const t = pdf.context.trailerInfo;
  return reachableFrom(pdf.context, [t.Root, t.Info, t.Encrypt, t.ID], maxObjects === undefined ? {} : { maxObjects });
}

/**
 * 트레일러에서 닿는 객체만 남긴다. 지운 개수와, 훑은 닿음(지운 뒤에도 그대로 맞다 — 지운 것은 닿지 않던 것뿐이라 버리기 뒤 확인이
 * 다시 훑지 않고 쓴다). 한도를 넘거나 훑는 중 예외가 나면 unsafeResult(아무것도 지우지 않은 채)
 */
export function sweepWithReach(pdf: PDFDocument, limits?: { maxObjects?: number }): { deleted: number; reach: Reach } {
  let reach: Reach;
  try {
    reach = reachableFromTrailer(pdf, limits?.maxObjects);
  } catch (e) {
    if (e instanceof EngineError) throw e;
    throw unsafeResult(`닿는 객체를 훑지 못함: ${e instanceof Error ? e.message : String(e)}`, "internal");
  }
  let deleted = 0;
  for (const [ref] of pdf.context.enumerateIndirectObjects()) {
    if (reach.refs.has(ref)) continue;
    pdf.context.delete(ref);
    deleted++;
  }
  return { deleted, reach };
}

/** 트레일러에서 닿는 객체만 남긴다. 지운 개수(sweepWithReach) */
export function sweepUnreachable(pdf: PDFDocument, limits?: { maxObjects?: number }): number {
  return sweepWithReach(pdf, limits).deleted;
}

/** 결과 쪽들의 /Contents·/Resources 가 가리키는 참조 가운데 지금 풀리는 것(버리기 뒤에도 살아 있어야 한다 — 규칙 8) */
export function pageLinks(pdf: PDFDocument, kept: readonly PDFRef[]): PDFRef[] {
  const ctx = pdf.context;
  const out: PDFRef[] = [];
  const add = (v: PDFObject | undefined): void => {
    if (v instanceof PDFRef && ctx.lookup(v) !== undefined) out.push(v);
  };
  for (const ref of kept) {
    const leaf = ctx.lookup(ref);
    if (!(leaf instanceof PDFDict)) continue;
    const contents = leaf.get(N("Contents"));
    add(contents);
    const list = ctx.lookup(contents);
    if (list instanceof PDFArray) for (const item of list.asArray()) add(item);
    const resources = leaf.get(N("Resources"));
    add(resources);
    const dict = ctx.lookup(resources);
    if (dict instanceof PDFDict) for (const [, v] of dict.entries()) add(v);
  }
  return out;
}

/** pageLinks 로 모은 참조가 버리기 뒤에도 모두 풀리는지. 하나라도 없으면 unsafeResult */
export function assertPageLinksAlive(pdf: PDFDocument, links: readonly PDFRef[]): void {
  for (const ref of links) if (pdf.context.lookup(ref) === undefined) throw unsafeResult(`결과 쪽이 가리키는 객체가 버려짐(${ref.tag})`, "internal");
}
