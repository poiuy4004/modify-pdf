// 가리기 그림 세션 기억(5단계 B2 과제 5 — 계획 D4) 시험.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFContext, PDFName } from "@cantoo/pdf-lib";
import { loadCodecs, setCodecImporterForTest } from "./image-codecs.ts";
import type { DecoderEnv } from "./image-codecs.ts";
import type { DecodedImage } from "./image-decode.ts";
import { imageFactsOf } from "./image-facts.ts";
import type { ImageFacts } from "./image-facts.ts";
import { RedactImageStore, SampleCache, combineKeys, contentKey } from "./redact-image-store.ts";
import type { RewrittenBytes } from "./redact-image-store.ts";
import { isEngineError } from "./errors.ts";
import { createSession } from "./session.ts";
import type { EngineRequest } from "./protocol.ts";
import { NODE_DECODER_ENV } from "./test-support/decoder-env.ts";
import { GRAY_JPEG_16PX, JPX_GRAY_16PX } from "./test-support/image-codec-fixtures.ts";

function facts(extra: Record<string, unknown> = {}): ImageFacts {
  const ctx = PDFContext.create();
  const f = imageFactsOf(ctx, ctx.obj({ Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: "DeviceGray", ...extra }));
  assert.ok(f.ok);
  return f.facts;
}
const bytes = (n: number): RewrittenBytes => ({ flate: new Uint8Array(n), bpc: 8, comps: 1, colorSpaceNeeded: null });

test("같은 날바이트라도 /Decode 가 다르면 다른 열쇠, 같으면 같은 열쇠", async () => {
  const raw = new Uint8Array([1, 2, 3, 4]);
  const a = await contentKey(raw, facts(), null);
  assert.equal(await contentKey(raw.slice(), facts(), null), a);
  assert.notEqual(await contentKey(raw, facts({ Decode: [1, 0] }), null), a);
  assert.notEqual(await contentKey(raw, facts(), new Uint8Array([9])), a, "JBIG2Globals 바이트도 열쇠에 든다");
  assert.notEqual(await contentKey(new Uint8Array([1, 2, 3, 5]), facts(), null), a);
  // 결과 열쇠 = 그림 열쇠 ‖ SMask 열쇠 ‖ Mask 열쇠(빈 자리를 가린다)
  assert.notEqual(await combineKeys(a, a, null), await combineKeys(a, null, a));
  assert.equal(await combineKeys(a, null, null), await combineKeys(a, null, null));
});

test("keep 은 바이트 상한 LRU — 넘기면 가장 오래 안 쓴 것부터 버리고, 상한보다 큰 것은 넣지 않는다", () => {
  const store = new RedactImageStore(null, 100);
  store.keep("a", bytes(40));
  store.keep("b", bytes(40));
  assert.ok(store.rewritten("a")); // a 를 최근에 씀
  store.keep("c", bytes(40));
  assert.equal(store.rewritten("b"), undefined, "가장 오래 안 쓴 b 를 버린다");
  assert.ok(store.rewritten("a"));
  assert.ok(store.rewritten("c"));
  store.keep("big", bytes(101));
  assert.equal(store.rewritten("big"), undefined);
  assert.ok(store.rewritten("a"), "큰 것은 넣지 않으므로 다른 것을 밀어내지도 않는다");
});

test("remember 는 실패 결과도 담고, 항목 상한을 넘으면 오래된 것부터 버리며, clear 가 비운다", () => {
  const store = new RedactImageStore(null, 100, 2);
  store.remember("x", { ok: false, reason: "decode-failed" });
  store.remember("y", { ok: true, lossy: false, depthChanged: false, bytesBefore: 4, sampleBytes: 4 });
  assert.deepEqual(store.outcome("x"), { ok: false, reason: "decode-failed" });
  store.remember("z", { ok: false, reason: "unsupported" });
  assert.equal(store.outcome("x"), undefined);
  store.keep("r", bytes(1));
  store.clear();
  assert.equal(store.outcome("y"), undefined);
  assert.equal(store.outcome("z"), undefined);
  assert.equal(store.rewritten("r"), undefined);
});

test("SampleCache: 바이트 상한 LRU", () => {
  const img = (n: number): DecodedImage => ({ facts: facts(), outBpc: 8, comps: 1, samples: new Uint8Array(n), lossy: false, depthChanged: false });
  const c = new SampleCache(10);
  c.put("a", img(6));
  c.put("b", img(4));
  assert.ok(c.get("a"));
  c.put("c", img(4));
  assert.equal(c.get("b"), undefined);
  assert.ok(c.get("a"));
  c.put("huge", img(11));
  assert.equal(c.get("huge"), undefined);
});

