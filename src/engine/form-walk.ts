// 양식 칸 걸음(5단계 C D2). pdf-lib getAllFields·getInheritableAttribute 는 순환 보호가 없어 쓰지 않는다(GC18).
// /Fields → /Kids 를 방문 집합·깊이·노드·시간 한도로 묶어 따라간다. 한도를 넘으면 complete 거짓.
import { PDFArray, PDFDict, PDFHexString, PDFRef, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { FORM_MAX_DEPTH, FORM_MAX_NODES, isFieldKid } from "./build-forms.ts";
import { deadlinePassed, type Deadline } from "./deadline.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

export interface WalkedWidget { readonly dict: PDFDict; readonly ref: PDFRef | null }
export interface WalkedField {
  readonly name: string; readonly dict: PDFDict; readonly ref: PDFRef | null;
  /** 뿌리 → 자기 차례의 칸 사전(상속 읽기) */
  readonly chain: readonly PDFDict[];
  readonly widgets: readonly WalkedWidget[];
}
export interface FieldWalk { readonly fields: readonly WalkedField[]; readonly complete: boolean }
/**
 * 쪽 `/Annots` 에 달린 위젯과 그 차례 번호. 번호 = 쪽에 달린 위젯만 센 walked.widgets 차례(어느 쪽에도 없는 아이는 세지 않는다 — 개정 1 I14).
 * 과제 5 의 `placedWidgets` 한 함수가 만들고, 열 때 FormField.widgets 와 채울 때가 같은 번호를 쓴다
 */
export interface PlacedWidget { readonly w: WalkedWidget; readonly index: number }

/** 글 객체(문자열·16진 문자열)의 글. 아니면 null — form-da.ts 도 쓴다 */
export const textOf = (o: PDFObject | undefined): string | null => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : null);
const refOf = (o: PDFObject): PDFRef | null => (o instanceof PDFRef ? o : null);

interface Walk { readonly c: PDFContext; readonly seen: Set<PDFDict>; readonly out: WalkedField[]; readonly deadline?: Deadline; ok: boolean }

/** 끝 칸의 위젯: /Kids 의 (처음 보는) 사전들, /Kids 가 없으면 자기 자신이 위젯일 때 자기 */
function widgetsOf(w: Walk, dict: PDFDict, raw: PDFObject, kids: readonly PDFObject[]): WalkedWidget[] {
  if (kids.length === 0) return hasName(dict, "Subtype", "Widget") ? [{ dict, ref: refOf(raw) }] : [];
  const out: WalkedWidget[] = [];
  for (const k of kids) {
    const d = lookupAs(w.c, k, PDFDict);
    if (d === undefined) continue;
    if (w.seen.has(d)) { w.ok = false; continue; } // 다른 칸과 나눠 쓰는 위젯 사전 — 뒤 칸이 잃으므로 다 읽지 못한 것으로 알린다
    w.seen.add(d);
    out.push({ dict: d, ref: refOf(k) });
  }
  return out;
}

function visit(w: Walk, raw: PDFObject, chain: readonly PDFDict[], names: readonly string[]): void {
  if (!w.ok) return;
  const dict = lookupAs(w.c, raw, PDFDict);
  if (dict === undefined) return;
  if (w.seen.has(dict)) { if (chain.includes(dict)) w.ok = false; return; } // 조상을 다시 가리키는 /Kids 순환은 조용히 사라지면 안 된다. /Fields 의 정상 중복은 건너뜀
  if (chain.length >= FORM_MAX_DEPTH || w.seen.size >= FORM_MAX_NODES || (w.deadline !== undefined && deadlinePassed(w.deadline))) { w.ok = false; return; }
  w.seen.add(dict);
  const t = textOf(w.c.lookup(dict.get(N("T"))));
  const here = [...chain, dict], nameParts = t === null ? names : [...names, t];
  const kids = lookupAs(w.c, dict.get(N("Kids")), PDFArray)?.asArray() ?? [];
  const fieldKids = kids.filter((k) => { const d = lookupAs(w.c, k, PDFDict); return d !== undefined && isFieldKid(d); });
  // 칸 아이와 위젯 아이가 섞이면 위젯 아이는 이 걸음이 읽지 못한다 — 말없이 버리지 않고 알린다
  if (fieldKids.length > 0) {
    if (kids.some((k) => !fieldKids.includes(k) && lookupAs(w.c, k, PDFDict) !== undefined)) w.ok = false;
    for (const k of fieldKids) visit(w, k, here, nameParts);
    return;
  }
  w.out.push({ name: nameParts.join("."), dict, ref: refOf(raw), chain: here, widgets: widgetsOf(w, dict, raw, kids) });
}

export function walkFields(ctx: PDFContext, acroForm: PDFDict, deadline?: Deadline): FieldWalk {
  const w: Walk = { c: ctx, seen: new Set(), out: [], deadline, ok: true };
  for (const raw of lookupAs(ctx, acroForm.get(N("Fields")), PDFArray)?.asArray() ?? []) visit(w, raw, [], []);
  return { fields: w.out, complete: w.ok };
}

/**
 * 상속 열쇠(/FT /Ff /V /DV /DA /Q /MaxLen /Opt)를 자기 → 뿌리 차례로 읽는다.
 * 가장 가까운 조상이 열쇠를 가지면 그 값이 문자열이 아니어도 거기서 멈춘다(더 먼 조상으로 건너뛰지 않음 — pdf-lib 도 가장 가까운 값을 읽는다)
 */
export function inherited(ctx: PDFContext, chain: readonly PDFDict[], key: string): PDFObject | undefined {
  for (let i = chain.length - 1; i >= 0; i--) { const v = chain[i]!.get(N(key)); if (v !== undefined) return ctx.lookup(v); }
  return undefined;
}

/** 사슬 검증(개정 1 C2): chain[i] 의 /Parent 가 chain[i-1] 로 풀리고 뿌리에 /Parent 가 없을 때만 참 — pdf-lib 의 /Parent 상속이 같은 사슬을 오른다 */
export function chainIntact(ctx: PDFContext, chain: readonly PDFDict[]): boolean {
  return chain.every((d, i) => (i === 0 ? d.get(N("Parent")) === undefined : ctx.lookup(d.get(N("Parent"))) === chain[i - 1]));
}
