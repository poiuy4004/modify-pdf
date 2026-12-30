// src/engine/font-tables.ts(생성물)를 만든다: 표준 인코딩 여섯과 글리프 이름 → 유니코드 표(일반·ZapfDingbats).
// 표를 손으로 옮기면 틀리므로 설치본 pdfjs-dist 의 build/pdf.worker.mjs 원문에서 글자열로 읽어 뽑는다(실행하지 않는다).
// 뽑는 자리(pdfjs-dist 6.5.438 에서 확인):
//   - `const WinAnsiEncoding = [ ... ];` 같은 한 줄 배열 여섯(src/core/encodings.js 가 번들된 것)
//   - `const getGlyphsUnicode = getLookupTableFactory(function (t) {` 부터 `});` 까지의 `t.이름 = 0x....;` 줄들
//     (src/core/glyphlist.js), `getDingbatsGlyphsUnicode` 도 같은 꼴
// 원문의 꼴이 바뀌면(PDF.js 를 올렸을 때) 조용히 빈 표를 만들지 않고 던진다. scripts/gen-font-tables.test.mjs 가
// "커밋된 표 = 지금 설치본에서 만든 표"를 지킨다.
// 사용: node scripts/gen-font-tables.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const PDFJS = join(ROOT, "node_modules", "pdfjs-dist");
const TARGET = join(ROOT, "src", "engine", "font-tables.ts");

/** EncodingName 의 차례(생성물의 타입·객체가 이 차례를 따른다) */
export const ENCODING_NAMES = ["StandardEncoding", "WinAnsiEncoding", "MacRomanEncoding", "MacExpertEncoding", "SymbolSetEncoding", "ZapfDingbatsEncoding"];

function readEncoding(src, name) {
  const m = src.match(new RegExp(`\\nconst ${name} = (\\[[^\\n]*\\]);\\n`));
  if (!m) throw new Error(`pdf.worker.mjs 에서 ${name} 배열을 찾지 못했습니다`);
  const table = JSON.parse(m[1]);
  if (!Array.isArray(table) || table.length !== 256 || !table.every((g) => typeof g === "string")) {
    throw new Error(`${name} 가 글자열 256칸 배열이 아닙니다`);
  }
  return table;
}

const ENTRY = /^\s*t(?:\.([A-Za-z_$][\w$]*)|\["([^"\\]+)"\]) = 0x([0-9a-fA-F]+);$/;

/** getLookupTableFactory(function (t) { ... }) 의 몸을 읽는다. 몸의 줄이 하나라도 꼴에 맞지 않으면 던진다 */
function readGlyphTable(src, factory) {
  const head = `\nconst ${factory} = getLookupTableFactory(function (t) {\n`;
  const start = src.indexOf(head);
  if (start < 0 || src.indexOf(head, start + 1) >= 0) throw new Error(`pdf.worker.mjs 에서 ${factory} 를 하나만 찾지 못했습니다`);
  const end = src.indexOf("\n});", start + head.length);
  if (end < 0) throw new Error(`${factory} 의 끝을 찾지 못했습니다`);
  const map = new Map();
  for (const line of src.slice(start + head.length, end).split("\n")) {
    const m = line.match(ENTRY);
    if (!m) throw new Error(`${factory} 안에 모르는 꼴의 줄이 있습니다: ${line.slice(0, 80)}`);
    const value = parseInt(m[3], 16);
    if (value > 0x10ffff) throw new Error(`${factory} 의 값이 유니코드 범위 밖입니다: ${line}`);
    map.set(m[1] ?? m[2], value); // 같은 이름이 다시 나오면 뒤 값(PDF.js 가 실행했을 때와 같다)
  }
  if (map.size < 100) throw new Error(`${factory} 항목이 너무 적습니다: ${map.size}`);
  return map;
}

const hex = (n) => `0x${n.toString(16).padStart(4, "0")}`;

/** 이름 → 값 표를 한 줄에 여러 항목씩 적는다 */
function objectLiteral(map) {
  const items = [...map].map(([k, v]) => `${JSON.stringify(k)}: ${hex(v)}`);
  const lines = [];
  for (let i = 0; i < items.length; i += 8) lines.push(`  ${items.slice(i, i + 8).join(", ")},`);
  return `{\n${lines.join("\n")}\n}`;
}

function arrayLiteral(table) {
  const lines = [];
  for (let i = 0; i < 256; i += 16) lines.push(`    ${table.slice(i, i + 16).map((g) => JSON.stringify(g)).join(", ")},`);
  return `[\n${lines.join("\n")}\n  ]`;
}

/** 설치본의 판과 pdf.worker.mjs 원문 */
export function installedPdfjs() {
  return {
    version: JSON.parse(readFileSync(join(PDFJS, "package.json"), "utf8")).version,
    source: readFileSync(join(PDFJS, "build", "pdf.worker.mjs"), "utf8"),
  };
}

/** 설치본(또는 시험이 준 원문)에서 만든 font-tables.ts 의 내용 */
export function generateFontTables({ version, source: src } = installedPdfjs()) {
  const encodings = ENCODING_NAMES.map((name) => [name, readEncoding(src, name)]);
  const glyphs = readGlyphTable(src, "getGlyphsUnicode");
  const dingbats = readGlyphTable(src, "getDingbatsGlyphsUnicode");
  return [
    `// 생성물 — \`node scripts/gen-font-tables.mjs\` 로 다시 만든다, 출처 pdfjs-dist ${version}`,
    "// (build/pdf.worker.mjs 의 src/core/encodings.js·glyphlist.js 부분. Copyright Mozilla Foundation, Apache License 2.0)",
    "// 손으로 고치지 않는다. scripts/gen-font-tables.test.mjs 가 설치본에서 다시 만든 것과 같은지 본다.",
    "// 조회는 Object.hasOwn 으로 한다(글리프 이름은 문서가 준 값이다 — \"constructor\" 같은 이름이 원형 속성에 닿지 않게).",
    "",
    `export type EncodingName = ${ENCODING_NAMES.map((n) => JSON.stringify(n)).join(" | ")};`,
    "",
    "/** 표준 인코딩: 코드(0~255) → 글리프 이름. 빈 자리는 \"\" */",
    "export const ENCODINGS: Readonly<Record<EncodingName, readonly string[]>> = {",
    ...encodings.map(([name, table]) => `  ${name}: ${arrayLiteral(table)},`),
    "};",
    "",
    "/** 글리프 이름 → 유니코드 코드 포인트(Adobe 글리프 목록, PDF.js 판) */",
    `export const GLYPH_UNICODE: Readonly<Record<string, number>> = ${objectLiteral(glyphs)};`,
    "",
    "/** ZapfDingbats 의 글리프 이름 → 유니코드 코드 포인트 */",
    `export const ZAPF_UNICODE: Readonly<Record<string, number>> = ${objectLiteral(dingbats)};`,
    "",
  ].join("\n");
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  writeFileSync(TARGET, generateFontTables());
  console.log("src/engine/font-tables.ts 를 다시 만들었습니다");
}
