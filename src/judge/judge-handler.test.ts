// 4단계 C 과제 10: 판정 워커의 메시지 처리(judge-handler.ts)와 fontkit 얼굴 어댑터(judge-face.ts).
// 이 시험 파일은 따로 뜬 프로세스에서 돈다 — pdf-sample 이 Float16Array 를 지워도 다른 시험에 번지지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import * as fontkit from "@cantoo/fontkit";
import { FONT_FILE_MAX_BYTES } from "../core/glyph-font-limits.ts";
import type { FontKey } from "../core/objects.ts";
import { embeddedDoc, type Piece } from "../engine/test-support/embedded-doc.ts";
import { readDirectory } from "../core/sfnt-directory.ts";
import { ttfChain } from "../engine/test-support/font-chains.ts";
import { collectionOf } from "../engine/test-support/font-edits.ts";
import { fontBytes } from "../engine/test-support/fonts.ts";
import { judgeFaceOf, openFace } from "./judge-face.ts";
import { handleJudgeRequest } from "./judge-handler.ts";
import type { JudgeReply, JudgeRequest } from "./judge-protocol.ts";
import { readPdfGlyphTable, type PdfAssets } from "./pdf-glyph-table.ts";
import { loadPdfjsFloat32 } from "./pdfjs-float32.ts";
import type { FontSample } from "./same-font.ts";

const dir = join(import.meta.dirname, "../../node_modules/pdfjs-dist/");
const assets: PdfAssets = { cMapUrl: `${dir}cmaps/`, standardFontDataUrl: `${dir}standard_fonts/` };
const deps = { fontkit: async () => fontkit, pdfjs: loadPdfjsFloat32 };

async function run(req: JudgeRequest): Promise<JudgeReply[]> {
  const out: JudgeReply[] = [];
  await handleJudgeRequest(req, (m) => out.push(m), deps);
  return out;
}
const last = (r: JudgeReply[]): JudgeReply => r[r.length - 1]!;

test("judgeFaceOf: 보유 글꼴의 글리프 찾기·폭(글리프 단위)·em 경로(v × 1/unitsPerEm)", () => {
  const font = openFace(fontkit, fontBytes("sans-400"), 0)!;
  const face = judgeFaceOf(font);
  assert.equal(face.unitsPerEm, font.unitsPerEm);
  const g = face.glyphForCodePoint("가".codePointAt(0)!)!;
  assert.ok(g.id > 0);
  assert.equal(face.advance(g.id), font.getGlyph(g.id)!.advanceWidth);
  const p = face.path(g.id)!;
  const k = 1 / font.unitsPerEm;
  const first = font.getGlyph(g.id)!.path.commands[0]!;
  assert.deepEqual(p[0], ["M", ...first.args.map((v) => v * k)]);
  assert.equal(face.glyphForCodePoint(0x10ffff)?.id ?? 0, 0, "없는 글자");
  assert.equal(face.path(-1), null, "범위 밖 번호는 모름");
  assert.ok(Number.isNaN(face.advance(font.numGlyphs)), "범위 밖 번호의 폭은 NaN");
  assert.equal(openFace(fontkit, new Uint8Array([1, 2, 3, 4]), 0), null, "열지 못하면 null");
  assert.equal(openFace(fontkit, fontBytes("pen-400"), 1), null, "단일 파일의 1번 얼굴은 없다");
});

test("inspect-font: 얼굴 목록, 거절은 그대로", async () => {
  const ok = last(await run({ id: 1, type: "inspect-font", bytes: fontBytes("pen-400") }));
  assert.equal(ok.type, "inspect-font");
  assert.ok(ok.type === "inspect-font" && "faces" in ok.result && ok.result.faces.length === 1);
  const big = last(await run({ id: 2, type: "inspect-font", bytes: new Uint8Array(FONT_FILE_MAX_BYTES + 1) }));
  assert.deepEqual(big, { id: 2, type: "inspect-font", result: { refused: "too-large" } });
});

/** 보유 글꼴(기본 sans-400)로 찍은 문서의 판정 입력(PDF.js 글자표 → 조각) */
async function sampleOfDoc(
  pieces: readonly Piece[] = [["sans-400", "가나다라마바사아자차"]],
): Promise<{ sample: FontSample; counts: { float16: number; float32: number } }> {
  const pdf = await embeddedDoc([pieces]);
  const table = await readPdfGlyphTable(await loadPdfjsFloat32(), pdf, { pages: [0], assets });
  const side = { names: [table.fonts[0]!.name!], nonEmbeddedNames: [], identity: true, widths: [] };
  const r = last(await run({ id: 3, type: "pdf-sample", pdf, pages: [0], side, assets }));
  assert.equal(r.type, "pdf-sample");
  if (r.type !== "pdf-sample" || !r.result.sample.ok) throw new Error(JSON.stringify(r));
  return { sample: r.result.sample.sample, counts: r.result.counts };
}

