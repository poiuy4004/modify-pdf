// 5단계 B3 과제 17 고침 2 N8: 합성 B3 문서의 판정 넷(r1~r4)이 모두 PASS 다 — 검증기 민감도 변이(redact-mutation-list-b3.mjs R72~)가 이 시험을 잡을 시험으로 쓴다.
// 엔진 한 곳을 망가뜨리면(위젯 /AP 지우기·걸이 문·말 걸린 /Info 공유 글 비우기·XMP 주인 끊기·/ModDate 빼기) 합성 판정이 FAIL 해 이 시험이 실패해야 한다.
// 최종 고침(T17 m3): 기준마다 시험을 나눠(이름 "합성 B3 rN") 변이마다 실패해야 할 기준을 변이 목록의 expect 로 고정한다 — 예외나 다른 기준의 실패로 잡힌 것으로 세지 않게.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { engineSession } from "./object-session.mjs";
import { b3Synthetic } from "./redact-b3-synthetic-run.mjs";
import { B3_SYNTHETIC_NAME, syntheticB3Doc } from "./redact-synthetic-b3.mjs";

const workDir = mkdtempSync(join(tmpdir(), "b3-syn-test-"));
let r = null, error = null;
before(async () => {
  try { r = await b3Synthetic(engineSession(), await syntheticB3Doc(), { name: B3_SYNTHETIC_NAME, workDir }); } catch (e) { error = e; }
}, { timeout: 300_000 });
after(() => rmSync(workDir, { recursive: true, force: true }));

test("합성 B3 실행이 예외 없이 끝난다", () => assert.equal(error, null, String(error?.stack ?? error)));
for (const k of ["r1", "r2", "r3", "r4"]) {
  test(`합성 B3 ${k} 가 PASS`, () => {
    assert.ok(r !== null, "실행 결과 없음");
    assert.equal(r.criteria?.[k]?.status, "PASS", `${k}: ${r.criteria?.[k]?.reason ?? r.fail ?? "결과 없음"}`);
  });
}
