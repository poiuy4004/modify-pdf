// PDF.js 글자표(4단계 C 과제 2 — 계획 개정 1 의 D3′): 판정 워커가 원본 바이트를 PDF.js 로 열어 폰트마다 쓰인 글자(코드·글·폭·윤곽)를 모은다.
// 선행 측정 spike/lib/pdf-glyph-table.mjs 의 PDF.js 쪽(childExtract)을 제품 코드로 다시 쓴 것이다(그 파일을 import 하지 않는다):
// getDocument({ disableFontFace, fontExtraProperties, cMapUrl, standardFontDataUrl }) → 모을 쪽의 getOperatorList → setFont 의 commonObjs 폰트,
// showText 글자의 originalCharCode(코드 — Identity CID 폰트면 CID)·unicode(한 코드포인트이고 trim 뒤 비지 않을 때만)·width,
// isInFont 이면 commonObjs 의 `${loadedName}_path_${fontChar}` 경로(설치본 6.5.438 pdf.mjs 의 getPathGenerator 와 같은 열쇠). 아니면 [].
// 선행 측정과 다른 점: ① 보이지 않게 찍힌 글자(Tr 3·7 — 엔진 폭 표와 같은 INVISIBLE_MODES)는 모으지 않는다 — 연산 목록의
// setTextRenderingMode 를 save/restore·폼 묶음과 함께 따라간다. ② isInFont 인데 경로 객체가 없으면 [] 가 아니라 null(모름).
// ③ 폰트마다 코드 SAMPLE_MAX_CODES 에서 자른다. Type 3 은 건너뛴다(판정하지 않는 조각). 파일 없는(missingFile) 폰트는 표시를 달아 내고
// 잇기(pdf-font-match.ts)가 뺀다.
// 경로 좌표: PDF.js 글리프 경로는 em 단위·y 위(선행 측정과 같은 꼴 — 첫 재측정에서 엔진 em 경로와 0.25‰ 안으로 확인).
import type { EmCmd, EmPath } from "../core/em-path.ts";
import { SAMPLE_MAX_CODES } from "../core/glyph-font-limits.ts";
import { INVISIBLE_MODES } from "../core/glyph-sample.ts";
import { MAX_IMAGE_PIXELS } from "../core/limits.ts";
import type { PdfFont, PdfGlyph, PdfGlyphTable } from "./pdf-font-match.ts";
import type { Pdfjs } from "./pdfjs-float32.ts";

/** cMap·표준 글꼴 자료 자리(브라우저는 같은 출처 pdfjs/ 아래 절대 주소, Node 는 node_modules/pdfjs-dist/ 아래 경로 — 끝에 "/") */
export interface PdfAssets { readonly cMapUrl: string; readonly standardFontDataUrl: string }
export interface PdfTableOptions {
  readonly pages: readonly number[]; // 0부터(samplePages)
  readonly assets: PdfAssets;
  readonly password?: string;
  readonly maxCodes?: number;
}

const DRAW: Readonly<Record<number, readonly [EmCmd[0], number]>> = { 0: ["M", 2], 1: ["L", 2], 2: ["C", 6], 3: ["Q", 4], 4: ["Z", 0] };

/** PDF.js 글리프 경로(DrawOPS 수 배열 — 0 moveTo·1 lineTo·2 curveTo·3 quadraticCurveTo·4 closePath, 설치본 pdf.mjs)를 EmPath 로. 모르는 명령·잘린 배열이면 null */
export function pathFromDrawOps(data: ArrayLike<number>): EmPath | null {
  const out: EmCmd[] = [];
  for (let i = 0; i < data.length;) {
    const spec = DRAW[data[i++]!];
    if (spec === undefined || i + spec[1] > data.length) return null;
    out.push([spec[0], ...Array.from({ length: spec[1] }, (_, k) => data[i + k]!)] as unknown as EmCmd);
    i += spec[1];
  }
  return out;
}

export interface FontAcc { readonly loadedName: string; readonly name: string | null; readonly type3: boolean; readonly missingFile: boolean; readonly glyphs: Map<number, PdfGlyph> }
export interface Counts { float16: number; float32: number }
interface ShownGlyph { readonly originalCharCode?: number; readonly unicode?: unknown; readonly width?: unknown; readonly isInFont?: boolean; readonly fontChar?: string }
export type CommonObjs = { has(id: string): boolean; get(id: string): unknown };
/** walk 가 쓰는 PDF.js 연산 번호(시험은 가짜를 넘길 수 있다) */
export type PdfOps = Pick<Pdfjs["OPS"], "save" | "restore" | "paintFormXObjectBegin" | "paintFormXObjectEnd" | "setTextRenderingMode" | "setFont" | "showText">;

