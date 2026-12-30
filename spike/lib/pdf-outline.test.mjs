// pdfGlyphOutlines(PDF.js 가 내주는 글자 윤곽) 검증: fontkit 이 이미 읽을 수 있는 fixture 에서 기존 fontkitPath 경로와 2‰ 안에서 같아야 한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as fontkit from '@cantoo/fontkit';
import { PDFName, PDFDict, PDFArray } from '@cantoo/pdf-lib';
import { pdfGlyphOutlines, pdfGlyphOutlinesDetailed, mergeOutlines, pathFromDrawOps } from './pdf-outline.mjs';
import { fontkitPath, type3Path } from './outline.mjs';
import { emDistance, charDistances, openFace } from './font-match.mjs';
import { loadPdf } from './pdf-io.mjs';
import { pageFonts } from './font-info.mjs';

const FIX = new URL('../fixtures/pdf/', import.meta.url).pathname;
const TOL = 2; // ‰ em — 작업 설명의 고정값
const usable = (s) => [...s].length === 1 && s.trim() !== '';

// 기존 방법(exp6 의 pdfSide 와 같은 규칙): 폰트 프로그램을 fontkit 으로 열어 글자 → 윤곽(em, y 위쪽). 첫 폰트의 글자를 쓴다.
async function fontkitSide(pdf) {
  const doc = await loadPdf(pdf);
  const out = new Map();
  for (const info of pageFonts(doc.getPage(0)).values()) {
    const program = fontkit.create(Buffer.from(info.fontProgram()));
    if (info.twoByte) {
      const desc = doc.context.lookup(info.ref, PDFDict).lookup(PDFName.of('DescendantFonts'), PDFArray).lookup(0, PDFDict);
      const m = desc.get(PDFName.of('CIDToGIDMap'));
      assert.ok(m === undefined || doc.context.lookup(m).decodeText?.() === 'Identity', 'CIDToGIDMap Identity 여야 비교 가능');
    }
    for (const [code, str] of info.toUnicode) {
      if (!usable(str) || out.has(str)) continue;
      const g = info.twoByte ? program.getGlyph(code) : program.glyphForCodePoint(code);
      if (!g || g.id === 0) continue;
      const k = 1 / program.unitsPerEm;
      out.set(str, fontkitPath(g).map((s) => [s[0], ...s.slice(1).map((v) => v * k)]));
    }
  }
  return out;
}

for (const id of ['ko-nanumgothic', 'ko-nanummyeongjo', 'en-times', 'ko-chrome-nanumgothic']) {
  test(`pdfGlyphOutlines: ${id} 에서 fontkit 경로와 글자마다 ${TOL}‰ 안`, async () => {
    const pdf = `${FIX}${id}.pdf`;
    const ref = await fontkitSide(pdf);
    const got = mergeOutlines(await pdfGlyphOutlines(pdf));
    const refInk = [...ref].filter(([, p]) => p.length).map(([c]) => c).sort();
    const gotInk = [...got].filter(([, p]) => p.length).map(([c]) => c).sort();
    assert.deepEqual(gotInk, refInk, '윤곽이 있는 글자 집합이 같아야 함');
    // (수정 1차) 견준 글자가 적으면 일치가 의미 없으므로 하한을 둔다(fixture 글자 수: 한글 34, en-times 26).
    assert.ok(refInk.length >= 25, `견준 글자 ${refInk.length}`);
    let max = 0;
    for (const ch of refInk) {
      const d = emDistance(got.get(ch), ref.get(ch));
      max = Math.max(max, d);
      assert.ok(d <= TOL, `${ch}: ${d.toFixed(3)}‰`);
    }
    console.log(`  ${id}: ${refInk.length}글자, 최대 거리 ${max.toFixed(4)}‰`);
  });
}

test('pdfGlyphOutlines: Type 1(ko-pretendard)의 글자 34개 모두 윤곽을 얻는다', async () => {
  const d = await pdfGlyphOutlinesDetailed(`${FIX}ko-pretendard.pdf`);
  assert.deepEqual(d.meta.map((m) => m.format), ['Type1']);
  const got = mergeOutlines(d.fonts);
  assert.equal([...got.keys()].length, 34);
  assert.ok([...got.values()].every((p) => p.length > 0));
  assert.deepEqual(d.problems, []);
});

