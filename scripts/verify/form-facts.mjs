// 5단계 C 과제 17: verify:forms 자식(form-child.mjs)의 사전 읽기 사실 — c1(pdf-lib 사전·PDF.js 값)·c3(DA 글꼴이 /DR 에)·c2 의 모양 스트림 번호.
// c4 칸 해시는 form-hash.mjs. 칸 걸음은 엔진의 한도 있는 걸음(form-walk.ts walkFields·form-place.ts placedWidgets — 열 때·채울 때와 같은 위젯 차례)을 쓴다. 값·이름은 돌려주지 않는다(GC21).
import { PDFDict, PDFDocument, PDFName, PDFRef } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { sameFieldValue } from "../../src/core/form-values.ts";
import { createDeadline } from "../../src/engine/deadline.ts";
import { parseDa } from "../../src/engine/form-da.ts";
import { placedWidgets, placements, readForms } from "../../src/engine/form-read.ts";
import { inherited, textOf, walkFields } from "../../src/engine/form-walk.ts";
import { lookupAs } from "../../src/engine/pdf-lookup.ts";
import { N } from "../../src/engine/pdf-name.ts";

/** 바이트를 열어 칸 이름(하나뿐인 것) → { walked, placed } 와 요약 */
export async function locate(bytes) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true });
  const ctx = pdf.context, acro = lookupAs(ctx, pdf.catalog.get(N("AcroForm")), PDFDict);
  const fields = new Map(), seen = new Map();
  if (acro !== undefined) {
    const place = placements(ctx, pdf.getPages().map((p) => p.ref));
    for (const w of walkFields(ctx, acro).fields) { seen.set(w.name, (seen.get(w.name) ?? 0) + 1); fields.set(w.name, { walked: w, placed: placedWidgets(w, place) }); }
    for (const [name, n] of seen) if (n > 1) fields.delete(name); // 겹친 이름(D28)은 막힌 칸이라 보지 않는다
  }
  const summary = readForms(pdf, createDeadline({ timeLimitMs: 30_000 }));
  return { bytes, pdf, ctx, acro, fields, summary, byName: new Map((summary?.fields ?? []).map((f) => [f.name, f])) };
}

/** PDF.js 가 읽은 값 기대: 라디오는 고른 위젯의 내보내기 값(/Opt 가 있으면 그것 — 개정 1 I2), 체크는 켬 이름, 고르기는 내보내기 값 */
export function pdfjsExpected(field, value) {
  if (value.kind === "text") return [value.text];
  if (value.kind === "check") return [value.on ? field.widgets.find((w) => w.onState !== null)?.onState ?? "" : "Off"];
  if (value.kind === "radio") return [field.options[value.widget]?.value ?? field.widgets[value.widget]?.onState ?? ""];
  return [...value.values];
}

/** getFieldObjects(설치본은 Map) — 이름 → 객체 목록 */
export async function pdfjsObjects(bytes) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try { const o = await (await task.promise).getFieldObjects(); return new Map(o === null ? [] : [...o]); } finally { await task.destroy(); }
}

/** 같은 값인가. RadiosInUnison 라디오는 같은 켬 이름 위젯이 함께 켜지므로(D12) 읽은 위젯의 켬 이름이 고른 위젯의 것과 같으면 같다 */
function sameRead(field, read, value) {
  if (read?.original == null) return false;
  if (sameFieldValue(read.original, value)) return true;
  const on = (w) => (w === null ? null : field.widgets[w]?.onState ?? null);
  return value.kind === "radio" && field.unison && read.original.kind === "radio" && on(read.original.widget) !== null && on(read.original.widget) === on(value.widget);
}

/** c1: picks([{ name, field, value }]) 마다 pdf-lib 사전 읽기(/AS 로 위젯을 가르는 엔진 읽기)와 PDF.js 값이 넣은 값과 같은가 */
export function valueFacts(after, objs, picks) {
  return picks.map(({ name, field, value }) => {
    const lib = sameRead(field, after.byName.get(name), value);
    const list = objs.get(name) ?? [], want = pdfjsExpected(field, value);
    // 체크·라디오: PDF.js 는 위젯마다 항목을 내고, 켬 이름이 위젯마다 다른 체크(라디오로 읽음 — D12)는 꺼진 위젯이 "Off" 를 낸다 — 값 있는(Off 아닌) 항목이 모두 고른 값이어야 한다
    const on = list.map((o) => o.value).filter((v) => v !== undefined && v !== "Off" && v !== "");
    const got = list.find((o) => o.value !== undefined)?.value;
    const pdfjs = value.kind === "radio" || value.kind === "check"
      ? on.length > 0 && on.every((v) => String(v) === want[0])
      : JSON.stringify([got].flat().map(String)) === JSON.stringify(want);
    return { lib, pdfjs };
  });
}

/** 위젯의 유효 /DA 글꼴 이름(자기 → 칸 사슬 → AcroForm) */
function daFont(ctx, acro, walked, widget) {
  const da = textOf(ctx.lookup(widget.get(N("DA")))) ?? textOf(inherited(ctx, walked.chain, "DA")) ?? textOf(ctx.lookup(acro.get(N("DA")))) ?? "";
  return parseDa(da).font;
}

/** c3: 바꾼(글·고르기) 칸의 남은 위젯마다 DA 글꼴 이름이 /DR /Font 에 있는가 */
export function daFacts(after, names) {
  const fonts = lookupAs(after.ctx, lookupAs(after.ctx, after.acro?.get(N("DR")), PDFDict)?.get(N("Font")), PDFDict);
  return names.flatMap((name) => (after.fields.get(name)?.placed ?? []).map((p) => {
    const font = daFont(after.ctx, after.acro, after.fields.get(name).walked, p.w.dict);
    return font !== null && fonts?.has(N(font)) === true;
  }));
}

/** c2: 칸의 첫 남은 위젯 /AP /N 스트림 번호와 그 자원 글꼴 ref 들(한글 칸마다 글꼴이 다른지 — D10) */
export function apTarget(at, name) {
  const p = at.fields.get(name)?.placed[0];
  const ref = lookupAs(at.ctx, p?.w.dict.get(N("AP")), PDFDict)?.get(N("N"));
  if (!(ref instanceof PDFRef)) return null;
  const stream = at.ctx.lookup(ref);
  const fonts = lookupAs(at.ctx, lookupAs(at.ctx, stream?.dict?.get(N("Resources")), PDFDict)?.get(N("Font")), PDFDict);
  return { num: ref.objectNumber, gen: ref.generationNumber, fonts: (fonts?.values() ?? []).map(String).sort().join(",") };
}

/** /AcroForm /XFA 가 있나 · 쪽에 달린 위젯 차례의 /AS 이름 */
export const hasXfa = (at) => at.acro?.has(N("XFA")) === true;
export const asStates = (at, name) => (at.fields.get(name)?.placed ?? []).map((p) => lookupAs(at.ctx, p.w.dict.get(N("AS")), PDFName)?.decodeText() ?? "");