test("세션의 close(clear)가 그림 기억을 비운다", async () => {
  const store = new RedactImageStore(NODE_DECODER_ENV);
  const s = createSession({ redactImages: store });
  store.remember("k", { ok: false, reason: "too-large" });
  store.keep("k", bytes(3));
  await s.handle({ id: 1, type: "close" } as EngineRequest);
  assert.equal(store.outcome("k"), undefined);
  assert.equal(store.rewritten("k"), undefined);
});

test("풀개 환경이 없는 기억에서 풀기가 필요해지면 internal(조용히 통째로 지우지 않는다)", async () => {
  const store = new RedactImageStore(null);
  await assert.rejects(store.decode("k", facts(), new Uint8Array(4), null), (e: unknown) => isEngineError(e) && e.code === "internal");
});

test("풀개 불러오기 실패: 그 요청은 decode-failed 지만 기억하지 않고, 다음 요청에서 다시 불러와 푼다(불러오기를 되돌리기 전에 — 앱의 다시 시도 길)", async () => {
  const ctx = PDFContext.create();
  const f = imageFactsOf(ctx, ctx.obj({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "DCTDecode" }));
  assert.ok(f.ok);
  const store = new RedactImageStore(NODE_DECODER_ENV);
  let calls = 0;
  // 처음 한 번만 실패하고 그다음은 설치본 — 되돌리기 전에 두 번째 풀기를 부르므로 loadCodecs 의 실패 뒤 다시 시도 길을 지킨다
  setCodecImporterForTest(() => (calls++ === 0 ? Promise.reject(new Error("모듈 없음")) : import("pdfjs-dist/image_decoders/pdf.image_decoders.mjs")));
  try {
    const first = await store.decode("j", f.facts, GRAY_JPEG_16PX, null);
    assert.equal(first.ok, false);
    assert.equal(!first.ok && first.reason, "decode-failed");
    assert.equal(!first.ok && first.loader, true);
    assert.equal(store.outcome("j"), undefined, "불러오기 실패는 기억하지 않는다");
    const second = await store.decode("j", f.facts, GRAY_JPEG_16PX, null);
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(calls, 2);
  } finally {
    setCodecImporterForTest(null);
  }
  assert.deepEqual(store.outcome("j"), { ok: true, lossy: true, depthChanged: false, bytesBefore: GRAY_JPEG_16PX.length, sampleBytes: 16 * 16 });
});

test("고침 1 I1: wasm·대체 JS 초기화 실패(OpenJPEG failed to initialize)도 불러오기 실패 — 기억하지 않고, 다음 요청에서 다시 불러와 푼다", async () => {
  const ctx = PDFContext.create();
  const f = imageFactsOf(ctx, ctx.obj({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }));
  assert.ok(f.ok);
  const bad: DecoderEnv = { wasmUrl: new URL("./no-such-wasm-folder/", import.meta.url).href, useWasm: false };
  setCodecImporterForTest(null); // 다음 loadCodecs 가 bad 로 setOptions 를 부르게
  (await loadCodecs(bad)).JpxImage.cleanup(); // 이 과정에서 앞서 불러 둔 풀개가 있으면 놓는다
  try {
    const store = new RedactImageStore(bad);
    const first = await store.decode("x", f.facts, JPX_GRAY_16PX, null);
    assert.equal(first.ok, false);
    assert.equal(!first.ok && first.loader, true, JSON.stringify(first));
    assert.equal(store.outcome("x"), undefined);
  } finally {
    setCodecImporterForTest(null); // 옵션을 바른 환경으로 되돌린다(전역) — 풀개 모듈은 놓지 않는다: 다시 불러오기는 decode 가 스스로 해야 한다
  }
  const good = new RedactImageStore(NODE_DECODER_ENV);
  const second = await good.decode("x", f.facts, JPX_GRAY_16PX, null);
  assert.equal(second.ok, true, JSON.stringify(second));
});

