// 기존 글 고치기(4단계 A)의 브라우저 확인·검증용 PDF(과제 12 가 만들고 과제 15 가 변형을 더한다).
// 저장소의 보유 글꼴(public/fonts/ — 시험 도우미 src/engine/test-support/fonts.ts 와 같은 파일)을 부분 글꼴로 **내장**해 쓴다. 내려받지 않는다.
//   1쪽: 날짜·가격·영문·한영 섞인 줄, 링크 주석이 걸린 줄, 색 띠 위의 줄, 90도 돌린 줄(rotated), 보이지 않는 글(Tr 3 — invisible),
//        표준 14 폰트(Helvetica — 내장하지 않은 단순 폰트. pdf-lib 가 /Widths 없이 쓰면 no-widths 로 보이는지 확인용)
//   2쪽: 글자가 없는 쪽(그림만 — 벡터 도형)
//   3쪽: 줄 둘(쪽을 넘기면 줄 층이 따라가는지 — 과제 12 수정 1), 10pt·12pt 간격의 촘촘한 줄 셋(축소해 이웃 줄 누르기 — 수정 2)
// 과제 15 의 변형(검증 표본 — scripts/verify-line-edits.mjs 가 먼저 만든다):
//   unembedded: 내장하지 않은 TrueType(/Widths·WinAnsi — Arial·Times New Roman 이름, 폭은 pdf-lib 의 Helvetica·Times 표준 폭)의 줄들.
//               둘째 줄은 [(AB) -200 (CD)] TJ(펜 원점 시험 — line-pen.test.mjs 가 손으로 센 값과 견준다), Tc·Tw 줄, 폰트 경계를 넘는 줄
//   shared: 1·2쪽이 **같은 내용 스트림**을 쓴다(공유 내용 복제 — 스펙 6.3, 8.1-6). 3쪽은 자기 스트림
//   interleaved: 두 단을 번갈아 찍은 줄, Tc 로 띄워 찍은 줄의 빈 자리에 다른 줄 글이 든 줄(interleaved 양성), 위첨자·넓은 글자가 틈에 든 줄
//               (과제 5 r3 에서 놓친다고 적은 꼴 — 막히는지 재서 기록)
// 쓰는 곳: verification-out/stage4a/(커밋하지 않는 폴더). 사용: node scripts/verify/line-fixture.mjs [출력 경로] — 첫 문서만(과제 12 그대로).
//          --all 을 주면 출력 경로의 폴더에 변형까지 쓴다. --shared-show 는 그 폴더에 line-fixture-shared-show.pdf 만 쓴다(최종 검토 I1).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { PDFDocument, PDFName, StandardFonts, TextRenderingMode, degrees, rgb } from "@cantoo/pdf-lib";
import { create } from "@cantoo/fontkit";

const ROOT = join(import.meta.dirname, "../..");
export const FIXTURE_DIR = join(ROOT, "verification-out/stage4a");
// src/engine/test-support/fonts.ts 의 FONT_FILES["sans-400"] 와 같은 파일
const SANS = join(ROOT, "public/fonts/noto-sans-kr-400.69975a0a.otf");

/** 1쪽의 줄들: [글, x, y, 크기] */
const LINES = [
  ["2024년 12월 21일", 72, 720, 14],
  ["가격: 12,000원", 72, 690, 14],
  ["Hello World", 72, 660, 14],
  ["한글과 English 가 섞인 줄 Mixed 123", 72, 630, 14],
];

