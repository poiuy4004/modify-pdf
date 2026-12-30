// 보유 글꼴 다섯이 덮는 범위 — docs/fonts.md "덮는 범위" 절의 근거(과제 1 수정 1회차, 검토 I2).
// 세는 법: 글꼴마다 fontkit(spike/node_modules/@cantoo/fontkit)으로 열어, 범위 안의 배정된 코드 포인트(일반 범주 Cn 이 아닌 것)마다
// hasGlyphForCodePoint 를 부른다(cmap 에 그 글자가 있는가 — 글리프 모양이 비었는지는 보지 않는다).
// KS X 1001 은 EUC-KR 두 바이트(0xA1–0xFE × 0xA1–0xFE)를 TextDecoder("euc-kr") 로 풀어 U+FFFD(배정 안 됨)를 뺀 글자로 센다:
//   한글 = 행 0xB0–0xC8(2,350자), 한자 = 행 0xCA–0xFD(4,888자), 기호 = 행 0xA1–0xAF 에서 나온 글자 전부(986자 — 호환 자모·가나·
//   그리스·키릴·로마 숫자·괘선·단위가 함께 들어 있다). 사용자 정의 행 0xC9·0xFE 는 WHATWG euc-kr 이 사용자 영역(PUA)으로 풀어 뺀다.
// 사용(spike/ 에서): node exp3/g-coverage.mjs   → 표준 출력 표 + spike/out/exp3/g/coverage.json
import { createRequire } from "node:module";
import { join } from "node:path";
import { ROOT, SPIKE, outDir, writeJson } from "./lib/tools.mjs";

const fontkit = createRequire(join(SPIKE, "package.json"))("@cantoo/fontkit");

const FONTS = [
  ["sans-400", "noto-sans-kr-400.69975a0a.otf"],
  ["sans-700", "noto-sans-kr-700.5a6ceb28.otf"],
  ["serif-400", "noto-serif-kr-400.5ea012e1.otf"],
  ["serif-700", "noto-serif-kr-700.26340860.otf"],
  ["pen-400", "nanum-pen-script-400.6f0d1ab2.ttf"],
];

const ASSIGNED = /\P{Cn}/u;
const chars = (from, to) => {
  const out = [];
  for (let cp = from; cp <= to; cp++) if (ASSIGNED.test(String.fromCodePoint(cp))) out.push(String.fromCodePoint(cp));
  return out;
};

/** KS X 1001 행(0xA1 기준 바이트) 하나의 글자들 */
function ksRow(hi) {
  const bytes = [];
  for (let lo = 0xa1; lo <= 0xfe; lo++) bytes.push(hi, lo);
  return [...new TextDecoder("euc-kr").decode(new Uint8Array(bytes))].filter((c) => c !== "�");
}
const ksRows = (from, to) => { const out = []; for (let hi = from; hi <= to; hi++) out.push(...ksRow(hi)); return out; };

const COMMON = [..."✔✓✗✘☐☑☒€–—…·•※→←↑↓↔⇒○●◎□■△▲▽▼◇◆☆★♥♡©®™°±×÷≤≥≠≒∼～₩¥£¢§¶†‡‰№℃℉㎡㎏㎞①②⑩⑳㈜㉠「」『』《》〈〉【】〔〕‘’“”′″"];
const EMOJI = [..."😀👍❤✅❌⭐🙂🎉🔥💡📌✨"].filter((c) => c !== "\uFE0F");

const SETS = [
  ["KS X 1001 한글", ksRows(0xb0, 0xc8)],
  ["현대 한글 음절(U+AC00–D7A3)", chars(0xac00, 0xd7a3)],
  ["한글 호환 자모(U+3130–318F)", chars(0x3130, 0x318f)],
  ["한글 자모(U+1100–11FF)", chars(0x1100, 0x11ff)],
  ["기본 라틴(U+0020–007E)", chars(0x20, 0x7e)],
  ["라틴-1 보충(U+00A0–00FF)", chars(0xa0, 0xff)],
  ["라틴 확장-A(U+0100–017F)", chars(0x100, 0x17f)],
  ["그리스(U+0370–03FF)", chars(0x370, 0x3ff)],
  ["키릴(U+0400–04FF)", chars(0x400, 0x4ff)],
  ["KS X 1001 기호(행 0xA1–0xAF)", ksRows(0xa1, 0xaf)],
  ["KS X 1001 한자", ksRows(0xca, 0xfd)],
  ["CJK 통합 한자(U+4E00–9FFF)", chars(0x4e00, 0x9fff)],
  ["히라가나(U+3040–309F)", chars(0x3040, 0x309f)],
  ["가타카나(U+30A0–30FF)", chars(0x30a0, 0x30ff)],
  ["흔한 기호(손으로 고른 목록)", COMMON],
  ["그림 글자(손으로 고른 목록)", EMOJI],
  ["이모티콘 블록(U+1F600–1F64F)", chars(0x1f600, 0x1f64f)],
];

const hex = (c) => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`;
const MAX_LIST = 600;

const result = [];
for (const [key, file] of FONTS) {
  const font = fontkit.openSync(join(ROOT, "public/fonts", file));
  const sets = SETS.map(([name, list]) => {
    const missing = list.filter((c) => !font.hasGlyphForCodePoint(c.codePointAt(0)));
    return { name, total: list.length, have: list.length - missing.length, missingCount: missing.length, missing: missing.slice(0, MAX_LIST).join(""), missingHex: missing.slice(0, MAX_LIST).map(hex) };
  });
  result.push({ key, file, postscriptName: font.postscriptName, numGlyphs: font.numGlyphs, cmapCount: font.characterSet.length, sets });
}

for (const s of SETS) {
  const row = result.map((r) => { const x = r.sets.find((y) => y.name === s[0]); return `${x.have}/${x.total}`; });
  console.log(`${s[0]}: ${result.map((r, i) => `${r.key} ${row[i]}`).join("  ")}`);
}
console.log("\n없는 글자(앞 600자 — CJK 통합 한자처럼 많은 것은 생략):");
for (const r of result) {
  console.log(`[${r.key}] 글리프 ${r.numGlyphs}, cmap 글자 ${r.cmapCount}`);
  for (const x of r.sets) if (x.missingCount > 0 && x.missingCount < x.total && x.missingCount <= 300) console.log(`  ${x.name} 없음 ${x.missingCount}: ${x.missing}`);
}
writeJson(join(outDir("g"), "coverage.json"), result);
