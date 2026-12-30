// 누출 검사 시험이 함께 쓰는 것: 엔진으로 지운 결과와 pdf-lib removePage 로 지운 결과, 그 결과의 객체 누출
import { PDFDocument } from "@cantoo/pdf-lib";
import { createDocState } from "../../src/core/doc-state.ts";
import { deletePages } from "../../src/core/page-ops.ts";
import { buildDocument } from "../../src/engine/build.ts";
import { loadPdf } from "../../src/engine/load.ts";
import { openDocument } from "../../src/engine/open.ts";
import { objectLeaks } from "./leak-objects.mjs";

const info = (id, doc) => ({ id, name: `${id}.pdf`, byteLength: doc.original.length, pageCount: doc.pages.length });

/** 엔진으로 지운 결과와 pdf-lib removePage 로 지운 결과 */
export async function bothResults(bytes, id, deleteIndexes) {
  const opened = await openDocument(bytes);
  const state = deletePages(createDocState(info(id, opened)), deleteIndexes.map((i) => `${id}:${i}`));
  const clean = (await buildDocument(new Map([[id, opened]]), state)).bytes;
  const naive = await PDFDocument.load(bytes, { updateMetadata: false });
  for (const i of [...deleteIndexes].sort((a, b) => b - a)) naive.removePage(i);
  return { state, clean, leaky: await naive.save({ useObjectStreams: false }) };
}

export const leaksOf = async (original, kept, resultBytes) => {
  const result = await loadPdf(resultBytes);
  return objectLeaks([{ file: "a", pdf: await loadPdf(original), kept }], result, result.getPages().map((p) => p.ref));
};
