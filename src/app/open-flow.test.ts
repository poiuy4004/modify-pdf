import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { FormSummary } from "../core/form-fields.ts";
import type { EngineClient } from "../engine/client.ts";
import { EngineError } from "../engine/errors.ts";
import type { EncryptionInfo, OpenResult, PageInfo } from "../engine/protocol.ts";
import { createAppStore, type AppPhase, type AppStore, type LoadedSource } from "./app-store.ts";
import { baseSource } from "./doc-access.ts";
import { createOpenFlow, type ViewerPort } from "./open-flow.ts";
import type { LoadOutcome } from "../viewer/load-document.ts";
import { openDocument } from "../engine/open.ts";
import { readEncryptionInfo } from "../engine/encryption.ts";
import { OPEN_PASSWORD } from "../engine/test-support/adversarial-encrypt.ts";
import { readFixture } from "../engine/test-support/fixtures.ts";
import { xrefStreamEncryptDoc } from "../engine/test-support/xref-stream-encrypt.ts";
import { seenByPdfjs } from "../viewer/test-support/pdfjs-encryption-node.ts";

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const A4: PageInfo = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };
const LETTER: PageInfo = { box: [0, 0, 612, 792], rotation: 90, userUnit: 1 };

/** geometry 가 있으면 쪽 크기 읽기가 그 값을 준다(정규화본 흉내) */
function fakePdf(numPages = 2, geometry?: PageInfo[]) {
  return { numPages, destroyed: 0, geometry };
}
type FakePdf = ReturnType<typeof fakePdf>;
const asProxy = (p: FakePdf) => p as unknown as PDFDocumentProxy;

function fakeFile(name = "a.pdf", content = [1, 2, 3, 4]): File {
  const bytes = new Uint8Array(content);
  return { name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer } as unknown as File;
}

function openResult(sourceId: string, pages: PageInfo[] = [A4, A4], encryption: EncryptionInfo | null = null): OpenResult {
  return {
    sourceId,
    pages,
    encryption,
    byteLength: 4,
    diagnosis: {
      scan: { sampled: 2, noText: 0, invisibleOnly: 0, unknown: 0, total: 2 },
      signatureCount: 0,
      restricted: false,
      encryptedWithOpenPassword: false,
      oversize: { pages: false, bytes: false },
    },
    largeImagePages: [],
  };
}

interface LoadCall {
  bytes: Uint8Array;
  ask: (wrong: boolean) => Promise<string | null>;
  signal: AbortSignal;
  done: Deferred<LoadOutcome>;
}
interface EngineOpenCall {
  sourceId: string;
  bytes: ArrayBuffer;
  password: string | undefined;
  done: Deferred<OpenResult>;
}

interface NormalizeCall {
  sourceId: string;
  done: Deferred<ArrayBuffer>;
}
interface NormalizedLoadCall {
  bytes: Uint8Array;
  signal: AbortSignal;
  done: Deferred<LoadOutcome>;
}

/**
 * manualNormalize: 거짓(기본)이면 정규화(engine.normalize)와 정규화본 열기(viewer.loadNormalized)가 바로 성공한다 —
 * 정규화본은 엔진이 돌려준 쪽 그대로의 가짜 문서. 참이면 시험이 normalizes·normLoads 의 Deferred 로 정한다.
 */
/**
 * 끼워 넣은 원본을 더하는 동작은 과제 12 가 만든다. 그 전까지는 시험이 열린 문서의 sources 에 원본을 끼워 보인다 —
 * extraSources 에 넣은 원본이 getState 의 doc.sources 뒤에 붙는다
 */
function storeWithExtras(extraSources: readonly LoadedSource[]): AppStore {
  const real = createAppStore();
  return {
    ...real,
    getState() {
      const s = real.getState();
      if (s.doc === null || extraSources.length === 0) return s;
      const sources = new Map(s.doc.sources);
      for (const x of extraSources) sources.set(x.id, x);
      return { ...s, doc: { ...s.doc, sources } };
    },
  };
}

/** 엔진이 마지막으로 연 문서의 쪽(정규화본 흉내가 그 쪽 그대로 열린다) */
interface EnginePages {
  value: PageInfo[];
}

/** 가짜 엔진: open·normalize 를 Deferred 로 붙잡고, 연 문서의 쪽을 enginePages 에 적는다 */
function fakeEngine(state: { opens: EngineOpenCall[]; normalizes: NormalizeCall[]; closes: number[]; enginePages: EnginePages }, manualNormalize: boolean) {
  return {
    open(sourceId: string, bytes: ArrayBuffer, password?: string) {
      const done = deferred<OpenResult>();
      state.opens.push({ sourceId, bytes, password, done });
      return done.promise.then((r) => {
        state.enginePages.value = r.pages;
        return r;
      });
    },
    normalize(sourceId: string) {
      const done = deferred<ArrayBuffer>();
      state.normalizes.push({ sourceId, done });
      if (!manualNormalize) done.resolve(new Uint8Array([1, 2, 3]).buffer);
      return done.promise;
    },
    close: async () => void state.closes.push(state.opens.length),
    build: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    addSource: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    dropSource: async () => {},
    preview: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    layoutText: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    lineInfo: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    lineGlyphs: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    lineJudge: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    lineReplace: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    lineFontSample: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    imageDraws: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    imageJudge: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    paragraphCandidate: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    paragraphJudge: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    redactPlan: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    redactFind: async () => {
      throw new Error("이 시험에서는 쓰지 않는다");
    },
    cancelBuild: () => {},
    onRespawn: () => () => {},
    registerFonts: async () => {},
    forgetFonts: async () => {},
    passwordOf: () => undefined,
    dispose: () => {},
  } satisfies EngineClient;
}

interface ViewerCalls {
  loads: LoadCall[];
  normLoads: NormalizedLoadCall[];
  shown: FakePdf[];
  enginePages: EnginePages;
  geometryFails: { value: boolean };
  geometryCalls: { value: number };
  /** 값을 넣으면 쪽 크기 읽기를 그 Deferred 가 풀릴 때까지 붙잡는다 */
  geometryGate: { value: Deferred<void> | null };
}

