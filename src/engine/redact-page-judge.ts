// 가리기 영역 하나의 판정(5단계 B1 과제 5 — 계획 D9·D10·D11·D12, 개정 1 D29·M6·M7. 5단계 B2 과제 6a — D21·D34): 그 영역이 지울 것(훑은 것의 색인·주석 색인)을
// 고르거나 그 영역을 막는다. 판정 차례(D29): 글자(과제 2 고르기) → 그림(다 듦·걸침만 고른다 — 그림은 막지 않는다) → 불투명(FormSide.opaque) →
// 칠하기·sh(D9·D29) → 주석(D12) → /OC 대체 글(M6). 첫 까닭에서 멈추지 않고 모든 까닭을 차례대로 모은다(D21 — 중복 없음).
// 막힌 영역은 아무것도 지우지 않는다(약속 17) — 걸친 것의 셈도 0 이다. 그림의 갈래(지움·다시 씀·통째로)는 영역들을 다 판정한 뒤 judgeDraws 가 정한다.
// 5단계 B2 과제 8a: 폼 호출 안도 같은 judgeArea 로 판정하고(redact-form-plan.ts), 이 파일은 그 까닭을 쪽 까닭과 D29 차례로 합치기만 한다
// (mergeReasons). 불투명 막음은 폼 겹침이 아니라 FormSide.opaque(/Subtype 없는 XObject·짝 없는 폼 Do)만 본다. 과제 10 이 D34 의 그림·폼 모드 스위치를 지웠다.
// 모든 좌표는 사용자 공간.
import type { Box } from "../core/coords.ts";
import { boxesOverlap, boxInside, EVERYWHERE } from "../core/redact-geometry.ts";
import type { RedactBlockReason } from "../core/redact-report.ts";
import type { PageRead } from "./line-glyphs.ts";
import type { AnnotEntry } from "./redact-annots.ts";
import type { GlyphPick } from "./redact-glyphs.ts";
import { drawRelation } from "./redact-image-plan.ts";
import { ocAltConflict } from "./redact-marked.ts";
import type { ScanItem } from "./redact-scan.ts";

/** 쪽에 대해 한 번 모은 것 */
export interface PageFacts {
  readonly read: PageRead;
  readonly items: readonly ScanItem[];
  readonly annots: readonly AnnotEntry[];
  readonly ownStart: number;
  readonly propsMarked: (name: string) => boolean;
}

/**
 * 영역 하나가 지울 것(막히지 않았을 때). images(영역에 다 든 그리기 — 그림·인라인)·partial(걸치기만 한 그리기)·paints·shadings 는 items 색인,
 * annots 는 PageFacts.annots 색인
 */
export interface AreaWork {
  readonly glyphs: readonly number[];
  readonly images: readonly number[];
  readonly partial: readonly number[];
  readonly paints: readonly number[];
  readonly shadings: readonly number[];
  readonly annots: readonly number[];
  /** 걸치기만 해 남긴 칠하기·sh 수 */
  readonly crossing: number;
}
/** reasons 가 비면 work, 아니면 work 는 null(D21) */
export interface AreaJudgement { readonly reasons: readonly RedactBlockReason[]; readonly work: AreaWork | null }

/**
 * 폼 쪽에서 판정에 더하는 것(5단계 B2 과제 8a — D16·D29): opaque = 겹치면 form 으로 막는 상자(/Subtype 없는 XObject·짝 없는 폼 Do — 폼 겹침만으로는
 * 막지 않는다), touched = 이 영역이 안에서 표시 내용을 건드리는(글자·그림을 빼거나 다시 쓰는 — 고침 1 I1) 폼 Do 의 범위(그것을 감싼 /OC 대체 글 판정에 든다)
 */
export interface FormSide { readonly opaque: readonly Box[]; readonly touched: readonly (readonly [number, number])[] }

/** D29 판정 차례의 단계(글자 → 그림 → 불투명 → 칠하기·sh → 주석·/OC 대체 글) */
const STAGE: Readonly<Record<RedactBlockReason, number>> = {
  "glyph-unknown": 0, "glyph-zero-size": 0, "glyph-clip-mode": 0, "glyph-vertical": 0, "glyph-width": 0,
  form: 2, "form-limit": 2,
  pattern: 3,
  "content-unreadable": 4, "content-unbalanced": 4,
};

/**
 * 쪽 까닭과 폼 호출들의 까닭을 D29 차례로 합친다(중복 없음 — 같은 단계 안에서는 쪽 먼저, 그다음 넘긴 차례). 쪽 목록은 이미 그 차례라
 * 폼 까닭이 없으면 그대로 나온다
 */
export function mergeReasons(...lists: readonly (readonly RedactBlockReason[])[]): RedactBlockReason[] {
  const all = [...new Set(lists.flat())];
  return all.map((r, i) => [r, i] as const).sort((a, b) => STAGE[a[0]] - STAGE[b[0]] || a[1] - b[1]).map(([r]) => r);
}

/** 숫자가 아닌 값이 섞인 상자는 모든 곳(겹침 비교가 NaN 으로 거짓이 되어 덜 지우는 일이 없게) */
export function safeBox(b: Box): Box {
  return b.some((v) => Number.isNaN(v)) ? EVERYWHERE : b;
}

