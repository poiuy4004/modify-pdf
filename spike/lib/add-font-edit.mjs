// 원본 폰트 조각에 없는 글자를 새 폰트 조각으로 넣는 편집(1A exp5 의 편집 절차, 1A-2 Task 3 에서 exp12 와 함께 쓰려고 옮김).
// - editAddFont: exp5 와 같은 길(폰트 파일을 pdf-lib 로 부분 내장). 코드는 exp5 에서 그대로 옮겼다.
// - editWithType3Font: exp11 step3 과 같은 길(Chrome 인쇄 Type 3 문서에 새 글자를 Type 3 으로). 코드는 exp11 에서 옮겼고,
//   폰트 객체를 인자로 받게 한 것만 다르다(exp11 은 Pretendard Regular·Medium 을 이름으로 골랐음).
import { PDFName, PDFDict } from '@cantoo/pdf-lib';
import { readPageContent, writePageContent } from './pdf-io.mjs';
import { parseContent, serializeContent } from './content-stream.mjs';
import { pageFonts } from './font-info.mjs';
import { extractRuns } from './text-run.mjs';
import { findSpan, encodeWithExisting, codesToBytes, lineBand } from './edit.mjs';
import { buildType3Font } from './type3-font.mjs';
import * as fontkit from '@cantoo/fontkit';

const name = (v) => ({ t: 'name', v });
const number = (v) => ({ t: 'num', v });
const tf = (font, size) => ({ op: 'Tf', operands: [name(font), number(size)] });
const tj = (bytes) => ({ op: 'Tj', operands: [{ t: 'str', bytes }] });

// 새 낱말을 "원본 폰트로 쓸 수 있는 구간"과 "새 폰트가 필요한 구간"으로 나눈다.
function segment(info, text) {
  const codes = encodeWithExisting(info, text);
  const segs = [];
  [...text].forEach((ch, k) => {
    const needsNew = codes[k] === null;
    const last = segs[segs.length - 1];
    if (last && last.needsNew === needsNew) { last.text += ch; if (!needsNew) last.codes.push(codes[k]); }
    else segs.push({ needsNew, text: ch, codes: needsNew ? [] : [codes[k]] });
  });
  return segs;
}

// 글자 명령(Tj/TJ)의 내용을 글자 하나·조정값 하나씩의 토큰으로 편다.
function tokensOf(op, twoByte) {
  const step = twoByte ? 2 : 1;
  const items = op.op === 'TJ' ? op.operands[0].items : [op.operands[0]];
  const out = [];
  for (const it of items) {
    if (it.t === 'num') { out.push({ adj: it.v }); continue; }
    for (let k = 0; k + step <= it.bytes.length; k += step) {
      out.push({ code: step === 2 ? (it.bytes[k] << 8) | it.bytes[k + 1] : it.bytes[k] });
    }
  }
  return out;
}

// 토큰을 다시 글자 명령으로 묶는다. 글자가 없으면 null. 조정값이 있으면 TJ, 없으면 Tj.
function opFromTokens(tokens, twoByte) {
  if (!tokens.some((t) => t.code !== undefined)) return null;
  if (!tokens.some((t) => t.adj !== undefined)) return tj(codesToBytes(tokens.map((t) => t.code), twoByte));
  const items = [];
  let buf = [];
  const flush = () => { if (buf.length) { items.push({ t: 'str', bytes: codesToBytes(buf, twoByte) }); buf = []; } };
  for (const t of tokens) {
    if (t.adj !== undefined) { flush(); items.push(number(t.adj)); } else buf.push(t.code);
  }
  flush();
  return { op: 'TJ', operands: [{ t: 'arr', items }] };
}