/** 가짜 뷰어: 원본 열기는 Deferred 로 붙잡고, 정규화본 열기는 manualNormalize 가 아니면 엔진의 쪽 그대로 바로 연다 */
function fakeViewer(c: ViewerCalls, manualNormalize: boolean): ViewerPort {
  return {
    load(bytes, ask, signal) {
      const done = deferred<LoadOutcome>();
      c.loads.push({ bytes, ask, signal, done });
      return done.promise;
    },
    loadNormalized(bytes, signal) {
      const done = deferred<LoadOutcome>();
      c.normLoads.push({ bytes, signal, done });
      if (!manualNormalize) {
        const pdf = fakePdf(c.enginePages.value.length, c.enginePages.value);
        c.shown.push(pdf);
        done.resolve({ ok: true, pdf: asProxy(pdf), password: null, encrypted: false });
      }
      return done.promise;
    },
    pageGeometry: async (pdf, index) => {
      const g = (pdf as unknown as FakePdf).geometry;
      if (g) return g[index]!;
      c.geometryCalls.value++;
      await c.geometryGate.value?.promise;
      if (c.geometryFails.value) throw new Error("쪽을 읽지 못함");
      return index === 0 ? LETTER : A4;
    },
    close: async (pdf) => void (pdf as unknown as FakePdf).destroyed++,
  };
}

function setup(opts: { manualNormalize?: boolean } = {}) {
  const manual = opts.manualNormalize ?? false;
  const extraSources: LoadedSource[] = [];
  const store = storeWithExtras(extraSources);
  const normalizes: NormalizeCall[] = [];
  const opens: EngineOpenCall[] = [];
  const closes: number[] = [];
  const phases: AppPhase[] = [];
  const v: ViewerCalls = {
    loads: [], normLoads: [], shown: [], enginePages: { value: [] },
    geometryFails: { value: false }, geometryCalls: { value: 0 }, geometryGate: { value: null },
  };
  store.subscribe(() => phases.push(store.getState().phase));
  const engine = fakeEngine({ opens, normalizes, closes, enginePages: v.enginePages }, manual);
  const flow = createOpenFlow({ store, engine, viewer: fakeViewer(v, manual) });
  // 실제 흐름처럼 읽기가 끝나 opening 에 있는 상태에서 시작한다
  const begin = (file = fakeFile(), bytes = new Uint8Array([1, 2, 3, 4])) => {
    store.dispatch({ type: "read-started", name: file.name, total: file.size });
    store.dispatch({ type: "read-finished" });
    flow.open(bytes, file);
    return { file, bytes };
  };
  const { loads, normLoads, shown, geometryFails, geometryCalls, geometryGate } = v;
  return { store, flow, loads, opens, closes, phases, begin, geometryFails, geometryCalls, geometryGate, normalizes, normLoads, shown, extraSources };
}
type Harness = ReturnType<typeof setup>;
const phaseOf = (h: Harness) => h.store.getState().phase;

async function openPlain(h: Harness, pdf = fakePdf()) {
  const started = h.begin();
  await tick();
  h.loads.at(-1)!.done.resolve({ ok: true, pdf: asProxy(pdf), password: null, encrypted: false });
  await tick();
  const open = h.opens.at(-1)!;
  open.done.resolve(openResult(open.sourceId));
  await tick();
  return { ...started, pdf };
}

test("정상: PDF.js 에는 복사본, 엔진에는 원본 버퍼를 주고 ready 로 간다", async () => {
  const h = setup();
  const bytes = new Uint8Array([9, 8, 7, 6]);
  const file = fakeFile("doc.pdf");
  h.begin(file, bytes);
  await tick();
  assert.equal(h.loads.length, 1);
  assert.notEqual(h.loads[0]!.bytes.buffer, bytes.buffer, "PDF.js 에는 복사본");
  assert.deepEqual([...h.loads[0]!.bytes], [9, 8, 7, 6]);
  assert.equal(h.opens.length, 0, "엔진은 PDF.js 가 연 뒤에 연다");
  const pdf = fakePdf();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(pdf), password: null, encrypted: false });
  await tick();
  assert.equal(h.opens.length, 1);
  assert.equal(h.opens[0]!.bytes, bytes.buffer, "엔진에는 원본 버퍼(transfer 대상)");
  assert.equal(h.opens[0]!.password, undefined);
  h.opens[0]!.done.resolve(openResult(h.opens[0]!.sourceId));
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "ready" });
  const doc = h.store.getState().doc!;
  assert.equal(doc.name, "doc.pdf");
  assert.deepEqual(h.normalizes.map((n) => n.sourceId), [h.opens[0]!.sourceId], "편집 가능 문서는 정규화본을 받는다");
  assert.equal(baseSource(doc).pdf, asProxy(h.shown[0]!), "화면은 정규화본 PDF.js 문서를 그린다");
  assert.equal(pdf.destroyed, 1, "원본으로 연 PDF.js 문서는 닫는다");
  assert.equal(baseSource(doc).original, file);
  assert.equal(doc.viewOnly, null);
  assert.equal(doc.pagesEstimated, false);
  assert.deepEqual(baseSource(doc).pages, [A4, A4]);
  assert.equal(doc.sourceId, h.opens[0]!.sourceId);
  assert.equal(doc.history.present.order.length, 2);
  assert.ok(doc.diagnosis !== null);
});

test("암호가 필요하면 암호 단계로 가고, 받은 암호를 PDF.js 와 엔진에 넘기되 상태에는 남기지 않는다", async () => {
  const h = setup();
  h.begin();
  await tick();
  const load = h.loads[0]!;
  const answer = load.ask(false);
  assert.deepEqual(phaseOf(h), { kind: "password", name: "a.pdf", wrong: false, attempt: 1 });
  h.flow.submitPassword("s3cret!");
  assert.equal(await answer, "s3cret!");
  load.done.resolve({ ok: true, pdf: asProxy(fakePdf()), password: "s3cret!", encrypted: false });
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "opening", name: "a.pdf" });
  assert.equal(h.opens[0]!.password, "s3cret!");
  h.opens[0]!.done.resolve(openResult(h.opens[0]!.sourceId));
  await tick();
  assert.equal(phaseOf(h).kind, "ready");
  const seen = JSON.stringify(h.phases) + JSON.stringify({ ...h.store.getState(), doc: null });
  assert.ok(!seen.includes("s3cret!"), "상태 어디에도 암호가 없다");
});

test("틀린 암호면 같은 창에서 다시 묻는다(wrong, attempt 증가)", async () => {
  const h = setup();
  h.begin();
  await tick();
  const load = h.loads[0]!;
  void load.ask(false);
  h.flow.submitPassword("nope");
  await tick();
  void load.ask(true);
  assert.deepEqual(phaseOf(h), { kind: "password", name: "a.pdf", wrong: true, attempt: 2 });
});

