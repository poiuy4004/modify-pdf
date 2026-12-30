// 글자 단위 최소 편집(스펙 6.2): 가장 긴 공통 부분열을 남기고 나머지를 구간으로 묶는다. 같은 길이의 답이 여럿이면 앞쪽 글자를 먼저 맞춘다.
// 줄 하나는 많아야 MAX_LINE_CHARS(1,000)자라 표는 많아야 약 100만 칸(Uint16Array — 2MB). 부르는 쪽(line-plan.ts)이 더 긴 줄을 먼저 거절한다.

/** 원본 단위 [at, at + del) 를 ins 로 바꾼다(del·ins 가운데 하나는 0 일 수 있다) */
export interface Segment { readonly at: number; readonly del: number; readonly ins: readonly string[] }

/**
 * 글자 단위 최소 편집. 같은 길이의 답이 여럿이면 앞쪽 글자를 먼저 맞춘다(결정적). 이웃한 지움·넣음은 한 구간.
 * 앞쪽의 같은 글자들은 표를 만들기 전에 맞춰 둔다 — 뒤쪽 부분열 표는 앞을 떼어도 같으므로 걷는 답이 그대로다(표만 작아진다)
 */
export function diffUnits(before: readonly string[], after: readonly string[]): Segment[] {
  let p = 0;
  while (p < before.length && p < after.length && before[p] === after[p]) p++;
  const n = before.length, m = after.length, w = m - p + 1;
  // lcs[(i − p) * w + (j − p)] = before[i..] 와 after[j..] 의 가장 긴 공통 부분열 길이
  const lcs = new Uint16Array((n - p + 1) * w);
  const at2 = (i: number, j: number): number => (i - p) * w + (j - p);
  for (let i = n - 1; i >= p; i--) {
    for (let j = m - 1; j >= p; j--) {
      lcs[at2(i, j)] = before[i] === after[j] ? lcs[at2(i + 1, j + 1)]! + 1 : Math.max(lcs[at2(i + 1, j)]!, lcs[at2(i, j + 1)]!);
    }
  }
  const out: Segment[] = [];
  let i = p, j = p, at = -1, del = 0, ins: string[] = [];
  const flush = (): void => {
    if (at >= 0) out.push({ at, del, ins });
    at = -1, del = 0, ins = [];
  };
  while (i < n || j < m) {
    if (i < n && j < m && before[i] === after[j]) {
      flush();
      i++, j++;
      continue;
    }
    if (at < 0) at = i;
    // 둘 다 남았고 한 글자를 한 글자로 바꿔도 공통 길이가 줄지 않으면 바꾼다(요약의 걷기와 다른 점 — 줄 머리·꼬리를 함께 고친 편집이
    // "지움 둘 + 넣음 하나"가 아니라 치환 둘이 되어 원점 유지로 갈 수 있다. 편집량은 같은 최소다)
    if (i < n && j < m && lcs[at2(i + 1, j + 1)]! === lcs[at2(i, j)]!) del++, i++, ins.push(after[j]!), j++;
    // 아니면 지우는 쪽이 공통 길이를 줄이지 않을 때 먼저 지운다(구간 안에서는 지움 → 넣음 차례)
    else if (i < n && (j >= m || lcs[at2(i + 1, j)]! >= lcs[at2(i, j + 1)]!)) del++, i++;
    else ins.push(after[j]!), j++;
  }
  flush();
  return out;
}
