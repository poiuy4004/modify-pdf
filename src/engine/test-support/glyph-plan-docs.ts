// 시험 전용(4단계 C 과제 7): 보유 글꼴 부분 집합(pdf-lib — Type0 Identity-H, 3단계 embedSubset 과 같은 길)으로 찍은 줄의 문서와
// 계획(glyphModel → applyLineFormats → needs 달기)을 한 번에 돌리는 도우미.
import * as fontkit from "@cantoo/fontkit";
import { PDFDict, PDFDocument, PDFName, type PDFFont } from "@cantoo/pdf-lib";
import { ownedKey, type FontTag, type LineFontChoice } from "../../core/glyph-font-key.ts";
import type { FontKey } from "../../core/objects.ts";
import { registerFont } from "../font-registry.ts";
import { relayoutLine, type PageModel } from "../line-apply.ts";
import { applyLineFormats } from "../line-format-apply.ts";
import { slotOf } from "../line-font-sample-slot.ts";
import { glyphModel, withNeeds, type GlyphPage } from "../line-glyph-plan.ts";
import type { EditInput } from "../line-plan.ts";
import { fontBytes } from "./fonts.ts";

/** 찍기 하나: (글꼴, 글) → `/이름 20 Tf <hex> Tj` */
export type Show = (k: FontKey, text: string) => string;

/** 쪽 하나짜리 문서. body 가 내용을 짠다(BT·Td·ET 는 body 가 적는다) */
export async function embeddedLines(keys: readonly FontKey[], body: (show: Show) => string, extra?: (doc: PDFDocument) => Record<string, unknown>): Promise<PDFDocument> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const fonts = new Map<FontKey, PDFFont>();
  for (const k of keys) fonts.set(k, await pdf.embedFont(fontBytes(k), { subset: true }));
  const page = pdf.addPage([612, 792]);
  const names = new Map<FontKey, string>();
  for (const [k, f] of fonts) names.set(k, page.node.newFontDictionary(f.name, f.ref).asString());
  const content = body((k, text) => `${names.get(k)} 20 Tf ${fonts.get(k)!.encodeText(text).toString()} Tj`);
  page.node.set(PDFName.of("Contents"), pdf.context.register(pdf.context.stream(content)));
  if (extra !== undefined) {
    const font = page.node.Resources()!.lookup(PDFName.of("Font"), PDFDict);
    for (const [n, v] of Object.entries(extra(pdf))) font.set(PDFName.of(n), v as never);
  }
  return PDFDocument.load(await pdf.save({ useObjectStreams: false }), { updateMetadata: false });
}

/** 쪽 0 의 계획 자리: 조각 열쇠는 원본 "a", 이름 집합은 쪽 자원의 /Font 이름 */
export function pageOf(doc: PDFDocument): GlyphPage {
  const font = doc.getPage(0).node.Resources()!.lookup(PDFName.of("Font"), PDFDict);
  return { slot: (f, name) => slotOf("a", f, 0, name), names: new Set(font.keys().map((k) => k.decodeText())) };
}

/** 보유 글꼴을 등록소에 넣는다 */
export async function registerOwned(...keys: FontKey[]): Promise<void> {
  for (const k of keys) await registerFont(ownedKey(k), fontBytes(k), fontkit);
}

export const choice = (k: FontKey, tag: FontTag = "imported", name = "본고딕 보통"): LineFontChoice => ({ key: ownedKey(k), tag, name });

/** computeLines 와 같은 차례: 살피기·조각·덮개 → 서식 단계 → glyph-missing 에 needs */
export async function planGlyphs(model: PageModel, edits: readonly EditInput[], page: GlyphPage) {
  const g = await glyphModel(model, edits, page);
  const result = withNeeds(applyLineFormats(g.model, edits, relayoutLine), edits, g.needs);
  return { g, result };
}
