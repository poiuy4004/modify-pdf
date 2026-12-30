// 그림 한 장을 주어진 칸(CSS px)에 비율을 지켜 맞춰 그린다(서명 창의 올린 그림 미리보기·최근 서명 단추 — 과제 17).
// 캔버스 화소는 CSS 크기 × devicePixelRatio 라 고해상도 화면에서도 선명하다. 장식이라 보조기기에는 숨긴다(이름은 감싼 요소가 준다).
import { useEffect, useRef } from "react";
import { useDevicePixelRatio } from "./useDevicePixelRatio.ts";

interface Props {
  readonly bitmap: ImageBitmap | null;
  /** 칸 크기(CSS px) */
  readonly width: number;
  readonly height: number;
  readonly className?: string;
}

export function BitmapPreview({ bitmap, width, height, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const dpr = useDevicePixelRatio();
  useEffect(() => {
    const c = ref.current?.getContext("2d") ?? null;
    if (c === null) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, width, height);
    if (bitmap === null || bitmap.width === 0 || bitmap.height === 0) return;
    const k = Math.min(width / bitmap.width, height / bitmap.height);
    const w = bitmap.width * k, h = bitmap.height * k;
    c.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
  }, [bitmap, width, height, dpr]);
  return (
    <canvas ref={ref} className={className} width={Math.round(width * dpr)} height={Math.round(height * dpr)}
      style={{ width, height }} aria-hidden="true" />
  );
}
