import { test } from "node:test";
import assert from "node:assert/strict";
import { openDocument } from "./open.ts";
import { PDFDict, PDFName, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { deflateSync } from "node:zlib";
import { pdfOf } from "./pdf-handle.ts";
import {
  countPageText, createScanShared, summarizeScan, SCAN_DOC_BYTE_BUDGET, SCAN_PAGE_BYTE_BUDGET, SCAN_SAMPLE_LIMIT, SCAN_STREAM_BYTE_LIMIT,
} from "./scan-detect.ts";
import { SCAN_DECODE_CACHE_BYTE_LIMIT, SCAN_DOC_DECODE_LIMIT, SCAN_MAX_CONTENT_STREAMS } from "./scan-shared.ts";
import { SCAN_MAX_FILTERS, SCAN_RAW_STREAM_LIMIT } from "./scan-decode.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { buildSynthetic, syntheticBytes } from "./test-support/synthetic-pdf.ts";
import type { SyntheticSpec } from "./test-support/synthetic-pdf.ts";
import { watchDecoders } from "./test-support/decode-bombs.ts";

async function open(spec: SyntheticSpec) {
  return openDocument(await syntheticBytes(spec));
}

const TEXT = "BT /F1 12 Tf 10 10 Td (hello) Tj ET";
const IMAGE = "q 200 0 0 200 0 0 cm /Im1 Do Q";
const withImage = { Im1: { kind: "image" } } as const;
/** 정확한 수를 단언하는 시험은 실제 시계에 기대지 않게 마감을 사실상 끈다(느린 PC 에서 흔들리지 않게) */
const NO_DEADLINE = { timeLimitMs: 1e9 } as const;

test("countPageText: 실제 글자 문서(ko-nanumgothic)는 보이는 글자만 있다", async () => {
  const doc = await openDocument(readFixture("ko-nanumgothic.pdf"));
  const stats = countPageText(doc, 0, createScanShared(NO_DEADLINE));
  assert.ok(stats.visibleTextOps > 0);
  assert.equal(stats.invisibleTextOps, 0);
  assert.equal(stats.unknown, false);
});

test("countPageText: 그림만 있는 쪽은 글자 없음", async () => {
  const doc = await open({ pages: [{ content: IMAGE, uses: ["Im1"] }], xobjects: withImage });
  assert.deepEqual(countPageText(doc, 0, createScanShared(NO_DEADLINE)), { visibleTextOps: 0, invisibleTextOps: 0, imageOps: 1, unknown: false });
});

test("countPageText: 3 Tr 뒤의 글자는 보이지 않는 글자", async () => {
  const doc = await open({ pages: [{ content: `${IMAGE} BT 3 Tr /F1 12 Tf (a) Tj [(b) 5] TJ (c) ' 1 2 (d) " ET`, uses: ["Im1"] }], xobjects: withImage });
  assert.deepEqual(countPageText(doc, 0, createScanShared(NO_DEADLINE)), { visibleTextOps: 0, invisibleTextOps: 4, imageOps: 1, unknown: false });
});

test("countPageText: 렌더 모드 7(잘라내기만)도 보이지 않는다, 1·2·4 는 보인다", async () => {
  const doc = await open({ pages: [{ content: "BT 7 Tr (a) Tj 1 Tr (b) Tj 2 Tr (c) Tj 4 Tr (d) Tj 0 Tr (e) Tj ET" }] });
  const s = countPageText(doc, 0, createScanShared(NO_DEADLINE));
  assert.equal(s.invisibleTextOps, 1);
  assert.equal(s.visibleTextOps, 4);
});

test("countPageText: q/Q 로 렌더 모드가 복원되고 BT 에서는 초기화되지 않는다", async () => {
  const restore = await open({ pages: [{ content: "q 3 Tr (a) Tj Q (b) Tj" }] });
  assert.deepEqual(countPageText(restore, 0, createScanShared(NO_DEADLINE)), { visibleTextOps: 1, invisibleTextOps: 1, imageOps: 0, unknown: false });
  // Tr 은 텍스트 객체가 아니라 그래픽 상태: ET 와 새 BT 뒤에도 유지된다
  const keep = await open({ pages: [{ content: "BT 3 Tr ET BT (a) Tj ET" }] });
  assert.deepEqual(countPageText(keep, 0, createScanShared(NO_DEADLINE)), { visibleTextOps: 0, invisibleTextOps: 1, imageOps: 0, unknown: false });
  // 짝 없는 Q 는 무시한다
  const extraQ = await open({ pages: [{ content: "Q Q 3 Tr (a) Tj" }] });
  assert.equal(countPageText(extraQ, 0, createScanShared(NO_DEADLINE)).invisibleTextOps, 1);
});

test("countPageText: 문자열 안의 연산자·인라인 그림 바이트 안의 글자에 속지 않는다", async () => {
  const doc = await open({ pages: [{ content: "(Tj Tj) pop 3 Tr q BI /W 1 /H 1 /BPC 8 /CS /G ID  Tj TJ BT EI Q" }] });
  assert.deepEqual(countPageText(doc, 0, createScanShared(NO_DEADLINE)), { visibleTextOps: 0, invisibleTextOps: 0, imageOps: 1, unknown: false });
});

test("countPageText: 폼 XObject 안에만 글자가 있어도 센다", async () => {
  const doc = await open({
    pages: [{ content: "/Fm1 Do", uses: ["Fm1"] }],
    xobjects: { Fm1: { kind: "form", content: TEXT } },
  });
  assert.deepEqual(countPageText(doc, 0, createScanShared(NO_DEADLINE)), { visibleTextOps: 1, invisibleTextOps: 0, imageOps: 0, unknown: false });
});

test("countPageText: 폼 안의 그림, 쪽의 렌더 모드가 폼에 이어지고 폼 밖으로는 새지 않는다", async () => {
  const doc = await open({
    pages: [{ content: "3 Tr /Fm1 Do 0 Tr /Fm2 Do (x) Tj", uses: ["Fm1", "Fm2"] }],
    xobjects: {
      Fm1: { kind: "form", content: `(a) Tj 0 Tr (b) Tj` },
      Fm2: { kind: "form", content: `${TEXT} /Im1 Do`, uses: ["Im1"] },
      Im1: { kind: "image" },
    },
  });
  assert.deepEqual(countPageText(doc, 0, createScanShared(NO_DEADLINE)), { visibleTextOps: 3, invisibleTextOps: 1, imageOps: 1, unknown: false });
});

test("countPageText: 폼은 깊이 3 까지 따라가고 그 아래는 unknown", async () => {
  const chain = (depth: number) => {
    const xobjects: Record<string, { kind: "form"; content: string; uses?: string[] }> = {};
    for (let i = 1; i <= depth; i++) {
      const last = i === depth;
      xobjects[`F${i}`] = { kind: "form", content: last ? TEXT : `/F${i + 1} Do`, ...(last ? {} : { uses: [`F${i + 1}`] }) };
    }
    return { pages: [{ content: "/F1 Do", uses: ["F1"] }], xobjects };
  };
  const ok = countPageText(await open(chain(3)), 0);
  assert.equal(ok.visibleTextOps, 1);
  assert.equal(ok.unknown, false);
  const deep = countPageText(await open(chain(4)), 0);
  assert.equal(deep.visibleTextOps, 0);
  assert.equal(deep.unknown, true);
});

test("countPageText: 폼이 서로를 가리켜도(순환) 멈추고, 방문한 폼은 다시 세지 않는다", async () => {
  const doc = await open({
    pages: [{ content: "/A Do /A Do /B Do", uses: ["A", "B"] }],
    xobjects: {
      A: { kind: "form", content: `${TEXT} /B Do`, uses: ["B"] },
      B: { kind: "form", content: "/A Do (x) Tj", uses: ["A"] },
    },
  });
  const s = countPageText(doc, 0, createScanShared(NO_DEADLINE));
  assert.equal(s.visibleTextOps, 2); // A 의 글자 1 + B 의 글자 1, 각 한 번씩
  assert.equal(s.unknown, false);
});

test("countPageText: 압축된 스트림과 여러 스트림으로 쪼갠 내용", async () => {
  const ok = await open({ pages: [{ content: ["BT (a) Tj", "(b) Tj ET"], compress: true }] });
  assert.equal(countPageText(ok, 0, createScanShared(NO_DEADLINE)).visibleTextOps, 2);
  // 스트림 사이는 줄바꿈으로 이어 붙인다. 이어 붙여도 닫히지 않으면 깨진 것으로 본다
  const broken = await open({ pages: [{ content: ["BT (a", "Tj ET"], compress: true }] });
  assert.equal(countPageText(broken, 0, createScanShared(NO_DEADLINE)).unknown, true);
});

test("countPageText: 내용이 깨졌거나 너무 크면 unknown(0 으로 세지 않는다)", async () => {
  const broken = await open({ pages: [{ content: "BT (abc Tj ET" }] });
  const s = countPageText(broken, 0, createScanShared(NO_DEADLINE));
  assert.equal(s.unknown, true);
  const big = await open({ pages: [{ content: `${" ".repeat(SCAN_STREAM_BYTE_LIMIT + 1)}${TEXT}`, compress: true }] });
  assert.equal(countPageText(big, 0, createScanShared(NO_DEADLINE)).unknown, true);
  const edge = await open({ pages: [{ content: `${TEXT}${" ".repeat(SCAN_STREAM_BYTE_LIMIT - TEXT.length)}`, compress: true }] });
  assert.equal(countPageText(edge, 0, createScanShared(NO_DEADLINE)).unknown, false);
});

test("countPageText: 내용이 없는 쪽은 글자·그림 0", async () => {
  const doc = await open({ pages: [{ content: "" }] });
  assert.deepEqual(countPageText(doc, 0, createScanShared(NO_DEADLINE)), { visibleTextOps: 0, invisibleTextOps: 0, imageOps: 0, unknown: false });
});

test("countPageText: 범위 밖 쪽 번호는 예외", async () => {
  const doc = await open({ pages: [{ content: TEXT }] });
  assert.throws(() => countPageText(doc, 1, createScanShared(NO_DEADLINE)), RangeError);
  assert.throws(() => countPageText(doc, -1), RangeError);
});

test("summarizeScan: 일반·그림만·보이지 않는 글자 쪽 3개", async () => {
  const doc = await open({
    pages: [
      { content: TEXT },
      { content: IMAGE, uses: ["Im1"] },
      { content: "BT 3 Tr (a) Tj ET" },
    ],
    xobjects: withImage,
  });
  assert.deepEqual(summarizeScan(doc, NO_DEADLINE), { sampled: 3, noText: 1, invisibleOnly: 1, unknown: 0, total: 3 });
});

test("summarizeScan: 깨진 쪽은 unknown 으로 따로 센다", async () => {
  const doc = await open({ pages: [{ content: TEXT }, { content: "( Tj" }] });
  assert.deepEqual(summarizeScan(doc, NO_DEADLINE), { sampled: 2, noText: 0, invisibleOnly: 0, unknown: 1, total: 2 });
});

test("summarizeScan: 앞에서 SCAN_SAMPLE_LIMIT 쪽만 센다", async () => {
  const pages = Array.from({ length: SCAN_SAMPLE_LIMIT + 5 }, () => ({ content: "" }));
  const doc = await open({ pages });
  assert.deepEqual(summarizeScan(doc, NO_DEADLINE), {
    sampled: SCAN_SAMPLE_LIMIT, noText: SCAN_SAMPLE_LIMIT, invisibleOnly: 0, unknown: 0, total: SCAN_SAMPLE_LIMIT + 5,
  });
});

const MiB = 1024 * 1024;
/** 공백 n 바이트 뒤에 글자 한 개를 둔 내용(압축하면 아주 작다) */
const padded = (n: number): string => `${TEXT}${" ".repeat(n)}`;

test("겹친 필터(Flate+Flate)에서도 getBytes(상한+1) 은 상한에서 멈춘다", async (t) => {
  // 48MiB 로 풀리는 이중 압축 스트림. 상한 없이 풀 때보다 훨씬 빨리, 상한+1 바이트만 돌려준다.
  const inner = new Uint8Array(deflateSync(Buffer.alloc(48 * MiB, 0x20)));
  const bomb = new Uint8Array(deflateSync(inner));
  const doc = await open({ pages: [{ content: "" }] });
  const ctx = pdfOf(doc).context;
  const dict = ctx.obj({ Filter: ["FlateDecode", "FlateDecode"] });
  const stream = PDFRawStream.of(dict, bomb);
  // 벽시계 비교(상한 읽기 < 전체 풀기의 절반)는 전체 실행의 부하에서 흔들렸다(과제 3 기록) — 풀개가 실제로 잡은 버퍼로 견준다(과제 16 A-3)
  let stop = watchDecoders(ctx);
  const capped = decodePDFRawStream(stream).getBytes(SCAN_STREAM_BYTE_LIMIT + 1);
  const cappedWork = stop();
  assert.equal(capped.length, SCAN_STREAM_BYTE_LIMIT + 1);
  stop = watchDecoders(ctx);
  const full = decodePDFRawStream(stream).decode();
  const fullWork = stop();
  assert.equal(full.length, 48 * MiB);
  t.diagnostic(`상한 읽기 버퍼 ${cappedWork.held}, 전체 풀기 버퍼 ${fullWork.held}`);
  assert.ok(cappedWork.held <= 4 * SCAN_STREAM_BYTE_LIMIT, `상한 읽기 버퍼 ${cappedWork.held}`);
  assert.ok(fullWork.held >= 48 * MiB);
});

test("countPageText: 압축 폭탄(48MiB 로 풀림)은 예산에서 멈추고 unknown", async () => {
  const doc = await open({ pages: [{ content: padded(48 * MiB), compress: true }] });
  const stop = watchDecoders(pdfOf(doc).context);
  const s = countPageText(doc, 0, createScanShared(NO_DEADLINE));
  const work = stop();
  assert.equal(s.unknown, true);
  assert.equal(s.visibleTextOps, 0);
  // 벽시계(2초) 대신 실제로 잡은 버퍼 — 상한(4MiB) 근처에서 멈춘다(과제 16 A-3)
  assert.ok(work.held <= 4 * SCAN_STREAM_BYTE_LIMIT, `버퍼 ${work.held}`);
});

test("countPageText: 폼을 수없이 거는 쪽은 쪽 예산에서 멈춘다(검토 재현: 폼 각각 4MiB)", async () => {
  const xobjects: Record<string, { kind: "form"; content: string; compress: boolean }> = {};
  const names: string[] = [];
  for (let i = 0; i < 12; i++) {
    xobjects[`F${i}`] = { kind: "form", content: padded(SCAN_STREAM_BYTE_LIMIT - 200), compress: true };
    names.push(`F${i}`);
  }
  const doc = await open({ pages: [{ content: names.map((n) => `/${n} Do`).join(" "), uses: names }], xobjects });
  const stop = watchDecoders(pdfOf(doc).context);
  const s = countPageText(doc, 0, createScanShared(NO_DEADLINE));
  const work = stop();
  assert.equal(s.unknown, true);
  // 쪽 예산(16MiB)만큼, 즉 폼 4개분만 읽고 멈춘다
  const fits = Math.floor(SCAN_PAGE_BYTE_BUDGET / (SCAN_STREAM_BYTE_LIMIT - 200 + TEXT.length));
  assert.equal(s.visibleTextOps, fits);
  // 벽시계(3초) 대신 푼 스트림 수 — 들어간 것 + 예산을 넘긴 하나(과제 16 A-3)
  assert.ok(work.decoders <= fits + 1, `풀개 ${work.decoders}`);
});

test("summarizeScan: 문서 예산을 다 쓰면 남은 쪽은 unknown", async () => {
  const perPage = 2 * MiB;
  const fits = Math.floor(SCAN_DOC_BYTE_BUDGET / (perPage + TEXT.length));
  const pages = Array.from({ length: fits + 6 }, () => ({ content: padded(perPage), compress: true }));
  const doc = await open({ pages });
  const stop = watchDecoders(pdfOf(doc).context);
  const sum = summarizeScan(doc, NO_DEADLINE);
  const work = stop();
  assert.deepEqual(sum, { sampled: fits + 6, noText: 0, invisibleOnly: 0, unknown: 6, total: fits + 6 });
  // 벽시계(5초) 대신 푼 스트림 수 — 예산이 바닥난 뒤의 쪽은 풀지 않는다(과제 16 A-3)
  assert.ok(work.decoders <= fits + 1, `풀개 ${work.decoders}`);
});

test("summarizeScan: 보이는 글자를 이미 찾은 쪽은 상한에 걸려도 unknown 이 아니다", async () => {
  const doc = await open({
    pages: [{ content: `${TEXT} /Big Do`, uses: ["Big"] }],
    xobjects: { Big: { kind: "form", content: padded(SCAN_STREAM_BYTE_LIMIT + 10), compress: true } },
  });
  assert.equal(countPageText(doc, 0, createScanShared(NO_DEADLINE)).unknown, true);
  assert.deepEqual(summarizeScan(doc, NO_DEADLINE), { sampled: 1, noText: 0, invisibleOnly: 0, unknown: 0, total: 1 });
});

test("countPageText: 같은 폼을 보이지 않는 모드, 보이는 모드로 두 번 불러도 둘 다 센다", async () => {
  const doc = await open({
    pages: [{ content: "q 3 Tr /Fm Do Q /Fm Do", uses: ["Fm"] }],
    xobjects: { Fm: { kind: "form", content: "(a) Tj" } },
  });
  const s = countPageText(doc, 0, createScanShared(NO_DEADLINE));
  assert.equal(s.invisibleTextOps, 1);
  assert.equal(s.visibleTextOps, 1);
  // 같은 모드로 다시 부르는 것은 세지 않는다
  const again = await open({
    pages: [{ content: "/Fm Do /Fm Do", uses: ["Fm"] }],
    xobjects: { Fm: { kind: "form", content: "(a) Tj" } },
  });
  assert.equal(countPageText(again, 0, createScanShared(NO_DEADLINE)).visibleTextOps, 1);
});

test("summarizeScan: 상한을 넘는 폼을 여러 쪽에서 수없이 불러도 실패한 풀기가 예산에서 빠져 금방 끝난다(검토 N1 축소판)", async () => {
  const names = Array.from({ length: 25 }, (_, i) => `F${i}`);
  const xobjects: Record<string, { kind: "form"; content: string; compress: boolean }> = {};
  for (const n of names) xobjects[n] = { kind: "form", content: padded(SCAN_STREAM_BYTE_LIMIT + 10), compress: true };
  const pages = Array.from({ length: 40 }, () => ({ content: names.map((n) => `/${n} Do`).join(" "), uses: names }));
  const doc = await open({ pages, xobjects });
  const stop = watchDecoders(pdfOf(doc).context);
  const sum = summarizeScan(doc, NO_DEADLINE);
  const work = stop();
  assert.deepEqual(sum, { sampled: 40, noText: 0, invisibleOnly: 0, unknown: 40, total: 40 });
  // 벽시계(3초) 대신 푼 스트림 수 — 폼마다 많아야 한 번(과제 16 A-3)
  assert.ok(work.decoders <= names.length, `풀개 ${work.decoders}`);
});

test("summarizeScan: 모든 쪽이 큰 배경 폼 하나를 공유해도 한 번만 풀어 noText 로 센다(검토 N5 축소판)", async () => {
  // 폼 1MiB × 40쪽 = 40MiB 라 캐시가 없으면 문서 예산(24MiB)이 먼저 바닥난다
  const pages = Array.from({ length: 40 }, () => ({ content: `${IMAGE} /Bg Do`, uses: ["Im1", "Bg"] }));
  const doc = await open({
    pages,
    xobjects: { Im1: { kind: "image" }, Bg: { kind: "form", content: `q Q${" ".repeat(MiB)}`, compress: true } },
  });
  assert.deepEqual(summarizeScan(doc, NO_DEADLINE), { sampled: 40, noText: 40, invisibleOnly: 0, unknown: 0, total: 40 });
});

test("summarizeScan: 같은 폼을 쪽마다 불러도 모드 종류별로 따로 캐시한다", async () => {
  const xobjects = { Fm: { kind: "form", content: "(a) Tj" } } as const;
  const doc = await open({
    pages: [
      { content: "3 Tr /Fm Do", uses: ["Fm"] },
      { content: "/Fm Do", uses: ["Fm"] },
      { content: "3 Tr /Fm Do", uses: ["Fm"] },
    ],
    xobjects,
  });
  // 쪽 1·3 은 보이지 않는 글자만, 쪽 2 는 보이는 글자
  assert.deepEqual(summarizeScan(doc, NO_DEADLINE), { sampled: 3, noText: 0, invisibleOnly: 2, unknown: 0, total: 3 });
});

test("countPageText: /Contents 배열이 구조 상한을 넘으면 읽지 않고 unknown(검토 N7: 작은 스트림 수만 개)", async () => {
  const many = (n: number) => Array.from({ length: n }, () => "q Q");
  const over = await open({ pages: [{ content: many(SCAN_MAX_CONTENT_STREAMS + 1) }] });
  assert.equal(countPageText(over, 0, createScanShared(NO_DEADLINE)).unknown, true);
  const ok = await open({ pages: [{ content: many(SCAN_MAX_CONTENT_STREAMS) }] });
  assert.equal(countPageText(ok, 0, createScanShared(NO_DEADLINE)).unknown, false);
});

/** 호출할 때마다 1 씩 흐르는 가짜 시계 */
function fakeClock(): () => number {
  let t = 0;
  return () => ++t;
}

test("summarizeScan: 시간 마감이 지나면 지금 쪽과 남은 쪽은 unknown(가짜 시계로 결정적)", async () => {
  const pages = Array.from({ length: 30 }, () => ({ content: "q Q ".repeat(10_000) }));
  const doc = await open({ pages });
  const run = () => summarizeScan(doc, { now: fakeClock(), timeLimitMs: 20 });
  const first = run();
  assert.equal(first.noText + first.unknown, 30);
  assert.ok(first.noText > 0, "마감 전에 읽은 쪽이 있어야 한다");
  assert.ok(first.unknown > 0, "마감 뒤 쪽은 unknown 이어야 한다");
  assert.deepEqual(run(), first); // 시계가 같으면 결과도 같다
  // 마감이 넉넉하면 전부 읽는다
  assert.deepEqual(summarizeScan(doc, { now: fakeClock(), timeLimitMs: 1e9 }), { sampled: 30, noText: 30, invisibleOnly: 0, unknown: 0, total: 30 });
});

test("summarizeScan: 마감이 쪽 중간에 지나면 그 쪽의 글자는 읽은 데까지만 센다", async () => {
  const doc = await open({ pages: [{ content: `${TEXT} ${"q Q ".repeat(40_000)}` }, { content: TEXT }] });
  // 첫 쪽: 글자를 먼저 읽고 연산 중간에 마감 → 글자 있음(unknown 아님), 둘째 쪽은 unknown
  assert.deepEqual(summarizeScan(doc, { now: fakeClock(), timeLimitMs: 4 }), { sampled: 2, noText: 0, invisibleOnly: 0, unknown: 1, total: 2 });
});

test("countPageText: 이름이 전부 다른 Do 도 문자열로 찾고, #16진 이름·없는 이름을 바르게 다룬다", async () => {
  const names = Array.from({ length: 3000 }, (_, i) => `/Nm${i}x Do`).join(" ");
  const doc = await open({
    pages: [{ content: `${names} /F#31 Do /Im1 Do`, uses: ["F1", "Im1"] }],
    xobjects: { F1: { kind: "image" }, Im1: { kind: "image" } },
  });
  assert.equal(countPageText(doc, 0, createScanShared(NO_DEADLINE)).imageOps, 2);
});

test("summarizeScan: 자기 /Resources 가 없는 폼을 모든 쪽이 공유해도 한 번만 푼다(검토 N8)", async () => {
  const pages = Array.from({ length: 40 }, () => ({ content: `${TEXT} /Bg Do`, uses: ["Bg"] }));
  const doc = await open({
    pages,
    sharedResources: true,
    xobjects: { Bg: { kind: "form", content: `q Q${" ".repeat(MiB)}`, compress: true, noResources: true } },
  });
  // 글자 있는 쪽이 폼 때문에 unknown 이 되면 안 된다(예산이 폼 40번 푸는 데 쓰이지 않는다)
  assert.deepEqual(summarizeScan(doc, NO_DEADLINE), { sampled: 40, noText: 0, invisibleOnly: 0, unknown: 0, total: 40 });
  const scan = await open({
    pages: Array.from({ length: 40 }, () => ({ content: `${IMAGE} /Bg Do`, uses: ["Im1", "Bg"] })),
    sharedResources: true,
    xobjects: { Im1: { kind: "image" }, Bg: { kind: "form", content: `q Q${" ".repeat(MiB)}`, compress: true, noResources: true } },
  });
  assert.deepEqual(summarizeScan(scan, NO_DEADLINE), { sampled: 40, noText: 40, invisibleOnly: 0, unknown: 0, total: 40 });
});

test("countPageText: 같은 이름이 쪽마다 다른 폼을 가리키고 폼에 /Resources 가 없으면 쪽마다 따로 센다", async () => {
  const bytes = await syntheticBytes({
    pages: [{ content: "/X Do", uses: ["Calls"] }, { content: "/X Do", uses: ["Calls"] }],
    xobjects: { Calls: { kind: "form", content: "/Im1 Do", noResources: true }, Im1: { kind: "image" } },
  });
  const doc = await openDocument(bytes);
  // 이름 X 는 어느 쪽 리소스에도 없다 → 0. (폼이 이름 Im1 을 쪽 리소스에서 찾는 경우는 아래)
  assert.equal(countPageText(doc, 0, createScanShared(NO_DEADLINE)).imageOps, 0);
  const inherited = await open({
    pages: [{ content: "/Calls Do", uses: ["Calls", "Im1"] }, { content: "/Calls Do", uses: ["Calls"] }],
    xobjects: { Calls: { kind: "form", content: "/Im1 Do", noResources: true }, Im1: { kind: "image" } },
  });
  const shared = createScanShared(NO_DEADLINE);
  assert.equal(countPageText(inherited, 0, shared).imageOps, 1); // 쪽 1 의 리소스에는 Im1 이 있다
  assert.equal(countPageText(inherited, 1, shared).imageOps, 0); // 쪽 2 의 리소스에는 없다 — 캐시를 잘못 쓰면 1
});

test("countPageText: 중첩 폼이 예산 때문에 실패한 결과는 캐시에 남지 않는다(검토 N9)", async () => {
  const big = SCAN_PAGE_BYTE_BUDGET / 4 - 4096; // 쪽 예산에서 네 개를 읽으면 거의 바닥
  const xobjects: Record<string, { kind: "form"; content: string; compress: boolean; uses?: string[] }> = {};
  const pad = ["P0", "P1", "P2", "P3"];
  for (const n of pad) xobjects[n] = { kind: "form", content: padded(big), compress: true };
  xobjects.B = { kind: "form", content: padded(big), compress: true }; // 글자가 있는 큰 폼
  xobjects.A = { kind: "form", content: "/B Do", compress: false, uses: ["B"] };
  const doc = await open({
    pages: [
      { content: `${pad.map((n) => `/${n} Do`).join(" ")} /A Do`, uses: [...pad, "A"] },
      { content: "/A Do", uses: ["A"] },
    ],
    xobjects,
  });
  const shared = createScanShared(NO_DEADLINE);
  const first = countPageText(doc, 0, shared);
  assert.equal(first.unknown, true); // 쪽 1 은 B 를 읽을 예산이 없었다
  const second = countPageText(doc, 1, shared);
  assert.equal(second.unknown, false);
  assert.ok(second.visibleTextOps > 0, "A 안의 B 글자를 센다");
});

test("summarizeScan: 자기 /Resources 가 없는 폼을 쪽마다 따로 만든 /Resources 에서 불러도 리소스를 안 쓰면 한 번만 푼다(검토 N12)", async () => {
  // 쪽마다 /Resources 사전이 다르다(sharedResources 아님). 폼 안에 Do 가 없으므로 결과가 리소스와 무관하다
  const bg = { kind: "form", content: `q Q${" ".repeat(MiB)}`, compress: true, noResources: true } as const;
  const scan = await open({
    pages: Array.from({ length: 40 }, () => ({ content: `${IMAGE} /Bg Do`, uses: ["Im1", "Bg"] })),
    xobjects: { Im1: { kind: "image" }, Bg: bg },
  });
  assert.deepEqual(summarizeScan(scan, NO_DEADLINE), { sampled: 40, noText: 40, invisibleOnly: 0, unknown: 0, total: 40 });
  const text = await open({
    pages: Array.from({ length: 40 }, () => ({ content: `/Bg Do ${TEXT}`, uses: ["Bg"] })),
    xobjects: { Bg: bg },
  });
  assert.deepEqual(summarizeScan(text, NO_DEADLINE), { sampled: 40, noText: 0, invisibleOnly: 0, unknown: 0, total: 40 });
});

test("countPageText: 리소스를 실제로 조회한 폼은 쪽 리소스별로 따로 캐시한다(N12 뒤에도 유지)", async () => {
  const doc = await open({
    pages: [
      { content: "/Calls Do", uses: ["Calls", "Im1"] },
      { content: "/Calls Do", uses: ["Calls"] },
      { content: "/Calls Do", uses: ["Calls", "Im1"] },
    ],
    xobjects: { Calls: { kind: "form", content: "/Im1 Do", noResources: true }, Im1: { kind: "image" } },
  });
  const shared = createScanShared(NO_DEADLINE);
  assert.deepEqual([0, 1, 2].map((i) => countPageText(doc, i, shared).imageOps), [1, 0, 1]);
});

/** bytes 를 ASCIIHex 로 */
const hex = (b: Uint8Array): Uint8Array => enc(`${Buffer.from(b).toString("hex")}>`);
const enc = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 0xff);