/** 판정 차례대로 까닭을 모은다(중복 없음) */
class Reasons {
  readonly list: RedactBlockReason[] = [];
  add(r: RedactBlockReason): void {
    if (!this.list.includes(r)) this.list.push(r);
  }
}
const indexed = <K extends ScanItem["kind"]>(items: readonly ScanItem[], kind: K) =>
  items.flatMap((it, i) => (it.kind === kind ? [[it as Extract<ScanItem, { kind: K }>, i] as const] : []));

/** 그림·인라인(D10): 다 든 것·걸친 것을 고른다(그림은 영역을 막지 않는다 — 걸친 것은 judgeDraws 가 다시 쓰거나 통째로 지운다) */
function pickImages(f: PageFacts, rect: Box): { inside: number[]; partial: number[] } {
  const inside: number[] = [], partial: number[] = [];
  f.items.forEach((it, i) => {
    if (it.kind !== "image" && it.kind !== "inline") return;
    const relation = drawRelation(it, rect);
    if (relation !== null) (relation === "inside" ? inside : partial).push(i);
  });
  return { inside, partial };
}

/** 불투명(D11·D16): opaque 상자(/Subtype 없는 XObject·짝 없는 폼 Do)가 겹치면 form 으로 막는다 */
function checkOpaque(rect: Box, why: Reasons, opaque: readonly Box[]): void {
  if (opaque.some((b) => boxesOverlap(safeBox(b), rect))) why.add("form");
}

/** 칠하기·sh(D9·D29): 타일링 무늬가 겹치면 막고, 다 들면 지우고, 걸치면 센다 */
function pickShapes(f: PageFacts, rect: Box, why: Reasons): { paints: number[]; shadings: number[]; crossing: number } {
  const paints: number[] = [], shadings: number[] = [];
  let crossing = 0;
  const judge = (box: Box, pattern: string | null, inside: boolean, i: number, into: number[]): void => {
    if (!boxesOverlap(box, rect)) return;
    if (pattern === "tiling") why.add("pattern");
    else if (inside) into.push(i);
    else crossing++;
  };
  for (const [it, i] of indexed(f.items, "paint")) judge(safeBox(it.box), it.pattern, boxInside(safeBox(it.box), rect), i, paints);
  for (const [it, i] of indexed(f.items, "shading")) {
    const clip = it.clip === null ? EVERYWHERE : safeBox(it.clip);
    judge(clip, it.pattern, it.clip !== null && boxInside(clip, rect), i, shadings);
  }
  return { paints, shadings, crossing };
}

/** 주석(D12·M7): 겹친 것. 직접 사전이 겹치면 /Annots 에서 뺄 수 없어 막는다 */
function pickAnnots(f: PageFacts, rect: Box, why: Reasons): number[] {
  const out: number[] = [];
  f.annots.forEach((a, j) => {
    if (!a.boxes.some((b) => boxesOverlap(safeBox(b), rect))) return;
    if (a.ref === null) why.add("content-unreadable");
    else out.push(j);
  });
  return out;
}

/** 뺀 글자의 찍기·손댄(지운·다시 쓴·통째로 지운) 그리기의 바이트 범위(대체 글 판정용 — 고친 그림을 감싼 /Alt 도 뺀다, 스펙 6.1-5) */
export function touchedRanges(f: PageFacts, glyphs: readonly number[], images: readonly number[]): [number, number][] {
  const shows = new Set(glyphs.map((k) => f.read.glyphs[k]!.show));
  const out: [number, number][] = [...shows].map((s) => [f.read.shows[s]!.start, f.read.shows[s]!.end]);
  for (const i of images) {
    const it = f.items[i] as Extract<ScanItem, { kind: "image" | "inline" }>;
    out.push([it.start, it.end]);
  }
  return out;
}

/**
 * 영역 하나의 판정 — 모든 까닭을 판정 차례대로 모은다(D21). 걸친 그리기는 갈래와 상관없이 손대는 것으로 보고 /OC 대체 글을 판정한다.
 * forms = 폼 쪽(FormSide — 쪽 계획은 redact-page-forms.ts, 폼 호출 안은 redact-form-plan.ts 가 준다)
 */
export function judgeArea(f: PageFacts, rect: Box, pick: GlyphPick, forms: FormSide): AreaJudgement {
  const why = new Reasons();
  if (pick.blocked !== null) why.add(pick.blocked);
  const draws = pickImages(f, rect);
  checkOpaque(rect, why, forms.opaque);
  const { paints, shadings, crossing } = pickShapes(f, rect, why);
  const annots = pickAnnots(f, rect, why);
  // M6: /OC 이름 속성은 복제하지 않는다 — 그 안의 대체 글을 빼야 하거나, 바꿀 이름을 같은 쪽 /OC 묶음도 쓰면(N-1) 막는다
  const touched = [...touchedRanges(f, pick.remove, [...draws.inside, ...draws.partial]), ...forms.touched];
  if (ocAltConflict(f.items, touched, f.propsMarked)) why.add("content-unreadable");
  if (why.list.length > 0) return { reasons: why.list, work: null };
  return { reasons: [], work: { glyphs: pick.remove, images: draws.inside, partial: draws.partial, paints, shadings, annots, crossing } };
}
