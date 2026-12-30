// M2(4단계 선행 측정): 합친 엔진의 "글자 구하기" — 주어진 폰트 파일로 새 조각을 만든다.
//   이웃(구간 첫 글자)의 폰트가 Type 3 이면 Type 3(type3-font.mjs buildType3Font: 원본 FontMatrix·FontDescriptor 공유,
//   크기 = 원래 Tf × 구간 글자의 폭 비율 중앙값 — width-edit-run.mjs addNewFont 와 같은 계산), 아니면 pdf-lib 부분 내장.
//   부분 내장의 글리프 선택은 기본으로 locl 을 끈다(1A-2 §5.2 1번: 한국어 문맥에서 locl 이 다른 글리프를 고르는 문제).
// 폰트 파일 확인(측정 전 고정): 구간의 원래 글자 가운데 파일에 있는 글자의 PDF 폭과 파일 폭을 견준다.
//   Type 3: (PDF 폭 ÷ 파일 폭) 비율이 글자끼리 1% 넘게 다르면 거절. 그 밖: 폭 차가 1.0/1000em 을 넘으면 거절.
//   견줄 글자가 하나도 없으면 거절(확인할 수 없음). 폭이 모두 같은 글꼴끼리(한글 1000 등)는 이 확인으로 가르지 못한다.
import * as fontkit from '@cantoo/fontkit';
import { PDFName, PDFDict } from '@cantoo/pdf-lib';
import { EditRefused } from './edit-width.mjs';
import { buildType3Font } from './type3-font.mjs';

export const FILE_WIDTH_TOL_UNITS = 1.0, T3_RATIO_TOL = 0.01;
export const DEFAULT_FEATURES = { locl: false };

// src: { bytes, ps? } → fontkit 글꼴(모음 파일이면 ps 로 고름)
const faceCache = new WeakMap();
export function openFace(src) {
  if (src.face) return src.face;
  if (!faceCache.has(src.bytes)) faceCache.set(src.bytes, new Map());
  const m = faceCache.get(src.bytes);
  const key = src.ps ?? '';
  if (!m.has(key)) { const f = fontkit.create(src.bytes); m.set(key, f.fonts ? f.getFont(src.ps) : f); m.set('\u0000collection', !!f.fonts); }
  return m.get(key);
}
// 모음 파일(.ttc)인가 — fontkit·pdf-lib 는 모음이 아닌 파일에 PostScript 이름을 주면 가변 글꼴 변형 이름으로 읽어 던진다.
const isCollection = (src) => { openFace(src); return !!faceCache.get(src.bytes)?.get('\u0000collection'); };

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const faceUnits = (face, ch) => {
  const g = [...ch].length === 1 ? face.glyphForCodePoint(ch.codePointAt(0)) : null;
  return g && g.id !== 0 ? (g.advanceWidth * 1000) / face.unitsPerEm : null;
};
export const faceHas = (face, ch) => faceUnits(face, ch) !== null;

// 구간 글자(spanG: flatGlyphs 의 글자)로 폰트 파일이 그 글꼴인지 확인한다. 던지지 않는다.
export function checkFontFile(face, spanG, fonts) {
  const info = fonts.get(spanG[0].run.font);
  const type3 = info?.subtype === 'Type3';
  const pairs = [];
  for (const g of spanG) {
    const f = fonts.get(g.run.font);
    const fu = faceUnits(face, g.text);
    const pu = f?.widthOf ? f.widthOf(g.run.codes[g.gi]) : null;
    if (fu === null || pu === null || pu === undefined || !(fu > 0)) continue;
    pairs.push({ ch: g.text, pdf: pu, file: fu, ratio: pu / fu });
  }
  if (!pairs.length) return { ok: false, type3, detail: '견줄 글자가 없음(구간 글자가 폰트 파일에 없거나 폭을 모름)' };
  if (type3) {
    const r = median(pairs.map((p) => p.ratio));
    const off = pairs.find((p) => Math.abs(p.ratio / r - 1) > T3_RATIO_TOL);
    return off ? { ok: false, type3, detail: `'${off.ch}' 폭 비율 ${off.ratio.toFixed(4)} ≠ 중앙값 ${r.toFixed(4)}` } : { ok: true, type3, ratio: r, pairs };
  }
  const off = pairs.find((p) => Math.abs(p.pdf - p.file) > FILE_WIDTH_TOL_UNITS);
  return off ? { ok: false, type3, detail: `'${off.ch}' PDF 폭 ${off.pdf} ≠ 파일 폭 ${off.file.toFixed(2)}(1/1000em)` } : { ok: true, type3, ratio: 1, pairs };
}

const freeName = (fonts, stem) => { for (let k = 1; ; k++) if (!fonts.has(`${stem}${k}`)) return `${stem}${k}`; };
const fontDict = (page) => page.node.Resources().lookup(PDFName.of('Font'), PDFDict);

// 새 조각을 만들어 쪽의 Font 사전에 올린다. 반환 { name, size, kind, undo() }. 폰트 파일 확인에 실패하면 EditRefused.
export async function addNewFont(doc, page, fonts, spanG, chars, src) {
  const face = openFace(src);
  const lack = chars.filter((ch) => !faceHas(face, ch));
  if (lack.length) throw new EditRefused('glyph-missing', `폰트 파일에도 없는 글자: ${lack.join('')}`);
  const chk = checkFontFile(face, spanG, fonts);
  if (!chk.ok) throw new EditRefused('font-file-mismatch', chk.detail);
  const run0 = spanG[0].run;
  const dict = fontDict(page);
  if (chk.type3) {
    const info = fonts.get(run0.font);
    if (!info.fontMatrix) throw new EditRefused('font-unsupported', 'Type 3 이웃의 FontMatrix 를 읽지 못함');
    const descriptorRef = doc.context.lookup(info.ref, PDFDict).get(PDFName.of('FontDescriptor'));
    const t3 = buildType3Font(doc, face, chars, { fontMatrix: info.fontMatrix, descriptorRef });
    const name = freeName(fonts, 'MUT');
    dict.set(PDFName.of(name), t3.ref);
    return { name, size: run0.size * chk.ratio, kind: 'type3', ratio: chk.ratio, undo: () => dict.delete(PDFName.of(name)) };
  }
  doc.registerFontkit(fontkit);
  const added = await doc.embedFont(src.bytes, { subset: true, features: src.features ?? DEFAULT_FEATURES, ...(src.ps && isCollection(src) ? { postscriptName: src.ps } : {}) });
  added.encodeText(chars.join(''));
  const name = freeName(fonts, 'MUF');
  dict.set(PDFName.of(name), added.ref);
  await doc.flush(); // 폰트 사전(Widths·ToUnicode)을 만들어야 다시 읽을 수 있다(flush 뒤에 등록한 글자는 들어가지 않는다)
  return { name, size: run0.size, kind: 'cid', ratio: 1, undo: () => dict.delete(PDFName.of(name)) };
}