/** 쪽 하나의 내용 스트림을 원하는 필터·바이트로 바꾼 문서 */
async function openWithRawContent(body: Uint8Array, filter: string | string[] | undefined) {
  const doc = await buildSynthetic({ pages: [{ content: "" }] });
  const ctx = doc.context;
  const ref = ctx.register(ctx.stream(body, filter === undefined ? {} : { Filter: filter }));
  doc.getPage(0).node.set(PDFName.of("Contents"), ref);
  return openDocument(await doc.save({ useObjectStreams: false }));
}

test("countPageText: 필터를 두 겹 이상 쓰면 겹마다 상한을 두고 푼다(가운데 겹이 크면 unknown)", async () => {
  const text = enc(TEXT);
  // 정상: ASCIIHex 안에 Flate
  const ok = await openWithRawContent(hex(new Uint8Array(deflateSync(text))), ["ASCIIHexDecode", "FlateDecode"]);
  assert.equal(countPageText(ok, 0, createScanShared(NO_DEADLINE)).visibleTextOps, 1);
  // 바깥 Flate 가 공백 9MiB 를 내고 안쪽 ASCIIHex 는 공백을 버린다: 최종 결과는 작지만 가운데 겹이 상한을 넘는다
  const middle = new Uint8Array(deflateSync(Buffer.concat([Buffer.alloc(9 * MiB, 0x20), Buffer.from(hex(text))])));
  const bomb = await openWithRawContent(middle, ["FlateDecode", "ASCIIHexDecode"]);
  assert.equal(countPageText(bomb, 0, createScanShared(NO_DEADLINE)).unknown, true);
  // 필터 겹 수 상한
  let layered: Uint8Array = text;
  for (let i = 0; i < SCAN_MAX_FILTERS + 1; i++) layered = hex(layered);
  const many = await openWithRawContent(layered, Array.from({ length: SCAN_MAX_FILTERS + 1 }, () => "ASCIIHexDecode"));
  assert.equal(countPageText(many, 0, createScanShared(NO_DEADLINE)).unknown, true);
  let fits: Uint8Array = text;
  for (let i = 0; i < SCAN_MAX_FILTERS; i++) fits = hex(fits);
  const enough = await openWithRawContent(fits, Array.from({ length: SCAN_MAX_FILTERS }, () => "ASCIIHexDecode"));
  assert.equal(countPageText(enough, 0, createScanShared(NO_DEADLINE)).visibleTextOps, 1);
});

