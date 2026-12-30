// 그림 워커(image-worker.ts)에 그림 파일을 넘겨 넣을 수 있는 모양(ImagePayload + 화면용 bitmap)으로 받는다(과제 14).
//  - 50MB 넘는 파일은 워커에 보내지 않고 거절한다.
//  - 한 번에 하나만 변환한다(큰 그림 여럿을 함께 풀어 메모리를 몰지 않게) — 뒤 요청은 앞 요청이 끝날 때까지 기다린다.
//  - 취소(AbortSignal)·시간 초과·워커 오류(메모리 부족 등)는 워커를 끝내(terminate) 하던 풀기를 멈추고, 다음 요청 때 새로 띄운다.
//  - 늦게 온 결과(이미 끝낸 요청)의 bitmap 은 닫는다.
// 워커 연결 관례는 crc-client.ts 와 같다(Vite 가 별도 청크로 묶도록 new URL 을 new Worker 안에 직접 적는다 — Vite 문서 확인).
import type { PixelSize } from "../core/image-check.ts";
import { IMAGE_CONVERT_TIMEOUT_MS, MAX_IMAGE_FILE_BYTES } from "../core/limits.ts";
import type { ImagePayload } from "../engine/protocol.ts";
import type { ConvertFailReason } from "./image-convert.ts";
import { IMAGE_DAMAGED_TEXT, IMAGE_EMPTY_TEXT, IMAGE_PIXELS_TEXT, IMAGE_TIMEOUT_TEXT, IMAGE_TOO_LARGE_TEXT, IMAGE_UNSUPPORTED_TEXT } from "./image-text.ts";

export interface ConvertedImage {
  readonly payload: ImagePayload;
  readonly bitmap: ImageBitmap;
  readonly downscaledFrom: { width: number; height: number } | null;
  /** 바탕을 믿을 만하게 추정하지 못해 거의 흰 곳만 지웠다(image-convert.ts ConvertOutput — 서명 창이 알린다) */
  readonly backdropUncertain?: true;
}
/** removeWhite: 흰 바탕 지우기(서명 — 과제 17). maxPixels: 화소 상한(없으면 넣기 상한 1,600만) */
export interface ConvertOptions { readonly removeWhite: boolean; readonly maxPixels?: number }
export interface ImageConverter { convert(file: Blob, opts: ConvertOptions, signal?: AbortSignal): Promise<ConvertedImage>; dispose(): void }

/** empty: 흰 바탕을 지우니 남는 것이 없음(과제 17) */
export type ImageOpenReason = "unsupported" | "damaged" | "too-large" | "empty";

const DEFAULT_TEXT: Readonly<Record<ImageOpenReason, string>> = {
  unsupported: IMAGE_UNSUPPORTED_TEXT,
  damaged: IMAGE_DAMAGED_TEXT,
  "too-large": IMAGE_TOO_LARGE_TEXT,
  empty: IMAGE_EMPTY_TEXT,
};

/** 그림을 열지 못함. message 는 화면에 그대로 보이는 문구 */
export class ImageOpenError extends Error {
  readonly reason: ImageOpenReason;
  constructor(reason: ImageOpenReason, message?: string) {
    super(message ?? DEFAULT_TEXT[reason]);
    this.name = "ImageOpenError";
    this.reason = reason;
  }
}

export interface ImageRequest { readonly id: number; readonly file: Blob; readonly removeWhite: boolean; readonly maxPixels?: number }
export type ImageResponse =
  | {
      readonly id: number; readonly ok: true; readonly format: "jpeg" | "png"; readonly bytes: ArrayBuffer; readonly width: number; readonly height: number;
      readonly bitmap: ImageBitmap; readonly downscaledFrom: PixelSize | null; readonly backdropUncertain?: true;
    }
  | { readonly id: number; readonly ok: false; readonly reason: ConvertFailReason };

/** 워커 꼴(시험에서 가짜로 바꾼다) */
export interface ImageWorker {
  postMessage(message: ImageRequest): void;
  onmessage: ((event: MessageEvent<ImageResponse>) => void) | null;
  onerror: ((event: Event) => void) | null;
  terminate(): void;
}