test("암호 창에서 취소하면 첫 화면으로 가고 PDF.js 열기를 멈추며, 늦게 열린 문서는 닫는다", async () => {
  const h = setup();
  h.begin();
  await tick();
  const load = h.loads[0]!;
  const answer = load.ask(false);
  h.flow.cancel();
  assert.deepEqual(phaseOf(h), { kind: "empty" });
  assert.equal(load.signal.aborted, true);
  assert.equal(await answer, null);
  const late = fakePdf();
  load.done.resolve({ ok: true, pdf: asProxy(late), password: "x", encrypted: false });
  await tick();
  assert.equal(late.destroyed, 1);
  assert.equal(h.opens.length, 0);
  assert.deepEqual(phaseOf(h), { kind: "empty" });
});

test("PDF.js 가 스스로 취소를 알리면(cancelled) 첫 화면으로 간다", async () => {
  const h = setup();
  h.begin();
  await tick();
  h.loads[0]!.done.resolve({ ok: false, reason: "cancelled" });
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "empty" });
});

test("PDF.js 가 못 열면 오류(damaged)이고 엔진은 부르지 않는다", async () => {
  const h = setup();
  h.begin();
  await tick();
  h.loads[0]!.done.resolve({ ok: false, reason: "damaged" });
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "error", reason: "damaged", name: "a.pdf" });
  assert.equal(h.opens.length, 0);
});

test("PDF.js 쪽이 예외를 던져도 오류 화면으로 간다", async () => {
  const h = setup();
  h.begin();
  await tick();
  h.loads[0]!.done.reject(new Error("boom"));
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "error", reason: "damaged", name: "a.pdf" });
});

test("엔진만 실패하면 보기 전용으로 열고, 쪽 크기는 PDF.js 의 첫 쪽으로 어림한다", async () => {
  const h = setup();
  h.begin();
  await tick();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(fakePdf(3)), password: null, encrypted: false });
  await tick();
  h.opens[0]!.done.reject(new EngineError("damaged", "x"));
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "ready" });
  const doc = h.store.getState().doc!;
  assert.equal(doc.viewOnly, "damaged");
  assert.equal(doc.diagnosis, null);
  assert.deepEqual(baseSource(doc).pages, [LETTER, LETTER, LETTER]);
  assert.equal(doc.pagesEstimated, true);
  // 엔진은 문서를 쥐고 있지 않으므로 놓을 때 close 를 보내지 않는다
  h.flow.release();
  assert.deepEqual(h.closes, []);
});

test("엔진이 EngineError 가 아닌 것을 던지면 internal 로 본다", async () => {
  const h = setup();
  h.begin();
  await tick();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(fakePdf(1)), password: null, encrypted: false });
  await tick();
  h.opens[0]!.done.reject(new TypeError("x"));
  await tick();
  assert.equal(h.store.getState().doc?.viewOnly, "internal");
  assert.equal(h.store.getState().doc?.pagesEstimated, false, "한 쪽뿐이면 어림이 아니다");
});

test("엔진이 여는 중에 버리면 엔진 close 와 PDF.js 문서 정리를 하고, 늦은 결과는 화면을 바꾸지 않는다", async () => {
  const h = setup();
  h.begin();
  await tick();
  const pdf = fakePdf();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(pdf), password: null, encrypted: false });
  await tick();
  h.flow.abandon(); // 여는 중에 새 파일이 왔다(intake 가 부른다)
  assert.deepEqual(h.closes, [1]);
  assert.equal(pdf.destroyed, 1);
  h.store.dispatch({ type: "check-started", name: "b.pdf" });
  h.opens[0]!.done.resolve(openResult(h.opens[0]!.sourceId));
  await tick();
  assert.equal(phaseOf(h).kind, "checking");
  assert.equal(h.store.getState().doc, null);
});

test("PDF.js 가 여는 중에 버리면 PDF.js 를 멈추고 엔진에는 아무것도 보내지 않는다", async () => {
  const h = setup();
  h.begin();
  await tick();
  h.flow.abandon();
  assert.equal(h.loads[0]!.signal.aborted, true);
  h.loads[0]!.done.resolve({ ok: false, reason: "damaged" });
  await tick();
  assert.deepEqual(h.closes, []);
  assert.equal(phaseOf(h).kind, "opening", "늦은 실패가 오류 화면을 띄우지 않는다");
});

test("새 파일을 열면 앞 시도의 늦은 결과는 무시하고 새 시도만 반영한다", async () => {
  const h = setup();
  h.begin(fakeFile("a.pdf"));
  await tick();
  h.flow.abandon();
  h.begin(fakeFile("b.pdf"));
  await tick();
  const old = fakePdf();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(old), password: null, encrypted: false });
  h.loads[1]!.done.resolve({ ok: true, pdf: asProxy(fakePdf()), password: null, encrypted: false });
  await tick();
  assert.equal(old.destroyed, 1);
  assert.equal(h.opens.length, 1);
  h.opens[0]!.done.resolve(openResult(h.opens[0]!.sourceId));
  await tick();
  assert.equal(h.store.getState().doc?.name, "b.pdf");
  assert.notEqual(h.opens[0]!.sourceId, undefined);
});

test("열린 문서를 놓으면 PDF.js 문서(정규화본)를 닫고 엔진 close 를 보내며 상태에서 지운다", async () => {
  const h = setup();
  const { pdf } = await openPlain(h);
  const shown = h.shown[0]!;
  assert.equal(shown.destroyed, 0);
  h.flow.release();
  assert.equal(shown.destroyed, 1);
  assert.equal(pdf.destroyed, 1, "원본 문서는 열 때 이미 한 번 닫았다");
  assert.deepEqual(h.closes, [1]);
  assert.equal(h.store.getState().doc, null);
  assert.deepEqual(phaseOf(h), { kind: "empty" });
  h.flow.release(); // 두 번 불러도 다시 닫지 않는다
  assert.equal(shown.destroyed, 1);
  assert.deepEqual(h.closes, [1]);
});

