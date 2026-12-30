// pdf-lib로 쪽의 내용 스트림을 꺼내고 바꿔 넣는다.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { PDFDocument, PDFName, PDFArray, PDFRef, PDFRawStream, PDFStream, decodePDFRawStream } from '@cantoo/pdf-lib';

const CONTENTS = PDFName.of('Contents');

export async function loadPdf(path, options = {}) {
  return PDFDocument.load(await readFile(path), options);
}

export async function savePdf(doc, path) {
  await mkdir(dirname(path), { recursive: true });
  // rewrite: true — 변경분 덧붙이기를 끄고 파일 전체를 다시 쓴다.
  await writeFile(path, await doc.save({ rewrite: true }));
}

export function decodeStream(stream) {
  if (!(stream instanceof PDFRawStream)) throw new Error('원본에서 읽은 스트림이 아님');
  return decodePDFRawStream(stream).decode();
}

function contentStreams(page) {
  const c = page.node.Contents();
  if (!c) return [];
  if (c instanceof PDFArray) {
    const out = [];
    for (let k = 0; k < c.size(); k++) out.push(page.doc.context.lookup(c.get(k), PDFStream));
    return out;
  }
  return [c];
}

export function readPageContent(page) {
  const parts = [];
  for (const s of contentStreams(page)) parts.push(Buffer.from(decodeStream(s)), Buffer.from('\n'));
  return new Uint8Array(Buffer.concat(parts));
}

// 주의: 실험용이라 내용 스트림을 여러 쪽이 공유하는 경우를 다루지 않는다.
export function writePageContent(page, bytes, { deleteOld = true } = {}) {
  const ctx = page.doc.context;
  const raw = page.node.get(CONTENTS);
  const oldRefs = [];
  const collect = (arr) => { for (let k = 0; k < arr.size(); k++) if (arr.get(k) instanceof PDFRef) oldRefs.push(arr.get(k)); };
  if (raw instanceof PDFRef) {
    oldRefs.push(raw);
    const target = ctx.lookup(raw);
    if (target instanceof PDFArray) collect(target);
  } else if (raw instanceof PDFArray) collect(raw);

  page.node.set(CONTENTS, ctx.register(ctx.flateStream(bytes)));
  if (deleteOld) for (const ref of oldRefs) ctx.delete(ref);
}
