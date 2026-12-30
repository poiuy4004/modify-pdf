// public/THIRD-PARTY-NOTICES.md 를 만든다(빌드 때 dist/ 로 그대로 복사되어 함께 배포된다).
// 내용은 설치본 node_modules 의 package.json(version·license)과 라이선스 파일을 읽어 만든다 — 손으로 옮겨 적지 않는다.
// npm test 의 third-party-notices.test.mjs 가 파일이 이 결과와 다르면 실패한다(의존성을 올리면 다시 만든다).
// 사용: node scripts/third-party-notices.mjs
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fontNoticeLines } from "./font-notices.mjs";

const ROOT = join(import.meta.dirname, "..");
const NM = join(ROOT, "node_modules");

/**
 * 배포 결과에 코드가 들어가는 라이브러리. where: 어느 번들에 들어가는가.
 * 엔진 워커의 pdf-lib 의존성은 pdf-lib 의 ES 모듈이 import 하는 것 전부다(쓰지 않는 부분은 번들러가 빼므로
 * 실제로 남는 것은 그 일부일 수 있다 — 넓게 적는다). vite 의 build.license 는 화면 번들만 dist/THIRD-PARTY-LICENSES.md 로
 * 적고 워커 번들은 적지 않아(2026-12-06 빌드로 확인) 이 파일이 둘 다 적는다.
 */
export const BUNDLED = [
  { name: "react", where: "화면 번들" },
  { name: "react-dom", where: "화면 번들" },
  { name: "scheduler", where: "화면 번들(react-dom 의존성)" },
  { name: "pdfjs-dist", where: "화면 번들, PDF.js 워커(assets/pdf.worker.min-*.mjs — 파일 머리에 고지 주석 있음), /pdfjs/ 자산" },
  { name: "@cantoo/pdf-lib", where: "엔진 워커(assets/worker-*.js)" },
  { name: "fflate", where: "엔진 워커(pdf-lib 의존성)" },
  { name: "tslib", where: "엔진 워커(pdf-lib 의존성)" },
  { name: "culori", where: "엔진 워커(pdf-lib 의존성)" },
  { name: "node-html-better-parser", where: "엔진 워커(pdf-lib 의존성)" },
  { name: "html-entities", where: "엔진 워커(pdf-lib 의존성)" },
  { name: "@cantoo/fontkit", where: "엔진 워커가 글꼴을 처음 쓸 때 받는 청크(assets/browser-module-*.js)" },
  { name: "restructure", where: "엔진 워커의 글꼴 청크(fontkit 의존성)" },
  { name: "brotli", where: "엔진 워커의 글꼴 청크(fontkit 의존성, 압축 풀기 부분만)" },
  { name: "dfa", where: "엔진 워커의 글꼴 청크(fontkit 의존성)" },
  { name: "base64-js", where: "엔진 워커의 글꼴 청크(brotli 의존성)" },
];

