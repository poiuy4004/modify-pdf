// 가리기의 그림 그리기 판정(5단계 B2 과제 6a — 계획 D3·D9·D10·D31·D34·D35). 두 걸음의 둘째 걸음 재료:
// ① imageNeedsOf — 영역이 일부만 걸친 원래 그림의 출처(풀 것) 목록. 영역 막힘과 상관없이 모두 낸다(D3 — 계획이 묻는 출처는 늘 이 안에 든다).
// ② judgeDraws — 막히지 않은 영역들과 견줘 그리기마다 지움(remove)·다시 씀(rewrite)·통째로 지움(whole)을 정한다. 풀기 결과는 책(DecodeBook)에서만 읽는다(동기).
// 그림은 어떤 그리기도 영역을 막지 않는다 — XObject·인라인 모두 다시 쓰거나 통째로 지운다(5단계 B2 과제 10 이 D34 의 중간 상태 스위치를 지웠다).
import type { PDFRef } from "@cantoo/pdf-lib";
import type { Box, Matrix } from "../core/coords.ts";
import { areaCells, touchesImage } from "../core/redact-image-cells.ts";
import { boundsOf, boxesOverlap, boxInside, EVERYWHERE } from "../core/redact-geometry.ts";
import { REDACT_INLINE_HEX_MAX_BYTES } from "../core/redact-limits.ts";
import type { RedactWholeReason } from "../core/redact-report.ts";
import { EngineError } from "./errors.ts";
import type { ImageOutcome } from "./redact-image-store.ts";
import type { ScanItem } from "./redact-scan.ts";

export type ImageSource = { readonly kind: "xobject"; readonly ref: PDFRef } | { readonly kind: "inline"; readonly target: number; readonly call: number; readonly start: number };
/** 영역 하나가 일부만 걸친 그리기 하나(CTM·영역) — 풀기 걸음이 그 칸의 표본이 이미 채움 값인지 본다(과제 12 앞 고침 1 검토 I5) */
export interface DrawProbe { readonly ctm: Matrix; readonly rect: Box }
/**
 * 풀 출처. 인라인이면 헤더·데이터 바이트 자리(쪽 내용 기준 — 쓰기가 풀 재료를 만든다, 과제 6c). probes = 그 출처를 그리는 일부 걸친 (그리기, 영역) 모두
 * (영역 막힘과 상관없이 — 계획은 그 가운데 열린 영역만 묻는다)
 */
export interface ImageNeed {
  readonly source: ImageSource;
  readonly inline?: { readonly header: readonly [number, number]; readonly data: readonly [number, number] };
  readonly probes?: readonly DrawProbe[];
}
export type DecodeBook = ReadonlyMap<string, ImageOutcome>;
export type DrawVerdict =
  | { readonly kind: "remove" } // 다 덮음, 또는 3단계 새 그림
  | { readonly kind: "rewrite"; readonly source: ImageSource; readonly areas: readonly Box[] } // 일부 — 다시 씀(영역들은 막히지 않은 것만)
  | { readonly kind: "whole"; readonly reason: RedactWholeReason }; // 일부지만 다시 쓸 수 없음
/** 그리기가 놓인 곳: 쓰기 대상 차례, 호출 번호(0 은 쪽 자신), 3단계 덧붙임이 시작하는 바이트 */
export interface DrawPlace { readonly target: number; readonly call: number; readonly ownStart: number }

type Draw = Extract<ScanItem, { kind: "image" | "inline" }>;

/** 출처 열쇠 — XObject 는 "x{번호}.{세대}", 인라인은 "i{target}.{call}.{start}"(개정 1 I4 — 다른 쪽의 같은 자리 인라인이 나눠 쓰지 않게) */
export const sourceKey = (s: ImageSource): string =>
  s.kind === "xobject" ? `x${s.ref.objectNumber}.${s.ref.generationNumber}` : `i${s.target}.${s.call}.${s.start}`;

