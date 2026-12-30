// 시험 전용(5단계 C 과제 10): ToUnicode CMap 글에서 bfchar·bfrange 의 대상 유니코드(UTF-16BE 16진)를 글자로 바꿔 잇는다.
const RANGE_MAX = 0x10000; // 터무니없는 범위로 시험이 멈추지 않게

const utf16 = (hex: string): string => {
  const units: number[] = [];
  for (let i = 0; i + 4 <= hex.length; i += 4) units.push(parseInt(hex.slice(i, i + 4), 16));
  return String.fromCharCode(...units);
};

/** 16진 글의 마지막 단위를 k 만큼 올린 것 */
function bump(hex: string, k: number): string {
  const head = hex.slice(0, -4), last = parseInt(hex.slice(-4), 16) + k;
  return head + last.toString(16).padStart(4, "0");
}

export function cmapText(cmap: string): string {
  let out = "";
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1]!.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) out += utf16(m[2]!);
  }
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1]!.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f]+>|\[[^\]]*\])/g)) {
      const lo = parseInt(m[1]!, 16), hi = parseInt(m[2]!, 16), dst = m[3]!;
      if (dst.startsWith("[")) {
        for (const d of dst.matchAll(/<([0-9A-Fa-f]+)>/g)) out += utf16(d[1]!);
        continue;
      }
      const base = dst.slice(1, -1);
      for (let k = 0; k <= Math.min(hi - lo, RANGE_MAX); k++) out += utf16(bump(base, k));
    }
  }
  return out;
}