export async function buildLineFixture() {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit({ create });
  const sans = await pdf.embedFont(readFileSync(SANS), { subset: true });
  const helv = await pdf.embedFont(StandardFonts.Helvetica);
  const p1 = pdf.addPage([612, 792]);
  const p2 = pdf.addPage([612, 792]);
  for (const [text, x, y, size] of LINES) p1.drawText(text, { x, y, size, font: sans });
  // 링크 주석이 걸린 줄: 2쪽으로 가는 문서 안 링크(바깥 주소를 쓰지 않는다)
  p1.drawText("링크가 걸린 줄입니다", { x: 72, y: 600, size: 14, font: sans });
  const link = pdf.context.obj({ Type: "Annot", Subtype: "Link", Rect: [70, 596, 220, 616], Border: [0, 0, 0], Dest: [p2.ref, PDFName.of("Fit")] });
  p1.node.set(PDFName.of("Annots"), pdf.context.obj([pdf.context.register(link)]));
  // 흰 바탕이 아닌 색 띠 위의 줄
  p1.drawRectangle({ x: 60, y: 560, width: 300, height: 26, color: rgb(0.85, 0.92, 1) });
  p1.drawText("색 띠 위의 줄", { x: 72, y: 567, size: 14, font: sans });
  // 보이지 않는 글(스캔 문서의 글자 층 꼴)
  p1.drawText("보이지 않는 글", { x: 72, y: 530, size: 14, font: sans, renderMode: TextRenderingMode.Invisible });
  // 표준 14 폰트
  p1.drawText("Standard Helvetica line", { x: 72, y: 500, size: 14, font: helv });
  // 90도 돌린 줄
  p1.drawText("돌린 줄", { x: 540, y: 300, size: 14, font: sans, rotate: degrees(90) });
  // 2쪽: 글자 없이 그림(도형)만
  p2.drawRectangle({ x: 156, y: 296, width: 300, height: 200, color: rgb(0.9, 0.6, 0.3) });
  p2.drawEllipse({ x: 306, y: 396, xScale: 80, yScale: 60, color: rgb(0.3, 0.5, 0.8) });
  const p3 = pdf.addPage([612, 792]);
  p3.drawText("셋째 쪽 첫 줄", { x: 72, y: 720, size: 14, font: sans });
  p3.drawText("셋째 쪽 둘째 줄", { x: 72, y: 690, size: 14, font: sans });
  for (const [i, t] of ["촘촘한 줄 하나", "촘촘한 줄 둘은 조금 더 길다", "촘촘한 줄 셋"].entries()) p3.drawText(t, { x: 72, y: 600 - 12 * i, size: 10, font: sans });
  return pdf.save({ useObjectStreams: false });
}

/** 내장하지 않은 TrueType 폰트 사전(WinAnsi, /Widths 32~126 은 pdf-lib 표준 폰트의 폭) */
async function plainTrueType(pdf, standard, baseFont) {
  const metrics = await pdf.embedFont(standard); // 폭만 읽는다(이 폰트 자체는 쪽에서 쓰지 않는다)
  const widths = Array.from({ length: 95 }, (_, i) => Math.round(metrics.widthOfTextAtSize(String.fromCharCode(32 + i), 1000)));
  const descriptor = pdf.context.register(pdf.context.obj({ Type: "FontDescriptor", FontName: baseFont, Flags: 32, FontBBox: [-200, -220, 1100, 900], ItalicAngle: 0, Ascent: 900, Descent: -220, CapHeight: 700, StemV: 80 }));
  return pdf.context.register(pdf.context.obj({ Type: "Font", Subtype: "TrueType", BaseFont: baseFont, FirstChar: 32, LastChar: 126, Widths: widths, Encoding: "WinAnsiEncoding", FontDescriptor: descriptor }));
}

/** 쪽 하나를 손으로 쓴 내용 스트림과 폰트 자원으로 더한다 */
function rawPage(pdf, fonts, content) {
  const page = pdf.addPage([612, 792]);
  page.node.set(PDFName.of("Resources"), pdf.context.obj({ Font: fonts }));
  page.node.set(PDFName.of("Contents"), pdf.context.register(pdf.context.flateStream(content)));
  return page;
}

/** 둘째 줄의 TJ: A·B(폭 667 — Helvetica) 뒤 −200 → C 의 원점 x = 72 + (667 + 667 + 200) × 14 / 1000 = 93.476 */
export const PEN_PROBE = { page: 0, text: "C", x: 93.476, y: 690 };