/** 탐침 열쇠(CTM·영역 숫자 그대로) — 풀기 걸음이 적고 계획이 찾는다 */
export const probeKey = (ctm: Matrix, rect: Box): string => `${ctm.join(",")}|${rect.join(",")}`;

/** 같은 출처의 요청을 하나로(첫 요청의 재료, 탐침은 모두 — 쪽·폼 호출·다른 쪽이 같은 그림을 그리면 탐침을 합친다) */
export function mergeNeeds(needs: Iterable<ImageNeed>): ImageNeed[] {
  const out = new Map<string, ImageNeed>();
  for (const n of needs) {
    const key = sourceKey(n.source), known = out.get(key);
    out.set(key, known === undefined ? n : { ...known, probes: [...(known.probes ?? []), ...(n.probes ?? [])] });
  }
  return [...out.values()];
}

/** 쪽(또는 폼 호출)당 다시 쓰는 그리기 수·채움 표본 바이트 합의 예산(D9). 내용 차례로 부른다 — 모자란 그리기는 예산을 쓰지 않는다 */
export class CopyBudget {
  private copies: number;
  private sampleBytes: number;
  constructor(copies: number, sampleBytes: number) {
    this.copies = copies;
    this.sampleBytes = sampleBytes;
  }
  take(bytes: number): boolean {
    if (this.copies < 1 || bytes > this.sampleBytes) return false;
    this.copies--;
    this.sampleBytes -= bytes;
    return true;
  }
}

/** 그리기의 경계 상자(숫자가 아닌 값이 섞이면 모든 곳 — redact-page-judge.ts safeBox 와 같은 규칙) */
function drawBox(d: Draw): Box {
  const b = boundsOf(d.quad);
  return b.some((v) => Number.isNaN(v)) ? EVERYWHERE : b;
}

/**
 * 그리기와 영역의 관계: 다 듦·걸침·만나지 않음. 경계 상자가 겹쳐도 CTM 을 알고 그림 평행사변형과 만나지 않으면(돌린 그림의 상자 모서리 — 칸이 빈다)
 * 만나지 않음이다(과제 12 앞 고침, 6b 검토 M3: 바꿀 표본이 없는 다시 쓰기는 다시 쓰기가 아니다 — 사본을 만들지 않고 "일부 지움"으로 세지 않으며 그리기를 건드리지 않는다).
 * 칸은 비지 않았는데 표본이 이미 모두 채움 값인 경우는 풀기 책의 탐침으로 judgePartial 이 가른다(과제 12 앞 고침 1 검토 I5 — 그것도 다시 쓰기가 아니다)
 */
export function drawRelation(d: Draw, rect: Box): "inside" | "partial" | null {
  const box = drawBox(d);
  if (boxInside(box, rect)) return "inside";
  if (!boxesOverlap(box, rect)) return null;
  return d.ctm === null || touchesImage(d.ctm, rect) ? "partial" : null;
}

/** 그리기의 출처. ref 없는 XObject(직접 스트림)는 null — 풀지 않고 통째로 지운다 */
function sourceOf(d: Draw, place: DrawPlace): ImageSource | null {
  if (d.kind === "inline") return { kind: "inline", target: place.target, call: place.call, start: d.start };
  return d.ref === null ? null : { kind: "xobject", ref: d.ref };
}

const draws = (items: readonly ScanItem[]): [Draw, number][] =>
  items.flatMap((it, i) => (it.kind === "image" || it.kind === "inline" ? [[it, i] as [Draw, number]] : []));

/**
 * 풀어야 할 출처(출처 열쇠로 한 번씩, 내용 차례): 어느 영역에 일부만 걸친 원래 그림 가운데 출처가 있고 CTM 을 아는 것.
 * 다른 영역이 다 덮어도 낸다 — 그 영역이 막히면 일부 걸친 영역만 남는다(D3)
 */
