// TrueType 프로그램의 cmap (3,1) 표 — 단순 TrueType 의 글리프 번호(4단계 B 과제 12b 수정 1). fontkit 의 cmap 고르기((3,10) 을 먼저 고른다)를
// 쓰지 않고, 설치본 PDF.js 6.5.438(pdf.worker.mjs)과 같은 규칙으로 바이트를 직접 읽는다.
//  - 표 디렉터리(readTables·readTableEntry, 31913~): 길이 0 이 아닌 'cmap' 기록 가운데 마지막 것. 자리는 파일 처음부터 센다.
//  - readCmapTable(32047~): 이 모듈을 쓰는 갈래(기호 아님 + hasEncoding — line-font-truetype.ts)에서는 처음 만난 (3,1) 기록에서 멈춘다
//    (canBreak). 그 앞의 (0,x)·(1,0) 은 후보였다가 (3,1) 로 바뀐다.
//  - 하위 표: 형식 0(256바이트, 번호 0 은 대응 없음), 4(구간 — 0xFFFF 는 건너뜀, idRangeOffset 이 0 이면 코드, 아니면 offsets 표, 늘 + idDelta
//    & 0xFFFF), 6(firstCode·entryCount). 그 밖의 형식(2·12 등)은 모름.
//  - 같은 코드가 여러 번 나오면 처음 것(finalMappings 의 seenCharCodes). 형식 4 는 구간 차례대로 펼치므로 "코드를 담은 첫 구간"이 처음 것이다.
//    조회(4단계 B 최종 검토 I2): 빈 구간(끝 < 시작)은 아무 코드도 담지 않아 뺀다. 남은 구간이 서로 겹치지 않으면 코드를 담은 구간은 하나뿐이라
//    시작 순으로 늘어놓고 이분 탐색한다(차례와 상관없이 같은 답). 겹치면 원래 차례로 훑어 첫 구간을 찾되, 코드마다 메모하고 표 하나의 훑기
//    예산(CMAP31_SCAN_LIMIT)을 넘으면 그 뒤의 코드는 모름.
// 신뢰하지 않는 입력이다: 읽을 자리가 파일 밖이면(PDF.js 는 −1 을 읽어 엉뚱한 번호를 낸다) 표 전체를 모름으로 둔다.

import { CMAP31_SCAN_LIMIT } from "./line-font-limits.ts";

/** 유니코드(코드 포인트) → 글리프 번호. 대응이 없으면 null */
export type Cmap31 = (u: number) => number | null;

const MAX_TABLES = 4096;

/** 시험이 조회 비용을 보는 계수기: 조회가 들여다본 구간 수 */
export interface Cmap31Tally { visits: number }

/** 파일의 cmap (3,1) 표. 표가 없거나 읽을 수 없거나 지원하지 않는 형식이면 null */
export function readCmap31(bytes: Uint8Array, tally: Cmap31Tally = { visits: 0 }): Cmap31 | null {
  const n = bytes.length;
  const u16 = (p: number): number | null => (p >= 0 && p + 2 <= n ? (bytes[p]! << 8) | bytes[p + 1]! : null);
  const u32 = (p: number): number | null => (p >= 0 && p + 4 <= n ? ((bytes[p]! << 24) | (bytes[p + 1]! << 16) | (bytes[p + 2]! << 8) | bytes[p + 3]!) >>> 0 : null);
  const numTables = u16(4);
  if (numTables === null || numTables > MAX_TABLES) return null;
  let cmap: number | null = null;
  for (let i = 0; i < numTables; i++) {
    const o = 12 + 16 * i;
    if (o + 16 > n) return null;
    const tag = String.fromCharCode(bytes[o]!, bytes[o + 1]!, bytes[o + 2]!, bytes[o + 3]!);
    if (tag === "cmap" && u32(o + 12) !== 0) cmap = u32(o + 8);
  }
  if (cmap === null) return null;
  const count = u16(cmap + 2);
  if (count === null || count > MAX_TABLES) return null;
  let sub: number | null = null;
  for (let i = 0; i < count; i++) {
    const r = cmap + 4 + 8 * i;
    const pid = u16(r), eid = u16(r + 2), off = u32(r + 4);
    if (pid === null || eid === null || off === null) return null;
    if (pid === 3 && eid === 1) {
      sub = cmap + off;
      break;
    }
  }
  if (sub === null) return null;
  const format = u16(sub);
  if (format === 0) return format0(bytes, sub);
  if (format === 4) return format4(u16, sub, tally);
  if (format === 6) return format6(u16, sub);
  return null;
}

