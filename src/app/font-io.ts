// 보유 글꼴 한 개 받기(3단계 과제 15, 계획 설계 결정 24). 브라우저 API(MDN 확인 — 보고서): Cache API(caches.open·match·put·delete),
// fetch + 응답 본문 ReadableStream.getReader(), Web Crypto crypto.subtle.digest("SHA-256").
//  - 캐시(FONT_CACHE_NAME)에 있으면 받지 않는다. 캐시의 바이트도 해시를 확인하고, 틀렸으면(망가짐) 지우고 새로 받는다.
//  - 받는 동안 진행은 받은 바이트 / FontFile.bytes(실제 수치, 단조 증가, 끝나면 (total, total) 한 번).
//  - 다 받으면 sha256 을 견주고, 다르면 FontFetchError("integrity") — 캐시에 넣지 않는다. 본문이 목록 크기를 넘으면 그 자리에서 끊는다.
//  - Cache API 가 없거나 열지 못하면(비보안 출처·저장소 막힘 등) 알리지 않고 받기만 한다(창고가 그 세션 메모리에 든다).
//  - 취소(signal)는 FontFetchError("cancelled"), 그 밖의 실패(응답 실패·끊김)는 "network".
import { isAbort } from "./error-kinds.ts";
import { FONT_CACHE_NAME, type FontFile } from "./font-manifest.ts";

export type FontFetchReason = "network" | "integrity" | "cancelled";

export class FontFetchError extends Error {
  readonly reason: FontFetchReason;
  constructor(reason: FontFetchReason, message: string) {
    super(message);
    this.name = "FontFetchError";
    this.reason = reason;
  }
}

type FontCache = Pick<Cache, "match" | "put" | "delete">;

/** 캐시를 연다. 없거나 열지 못하면 null(메모리로만) */
async function openCache(): Promise<FontCache | null> {
  const c = (globalThis as { caches?: CacheStorage }).caches;
  if (c === undefined) return null;
  try {
    return await c.open(FONT_CACHE_NAME);
  } catch {
    return null;
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  let out = "";
  for (const b of digest) out += b.toString(16).padStart(2, "0");
  return out;
}

const cancelled = () => new FontFetchError("cancelled", "글꼴 받기를 취소했습니다");

/** 캐시에 맞는 바이트가 있으면 그것, 없거나 틀렸으면(지운다) null. 캐시 오류는 없는 것으로 본다 */
async function fromCache(cache: FontCache | null, file: FontFile): Promise<Uint8Array | null> {
  if (cache === null) return null;
  try {
    const hit = await cache.match(file.path);
    if (hit === undefined) return null;
    const bytes = new Uint8Array(await hit.arrayBuffer());
    if (bytes.byteLength === file.bytes && (await sha256Hex(bytes)) === file.sha256) return bytes;
    await cache.delete(file.path);
  } catch {
    // 캐시를 읽지 못하면 새로 받는다
  }
  return null;
}

/** 본문을 조각마다 읽어 진행을 알린다 */
async function readBody(res: Response, file: FontFile, onProgress: (received: number, total: number) => void, signal: AbortSignal): Promise<Uint8Array> {
  const total = file.bytes;
  if (res.body === null) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let received = 0;
  const stop = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", stop);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal.aborted) throw cancelled();
      if (done) break;
      received += value.byteLength;
      // 목록 크기를 넘는 본문은 더 모으지 않고 끊는다(검토 M8 — 해시를 볼 것도 없이 다른 파일이다)
      if (received > total) throw new FontFetchError("integrity", "받은 글꼴 파일이 목록의 크기보다 큽니다");
      parts.push(value);
      onProgress(received, total);
    }
  } catch (e) {
    stop();
    throw e;
  } finally {
    signal.removeEventListener("abort", stop);
  }
  const out = new Uint8Array(received);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

/** 캐시에 있으면 바로, 없으면 받아 해시를 확인한 뒤 캐시에 넣는다 */
export async function fetchFont(file: FontFile, onProgress: (received: number, total: number) => void, signal: AbortSignal): Promise<Uint8Array> {
  if (signal.aborted) throw cancelled();
  const cache = await openCache();
  const cached = await fromCache(cache, file);
  if (signal.aborted) throw cancelled();
  if (cached !== null) {
    onProgress(file.bytes, file.bytes);
    return cached;
  }
  let bytes: Uint8Array;
  try {
    const res = await fetch(file.path, { signal });
    if (!res.ok) throw new FontFetchError("network", `글꼴 파일 응답이 ${res.status} 입니다`);
    bytes = await readBody(res, file, onProgress, signal);
  } catch (e) {
    if (e instanceof FontFetchError) throw e;
    if (signal.aborted || isAbort(e)) throw cancelled();
    throw new FontFetchError("network", e instanceof Error ? e.message : "글꼴 파일을 받지 못했습니다");
  }
  if (bytes.byteLength !== file.bytes || (await sha256Hex(bytes)) !== file.sha256) {
    throw new FontFetchError("integrity", "받은 글꼴 파일이 목록의 해시와 다릅니다");
  }
  if (signal.aborted) throw cancelled();
  onProgress(file.bytes, file.bytes);
  if (cache !== null) {
    try {
      await cache.put(file.path, new Response(bytes.slice()));
    } catch {
      // 넣지 못해도(저장소 가득 등) 받은 글꼴은 이 세션에서 쓴다
    }
  }
  return bytes;
}
