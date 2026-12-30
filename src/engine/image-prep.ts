// PNG 그림 써넣기의 준비물(과제 6 검토 I4, 덧붙임 A5·A6): PNG 를 풀어(PNG.load) 색·알파 채널을 다시 Flate 로 압축한 결과.
// pdf-lib 의 embedPng 는 문서마다 이 일을 되풀이한다(4MP 약 0.5초, 16MP 약 1.5초). 워커 세션이 자산 번호별로 들어
// 미리보기·저장이 같은 그림을 다시 풀지 않게 한다. 이미지 객체는 문서마다 이 준비물로 새로 만든다(draw-images.ts ImageShelf).
// 캐시를 쓰든 안 쓰든 준비물은 같은 함수(preparePng)로 만들므로 결과 바이트는 캐시 유무와 무관하다.
// 준비물 만들기: 설치본 core/embedders/PngEmbedder.ts 의 embedIntoContext 를 빈 PDFContext 에 돌려 만든 두 스트림(색: /SMask 를 가리킴,
// 알파: DeviceGray)의 압축 바이트와 값을 그대로 옮긴다 — 사전의 키·값·순서가 embedPng 와 같다.
import { PDFContext, PDFName, PDFNumber, PDFRawStream, PDFRef, PngEmbedder } from "@cantoo/pdf-lib";
import type { AssetId } from "../core/objects.ts";

/** PNG 하나의 준비물. rgb·alpha 는 FlateDecode 로 압축한 바이트(바꾸지 않는다 — 문서마다 복사해 쓴다) */
export interface PreparedPng {
  readonly width: number;
  readonly height: number;
  readonly bitsPerComponent: number;
  readonly rgb: Uint8Array;
  readonly alpha: Uint8Array | null;
}

/** 자산 번호와 PNG 바이트로 준비물을 내준다(ImageShelf 가 부른다) */
export interface PngSource {
  png(asset: AssetId, bytes: Uint8Array): Promise<PreparedPng>;
}

/** 캐시 상한(준비물의 압축 바이트 합). 16MP 사진 PNG 몇 장이 들어가는 크기 — 넘으면 오래 안 쓴 것부터 놓는다 */
export const IMAGE_PREP_LIMIT = 128 * 1024 * 1024;

function rawStream(context: PDFContext, ref: PDFRef): PDFRawStream {
  const obj = context.lookup(ref);
  if (!(obj instanceof PDFRawStream)) throw new Error("PNG 준비물 스트림이 없습니다");
  return obj;
}

/** PNG 를 풀고 다시 압축한다. 읽지 못하면 pdf-lib 의 예외를 그대로 던진다(ImageShelf 가 object-unwritable 로 바꾼다) */
export async function preparePng(bytes: Uint8Array): Promise<PreparedPng> {
  const embedder = await PngEmbedder.for(bytes);
  const scratch = PDFContext.create();
  const ref = await embedder.embedIntoContext(scratch);
  const image = rawStream(scratch, ref);
  const smask = image.dict.get(PDFName.of("SMask"));
  const alpha = smask instanceof PDFRef ? rawStream(scratch, smask).getContents() : null;
  const bpc = image.dict.get(PDFName.of("BitsPerComponent"));
  return {
    width: embedder.width,
    height: embedder.height,
    bitsPerComponent: bpc instanceof PDFNumber ? bpc.asNumber() : embedder.bitsPerComponent,
    rgb: image.getContents(),
    alpha,
  };
}

/** 준비물로 pdf 에 이미지 객체를 만든다. ref 는 미리 잡아 둔 번호(그림 자산마다 하나) */
export function assignPreparedPng(context: PDFContext, ref: PDFRef, p: PreparedPng): void {
  const image = (bytes: Uint8Array, dict: Record<string, unknown>): PDFRawStream =>
    context.stream(bytes.slice(), { ...dict, Filter: "FlateDecode" } as Parameters<PDFContext["stream"]>[1]);
  const SMask =
    p.alpha === null
      ? undefined
      : context.register(image(p.alpha, { Type: "XObject", Subtype: "Image", Height: p.height, Width: p.width, BitsPerComponent: p.bitsPerComponent, ColorSpace: "DeviceGray", Decode: [0, 1] }));
  context.assign(ref, image(p.rgb, { Type: "XObject", Subtype: "Image", BitsPerComponent: p.bitsPerComponent, Width: p.width, Height: p.height, ColorSpace: "DeviceRGB", SMask }));
}

/** 바이트의 SHA-256(16진) — 같은 번호에 다른 바이트가 오면 캐시를 쓰지 않으려고 */
async function digestOf(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  return Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}

const sizeOf = (p: PreparedPng): number => p.rgb.byteLength + (p.alpha?.byteLength ?? 0);

/**
 * 워커 세션의 준비물 캐시: 자산 번호 → (PNG 바이트의 SHA-256, 준비물). 같은 번호라도 바이트가 다르면 새로 만들어 바꿔 든다.
 * 놓는 규칙: 준비물 바이트 합이 limit 을 넘으면 오래 안 쓴 것부터, limit 보다 큰 준비물 하나는 들지 않는다.
 * 저장(build)은 문서 전체의 자산을 싣고 오므로 그때 실리지 않은 번호를 놓는다(keepOnly — 문서에서 사라진 그림).
 * 바탕을 새로 열거나 닫으면 모두 놓는다(clear). 워커가 죽으면 새 세션은 비어 있다.
 */
export class ImagePrepCache implements PngSource {
  private readonly entries = new Map<AssetId, { digest: string; prepared: PreparedPng }>();
  private total = 0;
  private readonly limit: number;
  /** 준비물을 새로 만든 횟수(시험·잼용) */
  prepared = 0;

  constructor(limit = IMAGE_PREP_LIMIT) {
    this.limit = limit;
  }

  async png(asset: AssetId, bytes: Uint8Array): Promise<PreparedPng> {
    // 보안 문맥이 아니어서 crypto.subtle 이 없으면 캐시하지 않는다(같은 함수로 그때 만든다 — 결과는 같고 느릴 뿐)
    if (globalThis.crypto?.subtle === undefined) return preparePng(bytes);
    const digest = await digestOf(bytes);
    const known = this.entries.get(asset);
    if (known !== undefined && known.digest === digest) {
      this.entries.delete(asset);
      this.entries.set(asset, known); // 최근에 쓴 차례로
      return known.prepared;
    }
    const prepared = await preparePng(bytes);
    this.prepared++;
    this.remove(asset);
    if (sizeOf(prepared) <= this.limit) {
      this.entries.set(asset, { digest, prepared });
      this.total += sizeOf(prepared);
      while (this.total > this.limit) this.remove(this.entries.keys().next().value as AssetId);
    }
    return prepared;
  }

  /** ids 에 없는 번호를 놓는다 */
  keepOnly(ids: ReadonlySet<AssetId>): void {
    for (const id of [...this.entries.keys()]) if (!ids.has(id)) this.remove(id);
  }

  clear(): void {
    this.entries.clear();
    this.total = 0;
  }

  /** 든 준비물의 바이트 합 */
  bytes(): number {
    return this.total;
  }

  /** 든 번호(오래 안 쓴 것부터) */
  held(): AssetId[] {
    return [...this.entries.keys()];
  }

  private remove(asset: AssetId): void {
    const old = this.entries.get(asset);
    if (old === undefined) return;
    this.entries.delete(asset);
    this.total -= sizeOf(old.prepared);
  }
}