/** Flate 바이트: 길이 0 인 저장 블록 n 개 뒤에 data 를 담은 마지막 저장 블록(풀면 data 만 나온다) */
function emptyBlocksFlate(n: number, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(2 + n * 5 + 5 + data.length + 4);
  out.set([0x78, 0x01]);
  for (let i = 0; i < n; i++) out.set([0x00, 0x00, 0x00, 0xff, 0xff], 2 + i * 5);
  const at = 2 + n * 5;
  out.set([0x01, data.length & 0xff, data.length >> 8, ~data.length & 0xff, (~data.length >> 8) & 0xff], at);
  out.set(data, at + 5);
  return out;
}

test("countPageText: 풀기 전 바이트가 상한을 넘으면 결과가 작아도 unknown(아무것도 내놓지 않는 긴 입력)", async () => {
  const small = await openWithRawContent(emptyBlocksFlate(1000, enc(TEXT)), "FlateDecode");
  assert.equal(countPageText(small, 0, createScanShared(NO_DEADLINE)).visibleTextOps, 1);
  const n = Math.ceil(SCAN_RAW_STREAM_LIMIT / 5) + 1;
  const big = await openWithRawContent(emptyBlocksFlate(n, enc(TEXT)), "FlateDecode");
  assert.equal(countPageText(big, 0, createScanShared(NO_DEADLINE)).unknown, true);
});