test("reload: 지금 열린(또는 여는 중인) 문서의 File 을 다시 읽고, 다른 sourceId 는 null(화면이 놓음)", async () => {
  const h = setup();
  h.begin(fakeFile("a.pdf", [5, 6, 7]));
  await tick();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(fakePdf()), password: null, encrypted: false });
  await tick();
  const id = h.opens[0]!.sourceId;
  assert.deepEqual([...new Uint8Array((await h.flow.reload(id))!)], [5, 6, 7], "여는 중에도 다시 읽을 수 있다");
  h.opens[0]!.done.resolve(openResult(id));
  await tick();
  assert.deepEqual([...new Uint8Array((await h.flow.reload(id))!)], [5, 6, 7]);
  assert.equal(await h.flow.reload("other"), null);
  h.flow.release();
  assert.equal(await h.flow.reload(id), null);
});

test("reload: 쥔 File 을 읽지 못하면(파일이 옮겨지거나 바뀜) null 이 아니라 거절한다", async () => {
  const h = setup();
  const file = fakeFile("a.pdf", [5, 6, 7]);
  const failure = new Error("NotReadableError");
  file.arrayBuffer = () => Promise.reject(failure);
  h.begin(file);
  await tick();
  await assert.rejects(h.flow.reload("doc-1"), (e) => e === failure); // 여는 중인 시도의 File
});

// ---- 과제 8: 여러 원본 ----

/** 끼워 넣은 원본 흉내: 닫힌 횟수를 세는 PDF.js 문서와 내용이 정해진 Blob */
function insertedSource(id: string, content: number[]): { source: LoadedSource; pdf: FakePdf } {
  const pdf = fakePdf(1);
  const original = new Blob([new Uint8Array(content)]);
  const source: LoadedSource = { id, name: `${id}.pdf`, pdf: asProxy(pdf), pages: [A4], original, encrypted: false, largeImagePages: [] };
  return { source, pdf };
}

test("열린 문서의 sources: 바탕 원본 하나(정규화본 PDF.js 문서·엔진 쪽 정보·사용자가 준 File)", async () => {
  const h = setup();
  const { file } = await openPlain(h);
  const doc = h.store.getState().doc!;
  assert.deepEqual([...doc.sources.keys()], [doc.sourceId]);
  const base = baseSource(doc);
  assert.equal(base.id, doc.sourceId);
  assert.equal(base.name, file.name);
  assert.equal(base.original, file);
  assert.equal(base.encrypted, false);
  assert.deepEqual(base.largeImagePages, []);
});

test("열기 응답의 forms 는 바탕 원본에 저장하고, 없으면 키가 없다", async () => {
  const forms: FormSummary = { fields: [], xfa: "none", tabs: {}, complete: false };
  const h = setup();
  const started = h.begin();
  await tick();
  h.loads.at(-1)!.done.resolve({ ok: true, pdf: asProxy(fakePdf()), password: null, encrypted: false });
  await tick();
  const open = h.opens.at(-1)!;
  open.done.resolve({ ...openResult(open.sourceId), forms });
  await tick();
  void started;
  assert.deepEqual(baseSource(h.store.getState().doc!).forms, forms);
  const h2 = setup();
  await openPlain(h2);
  assert.equal(Object.hasOwn(baseSource(h2.store.getState().doc!), "forms"), false);
});

test("문서를 놓으면 끼워 넣은 원본의 PDF.js 문서까지 모두 닫는다(각 한 번)", async () => {
  const h = setup();
  await openPlain(h);
  const shown = h.shown[0]!;
  const b = insertedSource("doc-9", [1]);
  const c = insertedSource("doc-10", [2]);
  h.extraSources.push(b.source, c.source);
  h.flow.release();
  assert.equal(shown.destroyed, 1);
  assert.equal(b.pdf.destroyed, 1);
  assert.equal(c.pdf.destroyed, 1);
  assert.deepEqual(h.closes, [1], "엔진은 close 한 번으로 모든 원본을 놓는다");
});

test("reload: 끼워 넣은 원본은 그 Blob 을 부를 때마다 새로 읽고, 쥐지 않은 번호는 null(놓음)", async () => {
  const h = setup();
  await openPlain(h);
  const b = insertedSource("doc-9", [7, 8]);
  h.extraSources.push(b.source);
  const first = (await h.flow.reload("doc-9"))!;
  const second = (await h.flow.reload("doc-9"))!;
  assert.deepEqual([...new Uint8Array(first)], [7, 8]);
  assert.notEqual(first, second, "돌려준 버퍼는 transfer 되므로 부를 때마다 새 버퍼");
  assert.equal(await h.flow.reload("없는것"), null, "ReloadSource 계약: 쥐지 않은 원본은 null");
  h.extraSources.length = 0; // 원본을 놓았다(sources-released)
  assert.equal(await h.flow.reload("doc-9"), null);
});

test("reload: 끼워 넣은 원본의 Blob 을 읽지 못하면 거절한다(엔진이 source-unreadable 로 다룬다)", async () => {
  const h = setup();
  await openPlain(h);
  const b = insertedSource("doc-9", [7]);
  const failure = new Error("NotReadableError");
  h.extraSources.push({ ...b.source, original: { arrayBuffer: () => Promise.reject(failure) } as unknown as Blob });
  await assert.rejects(h.flow.reload("doc-9"), (e) => e === failure);
});

test("holdSource: 넣는 중인 원본의 File 도 다시 읽어 주고, 놓거나 문서를 닫으면 null", async () => {
  const h = setup();
  await openPlain(h);
  const letGo = h.flow.holdSource("doc-9", new Blob([new Uint8Array([4, 5])]));
  assert.deepEqual([...new Uint8Array((await h.flow.reload("doc-9"))!)], [4, 5]);
  letGo();
  assert.equal(await h.flow.reload("doc-9"), null);
  h.flow.holdSource("doc-10", new Blob([new Uint8Array([6])]));
  h.flow.release();
  assert.equal(await h.flow.reload("doc-10"), null, "문서를 닫으면 넣는 중인 원본도 놓는다");
});

test("holdSource: 놓기 함수는 그 등록만 지운다(같은 번호를 새로 쥐었으면 남긴다)", async () => {
  const h = setup();
  await openPlain(h);
  const old = h.flow.holdSource("doc-9", new Blob([new Uint8Array([1])]));
  h.flow.holdSource("doc-9", new Blob([new Uint8Array([2])]));
  old();
  assert.deepEqual([...new Uint8Array((await h.flow.reload("doc-9"))!)], [2]);
});

test("시도마다 sourceId 가 다르다", async () => {
  const h = setup();
  await openPlain(h);
  h.flow.release();
  await openPlain(h);
  const ids = h.opens.map((o) => o.sourceId);
  assert.equal(new Set(ids).size, 2);
});

