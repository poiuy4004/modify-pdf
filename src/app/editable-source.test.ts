// openEditableSource 를 바탕 열기 밖(끼워 넣기 꼴: addSource·dropSource)으로 부를 때의 약속과 쪽 맞대기 규칙.
// 바탕 열기 흐름 전체는 open-flow.test.ts 가 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { EngineError } from "../engine/errors.ts";
import type { OpenResult, PageInfo } from "../engine/protocol.ts";
import { openEditableSource, sameGeometry } from "./editable-source.ts";
import type { EditableSourceDeps, EditableSourceInput } from "./editable-source.ts";

const A4: PageInfo = { box: [0, 0, 595, 842], rotation: 0, userUnit: 1 };
type Fake = { numPages: number; destroyed: number; geometry: PageInfo[] };
const fake = (geometry: PageInfo[]): Fake => ({ numPages: geometry.length, destroyed: 0, geometry });
const proxy = (f: Fake) => f as unknown as PDFDocumentProxy;

function result(pages: PageInfo[]): OpenResult {
  return {
    sourceId: "b",
    pages,
    encryption: null,
    byteLength: 1,
    diagnosis: { scan: null, signatureCount: 0, restricted: false, encryptedWithOpenPassword: false, oversize: { pages: false, bytes: false } },
    largeImagePages: [],
  };
}

function run(opts: { open: () => Promise<OpenResult>; shown?: Fake; normalize?: () => Promise<ArrayBuffer> }) {
  const calls = { released: 0, normalized: [] as string[] };
  const original = fake([A4]);
  const deps: EditableSourceDeps = {
    engine: {
      normalize: (id) => {
        calls.normalized.push(id);
        return opts.normalize ? opts.normalize() : Promise.resolve(new ArrayBuffer(1));
      },
    },
    viewer: {
      loadNormalized: async () => ({ ok: true, pdf: proxy(opts.shown ?? fake([A4])), password: null, encrypted: false }),
      pageGeometry: async (pdf, i) => (pdf as unknown as Fake).geometry[i]!,
      close: async (pdf) => void (pdf as unknown as Fake).destroyed++,
    },
  };
  const input: EditableSourceInput = {
    sourceId: "b",
    original: proxy(original),
    pdfjsEncrypted: false,
    openInEngine: opts.open,
    releaseInEngine: () => void calls.released++,
    live: () => true,
    signal: new AbortController().signal,
  };
  return { calls, original, outcome: openEditableSource(deps, input) };
}

test("끼워 넣기 꼴: 편집 가능이면 정규화본을 돌려주고 원본 PDF.js 문서는 닫지 않는다(호출한 쪽 몫)", async () => {
  const shown = fake([A4]);
  const r = run({ open: async () => result([A4]), shown });
  const outcome = await r.outcome;
  assert.equal(outcome.kind, "editable");
  assert.equal(outcome.kind === "editable" && outcome.pdf, proxy(shown));
  assert.deepEqual(r.calls.normalized, ["b"]);
  assert.equal(r.original.destroyed, 0);
  assert.equal(r.calls.released, 0);
});

test("끼워 넣기 꼴: 엔진이 열지 못하면 그 코드로 보기 전용이고 놓을 것이 없다", async () => {
  const r = run({ open: () => Promise.reject(new EngineError("structure-mismatch", "x")) });
  assert.deepEqual(await r.outcome, { kind: "view-only", reason: "structure-mismatch" });
  assert.equal(r.calls.released, 0);
  assert.deepEqual(r.calls.normalized, []);
});

test("끼워 넣기 꼴: 정규화가 실패하면 normalize-failed 이고 엔진의 그 원본을 놓는다", async () => {
  const r = run({ open: async () => result([A4]), normalize: () => Promise.reject(new EngineError("internal", "x")) });
  assert.deepEqual(await r.outcome, { kind: "view-only", reason: "normalize-failed" });
  assert.equal(r.calls.released, 1);
});

test("sameGeometry: 회전·UserUnit 은 같아야 하고, 상자는 상대 1e-6 까지만 같다고 본다", () => {
  assert.ok(sameGeometry(A4, { ...A4 }));
  assert.ok(sameGeometry(A4, { ...A4, box: [0, 0, 595.0000001, 842] }));
  assert.ok(!sameGeometry(A4, { ...A4, box: [0, 0, 595.01, 842] }));
  assert.ok(!sameGeometry(A4, { ...A4, rotation: 180 }));
  assert.ok(!sameGeometry(A4, { ...A4, userUnit: 1.5 }));
});