/** 배열의 꼴 이름 — 전역 Float16Array 를 지운 뒤에도(PDF.js 가 그 전에 Float16 을 굳혔으면) 알아보도록 생성자가 아니라 toStringTag 로 본다 */
const arrayKind = (v: unknown): string | null => (ArrayBuffer.isView(v) ? Object.prototype.toString.call(v).slice(8, -1) : null);

/** 글자 하나의 경로: 꼴을 세고(Float16 이면 닫힌 쪽 판정은 sampleFromPdf 가), EmPath 로 */
function glyphPath(objs: CommonObjs, font: FontAcc, g: ShownGlyph, counts: Counts): EmPath | null {
  if (!g.isInFont) return [];
  const id = `${font.loadedName}_path_${g.fontChar}`;
  const arr = objs.has(id) ? (objs.get(id) as { path?: unknown } | null)?.path : undefined;
  const kind = arrayKind(arr);
  if (kind === "Float16Array") counts.float16++;
  else if (kind === "Float32Array") counts.float32++;
  else return null;
  return pathFromDrawOps(arr as ArrayLike<number>);
}

/** 쪽 하나의 연산 목록을 따라가며 보이게 찍힌 글자를 모은다(시험이 가짜 연산 목록으로 부른다) */
export function walk(OPS: PdfOps, ol: { fnArray: readonly number[]; argsArray: readonly unknown[] }, objs: CommonObjs, fonts: Map<string, FontAcc>, counts: Counts, max: number): void {
  const modes: number[] = [];
  let mode = 0, cur: FontAcc | null = null;
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], args = ol.argsArray[i] as unknown[];
    if (fn === OPS.save || fn === OPS.paintFormXObjectBegin) modes.push(mode);
    else if (fn === OPS.restore || fn === OPS.paintFormXObjectEnd) mode = modes.pop() ?? mode;
    else if (fn === OPS.setTextRenderingMode) mode = Number.isInteger(args[0]) ? (args[0] as number) & 7 : mode;
    else if (fn === OPS.setFont) {
      const ln = String(args[0]);
      if (!fonts.has(ln)) {
        const fo = objs.get(ln) as { name?: unknown; isType3Font?: unknown; missingFile?: unknown } | null;
        fonts.set(ln, { loadedName: ln, name: typeof fo?.name === "string" ? fo.name : null, type3: !!fo?.isType3Font, missingFile: !!fo?.missingFile, glyphs: new Map() });
      }
      cur = fonts.get(ln)!;
    } else if (fn === OPS.showText && cur !== null && !cur.type3 && !INVISIBLE_MODES.has(mode)) {
      for (const g of args[0] as readonly (ShownGlyph | number | null)[]) {
        if (g === null || typeof g !== "object" || typeof g.originalCharCode !== "number" || cur.glyphs.has(g.originalCharCode) || cur.glyphs.size >= max) continue;
        const u = typeof g.unicode === "string" && [...g.unicode].length === 1 && g.unicode.trim() !== "" ? g.unicode : null;
        const width = typeof g.width === "number" && Number.isFinite(g.width) ? g.width : null;
        cur.glyphs.set(g.originalCharCode, { code: g.originalCharCode, unicode: u, width, path: glyphPath(objs, cur, g, counts) });
      }
    }
  }
}

/** 원본 바이트(복사해서 넘긴다 — 호출한 쪽의 바이트는 그대로)의 글자표. 열지 못하면(암호 틀림 등) 던진다 */
export async function readPdfGlyphTable(pdfjs: Pdfjs, data: Uint8Array, o: PdfTableOptions): Promise<PdfGlyphTable> {
  const task = pdfjs.getDocument({
    data: data.slice(), verbosity: 0, disableFontFace: true, fontExtraProperties: true, cMapUrl: o.assets.cMapUrl, cMapPacked: true,
    standardFontDataUrl: o.assets.standardFontDataUrl, maxImageSize: MAX_IMAGE_PIXELS, ...(o.password === undefined ? {} : { password: o.password }),
  });
  try {
    const doc = await task.promise;
    const fonts = new Map<string, FontAcc>();
    const counts: Counts = { float16: 0, float32: 0 };
    for (const i of o.pages) {
      if (!(i >= 0 && i < doc.numPages)) continue;
      const page = await doc.getPage(i + 1);
      walk(pdfjs.OPS, await page.getOperatorList(), page.commonObjs as CommonObjs, fonts, counts, o.maxCodes ?? SAMPLE_MAX_CODES);
    }
    const out: PdfFont[] = [...fonts.values()].filter((f) => !f.type3).map((f) => ({ loadedName: f.loadedName, name: f.name, missingFile: f.missingFile, glyphs: [...f.glyphs.values()] }));
    return { fonts: out, ...counts };
  } finally {
    await task.destroy();
  }
}
