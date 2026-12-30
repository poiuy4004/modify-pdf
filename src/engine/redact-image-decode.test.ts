// 가리기 그림의 풀기 걸음(5단계 B2 과제 6b — 계획 D3·D4·D9, 6a 검토 M4): 출처마다 그림과 마스크를 풀어 결과를 책·세션 기억·표본 캐시에 둔다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFStream } from "@cantoo/pdf-lib";
import { REDACT_DECODE_RUN_BYTES, REDACT_INLINE_HEX_MAX_BYTES } from "../core/redact-limits.ts";
import { imageFactsOf } from "./image-facts.ts";
import { decodeNeeds, inlineTooLarge, resolveRef } from "./redact-image-decode.ts";
import { RedactImageStore, SampleCache } from "./redact-image-store.ts";
import { sourceKey } from "./redact-image-plan.ts";
import { NODE_DECODER_ENV } from "./test-support/decoder-env.ts";
import { GRAY8, addFlateImage, addImage } from "./test-support/redact-image-docs.ts";

const GRAY = { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray" } as const;

test("(M4) 결과의 표본 바이트(사본 예산)에 /SMask 표본이 들고, 원래 바이트는 그림과 마스크 날바이트 합. 출처마다 step 한 번", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const smask = addFlateImage(ctx, new Uint8Array(256).fill(9), { Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray" });
  const im = addFlateImage(ctx, GRAY8, { ...GRAY, SMask: smask });
  const bad = addImage(ctx, Uint8Array.of(1, 2, 3), { ...GRAY, Filter: "FlateDecode" });
  const store = new RedactImageStore(NODE_DECODER_ENV);
  let steps = 0;
  const needs = [{ source: { kind: "xobject" as const, ref: im } }, { source: { kind: "xobject" as const, ref: bad } }];
  const book = await decodeNeeds(ctx, needs, (s) => (s.kind === "xobject" ? resolveRef(ctx, s.ref) : null), store, new SampleCache(REDACT_DECODE_RUN_BYTES), async () => void steps++);
  const raw = (r: typeof im) => ctx.lookup(r, PDFStream).getContents().length;
  assert.deepEqual(book.get(sourceKey(needs[0]!.source)), { ok: true, lossy: false, depthChanged: false, bytesBefore: raw(im) + raw(smask), sampleBytes: 64 + 256 });
  assert.deepEqual(book.get(sourceKey(needs[1]!.source)), { ok: false, reason: "decode-failed" });
  assert.equal(steps, 2);
});

test("SMask 를 풀지 못하면 그 출처는 실패(decode-failed), 마스크가 직접 스트림이면 unsupported", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const badMask = addImage(ctx, Uint8Array.of(7, 7), { ...GRAY, Filter: "FlateDecode" });
  const im = addFlateImage(ctx, GRAY8, { ...GRAY, SMask: badMask });
  const direct = addFlateImage(ctx, GRAY8, { ...GRAY });
  ctx.lookup(direct, PDFStream).dict.set(PDFName.of("SMask"), ctx.flateStream(new Uint8Array(64), { ...GRAY }));
  const store = new RedactImageStore(NODE_DECODER_ENV);
  const needs = [im, direct].map((ref) => ({ source: { kind: "xobject" as const, ref } }));
  const book = await decodeNeeds(ctx, needs, (s) => (s.kind === "xobject" ? resolveRef(ctx, s.ref) : null), store, new SampleCache(1 << 20), async () => {});
  assert.deepEqual(needs.map((n) => book.get(sourceKey(n.source))), [{ ok: false, reason: "decode-failed" }, { ok: false, reason: "unsupported" }]);
});

test("(6a M3) 인라인 그림은 헤더의 W·H·BPC·성분으로 16진 상한을 풀기 전에 가른다 — 넘으면 풀개를 부르지 않고 too-large", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  let decodes = 0;
  class Counting extends RedactImageStore {
    override decode(...args: Parameters<RedactImageStore["decode"]>) {
      decodes++;
      return super.decode(...args);
    }
  }
  const store = new Counting(NODE_DECODER_ENV);
  // 600×600 8비트 회색 = 360,000 표본 바이트 → 16진 720,000 글자 > REDACT_INLINE_HEX_MAX_BYTES. 데이터는 짧다(풀었다면 decode-failed)
  const big = { raw: Uint8Array.of(1, 2, 3), dict: ctx.obj({ Width: 600, Height: 600, BitsPerComponent: 8, ColorSpace: "DeviceGray" }), globals: null };
  const small = { raw: GRAY8, dict: ctx.obj({ Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray" }), globals: null };
  const needs = [{ source: { kind: "inline" as const, target: 0, call: 0, start: 5 } }, { source: { kind: "inline" as const, target: 1, call: 0, start: 5 } }];
  const book = await decodeNeeds(ctx, needs, (s) => (s.kind === "inline" ? (s.target === 0 ? big : small) : null), store, new SampleCache(1 << 20), async () => {});
  assert.deepEqual(book.get(sourceKey(needs[0]!.source)), { ok: false, reason: "too-large" });
  assert.deepEqual(book.get(sourceKey(needs[1]!.source)), { ok: true, lossy: false, depthChanged: false, bytesBefore: 64, sampleBytes: 64 });
  assert.equal(decodes, 1, "큰 인라인은 풀지 않는다");
});

test("(6c 고침 1 M2) DCT 인라인의 사전 셈은 헤더 /BPC 와 상관없이 출력 깊이 8 — 풀었을 때의 표본 바이트(계획의 셈)와 같은 판정", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  // 400×400 회색: 8비트면 160,000 바이트(16진 320,000 > 상한), 헤더를 속인 1비트로 셈하면 20,000 바이트(상한 안)
  for (const bpc of [1, 8]) {
    const f = imageFactsOf(ctx, ctx.obj({ Width: 400, Height: 400, BitsPerComponent: bpc, ColorSpace: "DeviceGray", Filter: "DCTDecode" }) as PDFDict);
    assert.ok(f.ok);
    const planBytes = 400 * 400; // DCT 풀기의 출력(8비트 1성분) — judgePartial 이 sampleBytes 로 보는 값
    assert.equal(inlineTooLarge(f.facts), planBytes * 2 > REDACT_INLINE_HEX_MAX_BYTES, `BPC ${bpc}`);
  }
});
