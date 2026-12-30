// 요청에 실려 온 자산(protocol.ts AssetPayload)을 개체 써넣기(draw-objects.ts)가 받는 모양으로 바꾼다(3단계 계획 설계 결정 14).
// 그림 지도(과제 6), 텍스트(과제 7 — 글꼴 선반과 TextWriter), 주석(과제 8 — draw-annots.ts AnnotWriter).
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { AssetId } from "../core/objects.ts";
import type { ImagePayload } from "./draw-images.ts";
import type { ObjectAssets } from "./draw-objects.ts";
import type { PngSource } from "./image-prep.ts";
import { createAnnotWriter } from "./draw-annots.ts";
import { createTextWriter } from "./draw-text.ts";
import { FontShelf } from "./font-shelf.ts";
import type { AssetPayload } from "./protocol.ts";

/** 짐의 그림: 자산 번호 → 바이트 지도(자기 키만). 개체 써넣기와 기존 그림 갈기(5단계 A 과제 4 — 문서마다 ImageShelf)가 함께 쓴다 */
export function assetImages(payload: AssetPayload): Map<AssetId, ImagePayload> {
  const images = new Map<AssetId, ImagePayload>();
  for (const id of Object.keys(payload.images)) images.set(id, payload.images[id] as ImagePayload);
  return images;
}

/**
 * 그림: 자산 번호 → 바이트 지도(자기 키만 — 구조화 복제로 온 평범한 객체). 없는 번호를 가리키는 개체는 써넣기가
 * EngineError("object-unwritable") 로 멈춘다(draw-images.ts ImageShelf).
 * pngs: PNG 준비물 캐시(워커 세션의 것 — image-prep.ts). 없으면 그림마다 그때 만든다(결과 바이트는 같다).
 * 텍스트: 짐의 글꼴로 선반을 만들고(글꼴이 있을 때만 fontkit 을 받는다) pdf 에 fontkit 을 등록한다. TextWriter 는 글꼴이 없는 짐에도
 * 만든다 — 텍스트 개체의 글꼴(또는 대체 글꼴 sans-400)이 짐에 없으면 쓰기 전에 EngineError("font-unavailable")(text-layout.ts)
 * 주석: 짐이 필요 없다(모양 스트림을 직접 그린다 — 메모 아이콘에 글자를 찍지 않는다).
 */
export async function makeObjectAssets(pdf: PDFDocument, payload: AssetPayload, pngs: PngSource | null = null): Promise<ObjectAssets> {
  const images = assetImages(payload);
  const shelf = await FontShelf.create(payload.fonts);
  if (Object.keys(payload.fonts).length > 0) pdf.registerFontkit(shelf.fontkit());
  return { images, text: createTextWriter(pdf, shelf), annots: createAnnotWriter(pdf), pngs };
}
