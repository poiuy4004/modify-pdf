// 글리프 이름 → 글자(단순 폰트의 인코딩이 준 이름을 읽는다).
// 차례: (ZapfDingbats 면) ZAPF_UNICODE → GLYPH_UNICODE → `uni` + 대문자 16진 4자리 묶음(하나 이상) → `u` + 대문자 16진 4~6자리.
// PDF.js(6.5.438 getUnicodeForGlyph)는 uni 뒤 4자리 하나만 읽는다. 여기서는 Adobe 글리프 이름 규칙대로 4자리 묶음 여럿(합자 "uni00660069"
// → "fi")도 읽되, 대리 값(D800~DFFF)·범위 밖·소문자 16진은 글자가 아닌 것으로 본다. 모르면 null.
import { GLYPH_UNICODE, ZAPF_UNICODE } from "./font-tables.ts";

const isScalar = (cp: number): boolean => cp >= 0 && cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff);

export function glyphText(name: string, dingbats: boolean): string | null {
  if (name === "") return null;
  if (dingbats && Object.hasOwn(ZAPF_UNICODE, name)) return String.fromCodePoint(ZAPF_UNICODE[name]!);
  if (Object.hasOwn(GLYPH_UNICODE, name)) return String.fromCodePoint(GLYPH_UNICODE[name]!);
  const uni = /^uni((?:[0-9A-F]{4})+)$/.exec(name);
  if (uni !== null) {
    const cps = uni[1]!.match(/.{4}/g)!.map((h) => parseInt(h, 16));
    return cps.every(isScalar) ? String.fromCodePoint(...cps) : null;
  }
  const u = /^u([0-9A-F]{4,6})$/.exec(name);
  if (u !== null) {
    const cp = parseInt(u[1]!, 16);
    return isScalar(cp) ? String.fromCodePoint(cp) : null;
  }
  return null;
}
