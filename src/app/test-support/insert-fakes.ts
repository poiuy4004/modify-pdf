// 끼워 넣기 흐름(insert-flow.ts) 시험용 가짜: 스토어(실제 리듀서), 엔진(addSource·dropSource·normalize), PDF.js(load·
// loadNormalized·pageGeometry·close), 파일 읽기·앞부분 읽기, 원본 쥐기. 파일마다 대본(Script)을 주면 그대로 움직이고,
// pause 로 단계 하나를 붙잡아 그 사이에 취소·문서 바꾸기를 끼울 수 있다. 만든 PDF.js 문서와 닫힌 횟수·엔진 호출·쥐기를 모두 센다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createDocState, type SourceId } from "../../core/doc-state.ts";
import { createHistory } from "../../core/history.ts";
import type { FormSummary } from "../../core/form-fields.ts";
import { EngineError, type EngineErrorCode } from "../../engine/errors.ts";
import type { EncryptionInfo, OpenResult, PageInfo } from "../../engine/protocol.ts";
import type { LoadOutcome } from "../../viewer/load-document.ts";
import { initialAppState, reduceApp, type AppAction, type AppState, type AppStore } from "../app-store.ts";
import type { InsertDeps } from "../insert-flow.ts";
import { makeOpenDoc } from "./open-doc.ts";

export const A4: PageInfo = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };
export const MB = 1024 * 1024;

export const RESTRICTED: EncryptionInfo = {
  method: "aes-128", keyBits: 128, v: 4, r: 4, permissionBits: -1, canModify: false, hasOpenPassword: false,
};

export type Step = "read" | "load" | "add" | "normalize";

export interface Script {
  /** PDF.js 가 본 쪽 수(기본 3) */
  pages?: number;
  /** 엔진이 본 쪽 수(기본 pages) */
  enginePages?: number;
  /** PDF.js 가 이 암호를 묻는다 */
  password?: string;
  /** PDF.js 가 본 암호 여부(기본: password 가 있으면 참) */
  pdfjsEncrypted?: boolean;
  /** 엔진이 본 암호(기본: password 가 있으면 RESTRICTED 꼴, 없으면 null) */
  encryption?: EncryptionInfo | null;
  engineError?: EngineErrorCode;
  pdfjsFails?: boolean;
  readFails?: boolean;
  /** 앞부분(기본 %PDF-1.7) */
  head?: string;
  size?: number;
  dropped?: number;
  largeImagePages?: number[] | null;
  /** 엔진이 싣는 양식 칸 요약(앱은 끼워 넣은 문서의 것을 저장하지 않는다) */
  forms?: FormSummary;
  /** 이 단계에서 붙잡는다(release 로 놓는다) */
  pause?: Step;
}

export interface FakePdf {
  readonly name: string;
  readonly kind: "original" | "normalized";
  readonly numPages: number;
  closed: number;
}

interface Deferred {
  promise: Promise<void>;
  resolve(): void;
}
function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

