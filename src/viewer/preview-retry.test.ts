import { test } from "node:test";
import assert from "node:assert/strict";
import { EngineError } from "../engine/errors.ts";
import { retryOnceOnTransient } from "./preview-retry.ts";

const buf = new ArrayBuffer(1);

test("cancelled 로 끝나면(부른 쪽이 끊지 않았는데) 한 번 다시 요청한다", { timeout: 2000 }, async () => {
  let n = 0;
  const make = retryOnceOnTransient(() => (++n === 1 ? Promise.reject(new EngineError("cancelled", "취소")) : Promise.resolve(buf)));
  assert.equal(await make(new AbortController().signal), buf);
  assert.equal(n, 2);
});

test("source-missing 으로 끝나도 한 번 다시 요청한다", { timeout: 2000 }, async () => {
  let n = 0;
  const make = retryOnceOnTransient(() => (++n === 1 ? Promise.reject(new EngineError("source-missing", "세션에 없는 원본을 가리킵니다")) : Promise.resolve(buf)));
  assert.equal(await make(new AbortController().signal), buf);
  assert.equal(n, 2);
});

// 검토 M5: "재시도 무한" 변이에서 멈추지 않고 실패하게 — 다섯 번째부터는 일시적이지 않은 오류를 던지고(무한 되풀이도 끝난다),
// 시험마다 시간 한도를 둔다
test("되풀이되면 두 번째 오류를 그대로 던진다(에러 상태) — 다시 요청은 꼭 한 번", { timeout: 2000 }, async () => {
  let n = 0;
  const make = retryOnceOnTransient(() => {
    n += 1;
    if (n >= 5) return Promise.reject(new EngineError("internal", "다섯 번째 — 무한 되풀이"));
    return Promise.reject(new EngineError("cancelled", `취소 ${n}`));
  });
  await assert.rejects(make(new AbortController().signal), /취소 2/);
  assert.equal(n, 2);
});

test("다른 오류·부른 쪽이 끊은 취소는 다시 요청하지 않는다", { timeout: 2000 }, async () => {
  let n = 0;
  const unwritable = retryOnceOnTransient(() => {
    n += 1;
    return Promise.reject(new EngineError("object-unwritable", "못 씀"));
  });
  await assert.rejects(unwritable(new AbortController().signal), /못 씀/);
  assert.equal(n, 1);
  const abort = new AbortController();
  let m = 0;
  const cancelled = retryOnceOnTransient(() => {
    m += 1;
    abort.abort();
    return Promise.reject(new EngineError("cancelled", "취소"));
  });
  await assert.rejects(cancelled(abort.signal));
  assert.equal(m, 1);
});