export function imageNeedsOf(items: readonly ScanItem[], areas: readonly Box[], place: DrawPlace): ImageNeed[] {
  const out: ImageNeed[] = [];
  for (const [d] of draws(items)) {
    if (d.start >= place.ownStart || d.ctm === null) continue;
    const ctm = d.ctm, partial = areas.filter((r) => drawRelation(d, r) === "partial");
    const source = partial.length === 0 ? null : sourceOf(d, place);
    if (source === null) continue;
    const probes = partial.map((rect) => ({ ctm, rect }));
    out.push(d.kind === "inline" ? { source, inline: { header: d.header, data: d.data }, probes } : { source, probes });
  }
  return mergeNeeds(out);
}

/**
 * 일부만 걸친 원래 그리기 하나의 판정(규칙 차례: 출처·CTM → 책 → 넓이 0 → 바꿀 표본 없음 → 인라인 16진 상한 → 예산). 걸친 영역 모두에서 그림과 모든 마스크의 칸 표본이
 * 이미 채움 값이면(풀기 걸음의 탐침 — 검토 I5) null: 다시 쓰기가 아니다 — 그리기를 그대로 두고 일부 지움으로 세지 않으며 예산도 쓰지 않는다
 */
function judgePartial(d: Draw, areas: readonly Box[], place: DrawPlace, book: DecodeBook, budget: CopyBudget): DrawVerdict | null {
  const source = sourceOf(d, place);
  if (source === null || d.ctm === null) return { kind: "whole", reason: "unsupported" }; // D35
  const outcome = book.get(sourceKey(source));
  if (outcome === undefined) throw new EngineError("internal", `풀기 책에 없는 그림 출처 ${sourceKey(source)}`);
  if (!outcome.ok) return { kind: "whole", reason: outcome.reason };
  const ctm = d.ctm;
  if (areas.some((r) => areaCells(ctm, 1, 1, r) === "degenerate")) return { kind: "whole", reason: "unsupported" }; // 넓이 0 은 CTM 만으로 정해진다(D6)
  if (areas.every((r) => outcome.unchanged?.has(probeKey(ctm, r)) === true)) return null;
  // 인라인은 출력 깊이 표본의 16진(바이트당 두 글자)이 상한을 넘으면 통째로 — redact-inline.ts inlineRewrite 와 같은 셈을 계획에서 정한다
  if (d.kind === "inline" && outcome.sampleBytes * 2 > REDACT_INLINE_HEX_MAX_BYTES) return { kind: "whole", reason: "too-large" };
  if (!budget.take(outcome.sampleBytes)) return { kind: "whole", reason: "copy-limit" };
  return { kind: "rewrite", source, areas };
}

/**
 * 그리기마다 막히지 않은 영역들(open)과 견준 판정(항목 색인 → 판정, 내용 차례). 겹치는 영역이 없는 그리기는 없다.
 * 어느 영역이 다 덮으면 remove, 걸치기만 하면 3단계 새 그림은 remove, 원래 그림은 judgePartial
 */
export function judgeDraws(
  items: readonly ScanItem[],
  open: readonly { id: number; rect: Box }[],
  place: DrawPlace,
  book: DecodeBook,
  budget: CopyBudget,
): ReadonlyMap<number, DrawVerdict> {
  const out = new Map<number, DrawVerdict>();
  for (const [d, i] of draws(items)) {
    const hits = open.flatMap((a) => {
      const relation = drawRelation(d, a.rect);
      return relation === null ? [] : [{ rect: a.rect, relation }];
    });
    if (hits.length === 0) continue;
    if (hits.some((h) => h.relation === "inside") || d.start >= place.ownStart) out.set(i, { kind: "remove" });
    else {
      const v = judgePartial(d, hits.map((h) => h.rect), place, book, budget);
      if (v !== null) out.set(i, v);
    }
  }
  return out;
}
