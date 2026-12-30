// 일부만 걸친 XObject 그리기의 다시 쓰기(5단계 B2 과제 6b — 계획 D4·D7·D8·D9, 개정 1 I5·M13). 그리기마다:
// 칸 셈(그림은 그림 크기, 마스크는 마스크 자신의 크기 — I5) → 다시 쓴 결과 기억(결과 열쇠 + 역할 + 칸 열쇠 + 채움 갈래) → 없으면 표본(밀려났으면 다시 풀기)의
// 사본을 채워 Flate 로 압축하고 기억한다(채운 사본은 바로 놓는다 — M13) → 같은 (원래 객체, 결과 열쇠, 칸들)은 이 쓰기 안에서 객체 하나(최종 검토 I1 —
// 바이트가 같은 다른 객체는 사전(색 공간·/OC·/StructParent)이 달라 따로 쓴다. 압축 바이트 기억은 표본만 좌우하므로 결과 열쇠로 계속 나눠 쓴다) → 마스크 사본을 먼저 쓰고 그림 사본이
// 그것을 가리킨다 → 자원 사본의 /XObject 에 새 이름(RdI…)을 걸고 `Do` 의 이름 피연산자를 바꾸는 패치.
// 풀기·채우기가 실패하면(RangeError 포함) 그 그리기는 failed 로 돌려준다 — 부르는 쪽이 그리기를 통째로 지운다(원래 자료를 남기지 않는다, 약속 17).
// 인라인 그림 갈래(과제 6c — D11): 같은 자리 BI~EI 를 새 인라인(헤더 허용 목록 + /BPC 출력 깊이 + /F /AHx, 채운 표본의 16진)으로 바꾸는 패치(redact-inline.ts
// inlineRewrite). 새 객체·이름이 없고 다시 쓴 결과 기억도 쓰지 않는다(인라인은 16진 상한 안의 작은 그림). 실패하면 XObject 와 같이 failed.
import { PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { areaCells, cellsKey, type CellRect } from "../core/redact-image-cells.ts";
import { emptyRewrite, type RedactRewriteFacts } from "../core/redact-report.ts";
import { EngineError } from "./errors.ts";
import { tokenPatch } from "./line-keep-syntax.ts";
import { inlineRewrite } from "./redact-inline.ts";
import type { Patch } from "./line-patch.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { decodePart, PART_FILL, sourceKeys, type ImageResolve, type SourceKeys, type SourcePart } from "./redact-image-decode.ts";
import { packRewritten, rewriteSamples, writeRewrittenImage } from "./redact-image-rewrite.ts";
import type { RedactImageStore, RewrittenBytes, SampleCache } from "./redact-image-store.ts";
import { sourceKey, type DecodeBook } from "./redact-image-plan.ts";
import type { ImageRewrite } from "./redact-page.ts";

/**
 * 한 번의 쓰기(writeRedactions) 동안 함께 쓰는 것. keys = 풀기 걸음이 채운 출처 열쇠 → 열쇠·재료, book = 풀기 결과(셈의 손실·깊이·원래 바이트),
 * made = (원래 객체, 결과 열쇠, 칸들) → 이미 쓴 사본(같은 객체의 그리기끼리 쪽을 넘어 나눠 쓴다 — D9, 최종 검토 I1)
 */
export interface ImageWriteDeps {
  readonly store: RedactImageStore;
  readonly samples: SampleCache;
  readonly resolve: ImageResolve;
  readonly keys: Map<string, SourceKeys>;
  readonly book: DecodeBook;
  readonly made: Map<string, { readonly ref: PDFRef; readonly bytesAfter: number }>;
}
export interface ImageWriteResult {
  readonly patches: readonly Patch[];
  readonly facts: RedactRewriteFacts;
  readonly swaps: readonly { from: PDFRef; to: PDFRef }[];
  /** 사본을 만들지 못한 그리기(부르는 쪽이 통째로 지운다) */
  readonly failed: readonly ImageRewrite[];
  /** 그 실패 가운데 풀개 불러오기 실패가 있었다(M8) */
  readonly loaderFailed: boolean;
}

const FILL = PART_FILL;
const PREFIX = "RdI";

type Fail = { readonly fail: true; readonly loader: boolean };
const FAILED: Fail = { fail: true, loader: false };

/** 스트림 하나의 다시 쓴 바이트(세션 기억 → 표본 채우기). 풀지 못하면 Fail, 채우기의 RangeError 는 던진다 */
async function rewrittenBytes(ctx: PDFContext, part: SourcePart, cells: readonly CellRect[], result: string, deps: ImageWriteDeps): Promise<RewrittenBytes | Fail> {
  const key = `${result}|${part.role}|${cellsKey(cells)}|${FILL[part.role]}`;
  const memo = deps.store.rewritten(key);
  if (memo !== undefined) return memo;
  const d = await decodePart(deps.store, deps.samples, part);
  if (!d.ok) return { fail: true, loader: d.loader === true };
  const bytes = packRewritten(ctx, d.image, rewriteSamples(d.image, cells, FILL[part.role])); // 채운 사본은 이 줄을 벗어나면 놓인다(M13)
  deps.store.keep(key, bytes);
  return bytes;
}

/** 스트림 하나(그 자신의 크기)에서 그리기의 영역들이 덮는 칸(I5) */
const cellsOf = (r: ImageRewrite, p: SourcePart): CellRect[] => r.areas.flatMap((a) => {
  const c = areaCells(r.ctm, p.facts.width, p.facts.height, a);
  return c === null || c === "degenerate" ? [] : [c];
});

/**
 * 인라인 그리기 하나를 바꿀 BI~EI 바이트와 그 데이터 자리 길이(과제 6c·9). 풀지 못하거나 채우기·헤더 옮기기가 RangeError 면 Fail(16진 상한은 계획이 이미 갈랐다 —
 * 넘으면 방어로 Fail)
 */
async function inlineBytes(
  content: Uint8Array, r: ImageRewrite, header: readonly [number, number], keys: SourceKeys, deps: ImageWriteDeps,
): Promise<{ readonly bytes: Uint8Array; readonly dataLength: number } | Fail> {
  const part = keys.parts[0]!;
  const d = await decodePart(deps.store, deps.samples, part);
  if (!d.ok) return { fail: true, loader: d.loader === true };
  try {
    const out = inlineRewrite(content, { header }, d.image, rewriteSamples(d.image, cellsOf(r, part), FILL.image));
    return out === "too-large" ? FAILED : out;
  } catch (e) {
    if (e instanceof RangeError) return FAILED;
    throw e;
  }
}

/** 그리기 하나의 사본(마스크 사본 포함)을 쓰거나 이미 쓴 것을 준다 */
async function copyOf(ctx: PDFContext, r: ImageRewrite, keys: SourceKeys, deps: ImageWriteDeps): Promise<{ readonly ref: PDFRef; readonly bytesAfter: number } | Fail> {
  const cells = keys.parts.map((p) => cellsOf(r, p));
  // 원래 객체도 열쇠에 넣는다(최종 검토 I1): 결과 열쇠는 내용 주소라 바이트가 같은 다른 객체도 같다 — 사본 사전은 원본의 것이므로 같은 객체끼리만 나눠 쓴다
  const objectKey = [sourceKey(r.source), keys.result, ...cells.map(cellsKey)].join("|");
  const known = deps.made.get(objectKey);
  if (known !== undefined) return known;
  try {
    const bytes: RewrittenBytes[] = [];
    for (const [i, p] of keys.parts.entries()) {
      const b = await rewrittenBytes(ctx, p, cells[i]!, keys.result, deps);
      if ("fail" in b) return b;
      bytes.push(b);
    }
    const masks = { smask: null as PDFRef | null, mask: null as PDFRef | null };
    for (const [i, p] of keys.parts.entries()) if (p.role !== "image") masks[p.role] = writeRewrittenImage(ctx, p.resolved.dict, bytes[i]!, { smask: null, mask: null });
    const ref = writeRewrittenImage(ctx, keys.parts[0]!.resolved.dict, bytes[0]!, masks);
    const made = { ref, bytesAfter: bytes.reduce((n, b) => n + b.flate.length, 0) };
    deps.made.set(objectKey, made);
    return made;
  } catch (e) {
    if (e instanceof RangeError) return FAILED;
    throw e;
  }
}

/**
 * 자원 사본의 /XObject 사본에 겹치지 않는 이름(prefix + 번호 — 그림 RdI, 폼 사본 RdF)을 거는 함수(같은 객체는 같은 이름). 첫 이름을 걸 때 /XObject 를
 * 얕게 복제해 자원 사본에 건다(나눠 쓰는 /XObject 를 고치지 않는다). 폼 사본 쓰기(redact-form-write.ts — 과제 8b)도 쓴다
 */
export function xobjectNamer(ctx: PDFContext, resources: PDFDict, prefix = PREFIX): (ref: PDFRef) => string {
  let sub: PDFDict | null = null;
  const named = new Map<PDFRef, string>();
  return (ref) => {
    const known = named.get(ref);
    if (known !== undefined) return known;
    if (sub === null) {
      sub = lookupAs(ctx, resources.get(N("XObject")), PDFDict)?.clone(ctx) ?? ctx.obj({});
      resources.set(N("XObject"), sub);
    }
    let k = 0;
    while (sub.has(N(`${prefix}${k}`))) k++;
    sub.set(N(`${prefix}${k}`), ref);
    named.set(ref, `${prefix}${k}`);
    return `${prefix}${k}`;
  };
}

/**
 * 쪽(또는 폼)의 다시 쓸 그리기들을 쓴다. owner.resources 는 이미 그 쪽만의 자원 사본이어야 한다(나눠 쓰는 사전을 고치지 않는다 — 전체 설계 3.5).
 * owner.content 는 패치 자리의 내용(이름 앞뒤 띄어쓰기·인라인 헤더). 책에 없는·실패한 출처가 오면 internal(계획은 성공한 출처만 다시 쓴다)
 */
export async function writeImageRewrites(
  ctx: PDFContext,
  owner: { readonly resources: PDFDict; readonly content: Uint8Array },
  rewrites: readonly ImageRewrite[],
  deps: ImageWriteDeps,
): Promise<ImageWriteResult> {
  const nameOf = xobjectNamer(ctx, owner.resources);
  const patches: Patch[] = [], swaps: { from: PDFRef; to: PDFRef }[] = [], failed: ImageRewrite[] = [];
  let facts = emptyRewrite(), loaderFailed = false;
  for (const r of rewrites) {
    const outcome = deps.book.get(sourceKey(r.source));
    if (outcome === undefined || !outcome.ok) throw new EngineError("internal", `다시 쓸 수 없는 출처 ${sourceKey(r.source)}`);
    const keys = deps.keys.get(sourceKey(r.source)) ?? await sourceKeys(ctx, r.source, deps.resolve);
    const made = "fail" in keys ? FAILED : await drawOf(ctx, owner.content, r, keys, deps, nameOf);
    if ("fail" in made) {
      failed.push(r);
      loaderFailed ||= made.loader;
      continue;
    }
    patches.push(made.patch);
    if (made.swap !== null) swaps.push(made.swap);
    facts = {
      ...facts, images: facts.images + 1, lossy: facts.lossy + (outcome.lossy ? 1 : 0), depthChanged: facts.depthChanged + (outcome.depthChanged ? 1 : 0),
      bytesBefore: facts.bytesBefore + outcome.bytesBefore, bytesAfter: facts.bytesAfter + made.bytesAfter,
    };
  }
  return { patches, facts, swaps, failed, loaderFailed };
}

/**
 * 그리기 하나의 패치: 인라인이면 BI~EI 를 새 인라인 바이트로(bytesAfter = 새 데이터 자리 길이 — 원래 데이터 자리를 잰 bytesBefore 와 같은 자리, 헤더는 들지 않는다.
 * 새 객체가 없다 — 과제 9), XObject 면 사본을 쓰고 `Do` 이름을 새 이름으로(swap = 원래 → 사본).
 * BI 앞·EI 뒤는 원래도 낱말 경계라 바이트를 그대로 끼운다
 */
async function drawOf(ctx: PDFContext, content: Uint8Array, r: ImageRewrite, keys: SourceKeys, deps: ImageWriteDeps, nameOf: (ref: PDFRef) => string) {
  if (r.inline !== null) {
    const made = await inlineBytes(content, r, r.inline.header, keys, deps);
    if ("fail" in made) return made;
    return { patch: { start: r.inline.span[0], end: r.inline.span[1], bytes: made.bytes }, bytesAfter: made.dataLength, swap: null };
  }
  if (r.source.kind !== "xobject" || r.nameAt === null) throw new EngineError("internal", "이름 자리 없는 XObject 다시 쓰기");
  const made = await copyOf(ctx, r, keys, deps);
  if ("fail" in made) return made;
  return { patch: tokenPatch(content, r.nameAt[0], r.nameAt[1], `/${nameOf(made.ref)}`), bytesAfter: made.bytesAfter, swap: { from: r.source.ref, to: made.ref } };
}
