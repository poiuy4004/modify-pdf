// 저장·미리보기에 새 글자 조각 달기(4단계 C 과제 8 — D7·D8, 안전 검사 G6·G7). 저장·미리보기도 computeLines 로 다시 계획하므로 계획과 같은
// 옆 문서(GlyphSubset)를 얻는다. 그 옆 문서의 Type0 사전을 PDFObjectCopier 로 결과 문서에 복사하고(설치본 @cantoo/pdf-lib 2.11.1
// cjs/core/PDFObjectCopier.js 확인: copy(참조) 는 dest.nextRef() 에 그 객체와 그것이 가리키는 객체만 따라가며 옮긴다 — 옆 문서의
// 카탈로그·쪽 트리는 Type0 사전에서 닿지 않으므로 끌려오지 않는다), 쪽 자원을 3단계 PageNames 와 같은 얕은 복제로 바꿔 계획이 정한
// 이름으로 단다(공유 자원 사전·/Font 하위 사전은 고치지 않는다).
// G6: 결과 문서 쪽의 /Font 에 그 이름이 이미 있으면 아무것도 고치지 않고 "name-taken" — 부르는 쪽이 거절한다(조용히 다른 이름을 쓰면 계획의
// 내용이 다른 폰트를 가리킨다). 이름 집합은 계획(line-glyph-page.ts)과 같은 상속 포함 pageResources 로 읽는다.
// 같은 열쇠·같은 글리프 집합이 여러 쪽에 있어도 쪽마다 따로 복사한다(복사기를 쪽마다 새로 만든다 — 쪽마다 집합이 다를 수 있다).
import { PDFDict, PDFObjectCopier } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { pageResources, subdict } from "./build-resource-graph.ts";
import type { GlyphSubset } from "./line-glyph-subset.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { N } from "./pdf-name.ts";

/** 새 조각들(이름 → 조각)을 쪽 leaf 의 자원에 단다. 비면 쪽을 건드리지 않는다(새 글자 없는 길은 바이트까지 그대로) */
export function attachSubsets(ctx: PDFContext, leaf: PDFDict, added: ReadonlyMap<string, GlyphSubset>): "attached" | "name-taken" {
  if (added.size === 0) return "attached";
  const current = pageResources(ctx, leaf);
  const fonts = subdict(ctx, current, "Font");
  const taken = new Set(fonts === undefined ? [] : fonts.keys().map((k) => k.decodeText()));
  if ([...added.keys()].some((name) => taken.has(name))) return "name-taken";
  const res = current?.clone(ctx) ?? ctx.obj({});
  const sub = lookupAs(ctx, res.get(N("Font")), PDFDict)?.clone(ctx) ?? ctx.obj({});
  for (const [name, subset] of added) sub.set(N(name), PDFObjectCopier.for(subset.doc.context, ctx).copy(subset.fontRef));
  res.set(N("Font"), sub);
  leaf.set(N("Resources"), res);
  return "attached";
}