test("countPageText: 쪽의 /Parent 가 순환해도 쪽 자신의 /Resources 를 읽고, 물려받은 /Resources 도 찾는다", async () => {
  const doc = await buildSynthetic({ pages: [{ content: IMAGE, uses: ["Im1"] }, { content: IMAGE }], xobjects: withImage });
  const ctx = doc.context;
  const a = ctx.nextRef();
  const b = ctx.nextRef();
  ctx.assign(a, ctx.obj({ Type: "Pages", Parent: b, Kids: [], Count: 0 }));
  ctx.assign(b, ctx.obj({ Type: "Pages", Parent: a, Kids: [], Count: 0 }));
  const [first, second] = doc.getPages();
  first?.node.set(PDFName.of("Parent"), a);
  // 둘째 쪽은 자기 /Resources 가 없고 부모(쪽 트리 뿌리)에서 물려받는다
  second?.node.delete(PDFName.of("Resources"));
  doc.catalog.lookup(PDFName.of("Pages"), PDFDict).set(PDFName.of("Resources"), first?.node.get(PDFName.of("Resources")) as PDFDict);
  const opened = await openDocument(await doc.save({ useObjectStreams: false }));
  assert.deepEqual(countPageText(opened, 0, createScanShared(NO_DEADLINE)), { visibleTextOps: 0, invisibleTextOps: 0, imageOps: 1, unknown: false });
  assert.deepEqual(countPageText(opened, 1, createScanShared(NO_DEADLINE)), { visibleTextOps: 0, invisibleTextOps: 0, imageOps: 1, unknown: false });
});

