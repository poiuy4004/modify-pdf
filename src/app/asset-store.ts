// 그림 자산 창고(3단계 스펙 3.1·계획 설계 결정 14): 그림 바이트를 화면 쪽에 한 번만 두고 상태는 자산 번호만 가리킨다. 엔진 요청에는
// 복사로 싣는다(engine-payload.ts). bitmap 은 가벼운 미리보기 층(과제 12)이 캔버스에 그릴 때 쓰는 풀어 둔 그림(없으면 null).
// 받은 바이트를 그대로 보관한다 — 그림 받기·다시 인코딩은 과제 14 의 일이다(덧붙임 A5: PNG 원본 바이트를 그대로 넘기는 길을 만들지 않는다).
// 놓기(release·clear)는 bitmap.close() 로 풀어 둔 그림의 메모리도 돌려준다. 무엇을 놓을지는 asset-release.ts 가 정한다.
// 닫기 직전에 onClose 구독자에게 그 비트맵을 알린다 — 화면이 그 원본으로 만든 줄인 비트맵을 닫는다(App 이 sketch-bitmaps.ts drop 을 잇는다.
// app 층이 ui 를 가져오지 않게 구독으로 둔다 — 4단계 A 과제 16).
import type { AssetId } from "../core/objects.ts";
import type { ImagePayload } from "../engine/protocol.ts";

export interface StoredImage {
  readonly payload: ImagePayload;
  readonly bitmap: ImageBitmap | null;
  /** 넣을 때 화소 상한(1,600만)을 넘어 줄였으면 원래 화소 크기(속성 패널이 "원래 W×H 화소를 줄여 넣었습니다"로 보인다 — 과제 14). 아니면 null */
  readonly downscaledFrom: { readonly width: number; readonly height: number } | null;
}

export interface AssetStore {
  put(id: AssetId, image: StoredImage): void;
  get(id: AssetId): StoredImage | undefined;
  /** keep 에 없는 것을 모두 놓는다 */
  release(keep: ReadonlySet<AssetId>): void;
  /** 하나를 놓는다(그림 넣기가 막혀 아무 상태도 가리키지 않게 된 그림 — object-edit.ts addImage) */
  discard(id: AssetId): void;
  /** 모두 놓는다(문서를 닫거나 바꿔 열 때) */
  clear(): void;
  subscribe(listener: () => void): () => void;
  /** 풀어 둔 그림(bitmap)을 닫기 직전에 그 그림으로 부른다. 돌려준 함수로 구독을 푼다 */
  onClose(listener: (bitmap: ImageBitmap) => void): () => void;
}

export function createAssetStore(): AssetStore {
  const images = new Map<AssetId, StoredImage>();
  const listeners = new Set<() => void>();
  const closing = new Set<(bitmap: ImageBitmap) => void>();
  const closeBitmap = (image: StoredImage): void => {
    const bitmap = image.bitmap;
    if (bitmap === null) return;
    for (const cb of [...closing]) cb(bitmap);
    try {
      bitmap.close();
    } catch {
      // 이미 닫힌 그림이어도 놓기는 이어 간다
    }
  };
  const notify = () => {
    for (const cb of [...listeners]) cb();
  };
  const drop = (ids: readonly AssetId[]) => {
    for (const id of ids) {
      const image = images.get(id);
      images.delete(id);
      if (image !== undefined) closeBitmap(image);
    }
    if (ids.length > 0) notify();
  };
  return {
    put(id, image) {
      const old = images.get(id);
      if (old === image) return;
      images.set(id, image);
      if (old !== undefined && old.bitmap !== image.bitmap) closeBitmap(old);
      notify();
    },
    get: (id) => images.get(id),
    release: (keep) => drop([...images.keys()].filter((id) => !keep.has(id))),
    discard: (id) => drop(images.has(id) ? [id] : []),
    clear: () => drop([...images.keys()]),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onClose(listener) {
      closing.add(listener);
      return () => void closing.delete(listener);
    },
  };
}
