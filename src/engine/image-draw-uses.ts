// 그림 객체가 다른 곳에서도 그려지는가(5단계 A 과제 3 — 계획 D10, 개정 1 D10′). 판정(image-judge)이 지우기·갈기 알림(sharedElsewhere)에 쓴다.
// 센다: 넘겨받은 쪽들(상태의 쪽 차례에 있는 그 원본의 쪽)의 쪽 수준 그림 그리기(순번은 drawSpans — 목록과 같은 걸음) 가운데 skip(상태의 그림 편집이
// 지우거나 간 그리기)이 아닌 것, 그리고 그 쪽들에서 닿는 폼(자기 /Resources 가 없으면 부른 자리의 자원)·Type3 글리프(글꼴 /Resources 가 없으면 부른
// 자리의 자원) 안의 그림 그리기. 폼·글리프는 깊이 FORM_DEPTH 까지, (스트림, 자원) 마다 한 번만 읽는다(순환·되풀이 — 찾기만 하므로 한 번 읽은 것은 다시 볼
// 필요가 없다). 찾는 그림을 모두 찾으면 곧바로 멈춘다. 주석 모양·무늬·소프트 마스크 그룹은 보지 않는다(D10′ 의 범위).
// 읽지 못한 내용(풀기 실패·문법 오류·q 중첩 초과·너무 깊음)이 있으면 남았다고 본다 — 알림 쪽 안전(남은 줄 모르고 "지웠다"고 하지 않는다).
// 폼 대상(5단계 B2 과제 8b — 둘째 걸음 dropGoneForms): 폼 Do 는 쪽 수준부터 찾았다고 적는다(그림 대상의 답은 그대로 — 폼은 그림 대상 집합에 들지 않는다).
// 여러 그림을 한 번에(drawnElsewhereSet — 5단계 B2 정책 개정, 성능): 훑는 차례·한 번만 읽기가 그림 하나일 때와 같으므로 그림마다 결과가 같다 —
// 그림 하나의 훑기는 찾으면 멈추고 아니면 끝까지(또는 읽지 못한 곳까지) 가는데, 읽지 못한 곳에 닿으면 어느 그림이든 참이고 닿지 않으면 찾았는지가 답이다.
// pdf-lib 설치본(2.11.1) 확인: PDFDict.get·entries·lookup, PDFContext.lookup, PDFStream.dict.
import { PDFDict, PDFStream, type PDFContext } from "@cantoo/pdf-lib";
import { isType3, ownResources, pageResources, subdict } from "./build-resource-graph.ts";
import { decodeContentStream } from "./content-balance.ts";
import { iterateContentOps, type ContentOperand } from "./content-tokens.ts";
import { drawSpans } from "./image-draws.ts";
import { readPageContent } from "./page-content.ts";
import { N } from "./pdf-name.ts";

/** 폼·Type3 글리프로 들어가는 깊이 상한(build 의 이름 쓰임 걷기와 같은 크기의 작은 수) */
const FORM_DEPTH = 8;

/** 셀 쪽 하나: 쪽 잎과, 세지 않을 쪽 수준 그림 그리기 순번 */
export interface DrawPage { readonly leaf: PDFDict; readonly skip: ReadonlySet<number> }

/** 내용을 다 읽지 못했다 — 남았는지 모른다 */
class Unreadable extends Error {}

interface Walk {
  readonly ctx: PDFContext;
  readonly targets: ReadonlySet<PDFStream>;
  /** 찾은 그림 */
  readonly found: Set<PDFStream>;
  readonly seen: Map<PDFStream, Set<PDFDict | undefined>>;
}

/** stream 을 찾았다고 적고, 찾는 그림을 모두 찾았으면 참(훑기를 멈춘다) */
function mark(w: Walk, stream: PDFStream): boolean {
  if (w.targets.has(stream)) w.found.add(stream);
  return w.found.size === w.targets.size;
}

const nameAt = (operands: readonly ContentOperand[], i: number): string | null => {
  const o = operands[i];
  return o?.kind === "name" ? o.value : null;
};

/** 스트림 하나(폼·글리프)를 자원 resources 로 읽는다 — 같은 (스트림, 자원)은 한 번만 */
function enter(w: Walk, stream: PDFStream, resources: PDFDict | undefined, depth: number): boolean {
  if (depth >= FORM_DEPTH) throw new Unreadable("폼이 너무 깊음");
  const once = w.seen.get(stream) ?? new Set<PDFDict | undefined>();
  if (once.has(resources)) return false;
  once.add(resources);
  w.seen.set(stream, once);
  return nested(w, decodeContentStream(stream), resources, depth + 1);
}

/** Type3 글꼴의 모든 글리프(보인 글자를 가리지 않는다 — 안전 쪽) */
function glyphsDraw(w: Walk, font: PDFDict, resources: PDFDict | undefined, depth: number): boolean {
  const procs = w.ctx.lookup(font.get(N("CharProcs")));
  if (!(procs instanceof PDFDict)) return false;
  const own = w.ctx.lookup(font.get(N("Resources")));
  for (const [, raw] of procs.entries()) {
    const proc = w.ctx.lookup(raw);
    if (proc instanceof PDFStream && enter(w, proc, own instanceof PDFDict ? own : resources, depth)) return true;
  }
  return false;
}