/** @cantoo/pdf-lib 이 품은 것(아래 EMBEDDED 의 앞쪽 — 50줄 넘는 데이터 상수를 나눔, 최종 검토 A.m7) */
const PDF_LIB_EMBEDDED = [
  {
    title: "UPNG.js (Photopea) — PNG 읽기·쓰기", inside: "@cantoo/pdf-lib (es/packages/upng, 엔진 워커)",
    texts: [{ kind: "file", path: "@cantoo/pdf-lib/src/packages/upng/LICENSE" }],
  },
  {
    title: "@pdf-lib/standard-fonts — PDF 표준 14 글꼴의 글자 폭 자료", inside: "@cantoo/pdf-lib (es/packages/standard-fonts, 엔진 워커)",
    texts: [{ kind: "file", path: "@cantoo/pdf-lib/src/packages/standard-fonts/LICENSE.md" }],
  },
  {
    title: "Adobe Core 14 AFM 글꼴 치수", inside: "@cantoo/pdf-lib (es/packages/standard-fonts 의 *.compressed.json, 엔진 워커)",
    texts: [
      { kind: "afmReadme", path: "@cantoo/pdf-lib/src/packages/standard-fonts/font_metrics/MustRead.html" },
      { kind: "afmNotices", dir: "@cantoo/pdf-lib/src/packages/standard-fonts/font_metrics" },
    ],
  },
  {
    title: "base64-arraybuffer (Niklas von Hertzen)", inside: "@cantoo/pdf-lib (es/utils/base64.js, es/packages/standard-fonts/utils.js, 엔진 워커)",
    texts: [{ kind: "comment", path: "@cantoo/pdf-lib/es/utils/base64.js", blocks: 1 }],
    gap: "패키지에는 저작권 줄과 \"MIT license\" 라는 이름만 있고 MIT 전문은 없다.",
  },
  {
    title: "pdf.js (Mozilla) · Xpdf (Glyph & Cog) 에서 옮긴 스트림·암호 코드", inside: "@cantoo/pdf-lib (es/core/streams/*, es/core/crypto.js, 엔진 워커)",
    texts: [
      { kind: "comment", path: "@cantoo/pdf-lib/es/core/streams/FlateStream.js", blocks: 2 },
      { kind: "comment", path: "@cantoo/pdf-lib/es/core/crypto.js", blocks: 1 },
    ],
  },
  {
    title: "pdfkit (Devon Govett) 에서 옮긴 SVG 경로 코드", inside: "@cantoo/pdf-lib (es/api/svgPath.js, 엔진 워커)",
    texts: [{ kind: "lineComments", path: "@cantoo/pdf-lib/es/api/svgPath.js" }],
    gap: "패키지에는 저작권 줄과 \"MIT LICENSE\" 라는 이름만 있고 MIT 전문은 없다.",
  },
];

/** 그 밖의 패키지(culori·brotli·fontkit·pdfjs-dist)가 품은 것 */
const OTHER_EMBEDDED = [
  {
    title: "Björn Ottosson 의 Okhsl·Okhsv 코드", inside: "culori (src/okhsl, src/okhsv, 엔진 워커)",
    texts: [{ kind: "comment", path: "culori/src/okhsl/helpers.js", blocks: 1 }],
  },
  {
    title: "Brotli 압축 풀기 (Google)", inside: "brotli (dec/*.js, 엔진 워커의 글꼴 청크 — fontkit 이 WOFF2 를 풀 때 쓴다)",
    texts: [{ kind: "comment", path: "brotli/dec/decode.js", blocks: 1 }],
    gap: "brotli(1.3.3)·dfa(1.2.0) 패키지에는 라이선스 파일이 없고 package.json 의 license 는 \"MIT\"(SPDX), README 에도 \"MIT\" 라는 이름만 있다(저작자 Devon Govett). 상류 저장소(package.json 의 repository: github.com/devongovett/brotli.js, github.com/devongovett/dfa)의 맨 위에도 LICENSE 파일이 없고 README 의 License 절은 \"MIT\" 한 단어다(2026-12-13 확인) — MIT 전문의 출처가 없다. 공개 전 확인할 일. Apache License 2.0 전문은 아래 pdfjs-dist 항목에 있다.",
  },
  {
    title: "unicode-properties · unicode-trie (Devon Govett) — 글자 속성 표", inside: "@cantoo/fontkit (dist 에 src/packages/unicode-properties·unicode-trie 를 품음, 엔진 워커의 글꼴 청크)",
    texts: [
      { kind: "file", path: "@cantoo/fontkit/src/packages/unicode-properties/LICENSE" },
      { kind: "file", path: "@cantoo/fontkit/src/packages/unicode-trie/LICENSE" },
    ],
    gap: "unicode-properties 의 속성 표(data.trie)는 유니코드 문자 데이터베이스에서 만든 것이다(generate.js 가 codepoints 패키지로 읽는다). 패키지에는 Unicode 라이선스 원문이 없다 — 공개 전 확인할 일.",
  },
  {
    title: "PDF.js 번들 머리 고지", inside: "pdfjs-dist (build/pdf.mjs, 화면 번들 — 번들하면서 빠짐)",
    texts: [{ kind: "comment", path: "pdfjs-dist/build/pdf.mjs", blocks: 1 }],
  },
];

