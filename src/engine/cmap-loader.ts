// 워커용 미리 정의된 CMap 로더(4단계 A 과제 9, 계획 D14): 같은 출처의 pdfjs/cmaps/<이름>.bcmap(scripts/copy-pdfjs-assets.mjs 가 복사)을 받는다.
// 이름은 문서가 준 값이라 주소가 되기 전에 line-cmap.ts 의 isCMapName 으로 거른다(경로·URL 글자 차단). 이름마다 한 번만 받고(약속을 기억 —
// 실패·없음도 기억해 같은 이름을 되풀이해 받지 않는다), 받아 보는 이름의 가짓수는 CMAP_NAME_LIMIT 까지(악의적 문서가 요청을 쏟아내지 않게).
// 응답은 CMAP_BYTES_LIMIT 까지만 받는다(넘으면 null — 그것도 기억). 받지 못하면 null — 그 폰트의 줄은 고칠 수 없음이 된다(틀리게 고치느니 거절). CSP connect-src 'self' 안의 요청이다.
import { isCMapName, type CMapLoader } from "./line-cmap.ts";
import { CMAP_BYTES_LIMIT, CMAP_NAME_LIMIT } from "./line-limits.ts";

/** fetch 의 쓰는 부분만(시험이 가짜를 넣는다). headers 가 있으면 content-length 로 미리 거른다 */
export type CMapFetcher = (url: string) => Promise<{ ok: boolean; headers?: { get(name: string): string | null }; arrayBuffer(): Promise<ArrayBuffer> }>;

/** base: 절대 주소의 cmaps 폴더(끝이 "/"). 받은 바이트는 여러 폰트 리더가 함께 읽는다(고치지 않는다) */
export function createCMapLoader(base: string, fetcher: CMapFetcher): CMapLoader {
  const known = new Map<string, Promise<Uint8Array | null>>();
  const fetchOne = async (name: string): Promise<Uint8Array | null> => {
    try {
      const res = await fetcher(new URL(`${name}.bcmap`, base).href);
      if (!res.ok) return null;
      // 크기 상한(CMAP_BYTES_LIMIT): 알려진 길이로 먼저, 받은 길이로 다시(길이를 밝히지 않는 응답)
      const declared = Number(res.headers?.get("content-length") ?? NaN);
      if (declared > CMAP_BYTES_LIMIT) return null;
      const body = await res.arrayBuffer();
      return body.byteLength > CMAP_BYTES_LIMIT ? null : new Uint8Array(body);
    } catch {
      return null;
    }
  };
  return (name) => {
    if (!isCMapName(name)) return Promise.resolve(null);
    let p = known.get(name);
    if (p === undefined) {
      if (known.size >= CMAP_NAME_LIMIT) return Promise.resolve(null);
      p = fetchOne(name);
      known.set(name, p);
    }
    return p;
  };
}
