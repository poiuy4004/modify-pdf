// 바탕 문서의 동작 정리(과제 7 고침 1, 검토 I2 — 바탕 쪽이 빠졌을 때만, 양식·주석 정리 뒤): 동작이 가리키는 칸·주석·쪽이 결과에 없으면
// 그 대상을 빼고, 대상이 비면 동작을 뺀다(build-actions.ts 가 /Next 사슬을 잇는다). 그러지 않으면 지운 쪽 칸의 값·모양, 메모의 내용이
// 동작을 거쳐 남거나(기준 (나)), 마지막 그물이 정상 문서를 거짓으로 실패시킨다(기준 (다)).
//  - /ResetForm·/SubmitForm 의 /Fields: 칸 사전(결과 양식에 남은 칸·결과 쪽의 위젯)과 칸 이름 글(남은 칸의 전체 이름)만 남긴다. 비면
//    포함 꼴(Flags 1 꺼짐)은 동작을 빼고, 제외 꼴은 /Fields 를 지운다(지운 칸은 이미 없으므로 "모두 제외 없음"과 같다).
//  - /Hide 의 /T(주석·칸 사전, 칸 이름 글, 그 배열): 같은 규칙, 비면 동작을 뺀다.
//  - /Rendition /AN, /Movie /Annotation, /GoTo3DView·/RichMediaExecute /TA: 대상 주석이 결과 쪽에 없으면 뺀다.
//  - /GoTo: 결과에 없는 쪽이면 뺀다(링크·책갈피의 맨 앞 GoTo 는 앞 단계가 주석·항목째 뺐다 — 여기서는 사슬 안쪽·다른 주석의 것).
//  - /Thread: 글 흐름을 뺐고(build-dependents.ts) 대상이 글 흐름 사전이면 뺀다.
// 보는 자리: 결과 쪽의 주석(/A·/AA), 바탕 쪽 잎의 /AA, 책갈피 항목의 /A, 카탈로그 /OpenAction·/AA, 남은 칸의 /AA.
import { PDFArray, PDFDict, PDFHexString, PDFNumber, PDFRef, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { BuildCtx } from "./build-context.ts";
import { pointsToRemoved } from "./build-context.ts";
import { annotsOn } from "./build-annots.ts";
import { actionKind, cleanActionAt, cleanAdditionalActions } from "./build-actions.ts";
import type { Judge, Verdict } from "./build-actions.ts";
import { FORM_MAX_DEPTH, FORM_MAX_NODES } from "./build-forms.ts";
import { outlineEntries } from "./build-outline-walk.ts";
import { unsafeResult } from "./build-sweep.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

interface Alive {
  readonly c: PDFContext;
  /** 주면(가리기만 지웠을 때) 이 사전·이 이름만 사라진 것으로 본다 — 원래부터 양식·쪽에 없던 대상을 가리키는 동작은 그대로 */
  readonly gone?: { readonly dicts: ReadonlySet<PDFDict>; readonly names: ReadonlySet<string> };
  readonly annots: ReadonlyMap<PDFDict, unknown>;
  readonly fields: ReadonlySet<PDFDict>;
  readonly names: ReadonlySet<string>;
}

const text = (v: PDFObject | undefined): string | undefined => (v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : undefined);

/** 결과 양식에 남은 칸 사전과 전체 이름(/T 를 . 로 이음). 한도는 양식 정리(build-forms.ts)와 같다 */
function remainingFields(c: PDFContext, catalog: PDFDict): { fields: Set<PDFDict>; names: Set<string> } {
  const fields = new Set<PDFDict>(), names = new Set<string>();
  const form = lookupAs(c, catalog.get(N("AcroForm")), PDFDict);
  const stack: [PDFObject, string, number][] = (lookupAs(c, form?.get(N("Fields")), PDFArray)?.asArray() ?? []).map((x) => [x, "", 1]);
  while (stack.length > 0) {
    const [raw, prefix, depth] = stack.pop() as [PDFObject, string, number];
    const node = lookupAs(c, raw, PDFDict);
    if (node === undefined || fields.has(node)) continue;
    if (depth > FORM_MAX_DEPTH || fields.size >= FORM_MAX_NODES) throw unsafeResult("양식 칸 트리가 한도를 넘음", "unsafe-limit");
    fields.add(node);
    const t = text(c.lookup(node.get(N("T"))));
    const full = t === undefined ? prefix : prefix === "" ? t : `${prefix}.${t}`;
    if (t !== undefined) names.add(full);
    for (const k of lookupAs(c, node.get(N("Kids")), PDFArray)?.asArray() ?? []) stack.push([k, full, depth + 1]);
  }
  return { fields, names };
}

/** 대상 하나가 결과에 있는가(사전·이름 글이 아닌 값은 판정하지 않고 둔다) */
function alive(a: Alive, raw: PDFObject): boolean {
  const v = a.c.lookup(raw);
  if (a.gone !== undefined) {
    if (v instanceof PDFDict) return !a.gone.dicts.has(v);
    const t = text(v);
    return t === undefined || !a.gone.names.has(t);
  }
  if (v instanceof PDFDict) return a.fields.has(v) || a.annots.has(v);
  const t = text(v);
  return t === undefined ? !(raw instanceof PDFRef) : a.names.has(t);
}

/** action[key](대상 하나 또는 배열)에서 사라진 대상을 뺀다. 비면 exclude 면 key 를 지운 사본, 아니면 뺀다 */
function filterTargets(a: Alive, action: PDFDict, key: string, exclude: boolean): Verdict {
  const raw = action.get(N(key));
  if (raw === undefined) return "keep";
  const v = a.c.lookup(raw);
  const items = v instanceof PDFArray ? v.asArray() : [raw];
  const kept = items.filter((x) => alive(a, x));
  if (kept.length === items.length) return "keep";
  if (kept.length === 0 && !exclude) return "drop";
  const copy = action.clone(a.c);
  if (kept.length === 0) copy.delete(N(key));
  else copy.set(N(key), v instanceof PDFArray ? a.c.obj(kept) : (kept[0] as PDFObject));
  return copy;
}

function baseJudge(ctx: BuildCtx, a: Alive, threadsRemoved: boolean): Judge {
  const liveTarget = (action: PDFDict, key: string): Verdict => {
    const t = lookupAs(a.c, action.get(N(key)), PDFDict);
    if (t === undefined) return "keep";
    if (a.gone !== undefined) return a.gone.dicts.has(t) ? "drop" : "keep";
    return a.annots.has(t) ? "keep" : "drop";
  };
  return (action) => {
    switch (actionKind(action)) {
      case "ResetForm":
      case "SubmitForm":
        return filterTargets(a, action, "Fields", ((lookupAs(a.c, action.get(N("Flags")), PDFNumber)?.asNumber() ?? 0) & 1) !== 0);
      case "Hide":
        return filterTargets(a, action, "T", false);
      case "Rendition":
        return liveTarget(action, "AN");
      case "Movie":
        return liveTarget(action, "Annotation");
      case "GoTo3DView":
      case "RichMediaExecute":
        return liveTarget(action, "TA");
      case "GoTo":
        return pointsToRemoved(ctx, action.get(N("D"))) ? "drop" : "keep";
      case "Thread":
        return threadsRemoved && a.c.lookup(action.get(N("D"))) instanceof PDFDict ? "drop" : "keep";
      default:
        return "keep";
    }
  };
}

/** 칸 사전의 전체 이름(/Parent 를 따라 /T 를 . 로 이음, 한도는 양식 깊이). /T 가 없으면 undefined */
function fullName(c: PDFContext, field: PDFDict): string | undefined {
  const parts: string[] = [];
  let node: PDFDict | undefined = field;
  for (let depth = 0; node !== undefined && depth <= FORM_MAX_DEPTH; depth++) {
    const t = text(c.lookup(node.get(N("T"))));
    if (t !== undefined) parts.unshift(t);
    node = lookupAs(c, node.get(N("Parent")), PDFDict);
  }
  return parts.length === 0 ? undefined : parts.join(".");
}

/**
 * 바탕 문서의 동작을 결과에 맞춘다. 뺀 동작 수.
 * gone 을 주면(쪽 지우기 없이 가리기가 주석을 뺐을 때 — 5단계 B1 과제 6c 수정, 지운 주석 ∪ 양식 정리가 뺀 칸) 그 사전과 그 칸들의 전체 이름만
 * 사라진 것으로 본다. 그러지 않으면 남은 동작(/ResetForm /Fields·/Hide /T 등)이 지운 위젯의 모양·값을 붙잡아 파일에 남긴다
 */
export function pruneBaseActions(ctx: BuildCtx, threadsRemoved: boolean, gone?: ReadonlySet<PDFDict>): number {
  const c = ctx.pdf.context;
  const catalog = ctx.pdf.catalog;
  const annots = annotsOn(c, ctx.rebuilt.kept);
  const { fields, names } = remainingFields(c, catalog);
  const goneNames = new Set([...(gone ?? [])].flatMap((d) => fullName(c, d) ?? []).filter((n) => !names.has(n)));
  const judge = baseJudge(ctx, { c, annots, fields, names, ...(gone === undefined ? {} : { gone: { dicts: gone, names: goneNames } }) }, threadsRemoved);
  let n = 0;
  for (const annot of annots.keys()) n += cleanActionAt(c, annot, "A", judge) + cleanAdditionalActions(c, annot, judge);
  for (const ref of ctx.rebuilt.basePlaced) {
    const leaf = lookupAs(c, ref, PDFDict);
    if (leaf !== undefined) n += cleanAdditionalActions(c, leaf, judge);
  }
  for (const item of outlineEntries(c, catalog)) n += cleanActionAt(c, item, "A", judge);
  n += cleanActionAt(c, catalog, "OpenAction", judge) + cleanAdditionalActions(c, catalog, judge);
  for (const f of fields) n += cleanAdditionalActions(c, f, judge);
  return n;
}