/**
 * 위 패키지 안에 품은 제3자 코드·자료의 고지. 번들러가 원래 머리 주석을 지우므로(엔진 워커에 Photopea·Niklas 등 0건,
 * PDF.js 의 @licstart 도 빠짐) 설치본에 있는 고지 글을 그대로 옮긴다.
 *   file:    파일 전체 / comment: 파일 맨 앞 주석 블록들(n 개) / afmReadme: Adobe AFM ReadMe(HTML 태그 제거).
 *            MustRead.html 의 고지 문단은 끝까지 있다. 문단 뒤의 "Col" 은 흰 글자(<font color="white">)로 숨긴 찌꺼기라 뺀다.
 *   afmNotices: AFM 파일들의 Copyright·Notice 줄
 * gap: 설치본에서 원문을 다 찾지 못한 점(사람이 원 저장소에서 확인할 일).
 */
export const EMBEDDED = [...PDF_LIB_EMBEDDED, ...OTHER_EMBEDDED];

/** 파일 맨 앞의 블록 주석 n 개 */
function leadingComments(text, n) {
  const out = [];
  let rest = text;
  while (out.length < n) {
    const m = rest.match(/^\s*(?:import[^\n]*\n\s*)*(\/\*[\s\S]*?\*\/)/);
    if (!m) break;
    out.push(m[1]);
    rest = rest.slice(m.index + m[0].length);
  }
  if (out.length < n) throw new Error(`머리 주석이 ${n}개 없음`);
  return out.join("\n");
}

function embeddedText(t) {
  const read = (rel) => readFileSync(join(NM, rel), "utf8");
  if (t.kind === "file") return read(t.path).trim();
  if (t.kind === "comment") return leadingComments(read(t.path), t.blocks);
  if (t.kind === "lineComments") return read(t.path).split("\n").filter((l) => l.startsWith("//")).slice(0, 10).join("\n");
  if (t.kind === "afmReadme") {
    const html = readFileSync(join(NM, t.path), "latin1");
    return html.replace(/<font color="white">[^<]*<\/font>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/[ \t\r]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  }
  if (t.kind === "afmNotices") {
    const dir = join(NM, t.dir);
    const lines = new Set();
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".afm")).sort()) {
      for (const l of readFileSync(join(dir, f), "latin1").split("\n")) if (/^(Notice|Comment Copyright)/.test(l)) lines.add(l.trim());
    }
    return [...lines].join("\n");
  }
  throw new Error(`모르는 kind: ${t.kind}`);
}

/** 소스에서 저작권 표시 줄을 뽑는다("Copyright 2012 …", "Copyright (c) …"). MIT 본문의 "copyright notice" 등은 빠진다 */
export function copyrightLines(source) {
  const out = [];
  for (const m of source.matchAll(/Copyright\s+(?:\(c\)|©|\d)[^\n]*/g)) {
    out.push(m[0].replace(/\*\/\s*$/, "").replace(/\s+/g, " ").trim());
  }
  return out;
}

const PDFJS_ASSET_FOLDERS = ["cmaps", "standard_fonts", "wasm", "iccs"];
const isLicenseFile = (f) => /^(licen[cs]e|copying|notice|copyrightnotice)/i.test(f);

function packageInfo(name) {
  const dir = join(NM, name);
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const files = readdirSync(dir).filter(isLicenseFile).sort();
  return { ...pkg, files: files.map((f) => ({ file: f, text: readFileSync(join(dir, f), "utf8").trim() })) };
}

function assetLicenses() {
  const out = ["pdfjs/LICENSE — pdfjs-dist 의 LICENSE(Apache-2.0) 사본"];
  for (const folder of PDFJS_ASSET_FOLDERS) {
    for (const f of readdirSync(join(NM, "pdfjs-dist", folder)).filter((x) => x.startsWith("LICENSE")).sort()) out.push(`pdfjs/${folder}/${f}`);
  }
  return out;
}

const fence = (text) => ["````text", text, "````"].join("\n");