// 한 조각 안의 구간 [lo, hi] 글자를 빼고, 앞·뒤 글자는 조정값을 보존한 채 남긴다.
// inner[j] 는 구간의 j 번째 글자(0부터) 바로 뒤, 구간 안쪽에 있던 조정값의 합(없으면 0). 마지막 글자 뒤 조정값은 뒤쪽에 남는다.
function splitAround(op, twoByte, lo, hi) {
  const toks = tokensOf(op, twoByte);
  const glyphPos = toks.map((t, i) => (t.code !== undefined ? i : -1)).filter((i) => i >= 0);
  const loAt = glyphPos[lo];
  const hiAt = glyphPos[hi];
  const inner = [];
  for (let j = lo; j < hi; j++) {
    inner.push(toks.slice(glyphPos[j] + 1, glyphPos[j + 1]).reduce((s, t) => s + (t.adj ?? 0), 0));
  }
  return { before: opFromTokens(toks.slice(0, loAt), twoByte), after: opFromTokens(toks.slice(hiAt + 1), twoByte), inner };
}

// 글자 묶음(바이트 조각 목록)을 Tj 로, 조정값이 있으면 TJ 로 만든다. adjAfter[k] 는 k 번째 글자 뒤 조정값.
function showWithAdj(chunks, adjAfter) {
  if (!adjAfter.some((v) => v)) return tj(Uint8Array.from(chunks.flatMap((c) => [...c])));
  const items = [];
  chunks.forEach((c, k) => {
    items.push({ t: 'str', bytes: c });
    if (adjAfter[k]) items.push(number(adjAfter[k]));
  });
  return { op: 'TJ', operands: [{ t: 'arr', items }] };
}

// 새 낱말의 글자마다 "그 글자 뒤" TJ 조정값(1000분율, 양수 = 왼쪽으로). fontkit layout 의 xAdvance − advanceWidth 를 쓴다.
// 글리프 수가 글자 수와 다르면(합자 등) 던진다. record.kernAdj 에 기록.
function kernAdj(face, text, features, record) {
  const r = face.layout(text, features ?? []);
  if (r.glyphs.length !== [...text].length) throw new Error(`배치 글리프 수 ${r.glyphs.length} ≠ 글자 수`);
  const adj = r.positions.map((p, k) => -((p.xAdvance - r.glyphs[k].advanceWidth) * 1000) / face.unitsPerEm);
  record.kernAdj = adj;
  return adj;
}

