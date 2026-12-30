// 바탕 문서의 양식(스펙 5.2 "지운 쪽에만 있던 칸은 양식 목록에서도 뺀다. 남은 칸은 그대로 동작한다"):
// /AcroForm /Fields 를 훑어, 위젯(자기 자신이 위젯인 칸 포함)이나 아래 칸이 하나 이상 있었는데 결과 쪽의 /Annots 에 든 위젯도 남은
// 아래 칸도 없게 된 칸을 뺀다(부모의 /Kids 에서도 — 그래서 빈 부모도 빠진다). 위젯 일부만 지운 쪽에 있던 칸은 그 위젯만 /Kids 에서 뺀다.
// 위젯도 아래 칸도 원래 없던 칸은 그대로. /CO(계산 순서)에서 뺀 칸을 지운다. 남은 칸의 이름·모양은 건드리지 않는다(값은 단추 칸의
// /Kids 를 거를 때만 남은 위젯에 맞춘다 — build-form-buttons.ts).
// 자식이 칸인가 위젯인가: /T 가 있거나 위젯(/Subtype /Widget)이 아니면 칸, 이름 없는 위젯이면 위젯(diagnose.ts 와 같은 판정에 합친 꼴).
// 한도는 diagnose.ts 의 필드 트리와 같은 크기(노드 100,000·깊이 32). 넘으면 저장 실패(남은 칸이 그대로 동작함을 보장할 수 없다).
// 같은 칸이 /Fields 에 두 번 있거나 두 부모에 걸리면(검토 I4 — PDF.js 는 정상으로 연다) 처음 판정을 다시 돌려준다(한 번만 센다).
// 순환은 판정이 끝나기 전에 다시 들어오므로 깊이 한도로 막는다.
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { BuildCtx } from "./build-context.ts";
import { annotsOn } from "./build-annots.ts";
import { fixButtonKids } from "./build-form-buttons.ts";
import { FORM_MAX_DEPTH, FORM_MAX_NODES } from "../core/form-limits.ts";
import { unsafeResult } from "./build-sweep.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

export { FORM_MAX_DEPTH, FORM_MAX_NODES };

const isWidget = (d: PDFDict): boolean => hasName(d, "Subtype", "Widget");
/** /Kids 의 아이가 (위젯이 아닌) 칸인가 — build-form-buttons.ts 도 같은 판정을 쓴다 */
export const isFieldKid = (d: PDFDict): boolean => d.has(N("T")) || !isWidget(d);

interface FormWalk {
  readonly c: PDFContext;
  /** 결과 쪽에 남은 위젯인가 */
  readonly live: (widget: PDFDict) => boolean;
  /** 판정이 끝난 칸 → 남기는가 */
  readonly seen: Map<PDFDict, boolean>;
  readonly dropped: Set<PDFDict>;
}

/** 칸 하나를 정리한다. 남기면 참 */
function visitField(w: FormWalk, node: PDFDict, depth: number): boolean {
  const known = w.seen.get(node);
  if (known !== undefined) return known;
  if (depth > FORM_MAX_DEPTH || w.seen.size >= FORM_MAX_NODES) throw unsafeResult("양식 칸 트리가 한도를 넘거나 순환함", "unsafe-limit");
  let had = isWidget(node);
  let alive = had && w.live(node);
  const kids = lookupAs(w.c, node.get(N("Kids")), PDFArray);
  if (kids !== undefined) {
    const items = kids.asArray();
    const keepAt = items.map((raw) => {
      const kid = lookupAs(w.c, raw, PDFDict);
      if (kid === undefined) return true;
      had = true;
      const keep = isFieldKid(kid) ? visitField(w, kid, depth + 1) : w.live(kid);
      alive ||= keep;
      return keep;
    });
    if (keepAt.includes(false)) {
      node.set(N("Kids"), w.c.obj(items.filter((_, i) => keepAt[i])));
      fixButtonKids(w.c, node, items, keepAt); // 단추 칸이면 /Opt·/V·/DV 를 남은 위젯에 맞춘다
    }
  }
  const keep = !(had && !alive);
  if (!keep) w.dropped.add(node);
  w.seen.set(node, keep);
  return keep;
}

/** 배열(간접이면 따라감)에서 keep 이 거짓인 항목을 뺀 새 배열을 holder[key] 에 단다. 뺀 수 */
function filterArray(c: PDFContext, holder: PDFDict, key: string, keep: (raw: PDFObject) => boolean): number {
  const arr = lookupAs(c, holder.get(N(key)), PDFArray);
  if (arr === undefined) return 0;
  const items = arr.asArray();
  const kept = items.filter(keep);
  if (kept.length !== items.length) holder.set(N(key), c.obj(kept));
  return items.length - kept.length;
}

/**
 * 바탕 문서의 양식 목록에서 결과 쪽에 위젯이 남지 않은 칸을 뺀다. 뺀 칸(최상위·아래 칸 모두 — 가리기 뒤 동작 정리가 쓴다).
 * gone 을 주면(쪽 지우기 없이 가리기만 위젯을 뺐을 때 — 5단계 B1 과제 6c, 계획 D12) 그 위젯만 죽은 것으로 본다 — 원래부터 어느 쪽에도
 * 달리지 않은 위젯의 칸은 가리기와 무관하므로 그대로 둔다
 */
export function pruneBaseFields(ctx: BuildCtx, gone?: ReadonlySet<PDFDict>): ReadonlySet<PDFDict> {
  const c = ctx.pdf.context;
  const form = lookupAs(c, ctx.pdf.catalog.get(N("AcroForm")), PDFDict);
  if (form === undefined) return new Set();
  const onPages = annotsOn(c, ctx.rebuilt.kept);
  const live = gone === undefined ? (d: PDFDict) => onPages.has(d) : (d: PDFDict) => !gone.has(d);
  const w: FormWalk = { c, live, seen: new Map(), dropped: new Set() };
  filterArray(c, form, "Fields", (raw) => {
    const f = lookupAs(c, raw, PDFDict);
    return f === undefined || visitField(w, f, 1);
  });
  filterArray(c, form, "CO", (raw) => !w.dropped.has(lookupAs(c, raw, PDFDict) as PDFDict));
  return w.dropped;
}
