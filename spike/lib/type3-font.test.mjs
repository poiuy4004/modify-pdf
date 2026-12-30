// buildType3Font 시험(1A-2 Task 2 Step 2). 고정 기준: 필수 키, pdftotext 가 글자를 읽음(ToUnicode),
// 폭 = 원 폰트 전진폭(1/1000 em 안), type3Path 로 다시 읽은 윤곽 = 원 윤곽(compareOutlines 2‰ 이하).
// 추가: Chrome 이 인쇄한 Type 3(ko-chrome-pretendard-new.pdf)의 CharProcs·FontBBox 를 같은 글자로 다시 만들면 글자 그대로 같아야 한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import * as fontkit from '@cantoo/fontkit';
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFStream } from '@cantoo/pdf-lib';
import { buildType3Font, charProcSource, chromeFontMatrix } from './type3-font.mjs';
import { type3Path, fontkitPath, compareOutlines } from './outline.mjs';
import { loadPdf, decodeStream, savePdf } from './pdf-io.mjs';
import { pageFonts } from './font-info.mjs';
import { findFontFile, OUT_DIR, FIXTURE_DIR } from './targets.mjs';

const PRETENDARD = fontkit.create(readFileSync(findFontFile('Pretendard', 'Regular')));
const NANUM = fontkit.create(readFileSync(findFontFile('Nanum Gothic', 'Regular')), 'NanumGothic');
const TMP = join(OUT_DIR, 'type3-font-test');
mkdirSync(TMP, { recursive: true });
const CHARS = '해지 계약A';
const OUTLINE_LIMIT_PERMILLE = 2;
const WIDTH_LIMIT_PERMILLE = 1;

// font 의 글자로 Type 3 폰트를 넣은 한 쪽 문서(글자를 실제로 찍음)를 만든다.
async function makeDoc(font, chars, opts) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 200]);
  const t3 = buildType3Font(doc, font, chars, opts);
  page.node.setFontDictionary(PDFName.of('T3'), t3.ref);
  const hex = [...chars].map((c) => t3.codeOf(c).toString(16).padStart(2, '0')).join('');
  page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(`BT /T3 20 Tf 1 0 0 1 20 100 Tm <${hex}> Tj ET`)));
  return { doc, page, t3 };
}

// type3Path(글리프 공간) → 폰트 단위(y 위쪽)로 되돌린다.
function toFontUnits(path, font, fm) {
  const kx = font.unitsPerEm * fm[0], ky = font.unitsPerEm * fm[3];
  return path.map((s) => (s[0] === 'Z' ? s : [s[0], ...s.slice(1).map((v, i) => (i % 2 === 0 ? v * kx : v * ky))]));
}

test('필수 키: Type3 사전의 키와 FontMatrix·Encoding/Differences·Widths·ToUnicode·CharProcs', async () => {
  const { doc, t3 } = await makeDoc(PRETENDARD, CHARS);
  const d = doc.context.lookup(t3.ref, PDFDict);
  for (const k of ['Type', 'Subtype', 'FontBBox', 'FontMatrix', 'CharProcs', 'Encoding', 'FirstChar', 'LastChar', 'Widths', 'ToUnicode', 'FontDescriptor']) {
    assert.ok(d.has(PDFName.of(k)), `${k} 없음`);
  }
  assert.equal(d.lookup(PDFName.of('Subtype'), PDFName).decodeText(), 'Type3');
  const fm = d.lookup(PDFName.of('FontMatrix'), PDFArray).asArray().map((n) => n.asNumber());
  assert.deepEqual(fm, chromeFontMatrix(PRETENDARD));
  assert.ok(d.lookup(PDFName.of('Encoding'), PDFDict).has(PDFName.of('Differences')));
  const procs = d.lookup(PDFName.of('CharProcs'), PDFDict);
  // 글자마다 CharProc 하나 + 코드 0 의 .notdef(g0)
  assert.equal(procs.keys().length, new Set(CHARS).size + 1);
  const info = [...pageFonts(doc.getPage(0)).values()][0];
  for (const ch of new Set(CHARS)) assert.equal(info.toUnicode.get(t3.codeOf(ch)), ch);
  assert.throws(() => t3.codeOf('없'), /없는 글자/);
});

test('pdftotext 가 Type 3 글자를 읽는다(ToUnicode)', async () => {
  for (const [name, font] of [['pretendard', PRETENDARD], ['nanum', NANUM]]) {
    const { doc } = await makeDoc(font, CHARS);
    const p = join(TMP, `read-${name}.pdf`);
    await savePdf(doc, p);
    const text = execFileSync('pdftotext', [p, '-'], { encoding: 'utf8' });
    assert.ok(text.includes('해지 계약A'), `${name}: ${JSON.stringify(text)}`);
  }
});