// exp5 의 편집. doc(쪽 1)에서 find 를 replace 로 바꾸고, 원본에 없는 글자는 fontBytes(묶음이면 faceName 얼굴)를 부분 내장한
// 새 폰트(newFontName)로 찍는다. 쪽 내용은 고쳐 쓰지만 저장은 하지 않는다. 던지면 호출한 쪽이 ERROR 로 기록한다.
// control: 같은 글자를 새 폰트로 다시 찍는 대조 모드, rawRatio: 비 Type 3 에도 폭 비율 중앙값을 크기에 씀(조사용).
// faceName: 폰트 묶음이면 PostScript 이름. 가변 폰트이면 이름 있는 인스턴스(예: 'Regular')를 줄 수 있다 — pdf-lib embedFont 의
// postscriptName 으로 넘어가 fontkit.create(bytes, 그 값) → getFont → getVariation 이 된다
// (@cantoo/pdf-lib cjs/core/embedders/CustomFontEmbedder.js·@cantoo/fontkit dist/main.cjs create/getFont 에서 확인).
// fontFeatures: pdf-lib embedFont 의 features(→ fontkit layout 의 기능 켜기/끄기, 예 { locl: false }). 기본 undefined = fontkit 기본 기능.
// kern: 참이면 새 낱말을 fontkit 으로 배치했을 때의 위치 조정(GPOS 쌍 커닝 등, xAdvance − advanceWidth)을 TJ 조정값으로 넣는다
//   (수정 2차 커닝 대조용). 기본 거짓 = 이전과 같음(글자 수가 같을 때만 원래 조정값을 옮김).
// 반환: { record(exp5 결과 칸들), notes, first(첫 조각) }
export async function editAddFont(doc, { find, replace, fontBytes, faceName, control = false, rawRatio = false, newFontName = 'MPF1', fontFeatures, kern = false }) {
  const record = {};
  const notes = [];
  const page = doc.getPage(0);
  const fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  const runs = extractRuns(parsed.ops, fonts);
  const span = findSpan(runs, find);
  if (!span) throw new Error(`"${find}"을 찾지 못함`);
  const runIdxs = [...new Set(span.map((s) => s.runIndex))];
  const first = runs[runIdxs[0]];
  const last = runs[runIdxs[runIdxs.length - 1]];
  const info = fonts.get(first.font);
  record.path = runIdxs.length === 1 ? 'single' : 'multi';

  // 새 낱말 중 원본에 없는 글자
  const segs = record.path === 'single' && !control ? segment(info, replace) : [{ needsNew: true, text: replace, codes: [] }];
  // 새 글자 = 이 쪽의 어느 원본 폰트에도 없는 글자(측정). single 경로는 구간 폰트 기준 분할 결과와도 같아야 한다.
  const absent = (ch) => [...fonts.values()].every((fi) => encodeWithExisting(fi, ch)[0] === null);
  record.newChars = [...replace].filter(absent).join('');
  if (!control && record.path === 'single' && segs.filter((s) => s.needsNew).map((s) => s.text).join('') !== [...replace].filter((ch) => encodeWithExisting(info, ch)[0] === null).join('')) throw new Error('구간 분할과 측정한 새 글자가 어긋남');
  if (!control && !record.newChars) throw new Error('새 글자가 전부 원본 폰트에 있음: 이 실험의 전제가 깨짐(시험 문장을 확인할 것)');

  const added = await doc.embedFont(fontBytes, { subset: true, postscriptName: faceName, ...(fontFeatures ? { features: fontFeatures } : {}) });
  const face = fontkit.create(fontBytes, faceName);
  const upem = face.unitsPerEm;

  // 새 폰트의 Tf 크기. 구간의 원래 글자들 중 폰트 파일에 있는 글자마다
  //   비율 = (원본 PDF 의 정규화된 전진폭 widthOf/1000) / (폰트 파일의 advanceWidth/upem)
  // 을 구한다. 원본이 Type3 일 때만 newSize = 원래 Tf 크기 × 비율의 중앙값으로 쓴다(글리프 공간·FontMatrix 가 실제 크기를 정하므로).
  // Type3 이 아니면 PDF 정의상 Tf 크기가 곧 em 크기이므로 newSize = 원래 Tf 크기이고, 비율은 진단용으로만 기록한다
  // (1 에서 1% 넘게 벗어나면 notes 에 남긴다). rawRatio 는 비 Type3 에도 비율을 쓰는 조사용 스위치다.
  const ratios = [];
  const fontMatchParts = [];
  let maxDiffUnits = 0; // 원본 PDF 폭과 폰트 파일 폭의 최대 차이(1000분율 단위)
  for (const g of span) {
    const rr = runs[g.runIndex];
    const ch = rr.glyphTexts[g.glyphIndex];
    const adv = face.glyphForCodePoint(ch.codePointAt(0)).advanceWidth;
    if (!adv || ch.length !== 1) continue;
    const pdfAdv = fonts.get(rr.font).widthOf(rr.codes[g.glyphIndex]);
    maxDiffUnits = Math.max(maxDiffUnits, Math.abs(pdfAdv - (adv * 1000) / upem));
    ratios.push(pdfAdv / 1000 / (adv / upem));
    fontMatchParts.push(`"${ch}" PDF ${pdfAdv.toFixed(3)} / 파일 ${((adv * 1000) / upem).toFixed(3)}`);
  }
  if (!ratios.length) throw new Error('폰트 파일에서 원래 글자를 하나도 찾지 못해 크기를 유도할 수 없음');
  const sorted = [...ratios].sort((x, y) => x - y);
  const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  const useRatio = !!info.fontMatrix || rawRatio;
  const ratio = useRatio ? median : 1;
  if (Math.abs(median - 1) > 0.01 && !info.fontMatrix) notes.push(`진단: 폭 비율 중앙값 ${median.toFixed(4)} 가 1 에서 1% 넘게 벗어남(폰트 파일이 같은 폰트가 아닐 수 있음). 크기는 바꾸지 않음`);
  record.maxWidthDiffUnits = maxDiffUnits;
  record.ratioMedian = median;
  record.fontMatch = fontMatchParts.join(', ');
  record.ratios = ratios;
  if (sorted[sorted.length - 1] / sorted[0] > 1.01) notes.push(`글자별 폭 비율이 1% 넘게 다름(같은 폰트가 아닐 수 있음): ${ratios.map((v) => v.toFixed(4)).join(', ')}`);
  const newSize = first.size * ratio;
  record.sizeCalc = `${first.size} × 비율 ${ratio.toFixed(5)}(${useRatio ? '측정 중앙값 사용' : 'Type3 아님: 크기=Tf 그대로, 비율은 진단용'}, 측정 중앙값 ${median.toFixed(5)}, 최대 폭 차이 ${maxDiffUnits.toFixed(3)}/1000 em) = ${newSize.toFixed(5)}${info.fontMatrix ? ` (Type3 FontMatrix[0]=${info.fontMatrix[0]}, upem=${upem})` : ''}`;

  page.node.Resources().lookup(PDFName.of('Font'), PDFDict).set(PDFName.of(newFontName), added.ref);

  // 새 낱말의 폭 차이(pt): 새 글자 폭 합 - 원래 구간의 글자 폭 합. 뒤 글자 밀기는 이 실험 범위 밖.
  const oldWidth = span.reduce((s, g) => s + runs[g.runIndex].glyphAdvances[g.glyphIndex], 0);
  const ptPerUnit = first.glyphWidths[span[0].glyphIndex] / ((info.widthOf(first.codes[span[0].glyphIndex]) / 1000) * first.size);
  const newWidth = face.layout(replace).glyphs.reduce((s, g) => s + (g.advanceWidth / upem) * newSize, 0);
  record.widthDiffPt = newWidth * ptPerUnit - oldWidth;

  // 새 낱말을 찍는 명령들. 원래 구간 안쪽의 TJ 조정값은 글자 수가 같을 때만 글자 순번대로 옮긴다
  // (같은 폭의 글자라면 원본 조판기가 넣은 반올림 보정이 그대로 맞는다). 글자 수가 다르면 버린다.
  const newOps = [];
  const emit = (spanAdj) => {
    let g = 0; // 새 낱말에서 지금까지 내보낸 글자 수
    for (const s of segs) {
      const chars = [...s.text];
      let chunks;
      if (s.needsNew) {
        const raw = added.encodeText(s.text).asBytes();
        if (raw.length !== chars.length * 2) throw new Error(`새 폰트 글자 수가 다름(합자?): ${s.text}`);
        chunks = chars.map((_, k) => raw.slice(k * 2, k * 2 + 2));
      } else chunks = s.codes.map((c) => codesToBytes([c], info.twoByte));
      const adj = chars.map((_, k) => spanAdj?.[g + k] ?? 0);
      g += chars.length;
      newOps.push(tf(s.needsNew ? newFontName : first.font, s.needsNew ? newSize : first.size), showWithAdj(chunks, adj));
    }
  };

  if (record.path === 'single') {
    const op = parsed.ops[first.opIndex];
    if (op.op !== 'Tj' && op.op !== 'TJ') throw new Error(`이 실험이 다루지 않는 글자 명령: ${op.op}`);
    const { before, after, inner } = splitAround(op, info.twoByte, span[0].glyphIndex, span[span.length - 1].glyphIndex);
    const sameCount = [...replace].length === span.length;
    record.keptAdj = sameCount && op.op === 'TJ' && !kern ? inner.filter((v) => v).length : 0;
    emit(kern ? kernAdj(face, replace, fontFeatures, record) : sameCount ? inner : null);
    const seq = [...(before ? [before] : []), ...newOps, tf(first.font, first.size), ...(after ? [after] : [])];
    op.removed = true;
    parsed.ops.splice(first.opIndex + 1, 0, ...seq);
  } else {
    emit(kern ? kernAdj(face, replace, fontFeatures, record) : null);
    // 구간이 조각을 통째로 덮는지 확인한다.
    for (const ri of runIdxs) {
      if (span.filter((s) => s.runIndex === ri).length !== runs[ri].codes.length) throw new Error('구간이 글자 조각의 일부만 걸침');
    }
    for (const ri of runIdxs) {
      const op = parsed.ops[runs[ri].opIndex];
      if (op.op !== 'Tj' && op.op !== 'TJ') throw new Error(`이 실험이 다루지 않는 글자 명령: ${op.op}`);
      op.removed = true;
    }
    parsed.ops.splice(first.opIndex + 1, 0, ...newOps, tf(last.font, last.size));
  }
  writePageContent(page, serializeContent(parsed));
  return { record, notes, first };
}