// ---- 엔진 단계의 늦은 결과(검토 I2): A 를 엔진 단계에서 버리고 B 가 여는 중일 때 A 의 결과가 늦게 온다 ----

async function abandonAAtEngineStageThenStartB(h: Harness) {
  h.begin(fakeFile("a.pdf"));
  await tick();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(fakePdf()), password: null, encrypted: false });
  await tick();
  h.flow.abandon();
  h.begin(fakeFile("b.pdf"));
  await tick();
}

async function finishB(h: Harness) {
  h.loads[1]!.done.resolve({ ok: true, pdf: asProxy(fakePdf()), password: null, encrypted: false });
  await tick();
  h.opens[1]!.done.resolve(openResult(h.opens[1]!.sourceId));
  await tick();
}

test("버린 A 의 엔진 성공이 B 가 여는 중에 늦게 와도 B 가 열린다", async () => {
  const h = setup();
  await abandonAAtEngineStageThenStartB(h);
  h.opens[0]!.done.resolve(openResult(h.opens[0]!.sourceId)); // A 의 늦은 엔진 결과
  await tick();
  assert.equal(phaseOf(h).kind, "opening");
  await finishB(h);
  assert.equal(h.store.getState().doc?.name, "b.pdf");
});

test("버린 A 의 엔진 거절이 B 가 여는 중에 늦게 와도(보기 전용 경로) A 가 열리지 않는다", async () => {
  const h = setup();
  await abandonAAtEngineStageThenStartB(h);
  h.opens[0]!.done.reject(new EngineError("damaged", "x"));
  await tick();
  assert.equal(phaseOf(h).kind, "opening");
  assert.equal(h.store.getState().doc, null);
  await finishB(h);
  assert.equal(h.store.getState().doc?.name, "b.pdf");
  assert.equal(h.store.getState().doc?.viewOnly, null);
});

const within = <T>(p: Promise<T>, ms = 50) =>
  Promise.race([p, new Promise<"끝나지 않음">((resolve) => setTimeout(() => resolve("끝나지 않음"), ms))]);

test("버린 A 의 엔진 거절이 늦게 오면 PDF.js 에 쪽 크기를 묻지 않는다(닫은 문서를 건드리지 않는다)", async () => {
  const h = setup();
  await abandonAAtEngineStageThenStartB(h);
  h.opens[0]!.done.reject(new EngineError("damaged", "x"));
  await tick();
  assert.equal(h.geometryCalls.value, 0);
});

test("보기 전용 A 가 쪽 크기를 읽는 동안 버려지면 A 는 열리지 않고 B 가 열린다", async () => {
  const h = setup();
  const gate = deferred<void>();
  h.geometryGate.value = gate;
  h.begin(fakeFile("a.pdf"));
  await tick();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(fakePdf()), password: null, encrypted: false });
  await tick();
  h.opens[0]!.done.reject(new EngineError("damaged", "x"));
  await tick();
  assert.equal(h.geometryCalls.value, 1, "A 가 쪽 크기를 읽는 중");
  h.flow.abandon();
  h.begin(fakeFile("b.pdf"));
  await tick();
  gate.resolve(); // A 의 쪽 크기가 늦게 온다
  await tick();
  assert.equal(h.store.getState().doc, null);
  assert.equal(phaseOf(h).kind, "opening");
  await finishB(h);
  assert.equal(h.store.getState().doc?.name, "b.pdf");
});

test("버린 시도가 뒤늦게 암호를 물으면 묻지 않고 null 로 끝낸다", async () => {
  const h = setup();
  h.begin();
  await tick();
  h.flow.abandon();
  assert.equal(await within(h.loads[0]!.ask(false)), null);
  assert.equal(phaseOf(h).kind, "opening");
});

test("PDF.js 가 못 연 시도는 끝난 것으로 보아 그 File 을 다시 읽어 주지 않는다", async () => {
  const h = setup();
  h.begin();
  await tick();
  h.loads[0]!.done.resolve({ ok: false, reason: "damaged" });
  await tick();
  assert.equal(await h.flow.reload("doc-1"), null);
});

test("보기 전용 경로에서 PDF.js 가 첫 쪽을 못 읽으면 오류 화면이고 PDF.js 문서를 닫는다", async () => {
  const h = setup();
  h.geometryFails.value = true;
  h.begin();
  await tick();
  const pdf = fakePdf();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(pdf), password: null, encrypted: false });
  await tick();
  h.opens[0]!.done.reject(new EngineError("damaged", "x"));
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "error", reason: "damaged", name: "a.pdf" });
  assert.equal(pdf.destroyed, 1);
});

test("엔진과 PDF.js 의 쪽 수가 다르면 보기 전용으로 열고 엔진 문서는 닫는다", async () => {
  const h = setup();
  h.begin();
  await tick();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(fakePdf(3)), password: null, encrypted: false });
  await tick();
  h.opens[0]!.done.resolve(openResult(h.opens[0]!.sourceId, [A4, A4]));
  await tick();
  const doc = h.store.getState().doc!;
  assert.equal(doc.viewOnly, "page-count-mismatch");
  assert.equal(doc.diagnosis, null);
  assert.equal(baseSource(doc).pages.length, 3);
  assert.deepEqual(h.closes, [1]);
  h.flow.release();
  assert.deepEqual(h.closes, [1], "엔진은 이미 닫았으므로 놓을 때 다시 보내지 않는다");
});

// ---- 암호 판정 맞대기(R3-1): PDF.js 가 본 암호 여부와 엔진 판정이 어긋나면 보기 전용 ----

/** PDF.js 판정 encrypted·엔진 판정 encryption 으로 열기를 끝까지 돌리고 문서 상태와 엔진 close 기록을 돌려준다 */
async function openWith(encrypted: boolean, encryption: EncryptionInfo | null, numPages = 2) {
  const h = setup();
  h.begin();
  await tick();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(fakePdf(numPages)), password: null, encrypted });
  await tick();
  h.opens[0]!.done.resolve(openResult(h.opens[0]!.sourceId, [A4, A4], encryption));
  await tick();
  return { h, doc: h.store.getState().doc! };
}

/** 실제 PDF.js(legacy)와 실제 엔진 openDocument 의 판정을 얻는다 */
async function realVerdicts(bytes: Uint8Array, password?: string) {
  const encrypted = await seenByPdfjs(bytes, password);
  const encryption = (await openDocument(bytes, password)).encryption;
  return { encrypted, encryption };
}