test("과제 5 재검토 N1: 초기화 실패 문구를 담기만 하고 같지 않은 풀개 오류는 불러오기 실패가 아니다(데이터 실패로 기억한다)", async () => {
  const ctx = PDFContext.create();
  const f = imageFactsOf(ctx, ctx.obj({ Width: 16, Height: 16, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "JPXDecode" }));
  assert.ok(f.ok);
  const real = (await import("pdfjs-dist/image_decoders/pdf.image_decoders.mjs")) as unknown as { JpxImage: { parseImageProperties(b: Uint8Array): unknown } };
  const crafted = (): never => {
    const e = new Error("OpenJPEG failed to initialize — 꾸민 데이터 오류");
    e.name = "JpxError";
    throw e;
  };
  const fake = {
    ...real,
    JpxImage: {
      instance: { decode: async () => crafted() },
      setOptions() {},
      cleanup() {},
      parseImageProperties: (b: Uint8Array) => real.JpxImage.parseImageProperties(b),
    },
  };
  setCodecImporterForTest(() => Promise.resolve(fake));
  try {
    const store = new RedactImageStore(NODE_DECODER_ENV);
    const out = await store.decode("c", f.facts, JPX_GRAY_16PX, null);
    assert.equal(out.ok, false);
    assert.equal(!out.ok && out.loader, undefined, JSON.stringify(out));
    assert.deepEqual(store.outcome("c"), { ok: false, reason: "decode-failed" });
  } finally {
    setCodecImporterForTest(null);
  }
});

test("고침 1 I2: DecodeParms 의 참조는 풀어서 열쇠에 넣는다 — 같은 번호 객체의 값이 다른 두 원본은 다른 열쇠", async () => {
  function factsWithColumns(cols: number): ImageFacts {
    const ctx = PDFContext.create();
    const ref = ctx.nextRef();
    ctx.assign(ref, ctx.obj(cols));
    const parms = ctx.obj({ Predictor: 12 });
    parms.set(PDFName.of("Columns"), ref);
    const d = ctx.obj({ Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode" });
    d.set(PDFName.of("DecodeParms"), parms);
    const f = imageFactsOf(ctx, d);
    assert.ok(f.ok);
    return f.facts;
  }
  const raw = new Uint8Array([1, 2, 3, 4]);
  assert.notEqual(await contentKey(raw, factsWithColumns(2), null), await contentKey(raw, factsWithColumns(4), null));
  assert.equal(await contentKey(raw, factsWithColumns(2), null), await contentKey(raw, factsWithColumns(2), null));
});

test("고침 1 I2: DecodeParms 에 참조 고리가 있으면 그 그림은 기억하지 않는다(부를 때마다 다른 열쇠)", async () => {
  const ctx = PDFContext.create();
  const ref = ctx.nextRef();
  const parms = ctx.obj({ Predictor: 12 });
  const loop = ctx.obj({});
  loop.set(PDFName.of("Self"), ref);
  ctx.assign(ref, loop);
  parms.set(PDFName.of("Extra"), ref);
  const d = ctx.obj({ Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode" });
  d.set(PDFName.of("DecodeParms"), parms);
  const f = imageFactsOf(ctx, d);
  assert.ok(f.ok);
  const raw = new Uint8Array([1, 2, 3, 4]);
  assert.notEqual(await contentKey(raw, f.facts, null), await contentKey(raw, f.facts, null));
});

test("고침 1 I5: 깊이가 바뀌는 그림(16→8)에 색 키 /Mask 배열이 있으면 unsupported(통째로 지움)로 기억한다", async () => {
  const ctx = PDFContext.create();
  const f = imageFactsOf(ctx, ctx.obj({ Width: 1, Height: 1, BitsPerComponent: 16, ColorSpace: "DeviceGray", Mask: [0, 1000] }));
  assert.ok(f.ok);
  const store = new RedactImageStore(NODE_DECODER_ENV);
  const out = await store.decode("m", f.facts, new Uint8Array([0x12, 0x34]), null);
  assert.equal(out.ok, false);
  assert.equal(!out.ok && out.reason, "unsupported");
  assert.deepEqual(store.outcome("m"), { ok: false, reason: "unsupported" });
  // 깊이가 그대로면(8비트) 색 키 배열이 있어도 다시 쓴다
  const g = imageFactsOf(ctx, ctx.obj({ Width: 1, Height: 1, BitsPerComponent: 8, ColorSpace: "DeviceGray", Mask: [0, 10] }));
  assert.ok(g.ok);
  assert.equal((await store.decode("n", g.facts, new Uint8Array([5]), null)).ok, true);
});

test("데이터 실패는 기억한다(같은 세션 안에서 셈이 흔들리지 않게)", async () => {
  const store = new RedactImageStore(NODE_DECODER_ENV);
  const out = await store.decode("short", facts(), new Uint8Array(2), null); // 4바이트가 필요한데 2바이트
  assert.equal(out.ok, false);
  assert.deepEqual(store.outcome("short"), { ok: false, reason: "decode-failed" });
});