export async function buildUnembeddedFixture() {
  const pdf = await PDFDocument.create();
  const fonts = { F1: await plainTrueType(pdf, StandardFonts.Helvetica, "ArialMT"), F2: await plainTrueType(pdf, StandardFonts.TimesRoman, "TimesNewRomanPSMT") };
  rawPage(pdf, fonts, [
    "BT /F1 14 Tf 72 720 Td (Hello World 2024) Tj ET",
    "BT /F1 14 Tf 72 690 Td [(AB) -200 (CD)] TJ ET",
    "BT /F1 12 Tf 72 660 Td (Amount: 12,000 USD paid) Tj ET",
    "BT /F1 12 Tf 72 640 Td (Date 2024-12-21 at noon) Tj ET",
    "BT /F1 12 Tf 1 0 0 1 72 620 Tm 1.5 Tc (Spaced letters here) Tj ET",
    "BT /F1 12 Tf 72 600 Td 3 Tw (word spacing line ok) Tj ET",
    "BT /F1 12 Tf 72 580 Td (Total ) Tj /F2 12 Tf (1,234 dollars) Tj ET",
    "BT /F2 12 Tf 72 560 Td (Times Roman only line) Tj ET",
  ].join("\n"));
  rawPage(pdf, fonts, ["BT /F2 12 Tf 72 720 Td (Second page body text) Tj ET", "BT /F1 12 Tf 72 700 Td (Another line 3456) Tj ET"].join("\n"));
  return pdf.save({ useObjectStreams: false });
}

export async function buildSharedFixture() {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit({ create });
  const sans = await pdf.embedFont(readFileSync(SANS), { subset: true });
  const p1 = pdf.addPage([612, 792]);
  for (const [i, t] of ["함께 쓰는 내용 첫 줄 2024", "함께 쓰는 내용 둘째 줄 Shared", "셋째 줄 12,000원"].entries()) p1.drawText(t, { x: 72, y: 720 - 30 * i, size: 14, font: sans });
  const p2 = pdf.addPage([612, 792]);
  p2.node.set(PDFName.of("Contents"), p1.node.get(PDFName.of("Contents"))); // 같은 내용 스트림(참조)
  p2.node.set(PDFName.of("Resources"), p1.node.get(PDFName.of("Resources")));
  const p3 = pdf.addPage([612, 792]);
  p3.drawText("자기 스트림을 쓰는 쪽 2025", { x: 72, y: 720, size: 14, font: sans });
  return pdf.save({ useObjectStreams: false });
}

export async function buildInterleavedFixture() {
  const pdf = await PDFDocument.create();
  const fonts = { F1: await plainTrueType(pdf, StandardFonts.Helvetica, "ArialMT") };
  rawPage(pdf, fonts, [
    // 두 단을 번갈아 찍음(같은 기준선, 단 사이 멀리) — 막히지 않아야 한다
    "BT /F1 12 Tf 72 720 Td (Left column line one) Tj ET", "BT /F1 12 Tf 330 720 Td (Right column line one) Tj ET",
    "BT /F1 12 Tf 72 704 Td (Left column line two) Tj ET", "BT /F1 12 Tf 330 704 Td (Right column line two) Tj ET",
    // interleaved 양성: Tc 로 멀리 띄운 "1.2" 의 빈 자리에 다른 줄 글이 든다
    "BT /F1 12 Tf 72 660 Td 80 Tc (1.2) Tj ET", "BT /F1 12 Tf 90 660 Td (body text in gap) Tj ET",
    // 위첨자: 틈 안의 다른 줄 글자가 기준선에서 3pt 위(과제 5 r3 — 놓친다고 적은 꼴)
    "BT /F1 12 Tf 72 620 Td 80 Tc (3.4) Tj ET", "BT /F1 8 Tf 95 623 Td (sup) Tj ET",
    // 넓은 글자: 다른 줄 글자의 원점은 틈 밖, 몸만 틈 안(Tz 로 넓힌 W)
    "BT /F1 12 Tf 120 580 Td 80 Tc (5.6) Tj ET", "BT /F1 12 Tf 60 580 Td 900 Tz (W) Tj ET",
  ].join("\n"));
  return pdf.save({ useObjectStreams: false });
}

/** Type 3 폰트(FontMatrix 0.01, A·B 폭 50 — 글리프 공간 단위)와 그 글자 모양 */
function type3Font(pdf) {
  const proc = (s) => pdf.context.register(pdf.context.flateStream(s));
  return pdf.context.register(pdf.context.obj({
    Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 50, 100], FontMatrix: [0.01, 0, 0, 0.01, 0, 0],
    CharProcs: { A: proc("50 0 d0 0 0 40 70 re f"), B: proc("50 0 d0 0 0 40 70 re f") },
    Encoding: { Type: "Encoding", Differences: [65, PDFName.of("A"), PDFName.of("B")] }, FirstChar: 65, LastChar: 66, Widths: [50, 50], Resources: {},
  }));
}

