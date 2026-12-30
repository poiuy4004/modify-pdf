// 가리기 계획의 모으기(5단계 B1 과제 5 — redact-page.ts 에서 옮김, 5단계 B2 과제 8a): 안 막힌 영역들의 일(AreaWork)을 그리기 판정과 합쳐
// 패치·주석·그림 이름·대체 글·MCID 로 모으고, 영역마다 셈한다. 쪽 계획(redact-page.ts)과 폼 호출 계획(redact-form-plan.ts)이 같은 함수를 쓴다 —
// 호출이면 PageFacts 는 그 호출의 읽기·훑기(주석 없음), content 는 풀린 폼 바이트다.
import { PDFDict, PDFName, PDFNumber, type PDFContext, type PDFRef } from "@cantoo/pdf-lib";
import { emptyCounts, emptyWhole, type RedactCounts } from "../core/redact-report.ts";
import { disjoint } from "./line-keep.ts";
import { tokenPatch } from "./line-keep-syntax.ts";
import type { Patch } from "./line-patch.ts";
import type { DrawVerdict } from "./redact-image-plan.ts";
import { altTextPatches, markedMcids, type AltTextOptions, type PropertyRename } from "./redact-marked.ts";
import type { ImageRewrite } from "./redact-page.ts";
import { touchedRanges, type AreaWork, type PageFacts } from "./redact-page-judge.ts";
import type { ScanItem } from "./redact-scan.ts";
import { rewriteShows } from "./redact-show.ts";

type Image = Extract<ScanItem, { kind: "image" }>;
type Draw = Extract<ScanItem, { kind: "image" | "inline" }>;
/** 바이트 범위 [시작, 끝) */
export type Span = readonly [number, number];

export interface Collected {
  readonly patches: readonly Patch[];
  readonly annots: readonly PDFRef[];
  readonly goneImageNames: readonly string[];
  readonly removedImageNames: readonly string[];
  /** 지운 뒤에도 이 쪽(폼·Type3 글리프 안 포함)에서 그려질 수 있는 그림 이름 */
  readonly keptNames: ReadonlySet<string>;
  readonly propertyRenames: readonly PropertyRename[];
  readonly touchedMcids: readonly number[];
}

/** 그 자원 /Properties 에 이미 있는 이름(새 이름이 피한다) */
export function propertyNames(ctx: PDFContext, resources: PDFDict | undefined): Set<string> {
  const props = resources === undefined ? undefined : ctx.lookup(resources.get(PDFName.of("Properties")));
  return new Set(props instanceof PDFDict ? props.keys().map((k) => k.decodeText()) : []);
}

/** 그 자원 /Properties 의 이름 속성이 가진 /MCID(정수가 아니거나 없으면 undefined) */
export function namedMcid(ctx: PDFContext, resources: PDFDict | undefined, name: string): number | undefined {
  const props = resources === undefined ? undefined : ctx.lookup(resources.get(PDFName.of("Properties")));
  const entry = props instanceof PDFDict ? ctx.lookup(props.get(PDFName.of(name))) : undefined;
  const id = entry instanceof PDFDict ? ctx.lookup(entry.get(PDFName.of("MCID"))) : undefined;
  return id instanceof PDFNumber && Number.isInteger(id.asNumber()) && id.asNumber() >= 0 ? id.asNumber() : undefined;
}

/**
 * 그림 이름: 지운 이름(그리기를 지우거나 다시 써 그 이름을 더 그리지 않는 XObject — 5단계 B2 과제 6a 부터 다시 쓴 그리기 포함), 남는 이름(쪽 수준에 남은 Do +
 * 폼·Type3 글리프 안에서 쪽 자원으로 되짚을 수 있는 이름 — 영역 밖 화소를 지키려고), 더 안 그리는 이름. 인라인 그림은 이름이 없다.
 * nested 가 null(폼·글리프를 읽지 못함)이면 지운 이름 모두를 남는 것으로 본다(아무 이름도 빼지 않는다 — image-edit-write.ts 와 같은 규칙)
 */
function imageNames(f: PageFacts, removedDraws: readonly number[], nested: ReadonlySet<string> | null) {
  const removed = new Set(removedDraws);
  const named = removedDraws.flatMap((i) => (f.items[i]!.kind === "image" ? [(f.items[i] as Image).name] : []));
  const removedImageNames = [...new Set(named)].sort();
  const keptNames = new Set(f.items.flatMap((it, i) => (it.kind === "image" && !removed.has(i) ? [it.name] : [])));
  for (const n of nested ?? removedImageNames) keptNames.add(n);
  return { removedImageNames, keptNames, goneImageNames: removedImageNames.filter((n) => !keptNames.has(n)) };
}

