// 5단계 B3 과제 17: verify:redact 의 B3 기준(r1~r4) 판정 함수·공허 검사·심은 꼴·합성 문서·보고에 말이 없음(GC29)을 만든 값으로 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appearsAnywhereMany } from "../../src/engine/test-support/leak-search.ts";
import { plantedForms } from "../../src/engine/test-support/remnant-docs.ts";
import { attachedText } from "../../src/engine/test-support/remnant-plant-meta.ts";
import { judgeR1, judgeR2, judgeR3, judgeR4, plantedLeaks, vacuityB3 } from "./redact-b3-checks.mjs";
import { B3_ROWS, plantText, syntheticB3Doc } from "./redact-synthetic-b3.mjs";

test("r1 심은 곳 찾음: 대상이 모두 셈에 들면 PASS, 빠진 것이 있으면 FAIL(그 id), 대상이 없으면 INVALID", () => {
  assert.equal(judgeR1({ expected: 3, missing: [], explained: [] }).status, "PASS");
  const fail = judgeR1({ expected: 3, missing: ["annot", "p2"], explained: [] });
  assert.equal(fail.status, "FAIL");
  assert.match(fail.reason, /annot/);
  assert.equal(judgeR1({ expected: 0, missing: [], explained: [] }).status, "INVALID");
  assert.equal(judgeR1({ expected: 3, missing: [], explained: [] }).judged, 3);
});

test("r2 지우기가 비움: 심은 값이 입력에 있고 저장에 없으면 PASS — 남거나 셈이 다르거나 XMP 가 남거나 16-①·② 가 깨지면 FAIL, 입력에 없으면 INVALID", () => {
  const v = (o) => ({ id: "annot.T", source: "annot", before: true, after: false, ...o });
  const ok = { values: [v({})], allow: {}, counts: [{ flag: "found", same: true }], metaEmpty: true, pristine: true, offSame: true, encrypted: false };
  assert.equal(judgeR2(ok).status, "PASS");
  assert.equal(judgeR2(ok).valuesJudged, 1);
  assert.equal(judgeR2({ ...ok, values: [v({ id: "info.alias", source: "info", after: true })] }).status, "FAIL");
  // 면제는 출처의 허용 수(limited 면 끝없음, 아니면 unreadable 수)까지만(고침 1 I4)
  assert.equal(judgeR2({ ...ok, allow: { annot: 1 }, values: [v({ after: true })] }).status, "PASS");
  assert.equal(judgeR2({ ...ok, allow: { annot: 1 }, values: [v({ after: true }), v({ id: "annot.C", after: true })] }).status, "FAIL");
  assert.equal(judgeR2({ ...ok, allow: { annot: Infinity }, values: [v({ after: true }), v({ id: "annot.C", after: true })] }).kept, 2);
  assert.equal(judgeR2({ ...ok, counts: [{ flag: "found", same: false }] }).status, "FAIL");
  assert.equal(judgeR2({ ...ok, metaEmpty: false }).status, "FAIL");
  assert.equal(judgeR2({ ...ok, pristine: false }).status, "FAIL");
  assert.equal(judgeR2({ ...ok, offSame: false }).status, "FAIL", "16-② 깃발을 다 끈 저장이 B2 출력과 다르다");
  // 16-① 을 견주지 못함(null)은 암호 문서만 허용(고침 1 I5)
  assert.equal(judgeR2({ ...ok, pristine: null }).status, "FAIL");
  assert.equal(judgeR2({ ...ok, pristine: null, encrypted: true }).status, "PASS");
  assert.equal(judgeR2({ ...ok, values: [v({ before: false })] }).status, "INVALID");
  assert.equal(judgeR2({ ...ok, values: [] }).valuesJudged, 0);
  assert.match(judgeR2({ ...ok, values: [v({ id: "info.alias", after: true })] }).reason, /info\.alias/);
});

test("r3 링크 같은 곳: 바꾸기 전후 목적지 쪽이 같으면 PASS, 달라지거나 풀리지 않으면 FAIL, 대상 없음은 SKIP(기대하면 INVALID)", () => {
  const items = [{ id: "p4 링크 1", before: 2, after: 2 }, { id: "책갈피 1", before: 2, after: 2 }];
  assert.equal(judgeR3({ items, expect: false }).status, "PASS");
  assert.equal(judgeR3({ items: [...items, { id: "p4 링크 2", before: 2, after: 0 }], expect: false }).status, "FAIL");
  assert.equal(judgeR3({ items: [{ id: "p4 링크 3", before: 2, after: null }], expect: false }).status, "FAIL");
  assert.equal(judgeR3({ items: [], expect: false }).status, "SKIP");
  assert.equal(judgeR3({ items: [], expect: true }).status, "INVALID");
});

