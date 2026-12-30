// pdf-lib 읽기 기록(parse-watch.ts): 정의 수·고른 자리·트레일러 수를 바르게 세고, 읽기가 끝나면 갈고리를 걷는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPdf } from "./load.ts";
import { watchParses } from "./parse-watch.ts";
import type { ParseLog } from "./parse-watch.ts";
import { bytesToText } from "./test-support/adversarial-encrypt.ts";
import { allowedDoc, blockedDoc } from "./test-support/duplicate-objects.ts";

async function watched(bytes: Uint8Array, password?: string): Promise<{ log: ParseLog; logs: readonly ParseLog[]; pdf: Awaited<ReturnType<typeof loadPdf>> }> {
  const watch = watchParses(bytes);
  const pdf = await loadPdf(bytes, password).finally(() => watch.stop());
  const log = watch.logs.find((l) => l.context === pdf.context);
  assert.ok(log !== undefined);
  return { log, logs: watch.logs, pdf };
}

test("증분 갱신: 같은 번호의 정의 둘을 세고, 뒤의 것(파일에 그대로 놓인)의 머리 자리를 고른다. 트레일러 둘", async () => {
  const bytes = await allowedDoc("inc-table");
  const { log } = await watched(bytes);
  const five = log.objects.get(5);
  assert.equal(five?.count, 2);
  assert.deepEqual(five?.picks.get(0), { at: bytesToText(bytes).lastIndexOf("5 0 obj"), stream: -1, complete: true });
  assert.equal(log.objects.get(1)?.count, 1);
  assert.equal(log.trailers, 2);
  assert.equal(log.broken, false);
});

test("객체 스트림 안의 정의는 그 객체 스트림의 번호·머리 자리로 기록한다", async () => {
  const bytes = await blockedDoc("objstm-shadow");
  const { log } = await watched(bytes);
  const three = log.objects.get(3);
  assert.equal(three?.count, 2);
  assert.deepEqual(three?.picks.get(0), { at: bytesToText(bytes).lastIndexOf("9 0 obj"), stream: 9, complete: true });
  assert.equal(log.objects.get(9)?.count, 1);
});

test("읽기가 끝나면 갈고리를 걷는다(뒤의 assign·trailerInfo 대입은 기록하지 않는다)", async () => {
  const { log, pdf } = await watched(await allowedDoc("inc-table"));
  assert.equal(Object.hasOwn(pdf.context, "assign"), false);
  const desc = Object.getOwnPropertyDescriptor(pdf.context, "trailerInfo");
  assert.ok(desc !== undefined && "value" in desc);
  const before = log.objects.size;
  pdf.context.register(pdf.context.obj({}));
  pdf.context.trailerInfo = { ...pdf.context.trailerInfo };
  assert.equal(log.objects.size, before);
  assert.equal(log.trailers, 2);
});

test("암호 문서는 두 번 읽는다 — 돌려받은 문서의 context 와 같은 기록을 고른다", async () => {
  const { logs, log } = await watched(await blockedDoc("T13a"), "");
  assert.equal(logs.length, 2);
  assert.equal(log, logs[1]);
});

test("지켜보지 않는 바이트의 읽기는 기록하지 않는다", async () => {
  const bytes = await allowedDoc("inc-table");
  const watch = watchParses(bytes.slice());
  await loadPdf(bytes, undefined);
  watch.stop();
  assert.equal(watch.logs.length, 0);
});

test("트레일러는 읽기가 끝난 순간의 값을 남긴다(푼 문서의 PDFDocument 가 /Encrypt 를 지워도)", async () => {
  const { log, pdf } = await watched(await allowedDoc("inc-encrypted"), "");
  assert.equal(pdf.context.trailerInfo.Encrypt, undefined);
  assert.match(log.trailer?.Encrypt ?? "", /^\d+ 0 R$/);
  assert.equal(log.trailers, 2);
});