export interface ConverterOptions {
  readonly timeoutMs?: number;
  readonly setTimer?: (run: () => void, ms: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
}

const abortError = (): DOMException => new DOMException("그림 넣기를 취소했습니다", "AbortError");

function failure(reason: ConvertFailReason): ImageOpenError {
  return reason === "too-many-pixels" ? new ImageOpenError("too-large", IMAGE_PIXELS_TEXT) : new ImageOpenError(reason);
}

function toConverted(r: Extract<ImageResponse, { ok: true }>): ConvertedImage {
  const out: ConvertedImage = { payload: { format: r.format, bytes: new Uint8Array(r.bytes), width: r.width, height: r.height }, bitmap: r.bitmap, downscaledFrom: r.downscaledFrom };
  return r.backdropUncertain === true ? { ...out, backdropUncertain: true } : out;
}

interface Pending {
  readonly id: number;
  settle(r: { ok: ConvertedImage } | { err: unknown }): void;
}

/** 변환기 하나의 상태(워커·지금 요청·번호·순서) */
interface ConverterState {
  readonly makeWorker: () => ImageWorker;
  readonly timeoutMs: number;
  readonly setTimer: (run: () => void, ms: number) => unknown;
  readonly clearTimer: (handle: unknown) => void;
  worker: ImageWorker | null;
  pending: Pending | null;
  nextId: number;
}

/** 워커를 끝낸다(하던 풀기를 멈춘다). 다음 요청 때 새로 띄운다 */
function kill(st: ConverterState): void {
  st.worker?.terminate();
  st.worker = null;
}

function startWorker(st: ConverterState): ImageWorker {
  const w = st.makeWorker();
  w.onmessage = (event) => {
    const r = event.data;
    if (st.pending === null || st.pending.id !== r.id) {
      if (r.ok) r.bitmap.close(); // 이미 끝낸 요청의 늦은 결과
      return;
    }
    st.pending.settle(r.ok ? { ok: toConverted(r) } : { err: failure(r.reason) });
  };
  w.onerror = () => {
    if (st.worker === w) kill(st);
    st.pending?.settle({ err: new ImageOpenError("damaged") });
  };
  return w;
}

/** 요청 하나: 워커에 보내고 결과·취소·시간 초과 가운데 먼저 온 것으로 끝낸다 */
function runOne(st: ConverterState, file: Blob, opts: ConvertOptions, signal?: AbortSignal): Promise<ConvertedImage> {
  return new Promise<ConvertedImage>((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const id = st.nextId++;
    let timer: unknown = null;
    const onAbort = () => {
      kill(st);
      p.settle({ err: abortError() });
    };
    const p: Pending = {
      id,
      settle(r) {
        if (st.pending !== p) return;
        st.pending = null;
        if (timer !== null) st.clearTimer(timer);
        signal?.removeEventListener("abort", onAbort);
        if ("ok" in r) resolve(r.ok);
        else reject(r.err);
      },
    };
    st.pending = p;
    signal?.addEventListener("abort", onAbort, { once: true });
    timer = st.setTimer(() => {
      kill(st);
      p.settle({ err: new ImageOpenError("damaged", IMAGE_TIMEOUT_TEXT) });
    }, st.timeoutMs);
    st.worker ??= startWorker(st);
    st.worker.postMessage({ id, file, removeWhite: opts.removeWhite, ...(opts.maxPixels === undefined ? {} : { maxPixels: opts.maxPixels }) });
  });
}

export function createImageConverter(makeWorker: () => ImageWorker = browserImageWorker, opts: ConverterOptions = {}): ImageConverter {
  const st: ConverterState = {
    makeWorker,
    timeoutMs: opts.timeoutMs ?? IMAGE_CONVERT_TIMEOUT_MS,
    setTimer: opts.setTimer ?? ((run, ms) => setTimeout(run, ms)),
    clearTimer: opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)),
    worker: null,
    pending: null,
    nextId: 1,
  };
  let queue: Promise<unknown> = Promise.resolve();
  return {
    convert(file, opts, signal) {
      if (file.size > MAX_IMAGE_FILE_BYTES) return Promise.reject(new ImageOpenError("too-large"));
      const job = queue.then(() => runOne(st, file, opts, signal));
      queue = job.catch(() => undefined);
      return job;
    },
    dispose() {
      kill(st);
      st.pending?.settle({ err: abortError() });
    },
  };
}

/** 브라우저의 그림 워커. Vite 가 별도 청크로 묶도록 new URL 을 new Worker 안에 직접 적는다(crc-client.ts 와 같다) */
export function browserImageWorker(): ImageWorker {
  return new Worker(new URL("./image-worker.ts", import.meta.url), { type: "module" }) as unknown as ImageWorker;
}