// exp11 step3 의 편집(Chrome 은 글자마다 Tj 이므로 multi 경로): 구간 조각의 글자 명령을 지우고 첫 조각 자리에 새 글자를
// Type 3 로 찍은 뒤 마지막 조각의 Tf 로 되돌린다. 새 글자 크기는 exp5 와 같이 폭 비율 중앙값(Type 3 이웃)으로 유도한다.
// ratioFace: 크기 유도에 쓸 폰트(exp11 은 늘 Pretendard Regular), insertFace: Type 3 윤곽을 만들 폰트. 둘 다 fontkit 폰트 객체.
// 원본 Type 3 의 FontMatrix 를 그대로 쓰고 원본이 함께 쓰는 FontDescriptor 를 공유한다(Chrome 과 같은 모양).
// 반환: { newSize, ratios, fontMatrix, band(150dpi 줄 띠) }. 쪽 내용은 고쳐 쓰지만 저장은 하지 않는다.
export function editWithType3Font(doc, { find, replace, ratioFace, insertFace, newFontName = 'MPT3' }) {
  const page = doc.getPage(0);
  const fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  const runs = extractRuns(parsed.ops, fonts);
  const span = findSpan(runs, find);
  if (!span) throw new Error(`"${find}"을 찾지 못함`);
  const runIdxs = [...new Set(span.map((s) => s.runIndex))];
  if (runIdxs.length < 2) throw new Error('이 fixture 는 multi 경로여야 함(Chrome 은 글자마다 Tj)');
  for (const ri of runIdxs) if (span.filter((s) => s.runIndex === ri).length !== runs[ri].codes.length) throw new Error('구간이 글자 조각의 일부만 걸침');
  const first = runs[runIdxs[0]], last = runs[runIdxs.at(-1)];
  const info = fonts.get(first.font);
  if (info.subtype !== 'Type3' || !info.fontMatrix) throw new Error('이웃 폰트가 Type 3 이 아님');
  const ratios = span.map((g) => {
    const rr = runs[g.runIndex], ch = rr.glyphTexts[g.glyphIndex];
    return fonts.get(rr.font).widthOf(rr.codes[g.glyphIndex]) / 1000 / (ratioFace.glyphForCodePoint(ch.codePointAt(0)).advanceWidth / ratioFace.unitsPerEm);
  }).sort((x, y) => x - y);
  const median = ratios.length % 2 ? ratios[(ratios.length - 1) / 2] : (ratios[ratios.length / 2 - 1] + ratios[ratios.length / 2]) / 2;
  const newSize = first.size * median;
  const descriptorRef = doc.context.lookup(info.ref, PDFDict).get(PDFName.of('FontDescriptor'));
  const t3 = buildType3Font(doc, insertFace, replace, { fontMatrix: info.fontMatrix, descriptorRef });
  page.node.Resources().lookup(PDFName.of('Font'), PDFDict).set(PDFName.of(newFontName), t3.ref);
  const bytes = Uint8Array.from([...replace].map((c) => t3.codeOf(c)));
  for (const ri of runIdxs) parsed.ops[runs[ri].opIndex].removed = true;
  parsed.ops.splice(first.opIndex + 1, 0,
    { op: 'Tf', operands: [{ t: 'name', v: newFontName }, { t: 'num', v: newSize }] },
    { op: 'Tj', operands: [{ t: 'str', bytes }] },
    { op: 'Tf', operands: [{ t: 'name', v: last.font }, { t: 'num', v: last.size }] });
  writePageContent(page, serializeContent(parsed));
  return { newSize, ratios, fontMatrix: info.fontMatrix, band: lineBand(first, page.getSize().height, 150) };
}
