// cmap 표가 펼치는 코드 수의 위 한계(4단계 C D5·Global Constraints 18). fontkit 의 characterSet(CmapProcessor.getCharacterSet)은
// 고른 부분 표의 구간을 모두 배열로 펼친다 — 형식 4 는 구간마다 range(start, end + 1), 형식 12·13 은 그룹마다, 형식 6·10 은 글자 수만큼.
// 믿을 수 없는 파일은 겹친 구간·큰 글자 수로 이 배열을 수십억 개로 키울 수 있고, 엔진 워커는 끝낼 수 없다. 그래서 fontkit 을 부르기 전에
// 모든 부분 표(같은 자리는 한 번)의 펼친 수 합을 여기서 바이트 길이로 막으며 센다 — fontkit 이 어느 부분 표를 고르든 그 합보다 크지 않다.
// 구간·그룹은 뒤집혀(끝 < 시작) 펼친 글자가 없어도 하나로 센다 — fontkit 은 그룹 표를 통째로 풀어(groups.toArray) 그 수만큼 일하므로, 파일 크기만큼
// 놓은 빈 그룹(64MB/12 ≈ 560만 개)도 상한에 걸려야 한다(과제 5 수정 1 — 검토 C2).
// 한계: 이 셈 안이라도 fontkit getCharacterSet 의 res.push(...range(…)) 는 한 구간이 아주 크면(약 10만 자 이상 — V8 인자 수 한계) RangeError 를
// 던지고, fontkitCall 이 그것을 font-unavailable("읽지 못함")로 바꾼다. 안전 쪽으로 닫히지만 그런 정상 글꼴의 거절 까닭은 "읽지 못함"으로 나온다.
import type { SfntDirectory } from "./sfnt-directory.ts";

const SUBTABLE_RECORD = 8;

/** 부분 표 하나가 펼치는 코드 수. 바이트 밖을 읽어야 하면 null. fontkit 이 펼치지 않는 형식(2·8·14 등)은 0 */
function subtableCount(v: DataView, at: number, end: number): number | null {
  if (at + 2 > end) return null;
  const format = v.getUint16(at);
  if (format === 0) return 256;
  if (format === 4) {
    if (at + 14 > end) return null;
    const seg = v.getUint16(at + 6) >> 1;
    const ends = at + 14, starts = ends + seg * 2 + 2;
    if (starts + seg * 2 > end) return null;
    let n = 0;
    for (let i = 0; i < seg; i++) n += Math.max(1, v.getUint16(ends + i * 2) - v.getUint16(starts + i * 2) + 1);
    return n;
  }
  if (format === 6) return at + 10 > end ? null : v.getUint16(at + 8);
  if (format === 10) return at + 20 > end ? null : v.getUint32(at + 16);
  if (format === 12 || format === 13) {
    if (at + 16 > end) return null;
    const groups = v.getUint32(at + 12);
    if (at + 16 + groups * 12 > end) return null;
    let n = 0;
    for (let i = 0; i < groups; i++) {
      const g = at + 16 + i * 12;
      n += Math.max(1, v.getUint32(g + 4) - v.getUint32(g) + 1);
    }
    return n;
  }
  return 0;
}

/** 이 얼굴의 cmap 이 펼칠 수 있는 코드 수의 합(부분 표 모두). cmap 이 없거나 바이트 밖을 가리키면 null */
export function cmapCodeCount(b: Uint8Array, dir: SfntDirectory): number | null {
  const t = dir.tables.get("cmap");
  if (t === undefined || t.length < 4 || t.offset + t.length > b.length) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const end = t.offset + t.length;
  const count = v.getUint16(t.offset + 2);
  if (t.offset + 4 + count * SUBTABLE_RECORD > end) return null;
  const seen = new Set<number>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    const at = t.offset + v.getUint32(t.offset + 4 + i * SUBTABLE_RECORD + 4);
    if (seen.has(at)) continue;
    seen.add(at);
    const n = subtableCount(v, at, end);
    if (n === null) return null;
    total += n;
  }
  return total;
}
