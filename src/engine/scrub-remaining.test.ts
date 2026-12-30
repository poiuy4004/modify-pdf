// 5단계 B3 과제 13(조정자 판정 2·5): 지우지 못하는 곳이 조용히 사라지지 않는다.
//  - 판정 5: 다른 파일을 가리키는 GoToR·GoToE 의 /D(D19 — 바꾸지 않음)에 걸린 말은 보고의 externalDests 로 따로 세어 "남음"으로 보인다(토글 없음).
//  - 판정 2: 책갈피·목적지 지우기가 한도에 걸리면(limited) 저장 알림(detail.scrubsLimited + 내려받기 줄)으로 보이고, 보고에서는 남음으로 센다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { redactDownloadLines } from "../app/download-text.ts";
import { scrubLimitedLine } from "../app/redact-scrub-text.ts";
import { createDocState } from "../core/doc-state.ts";
import { buildTermIndex } from "../core/remnant-match.ts";
import { PIXEL_SOURCES } from "./remnant-sources.ts";
import { fullDocScan } from "./scrub-scan.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { remnantDoc } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731 } from "./test-support/remnant-session.ts";
import { linkDoc } from "./test-support/scrub-docs-dests.ts";
import { baseDoc, foundCountsOf, savedFound } from "./test-support/scrub-docs-found.ts";
import { PLANT } from "./test-support/scrub-docs.ts";
import { scrubFlow } from "./test-support/scrub-flow.ts";

const N = (s: string): PDFName => PDFName.of(s);

/** 1쪽 "KIM 7731" + 링크(GoToR /D 문자열) + /OpenAction(GoToE /D 이름) + 링크(GoTo /D — 바깥이 아니다) */
async function remoteDoc(): Promise<PDFDocument> {
  const doc = await remnantDoc([["KIM 7731"]]);
  const c = doc.context;
  const link = (a: Record<string, unknown>, y: number) => c.register(c.obj({ Type: "Annot", Subtype: "Link", Rect: [300, y, 320, y + 20], A: a as never }));
  doc.getPage(0).node.set(N("Annots"), c.obj([
    link({ S: "GoToR", F: PDFString.of("x.pdf"), D: PDFString.of("KIM-7731-remote") }, 300),
    link({ S: "GoTo", D: PDFString.of("nowhere") }, 330),
  ]));
  doc.catalog.set(N("OpenAction"), c.obj({ S: "GoToE", D: N("KIM-7731-embedded"), T: { R: "C", N: PDFString.of("e") } } as never));
  return doc;
}

test("판정 5: GoToR·GoToE 의 /D 에 걸린 말은 externalDests 로 센다 — found 의 셈에는 없고, 저장 뒤에도 남는다(D19)", async () => {
  const flow = await scrubFlow(await remoteDoc());
  const { state, remnants } = await flow.apply(flow.state, [["a:0", AREA_KIM_7731]], { found: true });
  // 곳 수 = 합친 구간 수: 동작마다 "kim"·"7731" 두 구간(하이픈이 끊는다) × 동작 둘
  assert.deepEqual(remnants.externalDests, { hits: 4, limited: false, unreadable: 0 });
  assert.equal(remnants.scrubsIf.found.bySource.dest, 0);
  const out = await flow.build(state);
  assert.equal(await appearsAnywhere(out.saved, "KIM-7731-remote"), true, "바깥 목적지는 바꾸지 않는다 — 남음으로 보인 그대로");
});

test("판정 5: 미리보기 길(PIXEL_SOURCES)은 바깥 목적지를 훑지 않는다(화소와 무관)", async () => {
  const doc = await remoteDoc();
  const kept = doc.getPages().map((p) => p.ref);
  const index = buildTermIndex(["kim"]);
  assert.equal((await fullDocScan(doc, kept, index, async () => {})).externalDests.hits, 2, "말 kim 하나 — 동작마다 한 곳");
  assert.equal((await fullDocScan(doc, kept, index, async () => {}, PIXEL_SOURCES, false)).externalDests.hits, 0);
});

test("판정 2: 목적지 트리를 읽지 못해(깊이 40) 지우지 못하면 detail.scrubsLimited 1 이고 내려받기 줄에 보인다 — 글은 싣지 않는다", async () => {
  const doc = await linkDoc((c, cat, p1, p2) => {
    let node = c.register(c.obj({ Names: [PDFString.of("aaa"), c.obj([p1, "Fit"])] }));
    for (let i = 0; i < 40; i++) node = c.register(c.obj({ Kids: [node] }));
    cat.set(N("Names"), c.obj({ Dests: node }));
    cat.set(N("Dests"), c.register(c.obj({ [PLANT]: c.obj([p2, "Fit"]) })));
    return [N(PLANT)];
  });
  const out = await savedFound(doc);
  assert.equal(out.detail.scrubsLimited, 1);
  const lines = redactDownloadLines(createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount: 2 }), out.detail, { appliedCounts: {}, appliedPages: {} });
  assert.ok(lines.includes(scrubLimitedLine(1)!), JSON.stringify(lines));
  assert.ok(lines.every((l) => !l.includes(PLANT)), "알림에 글이 실렸다(GC29)");
});

test("고침 1 M-6: 지우기 걷기가 닿지 못하는 책갈피(직접 사전) — 보고는 outline limited·셈 0(남음), 저장은 scrubsLimited 1", async () => {
  const doc = await baseDoc((d, c) => {
    const root = c.nextRef();
    const a = c.register(c.obj({ Title: PDFString.of("A"), Parent: root }));
    c.lookup(a, PDFDict).set(N("Next"), c.obj({ Title: PDFString.of(PLANT), Parent: root }));
    c.assign(root, c.obj({ Type: "Outlines", First: a, Last: a, Count: 2 }));
    d.catalog.set(N("Outlines"), root);
  });
  const k = await foundCountsOf(doc);
  assert.deepEqual([k.scan.scans.outline.hits, k.scan.scans.outline.limited, k.want.bySource.outline], [1, true, 0]);
  const out = await savedFound(doc);
  assert.deepEqual([out.detail.scrubsLimited, out.detail.scrubs?.found?.bySource.outline], [1, 0]);
});
