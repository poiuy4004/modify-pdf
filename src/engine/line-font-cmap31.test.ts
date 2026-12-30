// 4단계 B 최종 검토 I2: (3,1) 형식 4 조회는 구간을 이분 탐색하고(정렬·겹치지 않은 구간일 때 — "코드를 담은 첫 구간"이 하나뿐이다), 단순 TrueType 잉크는
// 코드(0~255)마다 답을 메모한다. 결과는 고치기 전의 선형 훑기(PDF.js 의 첫 대응 규칙)와 같아야 한다 — 시험 안의 참조 구현과 무작위로 견준다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, type PDFDict } from "@cantoo/pdf-lib";
import { readCmap31 } from "./line-font-cmap31.ts";
import { CMAP31_SCAN_LIMIT } from "./line-font-limits.ts";
import { simpleTrueTypeInk } from "./line-font-truetype.ts";
import type { FontLoaders } from "./line-font-dict.ts";
import type { Outlines } from "./line-font-program.ts";

const w = (v: number): number[] => [(v >> 8) & 255, v & 255];
interface Seg { readonly start: number; readonly end: number; readonly delta: number; readonly range: number }

/** 구간들과 idRangeOffset 이 가리키는 글리프 번호 표로 (3,1) 형식 4 하나만 든 sfnt */
function sfnt(segs: readonly Seg[], glyphIds: readonly number[] = []): Uint8Array {
  const n = segs.length;
  const sub = [...w(4), ...w(0), ...w(0), ...w(2 * n), 0, 0, 0, 0, 0, 0];
  for (const s of segs) sub.push(...w(s.end));
  sub.push(0, 0);
  for (const s of segs) sub.push(...w(s.start));
  for (const s of segs) sub.push(...w(s.delta));
  for (const s of segs) sub.push(...w(s.range));
  for (const g of glyphIds) sub.push(...w(g));
  const cmap = [...w(0), ...w(1), ...w(3), ...w(1), 0, 0, 0, 12, ...sub];
  const len = cmap.length;
  const head = [0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0x63, 0x6d, 0x61, 0x70, 0, 0, 0, 0, 0, 0, 0, 28, (len >>> 24) & 255, (len >> 16) & 255, (len >> 8) & 255, len & 255];
  const out = new Uint8Array(head.length + len);
  out.set(head);
  out.set(cmap, head.length);
  return out;
}

/** 고치기 전의 구현(구간 차례로 처음 담은 구간 — PDF.js 의 첫 대응) */
function reference(segs: readonly Seg[], glyphIds: readonly number[]): (u: number) => number | null {
  const n = segs.length;
  return (u) => {
    if (u === 0xffff) return null;
    for (let i = 0; i < n; i++) {
      const s = segs[i]!;
      if (u < s.start || u > s.end) continue;
      const index = s.range === 0 ? -1 : (s.range >> 1) - (n - i);
      const raw = index < 0 ? u : glyphIds[index + u - s.start]!;
      return (raw + s.delta) & 0xffff;
    }
    return null;
  };
}

/** 씨앗 있는 난수(xorshift32) */
function rng(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return x / 0x100000000;
  };
}

test("구간 32,767개(정렬): 조회 하나에 훑는 구간은 이분 탐색만큼(≤ 16) — 고치기 전에는 맨 끝 구간까지 32,767", () => {
  const segs: Seg[] = Array.from({ length: 32766 }, (_, i) => ({ start: 2 * i, end: 2 * i, delta: 7, range: 0 }));
  segs.push({ start: 0xffff, end: 0xffff, delta: 1, range: 0 });
  const tally = { visits: 0 };
  const c = readCmap31(sfnt(segs), tally)!;
  const ref = reference(segs, []);
  for (let u = 0; u < 0x10000; u++) assert.equal(c(u), ref(u), `u ${u}`);
  assert.ok(tally.visits <= 0x10000 * 16, `${tally.visits}`);
});