/**
 * 펜 원점 시험 문서(line-pen.test.mjs 만 쓴다 — 검증 대상 목록에는 넣지 않는다). Helvetica 폭: A·B 667, C 722, H 722, I 278.
 * 손으로 센 원점은 PEN_CASES 에 있다(cm 두 번의 곱 순서, q/Q 뒤, 행렬이 있는 폼, TL·T*·'·", Tz, Ts, Type 3 FontMatrix)
 */
export async function buildPenProbeFixture() {
  const pdf = await PDFDocument.create();
  const fonts = { F1: await plainTrueType(pdf, StandardFonts.Helvetica, "ArialMT") };
  fonts.T3 = type3Font(pdf);
  const form = pdf.context.register(pdf.context.flateStream("BT /F1 10 Tf 0 0 Td (D) Tj ET", {
    Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 50], Matrix: [1, 0, 0, 1, 100, 0], Resources: { Font: { F1: fonts.F1 } },
  }));
  const page = rawPage(pdf, fonts, [
    "q 2 0 0 2 10 10 cm 1 0 0 1 5 0 cm BT /F1 10 Tf 20 300 Td (AB) Tj ET Q",
    "BT /F1 10 Tf 20 300 Td (C) Tj ET",
    "q 1 0 0 1 0 200 cm /Fm1 Do Q",
    "q BT /F1 10 Tf 14 TL 50 500 Td (E) Tj T* (F) Tj (G) ' 2 1 (HI) \" ET Q",
    "q BT /F1 10 Tf 150 Tz 50 400 Td (AB) Tj ET Q",
    "q BT /F1 10 Tf 3 Ts 50 380 Td (J) Tj ET Q",
    "BT /T3 10 Tf 50 340 Td (AB) Tj ET",
  ].join("\n"));
  page.node.set(PDFName.of("Resources"), pdf.context.obj({ Font: fonts, XObject: { Fm1: form } }));
  return pdf.save({ useObjectStreams: false });
}

/** 펜 시험의 손으로 센 값: [무엇, 글, 놓을 y(찾기), 기대 x, 기대 y, 기대 끝 x(없으면 null)] */
export const PEN_CASES = [
  ["cm 두 번(뒤 cm 가 안쪽) — 2·(20+5)+10", "A", 610, 60, 610, null],
  ["cm 안 둘째 글자 — 2·(25+6.67)+10", "B", 610, 73.34, 610, 86.68],
  ["q/Q 뒤에는 cm 이 풀린다", "C", 300, 20, 300, null],
  ["폼 행렬 [1 0 0 1 100 0] + cm 0 200", "D", 200, 100, 200, null],
  ["TL 14 의 T*", "F", 486, 50, 486, null],
  ["' 는 다음 줄", "G", 472, 50, 472, null],
  ["\" 는 다음 줄 + Tw 2·Tc 1", "H", 458, 50, 458, 58.22],
  ["\" 의 Tc 1 이 다음 글자에 — 50 + 7.22 + 1", "I", 458, 58.22, 458, 62],
  ["Tz 150 — 50 + 6.67 × 1.5", "B", 400, 60.005, 400, 70.01],
  ["Ts 3 — 기준선 위 3pt", "J", 383, 50, 383, null],
  ["Type 3 FontMatrix 0.01 — 50 + 50 × 0.01 × 10", "B", 340, 55, 340, 60],
];

/**
 * 한 찍기 명령(TJ)을 같은 기준선의 두 줄이 나눠 쓰는 문서(4단계 A 최종 검토 I1 의 브라우저 확인 전용 — 검증 대상 목록에는 넣지 않는다).
 * 두 줄을 차례로 고치면 뒤에 고친 편집이 conflict 로 거절되어야 한다(먼저 받은 편집이 이긴다)
 */
export async function buildSharedShowFixture() {
  const pdf = await PDFDocument.create();
  const fonts = { F1: await plainTrueType(pdf, StandardFonts.Helvetica, "ArialMT") };
  rawPage(pdf, fonts, ["BT /F1 14 Tf 72 700 Td [(Left part) -20000 (Right part)] TJ ET", "BT /F1 14 Tf 72 660 Td (Other line 2024) Tj ET"].join("\n"));
  return pdf.save({ useObjectStreams: false });
}