export const tick = () => new Promise<void>((r) => setTimeout(r, 0));
/** 붙잡은 단계가 생길 때까지(또는 흐름이 멈출 때까지) 몇 번 돌린다 */
export async function settle(n = 20): Promise<void> {
  for (let i = 0; i < n; i++) await tick();
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function fakeFile(name: string, size = 100): File {
  return { name, size } as unknown as File;
}

export interface Harness {
  store: AppStore;
  deps: InsertDeps;
  state(): AppState;
  dispatched: AppAction[];
  pdfs: FakePdf[];
  added: { id: SourceId; name: string; password: string | undefined }[];
  dropped: SourceId[];
  holds: Map<SourceId, { held: number; released: number }>;
  reads: string[];
  heads: string[];
  signals: AbortSignal[];
  /** 붙잡힌 단계를 놓는다 */
  release(name: string, step: Step): void;
  paused(name: string, step: Step): boolean;
  scripts: Map<string, Script>;
  file(name: string, script?: Script): File;
}

function makeStore(opts: { baseBytes?: number; pageCount?: number; viewOnly?: boolean }) {
  const pageCount = opts.pageCount ?? 5;
  const history = createHistory(createDocState({ id: "a", name: "a.pdf", byteLength: opts.baseBytes ?? 3, pageCount }));
  const doc = makeOpenDoc({ sourceId: "a", pageCount, history, viewOnly: opts.viewOnly ? "damaged" : null });
  let state = reduceApp({ ...initialAppState, phase: { kind: "opening", name: doc.name } }, { type: "opened", doc });
  state = reduceApp(state, { type: "current-page", page: 2 });
  const dispatched: AppAction[] = [];
  const listeners = new Set<() => void>();
  const store: AppStore = {
    getState: () => state,
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    dispatch(action) {
      dispatched.push(action);
      const next = reduceApp(state, action);
      if (next === state) return;
      state = next;
      for (const cb of [...listeners]) cb();
    },
  };
  return { store, dispatched };
}

export function harness(opts: { baseBytes?: number; pageCount?: number; viewOnly?: boolean } = {}): Harness {
  const { store, dispatched } = makeStore(opts);
  const scripts = new Map<string, Script>();
  const pdfs: FakePdf[] = [];
  const added: Harness["added"] = [];
  const dropped: SourceId[] = [];
  const holds = new Map<SourceId, { held: number; released: number }>();
  const reads: string[] = [];
  const heads: string[] = [];
  const signals: AbortSignal[] = [];
  const gates = new Map<string, Deferred>();
  const names = new Map<SourceId, string>();
  let seq = 100;
  const scriptOf = (name: string): Script => scripts.get(name) ?? {};
  const gate = async (name: string, step: Step) => {
    if (scriptOf(name).pause !== step) return;
    const d = deferred();
    gates.set(`${name}|${step}`, d);
    await d.promise;
  };
  const pdf = (name: string, kind: FakePdf["kind"], numPages: number): PDFDocumentProxy => {
    const p: FakePdf = { name, kind, numPages, closed: 0 };
    pdfs.push(p);
    return p as unknown as PDFDocumentProxy;
  };
  const deps: InsertDeps = {
    store,
    readHead: async (file) => {
      heads.push(file.name);
      return enc.encode(scriptOf(file.name).head ?? "%PDF-1.7\n");
    },
    read: async (file, signal) => {
      reads.push(file.name);
      signals.push(signal);
      await gate(file.name, "read");
      if (signal.aborted) throw new DOMException("취소", "AbortError");
      if (scriptOf(file.name).readFails) throw new Error("읽기 실패");
      return enc.encode(file.name);
    },
    nextSourceId: () => `doc-${++seq}`,
    holdSource(id) {
      const h = holds.get(id) ?? { held: 0, released: 0 };
      h.held++;
      holds.set(id, h);
      return () => void h.released++;
    },
    engine: {
      async addSource(id, bytes, password) {
        const name = dec.decode(new Uint8Array(bytes));
        added.push({ id, name, password });
        names.set(id, name);
        await gate(name, "add");
        const s = scriptOf(name);
        if (s.engineError !== undefined) throw new EngineError(s.engineError, "가짜");
        const n = s.enginePages ?? s.pages ?? 3;
        const encryption = s.encryption !== undefined ? s.encryption : s.password !== undefined ? RESTRICTED : null;
        const result: OpenResult = {
          sourceId: id, pages: Array.from({ length: n }, () => A4), encryption, byteLength: 4,
          diagnosis: { scan: null, signatureCount: 0, restricted: false, encryptedWithOpenPassword: false, oversize: { pages: false, bytes: false } },
          largeImagePages: s.largeImagePages === undefined ? [] : s.largeImagePages,
          ...(s.dropped === undefined ? {} : { droppedObjects: s.dropped }),
          ...(s.forms === undefined ? {} : { forms: s.forms }),
        };
        return result;
      },
      async dropSource(id) {
        dropped.push(id);
      },
      async normalize(id) {
        const name = names.get(id) ?? "";
        await gate(name, "normalize");
        return enc.encode(name).slice().buffer;
      },
    },
    viewer: {
      async load(bytes, ask, signal): Promise<LoadOutcome> {
        const name = dec.decode(bytes);
        await gate(name, "load");
        if (signal.aborted) return { ok: false, reason: "cancelled" };
        const s = scriptOf(name);
        if (s.pdfjsFails) return { ok: false, reason: "damaged" };
        let given: string | null = null;
        if (s.password !== undefined) {
          let wrong = false;
          for (;;) {
            const pw = await ask(wrong);
            if (pw === null || signal.aborted) return { ok: false, reason: "cancelled" };
            if (pw === s.password) {
              given = pw;
              break;
            }
            wrong = true;
          }
        }
        const encrypted = s.pdfjsEncrypted ?? s.password !== undefined;
        return { ok: true, pdf: pdf(name, "original", s.pages ?? 3), password: given, encrypted };
      },
      async loadNormalized(bytes) {
        const name = dec.decode(bytes);
        const s = scriptOf(name);
        return { ok: true, pdf: pdf(name, "normalized", s.enginePages ?? s.pages ?? 3), password: null, encrypted: false };
      },
      pageGeometry: async () => A4,
      close: async (p) => {
        (p as unknown as FakePdf).closed++;
      },
    },
  };
  return {
    store,
    deps,
    state: () => store.getState(),
    dispatched,
    pdfs,
    added,
    dropped,
    holds,
    reads,
    heads,
    signals,
    scripts,
    release(name, step) {
      gates.get(`${name}|${step}`)?.resolve();
    },
    paused: (name, step) => gates.has(`${name}|${step}`),
    file(name, script) {
      if (script !== undefined) scripts.set(name, script);
      return fakeFile(name, script?.size ?? 100);
    },
  };
}

/** 이 이름의 PDF.js 문서들(원본·정규화본) */
export function pdfsOf(h: Harness, name: string): FakePdf[] {
  return h.pdfs.filter((p) => p.name === name);
}

export const order = (h: Harness) => h.state().doc!.history.present.order;
export const commits = (h: Harness) => h.dispatched.filter((a) => a.type === "insert-commit").length;
