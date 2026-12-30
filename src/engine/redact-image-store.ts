// 가리기 그림의 세션 기억(5단계 B2 과제 5 — 계획 D4). 세션 Held 에 하나, 문서를 닫거나 새로 열면 비운다.
// ① 결과 기억: 결과 열쇠 → ImageOutcome(데이터 실패도 기억해 같은 세션 안에서 셈이 흔들리지 않게 — 풀개 불러오기 실패는 기억하지 않는다, 개정 1 M8).
// ② 다시 쓴 결과 기억: 열쇠(결과 열쇠 + 칸 열쇠 + 채움 갈래 — 부르는 쪽이 잇는다) → 압축된 바이트·출력 사전 값(바이트 상한 LRU).
// 풀린 표본은 세션에 두지 않는다 — 한 번의 쓰기 안에서만 SampleCache 에 둔다(개정 1 M13).
import { PDFArray, PDFDict, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { EngineError } from "./errors.ts";
import { decodeImage } from "./image-decode.ts";
import type { DecodedImage, DecodeOutcome } from "./image-decode.ts";
import type { DecoderEnv } from "./image-codecs.ts";
import type { ImageFacts } from "./image-facts.ts";
import type { RedactWholeReason } from "../core/redact-report.ts";
import { REDACT_DECODE_MEMO_ENTRIES, REDACT_HELD_MEMO_ENTRIES, REDACT_REWRITE_CACHE_BYTES } from "../core/redact-limits.ts";

/**
 * 그림 하나의 풀기 결과(셈에 쓰는 것만). bytesBefore = 원래 스트림 날바이트 길이, sampleBytes = 풀린 표본 바이트(출력 깊이, 행 끝 채움 포함 —
 * 채움에 드는 바이트. 계획이 사본 예산(D9)과 인라인 16진 상한(D11)을 풀기 결과만으로 정한다 — 5단계 B2 과제 6a)
 */
export type ImageOutcome =
  | {
    readonly ok: true; readonly lossy: boolean; readonly depthChanged: boolean; readonly bytesBefore: number; readonly sampleBytes: number;
    /** 이 쓰기의 탐침 가운데 그림과 모든 마스크의 칸 표본이 이미 채움 값인 것(probeKey — 검토 I5). 세션 기억에는 두지 않는다(탐침은 쓰기마다 다르다) */
    readonly unchanged?: ReadonlySet<string>;
  }
  | { readonly ok: false; readonly reason: RedactWholeReason; readonly loader?: true }; // loader: 풀개 불러오기 실패(기억하지 않음 — 쪽 보고의 loaderFailed, 과제 6b)

/** 다시 쓴 그림의 압축 바이트(FlateDecode)와 출력 사전 값. colorSpaceNeeded = 원래 사전에 색 공간이 없어 적어야 할 때(색 공간 없는 JPX)만 */
export interface RewrittenBytes {
  readonly flate: Uint8Array;
  readonly bpc: 1 | 2 | 4 | 8;
  readonly comps: number;
  readonly colorSpaceNeeded: "DeviceGray" | "DeviceRGB" | "DeviceCMYK" | null;
}

export class RedactImageStore {
  /** null = 이 세션에 풀개 환경이 없음(시험 세션) — 풀기가 필요해지면 internal(개정 1 보충 N5) */
  readonly env: DecoderEnv | null;
  private readonly outcomes = new Map<string, ImageOutcome>();
  private readonly memoLimit: number;
  private readonly rewrites: LruBytes<RewrittenBytes>;
  private readonly held = new Map<string, boolean>();

  /** rewriteBytes·memoEntries 는 시험이 상한을 줄이려고 넘긴다(기본은 redact-limits.ts 의 값) */
  constructor(env: DecoderEnv | null, rewriteBytes = REDACT_REWRITE_CACHE_BYTES, memoEntries = REDACT_DECODE_MEMO_ENTRIES) {
    this.env = env;
    this.memoLimit = memoEntries;
    this.rewrites = new LruBytes(rewriteBytes, (r) => r.flate.byteLength);
  }

  outcome(key: string): ImageOutcome | undefined {
    return this.outcomes.get(key);
  }

  /** 항목 상한을 넘으면 오래 넣은 것부터 버린다 */
  remember(key: string, o: ImageOutcome): void {
    this.outcomes.delete(key);
    this.outcomes.set(key, o);
    while (this.outcomes.size > this.memoLimit) this.outcomes.delete(this.outcomes.keys().next().value as string);
  }

  /** 탐침 기억(결과 열쇠|probeKey → 칸 표본이 이미 채움 값인가 — 검토 I5) */
  heldOf(key: string): boolean | undefined {
    return this.held.get(key);
  }

  /** 항목 상한(REDACT_HELD_MEMO_ENTRIES)을 넘으면 오래 넣은 것부터 버린다 */
  rememberHeld(key: string, v: boolean): void {
    this.held.delete(key);
    this.held.set(key, v);
    while (this.held.size > REDACT_HELD_MEMO_ENTRIES) this.held.delete(this.held.keys().next().value as string);
  }

  rewritten(key: string): RewrittenBytes | undefined {
    return this.rewrites.get(key);
  }

  /** 바이트 상한 LRU — 하나가 상한보다 크면 넣지 않는다 */
  keep(key: string, r: RewrittenBytes): void {
    this.rewrites.put(key, r);
  }

  /**
   * 그림 하나를 풀고 결과를 key 로 기억한다(기억이 있어도 다시 푼다 — 표본이 필요한 쪽이 부른다). 풀개 불러오기 실패는 그대로 돌려주되
   * 기억하지 않는다(다음 요청에서 다시 불러온다). 풀개 환경이 없는 세션이면 EngineError internal — 조용히 통째로 지우지 않는다
   */
  async decode(key: string, facts: ImageFacts, raw: Uint8Array, globals: Uint8Array | null): Promise<DecodeOutcome> {
    if (this.env === null) throw new EngineError("internal", "그림 풀개 환경이 없습니다");
    const out = refuseRewrite(await decodeImage(this.env, facts, raw, globals));
    if (out.ok) {
      const { lossy, depthChanged, samples } = out.image;
      this.remember(key, { ok: true, lossy, depthChanged, bytesBefore: raw.length, sampleBytes: samples.length });
    } else if (out.loader !== true) this.remember(key, { ok: false, reason: out.reason });
    return out;
  }

  clear(): void {
    this.outcomes.clear();
    this.rewrites.clear();
    this.held.clear();
  }
}

/** 기본 Decode(성분마다 [0, 1])인가 */
const plainDecode = (d: readonly number[]): boolean => d.every((v, i) => v === i % 2);

/**
 * 풀기는 되었지만 다시 쓰면 영역 밖이 달라지는 그림을 unsupported 로 돌린다(가리기 정책 — 일반 부품 image-decode 에 두지 않는다).
 * - 깊이가 바뀌었는데 색 키 /Mask 배열이 있다(고침 1 I5): 색 키 범위는 원래 깊이의 날값이라 8비트 표본에 대면 가려지는 화소가 바뀐다. 줄여 옮기면 경계가 어긋날 수 있다
 * - 8비트가 아닌 JPX 에 기본이 아닌 /Decode(고침 1 M4): 설치본 PDFImage 는 JPX 의 /Decode 를 코드스트림 깊이의 최댓값으로 셈하는데 사본은 8비트다
 */
function refuseRewrite(out: DecodeOutcome): DecodeOutcome {
  if (!out.ok || !out.image.depthChanged) return out;
  const f = out.image.facts;
  if (f.colorKeyMask) return { ok: false, reason: "unsupported", detail: "깊이가 바뀌는 그림의 색 키 /Mask 배열" };
  if (f.filters.at(-1) === "JPXDecode" && !plainDecode(f.decode)) return { ok: false, reason: "unsupported", detail: "8비트가 아닌 JPX 의 /Decode" };
  return out;
}

/** 한 번의 쓰기 안에서 풀린 표본을 드는 캐시(바이트 상한 LRU — 밀려나면 다시 풀며 결과가 같다). 하나가 상한보다 크면 넣지 않는다 */
export class SampleCache {
  private readonly lru: LruBytes<DecodedImage>;
  constructor(limit: number) {
    this.lru = new LruBytes(limit, (d) => d.samples.byteLength);
  }
  get(key: string): DecodedImage | undefined {
    return this.lru.get(key);
  }
  put(key: string, d: DecodedImage): void {
    this.lru.put(key, d);
  }
}

/** 값마다 크기를 재는 바이트 상한 LRU(Map 의 넣은 차례 = 쓴 차례). 하나가 상한보다 크면 넣지 않는다(같은 열쇠의 옛 값은 놓는다) */
class LruBytes<V> {
  private readonly entries = new Map<string, V>();
  private total = 0;
  private readonly limit: number;
  private readonly sizeOf: (v: V) => number;
  constructor(limit: number, sizeOf: (v: V) => number) {
    this.limit = limit;
    this.sizeOf = sizeOf;
  }

  get(key: string): V | undefined {
    const v = this.entries.get(key);
    if (v === undefined) return undefined;
    this.entries.delete(key);
    this.entries.set(key, v); // 최근에 쓴 차례로
    return v;
  }

  put(key: string, v: V): void {
    this.remove(key);
    if (this.sizeOf(v) > this.limit) return;
    this.entries.set(key, v);
    this.total += this.sizeOf(v);
    while (this.total > this.limit) this.remove(this.entries.keys().next().value as string);
  }

  clear(): void {
    this.entries.clear();
    this.total = 0;
  }

  private remove(key: string): void {
    const old = this.entries.get(key);
    if (old === undefined) return;
    this.entries.delete(key);
    this.total -= this.sizeOf(old);
  }
}

const hex = (b: ArrayBuffer): string => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
let unkeyed = 0;

/**
 * 조각들의 SHA-256(16진). 조각마다 8바이트 길이(큰 끝)를 앞에 붙여 이으므로 경계가 하나로 정해진다(고침 1 M2).
 * 보안 문맥이 아니어서 crypto.subtle 이 없으면 매번 다른 열쇠(기억이 맞지 않을 뿐 결과는 같다 — 틀린 기억보다 낫다)
 */
async function digest(parts: readonly Uint8Array[]): Promise<string> {
  if (globalThis.crypto?.subtle === undefined) return unkeyedKey();
  const all = new Uint8Array(parts.reduce((n, p) => n + 8 + p.length, 0));
  const view = new DataView(all.buffer);
  let at = 0;
  for (const p of parts) {
    view.setBigUint64(at, BigInt(p.length));
    all.set(p, at + 8);
    at += 8 + p.length;
  }
  return hex(await crypto.subtle.digest("SHA-256", all));
}

/** 기억에 넣지 않을 열쇠(부를 때마다 다르다) */
const unkeyedKey = (): string => `unkeyed:${++unkeyed}`;

/** 열쇠 요약의 DecodeParms 를 풀어 깊게 옮길 때의 깊이 상한 */
const PARMS_DEPTH = 8;
class Unkeyable extends Error {}

/**
 * DecodeParms 값을 참조를 풀어 JSON 으로 옮길 꼴로(고침 1 I2 — 풀기는 참조를 따라가므로 열쇠도 값으로 셈한다. 참조 번호는 원본마다 뜻이 다르다).
 * 사전 열쇠는 정렬한다. 참조 고리·깊이 상한·스트림(JBIG2Globals 는 바이트를 따로 넣으므로 자리 표시만)은 Unkeyable
 */
function parmValue(ctx: PDFContext, v: PDFObject | undefined, depth: number, seen: ReadonlySet<PDFRef>, key = ""): unknown {
  if (depth > PARMS_DEPTH) throw new Unkeyable();
  if (v instanceof PDFRef) {
    if (seen.has(v)) throw new Unkeyable();
    return parmValue(ctx, ctx.lookup(v), depth + 1, new Set([...seen, v]), key);
  }
  if (v instanceof PDFStream) {
    if (key === "JBIG2Globals") return "#globals";
    throw new Unkeyable();
  }
  if (v instanceof PDFDict) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of [...v.entries()].sort(([a], [b]) => (a.toString() < b.toString() ? -1 : 1))) out[k.toString()] = parmValue(ctx, x, depth + 1, seen, k.decodeText());
    return out;
  }
  if (v instanceof PDFArray) return v.asArray().map((x) => parmValue(ctx, x, depth + 1, seen));
  return v === undefined ? null : `${v.constructor.name}:${v.toString()}`;
}

