// 쪽에서 닿는 /Form XObject 가 모두 풀리는가(5단계 B2 과제 7 고침 1 — M2). 폼 호출 나무 읽기(redact-form-read.ts)가 상한에 닿아 펼치기를 멈췄을 때,
// 펼치지 못한 곳에 풀지 못한 /Form 이 숨어 있으면 D16 대로 쪽 전체를 막기 위해 쓴다. 내용을 해석하지 않고 자원 그래프만 걷는다 — 내용이 부르지 않는
// 자원까지 보므로 실제보다 더 막을 수 있다(막는 쪽).
// 걷기: 쪽 자원의 XObject 가운데 /Subtype /Form 인 것마다 ResourceView.form 으로 풀리는지 본다(글자 읽기와 같은 풀기·같은 기억). 폼의 자원은 자기 것이
// 없으면 부른 쪽 것을 물려받으므로 (스트림, 쓰는 자원 사전) 짝으로 중복을 빼고, 깊이는 글자 읽기와 같이 FORM_DEPTH_LIMIT 까지.
import { PDFName, PDFStream, type PDFContext, type PDFDict } from "@cantoo/pdf-lib";
import { ownResources, subdict } from "./build-resource-graph.ts";
import { FORM_DEPTH_LIMIT } from "./line-limits.ts";
import type { ResourceView } from "./line-resources.ts";
import { lookupAs } from "./pdf-lookup.ts";

interface Node { readonly resources: PDFDict | undefined; readonly res: ResourceView; readonly depth: number }

/** 쪽(resources·res)에서 닿는 모든 /Form 이 풀리면 참. 하나라도 풀리지 않으면 거짓 */
export function formsAllDecodable(ctx: PDFContext, resources: PDFDict | undefined, res: ResourceView): boolean {
  const seen = new Map<PDFStream, Set<PDFDict | undefined>>();
  const queue: Node[] = [{ resources, res, depth: 0 }];
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i]!;
    for (const [key, raw] of subdict(ctx, node.resources, "XObject")?.entries() ?? []) {
      const s = lookupAs(ctx, raw, PDFStream);
      if (s === undefined || s.dict.lookup(PDFName.of("Subtype")) !== PDFName.of("Form")) continue;
      const view = node.res.form(key.decodeText());
      if (view === null) return false;
      const used = ownResources(ctx, s) ?? node.resources;
      const keys = seen.get(s) ?? new Set<PDFDict | undefined>();
      const again = keys.has(used);
      seen.set(s, keys.add(used));
      if (again || node.depth + 1 >= FORM_DEPTH_LIMIT) continue; // 이미 본 짝, 또는 그 아래는 글자 읽기도 펼치지 않는 깊이
      queue.push({ resources: used, res: view.res, depth: node.depth + 1 });
    }
  }
  return true;
}
