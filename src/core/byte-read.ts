// 바이트에서 큰 끝(big-endian) 수·ASCII 표지를 읽는 작은 도구와 PNG 서명(최종 검토 A.m6 — image-check.ts·jpeg-meta.ts·엔진 draw-images.ts
// 가 따로 두던 것을 한 곳에). 범위를 벗어나면 null(던지지 않는다). DOM 에 기대지 않아 엔진 워커도 그대로 쓴다.

/** b[at…] 가 ASCII 글 s 와 같은가 */
export const ascii = (b: Uint8Array, at: number, s: string): boolean => [...s].every((c, i) => b[at + i] === c.charCodeAt(0));
export const u16be = (b: Uint8Array, at: number): number | null => (at + 2 <= b.length ? (b[at]! << 8) | b[at + 1]! : null);
export const u32be = (b: Uint8Array, at: number): number | null =>
  at + 4 <= b.length ? ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0 : null;

/** PNG 파일 서명 8바이트 */
export const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
