// 4단계 C 과제 2(계획 개정 1): 판정 워커의 PDF.js 글자표(readPdfGlyphTable)와 Float16 끄기(loadPdfjsFloat32).
// 이 시험 파일은 node --test 가 따로 띄우는 프로세스에서 돈다 — Float16Array 를 지워도 다른 시험에 번지지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import * as fontkit from "@cantoo/fontkit";
import { PDFDocument } from "@cantoo/pdf-lib";
import { emDistance } from "./outline-distance.ts";
import { pathFromDrawOps, readPdfGlyphTable, walk, type FontAcc, type PdfAssets } from "./pdf-glyph-table.ts";
import { loadPdfjsFloat32 } from "./pdfjs-float32.ts";
import { embeddedDoc } from "../engine/test-support/embedded-doc.ts";
import { fontBytes } from "../engine/test-support/fonts.ts";

const dir = join(import.meta.dirname, "../../node_modules/pdfjs-dist/");
const assets: PdfAssets = { cMapUrl: `${dir}cmaps/`, standardFontDataUrl: `${dir}standard_fonts/` };
// 불러오기 전에 이 Node 에 Float16Array 가 정말 있었는지(없었다면 "Float32 만 나옴" 은 아무것도 증명하지 않는다), 그리고 그 생성자
const F16 = (globalThis as { Float16Array?: new (a: number[]) => ArrayLike<number> }).Float16Array;
const SHORT = { moveTo: "M", lineTo: "L", quadraticCurveTo: "Q", bezierCurveTo: "C", closePath: "Z" } as const;

test("Float16 를 지운 채 불러오고, 경로는 Float32 — 글자마다 코드(CID)·글·폭·em 경로", async () => {
  assert.equal(typeof F16, "function", "불러오기 전에는 Float16Array 가 있다");
  const pdfjs = await loadPdfjsFloat32();
  assert.equal(typeof (globalThis as { Float16Array?: unknown }).Float16Array, "undefined");
  assert.equal(await loadPdfjsFloat32(), pdfjs, "한 번만 불러온다");
  const bytes = await embeddedDoc([[["sans-400", "가나다 라마"], ["sans-400", "바", 3], ["sans-400", "사", 7]]]);
  const copy = bytes.slice();
  const t = await readPdfGlyphTable(pdfjs, bytes, { pages: [0], assets });
  assert.deepEqual(bytes, copy, "넘긴 바이트는 그대로");
  assert.equal(t.float16, 0);
  assert.ok(t.float32 >= 5);
  assert.equal(t.fonts.length, 1);
  const f = t.fonts[0]!;
  assert.match(f.name ?? "", /^NotoSansKR/, "PDF.js 폰트 이름은 /BaseFont");
  assert.deepEqual(f.glyphs.map((g) => g.unicode), ["가", "나", "다", null, "라", "마"], "Tr 3·7 은 빠지고 공백은 null");
  const face = fontkit.create(fontBytes("sans-400")) as fontkit.Font;
  for (const g of f.glyphs) {
    if (g.unicode === null) continue;
    const want = face.glyphForCodePoint(g.unicode.codePointAt(0)!)!;
    assert.ok(g.width !== null && Math.abs(g.width - want.advanceWidth * (1000 / face.unitsPerEm)) <= 1, `${g.unicode} 폭`);
    const k = 1 / face.unitsPerEm;
    const direct = want.path.commands.map((c) => [SHORT[c.command], ...c.args.map((v) => v * k)]) as never;
    // PDF.js 경로는 fontkit 직접 경로와 0.25‰ 안팎으로 다르다(이 글꼴에서 잰 값 — 첫 재측정의 엔진 em 경로와도 같은 크기). 문의 ⓑ 허용치로 본다
    assert.ok(g.path !== null && emDistance(g.path, direct) <= 0.5, `${g.unicode} 경로`);
  }
});

test("모을 쪽만(0부터), 폰트마다 코드 상한", async () => {
  const pdfjs = await loadPdfjsFloat32();
  const bytes = await embeddedDoc([[["sans-400", "가나"]], [["sans-400", "다"]], [["sans-400", "라마바"]]]);
  const texts = async (pages: number[], maxCodes?: number) =>
    (await readPdfGlyphTable(pdfjs, bytes, { pages, assets, ...(maxCodes === undefined ? {} : { maxCodes }) })).fonts.flatMap((f) => f.glyphs.map((g) => g.unicode));
  assert.deepEqual(await texts([0, 2]), ["가", "나", "라", "마", "바"]);
  assert.deepEqual(await texts([0, 1, 2], 4), ["가", "나", "다", "라"]);
  assert.deepEqual(await texts([0, 9]), ["가", "나"], "없는 쪽은 건너뛴다");
});

