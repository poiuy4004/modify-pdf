// 4단계 C 검증(과제 14 — 스펙 8.1-8 기준 8)의 시험 문서: 보유 글꼴 넷(sans·serif × 400·700)마다
//  - 원본(a) = 그 글꼴로 문장 A(한글·라틴 섞음, 3줄)를 찍은 PDF — 3단계 텍스트 상자를 엔진 build 로 저장한다(3단계 embedSubset 길: 그 글꼴의
//    부분 집합 Type0 Identity-H, 쓴 글자만). "실제로 그 글꼴로 만든 문서"를 흉내 낸다.
//  - 정답(b) = 같은 자리·같은 크기의 상자에 문장 B(A 에서 찍힌 적 없는 글자 셋으로 바꾼 것)를 같은 길로 찍은 PDF. 엔진의 새 글자 편집(A → B)이
//    낸 원점을 이 문서의 원점과 견준다(line-criteria-c.mjs fixtureJudge).
//    정답을 "그 글꼴 전체를 실은 PDF"가 아니라 원본과 같은 부분 집합 길로 찍는 까닭(수정 2 m5): G-a 가 견주는 것은 원점·전진폭뿐이고, 그 값은
//    글꼴 파일의 hmtx 에서 오므로 부분 집합으로 잘라도 같다. 같은 길이면 쪽 행렬·상자 자리·글자 배치(text-layout.ts)가 원본과 한 코드에서 나와,
//    판정 차이가 정답 문서를 만드는 길의 차이에서 생기지 않는다.
// 결정적이다: 빈 바탕(pdf-lib, 메타데이터 없음) + 시계를 고정한 엔진 세션(object-session.mjs) + 고정한 글·상자.
// 바꾼 글자 셋은 서로 붙어 있지 않다(새 글자끼리의 커닝 D24 가 끼지 않게 — 정답 문서는 커닝 없이 advanceWidth 로 찍는다, text-layout.ts 머리말).
// 한글 둘은 폭이 같아(1em) 원점 유지 길, 라틴 하나(c → w)는 폭이 달라 다시 놓기 길을 지난다. 합자가 생길 글자 쌍(fi·fl 등)은 쓰지 않는다.
// 쓰는 곳: verification-out/stage4c/glyph/(커밋하지 않는 폴더).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "@cantoo/pdf-lib";
import { createDocState } from "../../src/core/doc-state.ts";
import { addObjects } from "../../src/core/object-ops.ts";
import { OUT } from "./common.mjs";
import { engineSession } from "./object-session.mjs";

export const GLYPH_DIR = join(OUT, "stage4c/glyph");
/** 기준 8 의 글꼴(나눔펜글씨는 후보로만 — G-b) */
export const GLYPH_FONTS = Object.freeze(["sans-400", "sans-700", "serif-400", "serif-700"]);
/** 문장 A(원본)와 B(정답) — 줄마다 */
export const SENTENCE_A = Object.freeze(["검증 문서 Glyph 시험", "가나다라 Mabc 마바사", "한글과 Latin 섞음"]);
export const SENTENCE_B = Object.freeze(["검증 훈서 Glyph 시험", "가나다라 Mabw 마바사", "한글과 Latin 휘음"]);
/** 상자(쪽 공간 pt — 612×792 쪽) */
const BOX = Object.freeze({ cx: 300, cy: 600, w: 420, size: 18, lineHeight: 1.6 });

/** 줄마다 바뀐 자리: [{ line, at(코드 포인트 색인), from, to }] — 길이가 다르면 RangeError */
export function glyphChanges(a = SENTENCE_A, b = SENTENCE_B) {
  if (a.length !== b.length) throw new RangeError("줄 수가 다릅니다");
  const out = [];
  a.forEach((line, n) => {
    const x = [...line], y = [...b[n]];
    if (x.length !== y.length) throw new RangeError(`줄 ${n} 길이가 다릅니다`);
    x.forEach((c, at) => { if (c !== y[at]) out.push({ line: n, at, from: c, to: y[at] }); });
  });
  return out;
}

/** 문장이 기준 8 의 조건을 지키는가: 바뀐 글자 2~4개, A 에 찍힌 적 없음, 서로 붙어 있지 않음(같은 줄에서 색인 차 ≥ 2), 공백 아님 */
export function sentencesOk(a = SENTENCE_A, b = SENTENCE_B) {
  const changes = glyphChanges(a, b), printed = new Set(a.flatMap((l) => [...l]));
  const apart = changes.every((c, i) => changes.every((d, j) => i === j || c.line !== d.line || Math.abs(c.at - d.at) >= 2));
  return changes.length >= 2 && changes.length <= 4 && changes.every((c) => !printed.has(c.to) && /\S/u.test(c.to)) && apart;
}

/** 빈 바탕 한 쪽(612×792, 메타데이터 없음 — 같은 바이트) */
export async function blankPdf() {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.addPage([612, 792]);
  return pdf.save({ useObjectStreams: false });
}

/** 글꼴 font 로 lines 를 찍은 3단계 텍스트 상자 하나를 바탕에 얹어 저장한 바이트 */
export async function textBoxPdf(font, lines, session = engineSession()) {
  const blank = await blankPdf();
  const info = await session.open("base", blank);
  const text = lines.join("\n");
  const input = { text, font, size: BOX.size, lineHeight: BOX.lineHeight, align: "left", width: BOX.w };
  const { height } = await session.layoutText(input);
  const state = createDocState({ id: "base", name: "glyph.pdf", byteLength: blank.length, pageCount: info.pages.length });
  const obj = { kind: "text", frame: { cx: BOX.cx, cy: BOX.cy, w: BOX.w, h: height, angle: 0 }, opacity: 1, text, font, size: BOX.size, color: "#000000", align: "left", lineHeight: BOX.lineHeight };
  const built = await session.build(addObjects(state, state.order[0], [{ id: "glyph-box", obj }]));
  return built.bytes;
}

export const fixtureName = (font, which) => `glyph-${font}-${which}.pdf`;

/** 글꼴 넷의 원본·정답을 dir 에 쓴다. 돌려주는 것: [{ font, a, b }](경로) */
export async function writeGlyphFixtures(dir = GLYPH_DIR) {
  if (!sentencesOk()) throw new Error("기준 8 의 문장 조건이 맞지 않습니다");
  mkdirSync(dir, { recursive: true });
  const out = [];
  for (const font of GLYPH_FONTS) {
    const paths = { a: join(dir, fixtureName(font, "a")), b: join(dir, fixtureName(font, "b")) };
    writeFileSync(paths.a, await textBoxPdf(font, SENTENCE_A));
    writeFileSync(paths.b, await textBoxPdf(font, SENTENCE_B));
    out.push({ font, ...paths });
  }
  return out;
}
