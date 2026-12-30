// 시험 전용(5단계 C 과제 1): 양식 시험 문서의 칸 목록 — 쪽 1 은 글 칸들, 쪽 2 는 단추·고르기·korean(쪽이 하나뿐이면 쪽 1 에 함께 둔다).
import type { PDFString } from "@cantoo/pdf-lib";
import { nm, S, formXObject } from "./fix7-docs.ts";
import { DUP_RADIO, FIELD, type FormDocSpec } from "./form-docs-spec.ts";
import { checkbox, choice, dictOf, leaf, plainAp, radio, text, widget, type Dict, type FormBuild } from "./form-docs-parts.ts";

const MULTILINE = 4096;
const da = (font: string, size: number, color = "0 g"): { DA: PDFString } => ({ DA: S(`/${font} ${size} Tf ${color}`) });

/** person(부모) → name(아이): /FT·/DA 는 부모에서 상속한다. orphan 은 아이의 /Parent 를, cycle 은 부모가 아이를 /Parent 로 */
function personName(b: FormBuild, spec: FormDocSpec): void {
  const parent = b.p.ctx.nextRef();
  const child = widget(b, 0, { T: S("name"), ...(spec.orphan === true ? {} : { Parent: parent }), AP: { N: plainAp(b) } });
  const own: Dict = { FT: nm("Tx"), T: S("person"), DA: S("/Helv 0 Tf 0 g"), Kids: [child], ...(spec.cycle === true ? { Parent: child } : {}) };
  b.p.ctx.assign(parent, dictOf(b.p.ctx, own));
  b.fields.push(parent);
}

/** 쪽 1: 글 칸들 */
export function textFields(b: FormBuild, spec: FormDocSpec): void {
  personName(b, spec);
  text(b, 0, FIELD.multi, { Ff: MULTILINE, ...da("Helv", 10) });
  text(b, 0, FIELD.memoAuto, { Ff: MULTILINE, ...da("Helv", 0) });
  text(b, 0, FIELD.comb, { Ff: 16777216, MaxLen: 5 });
  text(b, 0, FIELD.maxlen, { MaxLen: 4 });
  text(b, 0, FIELD.auto, da("Helv", 0, "0 0 1 rg"));
  text(b, 0, FIELD.readOnly, { Ff: 1 });
  text(b, 0, FIELD.required, { Ff: 2 });
  text(b, 0, FIELD.script, { AA: { C: { S: nm("JavaScript"), JS: S("1") } } });
  text(b, 0, FIELD.helv, { ...da("Helv", 9), V: S("old"), AP: { N: formXObject(b.p, "AP-HELV") } });
  text(b, 0, FIELD.embedded, da("TT0", 11));
  text(b, 0, FIELD.rotated, { MK: { R: 90 }, ...da("Helv", 10) });
  if (spec.bareWidget === true) text(b, 0, "bare", { V: S("bare") }, false);
  if (spec.duplicate === true) text(b, 0, FIELD.helv, da("Helv", 9));
}

/** 쪽 2: 단추·고르기·korean·서명 */
export function buttonFields(b: FormBuild, spec: FormDocSpec): void {
  const pg = b.p.pages.length > 1 ? 1 : 0;
  checkbox(b, pg, FIELD.check);
  radio(b, pg, FIELD.radio, 32768 + 33554432, ["M", "F", "M"], {}, spec.strayKid === true);
  radio(b, pg, FIELD.radioOpt, 32768, ["0", "1", "2"], { Opt: [S("basic"), S("basic"), S("pro")] });
  if (spec.dupRadio === true) radio(b, pg, DUP_RADIO, 32768, ["A", "B", "A"]);
  choice(b, pg, FIELD.combo, 131072, [["SEL", "서울"], ["BUS", "부산"]]);
  choice(b, pg, FIELD.list, 2097152, ["ko", "en", "ja"]);
  choice(b, pg, FIELD.listKo, 0, ["A", "기타", "Other"]);
  text(b, pg, FIELD.korean, da("KR", 10));
  if (spec.signature === true) leaf(b, pg, "sig", { FT: nm("Sig"), AP: { N: plainAp(b) } });
}