/**
 * 안 막힌 영역들의 합집합으로 패치·주석·그림 이름을 모은다. 안전하게 적을 수 없으면 "unreadable"(쪽 전체를 막는다).
 * works 의 images 는 그리기를 지울 것(그림 Do·인라인 BI~EI — 빈 바이트), rewritten 은 다시 쓸 그리기(패치는 과제 6b — 대체 글·이름 판정에만 든다).
 * extraTouched 는 그 밖에 손댄 것으로 볼 범위(5단계 B2 과제 8a — 사본을 그릴 폼 Do: 그것을 감싼 대체 글·MCID 도 뺀다).
 * export 는 시험용이다(쪽으로는 일으킬 수 없는 막는 길 — 찍기 다시 쓰기 불가·패치 겹침 — 을 손으로 만든 입력으로 시험한다)
 */
export function collect(
  f: PageFacts,
  content: Uint8Array,
  works: readonly AreaWork[],
  alt: AltTextOptions,
  nested: ReadonlySet<string> | null,
  namedMcid: (name: string) => number | undefined = () => undefined,
  rewritten: readonly number[] = [],
  extraTouched: readonly Span[] = [],
): Collected | "unreadable" {
  const union = (pick: (w: AreaWork) => readonly number[]): number[] => [...new Set(works.flatMap(pick))].sort((a, b) => a - b);
  const glyphs = union((w) => w.glyphs), images = union((w) => w.images);
  const shows = rewriteShows(content, f.read, new Set(glyphs));
  if (shows === "unrewritable") return "unreadable"; // M11
  const touched = [...touchedRanges(f, glyphs, [...images, ...rewritten]), ...extraTouched];
  const marked = altTextPatches(content, f.items, touched, alt);
  const touchedMcids = markedMcids(content, f.items, touched, namedMcid);
  if (marked === "unreadable" || touchedMcids === "unreadable") return "unreadable";
  const patches: Patch[] = [...shows, ...marked.patches];
  for (const i of images) patches.push(tokenPatch(content, (f.items[i] as Draw).start, (f.items[i] as Draw).end, ""));
  for (const i of union((w) => w.paints)) {
    const p = f.items[i] as Extract<ScanItem, { kind: "paint" }>;
    patches.push(tokenPatch(content, p.opStart, p.opEnd, "n"));
  }
  for (const i of union((w) => w.shadings)) {
    const s = f.items[i] as Extract<ScanItem, { kind: "shading" }>;
    patches.push(tokenPatch(content, s.start, s.end, ""));
  }
  if (!disjoint(patches)) return "unreadable"; // 방어 — 훑은 것끼리는 겹치지 않는다
  const annots = [...new Set(union((w) => w.annots).map((j) => f.annots[j]!.ref!))]; // 같은 ref 가 /Annots 에 두 번 있어도 하나로(PDFRef.of 는 같은 객체)
  return { patches, annots, ...imageNames(f, [...images, ...rewritten], nested), propertyRenames: marked.renames, touchedMcids };
}

/** 영역 하나의 셈. w.images = 이 영역이 걸친 그리기 가운데 지울 것(다 듦 + 일부지만 지움·통째로), 갈래는 draws 에서 */
export function countsOf(f: PageFacts, w: AreaWork, draws: ReadonlyMap<number, DrawVerdict>, altTexts: number, keptNames: ReadonlySet<string>): RedactCounts {
  const removed = w.images.map((i) => ({ it: f.items[i] as Draw, whole: draws.get(i)?.kind === "whole" }));
  const plain = removed.filter((r) => !r.whole);
  return {
    ...emptyCounts(),
    glyphs: w.glyphs.length,
    images: plain.filter((r) => r.it.start < f.ownStart).length,
    newImages: plain.filter((r) => r.it.start >= f.ownStart).length,
    imagesKept: removed.filter((r) => r.it.kind === "image" && keptNames.has(r.it.name)).length,
    imagesPartial: w.partial.filter((i) => draws.get(i)?.kind === "rewrite").length,
    imagesWhole: removed.length - plain.length,
    shapes: w.paints.length,
    shapesCrossing: w.crossing,
    shadings: w.shadings.length,
    annots: w.annots.length,
    altTexts,
  };
}

/** 그림 판정을 영역의 일로 옮긴다: 지울 그리기(images), 다시 쓸 그리기, 통째로 지운 까닭별 수, rewrites */
export function applyDraws(f: PageFacts, open: readonly AreaWork[], draws: ReadonlyMap<number, DrawVerdict>) {
  const whole = emptyWhole();
  const rewrites: ImageRewrite[] = [];
  for (const [item, v] of draws) {
    if (v.kind === "whole") whole[v.reason]++;
    if (v.kind !== "rewrite") continue;
    const d = f.items[item] as Draw;
    rewrites.push({ item, draw: [d.start, d.end], source: v.source, nameAt: d.kind === "image" ? d.nameAt : null, inline: d.kind === "inline" ? { span: [d.start, d.end], header: d.header } : null, ctm: d.ctm!, areas: v.areas });
  }
  const gone = (i: number): boolean => draws.get(i)?.kind === "remove" || draws.get(i)?.kind === "whole";
  const works = open.map((w) => ({ ...w, images: [...w.images, ...w.partial.filter(gone)].sort((a, b) => a - b) }));
  return { works, whole, rewrites };
}
