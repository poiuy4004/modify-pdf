// 가리기 그림의 풀기 걸음(5단계 B2 과제 6b — 계획 D3·D4·D8·D9, 개정 1 I5·M8, 6a 검토 M4). 모든 대상 쪽을 훑은 뒤(redact-write.ts) 영역이 일부만 걸친
// 원래 그림 출처마다: 사실 → 그림 열쇠·마스크 열쇠 → 결과 열쇠(D4) → 세션 기억에 있으면 그것, 없으면 그림과 마스크를 모두 풀어(하나라도 실패면 그 출처 실패)
// 결과를 기억하고 풀린 표본은 이 쓰기의 SampleCache 에 둔다. 계획(planPageRedaction — 동기)은 여기서 만든 책(DecodeBook)만 읽는다.
// 결과의 sampleBytes 는 그림과 마스크 표본의 합이다 — 채움에 드는 바이트라 사본 예산(D9)이 마스크도 센다(M4).
// 과제 6c: 인라인 그림의 재료(resolveInline — 쪽 내용의 헤더·데이터 자리), 인라인 16진 상한을 풀기 전에 가름(inlineTooLarge — 6a 검토 M3).
import { PDFArray, PDFDict, PDFName, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { areaCells } from "../core/redact-image-cells.ts";
import type { FillTarget } from "../core/redact-image-fill.ts";
import { REDACT_INLINE_HEX_MAX_BYTES } from "../core/redact-limits.ts";
import type { RedactWholeReason } from "../core/redact-report.ts";
import type { DecodeOutcome } from "./image-decode.ts";
import { imageFactsOf, type ImageFacts } from "./image-facts.ts";
import { parseInlineHeader } from "./redact-inline.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { copyDrops, samplesUnchanged } from "./redact-image-rewrite.ts";
import { combineKeys, contentKey, type ImageOutcome, type RedactImageStore, type SampleCache } from "./redact-image-store.ts";
import { probeKey, sourceKey, type DecodeBook, type DrawProbe, type ImageNeed, type ImageSource } from "./redact-image-plan.ts";

/** 풀 재료: 원래 스트림 날바이트, 사전, (인라인이면) 색 공간 자원, JBIG2Globals 바이트 */
export interface ResolvedImage { readonly raw: Uint8Array; readonly dict: PDFDict; readonly colorSpaces?: PDFDict; readonly globals: Uint8Array | null }
/** 출처 → 재료(찾지 못하면 null). 마스크 ref 도 { kind: "xobject", ref } 로 받는다 — XObject 판은 resolveRef */
export type ImageResolve = (s: ImageSource) => ResolvedImage | null;

/** 마스크 갈래와 채움(D8): 그림 = 어두운 값, /SMask = 불투명, 명시적 /Mask = 칠하지 않음 */
export type PartRole = "image" | "smask" | "mask";
/** 갈래마다 채움(D8) — 다시 쓰기(redact-image-write.ts)와 탐침이 함께 쓴다 */
export const PART_FILL: Readonly<Record<PartRole, FillTarget>> = { image: "dark", smask: "opaque", mask: "unpainted" };
/** 출처를 이루는 스트림 하나(그림·SMask·Mask)의 재료와 열쇠 */
export interface SourcePart { readonly role: PartRole; readonly resolved: ResolvedImage; readonly facts: ImageFacts; readonly key: string }
/** 출처의 결과 열쇠와 스트림들(parts[0] 이 그림) */
export interface SourceKeys { readonly result: string; readonly parts: readonly SourcePart[] }

/** DecodeParms(사전 또는 배열)의 첫 /JBIG2Globals 스트림 바이트 */
function globalsOf(ctx: PDFContext, dict: PDFDict): Uint8Array | null {
  const parms = ctx.lookup(dict.get(PDFName.of("DecodeParms")));
  const list = parms instanceof PDFArray ? parms.asArray().map((p) => ctx.lookup(p)) : [parms];
  for (const p of list) {
    const g = p instanceof PDFDict ? ctx.lookup(p.get(PDFName.of("JBIG2Globals"))) : undefined;
    if (g instanceof PDFStream) return g.getContents();
  }
  return null;
}

/** XObject 그림(또는 마스크) ref 의 재료. 스트림이 아니면 null. 그림 사전의 색 공간은 이름 자원으로 풀지 않는다(이름이면 사실이 unsupported) */
export function resolveRef(ctx: PDFContext, ref: PDFRef): ResolvedImage | null {
  const s = ctx.lookup(ref);
  return s instanceof PDFStream ? { raw: s.getContents(), dict: s.dict, globals: globalsOf(ctx, s.dict) } : null;
}

/**
 * 인라인 그림의 재료(과제 6c): 헤더 [header) 를 줄임말을 펼친 사전으로(parseInlineHeader — 읽지 못하면 null, 부르는 쪽이 unsupported 로),
 * 데이터 [data) 의 사본, 이름 색 공간을 풀 그 쪽의 /ColorSpace 자원. 인라인에는 JBIG2Globals 가 없다
 */
export function resolveInline(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined, header: readonly [number, number], data: readonly [number, number]): ResolvedImage | null {
  const dict = parseInlineHeader(ctx, content, header[0], header[1]);
  if (dict === null || !(0 <= data[0] && data[0] <= data[1] && data[1] <= content.length)) return null;
  const colorSpaces = lookupAs(ctx, resources?.get(PDFName.of("ColorSpace")), PDFDict);
  return { raw: content.slice(data[0], data[1]), dict, ...(colorSpaces === undefined ? {} : { colorSpaces }), globals: null };
}

/**
 * 인라인 그림의 풀린 표본(출력 깊이 — 16비트는 8, 행 끝 채움 포함)을 헤더 사실만으로 셈해 16진(바이트당 두 글자)이 상한을 넘는가(6a 검토 M3 — 풀기 예산을
 * 쓰기 전에 가른다). 인라인에 올 수 있는 풀기 길(일반 필터·DCT(늘 8비트)·CCITT 1비트)이 성공하면 낼 길이와 같다 — 계획의 셈(judgePartial)과 같은 값이라
 * 결과가 바뀌지 않는다. 성분 수를 모르면(0) 거짓(풀어서 계획이 가른다)
 */
export function inlineTooLarge(f: ImageFacts): boolean {
  if (f.comps < 1) return false;
  const outBpc = f.filters.at(-1) === "DCTDecode" || f.bpc === 16 ? 8 : f.bpc; // DCT 출력은 헤더 /BPC 와 상관없이 8비트(고침 1 M2)
  return Math.ceil((f.width * f.comps * outBpc) / 8) * f.height * 2 > REDACT_INLINE_HEX_MAX_BYTES;
}

const MASKS = [["smask", "SMask"], ["mask", "Mask"]] as const;

/**
 * 출처의 스트림들과 결과 열쇠 = SHA-256(그림 열쇠 ‖ SMask 열쇠 ‖ Mask 열쇠)(D4·I5). 재료를 찾지 못하거나 사실이 막으면 그 까닭.
 * 마스크가 ref 없는 직접 스트림이면 사본을 가리킬 수 없어 unsupported(writeRewrittenImage 가 사본 ref 를 요구한다)
 */
export async function sourceKeys(ctx: PDFContext, source: ImageSource, resolve: ImageResolve): Promise<SourceKeys | { readonly fail: RedactWholeReason }> {
  const image = resolve(source);
  if (image === null) return { fail: "unsupported" };
  const f = imageFactsOf(ctx, image.dict, image.colorSpaces);
  if (!f.ok) return { fail: f.reason };
  const parts: SourcePart[] = [{ role: "image", resolved: image, facts: f.facts, key: await contentKey(image.raw, f.facts, image.globals) }];
  for (const [role, name] of MASKS) {
    const ref = role === "smask" ? f.facts.smask : f.facts.mask;
    if (ref === null) {
      if (ctx.lookup(image.dict.get(PDFName.of(name))) instanceof PDFStream) return { fail: "unsupported" };
      continue;
    }
    const m = resolve({ kind: "xobject", ref });
    const mf = m === null ? null : imageFactsOf(ctx, m.dict, m.colorSpaces);
    if (m === null || mf === null) return { fail: "unsupported" };
    if (!mf.ok) return { fail: mf.reason };
    parts.push({ role, resolved: m, facts: mf.facts, key: await contentKey(m.raw, mf.facts, m.globals) });
  }
  const keyOf = (role: PartRole): string | null => parts.find((p) => p.role === role)?.key ?? null;
  return { result: await combineKeys(parts[0]!.key, keyOf("smask"), keyOf("mask")), parts };
}

/** 스트림 하나의 표본: 이 쓰기의 캐시에 있으면 그것, 없으면 풀어(세션 기억도 갱신) 캐시에 둔다 */
export async function decodePart(store: RedactImageStore, samples: SampleCache, p: SourcePart): Promise<DecodeOutcome> {
  const cached = samples.get(p.key);
  if (cached !== undefined) return { ok: true, image: cached };
  const out = await store.decode(p.key, p.facts, p.resolved.raw, p.resolved.globals);
  if (out.ok) samples.put(p.key, out.image);
  return out;
}

/**
 * 출처 하나의 결과(기억 → 풀기). 풀개 불러오기 실패는 기억하지 않고 loader 를 단다(M8). 인라인이 16진 상한을 넘으면 풀지 않고 too-large
 * (기억하지 않는다 — 같은 결과 열쇠의 XObject 는 상한이 없다)
 */
async function decodeOne(ctx: PDFContext, need: ImageNeed, resolve: ImageResolve, store: RedactImageStore, samples: SampleCache, keys: Map<string, SourceKeys> | undefined): Promise<ImageOutcome> {
  const source = need.source;
  const k = await sourceKeys(ctx, source, resolve);
  if ("fail" in k) return { ok: false, reason: k.fail };
  if (source.kind === "inline" && inlineTooLarge(k.parts[0]!.facts)) return { ok: false, reason: "too-large" };
  keys?.set(sourceKey(source), k);
  const memo = store.outcome(k.result);
  if (memo !== undefined) return memo.ok ? withProbes(memo, k, need.probes ?? [], store, samples) : memo;
  let lossy = false, depthChanged = false, bytesBefore = 0, sampleBytes = 0;
  for (const p of k.parts) {
    const d = await decodePart(store, samples, p);
    if (!d.ok) {
      if (d.loader === true) return { ok: false, reason: d.reason, loader: true };
      const failed: ImageOutcome = { ok: false, reason: d.reason };
      store.remember(k.result, failed);
      return failed;
    }
    lossy ||= d.image.lossy;
    depthChanged ||= d.image.depthChanged;
    bytesBefore += p.resolved.raw.length;
    sampleBytes += d.image.samples.length;
  }
  const outcome: ImageOutcome = { ok: true, lossy, depthChanged, bytesBefore, sampleBytes };
  store.remember(k.result, outcome);
  return withProbes(outcome, k, need.probes ?? [], store, samples);
}

/**
 * 탐침 하나: 그림과 모든 마스크(저마다 자기 크기의 칸 — I5)에서 칸 표본이 이미 채움 값인가(검토 I5). 칸이 없는 스트림은 바뀔 것이 없다.
 * 넓이 0 이면 거짓(통째로 지운다). 표본을 얻지 못하면 null(기억하지 않는다 — 거짓으로 본다)
 */
async function probeHolds(k: SourceKeys, p: DrawProbe, store: RedactImageStore, samples: SampleCache): Promise<boolean | null> {
  for (const part of k.parts) {
    const c = areaCells(p.ctm, part.facts.width, part.facts.height, p.rect);
    if (c === "degenerate") return false;
    if (c === null) continue;
    const d = await decodePart(store, samples, part);
    if (!d.ok) return null;
    if (!samplesUnchanged(d.image, [c], PART_FILL[part.role])) return false;
  }
  return true;
}

/**
 * 건너뛰기를 판정할 수 있는 출처인가(과제 12 앞 고침 2 — 재검토 N1·N2): 책이 원래 표본을 그대로 담고(모든 부분이 무손실·깊이 그대로 — 16비트는 위 바이트로
 * 줄어 아래 바이트를 견줄 수 없고, 손실 형식은 풀린 값이 저장 값이 아니다. 크기는 풀기가 사전과 같음을 이미 확인한다 — image-decode.ts checkSize·plain)
 * 다시 쓰기 사본이 버릴 열쇠가 어느 부분 사전에도 없고 마스크의 마스크도 없을 때만(N7). 그러면 칸 표본 = 저장된 표본을 온 정밀도로 채움 값과 견주게 된다
 */
const probeable = (o: ImageOutcome & { ok: true }, k: SourceKeys): boolean =>
  !o.lossy && !o.depthChanged && !k.parts.some((p) => copyDrops(p.resolved.dict) || maskOfMask(p));

/**
 * 마스크 부분(smask·mask)의 사전 자신이 /SMask·/Mask 스트림(마스크의 마스크)을 가지는가(재검토 2 N7 — 최종 고침). 마스크 사본은 마스크 없이 쓰므로
 * (redact-image-write.ts copyOf — checkMasks 가 던져 통째로 지운다) 그것을 옮기지 못한다. 건너뛰면 원래 마스크와 함께 남으니 건너뛰지 않는다
 */
function maskOfMask(p: SourcePart): boolean {
  if (p.role === "image") return false;
  const d = p.resolved.dict;
  return ["SMask", "Mask"].some((k) => d.context.lookup(d.get(PDFName.of(k))) instanceof PDFStream);
}

/** 성공한 결과에 이 쓰기의 탐침 결과(unchanged — 칸 표본이 이미 채움 값인 probeKey)를 단다. 세션 기억(결과 열쇠|probeKey)을 먼저 본다 */
async function withProbes(o: ImageOutcome & { ok: true }, k: SourceKeys, probes: readonly DrawProbe[], store: RedactImageStore, samples: SampleCache): Promise<ImageOutcome> {
  if (probes.length === 0 || !probeable(o, k)) return o;
  const unchanged = new Set<string>();
  for (const p of probes) {
    const key = probeKey(p.ctm, p.rect), memoKey = `${k.result}|${key}`;
    let held = store.heldOf(memoKey) ?? null;
    if (held === null) {
      held = await probeHolds(k, p, store, samples);
      if (held !== null) store.rememberHeld(memoKey, held);
    }
    if (held === true) unchanged.add(key);
  }
  return { ...o, unchanged };
}

/**
 * 필요한 출처들을 차례로 풀어 책을 만든다(출처 열쇠마다 한 번). 출처 하나 끝날 때 step()(부르는 쪽이 진행을 올리고 양보한다 — 그만두면 던진다, D23).
 * keys 를 주면 출처 열쇠 → 열쇠·재료를 채운다(쓰기 걸음이 날바이트를 다시 해시하지 않게)
 */
export async function decodeNeeds(
  ctx: PDFContext,
  needs: readonly ImageNeed[],
  resolve: ImageResolve,
  store: RedactImageStore,
  samples: SampleCache,
  step: () => Promise<void>,
  keys?: Map<string, SourceKeys>,
): Promise<DecodeBook> {
  const book = new Map<string, ImageOutcome>();
  for (const need of needs) {
    const key = sourceKey(need.source);
    if (!book.has(key)) book.set(key, await decodeOne(ctx, need, resolve, store, samples, keys));
    await step();
  }
  return book;
}
