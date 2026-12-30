// 나누기(과제 15, 스펙 4.5)의 구간 계산·막힘 판정·미리보기 한 줄. 화면·엔진과 상관없는 순수 계산이다.

/** 한 번에 만들 수 있는 파일 수(스펙 4.5) */
export const MAX_SPLIT_FILES = 500;

export type SplitMode =
  | { readonly kind: "each" }
  | { readonly kind: "every"; readonly n: number }
  | { readonly kind: "before"; readonly starts: readonly number[] }; // 새 파일이 시작되는 자리(0부터)

/** 0부터, 양 끝 포함 */
export interface SplitRange {
  readonly from: number;
  readonly to: number;
}

const num = (n: number) => n.toLocaleString("ko-KR");
const validN = (n: number) => Number.isSafeInteger(n) && n >= 1;

export const SPLIT_NEEDS_SELECTION = "썸네일에서 새 파일이 시작될 쪽을 먼저 선택하세요";
const ONE_FILE = "파일이 하나만 나옵니다. 둘 이상으로 나뉠 때만 나눌 수 있습니다";
const BAD_N = "쪽 수는 1 이상의 정수로 적어 주세요";

/** 시작 자리마다 다음 시작 앞까지. starts 는 정리한다(범위 밖·중복 버림, 오름차순, 0 은 늘 시작) */
function rangesFromStarts(pageCount: number, starts: readonly number[]): SplitRange[] {
  const clean = [...new Set([0, ...starts.filter((s) => Number.isInteger(s) && s >= 0 && s < pageCount)])].sort((a, b) => a - b);
  return clean.map((from, i) => ({ from, to: (clean[i + 1] ?? pageCount) - 1 }));
}

/** 나눌 구간들. 쪽이 없거나 n 이 1 이상의 정수가 아니면 빈 목록(이유는 splitBlocked 가 낸다) */
export function splitRanges(pageCount: number, mode: SplitMode): SplitRange[] {
  if (pageCount <= 0) return [];
  switch (mode.kind) {
    case "each":
      return Array.from({ length: pageCount }, (_, i) => ({ from: i, to: i }));
    case "every": {
      if (!validN(mode.n)) return [];
      const out: SplitRange[] = [];
      for (let from = 0; from < pageCount; from += mode.n) out.push({ from, to: Math.min(from + mode.n, pageCount) - 1 });
      return out;
    }
    case "before":
      return rangesFromStarts(pageCount, mode.starts);
  }
}

/** 나눌 수 없는 이유(없으면 null) */
export function splitBlocked(pageCount: number, mode: SplitMode): string | null {
  if (mode.kind === "every" && !validN(mode.n)) return BAD_N;
  if (mode.kind === "before" && mode.starts.length === 0) return SPLIT_NEEDS_SELECTION;
  const count = splitRanges(pageCount, mode).length;
  if (count <= 1) return ONE_FILE;
  if (count > MAX_SPLIT_FILES) return `한 번에 ${num(MAX_SPLIT_FILES)}개까지 만들 수 있습니다(지금 ${num(count)}개)`;
  return null;
}

const rangeText = (r: SplitRange) => (r.from === r.to ? `${num(r.from + 1)}쪽` : `${num(r.from + 1)}–${num(r.to + 1)}쪽`);

/** "파일 4개: 1–3쪽, 4–6쪽, 7–9쪽, 10쪽". 6개를 넘으면 앞 셋 + … + 마지막 */
export function splitPreview(ranges: readonly SplitRange[]): string {
  const shown = ranges.length > 6 ? [...ranges.slice(0, 3).map(rangeText), "…", rangeText(ranges.at(-1)!)] : ranges.map(rangeText);
  return `파일 ${num(ranges.length)}개: ${shown.join(", ")}`;
}
