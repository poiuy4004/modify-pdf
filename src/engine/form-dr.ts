// AcroForm /DR 글꼴 등록과 남는 채우기 글꼴 빼기(5단계 C D10·D29). /DR 은 원본이 여러 곳에서 나눠 쓸 수 있어 사본을 고친다(GC16 ③).
import { PDFArray, PDFDict, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFFont } from "@cantoo/pdf-lib";
import { FORM_MAX_DEPTH } from "./build-forms.ts";
import { parseDa } from "./form-da.ts";
import { textOf } from "./form-walk.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { N } from "./pdf-name.ts";

/** /DR 과 /DR /Font 를 사본으로 바꿔(이 저장이 만든 것은 owned 에 기억해 두 번 베끼지 않는다) 글꼴 사전을 돌려준다 */
function ownedFontDict(ctx: PDFContext, acroForm: PDFDict, owned: WeakSet<PDFDict>): PDFDict {
  let dr = lookupAs(ctx, acroForm.get(N("DR")), PDFDict);
  if (dr === undefined || !owned.has(dr)) {
    dr = dr?.clone(ctx) ?? ctx.obj({});
    owned.add(dr);
    acroForm.set(N("DR"), dr);
  }
  let fonts = lookupAs(ctx, dr.get(N("Font")), PDFDict);
  if (fonts === undefined || !owned.has(fonts)) {
    fonts = fonts?.clone(ctx) ?? ctx.obj({});
    owned.add(fonts);
    dr.set(N("Font"), fonts);
  }
  return fonts;
}

/** 글꼴을 /DR /Font 사본에 넣고 그 이름을 돌려준다. 같은 ref 가 이미 있으면 그 이름 */
export function registerDrFont(ctx: PDFContext, acroForm: PDFDict, font: PDFFont, owned: WeakSet<PDFDict>): string {
  const fonts = ownedFontDict(ctx, acroForm, owned);
  for (const [k, v] of fonts.entries()) if (v === font.ref) return k.decodeText();
  const base = font.name.replace(/[^A-Za-z0-9_+-]/g, "_") || "F";
  let name = base;
  for (let i = 2; fonts.has(N(name)); i++) name = `${base}_${i}`;
  fonts.set(N(name), font.ref);
  return name;
}

/**
 * 결과 쪽(rebuilt.kept — 다시 짠 쪽 차례의 ref 목록)의 /Annots 에 달린 사전들. 카탈로그 쪽 트리를 걷지 않으므로 깊이·개수 한도가 없다(최종 고침 E1 —
 * 쪽 트리 걸음이 10만 쪽에서 끊겨 가린 칸 글꼴이 남던 길). 과제 10 의 지우기 뒤 판정(form-finish-judge.ts)도 같은 목록을 쓴다
 */
export function attachedAnnots(ctx: PDFContext, pages: readonly PDFRef[]): Set<PDFDict> {
  const out = new Set<PDFDict>();
  for (const ref of pages) {
    const page = lookupAs(ctx, ref, PDFDict);
    for (const raw of lookupAs(ctx, page?.get(N("Annots")), PDFArray)?.asArray() ?? []) {
      const a = lookupAs(ctx, raw, PDFDict);
      if (a !== undefined) out.add(a);
    }
  }
  return out;
}

/** /AP /N(스트림 하나이거나 상태 사전)의 스트림들 */
function normalStreams(ctx: PDFContext, widget: PDFDict): PDFStream[] {
  const ap = lookupAs(ctx, widget.get(N("AP")), PDFDict);
  const n = ctx.lookup(ap?.get(N("N")));
  if (n instanceof PDFStream) return [n];
  if (!(n instanceof PDFDict)) return [];
  return n.values().map((v) => ctx.lookup(v)).filter((v): v is PDFStream => v instanceof PDFStream);
}

/** 위젯이 쓰는 글꼴: /AP /N 자원의 글꼴 ref 와 /DA(자기와 /Parent 사슬)의 글꼴 이름 */
function collectUsed(ctx: PDFContext, widget: PDFDict, refs: Set<PDFRef>, names: Set<string>): void {
  for (const s of normalStreams(ctx, widget)) {
    const fonts = lookupAs(ctx, lookupAs(ctx, s.dict.get(N("Resources")), PDFDict)?.get(N("Font")), PDFDict);
    for (const v of fonts?.values() ?? []) if (v instanceof PDFRef) refs.add(v);
  }
  const seen = new Set<PDFDict>();
  for (let d: PDFDict | undefined = widget; d !== undefined && !seen.has(d) && seen.size <= FORM_MAX_DEPTH; d = lookupAs(ctx, d.get(N("Parent")), PDFDict)) {
    seen.add(d);
    const da = textOf(ctx.lookup(d.get(N("DA"))));
    const font = da === null ? null : parseDa(da).font;
    if (font !== null) names.add(font);
  }
}

/**
 * D29: registered(이 저장이 넣은 이름 → 글꼴 ref) 가운데 남은 위젯(결과 쪽 pages 의 /Annots 에 달린 위젯)이 가리키지 않는 것을 /DR /Font 에서 뺀다.
 * 결과 쪽 목록은 끊기지 않는다(E1). /DA 의 /Parent 사슬만 깊이 한도로 묶이고, 끊기면 덜 본 쪽이라 글꼴을 더 빼는 쪽(가린 값이 남는 쪽이 아니다)이다.
 * 객체 자체는 쓸기가 치운다. 뺀 개수. 원래 DR 글꼴(registered 에 없는 것)은 건드리지 않는다
 */
export function pruneFillFonts(pdf: PDFDocument, acroForm: PDFDict, registered: ReadonlyMap<string, PDFRef>, pages: readonly PDFRef[]): number {
  const ctx = pdf.context;
  const refs = new Set<PDFRef>(), names = new Set<string>();
  for (const a of attachedAnnots(ctx, pages)) collectUsed(ctx, a, refs, names);
  const fonts = lookupAs(ctx, lookupAs(ctx, acroForm.get(N("DR")), PDFDict)?.get(N("Font")), PDFDict);
  if (fonts === undefined) return 0;
  let removed = 0;
  for (const [name, ref] of registered) {
    if (names.has(name) || refs.has(ref) || fonts.get(N(name)) !== ref) continue;
    fonts.delete(N(name));
    removed++;
  }
  return removed;
}
