// src/engine/form-fonts.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { prepareFormFonts } from "./form-fonts.ts";
import { formDoc } from "./test-support/form-docs.ts";
import { fontPayload } from "./test-support/fonts.ts";
import { EngineError } from "./errors.ts";

const HELV = { family: "helvetica", bold: false, standard: true } as const;
const open = async () => {
  const pdf = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  return { pdf, acro: pdf.context.lookup(pdf.catalog.get(PDFName.of("AcroForm")), PDFDict) };
};

test("forField: 한글 칸마다 다른 부분 글꼴, 영문은 같은 표준 14 를 나눈다, 모두 DR 사본에 든다(D10·I16)", async () => {
  const { pdf, acro } = await open();
  const drBefore = acro.get(PDFName.of("DR"));
  const fonts = prepareFormFonts(pdf, acro, { images: {}, fonts: fontPayload("sans-400") } as never);
  const k1 = (await fonts.forField("홍길동", HELV))!;
  const k2 = (await fonts.forField("서울", HELV))!;
  const e1 = (await fonts.forField("abc", { ...HELV, family: "times" }))!;
  const e2 = (await fonts.forField("xyz", { ...HELV, family: "times" }))!;
  assert.equal(k1.substitute, true);
  assert.notEqual(k1.font.ref, k2.font.ref);
  assert.notEqual(k1.key, k2.key);
  assert.equal(e1.font.ref, e2.font.ref);
  assert.equal(e1.substitute, false);
  const font = pdf.context.lookup(pdf.context.lookup(acro.get(PDFName.of("DR")), PDFDict).get(PDFName.of("Font")), PDFDict);
  for (const k of [k1, k2, e1]) assert.equal(font.get(PDFName.of(k.key)), k.font.ref); // M3: DA 가 가리킬 이름 = 등록한 ref
  assert.notEqual(acro.get(PDFName.of("DR")), drBefore); // 사본(GC16 ③)
  assert.deepEqual([...fonts.registered.values()].sort(), [k1.font.ref, k2.font.ref, e1.font.ref].sort());
});

test("forField: Noto 에 없는 글자는 null", async () => {
  const { pdf, acro } = await open();
  const fonts = prepareFormFonts(pdf, acro, { images: {}, fonts: fontPayload("sans-400") } as never);
  assert.equal((await fonts.forField("☑", { family: null, bold: false, standard: false })) === null, true);
});

test("forField: 짐에 sans-400 이 없으면 영문은 되고 한글에서만 font-unavailable(C1)", async () => {
  const { pdf, acro } = await open();
  const fonts = prepareFormFonts(pdf, acro, { images: {}, fonts: {} } as never);
  assert.ok(await fonts.forField("abc", HELV));
  await assert.rejects(fonts.forField("홍길동", HELV), (e) => e instanceof EngineError && e.code === "font-unavailable");
});

test("forField: 간접 /DR·/Font 도 원본 사전은 그대로 두고 사본에 넣는다(M1)", async () => {
  const { pdf, acro } = await open();
  const ctx = pdf.context;
  const font = ctx.register(ctx.obj({}));
  const fontDict = ctx.obj({ Helv: font });
  const dr = ctx.obj({ Font: ctx.register(fontDict) });
  acro.set(PDFName.of("DR"), ctx.register(dr));
  const before = fontDict.keys().map(String).join();
  const fonts = prepareFormFonts(pdf, acro, { images: {}, fonts: fontPayload("sans-400") } as never);
  await fonts.forField("홍길동", HELV);
  assert.equal(fontDict.keys().map(String).join(), before);
  assert.equal(dr.has(PDFName.of("Font")), true);
});

test("forField: 줄바꿈 낀 한글은 되고, 표준이 아닌 힌트는 substitute(M3)", async () => {
  const { pdf, acro } = await open();
  const fonts = prepareFormFonts(pdf, acro, { images: {}, fonts: fontPayload("sans-400") } as never);
  assert.equal((await fonts.forField("홍길동\n서울", HELV)) === null, false);
  const a = await fonts.forField("abc", { ...HELV, standard: false });
  const b = await fonts.forField("abc", { family: null, bold: false, standard: true });
  assert.equal(a!.substitute, true);
  assert.equal(b!.substitute, true);
});