// (수정 1차) Type 1 추출의 독립 검증: 같은 디자인의 OTF(이 PC 의 Pretendard-Regular, CFF)를 fontkit 으로 읽은 글리프와 2‰ 안.
// 하이픈은 PDF 가 문맥 대체 글리프를 썼으므로(exp6 조사, Step 2) cmap 글리프 대신 모든 글리프 중 가장 가까운 것과 견준다.
test('pdfGlyphOutlines: Type 1(ko-pretendard) 윤곽이 같은 디자인 OTF(fontkit)와 글자마다 2‰ 안', async () => {
  const got = mergeOutlines(await pdfGlyphOutlines(`${FIX}ko-pretendard.pdf`));
  const file = execFileSync('fc-list', [':postscriptname=Pretendard-Regular', 'file'], { encoding: 'utf8' }).split('\n')[0].replace(/:\s*$/, '').trim();
  const rows = charDistances(got, openFace({ file, ps: 'Pretendard-Regular' }), { searchFrom: TOL, searchCap: TOL });
  assert.ok(rows.length >= 30, `견준 글자 ${rows.length}`);
  const bad = rows.filter((r) => !(r.dBest <= TOL));
  assert.deepEqual(bad.map((r) => r.ch), [], '2‰ 를 넘는 글자');
  assert.deepEqual(rows.filter((r) => r.alt).map((r) => r.ch), ['-'], 'cmap 이 아닌 글리프로 맞춘 것은 하이픈뿐');
});

test('pdfGlyphOutlines: Type 3(ko-chrome-pretendard)는 CharProcs × FontMatrix 와 정확히 같다', async () => {
  const pdf = `${FIX}ko-chrome-pretendard.pdf`;
  const got = mergeOutlines(await pdfGlyphOutlines(pdf));
  const doc = await loadPdf(pdf);
  let n = 0;
  for (const info of pageFonts(doc.getPage(0)).values()) {
    for (const [code, str] of info.toUnicode) {
      if (!usable(str)) continue;
      const p = type3Path(doc, info.ref, code).path;
      const want = p.map((s) => (s[0] === 'Z' ? ['Z'] : [s[0], ...s.slice(1).map((v, i) => v * info.fontMatrix[i % 2 === 0 ? 0 : 3])]));
      assert.deepEqual(got.get(str), want, str);
      n++;
    }
  }
  assert.equal(n, 34);
});

test('양성 대조: 나눔고딕 PDF 윤곽을 NanumGothicBold 와 견주면 거의 모든 글자가 2‰ 를 넘는다', async () => {
  const got = mergeOutlines(await pdfGlyphOutlines(`${FIX}ko-nanumgothic.pdf`));
  const file = execFileSync('fc-list', [':postscriptname=NanumGothicBold', 'file'], { encoding: 'utf8' }).split(':')[0].trim();
  const bold = fontkit.create(readFileSync(file)).fonts.find((f) => f.postscriptName === 'NanumGothicBold');
  let over = 0, n = 0;
  for (const [ch, p] of got) {
    if (!p.length) continue;
    const g = bold.glyphForCodePoint(ch.codePointAt(0));
    const k = 1 / bold.unitsPerEm;
    const d = emDistance(p, fontkitPath(g).map((s) => [s[0], ...s.slice(1).map((v) => v * k)]));
    n++;
    if (d > TOL) over++;
  }
  console.log(`  Bold 와 2‰ 넘는 글자 ${over}/${n}`);
  assert.ok(over / n >= 0.9, `${over}/${n}`);
});

test('정밀도: Float16(PDF.js 기본)도 2‰ 안이지만 Float32 와 값이 다르다(옵션이 실제로 바뀐다)', async () => {
  const pdf = `${FIX}ko-nanumgothic.pdf`;
  const f32 = mergeOutlines(await pdfGlyphOutlines(pdf));
  const f16 = mergeOutlines(await pdfGlyphOutlines(pdf, { precision: 'f16' }));
  let max = 0, differ = 0;
  for (const [ch, p] of f32) {
    if (!p.length) continue;
    const d = emDistance(p, f16.get(ch));
    max = Math.max(max, d);
    if (JSON.stringify(p) !== JSON.stringify(f16.get(ch))) differ++;
  }
  console.log(`  Float16 대 Float32 최대 ${max.toFixed(4)}‰, 값이 다른 글자 ${differ}`);
  assert.ok(differ > 0);
  assert.ok(max <= TOL);
});

test('pathFromDrawOps: 길이 0 부분 경로(Type 1 변환의 원점 M 0 0 L 0 0)는 빼고, 닫기만 있으면 빈 경로', () => {
  assert.deepEqual(pathFromDrawOps([0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 2, 1, 1, 2, 2, 4]), [['M', 1, 1], ['L', 2, 1], ['L', 2, 2], ['Z']]);
  assert.deepEqual(pathFromDrawOps([4]), []);
  assert.deepEqual(pathFromDrawOps([0, 0, 0, 2, 0, 0, 1, 1, 1, 0, 4]), [['M', 0, 0], ['C', 0, 0, 1, 1, 1, 0], ['Z']]);
});
