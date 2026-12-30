// 끝 칸 하나를 FormField 로 읽는다(5단계 C 과제 5, D7 막힘 순서). 칸 트리는 공격자가 만든 것으로 본다 — 던지지 않고 막는다.
import { PDFArray, PDFDict, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import type { FormBlock, FormField, FormFieldKind, FormWidget } from "../core/form-fields.ts";
import { effectiveDa, fontHintOf, parseDa } from "./form-da.ts";
import { placedWidgets, type Placement } from "./form-place.ts";
import { buttonOptions, onStateOf, optionsOf, originalOf, tooManyOptions, UNREADABLE } from "./form-value-read.ts";
import { chainIntact, inherited, type WalkedField } from "./form-walk.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

const FF = { readOnly: 1, required: 2, multiline: 4096, password: 8192, radio: 32768, push: 65536, combo: 131072, fileSelect: 1048576, multiSelect: 2097152, comb: 16777216, rich: 33554432 } as const;
const NONE_FONT = { family: null, bold: false, standard: false } as const;

const numOf = (o: unknown): number | null => (o instanceof PDFNumber ? o.asNumber() : null);

function boxOf(ctx: PDFContext, w: PDFDict): Box {
  const a = lookupAs(ctx, w.get(N("Rect")), PDFArray)?.asArray().map((x) => numOf(ctx.lookup(x)));
  if (a === undefined || a.length < 4 || a.slice(0, 4).some((x) => x === null || !Number.isFinite(x))) return [0, 0, 0, 0];
  const [x0, y0, x1, y1] = a as number[];
  return [Math.min(x0!, x1!), Math.min(y0!, y1!), Math.max(x0!, x1!), Math.max(y0!, y1!)];
}

function hasScript(ctx: PDFContext, d: PDFDict): boolean {
  if (d.has(N("AA"))) return true;
  const a = lookupAs(ctx, d.get(N("A")), PDFDict);
  return a !== undefined && hasName(a, "S", "JavaScript");
}

/** 칸 사전이나 위젯(또는 조상)에 /AA 나 JavaScript /A 가 있는가 — 실행하지 않고 있음만 센다(GC20) */
export const fieldHasScript = (ctx: PDFContext, f: WalkedField): boolean =>
  f.chain.some((d) => hasScript(ctx, d)) || f.widgets.some((w) => hasScript(ctx, w.dict));

/** 스크립트가 있는 끝 칸 수(과제 10 이 D22 의 스크립트 줄에 쓴다) */
export const scriptCount = (ctx: PDFContext, fields: readonly WalkedField[]): number => fields.filter((f) => fieldHasScript(ctx, f)).length;

interface Kind { readonly kind: FormFieldKind; readonly block: FormBlock | null }

const flag = (ff: number, b: number): boolean => (ff & b) !== 0;

function kindFrom(ftName: string | null, ff: number, ons: readonly (string | null)[]): FormFieldKind {
  if (ftName === "Tx") return "text";
  if (ftName === "Ch") return flag(ff, FF.combo) ? "combo" : "list";
  if (ftName !== "Btn" || flag(ff, FF.push)) return "other";
  return flag(ff, FF.radio) || new Set(ons.filter((o) => o !== null)).size > 1 ? "radio" : "check";
}

/** D7 순서로 처음 걸리는 막힘 까닭(조기 반환) */
function blockOf(ctx: PDFContext, f: WalkedField, ftName: string | null, ff: number, kind: FormFieldKind, ons: readonly (string | null)[], placedCount: number): FormBlock | null {
  if (f.ref === null) return "direct-object";
  if (!chainIntact(ctx, f.chain)) return "broken-tree";
  if (ftName === "Sig") return "signature";
  if (ftName === "Btn" && flag(ff, FF.push)) return "push";
  if (kind === "other") return "unknown-type";
  if (ftName === "Tx" && flag(ff, FF.fileSelect)) return "file-select";
  if (ftName === "Tx" && flag(ff, FF.password)) return "password";
  if (ftName === "Tx" && flag(ff, FF.rich)) return "rich-text";
  if (flag(ff, FF.readOnly)) return "read-only";
  if (placedCount === 0) return "no-widget";
  return (kind === "check" || kind === "radio") && ons.some((o) => o === null) ? "no-appearance" : null;
}

function kindOf(ctx: PDFContext, f: WalkedField, ff: number, ons: readonly (string | null)[], placedCount: number): Kind {
  const ft = inherited(ctx, f.chain, "FT");
  const ftName = ft instanceof PDFName ? ft.decodeText() : null;
  const kind = kindFrom(ftName, ff, ons);
  return { kind, block: blockOf(ctx, f, ftName, ff, kind, ons, placedCount) };
}

function alignOf(ctx: PDFContext, f: WalkedField, acroForm: PDFDict): 0 | 1 | 2 {
  const q = numOf(inherited(ctx, f.chain, "Q")) ?? numOf(ctx.lookup(acroForm.get(N("Q")))) ?? 0;
  return q === 1 || q === 2 ? q : 0;
}

export function readField(ctx: PDFContext, f: WalkedField, place: Placement, acroForm: PDFDict): FormField {
  const placed = placedWidgets(f, place);
  const ons = placed.map((p) => onStateOf(ctx, p.w.dict));
  const ff = numOf(inherited(ctx, f.chain, "Ff")) ?? 0;
  const { kind, block: kindBlock } = kindOf(ctx, f, ff, ons, placed.length);
  const original = kind === "other" ? null : originalOf(ctx, kind, f, placed, ons);
  const manyOpt = kind !== "other" && tooManyOptions(ctx, f); // /Opt 가 상한을 넘으면 선택지를 만들지 않고 막는다(E6)
  const block = kindBlock ?? (original === UNREADABLE || manyOpt ? "unreadable-value" : null); // 풀지 못하거나 상한을 넘는 /V 는 값을 모르므로 막는다
  const widgets: FormWidget[] = placed.map((p, i) => ({ page: place.get(p.w.dict)!.page, rect: boxOf(ctx, p.w.dict), onState: ons[i] ?? null, annotIndex: place.get(p.w.dict)!.annotIndex }));
  const da = effectiveDa(ctx, placed[0]?.w.dict ?? f.widgets[0]?.dict ?? f.dict, f.chain, acroForm);
  const ml = numOf(inherited(ctx, f.chain, "MaxLen"));
  const maxLen = ml !== null && Number.isInteger(ml) && ml > 0 ? ml : null;
  const isBtn = kind === "check" || kind === "radio";
  const blockedKind = kind === "other";
  return {
    name: f.name, kind, block, widgets, maxLen,
    options: blockedKind || manyOpt ? [] : isBtn ? buttonOptions(ctx, f, placed, ons) : optionsOf(ctx, f),
    multiline: kind === "text" && (ff & FF.multiline) !== 0, comb: kind === "text" && maxLen !== null && (ff & FF.comb) !== 0,
    multiSelect: kind === "list" && (ff & FF.multiSelect) !== 0,
    required: (ff & FF.required) !== 0, script: fieldHasScript(ctx, f),
    unison: isBtn && ((ff & FF.rich) !== 0 || (kind === "radio" && !(ff & FF.radio))),
    original: original === UNREADABLE ? null : original,
    font: fontHintOf(ctx, acroForm, da), fontSize: parseDa(da).size ?? 0, align: alignOf(ctx, f, acroForm),
  };
}

/** 읽다가 던진 칸: 이름만 남기고 막는다. 던진 까닭을 따로 구분하는 막힘이 없어 사전을 못 따라간다는 뜻의 direct-object 를 쓴다(M6) */
export const blockedField = (name: string, block: FormBlock): FormField => ({
  name, kind: "other", block, widgets: [], options: [], maxLen: null, multiline: false, comb: false, multiSelect: false,
  required: false, script: false, unison: false, original: null, font: NONE_FONT, fontSize: 0, align: 0,
});
