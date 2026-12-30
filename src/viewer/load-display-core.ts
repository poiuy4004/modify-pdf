// 화면 표시용 문서 열기의 흐름(암호 묻기·취소·암호 여부 판정). PDF.js 를 직접 부르지 않고 deps 로 받아,
// 실제 PDF.js 워커 없이 Node 에서 시험한다(과제 2 검토 M1). 실제 연결은 load-document.ts 의 loadForDisplay.
import type { PDFDocumentProxy } from "pdfjs-dist";

export type LoadOutcome =
  /** encrypted: PDF.js 가 본 암호 문서 여부(판정하지 못했으면 참). 엔진 판정과 맞대는 데 쓴다(R3-1) */
  | { ok: true; pdf: PDFDocumentProxy; password: string | null; encrypted: boolean }
  | { ok: false; reason: "damaged" | "cancelled" };

/** PDF.js 의 PDFDocumentLoadingTask 에서 쓰는 부분 */
export interface DisplayLoadingTask {
  readonly promise: Promise<PDFDocumentProxy>;
  /** PDF.js 의 task.onPassword 에 handler 를 단다 */
  listenPassword(handler: (update: (password: string) => void, reason: number) => void): void;
  destroy(): Promise<void>;
}

export interface DisplayLoadDeps {
  open(bytes: Uint8Array): DisplayLoadingTask;
  /** 연 문서의 암호 여부(encryption-probe.ts 의 pdfjsSeesEncryption) */
  seesEncryption(pdf: PDFDocumentProxy): Promise<boolean>;
  close(pdf: PDFDocumentProxy): Promise<void>;
  /** onPassword 의 reason 가운데 「암호가 틀림」 값(PasswordResponses.INCORRECT_PASSWORD) */
  readonly incorrectPassword: number;
}

/** load-document.ts 의 loadForDisplay 와 같은 약속. deps 만 다르다 */
export async function loadWithDeps(
  deps: DisplayLoadDeps,
  bytes: Uint8Array,
  askPassword: (wrong: boolean) => Promise<string | null>,
  signal?: AbortSignal,
): Promise<LoadOutcome> {
  if (signal?.aborted) return { ok: false, reason: "cancelled" };
  const task = deps.open(bytes);
  let cancelled = false;
  let given: string | null = null;
  const stop = () => {
    cancelled = true;
    void task.destroy();
  };
  signal?.addEventListener("abort", stop, { once: true });
  task.listenPassword((update, reason) => {
    askPassword(reason === deps.incorrectPassword).then(
      (password) => {
        if (password === null || cancelled) return stop();
        given = password; // 마지막으로 준 암호가 받아들여진 암호다
        update(password);
      },
      stop,
    );
  });
  try {
    const pdf = await task.promise;
    // 암호 여부는 같은 "문서 여는 중" 안에서 바로 구한다. 묻는 동안 취소되면 아래에서 닫는다
    const encrypted = cancelled ? true : await deps.seesEncryption(pdf);
    if (!cancelled) return { ok: true, pdf, password: given, encrypted };
    void deps.close(pdf);
    return { ok: false, reason: "cancelled" };
  } catch {
    return { ok: false, reason: cancelled ? "cancelled" : "damaged" };
  } finally {
    signal?.removeEventListener("abort", stop);
  }
}
