// 엔진 재검토 r4 I2 + Ruling(라디오): 단추 칸(라디오·체크 상자 묶음)의 /Kids 를 거를 때 /Opt 를 같은 위치로 함께 거르고,
// /V 가 남은 위젯의 켜짐 상태 어느 것과도 맞지 않으면 /V /Off, /DV 도 남은 위젯과 맞지 않으면 지운다.
// 쪽 3개에 단추가 하나씩(쪽 i 의 켜짐 상태 states[i]), 가운데 쪽(1)을 지운다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { renderPage } from "./test-support/build-check.ts";
import { keepPages, load, name } from "./test-support/build7.ts";
import { S, acroForm, addAnnots, pagesDoc, pg } from "./test-support/fix7-docs.ts";

const OPT = ["Single", "MarriedSecret", "Divorced"];

/** opt: /Opt 를 둘지(상태 이름은 "0"·"1"·"2"), 아니면 상태 이름이 내보내기 값. sel: 골라진 단추의 쪽 번호. radio 가 거짓이면 체크 상자 묶음 */
const radioDoc = (opt: boolean, sel: number, radio = true): Promise<Uint8Array> => pagesDoc(3, (p) => {
  const c = p.ctx;
  const on = c.register(c.stream("0 0 1 rg 0 0 20 20 re f", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 20, 20] }));
  const off = c.register(c.stream("0 0 0 RG 1 1 18 18 re S", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 20, 20] }));
  const states = opt ? ["0", "1", "2"] : ["Single", "RadioSecretState", "Divorced"];
  const f = c.nextRef();
  const ws = [0, 1, 2].map((i) => c.register(c.obj({
    Type: "Annot", Subtype: "Widget", Parent: f, Rect: [10, 10, 30, 30], P: pg(p, i), F: 4,
    AS: i === sel ? states[i] : "Off", MK: {}, AP: { N: { [states[i] as string]: on, Off: off } },
  })));
  c.assign(f, c.obj({ FT: "Btn", Ff: radio ? 49152 : 0, T: S("status"), V: states[sel], DV: states[sel], Kids: ws, ...(opt ? { Opt: OPT.map(S) } : {}) }));
  ws.forEach((w, i) => addAnnots(c, pg(p, i), [w]));
  acroForm(p, [f]);
});

/** PDF.js 가 읽는 단추마다 [내보내기 값, 칸 값] (쪽 차례) */
async function buttons(bytes: Uint8Array): Promise<[string, string][]> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const pdf = await task.promise;
    const out: [string, string][] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      for (const a of await (await pdf.getPage(i)).getAnnotations()) out.push([String(a.buttonValue ?? a.exportValue), String(a.fieldValue)]);
    }
    return out;
  } finally {
    await task.destroy();
  }
}

for (const opt of [true, false]) for (const sel of [1, 0]) {
  const what = `${opt ? "/Opt 있음" : "/Opt 없음"}, 골라진 단추 = ${sel === 1 ? "지운 쪽" : "남긴 쪽"}`;
  test(`라디오(${what}): 남긴 단추의 내보내기 값·켜짐이 원본과 같고 지운 단추의 값·상태 이름이 없으며 화소가 같다`, async () => {
    const src = await radioDoc(opt, sel);
    const out = await keepPages(src, [0, 2]);
    const before = await buttons(src);
    const after = await buttons(out.bytes);
    const expectOff = sel === 1;
    assert.deepEqual(after.map((b) => b[0]), [before[0]?.[0], before[2]?.[0]]);
    // 켜짐(칸 값 = 자기 내보내기 값)은 원본과 같다 — 지운 단추가 골라져 있었으면 남은 단추 어느 것도 켜지지 않는다
    assert.deepEqual(after.map((b) => b[0] === b[1]), [before[0]?.[0] === before[0]?.[1], before[2]?.[0] === before[2]?.[1]]);
    if (expectOff) assert.deepEqual(after.map((b) => b[1]), ["Off", "Off"]);
    for (const needle of ["MarriedSecret", "RadioSecretState"]) assert.equal(await appearsAnywhere(out.bytes, needle), false, needle);
    assert.ok(renderPage(src, 1).equals(renderPage(out.bytes, 1)));
    assert.ok(renderPage(src, 3).equals(renderPage(out.bytes, 2)));
    const field = (await load(out.bytes)).getForm().getField("status").acroField.dict;
    if (expectOff) {
      assert.equal(field.get(name("V")), name("Off"));
      assert.equal(field.get(name("DV")), undefined);
    } else assert.equal(field.get(name("V")), name(opt ? "0" : "Single")); // 남긴 쪽에서 고른 값은 그대로
  });
}

test("체크 상자 묶음(/Opt 있음): 지운 쪽 단추가 켜져 있었으면 /V /Off, /Opt 는 남은 위치만", async () => {
  const out = await keepPages(await radioDoc(true, 1, false), [0, 2]);
  const doc = await load(out.bytes);
  const field = doc.getForm().getField("status").acroField.dict;
  assert.equal(field.get(name("V")), name("Off"));
  const opt = field.lookup(name("Opt"));
  assert.deepEqual((opt as unknown as { asArray(): { decodeText(): string }[] }).asArray().map((s) => s.decodeText()), ["Single", "Divorced"]);
  assert.equal(await appearsAnywhere(out.bytes, "MarriedSecret"), false);
});

test("/Opt 길이가 /Kids 와 다르면 /Opt 는 건드리지 않는다", async () => {
  const src = await radioDoc(true, 0);
  const doc = await load(src);
  const f = doc.getForm().getField("status").acroField.dict;
  f.set(name("Opt"), doc.context.obj([S("A"), S("B")]));
  const out = await keepPages(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }), [0, 2]);
  const r = (await load(out.bytes)).getForm().getField("status").acroField.dict;
  assert.equal((r.lookup(name("Opt")) as unknown as { size(): number }).size(), 2);
  assert.ok(r.get(name("V")) !== undefined);
});