/** [모두 바꾸기] 성능 문서의 찾을 말·바꿀 말(바꿀 말의 글자는 모두 같은 줄에 찍혀 있다 — "omega") */
export const REPLACE_QUERY = Object.freeze({ query: "alpha", replacement: "omega" });
const REPLACE_PAGES = 10, REPLACE_LINES = 10;
/** 쪽 하나의 줄들: 줄마다 찾을 말 하나 */
const replaceLines = (p, top) => Array.from({ length: REPLACE_LINES }, (_, i) => `BT /F1 12 Tf 72 ${top - 24 * i} Td (Row ${String(p * REPLACE_LINES + i).padStart(3, "0")} alpha and omega) Tj ET`);

/**
 * 4단계 B 과제 12 — [모두 바꾸기] 100곳 성능 문서(스펙 8.2): 쪽 10, 쪽마다 줄 10, 줄마다 "alpha" 하나(내장하지 않은 TrueType — /Widths·WinAnsi).
 * 바꿀 말 "omega" 의 글자는 같은 줄에 찍혀 있다. 검증 대상 목록(FIXTURE_BUILDERS)에는 넣지 않는다 — perf-stage4.mjs 만 쓴다
 */
export async function buildReplaceFixture() {
  const pdf = await PDFDocument.create();
  const fonts = { F1: await plainTrueType(pdf, StandardFonts.Helvetica, "ArialMT") };
  for (let p = 0; p < REPLACE_PAGES; p++) rawPage(pdf, fonts, replaceLines(p, 740).join("\n"));
  return pdf.save({ useObjectStreams: false });
}

/** 느린 길 문서의 기존 편집 자리: 쪽마다 한 TJ 를 나눠 쓰는 두 줄 가운데 왼쪽 줄("Left part 7") — 폭이 다른 글로 고쳐 명령을 가르게 한다 */
export const REPLACE_SLOW_EDIT = Object.freeze({ from: "Left part 7", text: "Left part 77" });

/**
 * 느린 길 문서(사전 검토 M15): buildReplaceFixture 에 쪽마다 한 TJ 를 같은 기준선의 두 줄이 나눠 쓰는 곳을 더한다 — 오른쪽 줄에도 찾을 말이 있다.
 * 왼쪽 줄에 기존 편집(REPLACE_SLOW_EDIT)을 두면 오른쪽 줄의 바꾸기가 그 명령을 다시 갈라야 해 conflict 가 되고, D15 의 빠른 길(한 번에 계산)이 실패해
 * 줄마다 한 번씩 계산하는 길로 간다(쪽마다 곳 11)
 */
export async function buildReplaceSlowFixture() {
  const pdf = await PDFDocument.create();
  const fonts = { F1: await plainTrueType(pdf, StandardFonts.Helvetica, "ArialMT") };
  for (let p = 0; p < REPLACE_PAGES; p++) rawPage(pdf, fonts, [...replaceLines(p, 740), "BT /F1 12 Tf 72 480 Td [(Left part 7) -20000 (Right alpha part)] TJ ET"].join("\n"));
  return pdf.save({ useObjectStreams: false });
}

/** 변형 이름 → 만드는 함수. 파일 이름은 line-fixture[-이름].pdf */
export const FIXTURE_BUILDERS = { "": buildLineFixture, unembedded: buildUnembeddedFixture, shared: buildSharedFixture, interleaved: buildInterleavedFixture };
export const fixtureName = (variant) => `line-fixture${variant ? `-${variant}` : ""}.pdf`;

/** 모든 변형을 dir 에 쓰고 경로 목록을 준다 */
export async function writeLineFixtures(dir = FIXTURE_DIR) {
  mkdirSync(dir, { recursive: true });
  const out = [];
  for (const [variant, build] of Object.entries(FIXTURE_BUILDERS)) {
    const path = join(dir, fixtureName(variant));
    writeFileSync(path, await build());
    out.push({ variant, path, name: fixtureName(variant) });
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const outPath = args.find((a) => !a.startsWith("--")) ?? join(FIXTURE_DIR, fixtureName(""));
  if (args.includes("--all")) for (const f of await writeLineFixtures(dirname(outPath))) console.log(f.path);
  else if (args.includes("--shared-show")) {
    const path = join(dirname(outPath), "line-fixture-shared-show.pdf");
    writeFileSync(path, await buildSharedShowFixture());
    console.log(path);
  }
  else {
    const bytes = await buildLineFixture();
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, bytes);
    console.log(`${outPath} (${bytes.length} bytes)`);
  }
}
