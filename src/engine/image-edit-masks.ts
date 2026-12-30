// 지우거나 간(다시 쓴) 그림의 딸린 그림(과제 12 앞 고침 — 조정자 결정, 검토 I1·I2·M1). 가리기와 5A 그림 지우기·갈기가 함께 쓴다.
// 딸린 그림 = 그 그림 사전이 가리키는 /SMask, 스트림 /Mask(배열 /Mask — 색 키 — 는 스트림이 아니다), /Alternates 배열의 각 /Image, 그리고 그것들의 딸린 그림
// (마스크의 마스크 — 그리개는 무시하지만 지운 그림에 딸려 이름으로 닿는 자료다). 깊이 DEPENDENT_DEPTH 까지, 이미 본 스트림은 다시 보지 않는다(고리 막기).
// 마스크는 지운 그림의 모양을, 대체 그림은 지운 그림의 다른 판 전체를 담는다. 그 스트림이 자기 이름으로도 쪽(또는 나눠 쓰는) /XObject 사전에 올라 있으면
// (그리지는 않음) 이름이 남아 결과 파일에 남았다(mois-2025plan-coop·clik-nia-gdx-2024 — B1 부터, 5A 도 같은 틈). 그래서 딸린 그림도 "간 것"에 든다:
//  - 첫 걸음(쪽 자원 사본의 이름 빼기): goneDependentNames — 그 쪽에서 그리지 않는(keptNames 밖) 이름 가운데 지운 그림의 딸린 그림을 가리키는 것.
//  - 둘째 걸음(dropGoneImages)·남은 수(keptCount): withDependents — 지운 그림 목록에 딸린 그림을 maskOf(그것이 딸린 지운 그림들)와 함께 더한다.
//    문서마다 한 번 부른다(쪽마다 부르면 uniqueGone 이 다른 쪽의 maskOf 부모를 버린다).
//    둘째 걸음은 그림과 같은 규칙(drawnElsewhereSet — 딸린 그림 자신이 어디서든 그림으로 그려지면 남긴다)을 쓴다.
//    남은 수: 딸린 그림이 닿아도 그것이 딸린 지운 그림이 함께 닿으면 따로 세지 않는다(그 그림을 따라 남을 뿐 — 같은 지운 그림을 두 번 세지 않는다).
//    지운 그림과 남은 그림이 나눠 쓰는 마스크는 남은 그림 때문에 남고 1 로 센다(검토 M3 — 정의 "지운 그림에 딸린 자료가 닿음" 그대로).
//  - 깊이 상한 밖(과제 12 앞 고침 2 — 재검토 N5): 상한 다음 한 층의 딸린 그림은 overflow 로 든다 — 이름을 빼지 않아 남고 남은 수(kept·dataKept)에 들어
//    알림이 간다. 그보다 깊은 층은 따라가지 않는다(그 층이 닿으면 이미 overflow 하나가 남은 수에 들어 있다).
//  - 남는 딸린 그림의 /Alternates·/OPI·/Metadata 도 가리기가 지운다(stripImageExtras — 재검토 N6, 기록만): 그리기 결과는 바뀌지 않는다(M8 방침을 넓힘).
// pdf-lib 설치본(2.11.1) 확인: PDFDict.get·entries, PDFArray.size·get, PDFContext.lookup, PDFStream.dict, PDFRef — 모두 저장소에서 이미 쓰는 API.
import { PDFArray, PDFDict, PDFRef, PDFStream, type PDFContext, type PDFObject } from "@cantoo/pdf-lib";
import { subdict } from "./build-resource-graph.ts";
import type { GoneImage } from "./image-edit-write.ts";
import { N } from "./pdf-name.ts";

/** 딸린 그림을 따라 들어가는 깊이 상한(그림 → 마스크 → 마스크의 마스크 …) */
export const DEPENDENT_DEPTH = 8;

const isImage = (ctx: PDFContext, s: PDFStream): boolean => ctx.lookup(s.dict.get(N("Subtype"))) === N("Image");

/** 그림 사전 하나가 바로 가리키는 딸린 그림 값들(/SMask, /Mask, /Alternates[i]/Image — 날 값, 스트림인지는 부르는 쪽이 본다) */
function directDependents(ctx: PDFContext, image: PDFStream): PDFObject[] {
  const out: PDFObject[] = [];
  for (const k of ["SMask", "Mask"] as const) {
    const v = image.dict.get(N(k));
    if (v !== undefined) out.push(v);
  }
  const alts = ctx.lookup(image.dict.get(N("Alternates")));
  if (alts instanceof PDFArray) {
    for (let i = 0; i < alts.size(); i++) {
      const e = ctx.lookup(alts.get(i));
      const v = e instanceof PDFDict ? e.get(N("Image")) : undefined;
      if (v !== undefined) out.push(v);
    }
  }
  return out;
}

