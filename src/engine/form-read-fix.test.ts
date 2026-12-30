// 열 때 칸 읽기 검토 반영 시험: 막힘 까닭·값 읽기를 표로 고정한다. 시험 안에서 pdf-lib 사전을 고쳐 만든다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFString, type PDFObject } from "@cantoo/pdf-lib";
import { fillableFields, type FormField } from "../core/form-fields.ts";
import { createDeadline } from "./deadline.ts";
import { readForms } from "./form-read.ts";
import { FIELD, formDoc, type FormDocSpec } from "./test-support/form-docs.ts";
import { acro, load, named } from "./test-support/form-docs-read.ts";

const nm = PDFName.of;
type Mut = (d: PDFDocument, dict: (t: string) => PDFDict) => void;
async function read(mut: Mut, spec: FormDocSpec = {}) {
  const pdf = await load(await formDoc(spec));
  mut(pdf, (t) => named(pdf, t)[0]!);
  return readForms(pdf, createDeadline())!;
}
const one = (s: Awaited<ReturnType<typeof read>>, n: string): FormField => s.fields.find((f) => f.name === n)!;
const kids = (d: PDFDocument, f: PDFDict): PDFDict[] => d.context.lookup(f.get(nm("Kids")), PDFArray).asArray().map((k) => d.context.lookup(k, PDFDict));

const BLOCKS: [string, string, Mut, string][] = [
  ["push", FIELD.helv, (_, f) => { const d = f(FIELD.helv); d.set(nm("FT"), nm("Btn")); d.set(nm("Ff"), d.context.obj(65536)); }, "push"],
  ["password", FIELD.helv, (_, f) => f(FIELD.helv).set(nm("Ff"), f(FIELD.helv).context.obj(8192)), "password"],
  ["file-select", FIELD.helv, (_, f) => f(FIELD.helv).set(nm("Ff"), f(FIELD.helv).context.obj(1048576)), "file-select"],
  ["rich-text", FIELD.helv, (_, f) => f(FIELD.helv).set(nm("Ff"), f(FIELD.helv).context.obj(33554432)), "rich-text"],
  ["no-appearance", FIELD.check, (d, f) => { const ap = d.context.lookup(f(FIELD.check).get(nm("AP")), PDFDict); d.context.lookup(ap.get(nm("N")), PDFDict).delete(nm("Yes")); }, "no-appearance"],
  ["no-widget", FIELD.helv, (d) => { for (const p of d.getPages()) p.node.set(nm("Annots"), d.context.obj([])); }, "no-widget"],
  ["direct-object", FIELD.helv, (d, f) => { const arr = d.context.lookup(acro(d).get(nm("Fields")), PDFArray); const i = arr.asArray().findIndex((r) => d.context.lookup(r, PDFDict) === f(FIELD.helv)); arr.set(i, f(FIELD.helv)); }, "direct-object"],
  ["unknown-type(/Foo)", FIELD.helv, (_, f) => f(FIELD.helv).set(nm("FT"), nm("Foo")), "unknown-type"],
  ["unknown-type(없음)", FIELD.helv, (_, f) => f(FIELD.helv).delete(nm("FT")), "unknown-type"],
];

for (const [title, name, mut, block] of BLOCKS) {
  test(`readForms: 막힘 까닭 ${title}`, async () => {
    const s = await read(mut);
    const f = one(s, name);
    assert.equal(f.block, block);
    if (block === "unknown-type") { assert.equal(f.kind, "other"); assert.equal(f.original, null); assert.ok(!fillableFields(s).includes(f)); }
  });
}

test("readForms: 체크에서 온 라디오(켬 이름이 다른 위젯 여럿)는 radio·unison", async () => {
  const s = await read((_, f) => f(FIELD.radioOpt).delete(nm("Ff")));
  assert.equal(one(s, FIELD.radioOpt).kind, "radio");
  assert.equal(one(s, FIELD.radioOpt).unison, true);
});

test("readForms: 16진 UTF-16 /V 글", async () => {
  const s = await read((_, f) => f(FIELD.helv).set(nm("V"), PDFHexString.fromText("한글")));
  assert.deepEqual(one(s, FIELD.helv).original, { kind: "text", text: "한글" });
});

test("readForms: 다중 고르기 /V 배열", async () => {
  const s = await read((d, f) => f(FIELD.list).set(nm("V"), d.context.obj([PDFString.of("ko"), PDFString.of("ja")])));
  assert.deepEqual(one(s, FIELD.list).original, { kind: "choice", values: ["ko", "ja"] });
});

test("readForms: 라디오는 /AS 가 /V 보다 앞선다", async () => {
  const s = await read((d, f) => {
    const g = f(FIELD.radio);
    g.set(nm("V"), nm("M"));
    kids(d, g)[1]!.set(nm("AS"), nm("F"));
  });
  assert.deepEqual(one(s, FIELD.radio).original, { kind: "radio", widget: 1 });
});

test("readForms: 쪽에 없는 아이가 있어도 라디오 /Opt 는 위젯 차례에 맞는다(M1)", async () => {
  const s = await read((d, f) => f(FIELD.radio).set(nm("Opt"), d.context.obj(["x0", "m", "f", "m2"].map((x) => PDFString.of(x)) as PDFObject[] as never)), { strayKid: true });
  assert.deepEqual(one(s, FIELD.radio).options.map((o) => o.value), ["m", "f", "m2"]);
  assert.equal(one(s, FIELD.radio).widgets.length, 3);
});

test("readForms: 글 칸 스트림 /V 는 풀어 읽고, 풀지 못하면 막는다(M2)", async () => {
  const ok = await read((d, f) => f(FIELD.helv).set(nm("V"), d.context.register(d.context.stream("긴 글 abc"))));
  assert.equal(one(ok, FIELD.helv).block, null);
  assert.equal((one(ok, FIELD.helv).original as { text: string }).text.endsWith("abc"), true);
  const bad = await read((d, f) => f(FIELD.helv).set(nm("V"), d.context.register(d.context.stream("zzzz", { Filter: "FlateDecode" }))));
  assert.equal(one(bad, FIELD.helv).block, "unreadable-value");
  assert.equal(one(bad, FIELD.helv).original, null);
});

test("readForms: 이미 지난 마감이면 complete 거짓이고 채울 칸이 없다(I3)", async () => {
  const pdf = await load(await formDoc({}));
  const s = readForms(pdf, createDeadline({ timeLimitMs: -1 }))!;
  assert.equal(s.complete, false);
  assert.deepEqual(fillableFields(s), []);
});

test("readForms: 앞선 막힘 까닭은 duplicate-name 이 덮지 않는다(M3)", async () => {
  const s = await read(() => {}, { duplicate: true });
  assert.ok(s.fields.filter((f) => f.name === FIELD.helv).every((f) => f.block === "duplicate-name"));
  const ro = await read((_, f) => { for (const d of [f(FIELD.helv)]) d.set(nm("Ff"), d.context.obj(1)); }, { duplicate: true });
  assert.ok(ro.fields.some((f) => f.name === FIELD.helv && f.block === "read-only"));
});