test("암호 문서는 암호로 열고, 틀리면 던진다", async () => {
  const pdfjs = await loadPdfjsFloat32();
  const doc = await PDFDocument.load(await embeddedDoc([[["sans-400", "가"]]]));
  doc.encrypt({ userPassword: "pw-1", ownerPassword: "owner-1" });
  const bytes = await doc.save({ useObjectStreams: false });
  const t = await readPdfGlyphTable(pdfjs, bytes, { pages: [0], assets, password: "pw-1" });
  assert.deepEqual(t.fonts.flatMap((f) => f.glyphs.map((g) => g.unicode)), ["가"]);
  await assert.rejects(readPdfGlyphTable(pdfjs, bytes, { pages: [0], assets, password: "wrong" }));
});

/** 가짜 연산 목록: [연산 이름, 인자] 들. 폰트 F 하나(missingFile 은 고를 수 있다), 글자는 코드 → fontChar "c코드" */
const OPS = { save: 10, restore: 11, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, setTextRenderingMode: 38, setFont: 37, showText: 44 } as const;
function fakeWalk(ops: readonly (readonly [keyof typeof OPS, unknown?])[], paths: Record<string, unknown>, missingFile = false) {
  const objs = { has: (id: string) => id === "F" || id in paths, get: (id: string) => (id === "F" ? { name: "ABCDEF+X", missingFile } : { path: paths[id] }) };
  const fonts = new Map<string, FontAcc>();
  const counts = { float16: 0, float32: 0 };
  walk(OPS as never, { fnArray: ops.map(([o]) => OPS[o]), argsArray: ops.map(([, a]) => a ?? []) }, objs, fonts, counts, 100);
  return { counts, font: fonts.get("F")! };
}
const show = (...codes: number[]) => ["showText", [codes.map((c) => ({ originalCharCode: c, unicode: String.fromCharCode(c), width: 500, isInFont: true, fontChar: `c${c}` }))]] as const;

test("walk: q 3 Tr … Q 뒤에는 다시 보이는 글자로 모은다(폼 묶음도 되돌림)", () => {
  const p = Float32Array.of(0, 0, 0, 1, 1, 0, 4);
  const paths = { F_path_c65: p, F_path_c66: p, F_path_c67: p, F_path_c68: p };
  const { font } = fakeWalk([["setFont", ["F"]], ["save"], ["setTextRenderingMode", [3]], show(65), ["restore"], show(66),
    ["paintFormXObjectBegin"], ["setTextRenderingMode", [7]], show(67), ["paintFormXObjectEnd"], show(68)], paths);
  assert.deepEqual([...font.glyphs.keys()], [66, 68]);
});

test("walk: Float16 경로는 전역 Float16Array 를 지운 뒤에도 세고(꼴 이름으로), 모르는 꼴은 경로 null — missingFile 은 표시를 단다", () => {
  assert.ok(F16, "이 시험은 Float16Array 가 있는 Node 에서 돈다");
  const { counts, font } = fakeWalk([["setFont", ["F"]], show(65, 66, 67)], { F_path_c65: new F16!([0, 0, 0, 4]), F_path_c66: Float32Array.of(0, 0, 0, 4), F_path_c67: [0, 0, 0, 4] }, true);
  assert.deepEqual(counts, { float16: 1, float32: 1 });
  assert.equal(font.glyphs.get(67)!.path, null);
  assert.equal(font.missingFile, true);
});

test("pathFromDrawOps: DrawOPS → EmPath, 모르는 명령·잘린 배열은 null", () => {
  assert.deepEqual(pathFromDrawOps(Float32Array.of(0, 0, 0, 1, 0.5, 0, 3, 1, 1, 0.5, 0.5, 2, 0, 0, 1, 1, 2, 2, 4)), [
    ["M", 0, 0], ["L", 0.5, 0], ["Q", 1, 1, 0.5, 0.5], ["C", 0, 0, 1, 1, 2, 2], ["Z"],
  ]);
  assert.equal(pathFromDrawOps([9]), null);
  assert.equal(pathFromDrawOps([1, 0]), null);
  assert.deepEqual(pathFromDrawOps([]), []);
});