/**
 * 그림 열쇠 = SHA-256(풀기 매개 요약 ‖ 날바이트 ‖ JBIG2Globals 바이트)(D4 — 요약을 맨 앞에, 조각마다 길이를 앞에). 요약: Filter·DecodeParms(참조를 푼 값)·
 * W·H·BPC·색 공간 요약(갈래·성분 수·hival·색 공간 유무)·Decode·ImageMask·SMaskInData·색 키 /Mask 유무. DecodeParms 를 값으로 옮기지 못하면 기억하지 않는 열쇠
 */
export function contentKey(raw: Uint8Array, facts: ImageFacts, globals: Uint8Array | null): Promise<string> {
  let parms: unknown;
  try {
    parms = facts.parms.map((p) => (p === undefined ? null : parmValue(p.context, p, 0, new Set())));
  } catch (e) {
    if (e instanceof Unkeyable) return Promise.resolve(unkeyedKey());
    throw e;
  }
  const summary = JSON.stringify({
    f: facts.filters, p: parms, w: facts.width, h: facts.height, bpc: facts.bpc, cs: [facts.family, facts.comps, facts.hival, facts.hasColorSpace],
    d: facts.decode, im: facts.family === "stencil", s: facts.smaskInData, ck: facts.colorKeyMask, g: globals !== null,
  });
  return digest([new TextEncoder().encode(summary), raw, globals ?? new Uint8Array(0)]);
}

/** 결과 열쇠 = SHA-256(그림 열쇠 ‖ SMask 열쇠 ‖ Mask 열쇠) — 없는 마스크는 빈 조각(개정 1 I5). 조각 하나라도 기억하지 않는 열쇠면 결과도 그렇다 */
export function combineKeys(image: string, smask: string | null, mask: string | null): Promise<string> {
  if ([image, smask, mask].some((k) => k?.startsWith("unkeyed:"))) return Promise.resolve(unkeyedKey());
  const enc = new TextEncoder();
  return digest([enc.encode(image), enc.encode(smask ?? ""), enc.encode(mask ?? "")]);
}
