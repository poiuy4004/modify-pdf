// 엔진 재검토 r5 Minor 1·5(Ruling r5 Minor): 단추 칸 /Kids 거르기 뒤 /V·/DV 맞추기의 경계.
//  - 켜짐 상태를 알 수 없는 꼴(위젯에 /AP 없음, /Kids 가 하위 칸)이면 /V·/DV 를 건드리지 않는다(남긴 쪽에서 고른 값이 /Off 로 바뀌지 않게).
//  - /V 가 조상 칸에 있으면, 그 조상의 위젯이 곧 이 칸의 위젯일 때(/Kids 가 하나뿐인 사슬)만 맞춘다. 조상 아래 다른 칸이 있으면 그대로 둔다.
//  - 변이 N4(단추 판정 늘 참 — 선택 목록 /Opt 가 걸러짐)·N5(정수 글 /V 다시 적기 끔)를 잡는다.
// 쪽 3개에 위젯이 하나씩(쪽 i 의 켜짐 상태 states[i]), 가운데 쪽(1)을 지운다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { keepPages, load, name } from "./test-support/build7.ts";
import { S, acroForm, addAnnots, pagesDoc, pg } from "./test-support/fix7-docs.ts";
import type { Parts } from "./test-support/fix7-docs.ts";

type Ap = "states" | "none" | "stream";
type Shape = "widgets" | "subfields" | "grand" | "grand-multi";

interface Spec {
  /** 위젯마다 켜짐 상태 이름(ap "states" 일 때) */
  states: readonly string[];
  /** 켜진 위젯의 쪽 번호 */
  on?: number;
  ap?: Ap;
  /** 칸 사전(/FT·/Ff·/V·/DV·/Opt) — shape 가 grand 꼴이면 /V·/DV 는 할아버지 칸에 */
  field: Record<string, PDFObject | string | number | PDFObject[]>;
  shape?: Shape;
}

function appearance(p: Parts, ap: Ap, state: string | undefined): Record<string, unknown> {
  const c = p.ctx;
  const box = (fill: string): PDFRef => c.register(c.stream(fill, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 20, 20] }));
  if (ap === "none") return {};
  if (ap === "stream") return { AP: { N: box("0 0 1 rg 0 0 20 20 re f") } };
  return { AP: { N: { [state as string]: box("0 0 1 rg 0 0 20 20 re f"), Off: box("0 0 0 RG 1 1 18 18 re S") } } };
}

/** 위젯 i(쪽 i). parent 아래에 바로, subfields 면 이름 있는 하위 칸을 하나 끼워 그 아래에. /Kids 에 넣을 ref 를 돌려준다 */
function widget(p: Parts, s: Spec, i: number, parent: PDFRef, viaSubfield: boolean): PDFRef {
  const c = p.ctx;
  const holder = viaSubfield ? c.nextRef() : parent;
  const state = s.states[i];
  const as = (s.ap ?? "states") === "states" ? { AS: s.on === i ? state : "Off" } : {};
  const w = c.register(c.obj({ Type: "Annot", Subtype: "Widget", Parent: holder, Rect: [10, 10, 30, 30], P: pg(p, i), F: 4, MK: {}, ...appearance(p, s.ap ?? "states", state), ...as }));
  addAnnots(c, pg(p, i), [w]);
  if (!viaSubfield) return w;
  c.assign(holder, c.obj({ T: S(`k${i}`), Parent: parent, Kids: [w] }));
  return holder;
}

/** 단추(또는 글자·선택) 칸 하나. grand 꼴은 /FT·/V·/DV 를 가진 할아버지 아래 이름만 있는 칸 f(grand-multi 는 쪽 0 위젯을 따로 둔 형제 칸도) */
const fieldDoc = (s: Spec): Promise<Uint8Array> => pagesDoc(3, (p) => {
  const c = p.ctx;
  const shape = s.shape ?? "widgets";
  const grand = shape === "grand" || shape === "grand-multi";
  const top = grand ? c.nextRef() : undefined;
  const f = c.nextRef();
  const own = [0, 1, 2].filter((i) => shape !== "grand-multi" || i > 0);
  const kids = own.map((i) => widget(p, s, i, f, shape === "subfields"));
  const { V, DV, FT, ...rest } = s.field;
  const values = { ...(V !== undefined ? { V } : {}), ...(DV !== undefined ? { DV } : {}) };
  c.assign(f, c.obj({ T: S("f"), Kids: kids, ...rest, ...(grand ? { Parent: top } : { FT, ...values }) }));
  if (top === undefined) return acroForm(p, [f]);
  const sibling = shape === "grand-multi" ? [widget(p, s, 0, top, true)] : [];
  c.assign(top, c.obj({ T: S("top"), FT, ...values, Kids: [f, ...sibling] }));
  acroForm(p, [top]);
});

/** 결과에서 이름이 t 인 칸 사전(최상위 /Fields 와 그 /Kids 를 훑는다) */
async function fieldNamed(bytes: Uint8Array, t: string): Promise<PDFDict> {
  const doc = await load(bytes);
  const form = doc.context.lookup(doc.catalog.get(name("AcroForm")), PDFDict);
  const queue = [...doc.context.lookup(form.get(name("Fields")), PDFArray).asArray()];
  for (let raw = queue.shift(); raw !== undefined; raw = queue.shift()) {
    const d = doc.context.lookup(raw, PDFDict);
    if ((d.get(name("T")) as { decodeText?: () => string } | undefined)?.decodeText?.() === t) return d;
    const kids = doc.context.lookup(d.get(name("Kids")));
    if (kids instanceof PDFArray) queue.push(...kids.asArray());
  }
  throw new Error(`칸 ${t} 없음`);
}

