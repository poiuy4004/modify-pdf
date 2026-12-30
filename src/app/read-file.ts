// Blob 을 조각마다 읽으며 진행량을 알린다(총량 = blob.size). 읽은 바이트는 호출한 쪽이 받아 간다.

export interface ReadOptions {
  onProgress?: (loaded: number) => void;
  signal?: AbortSignal;
}

function abortError(): Error {
  const error = new Error("읽기를 취소했습니다.");
  error.name = "AbortError";
  return error;
}

export async function readBlob(blob: Blob, options: ReadOptions = {}): Promise<Uint8Array> {
  const { onProgress, signal } = options;
  if (signal?.aborted) throw abortError();

  const total = blob.size;
  const out = new Uint8Array(total);
  const reader = blob.stream().getReader();
  const onAbort = () => void reader.cancel().catch(() => {});
  signal?.addEventListener("abort", onAbort);
  let loaded = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal?.aborted) throw abortError();
      if (done) break;
      if (loaded + value.byteLength > total) throw new Error("파일을 읽지 못했습니다(크기가 달라졌습니다).");
      out.set(value, loaded);
      loaded += value.byteLength;
      onProgress?.(loaded);
      if (signal?.aborted) throw abortError();
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
  if (loaded !== total) throw new Error("파일을 읽지 못했습니다(크기가 달라졌습니다).");
  return out;
}
