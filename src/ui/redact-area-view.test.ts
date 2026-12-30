// 5단계 B1 과제 11b: 영역 층·「이 쪽의 가리기」 목록의 영역 상태(D20·D21) — 적용 전/적용됨/막힘과 까닭, 미리보기 막힘 기억(redactFaults)
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockReasonText, REDACT_AREA_TEXT, redactRemoveLabel } from "../app/redact-text.ts";
import type { Redaction } from "../core/redactions.ts";
import { areaViews, neighborAfterRemove } from "./redact-area-view.ts";
import { removeArea } from "./redact-edit.ts";
import { redactHarness } from "./test-support/redact-harness.ts";
import { redactFaults, redactFocus, showRedactReasons } from "./redact-bridge.ts";
import { REDACT_TOOL_TEXT } from "../app/redact-text.ts";

const area = (id: number, applied = false): Redaction => ({ id, rect: [0, 0, 10, 10], applied, origin: "drawn" });

test("areaViews: 적용 전 영역의 막힘은 앱 기억, 적용된 영역의 막힘은 미리보기 막힘 — 번호는 쪽 안 차례", () => {
  const views = areaViews([area(1), area(3), area(4, true), area(5, true)], { 3: "pattern", 4: "form" }, new Map([[5, "glyph-width"]]));
  assert.deepEqual(views.map((v) => [v.n, v.status, v.reason]), [
    [1, REDACT_AREA_TEXT.pending, null],
    [2, REDACT_AREA_TEXT.blocked, "pattern"],
    [3, REDACT_AREA_TEXT.applied, null],
    [4, `${REDACT_AREA_TEXT.applied} — ${REDACT_AREA_TEXT.blocked}`, "glyph-width"],
  ]);
  assert.equal(views[1]!.label, "가리기 영역 2 — 막힘");
  assert.equal(views[1]!.reasonText, blockReasonText("pattern"));
  assert.equal(views[0]!.reasonText, null);
});

test("redactFaults: 그 쪽 영역만 담고, 같은 내용이면 알리지 않으며, null 이면 뺀다", () => {
  let n = 0;
  const off = redactFaults.subscribe(() => void (n += 1));
  const fault = { pages: [{ page: "p", areas: [{ id: 2, reason: "form" as const }] }, { page: "q", areas: [{ id: 1, reason: "pattern" as const }] }] };
  redactFaults.set("p", fault);
  assert.deepEqual([...redactFaults.get("p")], [[2, "form"]]);
  const same = redactFaults.get("p");
  redactFaults.set("p", { pages: [{ page: "p", areas: [{ id: 2, reason: "form" }] }] });
  assert.equal(redactFaults.get("p"), same, "같은 내용 — 같은 지도");
  assert.equal(n, 1);
  redactFaults.set("p", null);
  assert.equal(redactFaults.get("p").size, 0);
  assert.equal(n, 2);
  redactFaults.set("p", { pages: [] });
  assert.equal(n, 2, "없던 것을 빼도 알리지 않는다");
  off();
});

test("redactFocus: 부탁은 하나, 받은 부탁만 비운다(그사이 새 부탁은 남는다)", () => {
  redactFocus.ask("p", 2);
  const first = redactFocus.get()!;
  redactFocus.ask("p", 3);
  redactFocus.done(first);
  assert.deepEqual({ ...redactFocus.get()!, seq: 0 }, { page: "p", id: 3, seq: 0 });
  redactFocus.done(redactFocus.get()!);
  assert.equal(redactFocus.get(), null);
});

test("(수정 1차) 목록 [지우기]: 이름은 적용 전 「지우기」, 적용됨 「적용 되돌리기」 — 지운 뒤 포커스는 다음 줄, 없으면 앞 줄, 마지막이면 문서 영역(null)", () => {
  assert.equal(redactRemoveLabel(2, false), "가리기 영역 2 지우기");
  assert.equal(redactRemoveLabel(3, true), "가리기 영역 3 적용 되돌리기");
  assert.equal(neighborAfterRemove([1, 4, 7], 4), 7);
  assert.equal(neighborAfterRemove([1, 4, 7], 7), 4);
  assert.equal(neighborAfterRemove([5], 5), null);
  assert.equal(neighborAfterRemove([1, 2], 9), null, "없는 영역");
});

test("(수정 1차) 목록 [지우기]가 부르는 removeArea: 적용 전은 지웠다고 읽고, 적용된 영역은 적용 되돌림(redact-remove — 알림은 리듀서), 막혔으면 까닭만", () => {
  const t = redactHarness({ areas: [{ rect: [0, 0, 50, 50] }, { rect: [100, 100, 200, 200], applied: true }] });
  const [pending, applied] = t.areas();
  const said: string[] = [], refused: string[] = [];
  const tell = { say: (s: string) => void said.push(s), refuse: (s: string) => void refused.push(s) };
  assert.equal(removeArea(t.ctx.host as never, "p", applied!.id, tell), true);
  assert.deepEqual(said, [], "되돌림 알림은 리듀서 몫");
  assert.equal(removeArea(t.ctx.host as never, "p", pending!.id, tell), true);
  assert.deepEqual(said, [REDACT_AREA_TEXT.removed]);
  assert.deepEqual(t.sent.map((a) => a.type), ["redact-remove", "redact-remove"]);
  assert.equal(t.areas().length, 0);
  const b = redactHarness({ areas: [{ rect: [0, 0, 50, 50] }], blocked: "보기 전용" });
  assert.equal(removeArea(b.ctx.host as never, "p", b.areas()[0]!.id, tell), false);
  assert.deepEqual(refused, ["보기 전용"]);
});

/** [까닭 보기] 시험용 가짜 개체 편집(고름·도구 기록) */
function reasonsHost(blocked: () => string | null = () => null) {
  const log: string[] = [];
  return {
    log,
    host: {
      objects: { blockReason: blocked, select: (page: string | null, ids: readonly string[]) => void log.push(`select ${page} ${ids.length}`), setTool: (t: string) => void log.push(`tool ${t}`) },
      report: (text: string) => void log.push(`report ${text}`),
    } as never,
  };
}
const FAULT = { pages: [{ page: "p", areas: [{ id: 4, reason: "form" as const }] }] };

test("(수정 1차) [까닭 보기]: 덩어리를 받으면 고름을 풀고 도구를 켠 뒤 막힌 줄로 부탁 — 남는 부탁이 없게", async () => {
  const { log, host } = reasonsHost();
  let fell = 0;
  assert.equal(showRedactReasons(host, "p", FAULT, () => void (fell += 1), () => Promise.resolve()), true);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(log, ["select null 0", "tool redact"]);
  assert.deepEqual({ ...redactFocus.get()!, seq: 0 }, { page: "p", id: 4, seq: 0 });
  assert.equal(fell, 0);
  redactFocus.done(redactFocus.get()!);
});

test("(수정 1차) [까닭 보기]: 덩어리 받기 실패면 알리고 그 자리에 펼친다(부탁 없음), 편집이 막혔으면 false", async () => {
  const { log, host } = reasonsHost();
  let fell = 0;
  assert.equal(showRedactReasons(host, "p", FAULT, () => void (fell += 1), () => Promise.reject(new Error("x"))), true);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(log, [`report ${REDACT_TOOL_TEXT.loadFailed}`]);
  assert.equal(fell, 1);
  assert.equal(redactFocus.get(), null);
  const blocked = reasonsHost(() => "보기 전용");
  assert.equal(showRedactReasons(blocked.host, "p", FAULT, () => {}, () => Promise.resolve()), false);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(blocked.log, []);
});
