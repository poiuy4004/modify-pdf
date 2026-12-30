// 엔진 요청(build·preview)에 싣는 자산 짐(3단계 계획 설계 결정 14): 상태가 가리키는 그림 바이트(자산 창고)와 글꼴 바이트(글꼴 창고).
// 저장·추출·나누기는 그 상태 전체가 쓰는 것(payloadForState — 추출·나누기는 이미 그 조각만 남긴 상태를 넘긴다), 쪽 미리보기는 그 쪽이
// 쓰는 것만(payloadForPage). 텍스트가 있으면 고른 글꼴과 대체 글꼴 sans-400 을 싣는다(asset-usage.ts — 결정 7).
// 바이트는 창고의 것을 그대로 담는다 — 워커로 보낼 때 구조화 복제가 복사한다(transfer 아님 — 화면이 원본을 계속 든다).
// 실을 것이 없으면 EMPTY_ASSETS 그 자체를 돌려준다(개체 없는 요청이 2단계와 같다).
import { assetsOf, fontsOf, pageAssets, pageFonts } from "../core/asset-usage.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { AssetId, FontKey } from "../core/objects.ts";
import { EMPTY_ASSETS, type AssetPayload, type ImagePayload } from "../engine/protocol.ts";
import type { AssetStore } from "./asset-store.ts";

/** 글꼴 바이트를 주는 곳. 아직 받지 않은 글꼴은 null(과제 15 의 글꼴 창고가 채운다) */
export interface FontSource {
  bytes(key: FontKey): Uint8Array | null;
}

/** 상태가 가리키는 그림·글꼴이 창고에 없다. 정상 흐름에서는 생기지 않는다(놓기는 이력 전체를 보고, 글꼴은 받은 뒤에 넣는다 — 이중 안전) */
export class MissingAssetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingAssetError";
  }
}

function buildPayload(images: ReadonlySet<AssetId>, fonts: ReadonlySet<FontKey>, assets: AssetStore, source: FontSource): AssetPayload {
  if (images.size === 0 && fonts.size === 0) return EMPTY_ASSETS;
  const imageMap: Record<AssetId, ImagePayload> = {};
  for (const id of images) {
    const stored = assets.get(id);
    if (stored === undefined) throw new MissingAssetError(`자산 창고에 그림이 없습니다: ${id}`);
    Object.defineProperty(imageMap, id, { value: stored.payload, enumerable: true, writable: true, configurable: true });
  }
  const fontMap: Partial<Record<FontKey, Uint8Array>> = {};
  for (const key of fonts) {
    const bytes = source.bytes(key);
    if (bytes === null) throw new MissingAssetError(`아직 받지 않은 글꼴입니다: ${key}`);
    fontMap[key] = bytes;
  }
  return { images: imageMap, fonts: fontMap };
}

/** 쪽 미리보기의 짐: 그 쪽 이미지 개체의 그림, 그 쪽 텍스트의 글꼴(+ sans-400) */
export function payloadForPage(state: DocState, page: PageId, assets: AssetStore, fonts: FontSource): AssetPayload {
  return buildPayload(pageAssets(state, page), pageFonts(state, page), assets, fonts);
}

/** 저장(내려받기·추출·나누기)의 짐: 상태 전체가 쓰는 그림·글꼴 */
export function payloadForState(state: DocState, assets: AssetStore, fonts: FontSource): AssetPayload {
  return buildPayload(assetsOf(state), fontsOf(state), assets, fonts);
}
