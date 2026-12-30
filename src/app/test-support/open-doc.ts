// 시험용 열린 문서(OpenDocument)와 원본(LoadedSource). 여러 시험 파일이 함께 쓴다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createDocState, type DocState, type SourceId } from "../../core/doc-state.ts";
import { createHistory, type History } from "../../core/history.ts";
import type { PageInfo } from "../../engine/protocol.ts";
import type { ViewOnlyReason } from "../diagnosis-messages.ts";
import type { LoadedSource, OpenDocument } from "../app-store.ts";

export const A4_PAGE: PageInfo = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };

/** 닫힌 횟수를 세는 가짜 PDF.js 문서 */
export interface FakeProxy {
  readonly label: string;
  destroyed: number;
}

export function fakeProxy(label: string): PDFDocumentProxy {
  const pdf: FakeProxy = { label, destroyed: 0 };
  return pdf as unknown as PDFDocumentProxy;
}

export function loadedSource(
  id: SourceId,
  opts: { name?: string; pageCount?: number; original?: Blob; pdf?: PDFDocumentProxy } = {},
): LoadedSource {
  const pageCount = opts.pageCount ?? 2;
  return {
    id,
    name: opts.name ?? `${id}.pdf`,
    pdf: opts.pdf ?? fakeProxy(id),
    pages: Array.from({ length: pageCount }, () => A4_PAGE),
    original: opts.original ?? new Blob([new Uint8Array([1, 2, 3])], { type: "application/pdf" }),
    encrypted: false,
    largeImagePages: [],
  };
}

/** 바탕 문서의 처음 상태(쪽 번호는 `${sourceId}:${index}`) */
export function baseState(sourceId: SourceId, pageCount: number, name = `${sourceId}.pdf`): DocState {
  return createDocState({ id: sourceId, name, byteLength: 3, pageCount });
}

/**
 * 열린 문서. history 를 주지 않으면 바탕 문서의 처음 상태 하나. extra 는 끼워 넣은 원본(sources 에 바탕 뒤로 들어간다).
 */
export function makeOpenDoc(
  opts: {
    sourceId?: SourceId;
    name?: string;
    pageCount?: number;
    viewOnly?: ViewOnlyReason | null;
    original?: Blob;
    pdf?: PDFDocumentProxy;
    history?: History<DocState>;
    extra?: readonly LoadedSource[];
  } = {},
): OpenDocument {
  const sourceId = opts.sourceId ?? "doc-1";
  const name = opts.name ?? "a.pdf";
  const pageCount = opts.pageCount ?? 2;
  const base = loadedSource(sourceId, { name, pageCount, original: opts.original, pdf: opts.pdf });
  const sources = new Map<SourceId, LoadedSource>([[sourceId, base]]);
  for (const s of opts.extra ?? []) sources.set(s.id, s);
  return {
    name,
    sourceId,
    sources,
    pagesEstimated: false,
    history: opts.history ?? createHistory(baseState(sourceId, pageCount, name)),
    diagnosis: null,
    viewOnly: opts.viewOnly ?? null,
  };
}