test("r4 덮음: 일치 글자의 판정 상자를 영역이 다 품으면 PASS, 못 품은 글자가 있으면 FAIL, 일치가 없는데 기대하면 INVALID", () => {
  assert.equal(judgeR4({ glyphs: 12, uncovered: [], explained: 0, expect: true }).status, "PASS");
  assert.equal(judgeR4({ glyphs: 12, uncovered: [{ page: 2, n: 1 }], explained: 0, expect: true }).status, "FAIL");
  assert.equal(judgeR4({ glyphs: 0, uncovered: [], explained: 0, expect: true }).status, "INVALID");
  assert.equal(judgeR4({ glyphs: 0, uncovered: [], explained: 0, expect: false }).status, "SKIP");
});

test("공허 검사: 갈래(코퍼스·합성)마다 판정한 대상이 0 인 기준을 낸다 — r2 는 값 판정 수로(고침 1 I6)", () => {
  const pass = (judged, extra = {}) => ({ status: "PASS", reason: null, judged, ...extra });
  const syn = { group: "synthetic", criteria: { r1: pass(2), r2: pass(5, { valuesJudged: 3 }), r3: pass(1), r4: pass(4) } };
  const corpus = { group: "sample", criteria: { r1: pass(2), r2: pass(4, { valuesJudged: 0 }), r3: { status: "SKIP", judged: 0 }, r4: { status: "INVALID", judged: 0 } } };
  assert.deepEqual(vacuityB3([syn, corpus]), ["corpus:r2", "corpus:r3", "corpus:r4"]);
  assert.deepEqual(vacuityB3([corpus]).filter((k) => k.startsWith("synthetic")), ["synthetic:r1", "synthetic:r2", "synthetic:r3", "synthetic:r4"]);
  const full = { group: "fixture", criteria: { r1: pass(1), r2: pass(1, { valuesJudged: 1 }), r3: pass(1), r4: { status: "FAIL", judged: 1 } } };
  assert.deepEqual(vacuityB3([syn, full]), []);
});

test("plantedForms: latin1·UTF-16BE·UTF-16LE·UTF-8·이름 #2D·XML 엔티티 여섯 꼴을 낸다", () => {
  const forms = plantedForms("KIM-7731-x").map((f) => Buffer.from(typeof f === "string" ? Buffer.from(f, "latin1") : f).toString("hex"));
  const want = ["KIM-7731-x", "KIM#2D7731#2Dx", "KIM&#x2D;7731&#x2D;x"].map((s) => Buffer.from(s, "latin1").toString("hex"));
  want.push(Buffer.from("KIM-7731-x", "utf16le").swap16().toString("hex"), Buffer.from("KIM-7731-x", "utf16le").toString("hex"), Buffer.from("KIM-7731-x", "utf8").toString("hex"));
  for (const w of want) assert.ok(forms.includes(w), w);
});

test("합성 문서: 출처마다 심은 글(풀어서)·첨부 내용이 바이트에 있다", async () => {
  const bytes = await syntheticB3Doc();
  for (const r of B3_ROWS.filter((x) => x.kind === "hit" || x.kind === "attach")) {
    const needles = r.kind === "attach" ? [attachedText(r.name)] : plantedForms(plantText(r.id));
    assert.ok((await appearsAnywhereMany(bytes, needles)).size > 0, r.id);
  }
});

test("plantedLeaks: 보고 글에서 심은 말(kim7731·KIM-7731)을 찾는다 — 없으면 빈 목록", () => {
  assert.deepEqual(plantedLeaks(JSON.stringify({ id: "annot.T", hits: 3, page: 2 })), []);
  assert.ok(plantedLeaks("… KIM-7731-annot …").length > 0);
  assert.ok(plantedLeaks("terms: kim7731").length > 0);
  // 16진 꼴(라틴1·UTF-16BE)도 본다(고침 1 M4)
  assert.ok(plantedLeaks(`raw ${Buffer.from("KIM-7731", "latin1").toString("hex")}`).length > 0);
  assert.ok(plantedLeaks(`raw ${Buffer.from("KIM-7731", "utf16le").swap16().toString("hex").toUpperCase()}`).length > 0);
});

test("최종 고침(M-12): r2 면제 수를 출처마다 센다(keptBy — 기준선과 견줘 늘면 실패)", () => {
  const v = (id, source) => ({ id, source, before: true, after: true });
  const r = judgeR2({ values: [v("a", "xmp"), v("b", "xmp"), v("c", "info")], allow: { xmp: Infinity, info: 1 }, counts: [], metaEmpty: true, pristine: true });
  assert.equal(r.status, "PASS");
  assert.deepEqual([r.kept, r.keptBy], [3, { xmp: 2, info: 1 }]);
});
