// 기본 모양 문자열(/DA) 읽기·고치기와 글꼴 단서(5단계 C). /Tf 규칙은 pdf-lib appearances.ts 의 tfRegex 와 같다(개정 1 M11) — 찾기는 선형 스캔(최종 고침 E2).
import { PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { FORM_DA_MAX } from "../core/form-limits.ts";
import type { FontHint } from "../core/form-fields.ts";
import { textOf } from "./form-walk.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

export interface DaParts { readonly font: string | null; readonly size: number | null }

const DEFAULT_DA = "/Helv 0 Tf 0 g";
const SPACE = new Set(["\0", "\t", "\n", "\f", "\r", " "]);
const NUMBER = /^(?:\d*\.\d+|\d+)$/;

interface TfMatch { readonly index: number; readonly name: string; readonly size: string; readonly end: number }

/** 공백(pdf-lib tfRegex 의 [\0\t\n\f\r ])으로 가른 낱말과 시작 자리 */
function tokens(da: string): { start: number; text: string }[] {
  const out: { start: number; text: string }[] = [];
  for (let i = 0; i < da.length;) {
    while (i < da.length && SPACE.has(da[i]!)) i++;
    const start = i;
    while (i < da.length && !SPACE.has(da[i]!)) i++;
    if (i > start) out.push({ start, text: da.slice(start, i) });
  }
  return out;
}

/**
 * 마지막 Tf — pdf-lib tfRegex(/\/([^\s]+)\s+(\d*\.\d+|\d+)\s+Tf/g, 부호 없는 크기)의 마지막 일치와 같은 답을 선형 시간에 낸다(최종 고침 E2 — 정규식은
 * "/" 가 많으면 제곱 시간). 이름 = 낱말의 첫 "/" 뒤부터 낱말 끝(비면 안 됨), 다음 낱말 = 수 전체, 그다음 낱말이 "Tf" 로 시작. FORM_DA_MAX 를 넘으면 없는 것
 */
function lastTf(da: string): TfMatch | null {
  if (da.length > FORM_DA_MAX) return null;
  const t = tokens(da);
  for (let i = t.length - 3; i >= 0; i--) {
    const slash = t[i]!.text.indexOf("/");
    if (slash < 0 || slash === t[i]!.text.length - 1 || !NUMBER.test(t[i + 1]!.text) || !t[i + 2]!.text.startsWith("Tf")) continue;
    return { index: t[i]!.start + slash, name: t[i]!.text.slice(slash + 1), size: t[i + 1]!.text, end: t[i + 2]!.start + 2 };
  }
  return null;
}

export function parseDa(da: string): DaParts {
  const m = lastTf(da);
  return m === null ? { font: null, size: null } : { font: m.name, size: Number(m.size) };
}

/** 마지막 Tf 의 글꼴 이름만 key 로 바꾼다(크기·색 보존). Tf 가 없으면 끝에 ` /<key> 0 Tf` */
export function daWithFont(da: string, key: string): string {
  const m = lastTf(da);
  if (m === null) return `${da} /${key} 0 Tf`;
  const at = m.index + 1; // '/' 다음
  return da.slice(0, at) + key + da.slice(at + m.name.length);
}

/** 마지막 Tf 의 크기만 바꾼다(글꼴 이름·색 보존). Tf 가 없으면 DA 를 그대로 둔다 */
export function daWithSize(da: string, size: number): string {
  const m = lastTf(da);
  return m === null ? da : da.slice(0, m.index) + `/${m.name} ${size} Tf` + da.slice(m.end);
}

/**
 * 고친 /DA 글을 문자열 객체로(최종 고침 E3). 설치본 PDFString.of 는 글을 이스케이프 없이 "(글)" 로 그대로 쓰고(core/objects/PDFString.ts — "we will not
 * bother escaping") 우리가 읽은 /DA 는 이스케이프가 풀린 글이라, 원본의 \\) 가 짝 없는 ) 로 나가 사전에 열쇠가 끼어든다. 역슬래시·괄호를 이스케이프하고,
 * 한 바이트로 쓸 수 없는 글자(U+0100 이상 — 설치본 copyStringIntoBuffer 가 아래 8비트만 써서 괄호가 될 수 있다)는 "?" 로 바꾼다
 */
export function daString(da: string): PDFString {
  let out = "";
  for (const ch of da) out += ch.codePointAt(0)! > 0xff ? "?" : ch === "\\" || ch === "(" || ch === ")" ? `\\${ch}` : ch;
  return PDFString.of(out);
}

/** 쓸 수 있는 /DA 글: 글이 아니면 null, FORM_DA_MAX 를 넘으면 undefined(없는 것 — 다음 단계로) */
function daText(o: PDFObject | undefined): string | null | undefined {
  const t = textOf(o);
  return t !== null && t.length > FORM_DA_MAX ? undefined : t;
}

/** 유효 DA: 위젯 → 상속 → AcroForm → 기본값. 상한을 넘는 /DA 는 없는 것으로 보고 다음 단계(상속은 다음 조상)로 내려간다(E2) */
export function effectiveDa(ctx: PDFContext, widget: PDFDict, chain: readonly PDFDict[], acroForm: PDFDict): string {
  const own = daText(ctx.lookup(widget.get(N("DA"))));
  if (typeof own === "string") return own;
  let up: string | null | undefined;
  for (let i = chain.length - 1; up === undefined && i >= 0; i--) {
    const v = chain[i]!.get(N("DA"));
    if (v !== undefined) up = daText(ctx.lookup(v));
  }
  return up ?? daText(ctx.lookup(acroForm.get(N("DA")))) ?? DEFAULT_DA;
}

const STANDARD_14 = new Set([
  "Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique", "Times-Roman", "Times-Bold", "Times-Italic",
  "Times-BoldItalic", "Courier", "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique",
]);

function familyOf(name: string): FontHint["family"] {
  if (/Times|TimesNewRoman|TiRo/i.test(name)) return "times";
  if (/Courier|Cour/i.test(name)) return "courier";
  if (/Helvetica|Helv|Arial/i.test(name)) return "helvetica";
  return null;
}

/** DA 글꼴 이름 → DR 사전의 /BaseFont(없으면 이름 자체)와 글꼴 넣음 여부로 집안·굵기·표준 14 판정 */
export function fontHintOf(ctx: PDFContext, acroForm: PDFDict, da: string): FontHint {
  const key = parseDa(da).font;
  const fonts = lookupAs(ctx, lookupAs(ctx, acroForm.get(N("DR")), PDFDict)?.get(N("Font")), PDFDict);
  const font = key === null ? undefined : lookupAs(ctx, fonts?.get(N(key)), PDFDict);
  if (key === null || font === undefined) {
    const name = key ?? "";
    return { family: familyOf(name), bold: /Bold|Bd|Black|Heavy/i.test(name), standard: false };
  }
  const base = lookupAs(ctx, font.get(N("BaseFont")), PDFName)?.decodeText().replace(/^[A-Z]{6}\+/, "") ?? key;
  const desc = lookupAs(ctx, font.get(N("FontDescriptor")), PDFDict);
  const embedded = desc !== undefined && ["FontFile", "FontFile2", "FontFile3"].some((k) => desc.has(N(k)));
  return { family: familyOf(base), bold: /Bold|Bd|Black|Heavy/i.test(base), standard: STANDARD_14.has(base) && !embedded };
}
