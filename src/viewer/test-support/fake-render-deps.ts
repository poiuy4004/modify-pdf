// 시험용 가짜 그리기 연결: 그리기마다 끝낼(resolve)·실패시킬(reject) 손잡이를 남긴다. 캔버스는 폭·높이만 가진 객체.
// 쪽 주소(PageId)는 resolve 가 그릴 곳(DrawSource)으로 바꾼다: 기본은 "3" → 문서 a 의 3쪽(0부터), "b:3" → 문서 b 의 3쪽.
// blank 에 넣은 주소는 그릴 수 없는 쪽(빈 쪽·놓인 원본 — resolve 가 null), rotations 로 쪽마다 그리는 회전을,
// contents 로 쪽마다 그릴 내용 판(3단계 — 없으면 "")을 준다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Rotation } from "../../core/coords.ts";
import type { DrawSource, RenderDeps } from "../render-slots.ts";

export class CancelError extends Error {}

export interface FakeRender {
  /** 원본 쪽 번호(0부터) */
  page: number;
  src: DrawSource;
  scale: number;
  dpr: number;
  resolve(): void;
  reject(e: unknown): void;
  cancelled: boolean;
}

export interface FakeDoc {
  readonly label: string;
  loadingTask: { destroyed: boolean };
}

function fakeDoc(label: string): FakeDoc {
  return { label, loadingTask: { destroyed: false } };
}

const asPdf = (d: FakeDoc) => d as unknown as PDFDocumentProxy;

/** 쪽 주소 → 그릴 곳. blank 에 든 주소는 그릴 수 없는 쪽(null), rotations 는 쪽마다 그리는 회전, contents 는 내용 판 */
function fakeResolve(pdf: PDFDocumentProxy, pdfB: PDFDocumentProxy) {
  const blank = new Set<string>();
  const rotations = new Map<string, Rotation>();
  const contents = new Map<string, string>();
  const resolve = (id: string): DrawSource | null => {
    if (blank.has(id)) return null;
    const [docPart, indexPart] = id.includes(":") ? id.split(":") : ["a", id];
    const target = docPart === "b" ? pdfB : pdf;
    return { pdf: target, pageIndex: Number(indexPart), rotation: rotations.get(id) ?? 0, content: contents.get(id) ?? "" };
  };
  return { resolve, blank, rotations, contents };
}

interface FakeRecords {
  renders: FakeRender[];
  cleaned: number[];
  /** 닫힌 문서에 그리기·정리(=getPage)를 부른 횟수. 0 이어야 한다 */
  closedTouches: string[];
  /** 만든 캔버스 전부(놓았으면 0×0) */
  canvases: HTMLCanvasElement[];
}

/** 그리기 한 번: 끝낼·실패시킬 손잡이를 records.renders 에 남긴다 */
function fakeRender(records: FakeRecords, isClosed: RenderDeps["isClosed"], cancelThrows: boolean): RenderDeps["render"] {
  return (src, _canvas, scale, dpr) => {
    if (isClosed(src.pdf)) records.closedTouches.push(`render ${src.pageIndex}`);
    let res!: () => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<void>((ok, fail) => {
      res = ok;
      reject = fail;
    });
    const r: FakeRender = { page: src.pageIndex, src, scale, dpr, resolve: res, reject, cancelled: false };
    records.renders.push(r);
    return {
      promise,
      cancel() {
        if (cancelThrows) throw new TypeError("Cannot read properties of null (reading 'cancel')");
        r.cancelled = true;
        reject(new CancelError("cancelled"));
      },
    };
  };
}

function fakeDeps(records: FakeRecords, opts: { cleanupThrows?: boolean; cancelThrows?: boolean }): RenderDeps {
  const isClosed = (p: PDFDocumentProxy) => (p as unknown as FakeDoc).loadingTask.destroyed;
  return {
    render: fakeRender(records, isClosed, opts.cancelThrows === true),
    cleanup(src) {
      if (isClosed(src.pdf)) records.closedTouches.push(`cleanup ${src.pageIndex}`);
      if (opts.cleanupThrows) throw new TypeError("Cannot read properties of null (reading 'sendWithPromise')");
      records.cleaned.push(src.pageIndex);
    },
    createCanvas() {
      const c = { width: 10, height: 10, remove() {} } as unknown as HTMLCanvasElement;
      records.canvases.push(c);
      return c;
    },
    releaseCanvas(c) {
      c.width = 0;
      c.height = 0;
    },
    isCancelled: (e) => e instanceof CancelError,
    isClosed,
  };
}

export function fakeRenderDeps(opts: { cleanupThrows?: boolean; cancelThrows?: boolean } = {}) {
  const doc = fakeDoc("a");
  const docB = fakeDoc("b");
  const pdf = asPdf(doc);
  const pdfB = asPdf(docB);
  const records: FakeRecords = { renders: [], cleaned: [], closedTouches: [], canvases: [] };
  const { resolve, blank, rotations, contents } = fakeResolve(pdf, pdfB);
  const deps = fakeDeps(records, opts);
  return { doc, docB, pdf, pdfB, deps, resolve, blank, rotations, contents, ...records };
}

export const flush = () => new Promise<void>((r) => setImmediate(r));