/**
 * 그림 스트림의 딸린 그림 모두(자신은 빼고, 중복 없이 — 깊이 DEPENDENT_DEPTH, 고리 막기). 부모가 그림이 아니면 빈 목록. 상한 다음 한 층은 overflow 를 단다(N5).
 * 딸린 값은 스트림이면 /Subtype 과 상관없이 모은다(과제 12 앞 고침 2 — 재검토 N3): PDF.js 는 /SMask·/Mask 스트림의 /Subtype 을 보지 않고 마스크로 쓴다
 */
export function dependentsOf(ctx: PDFContext, image: PDFStream): GoneImage[] {
  if (!isImage(ctx, image)) return [];
  const seen = new Set<PDFStream>([image]);
  const out: GoneImage[] = [];
  let layer = [image];
  for (let depth = 0; depth <= DEPENDENT_DEPTH && layer.length > 0; depth++) {
    const next: PDFStream[] = [];
    for (const s of layer) {
      for (const raw of directDependents(ctx, s)) {
        const stream = ctx.lookup(raw);
        if (!(stream instanceof PDFStream) || seen.has(stream)) continue;
        seen.add(stream);
        const ref = raw instanceof PDFRef ? raw : null;
        out.push(depth < DEPENDENT_DEPTH ? { ref, stream } : { ref, stream, overflow: true });
        next.push(stream);
      }
    }
    layer = next;
  }
  return out;
}

/**
 * 첫 걸음: 자원 resources 의 /XObject 에서 removedNames 가 가리키는 그림의 딸린 그림을 가리키는 이름 가운데 keptNames(그 쪽에 남는 그리기)·removedNames 밖의 것.
 * nested 가 null(폼·글리프를 읽지 못함)이면 아무 이름도 빼지 않는다(redact-collect.ts imageNames·image-edit-write.ts 와 같은 규칙)
 */
export function goneDependentNames(
  ctx: PDFContext, resources: PDFDict | undefined, removedNames: readonly string[], keptNames: ReadonlySet<string>, nested: ReadonlySet<string> | null,
): string[] {
  const xobjects = subdict(ctx, resources, "XObject");
  if (nested === null || xobjects === undefined || removedNames.length === 0) return [];
  const deps = new Set<PDFStream>();
  for (const name of removedNames) {
    const s = ctx.lookup(xobjects.get(N(name)));
    if (s instanceof PDFStream) for (const d of dependentsOf(ctx, s)) if (d.overflow !== true) deps.add(d.stream);
  }
  if (deps.size === 0) return [];
  const skip = new Set([...removedNames, ...keptNames, ...nested]);
  const out: string[] = [];
  for (const [k, v] of xobjects.entries()) {
    const name = k.decodeText();
    const s = ctx.lookup(v);
    if (!skip.has(name) && s instanceof PDFStream && deps.has(s)) out.push(name);
  }
  return out.sort();
}

/**
 * 둘째 걸음·남은 수: gone(문서 하나의 것 모두)의 지운 그림(maskOf 없음 — 중복은 하나로)에 그 딸린 그림을 더한다. 딸린 그림은 maskOf = 그것이 딸린 지운 그림들.
 * 상한 밖 딸린 그림(overflow)은 이름 정리에서 빠지고 남은 수에만 든다(N5). 딸린 그림 자신이 지운 그리기였으면 지운 그림으로 둔다(따로 셈 — 스스로 지운 그림이다). 여러 번 불러도 같다 — 이미 든 딸린 그림(maskOf 있음 — 쪽마다 미리 모은 것)은
 * 그 부모를 합친다. 가리기는 쪽마다 지운 그림의 /Alternates 를 지우므로(redact-cleanup.ts stripImageExtras) 지우기 전에 쪽마다 한 번, 끝에 문서 전체로 한 번 부른다
 */
export function withDependents(ctx: PDFContext, gone: readonly GoneImage[]): GoneImage[] {
  const tops: GoneImage[] = [];
  for (const g of gone) if (g.maskOf === undefined && !tops.some((t) => t.stream === g.stream)) tops.push(g);
  const own = new Set(tops.map((g) => g.stream));
  const deps = new Map<PDFStream, { ref: PDFRef | null; parents: Set<PDFStream>; overflow: boolean }>();
  const add = (d: GoneImage, parents: Iterable<PDFStream>): void => {
    if (own.has(d.stream)) return;
    const e = deps.get(d.stream) ?? { ref: d.ref, parents: new Set<PDFStream>(), overflow: true };
    for (const p of parents) e.parents.add(p);
    e.overflow &&= d.overflow === true; // 어느 부모에게서든 상한 안이면 상한 안(이름을 뺀다)
    deps.set(d.stream, e);
  };
  for (const g of gone) if (g.maskOf !== undefined) add(g, g.maskOf);
  for (const g of tops) for (const d of dependentsOf(ctx, g.stream)) add(d, [g.stream]);
  return [...tops, ...[...deps].map(([stream, e]): GoneImage => ({ ref: e.ref, stream, maskOf: [...e.parents], ...(e.overflow ? { overflow: true as const } : {}) }))];
}
