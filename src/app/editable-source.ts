// 원본 하나를 편집용으로 여는 공통 단계(과제 2b): PDF.js 가 원본을 연 뒤 → 엔진이 연다 → 암호·쪽 수 판정 → 편집 가능이면
// 엔진이 다시 쓴 정규화본을 PDF.js 로 새로 열어 화면이 그것을 그린다. 그러면 화면이 보는 문서는 pdf-lib 가 읽은 문서 그대로이고
// 저장도 같은 읽기에서 나오므로, 두 해석기가 꾸민 원본을 다르게 읽어도 "보이는 것이 곧 저장되는 것"이 성립한다.
// 바탕 문서 열기(open-finish.ts)가 쓰고, 끼워 넣기(과제 12)도 openInEngine·releaseInEngine 만 바꿔 같은 함수를 쓴다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { EngineClient } from "../engine/client.ts";
import { isEngineError } from "../engine/errors.ts";
import type { OpenResult, PageInfo } from "../engine/protocol.ts";
import type { ViewOnlyReason } from "./diagnosis-messages.ts";
import { encryptionAgrees } from "./encryption-cross-check.ts";
import type { ViewerPort } from "./open-flow.ts";

export interface EditableSourceDeps {
  engine: Pick<EngineClient, "normalize">;
  viewer: Pick<ViewerPort, "loadNormalized" | "pageGeometry" | "close">;
}

export interface EditableSourceInput {
  sourceId: string;
  /** PDF.js 가 원본으로 연 문서(암호는 이미 받았다). 이 함수는 닫지 않는다 */
  original: PDFDocumentProxy;
  /** PDF.js 가 본 암호 문서 여부(LoadOutcome.encrypted) */
  pdfjsEncrypted: boolean;
  /** 엔진에 그 원본을 연다(바탕: open, 끼워 넣기: addSource) */
  openInEngine(): Promise<OpenResult>;
  /** 엔진이 연 원본을 놓는다(보기 전용으로 내릴 때. 바탕: close, 끼워 넣기: dropSource) */
  releaseInEngine(): void;
  /** 이 열기가 아직 유효한가(버려졌으면 거짓) */
  live(): boolean;
  /** abort 되면 정규화본 PDF.js 열기를 멈춘다 */
  signal: AbortSignal;
}

export type EditableSourceOutcome =
  /** pdf 는 정규화본의 PDF.js 문서(호출한 쪽이 주인). 원본 PDF.js 문서는 호출한 쪽이 닫는다 */
  | { kind: "editable"; result: OpenResult; pdf: PDFDocumentProxy }
  /** 원본을 그대로 보여 준다. 엔진이 연 원본은 이미 놓았다(releaseInEngine) */
  | { kind: "view-only"; reason: ViewOnlyReason }
  /** 도중에 버려졌다(live 거짓). 이 함수가 연 정규화본은 닫았고, 원본·엔진 정리는 버린 쪽이 한다 */
  | { kind: "stale" };

/** PDF.js·pdf-lib 가 쓴 수를 다시 읽은 값이라 거의 같으면 같은 것으로 본다(소수 표기 차이만 흡수) */
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));

export function sameGeometry(a: PageInfo, b: PageInfo): boolean {
  return a.rotation === b.rotation && close(a.userUnit, b.userUnit) && a.box.every((v, i) => close(v, b.box[i] ?? NaN));
}

/** 정규화본의 쪽 수·쪽 크기·회전이 엔진이 읽은 것과 같은가(과제 2b 규칙 5). 쪽 크기 읽기가 실패하면 다르다고 본다 */
async function pagesAgree(viewer: EditableSourceDeps["viewer"], pdf: PDFDocumentProxy, pages: readonly PageInfo[]): Promise<boolean> {
  if (pdf.numPages !== pages.length) return false;
  try {
    const seen = await Promise.all(pages.map((_, i) => viewer.pageGeometry(pdf, i)));
    return seen.every((g, i) => sameGeometry(g, pages[i]!));
  } catch {
    return false;
  }
}

type Shown = { pdf: PDFDocumentProxy } | "failed" | "stale";

/** 정규화본을 받아 PDF.js 로 열고 쪽을 맞대 본다. 실패하면 연 것을 닫는다 */
async function showNormalized(deps: EditableSourceDeps, input: EditableSourceInput, pages: readonly PageInfo[]): Promise<Shown> {
  const { engine, viewer } = deps;
  let bytes: ArrayBuffer;
  try {
    bytes = await engine.normalize(input.sourceId);
  } catch {
    return input.live() ? "failed" : "stale";
  }
  if (!input.live()) return "stale";
  // 바이트는 PDF.js 워커로 transfer 된다 — 화면이 따로 사본을 들지 않는다(과제 2b 규칙 7)
  const outcome = await viewer.loadNormalized(new Uint8Array(bytes), input.signal).catch(() => null);
  if (outcome === null || !outcome.ok) return input.live() ? "failed" : "stale";
  const pdf = outcome.pdf;
  // 정규화본은 암호를 걸지 않는다. PDF.js 가 암호 문서로 보면(판정 실패 포함) 같은 문서라고 믿을 수 없다
  const agrees = !outcome.encrypted && input.live() && (await pagesAgree(viewer, pdf, pages));
  if (agrees && input.live()) return { pdf };
  void viewer.close(pdf).catch(() => {});
  return input.live() ? "failed" : "stale";
}

/** 판정을 거쳐 원본을 편집용으로 연다. 흐름·소유권은 EditableSourceOutcome 참고 */
export async function openEditableSource(deps: EditableSourceDeps, input: EditableSourceInput): Promise<EditableSourceOutcome> {
  let result: OpenResult;
  try {
    result = await input.openInEngine();
  } catch (e) {
    if (!input.live()) return { kind: "stale" };
    return { kind: "view-only", reason: isEngineError(e) ? e.code : "internal" };
  }
  if (!input.live()) return { kind: "stale" };
  // 둘 다 어긋나면 암호 쪽을 이유로 든다(엔진이 암호를 놓친 문서를 다시 쓰면 깨진 파일이 나오므로 더 무거운 이유)
  let reason: ViewOnlyReason | null = !encryptionAgrees(input.pdfjsEncrypted, result.encryption)
    ? "encryption-mismatch"
    : result.pages.length !== input.original.numPages
      ? "page-count-mismatch"
      : null;
  if (reason === null) {
    const shown = await showNormalized(deps, input, result.pages);
    if (shown === "stale") return { kind: "stale" };
    if (shown !== "failed") return { kind: "editable", result, pdf: shown.pdf };
    reason = "normalize-failed";
  }
  input.releaseInEngine();
  return { kind: "view-only", reason };
}
