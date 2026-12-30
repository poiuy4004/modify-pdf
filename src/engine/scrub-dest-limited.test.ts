// 5단계 B3 최종 고침(미뤄 둔 T12 m8·m9):
//  - m8: 바꾼 뒤 같은 쪽으로 풀 수 없는 자리가 하나라도 있으면 계획 전체가 null 이고 destTargets 가 limited — 풀 수 있는 다른 자리만 바꾸는
//    일부 적용(변이 C)이 살아남지 않게, 풀개를 끼워(정상 문서로는 닿지 않는 방어 갈래) 끝까지 지나게 본다.
//  - m9: NUL 을 품은 날 열쇠는 이름 자리라도 문자열 꼴로 단다(이름에 NUL 을 쓸 수 없다 — 꼴보다 같은 쪽이 앞선다, 판정 2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFContext, PDFDict, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import { N } from "./test-support/scrub-docs-found.ts";
import { PLANT, scanFor } from "./test-support/scrub-docs.ts";
import { linkDoc } from "./test-support/scrub-docs-dests.ts";
import { rewriteDestRefs } from "./scrub-dest-refs.ts";
import { destResolver, type Resolve } from "./scrub-dest-resolve.ts";
import { destTargets } from "./scrub-dest-targets.ts";

/** 이름 PLANT(1쪽)·keep(2쪽) 두 목적지와 두 링크 */
async function twoLinks() {
  const doc = await linkDoc((c, cat, p1, p2) => {
    cat.set(N("Names"), c.obj({ Dests: c.register(c.obj({ Names: [PDFString.of(PLANT), c.obj([p1, "Fit"]), PDFString.of("keep"), c.obj([p2, "Fit"])] })) }));
    return [PDFString.of(PLANT), PDFString.of("keep")];
  });
  return scanFor(await doc.save({ useObjectStreams: false }));
}

test("m8: 바꾼 뒤 풀리지 않는 자리가 하나면 계획 null·limited(다른 자리만 바꾸지 않는다)", async () => {
  const { pdf, scan } = await twoLinks();
  const ok = destTargets(pdf, scan.scans.dest.places);
  assert.equal(ok.limited, false, "대조군 — 정상 풀개면 계획이 선다");
  assert.ok((ok.plan?.writes.length ?? 0) >= 1);
  let calls = 0;
  const broken: typeof destResolver = (...args) => {
    const r = destResolver(...args);
    if (++calls === 1) return r; // 바꾸기 전 풀개는 그대로
    return ((raw: string) => (raw === "keep" ? undefined : r(raw))) as Resolve; // 바꾼 뒤 "keep" 만 풀리지 않는다
  };
  const t = destTargets(pdf, scan.scans.dest.places, undefined, broken);
  assert.deepEqual([t.limited, t.plan, t.renames], [true, null, 0]);
});

test("m9: NUL 을 품은 날 열쇠는 이름 자리라도 16진 문자열로 단다", () => {
  const c = PDFContext.create();
  const holder = c.obj({ Dest: PDFName.of("foo") }) as PDFDict;
  rewriteDestRefs(c, [{ slot: { holder, key: "Dest", raw: "foo" } as never, raw: "\xfe\xff\x00f" }]);
  assert.ok(holder.get(N("Dest")) instanceof PDFHexString, "이름 꼴 → 문자열 꼴");
});