/** 내용 안의 그림 그리기(depth > 0 — 쪽 수준은 부르는 쪽이 순번으로 본다)와 폼·Type3 글리프 안을 찾는다. 참 = 모두 찾음 */
function nested(w: Walk, content: Uint8Array, resources: PDFDict | undefined, depth: number): boolean {
  const xobjects = subdict(w.ctx, resources, "XObject"), fonts = subdict(w.ctx, resources, "Font");
  for (const op of iterateContentOps(content)) {
    if (op.op === "Do") {
      const name = nameAt(op.operands, op.operands.length - 1);
      const x = name === null ? undefined : w.ctx.lookup(xobjects?.get(N(name)));
      if (!(x instanceof PDFStream)) continue;
      const subtype = x.dict.lookup(N("Subtype"));
      if (subtype === N("Image") && depth > 0 && mark(w, x)) return true;
      // 폼은 쪽 수준(depth 0)에서도 이름 걷기로 찾는다 — 쪽 수준 순번(drawSpans)은 그림만 본다(5단계 B2 과제 8b — 폼 대상)
      if (subtype === N("Form") && (mark(w, x) || enter(w, x, ownResources(w.ctx, x) ?? resources, depth))) return true;
    } else if (op.op === "Tf") {
      const name = nameAt(op.operands, 0);
      const font = name === null ? undefined : w.ctx.lookup(fonts?.get(N(name)));
      if (isType3(font) && glyphsDraw(w, font, resources, depth)) return true;
    }
  }
  return false;
}

function onPage(w: Walk, page: DrawPage): boolean {
  const resources = pageResources(w.ctx, page.leaf);
  const content = readPageContent(w.ctx, page.leaf);
  if (content === null) throw new Unreadable("쪽 내용을 읽지 못함");
  if (drawSpans(w.ctx, content.bytes, resources).some((s) => !page.skip.has(s.draw) && mark(w, s.stream))) return true;
  return nested(w, content.bytes, resources, 0);
}

/**
 * targets 가운데 pages 의 남은 그리기에서 실제로 찾은 것(found)과 끝까지 다 읽었는가(complete — 풀기 실패·문법 오류·q 중첩 초과·자원 사슬 오류·너무 깊음이면
 * 거짓, 그때 found 는 읽은 모든 쪽에서 찾은 것 — 읽지 못한 쪽 뒤의 쪽도 걷는다). "모르면 남았다"(알림·사본 열쇠)와 "확실히 그려짐"(구조 트리의 남김 — 5단계 B2 과제 8c 고침 1 I1)을 가르는 데 쓴다
 */
export function drawnSetDetail(ctx: PDFContext, targets: ReadonlySet<PDFStream>, pages: readonly DrawPage[]): { found: Set<PDFStream>; complete: boolean } {
  const w: Walk = { ctx, targets, found: new Set(), seen: new Map() };
  if (targets.size === 0) return { found: w.found, complete: true };
  // 쪽마다 따로 잡는다(8c 재검토 N1 — 최종 고침): 읽지 못한 쪽은 complete 를 거짓으로 두고(그 쪽은 모름 — 남았다고 본다) 다음 쪽을 계속 걷는다.
  // 첫 읽지 못한 쪽에서 멈추면 뒤 쪽에서 확실히 그리는 대상이 found 에 들지 않아, 구조 트리가 그것을 가리키는 OBJR 까지 뺐다
  let complete = true;
  for (const p of pages) {
    try {
      if (onPage(w, p)) break;
    } catch {
      complete = false;
    }
  }
  return { found: w.found, complete };
}

/** targets 가운데 pages 의 남은 그리기가 하나라도 그리는 그림 객체들(읽지 못한 내용이 있으면 targets 모두 — 남았다고 본다) */
export function drawnElsewhereSet(ctx: PDFContext, targets: ReadonlySet<PDFStream>, pages: readonly DrawPage[]): Set<PDFStream> {
  const d = drawnSetDetail(ctx, targets, pages);
  return d.complete ? d.found : new Set(targets);
}

/**
 * target XObject(그림 또는 폼 — 5단계 B2 과제 8b, D17)를 pages 의 남은 그리기 가운데 하나라도 그리면 참(읽지 못한 내용이 있으면 참).
 * 그림은 쪽 수준 순번(skip 을 뺀 drawSpans)과 폼·글리프 안에서, 폼은 쪽 수준부터 이름 걷기로 찾는다
 */
export function isXObjectDrawnElsewhere(ctx: PDFContext, target: PDFStream, pages: readonly DrawPage[]): boolean {
  return drawnElsewhereSet(ctx, new Set([target]), pages).has(target);
}

/** target 그림 객체를 pages 의 남은 그리기 가운데 하나라도 그리면 참(읽지 못한 내용이 있으면 참) */
export function isDrawnElsewhere(ctx: PDFContext, target: PDFStream, pages: readonly DrawPage[]): boolean {
  return isXObjectDrawnElsewhere(ctx, target, pages);
}
