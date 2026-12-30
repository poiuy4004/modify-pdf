// 그림 워커(3단계 계획 설계 결정 23, 과제 14): 사용자가 준 그림 파일을 메인 스레드 밖에서 읽고·풀고·다시 인코딩한다(image-convert.ts).
// 받는 것: { id, file(Blob — 구조화 복제는 바이트를 복사하지 않는다), removeWhite }. 주는 것: 성공이면 바이트(ArrayBuffer)·화면용
// ImageBitmap 을 transfer 로(사본 없음), 실패면 까닭. 한 번에 하나만 받는다(image-client.ts 가 차례를 지킨다).
// 브라우저 API(MDN 확인): createImageBitmap(blob, { imageOrientation: "from-image", colorSpaceConversion, resizeWidth/Height, resizeQuality }),
// OffscreenCanvas.convertToBlob({ type, quality }), transferToImageBitmap, ImageBitmap.close — 모두 전용 워커에서 쓸 수 있다.
import type { PixelSize } from "../core/image-check.ts";
import { ConvertFailure, convertImage, type CanvasLike, type DecodedImage, type ImageApi } from "./image-convert.ts";
import type { ImageRequest, ImageResponse } from "./image-client.ts";

const ctx = self as unknown as DedicatedWorkerGlobalScope;

function offscreen(size: PixelSize): CanvasLike {
  const canvas = new OffscreenCanvas(size.width, size.height);
  const c2d = canvas.getContext("2d", { willReadFrequently: true });
  if (c2d === null) throw new ConvertFailure("damaged");
  return {
    draw(image: DecodedImage) {
      c2d.imageSmoothingEnabled = true;
      c2d.imageSmoothingQuality = "high";
      c2d.drawImage(image as unknown as ImageBitmap, 0, 0, size.width, size.height);
    },
    read: (y, rows) => c2d.getImageData(0, y, size.width, rows).data,
    write: (y, rows, data) => c2d.putImageData(new ImageData(data as ImageDataArray, size.width, rows), 0, y),
    encode: (type, quality) => canvas.convertToBlob(quality === undefined ? { type } : { type, quality }),
    async bitmap(shown) {
      if (shown.width === size.width && shown.height === size.height) return canvas.transferToImageBitmap();
      return createImageBitmap(canvas, { resizeWidth: shown.width, resizeHeight: shown.height, resizeQuality: "high" });
    },
    release() {
      // 캔버스 화소 메모리를 바로 돌려준다(GC 를 기다리지 않는다)
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

const browserApi: ImageApi = {
  read: (blob) => blob.arrayBuffer(),
  decode: (blob, { raw, resize }) =>
    createImageBitmap(blob, {
      imageOrientation: "from-image",
      colorSpaceConversion: raw ? "none" : "default",
      ...(resize === undefined ? {} : { resizeWidth: resize.width, resizeHeight: resize.height, resizeQuality: "high" as const }),
    }),
  canvas: offscreen,
};

ctx.onmessage = async (event: MessageEvent<ImageRequest>) => {
  const { id, file, removeWhite, maxPixels } = event.data;
  try {
    const out = await convertImage(file, removeWhite, browserApi, maxPixels);
    // 바이트는 자기 버퍼 전체를 쓰는 사본으로 넘긴다(원래 JPEG 는 읽은 버퍼 그대로 — 사본이 생기지 않는다)
    const bytes = out.bytes.byteOffset === 0 && out.bytes.byteLength === out.bytes.buffer.byteLength ? (out.bytes.buffer as ArrayBuffer) : out.bytes.slice().buffer;
    const done: ImageResponse = { id, ok: true, format: out.format, bytes, width: out.width, height: out.height, bitmap: out.bitmap, downscaledFrom: out.downscaledFrom };
    const reply: ImageResponse = out.backdropUncertain === true ? { ...done, backdropUncertain: true } : done;
    ctx.postMessage(reply, [bytes, out.bitmap]);
  } catch (e) {
    const reply: ImageResponse = { id, ok: false, reason: e instanceof ConvertFailure ? e.reason : "damaged" };
    ctx.postMessage(reply);
  }
};
