// 5단계 B3 과제 9: 지우기 걸이 자리(계획 D15·D25 — build.ts discardRemoved 뒤)와 약속 16-②의 바이트 기준.
// 걸이는 scrubsInEffect 가 거짓이면(켜진 것이 없으면) 아무것도 하지 않고(null), report 모드에서는 부르지 않는다. 효력 = anyScrub 이라 적용 영역이
// 없는 상태라도 켜진 것이 있으면 돈다(최종 고침 판정 1 — 적용 영역이 있던 쪽을 지운 문서·떼어 낸 상태·미리보기 상태).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createDocState, type DocState } from "../core/doc-state.ts";
import { NO_SCRUBS, type Scrubs } from "../core/scrubs.ts";
import { rewritePipeline, type RedactOptions } from "./build.ts";
import { LineShelf } from "./line-shelf.ts";
import { openDocument } from "./open.ts";
import { RedactImageStore } from "./redact-image-store.ts";
import { saveRewrite } from "./rewrite-io.ts";
import { NODE_DECODER_ENV } from "./test-support/decoder-env.ts";
import { nodeCMaps } from "./test-support/line-docs.ts";
import { built } from "./test-support/line-session.ts";
import { AREA_A, redactDoc, redactSession, TEXT, withArea } from "./test-support/redact-docs.ts";
import { countSourceWalks } from "./test-support/remnant-session.ts";

/**
 * main 2be4e91(B2 병합)에서 같은 문서·같은 상태·같은 고정 now(세션 new Date(0))로 build 한 저장 바이트의 SHA-256(과제 9 시작 때 뽑음 — 보고에 과정).
 * 문서의 /CreationDate 는 pdf-lib 가 만들 때의 시각이라 고정한다
 */
const B2_BYTES_SHA256 = "bc3612b78cbaa2049dc8d010cbb537cfdc8d3b4a01461d3ed6dc59eca5497983";

const fixedDoc = (): Promise<Uint8Array> => redactDoc([TEXT], (d) => {
  d.setCreationDate(new Date(0));
  d.setModificationDate(new Date(0));
});
const sha256 = (b: ArrayBuffer | Uint8Array): string => createHash("sha256").update(new Uint8Array(b)).digest("hex");
const scrubbed = (state: DocState, s: Partial<Scrubs>): DocState => ({ ...state, scrubs: { ...NO_SCRUBS, ...s } });

test("⑥ 지우기가 모두 꺼진 상태(적용 영역 있음)의 저장 바이트는 B2(2be4e91)와 같다(약속 16-②) — 말만 실린 상태도 같다", async () => {
  const t = await redactSession(await fixedDoc());
  const state = withArea(t.state, "a:0", AREA_A);
  assert.equal(sha256(built(await t.build(state)).bytes), B2_BYTES_SHA256);
  assert.equal(sha256(built(await t.build(scrubbed(state, { terms: ["xab"] }))).bytes), B2_BYTES_SHA256);
});

/** rewritePipeline 을 한 번 돌린 보고·저장 바이트와 출처 걸음 수 */
async function pipeline(state: (s: DocState) => DocState, redact?: RedactOptions) {
  const bytes = await fixedDoc();
  const opened = await openDocument(bytes);
  const base = createDocState({ id: "a", name: "a.pdf", byteLength: bytes.length, pageCount: 1 });
  const run = async () => {
    const { pdf, report } = await rewritePipeline(new Map([["a", opened]]), state(base), new Date(0), undefined, null, new LineShelf(nodeCMaps), redact, new RedactImageStore(NODE_DECODER_ENV));
    return { report, bytes: await saveRewrite(pdf) };
  };
  const { value, walks } = await countSourceWalks(run);
  return { ...value, walks };
}

test("⑧ scrubsInEffect 가 거짓이면(켜진 것 없음) 걸이는 null 이고 바이트가 지우기 없는 상태와 같다 — 말만 실려 있어도", async () => {
  const plain = await pipeline((s) => s);
  const off = await pipeline((s) => scrubbed(s, { terms: ["xab"] }));
  assert.deepEqual([plain.report.scrubs, off.report.scrubs, off.walks], [null, null, 0]);
  assert.equal(sha256(off.bytes), sha256(plain.bytes));
});

test("⑧ 적용 영역이 없는 상태라도 켜진 것이 있으면 걸이가 돈다(최종 고침 판정 1 — 적용 영역이 있던 쪽을 지운 문서) — 출처 걸음 한 번", async () => {
  const r = await pipeline((s) => scrubbed(s, { found: true, docInfo: true, terms: ["xab"] }));
  assert.equal(r.walks, 1);
  assert.notEqual(r.report.scrubs, null);
});

test("⑧ 적용 영역이 없는 한 쪽 상태라도 scope \"preview\" 면 걸이가 돈다(N2) — 출처 걸음 한 번", async () => {
  const r = await pipeline((s) => scrubbed(s, { found: true, terms: ["xab"], scope: "preview" }));
  assert.equal(r.walks, 1);
  assert.notEqual(r.report.scrubs, null);
});

test("⑧ report 모드(계획 요청)에서는 효력이 있어도 걸이를 부르지 않는다(D15 — remnantStep 이 한 번 훑는다)", async () => {
  const r = await pipeline((s) => scrubbed(withArea(s, "a:0", AREA_A), { found: true, terms: ["xab"] }), { mode: "report" });
  assert.deepEqual([r.report.scrubs, r.walks], [null, 0]);
  const saved = await pipeline((s) => scrubbed(withArea(s, "a:0", AREA_A), { found: true, terms: ["xab"] }));
  assert.equal(saved.walks, 1, "저장(apply)에서는 효력이 있으면 한 번 돈다");
});
