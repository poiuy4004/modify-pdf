import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseToUnicode } from './font-info.mjs';

const cmap = (body) => new Uint8Array(Buffer.from(`begincmap\n${body}\nendcmap`, 'latin1'));

test('bfchar를 읽는다', () => {
  const m = parseToUnicode(cmap('2 beginbfchar\n<0001> <ACC4>\n<0002> <C57D>\nendbfchar'));
  assert.equal(m.get(1), '계');
  assert.equal(m.get(2), '약');
});

test('bfrange의 연속 형식을 읽는다', () => {
  const m = parseToUnicode(cmap('1 beginbfrange\n<0010> <0012> <0041>\nendbfrange'));
  assert.deepEqual([m.get(0x10), m.get(0x11), m.get(0x12)], ['A', 'B', 'C']);
});

test('bfrange의 배열 형식을 읽는다', () => {
  const m = parseToUnicode(cmap('1 beginbfrange\n<0020> <0021> [<AC00> <B098>]\nendbfrange'));
  assert.deepEqual([m.get(0x20), m.get(0x21)], ['가', '나']);
});

test('한 코드가 여러 글자로 풀리는 경우를 읽는다', () => {
  const m = parseToUnicode(cmap('1 beginbfchar\n<0005> <00660069>\nendbfchar'));
  assert.equal(m.get(5), 'fi');
});

// ---- 폭 해석 (수정 1차) ----
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFNumber, PDFString } from '@cantoo/pdf-lib';
import { parseCidWidths, pageFonts } from './font-info.mjs';
import { loadPdf } from './pdf-io.mjs';

const FIX = new URL('../fixtures/pdf/', import.meta.url).pathname;
const arrOf = (items) => PDFDocument.create().then((d) => d.context.obj(items));

test('parseCidWidths: "c [w1 w2 …]" 형식', async () => {
  const m = parseCidWidths(await arrOf([1, [280], 14, [363, 303]]));
  assert.deepEqual([m.get(1), m.get(14), m.get(15), m.get(2)], [280, 363, 303, undefined]);
});

test('parseCidWidths: "c처음 c끝 w" 형식', async () => {
  const m = parseCidWidths(await arrOf([17, 19, 606]));
  assert.deepEqual([m.get(16), m.get(17), m.get(18), m.get(19), m.get(20)], [undefined, 606, 606, 606, undefined]);
});

test('parseCidWidths: 두 형식이 섞인 경우', async () => {
  const m = parseCidWidths(await arrOf([1, [280], 17, 23, 606, 36, [672], 66, [545, 0, 484], 79, 80, 606]));
  assert.deepEqual(
    [m.get(1), m.get(17), m.get(23), m.get(36), m.get(66), m.get(67), m.get(68), m.get(79), m.get(80), m.get(81)],
    [280, 606, 606, 672, 545, 0, 484, 606, 606, undefined],
  );
});

test('Type0 실제 문서: 나눔고딕 (Chrome)', async () => {
  const page = (await loadPdf(`${FIX}ko-chrome-nanumgothic.pdf`)).getPages()[0];
  const f = [...pageFonts(page).values()][0];
  assert.equal(f.twoByte, true);
  assert.equal(f.encoding, 'Identity-H');
  assert.equal(f.widthsKnown, true);
  // W 배열·DW 를 사전에서 직접 읽어 기대값을 구한다 (독립 경로). W 에 없는 코드는 DW 를 쓴다.
  const desc = page.doc.context.lookup(f.ref, PDFDict).lookup(PDFName.of('DescendantFonts'), PDFArray).lookup(0, PDFDict);
  const W = desc.lookup(PDFName.of('W'), PDFArray);
  const DW = desc.lookup(PDFName.of('DW'), PDFNumber).asNumber();
  const direct = (code) => {
    for (let k = 0; k < W.size(); ) {
      const first = W.lookup(k, PDFNumber).asNumber();
      const second = W.lookup(k + 1);
      if (second instanceof PDFArray) {
        if (code >= first && code < first + second.size()) return second.lookup(code - first, PDFNumber).asNumber();
        k += 2;
      } else {
        if (code >= first && code <= second.asNumber()) return W.lookup(k + 2, PDFNumber).asNumber();
        k += 3;
      }
    }
    return undefined;
  };
  const codeOf = (ch) => [...f.toUnicode].find(([, c]) => c === ch)[0];
  // '계' 는 이 문서의 W 에 없어 DW 로 풀린다.
  const gye = codeOf('계');
  assert.equal(direct(gye), undefined);
  assert.equal(f.widthOf(gye), DW);
  // 'C' 는 W 의 "36 [672]" 항목에 있다.
  assert.equal(direct(codeOf('C')), 672);
  assert.equal(f.widthOf(codeOf('C')), 672);
});

