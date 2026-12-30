// 화면 표시용으로 PDF.js 에서 문서를 연다. 암호가 필요하면 askPassword 로 묻고, 틀리면 wrong=true 로 다시 묻는다.
// getDocument 옵션·onPassword·PasswordResponses·destroy 는 context7(/mozilla/pdfjs-dist)과 설치본
// types/src/display/api.d.ts·build/pdf.mjs 로 확인했다. 6.5.438 에는 isEvalSupported 옵션이 없다.
import { getDocument, PasswordResponses, type PDFDocumentProxy } from "pdfjs-dist";
import type { PageGeometry } from "../core/coords.ts";
import { MAX_IMAGE_PIXELS } from "../core/limits.ts";
import { normalizeRotation } from "../core/coords.ts";
import { pdfjsSeesEncryption } from "./encryption-probe.ts";
import { loadWithDeps } from "./load-display-core.ts";
import type { DisplayLoadDeps, LoadOutcome } from "./load-display-core.ts";
import { PDFJS_ASSET_URLS, PDFJS_VERBOSITY, sharedPdfWorker } from "./pdfjs-setup.ts";

export type { LoadOutcome } from "./load-display-core.ts";

const PDFJS_DISPLAY: DisplayLoadDeps = {
  open: (bytes) => {
    const task = getDocument({
      data: bytes,
      worker: sharedPdfWorker(),
      ...PDFJS_ASSET_URLS,
      cMapPacked: true,
      verbosity: PDFJS_VERBOSITY,
      // 그리기 전용 워커(rendererSrc)는 쓰지 않는다(워커는 문서 워커 하나뿐). 그 대가로 쪽 그리기가 화면 스레드에서
      // 돈다 — 과제 9 에서 큰 쪽·여러 쪽을 그릴 때 화면이 멈추지 않는지 성능 확인 항목으로 잰다.
      disableWorkerRendering: true,
      // 그림 하나의 화소 상한(2단계 스펙 5.5, F16). 넘는 그림은 PDF.js 가 그리지 않는다 — 그 쪽은 엔진이 세어 화면이
      // 알린다(OpenResult.largeImagePages, LargeImageNote). maxImageSize 는 설치본 api.d.ts 의 DocumentInitParameters
      maxImageSize: MAX_IMAGE_PIXELS,
    });
    return {
      promise: task.promise,
      listenPassword: (handler) => {
        task.onPassword = handler;
      },
      destroy: () => task.destroy(),
    };
  },
  seesEncryption: pdfjsSeesEncryption,
  close: (pdf) => closeDocument(pdf),
  incorrectPassword: PasswordResponses.INCORRECT_PASSWORD,
};

/**
 * @param bytes PDF.js 워커로 transfer 되어 비워진다. 호출한 쪽은 복사본을 넘긴다.
 * @param askPassword null 을 돌려주면 취소로 보고 열기를 멈춘다.
 * @param signal abort 되면 열기를 멈추고 cancelled 를 돌려준다.
 * 흐름(암호 묻기·취소·암호 여부 판정)은 load-display-core.ts 에 있고 거기서 시험한다.
 */
export function loadForDisplay(
  bytes: Uint8Array,
  askPassword: (wrong: boolean) => Promise<string | null>,
  signal?: AbortSignal,
): Promise<LoadOutcome> {
  return loadWithDeps(PDFJS_DISPLAY, bytes, askPassword, signal);
}

const NO_PASSWORD = () => Promise.resolve(null);

/**
 * 엔진이 다시 쓴 정규화본(과제 2b)을 연다. 정규화본에는 암호가 없으므로 암호를 물으면 열지 않는다(cancelled).
 * @param bytes PDF.js 워커로 transfer 되어 비워진다(화면은 따로 사본을 들지 않는다).
 */
export function loadNormalizedForDisplay(bytes: Uint8Array, signal?: AbortSignal): Promise<LoadOutcome> {
  return loadWithDeps(PDFJS_DISPLAY, bytes, NO_PASSWORD, signal);
}

/** PDF.js 가 읽은 쪽의 보이는 영역·회전·UserUnit(0부터 센 번호). 보기 전용 문서의 쪽 크기와, 정규화본을 엔진 쪽 정보와 맞댈 때 쓴다. */
export async function pageGeometry(pdf: PDFDocumentProxy, index: number): Promise<PageGeometry> {
  const page = await pdf.getPage(index + 1);
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = page.view;
  return { box: [x0, y0, x1, y1], rotation: normalizeRotation(page.rotate), userUnit: page.userUnit };
}

/** 문서를 닫는다. 6.5.438 의 PDFDocumentProxy 에는 destroy 가 없고 loadingTask.destroy 로 닫는다(설치본 api.d.ts).
 * 공유 워커를 worker 옵션으로 넘겼으므로 워커는 남는다. */
export function closeDocument(pdf: PDFDocumentProxy): Promise<void> {
  return pdf.loadingTask.destroy();
}
