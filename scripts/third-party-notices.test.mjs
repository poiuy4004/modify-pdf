import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BUNDLED, buildNotices, copyrightLines } from "./third-party-notices.mjs";
import { bundledSources, packageOf } from "./bundled-sources.mjs";

const ROOT = join(import.meta.dirname, "..");

test("public/THIRD-PARTY-NOTICES.md 는 buildNotices() 와 같다(node scripts/third-party-notices.mjs 로 다시 만든다)", () => {
  assert.equal(readFileSync(join(ROOT, "public/THIRD-PARTY-NOTICES.md"), "utf8"), buildNotices());
});

test("배포하는 라이브러리 모두의 이름·설치본 버전·라이선스와 전문이 들어 있다", () => {
  const text = buildNotices();
  for (const name of BUNDLED.map((b) => b.name)) {
    const pkg = JSON.parse(readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8"));
    assert.ok(text.includes(`| ${name} | ${pkg.version} | ${pkg.license} |`), name);
  }
  assert.match(text, /Apache License\s+Version 2\.0/);
  assert.match(text, /Copyright \(c\) 2019 Andrew Dillon/); // @cantoo/pdf-lib MIT 전문
});

test("PDF.js 자산 폴더의 라이선스 파일과 옮겨 쓴 PDF.js 코드를 적는다", () => {
  const text = buildNotices();
  for (const f of ["pdfjs/standard_fonts/LICENSE_FOXIT", "pdfjs/standard_fonts/LICENSE_LIBERATION", "pdfjs/cmaps/LICENSE", "pdfjs/LICENSE"]) {
    assert.ok(text.includes(f), f);
  }
  assert.ok(text.includes("src/viewer/text-selection.ts"));
  assert.ok(text.includes("src/ui/TextLayer.css"));
  assert.ok(text.includes("src/engine/font-tables.ts"));
  assert.ok(text.includes("src/engine/line-bcmap.ts"));
});

test("번들에 실제로 들어간 패키지는 모두 고지에 있고, 들어간 파일의 저작권 줄은 모두 고지에 실려 있다(품은 제3자 코드 포함)", () => {
  const files = bundledSources();
  assert.ok(files.length > 50, `번들 파일 목록이 너무 적다: ${files.length}`);
  const listed = new Set(BUNDLED.map((b) => b.name));
  const missingPackages = [...new Set(files.map(packageOf))].filter((p) => !listed.has(p));
  assert.deepEqual(missingPackages, []);
  const text = buildNotices().replace(/\s+/g, " ");
  const missing = [];
  for (const file of files) {
    const source = readFileSync(join(ROOT, "node_modules", file), "utf8");
    for (const line of copyrightLines(source)) if (!text.includes(line)) missing.push(`${file}: ${line}`);
  }
  assert.deepEqual(missing, []);
});

test("copyrightLines: 저작권 표시 줄만 뽑는다(MIT 본문의 'copyright notice' 같은 말은 빼고)", () => {
  const src = "/*\n * Copyright 2012 Mozilla Foundation\n */\n// Originated from pdfkit Copyright (c) 2014 Devon Govett\n// The above copyright notice and this permission notice\n//  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE\n";
  assert.deepEqual(copyrightLines(src), ["Copyright 2012 Mozilla Foundation", "Copyright (c) 2014 Devon Govett"]);
});

test("pdf-lib 안에 품은 코드의 고지: UPNG(Photopea MIT 전문), standard-fonts, Adobe AFM, base64-arraybuffer, pdf.js·Xpdf, pdfkit, Ottosson", () => {
  const text = buildNotices();
  for (const s of ["Copyright (c) 2017 Photopea", "Copyright (c) 2018 Andrew Dillon", "Adobe Systems Incorporated", "Core 14 AFM Files", "Copyright (c) 2012 Niklas von Hertzen", "Copyright 1996-2003 Glyph & Cog, LLC", "Copyright (c) 2014 Devon Govett", "Copyright (c) 2021 Björn Ottosson", "@licstart"]) {
    assert.ok(text.includes(s), s);
  }
});

test("fontkit 안에 품은 unicode-properties·unicode-trie 의 MIT 전문과 brotli·dfa 의 라이선스 사정(과제 7 검토 I3·M10)", () => {
  const text = buildNotices();
  for (const s of ["unicode-properties · unicode-trie (Devon Govett)", "Copyright 2018", "github.com/devongovett/brotli.js", "github.com/devongovett/dfa", "유니코드 문자 데이터베이스"]) {
    assert.ok(text.includes(s), s);
  }
});

test("글꼴 절: 다섯 글꼴의 이름·판·저작권 줄(name 표)·SIL Open Font License 와 OFL 원문이 들어 있다(과제 18)", () => {
  const text = buildNotices();
  assert.match(text, /^## 글꼴$/m);
  for (const s of [
    "Noto Sans KR Regular", "Noto Sans KR Bold", "Noto Serif KR Regular", "Noto Serif KR Bold", "Nanum Pen Regular",
    "Version 2.004;hotconv 1.0.118;makeotfexe 2.5.65603", "Version 2.003;hotconv 1.1.1;makeotfexe 2.6.0", "Version 1.10",
    "© 2014-2021 Adobe (http://www.adobe.com/).", "© 2017-2024 Adobe (http://www.adobe.com/).",
    "Copyright © 2010 NHN Corporation. All rights reserved. Font designed by Sandoll Communications Inc.",
    "Copyright 2014-2021 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'", "Copyright 2012 Google Inc. All Rights Reserved.",
    "Copyright (c) 2010, NHN Corporation (http://www.nhncorp.com),",
    "SIL Open Font License", "PREAMBLE",
  ]) assert.ok(text.includes(s), s);
});

test("고지의 글꼴 목록(FONT_NOTICE_FILES)과 앱의 글꼴 목록(FONT_FILES)은 같은 파일 집합이다 — 글꼴을 더하면 고지에서 조용히 빠지지 않게(과제 18 검토 Minor 1)", async () => {
  const { FONT_FILES } = await import("../src/app/font-manifest.ts");
  const { FONT_NOTICE_FILES } = await import("./font-notices.mjs");
  const app = Object.values(FONT_FILES).map((f) => f.path.replace(/^\/fonts\//, "")).sort();
  const notice = FONT_NOTICE_FILES.map((f) => f.file).sort();
  assert.deepEqual(notice, app);
});