test("무작위 표(정렬·겹침·빈 구간·뒤섞임·idRangeOffset): 모든 코드가 고치기 전 구현과 같다", () => {
  const next = rng(20261223);
  for (let trial = 0; trial < 300; trial++) {
    const n = 1 + Math.floor(next() * 40);
    const glyphIds = Array.from({ length: 64 }, () => Math.floor(next() * 0x10000));
    const sortedTable = next() < 0.5;
    let at = Math.floor(next() * 20);
    const segs: Seg[] = Array.from({ length: n }, (_, i) => {
      const start = sortedTable ? at : Math.floor(next() * 0x300);
      const end = start + Math.floor(next() * 12) - (next() < 0.1 ? 3 : 0); // 가끔 빈 구간(end < start)
      if (sortedTable) at = Math.max(at, end) + 1 + Math.floor(next() * 4);
      const width = Math.max(0, end - start + 1);
      const index = next() < 0.3 && width <= 32 ? Math.floor(next() * 32) : -1; // idRangeOffset 은 표 안을 가리키게
      return { start, end: Math.max(0, Math.min(0xffff, end)), delta: Math.floor(next() * 0x10000), range: index < 0 ? 0 : 2 * (index + n - i) };
    });
    const c = readCmap31(sfnt(segs, glyphIds));
    const ref = reference(segs, glyphIds);
    assert.ok(c !== null, `trial ${trial}`);
    for (let u = 0; u < 0x320; u++) assert.equal(c(u), ref(u), `trial ${trial} u ${u} ${JSON.stringify(segs)}`);
  }
});

test("뒤섞였지만 겹치지 않는 큰 표: 시작 순으로 늘어놓아 이분 탐색 — 모든 코드가 고치기 전 구현과 같다", () => {
  const segs: Seg[] = Array.from({ length: 32767 }, (_, i) => ({ start: 2 * (32766 - i), end: 2 * (32766 - i), delta: i, range: 0 }));
  const tally = { visits: 0 };
  const c = readCmap31(sfnt(segs), tally)!;
  const ref = reference(segs, []);
  for (let u = 0; u < 0x10000; u += 7) assert.equal(c(u), ref(u), `u ${u}`);
  assert.ok(tally.visits <= Math.ceil(0x10000 / 7) * 16, `${tally.visits}`);
});

test("겹치는 큰 표: 첫 대응을 원래 차례로 찾되 훑기 예산(CMAP31_SCAN_LIMIT)을 넘으면 모름 — 그 전의 답은 고치기 전 구현과 같다", () => {
  // 구간 32,767개를 거꾸로, 이웃과 한 코드씩 겹친다(코드 2k 는 구간 [2k, 2k+2] 와 [2k−2, 2k] 에 — 앞에 놓인 [2k, 2k+2] 가 이긴다)
  const segs: Seg[] = Array.from({ length: 32767 }, (_, i) => ({ start: 2 * (32766 - i), end: Math.min(0xfffe, 2 * (32766 - i) + 2), delta: i, range: 0 }));
  const tally = { visits: 0 };
  const c = readCmap31(sfnt(segs), tally)!;
  const ref = reference(segs, []);
  let unknown = 0;
  for (let u = 0; u < 0x10000; u++) {
    const got = c(u);
    if (got === null && ref(u) !== null) unknown++;
    else assert.equal(got, ref(u), `u ${u}`);
  }
  assert.ok(unknown > 0, "예산이 바닥나 모름이 된 코드가 있다");
  assert.ok(tally.visits <= CMAP31_SCAN_LIMIT + 32767, `${tally.visits}`);
});

test("단순 TrueType 잉크: 같은 코드는 한 번만 묻는다 — 글자 10만 개 쪽에서 (3,1) 조회는 코드 수(≤ 256) 이하", async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const descriptor = ctx.obj({ Type: "FontDescriptor", Flags: 32, FontFile2: ctx.register(ctx.stream(Uint8Array.of(0))) }) as PDFDict;
  const dict = ctx.obj({ Type: "Font", Subtype: "TrueType" }) as PDFDict;
  let lookups = 0;
  const outlines: Outlines = {
    kind: "truetype", cid: false, box: () => [0, 0, 500, 700], gidOfCid: () => null, gidOfName: () => null,
    cmap31: () => (u) => (lookups++, u === 0x41 ? null : 3),
  };
  const work = { entries: { used: 0, max: 1 }, bytes: { used: 0, max: 1 }, cells: 0, programs: { used: 0, max: 1 }, outlines: 0 };
  const loaders: FontLoaders = {
    cmap: async () => null, toUnicode: async () => null, work, fontkit: async () => ({}) as never,
    memo: <T>(kind: string, _key: object, make: () => T): T => (kind === "outlines" ? (outlines as T) : make()),
  };
  assert.ok(descriptor.get(PDFName.of("FontFile2")) !== undefined);
  const ink = (await simpleTrueTypeInk(ctx, dict, descriptor, { name: "WinAnsiEncoding", diff: [] }, loaders))!;
  for (let i = 0; i < 100_000; i++) ink({ code: i % 256, bytes: 1 });
  assert.ok(lookups <= 256, `${lookups}`);
  assert.equal(ink({ code: 0x41, bytes: 1 }), null, "대응 없는 코드는 메모해도 모름");
  assert.deepEqual(ink({ code: 0x42, bytes: 1 }), [0, 0, 500, 700]);
});