test("pdf-sample → judge: 같은 글꼴은 accept(진행 단계 1·2), 다른 글꼴은 accept 가 아니다. 경로는 Float32", async () => {
  const { sample, counts } = await sampleOfDoc();
  assert.equal(counts.float16, 0);
  assert.ok(counts.float32 >= 10);
  const same = await run({ id: 4, type: "judge", sample, font: { bytes: fontBytes("sans-400"), face: 0 } });
  const end = last(same);
  assert.ok(end.type === "judge" && end.result.verdict === "accept", JSON.stringify(end));
  const steps = same.filter((m) => m.type === "step").map((m) => (m.type === "step" ? m.step.at : 0));
  assert.ok(steps.includes(1) && steps.includes(2));
  assert.ok(same.every((m) => m.id === 4));
  const other = last(await run({ id: 5, type: "judge", sample, font: { bytes: fontBytes("pen-400"), face: 0 } }));
  assert.ok(other.type === "judge" && other.result.verdict !== "accept", JSON.stringify(other));
});

// ---- 과제 11b: 공백(PDF.js unicode null·잉크 없음)이 든 부분 글꼴 문서 ----
// 다른 글꼴은 pen-400 으로 견준다 — sans·serif 끼리는 구제 색인(글리프 2만여 개)을 만드느라 한 번에 10초 가까이 걸린다(구제 규칙은 이번에 바뀌지 않았다)
const judgeWith = async (sample: FontSample, key: FontKey) => {
  const end = last(await run({ id: 10, type: "judge", sample, font: { bytes: fontBytes(key), face: 0 } }));
  if (end.type !== "judge") throw new Error(JSON.stringify(end));
  return end.result;
};

test("공백 하나가 든 sans-400 문서(과제 10 도우미 + 공백)는 sans-400 accept, 다른 글꼴(pen-400)은 reject", async () => {
  const { sample } = await sampleOfDoc([["sans-400", "가나다 라마바사아자차카타파하"]]);
  assert.ok(sample.identity && sample.glyphs.some((g) => g.text === null), "공백은 text null 로 온다");
  const same = await judgeWith(sample, "sans-400");
  assert.equal(same.verdict, "accept", JSON.stringify(same));
  assert.equal(same.unreadable, 1);
  assert.equal((await judgeWith(sample, "pen-400")).verdict, "reject");
});

test("공백이 든 세 줄 serif-400 문서는 serif-400 accept, 다른 글꼴(pen-400)은 reject", async () => {
  const { sample } = await sampleOfDoc([
    ["serif-400", "가격표 안내 문서입니다"], ["serif-400", "오늘의 가격은 만원입니다"], ["serif-400", "문의는 사무실로 하세요"],
  ]);
  const same = await judgeWith(sample, "serif-400");
  assert.equal(same.verdict, "accept", JSON.stringify(same));
  assert.ok(same.compared >= 20 && same.unreadable === 1, JSON.stringify(same));
  assert.equal((await judgeWith(sample, "pen-400")).verdict, "reject");
});

test("judge: 열 수 없는 글꼴 바이트는 unknown, 처리 중 던짐은 error 답", async () => {
  const sample: FontSample = { glyphs: [], identity: false };
  const bad = last(await run({ id: 6, type: "judge", sample, font: { bytes: new Uint8Array(8), face: 0 } }));
  assert.ok(bad.type === "judge" && bad.result.verdict === "unknown");
  const out: JudgeReply[] = [];
  await handleJudgeRequest({ id: 7, type: "inspect-font", bytes: fontBytes("pen-400") }, (m) => out.push(m), {
    fontkit: async () => { throw new Error("불러오기 실패"); }, pdfjs: loadPdfjsFloat32,
  });
  assert.deepEqual(out, [{ id: 7, type: "error", message: "불러오기 실패" }]);
});

// ---- 과제 10 수정 1 m8·m4 ----
test("judgeFaceOf: 윤곽 문이 닫힌 글리프(깊이 상한 넘는 사슬)는 path null·advance NaN — fontkit 은 읽을 수 있어도 묻지 않는다", () => {
  const font = openFace(fontkit, ttfChain(20, 1), 0)!;
  assert.ok(font.getGlyph(0)!.path.commands.length > 0, "fontkit 은 이 글리프를 읽는다(문이 없으면 경로가 나온다)");
  const face = judgeFaceOf(font);
  assert.equal(face.path(0), null);
  assert.ok(Number.isNaN(face.advance(0)));
  assert.ok(face.path(10) !== null, "깊이 상한 안의 글리프는 연다");
});

test("openFace: 모음이면 face 번째 얼굴(둘째 얼굴만 unitsPerEm 을 바꿔 가른다), 없는 번호면 null", () => {
  const ttc = collectionOf(fontBytes("pen-400"), 2);
  const v = new DataView(ttc.buffer);
  const second = v.getUint32(16);
  const head = readDirectory(ttc, second)!.tables.get("head")!;
  const upm = v.getUint16(head.offset + 18);
  v.setUint16(head.offset + 18, upm * 2);
  assert.equal(openFace(fontkit, ttc, 0)!.unitsPerEm, upm);
  assert.equal(openFace(fontkit, ttc, 1)!.unitsPerEm, upm * 2);
  assert.equal(openFace(fontkit, ttc, 2), null);
  assert.equal(openFace(fontkit, ttc, -1), null);
});

test("모르는 type 은 판정으로 돌리지 않고 error 로 답한다", async () => {
  const r = await run({ id: 9, type: "bogus" } as unknown as JudgeRequest);
  assert.equal(r.length, 1);
  const m = last(r);
  assert.ok(m.type === "error" && m.message.includes("모르는 요청"), JSON.stringify(m));
});