// 재현 입력 U-XSA·U-XSV·Upw-XSA(/Encrypt 를 숨긴 교차 참조 스트림 암호 문서)는 두 겹이 따로 막는다 — 어느 겹이든 편집 가능으로 열리지 않는다.
const HIDDEN_ENCRYPT = ["U-XSA", "U-XSV", "Upw-XSA"] as const;
const hiddenPassword = (n: (typeof HIDDEN_ENCRYPT)[number]) => (n === "Upw-XSA" ? OPEN_PASSWORD : undefined);

test("재현 입력 U-XSA·U-XSV·Upw-XSA — 엔진 방어: 실제 openDocument 가 structure-mismatch 로 거절하고, 그 거절로 보기 전용(structure-mismatch)", async () => {
  for (const n of HIDDEN_ENCRYPT) {
    const bytes = await xrefStreamEncryptDoc(n);
    const password = hiddenPassword(n);
    let rejection: unknown;
    await assert.rejects(openDocument(bytes.slice(), password), (e: unknown) => {
      rejection = e;
      return e instanceof EngineError && e.code === "structure-mismatch";
    }, n);
    const h = setup();
    h.begin();
    await tick();
    h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(fakePdf()), password: password ?? null, encrypted: await seenByPdfjs(bytes, password) });
    await tick();
    h.opens[0]!.done.reject(rejection);
    await tick();
    const doc = h.store.getState().doc!;
    assert.equal(doc.viewOnly, "structure-mismatch", n);
    assert.equal(doc.diagnosis, null, n);
    h.flow.release();
    assert.deepEqual(h.closes, [], `${n}: 엔진은 문서를 쥐고 있지 않아 닫지 않는다`);
  }
});

test("재현 입력 U-XSA·U-XSV·Upw-XSA — 맞대기 방어(엔진 판정과 무관하게): 실제 두 암호 판정이 어긋나 보기 전용(encryption-mismatch)이고 엔진 문서는 닫는다", async () => {
  for (const n of HIDDEN_ENCRYPT) {
    const bytes = await xrefStreamEncryptDoc(n);
    // 엔진의 암호 판정은 openDocument 가 encryption 을 정하는 그 함수로 얻는다(구조 판정이 먼저 막아도 맞대기를 따로 시험한다)
    const encryption = await readEncryptionInfo(bytes);
    const encrypted = await seenByPdfjs(bytes, hiddenPassword(n));
    assert.equal(encrypted, true, `${n}: 전제 — PDF.js 는 암호 문서로 본다`);
    assert.equal(encryption, null, `${n}: 전제 — 엔진의 암호 판정은 암호 없음`);
    const { h, doc } = await openWith(encrypted, encryption);
    assert.equal(doc.viewOnly, "encryption-mismatch", n);
    assert.equal(doc.diagnosis, null, n);
    assert.deepEqual(h.closes, [1], n);
    h.flow.release();
    assert.deepEqual(h.closes, [1], `${n}: 이미 닫은 엔진을 다시 닫지 않는다`);
  }
});

test("암호 없는 fixture·편집 제한 fixture·열기 암호 fixture 는 두 판정이 같아 편집 가능", async () => {
  const cases: Array<[string, string | undefined]> = [
    ["ko-nanumgothic.pdf", undefined],
    ["en-times.pdf", undefined],
    ["ko-nanumgothic-restricted.pdf", undefined],
    ["ko-nanumgothic-open.pdf", OPEN_PASSWORD],
  ];
  for (const [f, password] of cases) {
    const { encrypted, encryption } = await realVerdicts(readFixture(f), password);
    const { h, doc } = await openWith(encrypted, encryption);
    assert.equal(doc.viewOnly, null, f);
    assert.notEqual(doc.diagnosis, null, f);
    assert.deepEqual(h.closes, [], f);
  }
});

test("반대 방향(PDF.js 는 암호 아님, 엔진은 암호)도 보기 전용", async () => {
  const { encryption } = await realVerdicts(readFixture("ko-nanumgothic-restricted.pdf"));
  assert.notEqual(encryption, null);
  const { doc } = await openWith(false, encryption);
  assert.equal(doc.viewOnly, "encryption-mismatch");
});

test("쪽 수와 암호가 둘 다 어긋나면 encryption-mismatch 가 이긴다", async () => {
  const { doc, h } = await openWith(true, null, 3);
  assert.equal(doc.viewOnly, "encryption-mismatch");
  assert.equal(baseSource(doc).pages.length, 3, "쪽은 PDF.js 기준");
  assert.deepEqual(h.closes, [1]);
});

// ---- 정규화본 표시(과제 2b): 편집 가능 문서는 엔진이 다시 쓴 바이트를 PDF.js 로 새로 열어 그린다 ----

/** 원본 PDF.js 열기·엔진 열기까지 끝내 정규화 요청이 나간 상태로 만든다 */
async function untilNormalize(h: Harness, name = "a.pdf", pages: PageInfo[] = [A4, A4]) {
  const original = fakePdf(pages.length);
  const before = { loads: h.loads.length, opens: h.opens.length };
  h.begin(fakeFile(name));
  await tick();
  h.loads[before.loads]!.done.resolve({ ok: true, pdf: asProxy(original), password: null, encrypted: false });
  await tick();
  const open = h.opens[before.opens]!;
  open.done.resolve(openResult(open.sourceId, pages));
  await tick();
  return { original, sourceId: open.sourceId };
}

test("정규화: 끝날 때까지 여는 중(스켈레톤)이고, 받은 바이트를 복사 없이 PDF.js 에 넘겨 그 문서로 ready", async () => {
  const h = setup({ manualNormalize: true });
  const { original, sourceId } = await untilNormalize(h);
  assert.deepEqual(h.normalizes.map((n) => n.sourceId), [sourceId]);
  assert.equal(phaseOf(h).kind, "opening");
  const buffer = new Uint8Array([7, 7, 7]).buffer;
  h.normalizes[0]!.done.resolve(buffer);
  await tick();
  assert.equal(h.normLoads.length, 1);
  assert.equal(h.normLoads[0]!.bytes.buffer, buffer, "받은 버퍼 그대로(사본 없음)");
  assert.equal(phaseOf(h).kind, "opening", "정규화본이 열리기 전에는 원본을 보여 주지 않는다");
  const shown = fakePdf(2, [A4, A4]);
  h.normLoads[0]!.done.resolve({ ok: true, pdf: asProxy(shown), password: null, encrypted: false });
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "ready" });
  const doc = h.store.getState().doc!;
  assert.equal(baseSource(doc).pdf, asProxy(shown));
  assert.equal(doc.viewOnly, null);
  assert.deepEqual(baseSource(doc).pages, [A4, A4], "쪽 정보는 엔진 것");
  assert.equal(original.destroyed, 1);
  assert.equal(shown.destroyed, 0);
  assert.deepEqual(h.closes, [], "엔진은 문서를 쥔 채다");
});

