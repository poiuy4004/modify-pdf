// 글 패치와 그림 패치의 겹침(5단계 A — 계획 D12′): avoidImages 의 진행 보장(최종 검토 엔진 M1).
// 겹침이 남았는데 겹치게 한 줄을 하나도 고르지 못하면(culprits 가 새 줄을 내지 않음) 같은 계산을 끝없이 되풀이하지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ApplyResult } from "./line-apply.ts";
import { avoidImages } from "./image-edit-overlap.ts";
import type { Patch } from "./line-patch.ts";
import type { PageView } from "./line-shelf.ts";
import type { LineEditInput } from "./protocol.ts";

const IMAGE: readonly Patch[] = [{ start: 10, end: 12, bytes: new Uint8Array(0) }];
const CLASH: Patch = { start: 11, end: 11, bytes: Uint8Array.of(0x20) };
const VIEW = { model: { content: new Uint8Array(0), read: {} }, rotation: 0, annots: [], duplicate: false } as unknown as PageView;
type Computed = { readonly view: PageView; readonly result: ApplyResult | null };
const EDITS: readonly LineEditInput[] = [{ line: 0, print: "p0", text: "a" }, { line: 1, print: "p1", text: "b" }];

/** 패치는 그림과 겹치지만 계획도 받아진 편집도 없는 결과 — culprits 가 아무 줄도 내지 못한다(지금 코드로는 일어나지 않아야 하는 꼴) */
const stuck = (n: number): ApplyResult =>
  ({ content: new Uint8Array(0), patches: [CLASH], outcomes: Array.from({ length: n }, () => ({ ok: false, reason: "print-mismatch" })), after: {}, plans: [] }) as unknown as ApplyResult;

test("avoidImages: 겹치게 한 줄을 고르지 못하면 남은 편집을 모두 image-overlap 으로 빼고 끝낸다(M1 진행 보장)", async () => {
  let calls = 0;
  const r = await avoidImages<Computed>({ view: VIEW, result: stuck(2) }, EDITS, IMAGE, async (rest) => {
    calls++;
    assert.deepEqual(rest, []); // 한 번에 남은 편집 모두
    return { view: VIEW, result: null };
  });
  assert.equal(calls, 1);
  assert.deepEqual(r.result!.outcomes, [{ ok: false, reason: "image-overlap" }, { ok: false, reason: "image-overlap" }]);
});

test("avoidImages: 남은 편집이 없는데도 겹침이 남으면(계산이 어긋남) 멈추지 않고 오류로 끝난다", async () => {
  let calls = 0;
  await assert.rejects(
    avoidImages<Computed>({ view: VIEW, result: stuck(2) }, EDITS, IMAGE, async (rest) => {
      calls++;
      return { view: VIEW, result: stuck(rest.length) };
    }),
  );
  assert.equal(calls, 1);
});
