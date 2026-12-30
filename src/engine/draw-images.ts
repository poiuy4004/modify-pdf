// 개체 써넣기의 그림 자산(3단계 스펙 5.2 — 같은 그림을 여러 번 놓아도 이미지 객체는 하나). 자산마다 한 번만 넣는다.
// JPEG: pdf-lib embedJpg(설치본 api/PDFDocument.ts)가 머리를 읽어 객체 번호만 먼저 잡고, 실제 이미지 객체는 save() 의 flush 에서 만든다
// (계획 설계 결정 10). PNG: 풀고 다시 압축한 준비물(image-prep.ts — 워커 세션이 자산 번호별로 캐시한다, 과제 6 검토 I4)로 객체 번호를
// 잡고 그 자리에 바로 만든다. 캐시가 없으면 같은 함수로 그때 만든다 — 결과 바이트는 캐시 유무와 무관하다. 읽지 못하는 바이트는 여기서 던진다.
// 기존 그림 갈기(5단계 A 과제 4 — 계획 D13, 개정 1 D13′)는 쓰기 자리가 쓸기 앞이라 refNow 로 객체를 그 자리에서 만든다: JPEG 은
// JpegEmbedder.for(bytes) → embedIntoContext(context)(설치본 src/core/embedders/JpegEmbedder.ts — static async for, ref 없이 부르면
// context.register 한 ref, 패키지 루트가 core 를 내보낸다), PNG 는 ref 와 같다(이미 즉시 만든다). refNow 의 JPEG 은 자기 맵 — save 때 만드는
// 지연 ref(embedJpg)와 섞지 않는다(개체와 갈기가 같은 JPEG 자산을 쓰면 두 번 들어간다 — 알려진 크기 손해).
import { JpegEmbedder } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import type { AssetId } from "../core/objects.ts";
import { EngineError } from "./errors.ts";
import { assignPreparedPng, preparePng } from "./image-prep.ts";
// JPEG 구조 확인(SOS 를 지나 EOI 까지 길이 필드로 걷기 — EXIF 썸네일에 속지 않는다, 재검토 M3)은 그림 넣기(과제 14)와 함께 쓴다
import { PNG_SIGNATURE } from "../core/byte-read.ts";
import { jpegWhole } from "../core/jpeg-meta.ts";
import type { PngSource } from "./image-prep.ts";

export interface ImagePayload { readonly format: "jpeg" | "png"; readonly bytes: Uint8Array; readonly width: number; readonly height: number }


/** PNG 청크를 따라가 IHDR 로 시작하고 IDAT 가 있고 IEND 로 끝나는가(풀지는 않는다 — pdf-lib 는 IDAT 가 잘린 PNG 도 받아 빈 그림을 쓴다) */
function pngWhole(b: Uint8Array): boolean {
  if (b.length < 8 || PNG_SIGNATURE.some((v, i) => b[i] !== v)) return false;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let pos = 8, first = true, idat = false;
  while (pos + 8 <= b.length) {
    const length = view.getUint32(pos);
    const type = String.fromCharCode(b[pos + 4]!, b[pos + 5]!, b[pos + 6]!, b[pos + 7]!);
    const next = pos + 12 + length;
    if (next > b.length) return false;
    if (first && type !== "IHDR") return false;
    first = false;
    if (type === "IDAT") idat = true;
    if (type === "IEND") return idat;
    pos = next;
  }
  return false;
}

/** 구조만 본다(바이트를 풀지 않는다) */
const looksWhole = (p: ImagePayload): boolean => (p.format === "png" ? pngWhole(p.bytes) : jpegWhole(p.bytes));

export class ImageShelf {
  private readonly pdf: PDFDocument;
  private readonly images: ReadonlyMap<AssetId, ImagePayload>;
  private readonly refs = new Map<AssetId, Promise<PDFRef>>();
  private readonly nowRefs = new Map<AssetId, Promise<PDFRef>>();
  private readonly pngs: PngSource | null;

  /** pngs: PNG 준비물 캐시(워커 세션의 것). 없으면 그때마다 만든다 */
  constructor(pdf: PDFDocument, images: ReadonlyMap<AssetId, ImagePayload>, pngs: PngSource | null = null) {
    this.pdf = pdf;
    this.images = images;
    this.pngs = pngs;
  }

  /** 자산의 이미지 객체 ref. 같은 자산이면 같은 ref. 자산이 없거나 pdf-lib 가 받지 않으면 EngineError("object-unwritable") */
  ref(asset: AssetId): Promise<PDFRef> {
    let known = this.refs.get(asset);
    if (known === undefined) {
      known = this.embed(asset);
      this.refs.set(asset, known);
    }
    return known;
  }

  /**
   * 자산의 이미지 객체 ref — 돌려줄 때 객체가 문맥에 이미 있다(쓸기 앞에서 써도 된다). 같은 자산이면 같은 ref. 오류는 ref 와 같다
   */
  refNow(asset: AssetId): Promise<PDFRef> {
    if (this.images.get(asset)?.format !== "jpeg") return this.ref(asset); // PNG(와 없는 자산의 오류)는 ref 와 같다
    let known = this.nowRefs.get(asset);
    if (known === undefined) {
      known = this.embedNow(asset);
      this.nowRefs.set(asset, known);
    }
    return known;
  }

  private async embedNow(asset: AssetId): Promise<PDFRef> {
    const payload = this.checked(asset);
    try {
      return await (await JpegEmbedder.for(payload.bytes)).embedIntoContext(this.pdf.context);
    } catch (e) {
      throw new EngineError("object-unwritable", `그림을 넣지 못했습니다(${asset}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** 자산 바이트(없거나 구조가 잘렸으면 EngineError("object-unwritable")) */
  private checked(asset: AssetId): ImagePayload {
    const payload = this.images.get(asset);
    if (payload === undefined) throw new EngineError("object-unwritable", `그림 자산이 없습니다: ${asset}`);
    if (!looksWhole(payload)) throw new EngineError("object-unwritable", `그림 바이트가 잘렸거나 형식이 다릅니다: ${asset}`);
    return payload;
  }

  private async embed(asset: AssetId): Promise<PDFRef> {
    const payload = this.checked(asset);
    try {
      if (payload.format === "jpeg") return (await this.pdf.embedJpg(payload.bytes)).ref;
      const prepared = this.pngs === null ? await preparePng(payload.bytes) : await this.pngs.png(asset, payload.bytes);
      const ref = this.pdf.context.nextRef();
      assignPreparedPng(this.pdf.context, ref, prepared);
      return ref;
    } catch (e) {
      throw new EngineError("object-unwritable", `그림을 넣지 못했습니다(${asset}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
