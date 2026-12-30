// 개체 써넣기 뒤의 국소 정리(과제 6 재검토 M-F): 써넣기(page-append.ts PageNames)는 쪽 /Resources 를 얕게 복사한 새 사전으로 바꾸고,
// 범주 하위 사전(/XObject·/Font 등)도 복사해 바꾼다. 그래서 옛 자원 사전(간접 객체)을 다른 곳이 쓰지 않으면 아무도 가리키지 않는
// 객체로 파일에 남는다(내용 누출은 아니다 — 지운 쪽만 쓰던 하위 자원은 버리기가 써넣기 전에 이미 뺐다. 남는 것은 남는 쪽이 쓰는 이름만
// 든 사전이다). 버리기(build-sweep.ts)를 다시 돌리지 않고(큰 문서에서 객체 전체 따라가기 한 번이 더 든다), 바뀐 옛 사전만 본다:
//  1. 써넣기 전에 대상 쪽의 /Resources 와 그 범주 하위 사전 가운데 간접 참조인 것을 후보로 적는다(candidates).
//  2. 써넣기 뒤, 후보가 아닌 모든 간접 객체와 트레일러의 안쪽 값(참조를 따라가지 않고 직접 든 사전·배열만)에서 후보를 가리키는 것을 찾는다.
//     살아 있는 후보가 가리키는 후보도 산다(옛 자원 사전 → 옛 /Font 하위 사전).
//  3. 살지 않은 후보만 지운다. 후보 판정에 쓰는 것은 참조뿐이라 지운 것을 가리키는 객체는 남지 않는다.
import { PDFArray, PDFDict, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

const CATEGORIES = ["XObject", "Properties", "Font", "ExtGState"] as const;

/** 써넣기 전: 대상 쪽들의 /Resources 와 그 범주 하위 사전 가운데 간접 참조인 것 */
export function resourceCandidates(c: PDFContext, leaves: readonly PDFDict[]): Set<PDFRef> {
  const out = new Set<PDFRef>();
  for (const leaf of leaves) {
    const raw = leaf.get(N("Resources"));
    if (raw instanceof PDFRef) out.add(raw);
    const res = lookupAs(c, raw, PDFDict);
    for (const cat of CATEGORIES) {
      const sub = res?.get(N(cat));
      if (sub instanceof PDFRef) out.add(sub);
    }
  }
  return out;
}

/** obj 안에 직접 든 값(참조는 따라가지 않는다)에서 만나는 참조마다 visit */
function eachRef(obj: PDFObject, visit: (ref: PDFRef) => void): void {
  const stack: PDFObject[] = [obj];
  while (stack.length > 0) {
    const o = stack.pop() as PDFObject;
    if (o instanceof PDFRef) visit(o);
    else if (o instanceof PDFStream) stack.push(o.dict);
    else if (o instanceof PDFDict) for (const [, v] of o.entries()) stack.push(v);
    else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) stack.push(o.get(i));
  }
}

/** 써넣기 뒤: 아무도 가리키지 않게 된 후보를 지운다. 지운 수 */
export function dropOrphanedResources(c: PDFContext, candidates: ReadonlySet<PDFRef>): number {
  if (candidates.size === 0) return 0;
  const live = new Set<PDFRef>();
  const mark = (ref: PDFRef): void => {
    if (candidates.has(ref)) live.add(ref);
  };
  const t = c.trailerInfo;
  for (const v of [t.Root, t.Info, t.Encrypt, t.ID]) if (v !== undefined) eachRef(v, mark);
  for (const [ref, obj] of c.enumerateIndirectObjects()) if (!candidates.has(ref)) eachRef(obj, mark);
  // 살아 있는 후보가 가리키는 후보도 산다
  const queue = [...live];
  while (queue.length > 0) {
    const obj = c.lookup(queue.pop() as PDFRef);
    if (obj === undefined) continue;
    eachRef(obj, (ref) => {
      if (candidates.has(ref) && !live.has(ref)) {
        live.add(ref);
        queue.push(ref);
      }
    });
  }
  let dropped = 0;
  for (const ref of candidates) {
    if (live.has(ref)) continue;
    c.delete(ref);
    dropped++;
  }
  return dropped;
}
