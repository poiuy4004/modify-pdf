// 조각(폰트 사전) 하나의 신원과 꼴 정보(4단계 C 과제 2 — D4·D20). 화면이 어느 조각을 판정할지·대체 글꼴을 무엇으로 할지 엔진에 다시 묻지 않고
// 정하게 한다. FontSlot 타입은 core/line-info.ts 에 있다(과제 4 — 꼴은 D20 그대로).
// 열쇠: 간접 사전이면 `${원본 번호}:${참조 "N G"}`, 아니면 `${원본 번호}:direct:${쪽}:${자원 이름}`(판정 불가).
// judgeable = 간접 사전 + 내장 + Type 3 아님(계획 개정 1 — 프로그램 꼴은 묻지 않는다: 윤곽은 판정 워커의 PDF.js 가 읽는다).
import { PDFArray, PDFDict, PDFRef, type PDFContext } from "@cantoo/pdf-lib";
import type { SourceId } from "../core/doc-state.ts";
import type { FontSlot } from "../core/line-info.ts";
import { fontContext, type LineFont } from "./line-font.ts";
import { dictAt, get, hasFontProgram, nameOf, numOf, stripTag } from "./line-font-dict.ts";

export type { FontSlot };

const REF_ID = /^(\d+) (\d+) R$/;
const SERIF_FLAG = 2;
const BOLD_WEIGHT = 600;

/** 간접 사전 id("12 0 R") → 열쇠 꼬리("12 0"). 아니면 null */
export const refTail = (id: string): string | null => {
  const m = REF_ID.exec(id);
  return m === null ? null : `${m[1]} ${m[2]}`;
};

/** 꼬리표가 붙은 그대로의 이름들: 위 사전 /BaseFont, Type0 이면 자손 /BaseFont 도(PDF.js 폰트 이름은 Type0 이면 자손의 것 — 설치본 translateFont) */
export function rawNames(ctx: PDFContext, dict: PDFDict): string[] {
  const kids = nameOf(ctx, dict, "Subtype") === "Type0" ? get(ctx, dict, "DescendantFonts") : undefined;
  const kid = kids instanceof PDFArray && kids.size() > 0 ? ctx.lookup(kids.get(0)) : undefined;
  const names = [nameOf(ctx, dict, "BaseFont"), kid instanceof PDFDict ? nameOf(ctx, kid, "BaseFont") : undefined];
  return [...new Set(names.filter((n): n is string => typeof n === "string" && n !== ""))];
}

/** 폰트 사전에서 읽은 조각 정보 */
export function slotFromDict(key: string, ctx: PDFContext, dict: PDFDict): FontSlot {
  const sub = nameOf(ctx, dict, "Subtype");
  const kind: FontSlot["kind"] = sub === "Type0" ? "type0" : sub === "Type3" ? "type3" : sub === "TrueType" ? "truetype" : "type1";
  const kids = get(ctx, dict, "DescendantFonts");
  const kid = kind === "type0" && kids instanceof PDFArray && kids.size() > 0 ? ctx.lookup(kids.get(0)) : undefined;
  const holder = kid instanceof PDFDict ? kid : dict;
  const descriptor = dictAt(ctx, holder, "FontDescriptor");
  const embedded = kind === "type3" || hasFontProgram(ctx, descriptor);
  const flags = numOf(get(ctx, descriptor, "Flags"));
  const weight = numOf(get(ctx, descriptor, "FontWeight"));
  return {
    key, baseName: stripTag(nameOf(ctx, dict, "BaseFont") ?? ""), embedded, kind,
    serif: flags === undefined || !Number.isInteger(flags) ? null : (flags & SERIF_FLAG) !== 0,
    bold: weight === undefined ? null : weight >= BOLD_WEIGHT,
    judgeable: kind !== "type3" && embedded,
  };
}

/** 사전을 읽을 수 없는 조각(직접 사전) — LineFont 의 값만, 판정 불가 */
const bareSlot = (key: string, font: LineFont): FontSlot => ({
  key, baseName: font.baseName, embedded: font.embedded, kind: font.kind === "type0" ? "type0" : font.kind === "type3" ? "type3" : "type1",
  serif: null, bold: null, judgeable: false,
});

/** LineFont(그 쪽 pageIndex 의 자원 이름 resName 으로 찍힌) → 조각 */
export function slotOf(sourceId: SourceId, font: LineFont, pageIndex: number, resName: string): FontSlot {
  const tail = refTail(font.id);
  if (tail === null) return bareSlot(`${sourceId}:direct:${pageIndex}:${resName}`, font);
  const key = `${sourceId}:${tail}`;
  const ctx = fontContext(font);
  const [n, g] = tail.split(" ").map(Number) as [number, number];
  const dict = ctx === null ? undefined : ctx.lookup(PDFRef.of(n, g));
  return ctx !== null && dict instanceof PDFDict ? slotFromDict(key, ctx, dict) : bareSlot(key, font);
}
