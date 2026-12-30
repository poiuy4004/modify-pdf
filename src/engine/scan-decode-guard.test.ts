// 2·3단계의 내용 스트림 풀기(스캔 판정 scan-detect·감싸기 content-balance·자원 정리 build-walk-budget)도 압축 블록 하나가 상한과 무관하게
// 끝까지 풀리지 않는다(4단계 A 과제 16 A-2 — 과제 3 우려 1). 결과는 고치기 전과 같아야 한다: 상한을 넘으면 길이 limit + 1 의 결과(부르는 쪽이
// 길이로 "너무 큼"을 안다), 가운데 겹이 넘으면 던진다. 단언은 벽시계가 아니라 풀개가 실제로 잡은 버퍼로 한다(test-support/decode-bombs.ts).
// 재기(과제 16, 고치기 전): 3.25MB 블록 하나(516MB 로 풀림)를 스캔 판정 상한 4MiB 로 풀어도 버퍼 512MB·RSS +926MB·357ms, 감싸기·자원 정리
// (상한 64MiB)도 512MB·RSS +990MB. 원본 상한(스캔 8MiB·감싸기 64MiB)까지 키우면 1.3GB·10GB 로 풀린다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { DECODE_GUARD_SLACK, decodeCapped } from "./scan-decode.ts";
import { decodeContentStream } from "./content-balance.ts";
import { PRUNE_STREAM_BYTE_LIMIT, WalkBudget } from "./build-walk-budget.ts";
import { oneBlockBomb, watchDecoders } from "./test-support/decode-bombs.ts";

/** 풀개 하나가 상한 cap 까지 풀 때 잡을 수 있는 버퍼(요청의 2의 거듭제곱 — 많아야 두 배) */
const heldFor = (cap: number): number => 2 * (cap + 1 + DECODE_GUARD_SLACK);

/** run 을 부르는 동안 풀개가 잡은 버퍼 합과, 결과 또는 던진 것 */
function measured<T>(ctx: PDFContext, run: () => T): { held: number; value?: T; error?: unknown } {
  const stop = watchDecoders(ctx);
  try {
    const value = run();
    return { held: stop().held, value };
  } catch (error) {
    return { held: stop().held, error };
  }
}

async function bombStream(n: number, filter: string | string[] = "FlateDecode", data?: Uint8Array) {
  const doc = await PDFDocument.create();
  return { ctx: doc.context, s: doc.context.stream(data ?? oneBlockBomb(n), { Filter: filter }) };
}

test("상한 밖의 블록 하나(약 26MB): 선택 없는 decodeCapped 는 상한 근처에서 멈추고, 결과는 고치기 전처럼 길이 limit + 1", async () => {
  const { ctx, s } = await bombStream(100_000); // 162KB → 25.8MB, 블록 하나
  const limit = 64 * 1024;
  const { held, value } = measured(ctx, () => decodeCapped(s, limit));
  assert.equal(value?.length, limit + 1);
  // 고치기 전: 32MiB 버퍼(블록 전체)
  assert.ok(held <= heldFor(limit), `버퍼 ${held}`);
});

test("상한 안의 스트림은 그대로 다 풀린다(멈춤 장치가 정상 입력을 자르지 않는다)", async () => {
  const { s } = await bombStream(200); // 51,601바이트
  const out = decodeCapped(s, 64 * 1024);
  assert.equal(out.length, 258 * 200 + 1);
  assert.ok(out.every((b) => b === 0x41));
});

test("두 겹의 가운데 겹이 블록 하나로 커지면 가운데 상한 근처에서 멈추고 던진다 — 가운데에서 푼 양은 상한 + 1 로 알린다", async () => {
  const hex = new TextEncoder().encode(`${Array.from(oneBlockBomb(100_000), (b) => b.toString(16).padStart(2, "0")).join("")}>`);
  const { ctx, s } = await bombStream(0, ["ASCIIHexDecode", "FlateDecode", "ASCIIHexDecode"], hex);
  const charged: number[] = [];
  const { held, error } = measured(ctx, () => decodeCapped(s, 1024, (n) => charged.push(n), 1024 * 1024));
  assert.ok(error instanceof RangeError, String(error));
  // 첫 겹(ASCIIHex — 원본 그대로 약 162KB), 둘째 겹(Flate)은 상한 1MiB 에서 멈춤
  assert.deepEqual(charged.slice(1), [1024 * 1024 + 1]);
  assert.ok(held <= heldFor(1024 * 1024) * 2, `버퍼 ${held}`); // 고치기 전: 32MiB
});

test("감싸기(decodeContentStream)·자원 정리(WalkBudget)도 64MiB 상한 근처에서 멈춘다(블록 하나 155MB)", async () => {
  const { ctx, s } = await bombStream(600_000); // 975KB → 154.8MB
  for (const [name, run] of [["감싸기", () => decodeContentStream(s)], ["자원 정리", () => new WalkBudget().decode(s)]] as const) {
    const { held, error } = measured(ctx, run);
    assert.ok(error instanceof RangeError, `${name}: ${String(error)}`);
    // 고치기 전: 256MiB 버퍼
    assert.ok(held <= heldFor(PRUNE_STREAM_BYTE_LIMIT), `${name} 버퍼 ${held}`);
  }
});

test("상한을 넘은 결과의 길이는 고치기 전과 같다 — 여러 블록으로 나뉜 큰 스트림(zlib)과 블록 하나가 같은 길이를 낸다", async () => {
  const many = deflateSync(new Uint8Array(3 * 1024 * 1024).fill(0x41)); // 블록 여럿
  const { s: a } = await bombStream(0, "FlateDecode", many);
  const { s: b } = await bombStream(20_000);
  assert.equal(decodeCapped(a, 4096).length, 4097);
  assert.equal(decodeCapped(b, 4096).length, 4097);
});
