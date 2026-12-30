// 5단계 B3 과제 10: [찾은 대체 글 지우기](계획 D17) — 적용 영역이 있는 상태를 저장(build)한 바이트를 본다.
// 구조 요소는 그 열쇠만 지우고(요소는 둔다), 쪽 내용의 BDC·DP 인라인 사전은 그 열쇠·값을 뺀 쪽 내용 사본으로, /Properties 이름 사전은
// 열쇠를 뺀 사본과 새 이름으로(그 사전을 쓰는 결과 쪽마다) 바꾼다. 폼 안 대체 글은 남기고 altKept 로 센다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName } from "@cantoo/pdf-lib";
import type { DocState } from "../core/doc-state.ts";
import { NO_SCRUBS } from "../core/scrubs.ts";
import { readPageContent } from "./page-content.ts";
import { appearsAnywhere, appearsAnywhereMany } from "./test-support/leak-search.ts";
import { built } from "./test-support/line-session.ts";
import { redactSession, reopen, withArea } from "./test-support/redact-docs.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { altDoc, OTHER, PLANT, SCRUB_AREA, SCRUB_TERMS } from "./test-support/scrub-docs.ts";

const altOn = (state: DocState): DocState => ({ ...withArea(state, "a:0", SCRUB_AREA), scrubs: { ...NO_SCRUBS, altText: true, terms: SCRUB_TERMS } });
const text = (b: Uint8Array): string => Buffer.from(b).toString("latin1");

async function saved(form: boolean) {
  const t = await redactSession(await altDoc(form));
  const r = built(await t.build(altOn(t.state)));
  return { t, bytes: new Uint8Array(r.bytes) };
}

test("altText 켬: 구조 요소는 /Alt 만 빠지고 남는다, 두 쪽 내용에 심은 글이 없고 이름 사전 P0 은 원본에서 열쇠가 빠진다, 저장 바이트 어디에도 없다", async () => {
  const { bytes } = await saved(false);
  const doc = await reopen(bytes);
  const c = doc.context;
  const elem = doc.catalog.lookup(PDFName.of("StructTreeRoot"), PDFDict).lookup(PDFName.of("K"), PDFDict);
  assert.deepEqual([elem.has(PDFName.of("Alt")), elem.has(PDFName.of("Lang"))], [false, true]);
  const p0 = doc.getPage(0).node.Resources()!.lookup(PDFName.of("Properties"), PDFDict).lookup(PDFName.of("P0"), PDFDict);
  assert.deepEqual([p0.has(PDFName.of("ActualText")), p0.has(PDFName.of("Lang"))], [false, true], "이름 사전 원본에서 그 열쇠만 빠진다(고침 1 C1)");
  for (const i of [0, 1]) {
    const content = text(readPageContent(c, doc.getPage(i).node)!.bytes);
    assert.equal(content.includes(PLANT), false, `${i + 1}쪽 내용에 남음`);
    assert.match(content, /\/Span \/P0 BDC/, "이름은 그대로 둔다(사본·새 이름 없음)");
  }
  const first = text(readPageContent(c, doc.getPage(0).node)!.bytes);
  assert.match(first, /<<\s*\/MCID 0\s+\/Lang \(ko\)\s*>>\s*BDC/, "인라인 사전의 다른 열쇠는 그대로");
  assert.match(first, /<<\s*>>\s*DP/);
  assert.deepEqual([...(await appearsAnywhereMany(bytes, plantedForms(PLANT)))], [], "심은 글이 저장 바이트에 남았다");
});

test("altText 켬 + 폼 안 대체 글(걸리지 않는 말 OTHER 로 심음): 폼 안 글은 남는다 — 지우지 않는 곳", async () => {
  const { bytes } = await saved(true);
  assert.equal(await appearsAnywhere(bytes, OTHER), true);
  assert.deepEqual([...(await appearsAnywhereMany(bytes, plantedForms(PLANT)))], []);
});

test("줄 읽기는 지우기의 영향을 받지 않는다(과제 3 가정) — 저장 뒤 원본의 줄 정보가 저장 전과 같다", async () => {
  const t = await redactSession(await altDoc());
  const ask = async () => {
    const r = await t.ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] });
    assert.equal(r.ok, true, JSON.stringify(r));
    return JSON.stringify((r as unknown as { result: unknown }).result);
  };
  const before = await ask();
  built(await t.build(altOn(t.state)));
  assert.equal(await ask(), before);
});
