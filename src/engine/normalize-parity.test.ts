// 과제 2b: 화면과 엔진이 다르게 읽던 꾸민 문서(R1~R10, R7·R10 은 판정으로 보기 전용)에서도 "화면이 그리는 문서(정규화본)의 쪽 글자 = 저장 결과(forceRewrite)의 쪽 글자".
// 판정(편집 가능/보기 전용)은 앱과 같은 순서로 낸다: 엔진 열기 → 암호 판정 맞대기 → 쪽 수.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createDocState } from "../core/doc-state.ts";
import { encryptionAgrees } from "../app/encryption-cross-check.ts";
import { pdfjsSeesEncryption } from "../viewer/encryption-probe.ts";
import { buildDocument } from "./build.ts";
import { isEngineError } from "./errors.ts";
import { openDocument } from "./open.ts";
import { normalizeDocument } from "./rewrite.ts";
import { GAP_DECOY, GAP_NAMES, GAP_REAL, parserGapDoc } from "./test-support/parser-gaps.ts";
import type { GapName } from "./test-support/parser-gaps.ts";

interface View {
  text: string;
  encrypted: boolean;
  pages: number;
}

/** PDF.js(legacy)가 본 쪽별 글자(주석이 있으면 개수 표시)를 | 로 이은 것 */
async function view(bytes: Uint8Array, password?: string): Promise<View> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...(password !== undefined ? { password } : {}) });
  try {
    const pdf = await task.promise;
    const out: string[] = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      // R2e 는 미끼 키로 잘못 푼 내용이라 AES 무작위 키에 따라 쓰레기 바이트가 달라지고, PDF.js 가 글자 뽑기에서 던질 때가 있다
      // — 던진 것도 그 쪽의 "보이는 결과"로 적는다(화면과 저장이 같은 바이트면 같은 결과가 나온다)
      const words = await page
        .getTextContent()
        .then((c) => c.items.map((i) => ("str" in i ? i.str : "")).join(""))
        .catch(() => "[글자 읽기 실패]");
      const annots = (await page.getAnnotations()).length;
      out.push(words + (annots > 0 ? `[주석${annots}]` : ""));
    }
    return { text: out.join("|"), encrypted: await pdfjsSeesEncryption(pdf as unknown as PDFDocumentProxy), pages: pdf.numPages };
  } finally {
    await task.destroy();
  }
}

type Verdict = { kind: "view-only"; reason: string } | { kind: "editable"; original: string; shown: string; saved: string };

async function judge(name: GapName): Promise<Verdict> {
  const bytes = await parserGapDoc(name);
  const original = await view(bytes);
  let doc;
  try {
    doc = await openDocument(bytes.slice());
  } catch (e) {
    return { kind: "view-only", reason: isEngineError(e) ? e.code : "internal" };
  }
  if (!encryptionAgrees(original.encrypted, doc.encryption)) return { kind: "view-only", reason: "encryption-mismatch" };
  if (doc.pages.length !== original.pages) return { kind: "view-only", reason: "page-count-mismatch" };
  const shown = await view(await normalizeDocument(doc));
  assert.equal(shown.encrypted, false, `${name}: 정규화본에는 암호가 없다`);
  assert.equal(shown.pages, doc.pages.length, `${name}: 정규화본 쪽 수 = 엔진 쪽 수`);
  const state = createDocState({ id: "s", name: "x.pdf", byteLength: bytes.length, pageCount: doc.pages.length });
  const built = await buildDocument(new Map([["s", doc]]), state, { forceRewrite: true });
  const saved = await view(built.bytes, doc.openPassword ?? undefined);
  return { kind: "editable", original: original.text, shown: shown.text, saved: saved.text };
}

// 원본 화면(1단계 방식)과 정규화본 화면이 다른 경우 — 예전에는 화면과 저장 결과가 달랐다(과제 2 검토 r2 표)
const SHOWN: Partial<Record<GapName, string>> = {
  R1: GAP_DECOY,
  R1b: GAP_DECOY,
  R2: GAP_DECOY,
  // R2e: 미끼 /Encrypt 로 잘못 푼 내용 — 화면도 저장도 같은 빈 쪽(또는 같은 읽기 실패). 아래에서 따로 본다
  R3: GAP_DECOY,
  R4: GAP_DECOY,
  R5: `${GAP_REAL}DECOY ADDED`,
  R5b: `${GAP_REAL}[주석1]`,
  R5c: `${GAP_REAL}DECOY ADDED`,
  R6: `${GAP_REAL}DECOY ADDED`,
  // R8·R9: pdf-lib 가 PDF.js 와 다른 바이트로 읽은 내용 스트림(R8 간접 /Length + 내용 안의 endstream 낱말, R9 틀린 직접 /Length + 내용 안의
  // stream 낱말 — pdf-lib 만 중첩으로 센다) — 4단계 A 과제 16 부터 판정으로 보기 전용(아래). 직접 /Length 가 틀렸을 뿐 같은 바이트를 읽는 문서는
  // 연다(과제 16 수정 1 — stream-trust.test.ts). 전에는 편집 가능으로 열려 정규화본이 R8 "REAL TEXT"(원본 화면 "REAL TEXTMORE TEXT"), R9 "REAL TEXT streamMORE TEXT"
  // (원본 화면 "REAL TEXT stream")였다 — 화면 = 저장이었지만 원본과 달랐다
  // R10: 쓰는 내용 스트림을 pdf-lib 가 읽지 못한다 — 판정으로 보기 전용(아래)
};

/**
 * 판정으로 보기 전용(structure-mismatch)인 입력: R7 은 같은 번호 객체 미끼, R10 은 보이는 내용(내용 스트림)이 읽지 못한 객체,
 * R8·R9 는 닿는 스트림을 화면과 같은 바이트로 읽었다고 볼 수 없음(structure-check.ts assertStreamLengths — 과제 16·수정 1)
 */
const VIEW_ONLY: ReadonlySet<GapName> = new Set(["R7", "R8", "R9", "R10"]);

for (const name of GAP_NAMES) {
  test(`꾸민 문서 ${name}: 편집 가능이면 화면(정규화본) 글자 = 저장 글자`, async () => {
    const v = await judge(name);
    if (VIEW_ONLY.has(name)) {
      assert.deepEqual(v, { kind: "view-only", reason: "structure-mismatch" }, "겹 방어(structure-mismatch)는 그대로");
      return;
    }
    assert.equal(v.kind, "editable", `${name}: 이 입력은 판정을 지나쳐 편집 가능으로 열린다(그래서 정규화본이 필요하다)`);
    if (v.kind !== "editable") return;
    assert.equal(v.shown, v.saved, `${name}: 화면 = 저장`);
    if (name === "R2e") assert.ok(["", "[글자 읽기 실패]"].includes(v.shown), `${name}: 정규화본은 빈 쪽이거나 읽을 수 없는 쪽(${v.shown})`);
    else assert.equal(v.shown, SHOWN[name], `${name}: 정규화본 글자`);
    assert.notEqual(v.original, v.shown, `${name}: 원본을 그렸다면 화면과 저장이 달랐다(시험의 이빨)`);
  });
}
