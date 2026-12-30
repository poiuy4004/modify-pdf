// 가린 그림(5단계 B1 과제 8 — 계획 D28·M2): 그림 목록 요청이 적용 영역(쪽 공간)과 그 쪽의 그림 편집을 실어 오면, 지금 자리(편집을 넣은 결과 행렬)가
// 영역에 걸친 그리기는 아무것도 할 수 없다(transform none·remove·replace 거짓·why redacted).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName, type PDFDocument } from "@cantoo/pdf-lib";
import type { ImageDrawList } from "../core/image-draw-info.ts";
import type { EngineResponse } from "./protocol.ts";
import { lineSession } from "./test-support/line-session.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";

const REDACTED = { transform: "none", remove: false, replace: false, why: "redacted" };

async function opened(contents: readonly string[], tweak?: (doc: PDFDocument) => void) {
  const doc = await buildSynthetic({ pages: contents.map((content) => ({ content, uses: ["Im0"] })), xobjects: { Im0: { kind: "image" } } });
  tweak?.(doc);
  return lineSession(await doc.save({ useObjectStreams: false }));
}
const listIn = (r: EngineResponse): ImageDrawList => {
  assert.equal(r.ok, true, JSON.stringify(r));
  return (r as unknown as { result: ImageDrawList }).result;
};
const draws = (extra: Record<string, unknown> = {}) => ({ type: "image-draws", sourceId: "a", index: 0, ...extra });
// 그림 0 은 x 10~60 · y 20~50, 그림 1 은 x 200~240 · y 200~240
const PAGE = "q 50 0 0 30 10 20 cm /Im0 Do Q q 40 0 0 40 200 200 cm /Im0 Do Q";

test("image-draws: 적용 영역에 걸친 그리기만 redacted, 영역이 없거나 빈 목록이면 지금과 같다", async () => {
  const { ask } = await opened([PAGE]);
  const plain = listIn(await ask(draws()));
  assert.deepEqual(listIn(await ask(draws({ redactions: [] }))), plain);
  const list = listIn(await ask(draws({ redactions: [[0, 0, 30, 30]] })));
  assert.deepEqual(list.draws[0]!.abilities, REDACTED);
  assert.deepEqual(list.draws[1]!, plain.draws[1]!);
  // 능력 밖의 값(지문·행렬)은 그대로 — 판정·편집 값이 같은 그리기를 가리킨다
  assert.deepEqual({ ...list.draws[0]!, abilities: null }, { ...plain.draws[0]!, abilities: null });
});

test("image-draws: 판정은 그림 편집을 넣은 지금 자리로 — 옮겨 들어온 그림은 막고, 옮겨 나간 그림은 막지 않는다(D28)", async () => {
  const { ask } = await opened([PAGE]);
  const print = listIn(await ask(draws())).draws[0]!.print;
  const moved = [{ draw: 0, print, delta: [1, 0, 0, 1, 300, 0] }]; // x 310~360
  assert.equal(listIn(await ask(draws({ redactions: [[0, 0, 30, 30]], images: moved }))).draws[0]!.abilities.why, undefined);
  assert.deepEqual(listIn(await ask(draws({ redactions: [[320, 25, 330, 35]], images: moved }))).draws[0]!.abilities, REDACTED);
  // 지운 그림도 그 자리로 본다(되돌리면 다시 그 자리에 그려진다)
  const removed = [{ draw: 0, print, removed: true }];
  assert.deepEqual(listIn(await ask(draws({ redactions: [[0, 0, 30, 30]], images: removed }))).draws[0]!.abilities, REDACTED);
});

test("image-draws: 영역은 쪽 공간 — 엔진이 쪽 상자 원점을 더한다(M2)", async () => {
  const { ask } = await opened(["q 50 0 0 30 110 120 cm /Im0 Do Q"], (doc) => doc.getPage(0).node.set(PDFName.of("MediaBox"), doc.context.obj([100, 100, 712, 892])));
  assert.deepEqual(listIn(await ask(draws({ redactions: [[0, 0, 30, 30]] }))).draws[0]!.abilities, REDACTED);
  assert.equal(listIn(await ask(draws({ redactions: [[110, 120, 130, 130]] }))).draws[0]!.abilities.why, undefined);
});

test("image-draws: 영역·그림 편집의 꼴이 틀리면 MALFORMED", async () => {
  const { ask } = await opened([PAGE]);
  for (const extra of [{ redactions: [[0, 0, 1]] }, { redactions: [[0, 0, 30, 30]], images: [{ draw: -1 }] }, { redactions: 5 }]) {
    assert.equal((await ask(draws(extra))).ok, false, JSON.stringify(extra));
  }
});