test('Type0: W 없이 DW 만 있으면 widthsKnown 은 false', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const desc = ctx.obj({ Type: 'Font', Subtype: 'CIDFontType2', DW: 700 });
  const dict = ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'X', Encoding: 'Identity-H', DescendantFonts: [ctx.register(desc)] });
  const page = doc.addPage();
  page.node.setFontDictionary?.(PDFName.of('F1'), ctx.register(dict));
  const f = pageFonts(page).get('F1');
  assert.equal(f.widthsKnown, false);
  assert.equal(f.widthOf(5), 700);
});

test('Type3 실제 문서: widthOf 는 1000분율, fontMatrix 를 노출한다 (Chrome Pretendard)', async () => {
  const page = (await loadPdf(`${FIX}ko-chrome-pretendard.pdf`)).getPages()[0];
  const fonts = [...pageFonts(page).values()];
  assert.equal(fonts.length, 18);
  const f = fonts.find((x) => [...(x.toUnicode ?? [])].some(([, ch]) => /[가-힣]/.test(ch)));
  assert.ok(f, '한글 글자가 있는 Type3 폰트를 찾지 못함');
  assert.equal(f.subtype, 'Type3');
  assert.deepEqual(f.fontMatrix, [0.00048828125, 0, 0, -0.00048828125, 0, 0]);
  const [code] = [...f.toUnicode].find(([, ch]) => /[가-힣]/.test(ch));
  // 사전의 /Widths 와 /FontMatrix 를 직접 읽어 기대값을 계산한다.
  const dict = page.doc.context.lookup(f.ref, PDFDict);
  const raw = dict.lookup(PDFName.of('Widths'), PDFArray).lookup(code - dict.lookup(PDFName.of('FirstChar'), PDFNumber).asNumber(), PDFNumber).asNumber();
  const m0 = dict.lookup(PDFName.of('FontMatrix'), PDFArray).lookup(0, PDFNumber).asNumber();
  assert.ok(raw > 0);
  assert.equal(f.widthOf(code), raw * m0 * 1000);
  assert.ok(f.widthOf(code) > 800 && f.widthOf(code) <= 1000, `전각 글자 폭이 1000분율 범위여야 함: ${f.widthOf(code)}`);
});

test('Type3: FontMatrix 가 없으면 던지지 않고 widthsKnown 은 false', async () => {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const dict = ctx.obj({ Type: 'Font', Subtype: 'Type3', FirstChar: 0, LastChar: 0, Widths: [2048] });
  const page = doc.addPage();
  page.node.setFontDictionary?.(PDFName.of('F1'), ctx.register(dict));
  const f = pageFonts(page).get('F1');
  assert.equal(f.widthsKnown, false);
  assert.equal(f.fontMatrix, null);
});