test("countPageText: 큰 /XObject 사전을 이름 맵으로 바꾸는 중에도 시계를 본다", async () => {
  const doc = await buildSynthetic({ pages: [{ content: "/a Do" }] });
  const ctx = doc.context;
  const xobject = ctx.obj({});
  const img = ctx.register(ctx.stream(Uint8Array.of(0), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  for (let i = 0; i < 20_000; i++) xobject.set(PDFName.of(`x${i}`), img);
  doc.getPage(0).node.set(PDFName.of("Resources"), ctx.obj({ XObject: xobject }));
  const opened = await openDocument(await doc.save({ useObjectStreams: false }));
  // 시계는 부를 때마다 1 씩 간다. 마감을 몇 번의 확인 뒤로 잡으면, 맵을 만드는 동안의 확인에서 걸린다
  let t = 0;
  assert.equal(countPageText(opened, 0, createScanShared({ now: () => ++t, timeLimitMs: 3 })).unknown, true);
  assert.equal(countPageText(opened, 0, createScanShared(NO_DEADLINE)).unknown, false);
});

test("summarizeScan: 문서에서 실제로 푸는 서로 다른 스트림 수에 상한이 있다(같은 스트림은 한 번만 푼다)", async () => {
  const perPage = SCAN_MAX_CONTENT_STREAMS;
  const pages = Math.ceil((SCAN_DOC_DECODE_LIMIT + 1) / perPage);
  // 쪽마다 서로 다른 작은 스트림 512개: 마지막 쪽에서 상한을 넘는다
  const distinct = await open({ pages: Array.from({ length: pages }, () => ({ content: Array.from({ length: perPage }, () => "q Q") })) });
  const sum = summarizeScan(distinct, NO_DEADLINE);
  assert.equal(sum.unknown, 1);
  assert.equal(sum.noText, pages - 1);
});

test("summarizeScan: 여러 쪽이 같은 내용 스트림을 가리키면 한 번만 풀지만 예산은 쪽마다 뺀다", async () => {
  const doc = await buildSynthetic({ pages: Array.from({ length: 12 }, () => ({ content: "" })) });
  const ctx = doc.context;
  const shared = ctx.register(ctx.stream(new Uint8Array(deflateSync(Buffer.from(padded(3 * MiB)))), { Filter: "FlateDecode" }));
  for (const p of doc.getPages()) p.node.set(PDFName.of("Contents"), ctx.obj(Array.from({ length: 1 }, () => shared)));
  const opened = await openDocument(await doc.save({ useObjectStreams: false }));
  // 쪽마다 3MiB 를 쓰므로 문서 예산(24MiB)으로 8쪽만 읽는다 — 캐시가 있어도 전과 같은 판정
  const fits = Math.floor(SCAN_DOC_BYTE_BUDGET / (3 * MiB + TEXT.length));
  assert.deepEqual(summarizeScan(opened, NO_DEADLINE), { sampled: 12, noText: 0, invisibleOnly: 0, unknown: 12 - fits, total: 12 });
});

test("summarizeScan: 모든 쪽의 /Contents 512개가 같은 압축 스트림 하나를 가리켜도 금방 끝난다", async () => {
  const doc = await buildSynthetic({ pages: Array.from({ length: 100 }, () => ({ content: "" })) });
  const ctx = doc.context;
  const one = ctx.register(ctx.stream(new Uint8Array(deflateSync(Buffer.from("q Q"))), { Filter: "FlateDecode" }));
  const contents = ctx.register(ctx.obj(Array.from({ length: SCAN_MAX_CONTENT_STREAMS }, () => one)));
  for (const p of doc.getPages()) p.node.set(PDFName.of("Contents"), contents);
  const opened = await openDocument(await doc.save({ useObjectStreams: false }));
  const stop = watchDecoders(pdfOf(opened).context);
  // 전에는 풀기 5만 번(번마다 수십 µs)으로 마감에 걸렸다
  assert.deepEqual(summarizeScan(opened, NO_DEADLINE), { sampled: 100, noText: 100, invisibleOnly: 0, unknown: 0, total: 100 });
  // 벽시계(1초) 대신 푼 스트림 수 — 같은 스트림은 한 번만(과제 16 A-3)
  assert.ok(stop().decoders <= 1);
});

/** 캐시에 든 바이트: 실제 길이 합과 붙든 버퍼 크기 합 */
function cacheFootprint(shared: ReturnType<typeof createScanShared>): { length: number; buffers: number } {
  let length = 0;
  let buffers = 0;
  for (const outcome of shared.decoded.values()) {
    if (!("bytes" in outcome)) continue;
    length += outcome.bytes.length;
    buffers += outcome.bytes.buffer.byteLength;
  }
  return { length, buffers };
}

test("countPageText: 풀어 둔 스트림 캐시는 결과 크기만큼만 붙든다(풀기 버퍼 전체를 붙들지 않는다, 검토 N13)", async () => {
  const pages = Array.from({ length: 60 }, (_, i) => ({ content: [`BT (${i}a) Tj ET`, `(${i}b) Tj`, `q Q ${i}`], compress: true }));
  const doc = await open({ pages });
  const shared = createScanShared(NO_DEADLINE);
  for (let i = 0; i < pages.length; i++) assert.equal(countPageText(doc, i, shared).visibleTextOps, 2);
  const { length, buffers } = cacheFootprint(shared);
  assert.ok(length > 0);
  assert.equal(buffers, length, `버퍼 ${buffers} 바이트, 실제 ${length} 바이트`);
});

test("countPageText: 풀어 둔 스트림 캐시 전체 크기에 상한이 있고, 넘어도 판정은 같다", async () => {
  // 1MiB 로 풀리는 서로 다른 스트림 20개(합 20MiB, 문서 예산 안)
  const pages = Array.from({ length: 20 }, () => ({ content: padded(MiB), compress: true }));
  const doc = await open({ pages });
  const shared = createScanShared(NO_DEADLINE);
  for (let i = 0; i < pages.length; i++) assert.deepEqual(countPageText(doc, i, shared), { visibleTextOps: 1, invisibleTextOps: 0, imageOps: 0, unknown: false });
  const { buffers } = cacheFootprint(shared);
  assert.ok(buffers <= SCAN_DECODE_CACHE_BYTE_LIMIT, `${buffers}`);
  assert.ok(buffers > 0);
});
