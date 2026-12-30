// pdfjs-dist 설치본에 들어 있는 자료(표준 인코딩 표·글리프 이름 표·미리 정의된 CMap)를 읽는다.
// 표를 기억으로 옮겨 적지 않으려고, 설치된 pdf.worker.mjs 의 원문에서 그대로 꺼낸다(실행하지 않고 글자열로 읽음).
// 꺼낸 위치: legacy/build/pdf.worker.mjs 의 `const WinAnsiEncoding = [...]` 등과
// `const getGlyphsUnicode = getLookupTableFactory(function (t) { t.A = 0x0041; ... });`.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const PDFJS_DIR = new URL('../node_modules/pdfjs-dist/', import.meta.url).pathname;
const WORKER = join(PDFJS_DIR, 'legacy/build/pdf.worker.mjs');
const ENCODING_NAMES = ['WinAnsiEncoding', 'StandardEncoding', 'MacRomanEncoding', 'SymbolSetEncoding', 'ZapfDingbatsEncoding', 'MacExpertEncoding'];

let cache = null;
function load() {
  if (cache) return cache;
  const src = readFileSync(WORKER, 'utf8');
  const encodings = {};
  for (const name of ENCODING_NAMES) {
    const m = src.match(new RegExp(`\\nconst ${name} = (\\[[^\\n]*\\]);\\n`));
    if (!m) throw new Error(`pdfjs 에서 ${name} 표를 찾지 못함`);
    encodings[name] = JSON.parse(m[1]);
    if (encodings[name].length !== 256) throw new Error(`${name} 표 길이가 256 이 아님`);
  }
  const table = (factory) => {
    const start = src.indexOf(`\nconst ${factory} = getLookupTableFactory(function (t) {`);
    if (start < 0) throw new Error(`pdfjs 에서 ${factory} 를 찾지 못함`);
    const end = src.indexOf('\n});', start);
    const map = new Map();
    for (const m of src.slice(start, end).matchAll(/\n\s*t(?:\.([A-Za-z_$][\w$]*)|\["([^"]+)"\]) = 0x([0-9a-fA-F]+);/g)) {
      map.set(m[1] ?? m[2], parseInt(m[3], 16));
    }
    if (map.size < 100) throw new Error(`${factory} 항목이 너무 적음: ${map.size}`);
    return map;
  };
  cache = { encodings, glyphs: table('getGlyphsUnicode'), dingbats: table('getDingbatsGlyphsUnicode') };
  return cache;
}

export const getEncoding = (name) => load().encodings[name] ?? null;

// 글리프 이름 → 유니코드 글자. pdfjs getUnicodeForGlyph 와 같은 규칙(표, uniXXXX, uXXXX~uXXXXXX). 모르면 null.
export function unicodeForGlyphName(name, { dingbats = false } = {}) {
  if (!name) return null;
  const { glyphs, dingbats: dt } = load();
  const v = (dingbats ? dt.get(name) : undefined) ?? glyphs.get(name);
  if (v !== undefined) return String.fromCodePoint(v);
  if (name[0] === 'u') {
    let hex = null;
    if (name.length === 7 && name.startsWith('uni')) hex = name.slice(3);
    else if (name.length >= 5 && name.length <= 7) hex = name.slice(1);
    if (hex && /^[0-9A-F]+$/.test(hex)) {
      const cp = parseInt(hex, 16);
      if (cp <= 0x10ffff) return String.fromCodePoint(cp);
    }
  }
  return null;
}

export const predefinedCMapPath = (name) => {
  const p = join(PDFJS_DIR, 'cmaps', `${name}.bcmap`);
  return /^[\w.-]+$/.test(name) && existsSync(p) ? p : null;
};