function format0(bytes: Uint8Array, sub: number): Cmap31 | null {
  const at = sub + 6;
  if (at + 256 > bytes.length) return null;
  return (u) => (Number.isInteger(u) && u >= 0 && u < 256 && bytes[at + u]! !== 0 ? bytes[at + u]! : null);
}

function format6(u16: (p: number) => number | null, sub: number): Cmap31 | null {
  const first = u16(sub + 6), count = u16(sub + 8);
  if (first === null || count === null || (count > 0 && u16(sub + 10 + 2 * count - 2) === null)) return null;
  return (u) => (Number.isInteger(u) && u >= first && u < first + count ? u16(sub + 10 + 2 * (u - first)) : null);
}

interface Segment { readonly start: number; readonly end: number; readonly delta: number; readonly index: number }

function format4(u16: (p: number) => number | null, sub: number, tally: Cmap31Tally): Cmap31 | null {
  const segX2 = u16(sub + 6);
  if (segX2 === null) return null;
  const segCount = segX2 >> 1;
  const ends = sub + 14, starts = ends + 2 * segCount + 2, deltas = starts + 2 * segCount, ranges = deltas + 2 * segCount, offsetsAt = ranges + 2 * segCount;
  const segs: Segment[] = [];
  let offsetsCount = 0;
  for (let i = 0; i < segCount; i++) {
    const end = u16(ends + 2 * i), start = u16(starts + 2 * i), delta = u16(deltas + 2 * i), range = u16(ranges + 2 * i);
    if (end === null || start === null || delta === null || range === null) return null;
    // PDF.js: rangeOffset 0 이면 offsetIndex −1, 아니면 (rangeOffset >> 1) − (segCount − segIndex) — 음수일 수도 있다(그때도 "< 0" 갈래)
    const index = range === 0 ? -1 : (range >> 1) - (segCount - i);
    if (range !== 0) offsetsCount = Math.max(offsetsCount, index + end - start + 1);
    if (start <= end) segs.push({ start, end, delta, index }); // 빈 구간은 어떤 코드도 담지 않는다
  }
  if (offsetsCount > 0 && u16(offsetsAt + 2 * (offsetsCount - 1)) === null) return null;
  // index ≥ 0 이면 자리 index + (u − start) 는 0 ~ offsetsCount − 1 안이다(offsetsCount 의 정의) — 그 끝까지 파일 안인 것을 위에서 보았다
  const glyph = (s: Segment, u: number): number => ((s.index < 0 ? u : u16(offsetsAt + 2 * (s.index + u - s.start))!) + s.delta) & 0xffff;
  const sorted = [...segs].sort((a, b) => a.start - b.start);
  const disjoint = sorted.every((s, i) => i === 0 || sorted[i - 1]!.end < s.start);
  return disjoint ? bisect(sorted, glyph, tally) : firstMatch(segs, glyph, tally);
}

const valid = (u: number): boolean => Number.isInteger(u) && u >= 0 && u !== 0xffff;

/** 겹치지 않는 구간(시작 순): 이분 탐색 — 코드를 담은 구간은 하나뿐이라 원래 차례의 첫 구간과 같다 */
function bisect(sorted: readonly Segment[], glyph: (s: Segment, u: number) => number, tally: Cmap31Tally): Cmap31 {
  return (u) => {
    if (!valid(u)) return null;
    let lo = 0, hi = sorted.length - 1;
    while (lo <= hi) {
      tally.visits++;
      const mid = (lo + hi) >> 1, s = sorted[mid]!;
      if (u < s.start) hi = mid - 1;
      else if (u > s.end) lo = mid + 1;
      else return glyph(s, u);
    }
    return null;
  };
}

/** 겹치는 구간: 원래 차례로 훑어 첫 구간(PDF.js) — 코드마다 메모, 표 하나의 훑기 예산을 넘으면 모름 */
function firstMatch(segs: readonly Segment[], glyph: (s: Segment, u: number) => number, tally: Cmap31Tally): Cmap31 {
  const memo = new Map<number, number | null>();
  let spent = 0;
  return (u) => {
    if (!valid(u)) return null;
    const known = memo.get(u);
    if (known !== undefined) return known;
    let found: number | null = null;
    for (const s of segs) {
      if (spent >= CMAP31_SCAN_LIMIT) return null; // 예산이 바닥났다 — 모름(메모하지 않는다: 늘 모름이다)
      spent++;
      tally.visits++;
      if (u >= s.start && u <= s.end) {
        found = glyph(s, u);
        break;
      }
    }
    memo.set(u, found);
    return found;
  };
}
