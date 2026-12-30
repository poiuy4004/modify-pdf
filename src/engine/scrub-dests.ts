// 목적지 이름 바꾸기(5단계 B3 과제 12 — 계획 D19): 지우기 전에 세운 계획(scrub-dest-targets.ts → scrub-dest-plan.ts)을 그대로 적용한다 — 다시 찾거나 다시 정하지 않는다.
//  - /Names /Dests 는 계획의 잎(바꾼 쌍을 열쇠 바이트 사전순으로 — /Limits·/Kids 없음)으로 갈아 끼운다. 낡은 /Limits 곳도 이 다시 짓기로 사라진다.
//    트리 열쇠는 문자열 꼴(새 이름은 리터럴 문자열), 카탈로그 /Dests 는 열쇠를 이름 꼴로 바꾼 새 사전.
//  - 가리키는 곳은 계획이 정한 날 열쇠로 같은 꼴로 고친다(바꾸기 전과 같은 항목·같은 쪽 — 계획이 견주어 둔 것). GoToR·GoToE 의 /D 는 그대로.
//  - limited 면 아무것도 바꾸지 않는다(GC17·GC18 — 일부만 바꾸는 길은 없다). 바꾼 뒤 nameLookup 은 부르는 쪽이 새로 만든다(scrub-apply.ts).
// 처리한 곳 셈 = 모든 dest 곳(낡은 /Limits 곳 포함 — 확인 창의 destCounts 와 같다).
import { PDFDict, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import type { BuildCtx } from "./build-context.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { rewriteDestRefs } from "./scrub-dest-refs.ts";
import type { DestTargets } from "./scrub-dest-targets.ts";

export { newDestNames } from "./scrub-dest-plan.ts";

/** 카탈로그 /Dests 를 열쇠를 바꾼 새 사전으로(값은 지금 사전의 것 — 가리키는 곳 고치기가 먼저 돈다) */
function rebuildCatalogDests(c: PDFContext, catalog: PDFDict, names: ReadonlyMap<string, string>): void {
  const dests = lookupAs(c, catalog.get(N("Dests")), PDFDict);
  if (dests === undefined || names.size === 0) return;
  const fresh = c.obj({});
  for (const [k, v] of dests.entries()) {
    const name = names.get(k.decodeText());
    fresh.set(name === undefined ? k : PDFName.of(name), v);
  }
  catalog.set(N("Dests"), c.register(fresh));
}

/** 걸린 목적지 이름을 바꾸고 가리키는 곳을 고친다. 처리한 dest 곳 수(한도면 "limited" — 아무것도 바꾸지 않음) */
export function renameDests(ctx: BuildCtx, t: DestTargets): number | "limited" {
  if (t.limited) return "limited";
  if (t.plan === null) return 0;
  const c = ctx.pdf.context;
  const catalog = ctx.pdf.catalog;
  rewriteDestRefs(c, t.plan.writes);
  if (t.plan.leaf !== null) {
    const names = lookupAs(c, catalog.get(N("Names")), PDFDict);
    names?.set(N("Dests"), c.register(c.obj({ Names: t.plan.leaf.flatMap(([k, v]) => [k, v]) })));
  }
  rebuildCatalogDests(c, catalog, t.plan.catalogNames);
  return t.places.length;
}
