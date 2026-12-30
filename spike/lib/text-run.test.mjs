import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContent } from './content-stream.mjs';
import { extractRuns } from './text-run.mjs';

const ops = (s) => parseContent(new Uint8Array(Buffer.from(s, 'latin1'))).ops;
const font = (over = {}) => ({ twoByte: false, toUnicode: null, widthOf: () => 500, ...over });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('Td로 옮긴 위치에서 글자가 시작하고 폭만큼 나아간다', () => {
  const [run] = extractRuns(ops('BT /F1 10 Tf 100 700 Td (AB) Tj ET'), new Map([['F1', font()]]));
  assert.equal(run.text, 'AB');
  assert.deepEqual(run.origin, [100, 700]);
  near(run.advance, 10); // 500/1000 × 10 × 2글자
  near(run.glyphOrigins[1][0], 105);
});

test('연속된 Tj는 앞 글자가 끝난 자리에서 이어진다', () => {
  const runs = extractRuns(ops('BT /F1 10 Tf 100 700 Td (A) Tj (B) Tj ET'), new Map([['F1', font()]]));
  near(runs[1].origin[0], 105);
});

test('TJ의 숫자는 왼쪽으로 당기고, 자간과 낱말 간격을 더한다', () => {
  const [run] = extractRuns(ops('BT /F1 10 Tf 1 Tc 2 Tw 0 0 Td [(A ) -100 (B)] TJ ET'), new Map([['F1', font()]]));
  // A: 5+1, 공백: 5+1+2, 숫자: +1, 이후 B 시작
  near(run.glyphOrigins[2][0], 6 + 8 + 1);
});

test('cm과 Tm이 겹쳐 적용되고 q/Q로 되돌아간다', () => {
  const runs = extractRuns(ops('q 2 0 0 2 10 20 cm BT /F1 10 Tf 1 0 0 1 5 5 Tm (A) Tj ET Q BT /F1 10 Tf 5 5 Td (A) Tj ET'), new Map([['F1', font()]]));
  assert.deepEqual(runs[0].origin, [20, 30]);
  assert.deepEqual(runs[1].origin, [5, 5]);
});

test('2바이트 코드를 대응표로 글자로 바꾼다', () => {
  const f = font({ twoByte: true, toUnicode: new Map([[1, '계'], [2, '약']]), widthOf: () => 1000 });
  const [run] = extractRuns(ops('BT /F1 12 Tf 0 0 Td <00010002> Tj ET'), new Map([['F1', f]]));
  assert.equal(run.text, '계약');
  assert.deepEqual(run.codes, [1, 2]);
  near(run.advance, 24);
});

test("T*와 '는 줄 간격만큼 내려간다", () => {
  const runs = extractRuns(ops("BT /F1 10 Tf 14 TL 0 100 Td (A) Tj T* (B) Tj (C) ' ET"), new Map([['F1', font()]]));
  assert.deepEqual(runs[1].origin, [0, 86]);
  assert.deepEqual(runs[2].origin, [0, 72]);
});

test('q 안에서 바꾼 폰트·크기가 Q 뒤에 되돌아온다', () => {
  const f2 = font({ widthOf: () => 1000 });
  const runs = extractRuns(ops('BT /F1 10 Tf 0 0 Td q /F2 20 Tf (A) Tj Q (B) Tj ET'), new Map([['F1', font()], ['F2', f2]]));
  assert.equal(runs[0].font, 'F2');
  assert.equal(runs[1].font, 'F1');
  assert.equal(runs[1].size, 10);
  near(runs[1].origin[0], 20); // F2 20pt 폭 1000 → 20 이동
  near(runs[1].advance, 5); // 복원된 F1 10pt 폭 500
});

test('q 안에서 바꾼 Tc 는 Q 뒤에 복원된다', () => {
  const runs = extractRuns(ops('BT /F1 10 Tf 0 0 Td q 3 Tc (A) Tj Q (B) Tj ET'), new Map([['F1', font()]]));
  near(runs[0].advance, 8); // 5 + 3
  near(runs[1].origin[0], 8);
  near(runs[1].advance, 5); // Tc 0 으로 복원
});

test('Ts 는 원점 y 를 올림만큼 옮긴다', () => {
  const runs = extractRuns(ops('BT /F1 10 Tf 10 100 Td 4 Ts (A) Tj ET'), new Map([['F1', font()]]));
  assert.deepEqual(runs[0].origin, [10, 104]);
});