const value = (d: PDFDict, key: string): string | undefined => {
  const v: PDFObject | undefined = d.get(name(key));
  return v === undefined ? undefined : v.toString();
};

/** PDF.js 가 읽는 위젯마다 [내보내기 값, 칸 값] (쪽 차례) */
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

const RADIO = { FT: "Btn", Ff: 49152 };

test("위젯에 /AP 가 없어 켜짐 상태를 알 수 없는 라디오: 남긴 쪽에서 고른 /V·/DV 를 건드리지 않는다", async () => {
  const out = await keepPages(await fieldDoc({ states: ["A", "B", "C"], ap: "none", field: { ...RADIO, V: "C", DV: "C" } }), [0, 2]);
  const f = await fieldNamed(out.bytes, "f");
  assert.equal(value(f, "V"), "/C");
  assert.equal(value(f, "DV"), "/C");
});

test("/Kids 가 하위 칸인 라디오(부모 /V): 남긴 쪽에서 고른 /V 를 그대로 두고 PDF.js 에서 남긴 단추가 켜진 채다", async () => {
  const src = await fieldDoc({ states: ["A", "B", "C"], on: 2, shape: "subfields", field: { ...RADIO, V: "C" } });
  const out = await keepPages(src, [0, 2]);
  assert.equal(value(await fieldNamed(out.bytes, "f"), "V"), "/C");
  const before = await buttons(src);
  assert.deepEqual(await buttons(out.bytes), [before[0], before[2]]);
});

test("/V 가 할아버지 칸에 있고 그 아래가 이 칸 하나뿐이면 맞춘다: 지운 쪽에서 고른 상태 이름이 남지 않는다", async () => {
  const out = await keepPages(await fieldDoc({ states: ["A", "GrandSecretB", "C"], on: 1, shape: "grand", field: { ...RADIO, V: "GrandSecretB", DV: "GrandSecretB" } }), [0, 2]);
  const top = await fieldNamed(out.bytes, "top");
  assert.equal(value(top, "V"), "/Off");
  assert.equal(value(top, "DV"), undefined);
  assert.equal(await appearsAnywhere(out.bytes, "GrandSecretB"), false);
});

test("/V 가 할아버지 칸에 있어도 남긴 쪽에서 고른 값이면 그대로", async () => {
  const out = await keepPages(await fieldDoc({ states: ["A", "B", "C"], on: 2, shape: "grand", field: { ...RADIO, V: "C" } }), [0, 2]);
  assert.equal(value(await fieldNamed(out.bytes, "top"), "V"), "/C");
});

test("/V 가 할아버지 칸에 있고 그 아래 다른 칸도 있으면 건드리지 않는다(다른 칸의 위젯 상태일 수 있다)", async () => {
  // 쪽 0 의 위젯 A 는 형제 칸 아래 — /V /A 는 f 의 위젯 어느 것과도 맞지 않지만 지운 쪽 값이 아니다
  const out = await keepPages(await fieldDoc({ states: ["A", "B", "C"], on: 0, shape: "grand-multi", field: { ...RADIO, V: "A" } }), [0, 2]);
  assert.equal(value(await fieldNamed(out.bytes, "top"), "V"), "/A");
});

test("변이 N4: 글자 칸·선택 목록(/Opt 길이 = /Kids 길이)은 단추가 아니므로 /V·/Opt 를 건드리지 않는다", async () => {
  const text = await keepPages(await fieldDoc({ states: ["N", "N", "N"], ap: "stream", field: { FT: "Tx", V: S("B") } }), [0, 2]);
  assert.equal(value(await fieldNamed(text.bytes, "f"), "V"), "(B)");
  const choice = await keepPages(await fieldDoc({ states: ["N", "N", "N"], ap: "stream", field: { FT: "Ch", V: S("B"), Opt: [S("A"), S("B"), S("C")] } }), [0, 2]);
  const f = await fieldNamed(choice.bytes, "f");
  assert.equal(value(f, "V"), "(B)");
  assert.equal(value(f, "Opt"), "[ (A) (B) (C) ]");
});

test("변이 N5: /Opt 가 있는 라디오의 정수 글 /V 는 걸러진 /Opt 의 새 위치로 다시 적고 PDF.js 값·켜짐이 원본과 같다", async () => {
  const src = await fieldDoc({ states: ["A", "B", "C"], on: 2, field: { ...RADIO, V: "2", Opt: [S("x"), S("SECRETOPT"), S("z")] } });
  const out = await keepPages(src, [0, 2]);
  const f = await fieldNamed(out.bytes, "f");
  assert.equal(value(f, "V"), "/1");
  assert.equal(value(f, "Opt"), "[ (x) (z) ]");
  const before = await buttons(src);
  const after = await buttons(out.bytes);
  assert.deepEqual(after.map((b) => b[0] === b[1]), [before[0]?.[0] === before[0]?.[1], before[2]?.[0] === before[2]?.[1]]);
  assert.equal(await appearsAnywhere(out.bytes, "SECRETOPT"), false);
});
