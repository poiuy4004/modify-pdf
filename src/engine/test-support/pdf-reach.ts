// 시험·검증 전용(4단계 C 과제 14 — 과제 8 검토 M3): 트레일러에서 닿는 간접 객체를 걷는 한 구현. 시험(glyph-write-docs.ts 의 unreachedObjects —
// line-glyph-write·page-preview 시험)과 검증 스크립트(scripts/verify/line-checks-erase.mjs 의 기준 3 ⓑ)가 함께 쓴다. 전에는 두 곳에 같은 걷기가
// 복사돼 있었다. 스크립트는 이미 src 의 시험 보조(.ts)를 import 하므로(object-checks.mjs 의 leak-search.ts) 이 파일 하나로 모았다. 제품 코드는 import 하지 않는다.
import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";

/** 트레일러(Root·Info·Encrypt)에서 닿는 간접 객체 번호(PDFRef.tag) */
export function reachableRefs(ctx: PDFContext): Set<string> {
  const seen = new Set<string>();
  const t = ctx.trailerInfo;
  const stack: unknown[] = [t.Root, t.Info, t.Encrypt].filter((x) => x !== undefined);
  while (stack.length > 0) {
    let o = stack.pop();
    if (o instanceof PDFRef) {
      if (seen.has(o.tag)) continue;
      seen.add(o.tag);
      o = ctx.lookup(o);
    }
    if (o instanceof PDFArray) stack.push(...o.asArray());
    else if (o instanceof PDFStream) stack.push(...o.dict.values());
    else if (o instanceof PDFDict) stack.push(...o.values());
  }
  return seen;
}

const CONTAINERS = new Set(["ObjStm", "XRef"]);
const isContainer = (o: unknown): boolean => o instanceof PDFStream && CONTAINERS.has(o.dict.get(PDFName.of("Type"))?.toString().slice(1) ?? "");

/** 트레일러에서 닿지 않는 간접 객체 번호. 다시 읽은 파일의 객체 스트림·교차 참조 스트림 그릇은 뺀다 */
export function unreachedObjects(ctx: PDFContext): string[] {
  const seen = reachableRefs(ctx);
  return ctx.enumerateIndirectObjects().filter(([r, o]) => !seen.has(r.tag) && !isContainer(o)).map(([r]) => r.tag);
}
