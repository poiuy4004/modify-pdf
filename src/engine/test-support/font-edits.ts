// 시험 전용(4단계 C 과제 3·5): 보유 글꼴 바이트의 한두 자리만 고친 사본을 만든다 — 판정 워커의 살피기(judge/font-inspect.test.ts)와
// 엔진 등록소(engine/font-registry.test.ts)가 같은 거절 입력을 쓴다(G9).
import { readDirectory } from "../../core/sfnt-directory.ts";

/** OS/2 표의 fsType 두 바이트만 고친 사본 */
export function withFsType(src: Uint8Array, value: number): Uint8Array {
  const b = src.slice();
  const t = readDirectory(b, 0)!.tables.get("OS/2")!;
  new DataView(b.buffer).setUint16(t.offset + 8, value);
  return b;
}

/** ttcf 머리 + 같은 TrueType n 벌(표 오프셋을 새 위치로 고친다) */
export function collectionOf(src: Uint8Array, n = 2): Uint8Array {
  const head = 12 + n * 4;
  const pad = (x: number): number => (x + 3) & ~3;
  const bases = Array.from({ length: n }, (_, i) => head + i * pad(src.length));
  const out = new Uint8Array(bases.at(-1)! + src.length);
  const v = new DataView(out.buffer);
  out.set([0x74, 0x74, 0x63, 0x66]);
  v.setUint32(4, 0x00010000);
  v.setUint32(8, n);
  bases.forEach((base, i) => v.setUint32(12 + i * 4, base));
  for (const base of bases) {
    out.set(src, base);
    const count = v.getUint16(base + 4);
    for (let i = 0; i < count; i++) {
      const r = base + 12 + i * 16 + 8;
      v.setUint32(r, v.getUint32(r) + base);
    }
  }
  return out;
}

/** 단일 글꼴 표 디렉터리의 index 번째 기록 꼬리표를 바꾼다(제자리) */
export function setTag(b: Uint8Array, index: number, tag: string): void {
  for (let i = 0; i < 4; i++) b[12 + index * 16 + i] = tag.charCodeAt(i);
}

/** 단일 글꼴 표 디렉터리에서 꼬리표의 기록 번호 */
export const tagIndex = (b: Uint8Array, tag: string): number => {
  const n = new DataView(b.buffer, b.byteOffset).getUint16(4);
  for (let i = 0; i < n; i++) if (String.fromCharCode(...b.subarray(12 + i * 16, 16 + i * 16)) === tag) return i;
  throw new Error(tag);
};

/** cmap 형식 12·13 부분 표: 그룹마다 [시작 코드, 끝 코드, 글리프 번호] */
export function groupSubtable(format: 12 | 13, groups: readonly (readonly [number, number, number])[]): Uint8Array {
  const b = new Uint8Array(16 + groups.length * 12);
  const v = new DataView(b.buffer);
  v.setUint16(0, format);
  v.setUint32(4, b.length);
  v.setUint32(12, groups.length);
  groups.forEach(([s, e, g], i) => {
    v.setUint32(16 + i * 12, s);
    v.setUint32(20 + i * 12, e);
    v.setUint32(24 + i * 12, g);
  });
  return b;
}

/** cmap 표: 부분 표 기록마다 [플랫폼, 인코딩, 부분 표 번호] — 같은 번호면 같은 자리를 가리킨다 */
export function cmapTable(subtables: readonly Uint8Array[], records: readonly (readonly [number, number, number])[]): Uint8Array {
  const head = 4 + records.length * 8;
  const offsets: number[] = [];
  let at = head;
  for (const s of subtables) (offsets.push(at), (at += s.length));
  const b = new Uint8Array(at);
  const v = new DataView(b.buffer);
  v.setUint16(2, records.length);
  records.forEach(([p, e, i], k) => {
    v.setUint16(4 + k * 8, p);
    v.setUint16(6 + k * 8, e);
    v.setUint32(8 + k * 8, offsets[i]!);
  });
  subtables.forEach((s, i) => b.set(s, offsets[i]!));
  return b;
}

/** 단일 글꼴의 cmap 표를 바꾼 사본: 새 표를 파일 끝(4바이트 정렬)에 붙이고 cmap 기록의 자리·길이를 고친다 */
export function withCmap(src: Uint8Array, cmap: Uint8Array): Uint8Array {
  const at = (src.length + 3) & ~3;
  const b = new Uint8Array(at + cmap.length);
  b.set(src);
  b.set(cmap, at);
  const r = 12 + tagIndex(b, "cmap") * 16;
  const v = new DataView(b.buffer);
  v.setUint32(r + 8, at);
  v.setUint32(r + 12, cmap.length);
  return b;
}
