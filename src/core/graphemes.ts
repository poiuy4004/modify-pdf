// 글자(grapheme) 나누기 — 줄 나눔(text-wrap.ts)·텍스트 배치(engine/text-layout.ts)·개체 이름(objects.ts)이 함께 쓴다
export const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function graphemes(s: string): string[] {
  return Array.from(graphemeSegmenter.segment(s), (x) => x.segment);
}
