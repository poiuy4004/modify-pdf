// Task 4 Step 3: 조사 코드가 각 항목을 잡는지 보는 합성 PDF 3개(양성 대조) + 1차 실행 뒤 추가한 1개(그림이 덮은 글자).
// pdf-lib 로 내용 스트림과 폰트 사전을 직접 쓴다. 폰트 프로그램은 넣지 않는다(비내장 폰트도 함께 확인).
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { PDFDocument, PDFName, PDFString } from '@cantoo/pdf-lib';

const N = (s) => PDFName.of(s);

function helvetica(ctx) {
  return ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
}

async function save(doc, path) {
  await writeFile(path, await doc.save({ useObjectStreams: false }));
  return path;
}

// 1) 폼 묶음 안에만 글자가 있다. 쪽 내용은 Do 하나.
async function formText(path) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const ctx = doc.context;
  const f1 = helvetica(ctx);
  const form = ctx.register(ctx.flateStream('BT /F1 12 Tf 0 0 Td (inside form) Tj ET', {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 50], Resources: { Font: { F1: f1 } },
  }));
  page.node.set(N('Resources'), ctx.obj({ XObject: { Fm1: form } }));
  page.node.set(N('Contents'), ctx.register(ctx.flateStream('q 1 0 0 1 100 700 cm /Fm1 Do Q')));
  return save(doc, path);
}

// 2) Tc·Tw·Tz·Ts 와 Tr 3(보이지 않음), TJ 안 커닝 숫자. 내용 스트림 두 개로 나눈다.
async function spacingOps(path) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const ctx = doc.context;
  const f1 = helvetica(ctx);
  page.node.set(N('Resources'), ctx.obj({ Font: { F1: f1 } }));
  const a = ctx.register(ctx.flateStream('BT /F1 12 Tf 2 Tc 3 Tw 90 Tz 1 Ts 100 700 Td (Spacing) Tj'));
  const b = ctx.register(ctx.flateStream('[(A) -120 (V)] TJ 3 Tr (hidden) Tj ET'));
  page.node.set(N('Contents'), ctx.obj([a, b]));
  return save(doc, path);
}

// 3) 미리 정의된 CMap(UniKS-UCS2-H)과 세로쓰기 CMap(UniKS-UCS2-V)을 쓰는 비내장 Type0 폰트.
async function predefinedCMap(path) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const ctx = doc.context;
  const type0 = (encoding) => {
    const descriptor = ctx.register(ctx.obj({ Type: 'FontDescriptor', FontName: 'HYSMyeongJo-Medium', Flags: 6, FontBBox: [0, -148, 1001, 880], ItalicAngle: 0, Ascent: 880, Descent: -120, CapHeight: 880, StemV: 60 }));
    const cid = ctx.register(ctx.obj({
      Type: 'Font', Subtype: 'CIDFontType0', BaseFont: 'HYSMyeongJo-Medium', FontDescriptor: descriptor,
      CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Korea1'), Supplement: 2 },
    }));
    return ctx.register(ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: `HYSMyeongJo-Medium-${encoding}`, Encoding: encoding, DescendantFonts: [cid] }));
  };
  page.node.set(N('Resources'), ctx.obj({ Font: { F1: type0('UniKS-UCS2-H'), F2: type0('UniKS-UCS2-V') } }));
  page.node.set(N('Contents'), ctx.register(ctx.flateStream('BT /F1 12 Tf 100 700 Td <AC00> Tj /F2 12 Tf 0 -30 Td <AC01> Tj ET')));
  return save(doc, path);
}

// 4) (1차 실행 뒤 추가) 스캔+OCR 처럼 글자를 쓴 뒤 쪽 전체 그림으로 덮은 쪽(1쪽)과, 그림 위에 글자를 쓴 보통 쪽(2쪽, 특이성 대조).
async function coveredText(path) {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const f1 = helvetica(ctx);
  const img = ctx.register(ctx.stream(new Uint8Array([200]), { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
  const contents = ['BT /F1 12 Tf 100 700 Td (ocr text) Tj ET q 595 0 0 842 0 0 cm /Im1 Do Q', 'q 595 0 0 842 0 0 cm /Im1 Do Q BT /F1 12 Tf 100 700 Td (on top) Tj ET'];
  for (const c of contents) {
    const page = doc.addPage([595, 842]);
    page.node.set(N('Resources'), ctx.obj({ Font: { F1: f1 }, XObject: { Im1: img } }));
    page.node.set(N('Contents'), ctx.register(ctx.flateStream(c)));
  }
  return save(doc, path);
}

export async function makeSurveyControls(dir) {
  await mkdir(dir, { recursive: true });
  return {
    formText: await formText(join(dir, 'control-form-text.pdf')),
    spacingOps: await spacingOps(join(dir, 'control-spacing-ops.pdf')),
    predefinedCMap: await predefinedCMap(join(dir, 'control-predefined-cmap.pdf')),
    coveredText: await coveredText(join(dir, 'control-covered-text.pdf')),
  };
}