/** 정규화 실패 → 보기 전용(normalize-failed): 원본을 보이고 엔진은 닫는다 */
async function expectNormalizeFailed(h: Harness, original: FakePdf) {
  await tick();
  const doc = h.store.getState().doc!;
  assert.equal(doc.viewOnly, "normalize-failed");
  assert.equal(baseSource(doc).pdf, asProxy(original), "원본 PDF.js 문서를 그대로 보인다");
  assert.equal(original.destroyed, 0);
  assert.equal(doc.diagnosis, null);
  assert.deepEqual(h.closes, [1], "엔진 문서는 닫는다");
  h.flow.release();
  assert.deepEqual(h.closes, [1], "이미 닫은 엔진을 다시 닫지 않는다");
}

test("정규화: 엔진이 정규화본을 만들지 못하면 보기 전용(normalize-failed)", async () => {
  const h = setup({ manualNormalize: true });
  const { original } = await untilNormalize(h);
  h.normalizes[0]!.done.reject(new EngineError("damaged", "x"));
  await expectNormalizeFailed(h, original);
  assert.equal(h.normLoads.length, 0);
});

test("정규화: PDF.js 가 정규화본을 열지 못하거나(손상) 암호를 물으면(cancelled) 보기 전용", async () => {
  for (const reason of ["damaged", "cancelled"] as const) {
    const h = setup({ manualNormalize: true });
    const { original } = await untilNormalize(h);
    h.normalizes[0]!.done.resolve(new ArrayBuffer(3));
    await tick();
    h.normLoads[0]!.done.resolve({ ok: false, reason });
    await expectNormalizeFailed(h, original);
  }
});

test("정규화: 정규화본 열기가 예외를 던져도 보기 전용", async () => {
  const h = setup({ manualNormalize: true });
  const { original } = await untilNormalize(h);
  h.normalizes[0]!.done.resolve(new ArrayBuffer(3));
  await tick();
  h.normLoads[0]!.done.reject(new Error("boom"));
  await expectNormalizeFailed(h, original);
});

test("정규화: 정규화본이 암호 문서로 보이거나 쪽 수·크기·회전이 엔진과 다르면 보기 전용이고 정규화본은 닫는다", async () => {
  const ROTATED: PageInfo = { ...A4, rotation: 90 };
  const WIDER: PageInfo = { ...A4, box: [0, 0, 596, 842] };
  const UNIT: PageInfo = { ...A4, userUnit: 2 };
  const cases: Array<[string, FakePdf, boolean]> = [
    ["암호", fakePdf(2, [A4, A4]), true],
    ["쪽 수", fakePdf(3, [A4, A4, A4]), false],
    ["회전", fakePdf(2, [A4, ROTATED]), false],
    ["크기", fakePdf(2, [WIDER, A4]), false],
    ["UserUnit", fakePdf(2, [A4, UNIT]), false],
  ];
  for (const [label, shown, encrypted] of cases) {
    const h = setup({ manualNormalize: true });
    const { original } = await untilNormalize(h);
    h.normalizes[0]!.done.resolve(new ArrayBuffer(3));
    await tick();
    h.normLoads[0]!.done.resolve({ ok: true, pdf: asProxy(shown), password: null, encrypted });
    await tick();
    assert.equal(h.store.getState().doc?.viewOnly, "normalize-failed", label);
    assert.equal(shown.destroyed, 1, `${label}: 정규화본은 닫는다`);
    await expectNormalizeFailed(h, original);
  }
});

test("정규화: 쪽 크기 비교는 소수 표기 차이(1e-6 상대)만 같은 것으로 본다", async () => {
  const h = setup({ manualNormalize: true });
  await untilNormalize(h, "a.pdf", [{ ...A4, box: [0, 0, 595.2756, 841.8898] }]);
  h.normalizes[0]!.done.resolve(new ArrayBuffer(3));
  await tick();
  const shown = fakePdf(1, [{ ...A4, box: [0, 0, 595.2756000000001, 841.8898] }]);
  h.normLoads[0]!.done.resolve({ ok: true, pdf: asProxy(shown), password: null, encrypted: false });
  await tick();
  assert.equal(h.store.getState().doc?.viewOnly, null);
});

test("정규화: 엔진이 보기 전용으로 판정한 문서(엔진 오류·쪽 수·암호 어긋남)는 정규화하지 않는다", async () => {
  const h = setup({ manualNormalize: true });
  h.begin();
  await tick();
  h.loads[0]!.done.resolve({ ok: true, pdf: asProxy(fakePdf(3)), password: null, encrypted: false });
  await tick();
  h.opens[0]!.done.resolve(openResult(h.opens[0]!.sourceId, [A4, A4]));
  await tick();
  assert.equal(h.store.getState().doc?.viewOnly, "page-count-mismatch");
  const { doc } = await openWith(true, null);
  assert.equal(doc.viewOnly, "encryption-mismatch");
  const e = setup({ manualNormalize: true });
  e.begin();
  await tick();
  e.loads[0]!.done.resolve({ ok: true, pdf: asProxy(fakePdf(1)), password: null, encrypted: false });
  await tick();
  e.opens[0]!.done.reject(new EngineError("structure-mismatch", "x"));
  await tick();
  assert.equal(e.store.getState().doc?.viewOnly, "structure-mismatch");
  assert.equal(h.normalizes.length + e.normalizes.length, 0);
});

