// 바이트 패치: 원본 바이트의 [start, end) 를 bytes 로 바꾼다(start === end 는 끼워 넣기). 패치 밖의 바이트는 원본 그대로다.
// 줄 편집은 쪽 내용을 이어 붙인 바이트(page-content.ts)에 패치를 모아 한 번에 적용한다.

export interface Patch {
  readonly start: number;
  readonly end: number;
  readonly bytes: Uint8Array;
}

/** 자리 차례(같으면 끝 차례, 그래도 같으면 준 차례 — 안정 정렬)로 늘어놓은 사본 */
function ordered(patches: readonly Patch[]): Patch[] {
  return [...patches].sort((a, b) => a.start - b.start || a.end - b.end);
}

/** 겹치지 않는 패치를 자리 차례로 적용한 새 바이트. 겹치거나 범위 밖이면 RangeError. start === end 는 끼워 넣기 */
export function applyPatches(src: Uint8Array, patches: readonly Patch[]): Uint8Array {
  const sorted = ordered(patches);
  let size = src.length;
  let last = 0;
  for (const p of sorted) {
    if (!(p.start >= last && p.end >= p.start && p.end <= src.length)) throw new RangeError("패치가 겹치거나 범위를 벗어납니다");
    size += p.bytes.length - (p.end - p.start);
    last = p.end;
  }
  const out = new Uint8Array(size);
  let from = 0;
  let to = 0;
  for (const p of sorted) {
    out.set(src.subarray(from, p.start), to);
    to += p.start - from;
    out.set(p.bytes, to);
    to += p.bytes.length;
    from = p.end;
  }
  out.set(src.subarray(from), to);
  return out;
}

/**
 * 패치를 적용한 뒤의 자리로 옮긴다. 자리가 패치 안(start < offset < end)이면 그 패치의 새 시작.
 * 패치의 시작 자리는 그 패치 앞으로, 끝 자리(끼워 넣기의 자리 포함)는 그 패치 뒤로 본다.
 */
export function shiftedOffset(patches: readonly Patch[], offset: number): number {
  let delta = 0;
  for (const p of ordered(patches)) {
    if (p.end <= offset) delta += p.bytes.length - (p.end - p.start);
    else if (p.start < offset) return p.start + delta;
    else break;
  }
  return offset + delta;
}

/** 원본에서 그대로 살아남은 구간: 원본 자리 src, 중간(첫 단계 결과) 자리 mid, 길이 len */
interface Kept { readonly src: number; readonly mid: number; readonly len: number }

/** 첫 단계가 바꾸지 않은 원본 구간(중간 바이트의 자리와 함께, 자리 차례) */
function keptByFirst(length: number, first: readonly Patch[]): Kept[] {
  const out: Kept[] = [];
  let from = 0, mid = 0;
  for (const p of ordered(first)) {
    if (p.start > from) out.push({ src: from, mid, len: p.start - from });
    mid += p.start - from + p.bytes.length;
    from = p.end;
  }
  if (length > from) out.push({ src: from, mid, len: length - from });
  return out;
}

/** 첫 단계에서 살아남은 구간을 둘째 패치로 자른다: 둘째가 바꾼 바이트는 빼고, 둘째의 끼워 넣기가 구간 **안**에 오면 그 자리에서 가른다 */
function keptByBoth(kept: readonly Kept[], second: readonly Patch[]): Kept[] {
  const out: Kept[] = [];
  const push = (k: Kept, from: number, to: number): void => {
    if (to > from) out.push({ src: k.src + (from - k.mid), mid: from, len: to - from });
  };
  let j = 0;
  for (const k of kept) {
    const end = k.mid + k.len;
    // 둘째 패치는 겹치지 않고 자리 차례라 끝도 차례다 — 이 구간보다 앞에서 끝난 것은 다시 보지 않는다
    while (j < second.length && second[j]!.end <= k.mid && second[j]!.start < k.mid) j++;
    // 위 while 뒤로 i ≥ j 의 패치는 k.mid 앞에서 끝나지 않고, x 는 늘기만 하므로 x 앞에서 끝난 패치를 다시 만나지 않는다(과제 3 검토 Minor 4 — 닿지 않던 건너뛰기 줄을 지웠다)
    let x = k.mid;
    for (let i = j; i < second.length && second[i]!.start < end; i++) {
      const q = second[i]!;
      push(k, x, q.start);
      x = Math.max(x, q.end);
    }
    push(k, x, end);
  }
  return out;
}

/**
 * 두 단계 패치의 합성(4단계 B 과제 3 — 계획 D4·F8): `second` 는 applyPatches(src, first) 위의 패치다. 돌려주는 패치를 src 에 적용하면 두 단계를
 * 차례로 적용한 것과 바이트까지 같다. 두 단계 모두에서 살아남은 원본 바이트는 패치에 들지 않는다(바꾸지 않은 바이트는 다시 적지 않는다).
 * 방법: 살아남은 원본 구간들(원본 자리·결과 자리가 모두 늘어나는 차례)을 구하고, 이웃한 두 구간 사이의 원본 틈을 결과 틈의 바이트로 바꾼다.
 * 그래서 첫 패치가 넣은 바이트에 닿은 둘째 패치(안·걸침·감쌈)와, 그 경계에 오는 끼워 넣기, 같은 원본 자리의 두 단계 끼워 넣기는 모두
 * 그 첫 패치와 한 패치로 합쳐진다(차례가 바뀔 수 없다). 결과 패치끼리는 사이에 원본 바이트가 하나 이상 남는다(겹치지도 맞닿지도 않는다).
 * 계획의 규칙 1 은 경계의 끼워 넣기를 원본 쪽 따로 패치로 두지만, 합쳐도 결과 바이트는 같고 원본 바이트를 다시 적지 않는다 — 합치는 쪽이
 * 차례의 모호함을 남기지 않는다. 둘째 패치가 겹치거나 범위 밖이면 RangeError(applyPatches 와 같다)
 */
export function composePatches(src: Uint8Array, first: readonly Patch[], second: readonly Patch[]): Patch[] {
  const mid = applyPatches(src, first);
  const result = applyPatches(mid, second);
  const sorted = ordered(second);
  const kept = keptByBoth(keptByFirst(src.length, first), sorted);
  const out: Patch[] = [];
  let srcAt = 0, outAt = 0, j = 0, delta = 0;
  const gap = (srcTo: number, outTo: number): void => {
    if (srcTo > srcAt || outTo > outAt) out.push({ start: srcAt, end: srcTo, bytes: result.slice(outAt, outTo) });
  };
  for (const k of kept) {
    // 결과 자리: 중간 자리 + (그 자리에서 또는 앞에서 끝난 둘째 패치의 길이 변화 — 그 자리의 끼워 넣기는 앞에 온다)
    while (j < sorted.length && sorted[j]!.end <= k.mid) {
      delta += sorted[j]!.bytes.length - (sorted[j]!.end - sorted[j]!.start);
      j++;
    }
    gap(k.src, k.mid + delta);
    srcAt = k.src + k.len;
    outAt = k.mid + delta + k.len;
  }
  gap(src.length, result.length);
  return out;
}