test('Tz 는 전진량에 곱해진다', () => {
  const [run] = extractRuns(ops('BT /F1 10 Tf 50 Tz 0 0 Td (AB) Tj ET'), new Map([['F1', font()]]));
  near(run.advance, 5); // 5 × 2글자 × 0.5
  near(run.glyphOrigins[1][0], 2.5);
});

test('TD 는 줄 간격을 -ty 로 정한다', () => {
  const runs = extractRuns(ops('BT /F1 10 Tf 0 100 Td (A) Tj 0 -14 TD (B) Tj T* (C) Tj ET'), new Map([['F1', font()]]));
  assert.deepEqual(runs[1].origin, [0, 86]); // TD 자체가 -14 이동
  assert.deepEqual(runs[2].origin, [0, 72]); // TL = 14 이므로 T* 가 14 더 내려감
});

test('" 는 낱말 간격·자간을 정하고 줄을 바꾼다', () => {
  const runs = extractRuns(ops('BT /F1 10 Tf 12 TL 0 50 Td 2 1 (A ) " (A ) Tj ET'), new Map([['F1', font()]]));
  assert.deepEqual(runs[0].origin, [0, 38]);
  near(runs[0].advance, 6 + 8); // A: 5+1, 공백: 5+1+2
  near(runs[1].advance, 14); // Tw·Tc 유지
});

test('대응표 없는 2바이트 폰트의 글자는 U+FFFD', () => {
  const f = font({ twoByte: true, widthOf: () => 1000 });
  const [run] = extractRuns(ops('BT /F1 10 Tf 0 0 Td <0001> Tj ET'), new Map([['F1', f]]));
  assert.equal(run.text, '\uFFFD');
  assert.deepEqual(run.glyphTexts, ['\uFFFD']);
});

// ---- Task 5: 조용히 버리지 않기·Tz·폼 묶음·여러 스트림·쪽 회전·CropBox ----
import { PDFDocument, PDFName, PDFArray } from '@cantoo/pdf-lib';
import { extractPageRuns, pageView } from './text-run.mjs';

test('폰트를 찾지 못한 글자 명령은 버리지 않고 font-missing 으로 남기며, 이어지는 위치도 모른다고 표시한다', () => {
  const runs = extractRuns(ops('BT /F9 10 Tf 0 0 Td (AB) Tj /F1 10 Tf (C) Tj 0 -20 Td (D) Tj ET'), new Map([['F1', font()]]));
  assert.equal(runs.length, 3);
  assert.equal(runs[0].unsupported, 'font-missing');
  assert.equal(runs[0].codes.length, 2); // 바이트를 코드로 남긴다
  assert.equal(runs[1].unsupported, 'position-after-unknown');
  assert.equal(runs[2].unsupported, undefined); // Td 는 줄 시작 기준이라 위치가 다시 확정된다
  assert.deepEqual(runs[2].origin, [0, -20]);
});

test('글자 하나라도 읽지 못하면 조각에 그 이유가 붙는다 (decode 를 쓰는 폰트)', () => {
  const f = { twoByte: false, decode: (b) => [...b].map((code) => ({ code, len: 1, cid: code, text: code === 66 ? null : String.fromCharCode(code), width: 500, unsupported: code === 66 ? 'no-unicode' : undefined })) };
  const [run] = extractRuns(ops('BT /F1 10 Tf 0 0 Td (AB) Tj ET'), new Map([['F1', f]]));
  assert.equal(run.unsupported, 'no-unicode');
  assert.deepEqual(run.glyphUnsupported, [null, 'no-unicode']);
  assert.deepEqual(run.glyphTexts, ['A', '�']);
});

test('폭을 모르는 글자 뒤의 같은 줄 글자는 position-after-unknown', () => {
  const f = { twoByte: false, decode: (b) => [...b].map((code) => ({ code, len: 1, cid: code, text: 'x', width: code === 65 ? null : 500, unsupported: code === 65 ? 'width-unknown' : undefined })) };
  const runs = extractRuns(ops('BT /F1 10 Tf 0 0 Td (A) Tj (B) Tj ET'), new Map([['F1', f]]));
  assert.equal(runs[0].unsupported, 'width-unknown');
  assert.equal(runs[1].unsupported, 'position-after-unknown');
});