test("정규화 중에 다른 파일을 열면: A 의 늦은 정규화본은 열지 않고, B 가 열린다", async () => {
  const h = setup({ manualNormalize: true });
  const a = await untilNormalize(h, "a.pdf");
  h.flow.abandon();
  assert.equal(a.original.destroyed, 1);
  assert.deepEqual(h.closes, [1]);
  const b = await untilNormalize(h, "b.pdf");
  h.normalizes[0]!.done.resolve(new ArrayBuffer(3)); // A 의 늦은 정규화본
  await tick();
  assert.equal(h.normLoads.length, 0, "버린 A 의 정규화본은 PDF.js 에 넘기지 않는다");
  assert.equal(phaseOf(h).kind, "opening");
  h.normalizes[1]!.done.resolve(new ArrayBuffer(3));
  await tick();
  const shownB = fakePdf(2, [A4, A4]);
  h.normLoads[0]!.done.resolve({ ok: true, pdf: asProxy(shownB), password: null, encrypted: false });
  await tick();
  const doc = h.store.getState().doc!;
  assert.equal(doc.name, "b.pdf");
  assert.equal(doc.sourceId, b.sourceId);
  assert.equal(baseSource(doc).pdf, asProxy(shownB));
  assert.equal(b.original.destroyed, 1);
});

test("정규화 중에 버린 A 의 늦은 정규화 실패는 엔진을 다시 닫지 않고 B 를 보기 전용으로 만들지 않는다", async () => {
  const h = setup({ manualNormalize: true });
  await untilNormalize(h, "a.pdf");
  h.flow.abandon();
  await untilNormalize(h, "b.pdf");
  h.normalizes[0]!.done.reject(new EngineError("internal", "x"));
  await tick();
  assert.deepEqual(h.closes, [1], "abandon 의 close 하나뿐");
  h.normalizes[1]!.done.resolve(new ArrayBuffer(3));
  await tick();
  h.normLoads[0]!.done.resolve({ ok: true, pdf: asProxy(fakePdf(2, [A4, A4])), password: null, encrypted: false });
  await tick();
  assert.equal(h.store.getState().doc?.viewOnly, null);
  assert.equal(h.store.getState().doc?.name, "b.pdf");
});

test("정규화본을 PDF.js 가 여는 중에 버리면 열기를 멈추고(signal), 늦게 열린 정규화본은 닫는다", async () => {
  const h = setup({ manualNormalize: true });
  const a = await untilNormalize(h);
  h.normalizes[0]!.done.resolve(new ArrayBuffer(3));
  await tick();
  h.flow.abandon();
  assert.equal(h.normLoads[0]!.signal.aborted, true);
  assert.equal(a.original.destroyed, 1);
  const late = fakePdf(2, [A4, A4]);
  h.normLoads[0]!.done.resolve({ ok: true, pdf: asProxy(late), password: null, encrypted: false });
  await tick();
  assert.equal(late.destroyed, 1);
  assert.equal(h.store.getState().doc, null);
  assert.deepEqual(h.closes, [1]);
});

test("정규화본의 쪽을 맞대는 중에 버리면 정규화본을 닫고 열지 않는다", async () => {
  const h = setup({ manualNormalize: true });
  await untilNormalize(h);
  h.normalizes[0]!.done.resolve(new ArrayBuffer(3));
  await tick();
  const gate = deferred<void>();
  const shown = fakePdf(2);
  // geometry 가 없는 가짜라 쪽 크기 읽기가 geometryGate 에 걸린다(LETTER·A4 → 맞대기 실패 쪽이지만 버림이 먼저)
  h.geometryGate.value = gate;
  h.normLoads[0]!.done.resolve({ ok: true, pdf: asProxy(shown), password: null, encrypted: false });
  await tick();
  assert.ok(h.geometryCalls.value > 0);
  h.flow.abandon();
  gate.resolve();
  await tick();
  assert.equal(shown.destroyed, 1);
  assert.equal(h.store.getState().doc, null);
  assert.deepEqual(h.closes, [1], "버림의 close 만(보기 전용으로 내리며 다시 닫지 않는다)");
});

test("정규화 중 취소(첫 화면으로)하면 늦은 결과가 화면을 바꾸지 않는다", async () => {
  const h = setup({ manualNormalize: true });
  await untilNormalize(h);
  h.flow.cancel();
  assert.deepEqual(phaseOf(h), { kind: "empty" });
  h.normalizes[0]!.done.resolve(new ArrayBuffer(3));
  await tick();
  assert.equal(h.normLoads.length, 0);
  assert.deepEqual(phaseOf(h), { kind: "empty" });
});

test("정규화 중에도 reload 는 그 File 을 다시 읽어 준다(엔진 재시작 뒤 재열기)", async () => {
  const h = setup({ manualNormalize: true });
  const { sourceId } = await untilNormalize(h);
  assert.deepEqual([...new Uint8Array((await h.flow.reload(sourceId))!)], [1, 2, 3, 4]);
});

test("정규화본이 열린 직후 어느 마이크로태스크에서 버려도 정규화본은 정확히 한 번 닫히거나 화면에 남는다(open-finish 겹 방어)", async () => {
  // openEditableSource 는 돌려주기 직전에 live 를 보지만, 그 뒤 finishOpen 이 이어받기까지 마이크로태스크 몇 개가 있다.
  // 그 틈의 버림은 finishOpen 의 stale 갈래만 정규화본을 닫는다 — 깊이를 훑어 틈이 어디든 새지 않음을 고정한다
  const outcomes = new Set<string>();
  for (let depth = 0; depth <= 20; depth++) {
    const h = setup({ manualNormalize: true });
    await untilNormalize(h);
    h.normalizes[0]!.done.resolve(new ArrayBuffer(3));
    await tick();
    const shown = fakePdf(2, [A4, A4]);
    h.normLoads[0]!.done.resolve({ ok: true, pdf: asProxy(shown), password: null, encrypted: false });
    let chain = Promise.resolve();
    for (let i = 0; i < depth; i++) chain = chain.then(() => {});
    void chain.then(() => h.flow.abandon());
    await tick();
    const doc = h.store.getState().doc;
    if (doc === null) {
      assert.equal(shown.destroyed, 1, `깊이 ${depth}: 버렸으면 정규화본을 닫는다`);
    } else {
      assert.equal(baseSource(doc).pdf, asProxy(shown), `깊이 ${depth}`);
      assert.equal(shown.destroyed, 0, `깊이 ${depth}: 화면이 쥔 정규화본은 닫지 않는다`);
    }
    outcomes.add(doc === null ? "버림" : "열림");
  }
  // 훑은 깊이가 「열리기 전 버림」부터 「열린 뒤」까지 걸쳐야 그 사이의 틈도 지난다(open-finish 의 겹 방어를 지우면 이 시험이 실패한다)
  assert.deepEqual([...outcomes].sort(), ["버림", "열림"]);
});
