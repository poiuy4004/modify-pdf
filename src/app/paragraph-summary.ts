// 문단 편집 요약 한 줄(5단계 D — 계획 D24). 첫 화면 번들에 든다(내려받기 요약·속성 패널) — 문구 표(paragraph-text.ts)와 따로 둔다(D38).

/** 내려받기·속성 패널의 문단 요약 한 줄(D24). 0 인 항목은 뺀다 */
export function paragraphSummary(n: { readonly total: number; readonly fallback: number; readonly overlap: number }): string {
  if (n.total <= 0) return ""; // 문단이 없으면 나머지 셈이 있어도 요약하지 않는다
  const parts = [
    n.total > 0 ? `다시 흘린 문단 ${n.total}개` : "",
    n.fallback > 0 ? `대체 글꼴로 찍은 문단 ${n.fallback}개` : "",
    n.overlap > 0 ? `겹침을 알고 적용한 문단 ${n.overlap}개` : "",
  ];
  return parts.filter((p) => p !== "").join(" · ");
}