test('Tz 는 Tc·Tw·TJ 숫자에도 곱해지고, Tw 는 1바이트 코드 32 에만 적용된다', () => {
  const [run] = extractRuns(ops('BT /F1 10 Tf 50 Tz 2 Tc 4 Tw 0 0 Td [(A ) -100 (B)] TJ ET'), new Map([['F1', font()]]));
  // A: (5+2)×0.5=3.5, 공백: (5+2+4)×0.5=5.5, -100: 1×0.5=0.5
  near(run.glyphOrigins[1][0], 3.5);
  near(run.glyphOrigins[2][0], 9.5);
  const two = { twoByte: true, decode: (b) => [{ code: 32, len: 2, cid: 32, text: ' ', width: 500 }, { code: 65, len: 2, cid: 65, text: 'A', width: 500 }] };
  const [r2] = extractRuns(ops('BT /F1 10 Tf 4 Tw 0 0 Td <00200041> Tj ET'), new Map([['F1', two]]));
  near(r2.glyphOrigins[1][0], 5); // 2바이트 코드 32 에는 Tw 를 더하지 않는다
});

// 쪽을 하나 만든다: 폰트 F1(폭 500, WinAnsi), 내용 스트림 여러 개, 폼 묶음.
async function makePage({ contents, forms = {}, rotate = 0, crop = null, media = [0, 0, 600, 800] }) {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const page = doc.addPage(media.slice(2));
  page.node.set(PDFName.of('MediaBox'), ctx.obj(media));
  if (crop) page.node.set(PDFName.of('CropBox'), ctx.obj(crop));
  if (rotate) page.node.set(PDFName.of('Rotate'), ctx.obj(rotate));
  const fontRef = ctx.register(ctx.obj({ Type: 'Font', Subtype: 'TrueType', BaseFont: 'Foo', FirstChar: 32, Widths: Array(96).fill(500), Encoding: 'WinAnsiEncoding' }));
  page.node.setFontDictionary(PDFName.of('F1'), fontRef);
  const refs = {};
  for (const name of Object.keys(forms)) refs[name] = ctx.nextRef();
  for (const [name, f] of Object.entries(forms)) {
    const res = { XObject: Object.fromEntries((f.uses ?? []).map((u) => [u, refs[u]])) };
    if (f.ownFont) res.Font = { F2: fontRef };
    const dict = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 800], Resources: res };
    if (f.matrix) dict.Matrix = f.matrix;
    if (f.noResources) delete dict.Resources;
    ctx.assign(refs[name], ctx.stream(f.content, dict));
    page.node.setXObject(PDFName.of(name), refs[name]);
  }
  const arr = PDFArray.withContext(ctx);
  for (const c of contents) arr.push(ctx.register(ctx.stream(c)));
  page.node.set(PDFName.of('Contents'), arr);
  return page;
}

test('extractPageRuns: 여러 내용 스트림을 이어 읽는다(앞 스트림의 상태가 이어진다)', async () => {
  const page = await makePage({ contents: ['BT /F1 10 Tf 100 700 Td', '(AB) Tj ET'] });
  const { runs, dropped } = extractPageRuns(page);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].text, 'AB');
  assert.deepEqual(runs[0].origin, [100, 700]);
  assert.deepEqual(dropped, []);
});

test('extractPageRuns: 폼 묶음 안의 글자를 행렬을 적용해 읽고, 중첩·자원 상속을 따른다', async () => {
  const page = await makePage({
    contents: ['q 1 0 0 1 10 20 cm /Fm1 Do Q BT /F1 10 Tf 0 0 Td (Z) Tj ET'],
    forms: {
      Fm1: { matrix: [2, 0, 0, 2, 5, 5], content: 'BT /F2 10 Tf 1 0 0 1 3 4 Tm (A) Tj ET /Fm2 Do', uses: ['Fm2'], ownFont: true },
      Fm2: { matrix: [1, 0, 0, 1, 100, 0], content: 'BT /F2 10 Tf 0 0 Td (B) Tj ET', noResources: true },
    },
  });
  const { runs } = extractPageRuns(page);
  const byText = Object.fromEntries(runs.map((r) => [r.text, r]));
  // A: Tm(3,4) → Fm1 행렬(×2, +5) → cm(+10,+20)
  assert.deepEqual(byText.A.origin, [3 * 2 + 5 + 10, 4 * 2 + 5 + 20]);
  assert.deepEqual(byText.A.formPath, ['Fm1']);
  // B: Fm2(+100) → Fm1(×2,+5) → cm. Fm2 는 Resources 가 없어 부르는 Fm1 의 자원(F2)을 쓴다.
  assert.deepEqual(byText.B.origin, [100 * 2 + 5 + 10, 5 + 20]);
  assert.deepEqual(byText.B.formPath, ['Fm1', 'Fm2']);
  assert.deepEqual(byText.Z.origin, [0, 0]); // Q 로 되돌아옴
});

