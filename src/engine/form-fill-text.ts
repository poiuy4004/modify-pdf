// 글·고르기 칸 모양(5단계 C D9·D13·D25). pdf-lib 공급자를 정한 글꼴로 직접 부른다. setText 는 getForm 을 부르므로 쓰지 않는다(D1).
import {
  PDFDict, PDFDropdown, PDFOptionList, PDFTextField, PDFWidgetAnnotation, createPDFAcroField,
  defaultDropdownAppearanceProvider, defaultOptionListAppearanceProvider, defaultTextFieldAppearanceProvider, normalizeAppearance,
} from "@cantoo/pdf-lib";
import type { PDFDocument, PDFFont, PDFObject, PDFOperator, PDFRef } from "@cantoo/pdf-lib";
import type { FormField } from "../core/form-fields.ts";
import { displayText } from "../core/form-font.ts";
import type { FieldValue } from "../core/form-values.ts";
import { daString, daWithFont, daWithSize, effectiveDa, parseDa } from "./form-da.ts";
import { wrapMultiline } from "./form-fill-wrap.ts";
import { appearanceRef, setDrawValue, snapshot, writeValue } from "./form-fill-write.ts";
import type { FormFonts, PickedFont } from "./form-fonts.ts";
import type { PlacedWidget, WalkedField } from "./form-walk.ts";
import { N } from "./pdf-name.ts";

export interface TextFillResult {
  readonly outcome: "filled" | "substitute" | "undrawable";
  /** 칸·위젯 사전 → 원래 /DA (없던 열쇠는 undefined) */
  readonly originalDa: ReadonlyMap<PDFDict, PDFObject | undefined>;
  /** 위젯 사전 → 새로 단 /AP /N ref */
  readonly apRefs: ReadonlyMap<PDFDict, PDFRef>;
  /** /V 를 쓰지 않고 채움(선택을 모두 지운 고르기 — E8). 지우기 뒤 판정이 /V 없음을 [찾은 것 지우기]로 읽지 않게 */
  readonly valueless: boolean;
}

type Provider = (f: never, w: PDFWidgetAnnotation, font: PDFFont) => unknown;

/** 종류별 공급자 호출을 한 함수로 묶는다(칸 종류는 열 때 이미 걸렀다) */
function providerFor(pdf: PDFDocument, walked: WalkedField, field: FormField): (w: PDFWidgetAnnotation, font: PDFFont) => PDFOperator[] {
  const acro = createPDFAcroField(walked.dict, walked.ref!);
  const ref = walked.ref!;
  const [f, provider]: [unknown, Provider] =
    field.kind === "combo" ? [PDFDropdown.of(acro as never, ref, pdf), defaultDropdownAppearanceProvider as Provider]
    : field.kind === "list" ? [PDFOptionList.of(acro as never, ref, pdf), defaultOptionListAppearanceProvider as Provider]
    : [PDFTextField.of(acro as never, ref, pdf), defaultTextFieldAppearanceProvider as Provider];
  return (w, font) => (normalizeAppearance(provider(f as never, w, font) as PDFOperator[]) as { normal: PDFOperator[] }).normal;
}

/** 그리기 단계: 위젯마다 /DA 를 두고 공급자가 만든 연산을 모은다. /AP 는 쓰지 않는다. 여러 줄 글은 칸 너비로 나눈 글을 그린다 */
function drawAll(pdf: PDFDocument, walked: WalkedField, field: FormField, value: FieldValue, widgets: readonly PlacedWidget[],
  picked: PickedFont, das: readonly string[]): PDFOperator[][] {
  setDrawValue(pdf, walked.dict, field, value);
  const draw = providerFor(pdf, walked, field);
  return widgets.map((p, i) => {
    const w = PDFWidgetAnnotation.fromDict(p.w.dict);
    let da = das[i]!;
    if (value.kind === "text" && field.multiline && !field.comb) {
      const plan = wrapMultiline(value.text, picked.font, w, parseDa(da).size);
      setDrawValue(pdf, walked.dict, field, value, plan.text);
      if (plan.size !== null) da = daWithSize(da, plan.size);
    }
    p.w.dict.set(N("DA"), daString(da));
    return draw(w, picked.font);
  });
}

export async function fillTextLike(pdf: PDFDocument, acroForm: PDFDict, walked: WalkedField, field: FormField, value: FieldValue,
  widgets: readonly PlacedWidget[], fonts: FormFonts): Promise<TextFillResult> {
  const picked = await fonts.forField(displayText(field, value), field.font);
  if (picked === null) return { outcome: "undrawable", originalDa: new Map(), apRefs: new Map(), valueless: false };
  const dicts = [walked.dict, ...widgets.map((p) => p.w.dict)];
  const originalDa = new Map(dicts.map((d) => [d, d.get(N("DA"))] as const));
  const restore = snapshot(dicts);
  try {
    // 공급자가 칸 /DA 를 덮을 수 있어 위젯별 /DA 는 그리기 전에 모두 계산한다
    const das = widgets.map((p) => daWithFont(effectiveDa(pdf.context, p.w.dict, walked.chain, acroForm), picked.key));
    const ops = drawAll(pdf, walked, field, value, widgets, picked, das);
    // 쓰기 단계 — 모든 연산이 모인 뒤에만(D25)
    const apRefs = new Map<PDFDict, PDFRef>();
    writeValue(pdf, walked, field, value);
    // 칸 /DA 복원은 방어 코드: 위젯에 색·크기가 있으면 공급자는 칸 /DA 를 건드리지 않지만, 덮었을 때를 대비해 원래 값으로 돌린다
    const own = originalDa.get(walked.dict);
    if (own === undefined) walked.dict.delete(N("DA")); else walked.dict.set(N("DA"), own);
    widgets.forEach((p, i) => {
      const ref = appearanceRef(pdf, PDFWidgetAnnotation.fromDict(p.w.dict), ops[i]!, picked.font);
      p.w.dict.set(N("DA"), daString(das[i]!));
      p.w.dict.set(N("AP"), pdf.context.obj({ N: ref }));
      apRefs.set(p.w.dict, ref);
    });
    return { outcome: picked.substitute ? "substitute" : "filled", originalDa, apRefs, valueless: !walked.dict.has(N("V")) };
  } catch (e) {
    restore();
    throw e;
  }
}
