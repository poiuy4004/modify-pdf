// 글·고르기 칸 채우기의 쓰기 도우미(5단계 C D9·D13·D25): 모양 스트림 달기·열쇠 되돌리기(/RV 포함 — E4)·/V 쓰기.
import { PDFHexString } from "@cantoo/pdf-lib";
import type { PDFDict, PDFDocument, PDFFont, PDFObject, PDFOperator, PDFRef, PDFWidgetAnnotation } from "@cantoo/pdf-lib";
import type { FormField } from "../core/form-fields.ts";
import type { FieldValue } from "../core/form-values.ts";
import { inherited, type WalkedField } from "./form-walk.ts";
import { N } from "./pdf-name.ts";

/** 설치본 PDFField.createAppearanceStream 과 같은 꼴의 모양 스트림을 등록한다 */
export function appearanceRef(pdf: PDFDocument, widget: PDFWidgetAnnotation, ops: PDFOperator[], font: PDFFont): PDFRef {
  const { width, height } = widget.getRectangle();
  const stream = pdf.context.formXObject(ops, {
    Resources: { Font: { [font.name]: font.ref } },
    BBox: pdf.context.obj([0, 0, width, height]),
    Matrix: pdf.context.obj([1, 0, 0, 1, 0, 0]),
  });
  return pdf.context.register(stream);
}

const hex = (s: string): PDFHexString => PDFHexString.fromText(s);
const KEYS = ["V", "I", "DA", "AP", "RV"] as const;

/** 바꿀 열쇠를 찍어 두고, 부르면 되돌린다(D25 — 값과 모양이 갈린 칸을 남기지 않는다). 없던 열쇠는 지운다 */
export function snapshot(dicts: Iterable<PDFDict>): () => void {
  const saved = [...new Set(dicts)].map((d) => [d, KEYS.map((k) => [k, d.get(N(k))] as const)] as const);
  return () => {
    for (const [d, kv] of saved) for (const [k, v] of kv) { if (v === undefined) d.delete(N(k)); else d.set(N(k), v as PDFObject); }
  };
}

/** 고르기 값의 글: 내보내기 값 → 라벨(없으면 값 그대로) */
export const labelsOf = (field: FormField, values: readonly string[]): string[] =>
  values.map((v) => field.options.find((o) => o.value === v)?.label ?? v);

/** 문자열 하나면 문자열, 여럿이면 배열 */
function strings(pdf: PDFDocument, list: readonly string[]): PDFObject {
  return list.length === 1 ? hex(list[0]!) : pdf.context.obj(list.map(hex));
}

/** 그리는 동안 공급자가 읽을 /V: 글 = 글, 고르기 = 라벨(D13) */
export function setDrawValue(pdf: PDFDocument, dict: PDFDict, field: FormField, value: FieldValue, text?: string): void {
  if (value.kind === "text") dict.set(N("V"), hex(text ?? value.text));
  else if (value.kind === "choice") dict.set(N("V"), strings(pdf, labelsOf(field, value.values)));
}

/**
 * /V 를 쓴다: 글 = 글(끝 칸의 옛 서식 글 /RV 는 지운다 — E4. /DV 는 문서가 정한 기본값, 부모 /V 는 다른 끝 칸이 물려받을 수 있어 그대로 둔다),
 * 고르기 = 내보내기 값. 목록은 /I 오름차순, 콤보는 /I 를 뺀다. 선택이 없으면 /I 를 지우고, /V 는 사슬(끝 칸과 조상)에 /DV 도 조상 /V 도 없을 때만
 * 지운다(E8). 그 밖에는 /V [] 를 둔다 — /V 가 없으면 pdf.js 는 /DV 를 값으로 쓰고(NeedAppearances 면 다시 그린다), 끝 칸은 조상 /V 를 물려받는다(R1)
 */
export function writeValue(pdf: PDFDocument, walked: WalkedField, field: FormField, value: FieldValue): void {
  const dict = walked.dict;
  if (value.kind === "text") { dict.set(N("V"), hex(value.text)); dict.delete(N("RV")); return; }
  if (value.kind !== "choice") return;
  if (value.values.length === 0) {
    dict.delete(N("I"));
    const keep = inherited(pdf.context, walked.chain, "DV") !== undefined || inherited(pdf.context, walked.chain.slice(0, -1), "V") !== undefined;
    if (!keep) dict.delete(N("V"));
    else dict.set(N("V"), pdf.context.obj([]));
    return;
  }
  dict.set(N("V"), strings(pdf, value.values));
  if (field.kind === "list") {
    const idx = value.values.map((v) => field.options.findIndex((o) => o.value === v)).sort((a, b) => a - b);
    dict.set(N("I"), pdf.context.obj(idx));
  } else dict.delete(N("I"));
}
