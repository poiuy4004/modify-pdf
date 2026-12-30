// 5단계 B3 과제 12 고침 1: 목적지 이름 바꾸기 계획(조정자 판정 2·8, 검토 I-1·I-2·m1~m3) — 새 이름은 죽은 링크의 이름도 피하고, 다시 짓기의
// 정렬이 2차 표(푼 글)의 승자를 바꾸면 그 자리를 바꾸기 전 항목으로 다시 적는다. 같게 만들 수 없으면 계획 전체가 null(limited).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import { N, foundCountsOf, savedFound } from "./test-support/scrub-docs-found.ts";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { hexText } from "./test-support/remnant-plant.ts";
import { PLANT } from "./test-support/scrub-docs.ts";
import { linkDests, linkDoc, pagesOf } from "./test-support/scrub-docs-dests.ts";
import { exactRaw, settleSlot } from "./scrub-dest-plan.ts";
import { decodeRawText } from "./pdf-text-string.ts";

const str = (s: string): PDFString => PDFString.of(s);

/** 저장 전후 링크마다 풀린 쪽, 누출 */
async function roundTrip(doc: Awaited<ReturnType<typeof linkDoc>>) {
  const before = pagesOf(doc, linkDests(doc));
  const out = await savedFound(doc);
  const after = await reopen(out.bytes);
  return { before, after: pagesOf(after, linkDests(after)), leak: [...(await appearsAnywhereMany(out.bytes, plantedForms(PLANT)))], doc: after };
}

test("I-1 판정 8: 풀리지 않던 링크 (dest-1) 은 새 이름이 피해서 바꾼 뒤에도 죽은 채다", async () => {
  const r = await roundTrip(await linkDoc((c, cat, _p1, p2) => {
    cat.set(N("Names"), c.obj({ Dests: c.register(c.obj({ Names: [str(PLANT), c.obj([p2, "Fit"])] })) }));
    return [str("dest-1"), str(PLANT)];
  }));
  assert.deepEqual([r.before, r.after, r.leak], [[-1, 1], [-1, 1], []]);
});

test("I-2 판정 2: 다시 짓기의 바이트순 정렬이 2차 표 승자를 바꿔도 바꾸지 않은 이름의 링크가 같은 쪽으로 간다", async () => {
  const r = await roundTrip(await linkDoc((c, cat, p1, p2) => {
    const names = [hexText("foo", "utf16be"), c.obj([p1, "Fit"]), hexText("foo", "utf8"), c.obj([p2, "Fit"]), str(PLANT), c.obj([p2, "Fit"])];
    cat.set(N("Names"), c.obj({ Dests: c.register(c.obj({ Names: names })) }));
    return [str("foo"), str(PLANT)];
  }));
  assert.deepEqual([r.before, r.after, r.leak], [[1, 1], [1, 1], []]);
});

test("m1 트리를 읽지 못하면(깊이 40) 카탈로그의 걸린 이름도 바꾸지 않고 셈 0·limited 1", async () => {
  const doc = await linkDoc((c, cat, p1, p2) => {
    let node = c.register(c.obj({ Names: [str("aaa"), c.obj([p1, "Fit"])] }));
    for (let i = 0; i < 40; i++) node = c.register(c.obj({ Kids: [node] }));
    cat.set(N("Names"), c.obj({ Dests: node }));
    cat.set(N("Dests"), c.register(c.obj({ [PLANT]: c.obj([p2, "Fit"]) })));
    return [N(PLANT)];
  });
  const counts = await foundCountsOf(doc);
  assert.deepEqual([counts.want.bySource.dest, counts.done.bySource.dest, counts.limited], [0, 0, 1]);
  const after = await reopen((await savedFound(doc)).bytes);
  assert.deepEqual(after.context.lookup(after.catalog.get(N("Dests")), PDFDict).keys().map((k) => k.decodeText()), [PLANT]);
});

test("m2 값이 목적지가 아닌 걸린 열쇠를 가리키던 링크: 죽은 채로 두되 옛 이름은 남지 않는다", async () => {
  const r = await roundTrip(await linkDoc((c, cat) => {
    cat.set(N("Names"), c.obj({ Dests: c.register(c.obj({ Names: [str(PLANT), PDFNumber.of(5)] })) }));
    return [str(PLANT)];
  }));
  assert.deepEqual([r.before, r.after, r.leak], [[-1], [-1], []]);
});

test("m3 카탈로그 /Dests 의 열쇠 /Dest 값이 옛 이름이어도 고쳐 파일에 남지 않는다", async () => {
  const r = await roundTrip(await linkDoc((c, cat, _p1, p2) => {
    cat.set(N("Dests"), c.register(c.obj({ [PLANT]: c.obj([p2, "Fit"]), Dest: str(PLANT) })));
    return [N(PLANT)];
  }));
  assert.deepEqual([r.before, r.after, r.leak], [[1], [1], []]);
});

test("exactRaw 는 푼 글이 그 날 열쇠인 열쇠, settleSlot 은 같게 만들 수 없으면 null", () => {
  for (const k of ["foo", "\xFE\xFF\x00f", "\xEF\xBB\xBFfoo"]) assert.equal(decodeRawText(exactRaw(k)), k);
  const v1 = PDFNumber.of(1), v2 = PDFNumber.of(2);
  const before = { entry: "t:0" as const, value: v1 };
  assert.equal(settleSlot("a", before, () => ({ entry: "t:1", value: v2 }), () => "k"), null);
  assert.equal(settleSlot("a", before, (raw) => (raw === "k" ? before : undefined), () => "k"), "k");
  assert.equal(settleSlot("a", undefined, () => before, () => "k"), null, "죽은 링크가 살아나면 null");
});
