// 5단계 B3 최종 고침(엔진 M4): 스트림이 아닌 /Metadata(깨진 문서)는 읽지 못한 XMP 로 세고(0 으로 세지 않는다 — GC17), 문서 정보 지우기가
// 카탈로그 열쇠만 떼어도 걸이가 쓸기를 한 번 돌아 그 객체가 저장 바이트에 남지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFString } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { N } from "./pdf-name.ts";
import { scanMeta } from "./remnant-meta.ts";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { plantedForms, remnantDoc } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731 } from "./test-support/remnant-session.ts";
import { scrubFlow } from "./test-support/scrub-flow.ts";

const PLANT = "KIM-7731";

async function brokenMeta() {
  const doc = await remnantDoc([["KIM 7731"]]);
  const c = doc.context;
  doc.catalog.set(N("Metadata"), c.register(c.obj({ Note: PDFString.of(PLANT) } as never)));
  return doc;
}

test("스트림이 아닌 /Metadata 는 xmp unreadable 1", async () => {
  const m = scanMeta(await brokenMeta(), buildTermIndex(["kim-7731"]));
  assert.deepEqual([m.xmp.hits, m.xmp.unreadable], [0, 1]);
});

test("문서 정보 지우기를 켜면 그 객체도 저장 바이트에 남지 않는다(걸이가 무엇이든 고쳤으면 쓸기 한 번)", async () => {
  const flow = await scrubFlow(await brokenMeta());
  const { state } = await flow.apply(flow.state, [["a:0", AREA_KIM_7731]], { docInfo: true });
  const out = await flow.build(state);
  assert.deepEqual([...(await appearsAnywhereMany(out.saved, plantedForms(PLANT)))], []);
});
