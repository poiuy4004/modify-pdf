// 쪽 자원의 그림 이름 가운데 쪽 수준 밖(폼·Type3 글리프 안)에서 쓰는 것(5단계 A 과제 4 — 개정 1 D14′ (a)). 이름 빼기(D14)는 쪽이 더 그리지 않는
// 원래 이름을 그 쪽 자원 사본에서 빼는데, 자기 /Resources 가 없는 폼·Type3 글리프는 부른 자리(쪽)의 자원에서 이름을 찾으므로 그 안의 `Do` 이름도
// "쓰는 이름"이다. 안전 쪽으로 넓게 센다: 그 스트림의 자기 /XObject 에 없는 이름이면(자기 자원이 없거나 그 이름이 없어 뷰어가 부른 자리로 되짚을 수
// 있다 — build-resource-walk.ts 머리 주석의 poppler 되짚기) 쓰는 이름으로 센다. 그림 패치는 폼 그리기를 건드리지 않으므로 원본 쪽 내용으로 센다.
// 읽지 못하면(풀기 실패·문법 오류·너무 깊음·자원 사슬 오류) null — 부르는 쪽은 아무 이름도 빼지 않는다(남기는 쪽이 안전).
// pdf-lib 설치본(2.11.1) 확인: PDFDict.get·has·entries, PDFContext.lookup, PDFStream.dict.
import { PDFDict, PDFStream, type PDFContext } from "@cantoo/pdf-lib";
import { isType3, ownResources, subdict } from "./build-resource-graph.ts";
import { decodeContentStream } from "./content-balance.ts";
import { iterateContentOps } from "./content-tokens.ts";
import { N } from "./pdf-name.ts";

/** 폼·글리프로 들어가는 깊이 상한(image-draw-uses.ts 와 같은 크기) */
const NESTED_DEPTH = 8;

/** seen: 한 번 읽은 (스트림, 부른 자리 자원) — 자기 자원 없는 폼은 부른 자리마다 이름이 다르게 풀리므로 둘을 함께 열쇠로 한다(image-draw-uses.ts 와 같다, 최종 검토 M3) */
interface Walk { readonly ctx: PDFContext; readonly names: Set<string>; readonly seen: Map<PDFStream, Set<PDFDict | undefined>> }

/** 스트림 하나(폼·글리프): own = 자기 자원, caller = 부른 자리의 자원(이름을 찾는 차례: 자기 것 → 부른 자리) */
function enter(w: Walk, stream: PDFStream, own: PDFDict | undefined, caller: PDFDict | undefined, depth: number): void {
  if (depth > NESTED_DEPTH) throw new RangeError("폼이 너무 깊음");
  const once = w.seen.get(stream) ?? new Set<PDFDict | undefined>();
  if (once.has(caller)) return;
  once.add(caller);
  w.seen.set(stream, once);
  walk(w, decodeContentStream(stream), own, own ?? caller, depth);
}

/** 이름을 자기 자원 → 부른 자리 차례로 찾는다 */
function find(w: Walk, cat: "XObject" | "Font", name: string, own: PDFDict | undefined, caller: PDFDict | undefined) {
  const mine = subdict(w.ctx, own, cat)?.get(N(name));
  return w.ctx.lookup(mine ?? subdict(w.ctx, caller, cat)?.get(N(name)));
}

/** 내용 하나: depth 0 은 쪽(이름을 세지 않고 폼·글리프로만 들어간다), 그 안은 자기 /XObject 에 없는 `Do` 이름을 센다 */
function walk(w: Walk, content: Uint8Array, own: PDFDict | undefined, caller: PDFDict | undefined, depth: number): void {
  for (const op of iterateContentOps(content)) {
    const last = op.operands[op.operands.length - 1], first = op.operands[0];
    if (op.op === "Do" && last?.kind === "name") {
      if (depth > 0 && subdict(w.ctx, own, "XObject")?.has(N(last.value)) !== true) w.names.add(last.value);
      const x = find(w, "XObject", last.value, own, caller);
      if (x instanceof PDFStream && x.dict.lookup(N("Subtype")) === N("Form")) enter(w, x, ownResources(w.ctx, x), own ?? caller, depth + 1);
    } else if (op.op === "Tf" && first?.kind === "name") {
      const font = find(w, "Font", first.value, own, caller);
      if (!isType3(font)) continue;
      const procs = w.ctx.lookup(font.get(N("CharProcs")));
      const fontRes = w.ctx.lookup(font.get(N("Resources")));
      if (!(procs instanceof PDFDict)) continue;
      for (const [, raw] of procs.entries()) {
        const proc = w.ctx.lookup(raw);
        if (proc instanceof PDFStream) enter(w, proc, fontRes instanceof PDFDict ? fontRes : undefined, own ?? caller, depth + 1);
      }
    }
  }
}

/** 쪽 내용(content)·쪽 자원(resources)에서 폼·Type3 글리프 안의 `Do` 가 쪽 자원으로 되짚을 수 있는 이름들. 읽지 못하면 null */
export function nestedDrawNames(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined): Set<string> | null {
  const w: Walk = { ctx, names: new Set(), seen: new Map() };
  try {
    walk(w, content, resources, undefined, 0);
    return w.names;
  } catch {
    return null;
  }
}