export function buildNotices() {
  const infos = BUNDLED.map((b) => ({ ...b, ...packageInfo(b.name) }));
  return [
    "# 제3자 고지 (Third-party notices)",
    "",
    "이 앱이 배포하는 제3자 코드·자산과 그 라이선스입니다. 이 파일은 `scripts/third-party-notices.mjs` 가 설치된 패키지에서 만듭니다.",
    "화면 번들의 라이선스는 빌드가 `THIRD-PARTY-LICENSES.md` 로도 따로 내보냅니다.",
    "",
    "## 라이브러리",
    "",
    "| 이름 | 버전 | 라이선스 | 들어가는 곳 |",
    "|---|---|---|---|",
    ...infos.map((i) => `| ${i.name} | ${i.version} | ${i.license} | ${i.where} |`),
    "",
    ...fontNoticeLines(),
    "## PDF.js 자산 (`/pdfjs/`)",
    "",
    "CMap·표준 글꼴·wasm 디코더·ICC 프로필을 pdfjs-dist 에서 그대로 복사해 같은 출처에서 제공합니다. 각 폴더의 라이선스 파일이 함께 배포됩니다:",
    "",
    ...assetLicenses().map((f) => { const [path, note] = f.split(" — "); return `- \`${path}\`${note ? ` — ${note}` : ""}`; }),
    "",
    "## 옮겨 쓴 코드",
    "",
    "- `src/viewer/text-selection.ts` — pdf.js `web/pdf_viewer.mjs` 의 TextLayerBuilder 일부를 옮겨 고침. Copyright Mozilla Foundation, Apache License 2.0.",
    "- `src/ui/TextLayer.css` — pdf.js `web/pdf_viewer.css` 의 `.textLayer` 규칙 일부를 옮겨 고침. Copyright Mozilla Foundation, Apache License 2.0.",
    "- `src/engine/font-tables.ts` — pdf.js `src/core/encodings.js`(표준 인코딩 표)·`src/core/glyphlist.js`(글리프 이름 → 유니코드 표)의 자료를 `scripts/gen-font-tables.mjs` 가 설치본 `build/pdf.worker.mjs` 에서 그대로 뽑은 생성물(엔진 워커). Copyright 2012 Mozilla Foundation, Apache License 2.0. 글리프 이름표는 Adobe 글리프 목록(AGL)에서 온 자료다.",
    "- `src/engine/line-bcmap.ts` — pdf.js `src/core/binary_cmap.js` 의 BinaryCMapStream·BinaryCMapReader 를 다시 짬(엔진 워커). Copyright 2012 Mozilla Foundation, Apache License 2.0.",
    "",
    "바꾼 점은 각 파일 머리 주석에 적었습니다. Apache License 2.0 전문은 아래 pdfjs-dist 항목에 있습니다.",
    "",
    "## 라이브러리 안에 품은 제3자 코드·자료",
    "",
    "위 라이브러리가 소스에 들여와 함께 번들되는 코드와 자료입니다. 번들 과정에서 원래 머리 주석이 빠지므로 설치본에 있는 고지 글을 그대로 옮깁니다.",
    "",
    ...EMBEDDED.flatMap((e) => [`### ${e.title}`, "", `들어 있는 곳: ${e.inside}`, "", ...(e.gap ? [`확인하지 못한 점: ${e.gap}`, ""] : []), ...e.texts.flatMap((t) => [fence(embeddedText(t)), ""])]),
    "## 라이선스 전문",
    "",
    ...infos.flatMap((i) => [`### ${i.name} ${i.version}`, "", ...i.files.flatMap((f) => [`\`${f.file}\``, "", fence(f.text), ""])]),
  ].join("\n");
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const target = join(ROOT, "public", "THIRD-PARTY-NOTICES.md");
  if (!existsSync(NM)) throw new Error("node_modules 가 없습니다. 먼저 npm ci 를 실행하세요.");
  writeFileSync(target, buildNotices());
  console.log("public/THIRD-PARTY-NOTICES.md 를 다시 만들었습니다");
}