test('폭: Widths × FontMatrix 가 원 폰트 전진폭과 1/1000 em 안에서 같다', async () => {
  for (const font of [PRETENDARD, NANUM]) {
    const { doc, t3 } = await makeDoc(font, CHARS);
    const info = [...pageFonts(doc.getPage(0)).values()][0];
    for (const ch of new Set(CHARS)) {
      const want = (font.glyphForCodePoint(ch.codePointAt(0)).advanceWidth / font.unitsPerEm) * 1000;
      const got = info.widthOf(t3.codeOf(ch)); // font-info.mjs: Widths × FontMatrix[0] × 1000
      assert.ok(Math.abs(got - want) <= WIDTH_LIMIT_PERMILLE, `${font.postscriptName} ${ch}: ${got} / ${want}`);
    }
  }
});

test('윤곽: type3Path 로 다시 읽은 윤곽이 원 윤곽과 2‰ 이하(양성 대조: 다른 글자는 넘는다)', async () => {
  for (const font of [PRETENDARD, NANUM]) {
    const fm = chromeFontMatrix(font);
    const { doc, t3 } = await makeDoc(font, CHARS);
    const upem = font.unitsPerEm;
    const opts = { step: upem / 2000, cell: upem / 40, curveSteps: null };
    for (const ch of new Set(CHARS.replace(' ', ''))) {
      const back = toFontUnits(type3Path(doc, t3.ref, t3.codeOf(ch)).path, font, fm);
      const orig = fontkitPath(font.glyphForCodePoint(ch.codePointAt(0)));
      const r = compareOutlines(back, orig, upem, opts);
      assert.ok(r.maxPermille <= OUTLINE_LIMIT_PERMILLE, `${font.postscriptName} ${ch}: ${r.maxPermille}‰`);
    }
    // 양성 대조(일부러 틀림): '해' 의 윤곽을 '지' 와 비교하면 기준을 넘어야 한다.
    const wrong = compareOutlines(toFontUnits(type3Path(doc, t3.ref, t3.codeOf('해')).path, font, fm), fontkitPath(font.glyphForCodePoint('지'.codePointAt(0))), upem, opts);
    assert.ok(wrong.maxPermille > OUTLINE_LIMIT_PERMILLE, `양성 대조가 걸리지 않음: ${wrong.maxPermille}‰`);
  }
});

test('Chrome 관례: Chrome 이 인쇄한 Type 3 의 CharProc·폭·FontBBox 를 같은 글자로 다시 만들면 같다', async (t) => {
  const fm = chromeFontMatrix(PRETENDARD);
  let procsCompared = 0, fontsCompared = 0;
  for (const file of ['ko-chrome-pretendard.pdf', 'ko-chrome-pretendard-new.pdf']) {
  const chrome = await loadPdf(join(FIXTURE_DIR, file));
  for (const info of pageFonts(chrome.getPage(0)).values()) {
    if (info.subtype !== 'Type3') continue;
    const d = chrome.context.lookup(info.ref, PDFDict);
    assert.deepEqual(info.fontMatrix, fm);
    const procs = d.lookup(PDFName.of('CharProcs'), PDFDict);
    for (const key of procs.keys()) {
      const gid = parseInt(key.decodeText().slice(1), 16);
      const theirs = Buffer.from(decodeStream(procs.lookup(key, PDFStream))).toString('latin1');
      assert.equal(charProcSource(PRETENDARD, PRETENDARD.getGlyph(gid), fm), theirs, `g${gid.toString(16)}`);
      procsCompared++;
    }
    // 같은 글자 묶음으로 만든 우리 폰트의 FontBBox 가 Chrome 의 것과 같은가(코드 0 의 .notdef 포함)
    const chars = [...info.toUnicode.values()];
    const doc = await PDFDocument.create();
    const t3 = buildType3Font(doc, PRETENDARD, chars.join(''));
    const ours = doc.context.lookup(t3.ref, PDFDict).lookup(PDFName.of('FontBBox'), PDFArray).asArray().map((n) => n.asNumber());
    const theirs = d.lookup(PDFName.of('FontBBox'), PDFArray).asArray().map((n) => n.asNumber());
    assert.deepEqual(ours, theirs, `FontBBox ${info.resName}`);
    const oursInfo = { widthOf: (c) => doc.context.lookup(t3.ref, PDFDict).lookup(PDFName.of('Widths'), PDFArray).lookup(c).asNumber() };
    for (const [code, ch] of info.toUnicode) assert.equal(oursInfo.widthOf(t3.codeOf(ch)) * fm[0] * 1000, info.widthOf(code), `폭 ${ch}`);
    fontsCompared++;
  }
  }
  t.diagnostic(`CharProc ${procsCompared}개, 폰트 ${fontsCompared}개 비교`);
  assert.ok(procsCompared >= 20 && fontsCompared >= 10, `비교 수 ${procsCompared}/${fontsCompared}`);
});
