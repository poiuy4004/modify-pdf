// 엔진 테스트 전용: 저장 결과를 poppler 로 읽고 그려 원본과 맞대는 도우미(Node 전용, 본 코드에서 가져오지 않는다).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import { createDocState } from "../../core/doc-state.ts";
import type { DocState, SourceId } from "../../core/doc-state.ts";
import { openDocument } from "../open.ts";
import type { OpenedDocument } from "../open.ts";
import { requirePoppler } from "./fixtures.ts";

/** 원본 묶음과 바탕 상태: 첫 항목이 바탕 */
export async function session(entries: readonly [SourceId, Uint8Array, string?][]): Promise<{ sources: Map<SourceId, OpenedDocument>; state: DocState }> {
  const sources = new Map<SourceId, OpenedDocument>();
  for (const [id, bytes, password] of entries) sources.set(id, await openDocument(bytes, password));
  const [id] = entries[0] as [SourceId, Uint8Array];
  const base = sources.get(id) as OpenedDocument;
  return { sources, state: createDocState({ id, name: `${id}.pdf`, byteLength: base.original.length, pageCount: base.pages.length }) };
}

/** poppler 쪽 수 */
export function popplerPages(bytes: Uint8Array, password?: string): number {
  requirePoppler("pdfinfo");
  const out = inTemp({ "a.pdf": bytes }, (dir) =>
    execFileSync("pdfinfo", [...(password !== undefined ? ["-upw", password] : []), join(dir, "a.pdf")], { encoding: "utf8" }));
  return Number(/Pages:\s+(\d+)/.exec(out)?.[1] ?? NaN);
}

/** 쪽 하나(1부터)의 pdftotext 글자(공백 정규화) */
export function pageText(bytes: Uint8Array, page: number, password?: string): string {
  requirePoppler("pdftotext");
  const out = inTemp({ "a.pdf": bytes }, (dir) => execFileSync("pdftotext", [
    ...(password !== undefined ? ["-upw", password] : []), "-f", String(page), "-l", String(page), join(dir, "a.pdf"), "-",
  ], { encoding: "utf8" }));
  return out.replace(/\s+/g, " ").trim();
}

/** 쪽 하나(1부터)를 pdftoppm 으로 그린 PPM 바이트(50dpi) */
export function renderPage(bytes: Uint8Array, page: number, password?: string): Buffer {
  return inTemp({ "a.pdf": bytes }, (dir) => {
    execFileSync("pdftoppm", [...(password !== undefined ? ["-upw", password] : []), "-r", "50", "-f", String(page), "-l", String(page), join(dir, "a.pdf"), join(dir, "out")]);
    const file = readdirSync(dir).find((f) => f.startsWith("out"));
    if (file === undefined) throw new Error("pdftoppm 출력 없음");
    return readFileSync(join(dir, file));
  });
}

/** 결과 쪽들의 /Rotate 를 rotations[i] 로 되돌린 사본(사전 검증 P3 unrotate-compare — 돌린 그림끼리는 화소가 갈린다) */
export async function withRotations(bytes: Uint8Array, rotations: readonly number[], password?: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, ...(password !== undefined ? { password } : {}) });
  doc.getPages().forEach((p, i) => p.node.set(PDFName.of("Rotate"), PDFNumber.of(rotations[i] ?? 0)));
  return doc.save({ useObjectStreams: false });
}

function inTemp<T>(files: Record<string, Uint8Array>, fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "modifypdf-build-"));
  try {
    for (const [name, b] of Object.entries(files)) writeFileSync(join(dir, name), b);
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** pdftotext 전체에서 needles 가 나오는 차례(나오지 않는 것은 뺀다) */
export function textOrder(text: string, needles: readonly string[]): string[] {
  return needles.filter((n) => text.includes(n)).sort((a, b) => text.indexOf(a) - text.indexOf(b));
}