// ---- Task 5: Type0 인코딩·단순 폰트 글자·읽지 못한 폰트 ----
async function fontPage(fontObj, extra = {}) {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const page = doc.addPage();
  const build = typeof fontObj === 'function' ? fontObj(ctx) : ctx.obj(fontObj);
  page.node.setFontDictionary(PDFName.of('F1'), ctx.register(build));
  return { doc, page, f: pageFonts(page).get('F1'), ...extra };
}
const type0 = (ctx, encoding, { W = [], toUnicode = null, ordering = 'Identity', registry = 'Adobe' } = {}) => {
  const desc = ctx.obj({ Type: 'Font', Subtype: 'CIDFontType2', DW: 1000, W, CIDSystemInfo: { Registry: PDFString.of(registry), Ordering: PDFString.of(ordering), Supplement: 0 } });
  const d = { Type: 'Font', Subtype: 'Type0', BaseFont: 'X', DescendantFonts: [ctx.register(desc)] };
  const out = ctx.obj(d);
  out.set(PDFName.of('Encoding'), typeof encoding === 'string' ? PDFName.of(encoding) : ctx.register(encoding));
  if (toUnicode) out.set(PDFName.of('ToUnicode'), ctx.register(ctx.stream(toUnicode)));
  return out;
};
const EMBEDDED_CMAP = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Test-H def
2 begincodespacerange <00> <7F> <8140> <FEFE> endcodespacerange
1 begincidrange <8140> <8142> 500 endcidrange
2 begincidchar <41> 700 <20> 1 endcidchar
endcmap CMapName currentdict /CMap defineresource pop end end`;

test('Type0 내장 CMap: 가변 길이 코드를 CID 로 바꾸고 폭은 CID 로 찾는다', async () => {
  const { f } = await fontPage((ctx) => type0(ctx, ctx.stream(EMBEDDED_CMAP), { W: [500, [610, 620, 630], 700, [777]] }));
  const g = f.decode(Uint8Array.from([0x41, 0x81, 0x41, 0x81, 0x42, 0x20]));
  assert.deepEqual(g.map((x) => [x.code, x.len, x.cid]), [[0x41, 1, 700], [0x8141, 2, 501], [0x8142, 2, 502], [0x20, 1, 1]]);
  assert.deepEqual(g.slice(0, 3).map((x) => x.width), [777, 620, 630]);
  assert.equal(f.widthOf(0x41), 777); // 코드 0x41 이 아니라 CID 700 의 폭
  assert.ok(g.every((x) => x.unsupported === 'no-unicode'), '대응표 없는 Identity 문자 모음은 글자를 모른다고 표시');
});

test('Type0 내장 CMap: codespace 밖 코드는 codespace 로 표시한다', async () => {
  const { f } = await fontPage((ctx) => type0(ctx, ctx.stream(EMBEDDED_CMAP)));
  const [g] = f.decode(Uint8Array.from([0x80]));
  assert.equal(g.unsupported, 'codespace');
});

test('Type0 미리 정의된 CMap(KSCms-UHC-H): pdfjs 자료로 CID·글자를 얻는다', async () => {
  const { f } = await fontPage((ctx) => type0(ctx, 'KSCms-UHC-H', { ordering: 'Korea1', W: [1086, [880]] }));
  const g = f.decode(Uint8Array.from([0xb0, 0xa1, 0x41, 0xc7, 0xd1]));
  assert.deepEqual(g.map((x) => x.text).join(''), '가A한');
  assert.deepEqual(g.map((x) => x.len), [2, 1, 2]);
  assert.equal(g[0].cid, 1086);
  assert.equal(g[0].width, 880);
  assert.ok(g.every((x) => !x.unsupported));
});

test('Type0 미리 정의된 CMap 을 읽을 수 없으면 cmap-unavailable', async () => {
  const { f } = await fontPage((ctx) => type0(ctx, 'NoSuch-CMap-H'));
  assert.equal(f.decode(Uint8Array.from([0, 1]))[0].unsupported, 'cmap-unavailable:NoSuch-CMap-H');
});

test('Type0 세로쓰기(Identity-V)는 vertical-writing 으로 표시한다', async () => {
  const tu = '1 beginbfchar <0001> <AC00> endbfchar';
  const { f } = await fontPage((ctx) => type0(ctx, 'Identity-V', { toUnicode: tu }));
  assert.equal(f.decode(Uint8Array.from([0, 1]))[0].unsupported, 'vertical-writing');
});

test('단순 폰트: ToUnicode 가 없으면 Encoding/Differences 로 글자를 얻고, 모르는 이름은 no-unicode', async () => {
  const { f } = await fontPage((ctx) => ctx.obj({
    Type: 'Font', Subtype: 'TrueType', BaseFont: 'Foo', FirstChar: 65, Widths: [600, 610, 620],
    Encoding: { Type: 'Encoding', BaseEncoding: 'WinAnsiEncoding', Differences: [66, 'Euro', 'g123'] },
  }));
  const g = f.decode(Uint8Array.from([65, 66, 67]));
  assert.deepEqual(g.map((x) => x.text), ['A', '€', null]);
  assert.deepEqual(g.map((x) => x.unsupported), [undefined, undefined, 'no-unicode']);
  assert.deepEqual(g.map((x) => x.width), [600, 610, 620]);
});

test('단순 폰트: Widths 가 없으면 width-unknown', async () => {
  const { f } = await fontPage({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' });
  const [g] = f.decode(Uint8Array.from([65]));
  assert.equal(g.text, 'A');
  assert.equal(g.unsupported, 'width-unknown');
});

test('Type3: FontMatrix 가 기울어져 있으면 type3-matrix', async () => {
  const { f } = await fontPage({ Type: 'Font', Subtype: 'Type3', FontMatrix: [0.001, 0.0002, 0, 0.001, 0, 0], FirstChar: 1, Widths: [500], Encoding: { Differences: [1, 'A'] } });
  assert.equal(f.decode(Uint8Array.from([1]))[0].unsupported, 'type3-matrix');
});

test('읽지 못하는 폰트 사전은 던지지 않고 font-broken 으로 표시한다', async () => {
  const { f } = await fontPage({ Type: 'Font', Subtype: 'Type0', BaseFont: 'X' }); // DescendantFonts 없음
  assert.equal(f.decode(Uint8Array.from([0, 1]))[0].unsupported, 'font-broken');
});

test('ToUnicode 의 usecmap(Adobe-Korea1-UCS2)을 따라가 CID 를 글자로 바꾸고, 스트림 항목이 덮어쓴다', () => {
  const m = parseToUnicode(cmap('/Adobe-Korea1-UCS2 usecmap\n1 beginbfchar\n<0022> <0058>\nendbfchar'));
  assert.equal(m.get(1086), '가'); // Adobe-Korea1 CID 1086 = U+AC00
  assert.equal(m.get(0x22), 'X');
});

// Task 5 수정 2차: CID 0(.notdef)에 유니코드가 붙은 글자는 notdef-unicode 로 표시한다(nyc-hipaa-ko 와 같은 꼴).
test('Type0: CID 0 에 유니코드가 붙으면 notdef-unicode, 다른 CID 는 표시하지 않는다', async () => {
  const tu = '1 begincodespacerange <0000> <FFFF> endcodespacerange 2 beginbfchar <0000> <B274> <0005> <AC00> endbfchar';
  const { f } = await fontPage((ctx) => type0(ctx, 'Identity-H', { toUnicode: tu }));
  const g = f.decode(Uint8Array.from([0, 0, 0, 5]));
  assert.deepEqual(g.map((x) => [x.cid, x.text, x.unsupported]), [[0, '뉴', 'notdef-unicode'], [5, '가', undefined]]);
});

test('Type0: CID 0 이라도 유니코드가 없으면 no-unicode(notdef-unicode 아님)', async () => {
  const tu = '1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfchar <0005> <AC00> endbfchar';
  const { f } = await fontPage((ctx) => type0(ctx, 'Identity-H', { toUnicode: tu }));
  assert.equal(f.decode(Uint8Array.from([0, 0]))[0].unsupported, 'no-unicode');
});
