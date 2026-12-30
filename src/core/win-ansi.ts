// 칸 값이 표준 14 글꼴의 WinAnsi(cp1252)로 다 쓰이는지(5단계 C D10). pdf-lib 는 못 쓰는 글자를 조용히 '?' 로 바꾸므로(설치본
// StandardFontEmbedder.ts 123–136) 그리기 전에 여기서 가른다. 표는 win-ansi.test.ts 가 pdf-lib 인코더와 같음을 고정한다 — 어긋나면 시험이 기준이다.
// 줄바꿈(\n·\r)은 여러 줄 칸이 줄로 나눠 그리므로 쓰임으로 본다.
const CP1252_EXTRA = new Set<number>([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d,
  0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
]);

function fits(cp: number): boolean {
  if (cp === 0x0a || cp === 0x0d) return true;
  if (cp >= 0x20 && cp <= 0x7e) return true;
  if (cp >= 0xa0 && cp <= 0xff) return true;
  return CP1252_EXTRA.has(cp);
}

/** 글 전체가 WinAnsi 로 쓰이면 참 */
export function fitsWinAnsi(text: string): boolean {
  for (const ch of text) if (!fits(ch.codePointAt(0)!)) return false;
  return true;
}