test('extractPageRuns: 폼 묶음의 순환은 한 번만 읽고 dropped 에 센다', async () => {
  const page = await makePage({
    contents: ['/Fa Do'],
    forms: { Fa: { content: 'BT /F2 10 Tf 0 0 Td (A) Tj ET /Fb Do', uses: ['Fb'], ownFont: true }, Fb: { content: '/Fa Do', uses: ['Fa'] } },
  });
  const { runs, dropped } = extractPageRuns(page);
  assert.equal(runs.length, 1);
  assert.deepEqual(dropped, [{ reason: 'form-cycle', count: 1 }]);
});

test('extractPageRuns: 읽지 못한 글자는 dropped 에 이유별 개수로 모인다', async () => {
  const page = await makePage({ contents: ['BT /F7 10 Tf 0 0 Td (ABC) Tj ET'] });
  const { dropped } = extractPageRuns(page);
  assert.deepEqual(dropped, [{ reason: 'font-missing', count: 3 }]);
});

test('pageView: CropBox 원점과 쪽 회전을 반영해 사용자 좌표를 보이는 쪽(왼쪽 위 원점, pt)으로 바꾼다', async () => {
  const p0 = await makePage({ contents: [''], crop: [50, 100, 550, 700] });
  assert.deepEqual(pageView(p0).toView([60, 650]), [10, 50]);
  const p90 = await makePage({ contents: [''], rotate: 90 }); // 600×800 → 보이는 쪽 800×600
  const v = pageView(p90);
  assert.deepEqual([v.width, v.height], [800, 600]);
  assert.deepEqual(v.toView([0, 0]), [0, 0]); // 사용자 원점(왼쪽 아래)이 90° 돌면 왼쪽 위
  assert.deepEqual(v.toView([600, 0]), [0, 600]);
  assert.deepEqual(v.toView([0, 800]), [800, 0]);
});

// Task 5 수정 1차: Type 3 글자 위치를 손으로 계산한 정답으로 시험한다(자체 Chrome fixture, Pretendard → Type 3).
// 내용 스트림: cm [.23999999 0 0 -.23999999 0 841.91998], cm [3.125 0 0 3.125 237.5 237.5] → CTM ≈ [0.75 0 0 −0.75 57 784.92],
// BT /F4 16 Tf 1 0 0 -1 8 31 Tm <CA>Tj, 13.828125 0 Td <9C>Tj, 13.828125 0 Td <02>Tj, 4.015625 0 Td <38>Tj …
// → 글자 공간 x = 8, 21.828125, 35.65625, 39.671875 (y 31) → 사용자 좌표 x = 57 + 0.75·x, y = 784.92 − 0.75·31 = 761.67.
// Chrome 은 글자마다 Td 로 다음 글자를 앞 글자의 전진폭만큼 옮기므로, 전진폭(Type 3 Widths × FontMatrix × 크기)도 Td 와 같아야 한다.
test('Type 3 글자 원점과 전진폭이 손 계산 정답과 맞는다(Chrome Pretendard fixture)', async () => {
  const { loadPdf } = await import('./pdf-io.mjs');
  const { extractPageRuns } = await import('./text-run.mjs');
  const { FIXTURE_DIR } = await import('./targets.mjs');
  const doc = await loadPdf(`${FIXTURE_DIR}/ko-chrome-pretendard.pdf`);
  const { runs, dropped } = extractPageRuns(doc.getPage(0));
  assert.deepEqual(dropped, []);
  const first = runs.slice(0, 4);
  assert.deepEqual(first.map((r) => r.fontSubtype), ['Type3', 'Type3', 'Type3', 'Type3']);
  assert.deepEqual(first.map((r) => r.text), ['계', '약', ' ', '기']);
  const sx = 0.23999999 * 3.125; // 0.74999997
  const tol = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} != ${b}`);
  const lineX = [8, 21.828125, 35.65625, 39.671875];
  first.forEach((r, k) => {
    tol(r.glyphOrigins[0][0], 237.5 * 0.23999999 + sx * lineX[k]);
    tol(r.glyphOrigins[0][1], 841.91998 - 237.5 * 0.23999999 - sx * 31);
  });
  tol(first[0].glyphAdvances[0], sx * 13.828125);
  tol(first[1].glyphAdvances[0], sx * 13.828125);
  tol(first[2].glyphAdvances[0], sx * 4.015625);
});
