// 서명 창의 「그림 올리기」 상태(3단계 과제 17): 고른 파일을 그림 넣기와 같은 변환기(image-client.ts — 워커, 메타데이터 걷기·화소 상한·
// 적대 입력 방어를 그대로 물려받는다: 덧붙임 A12)로 바꾼다. 따로 디코딩하지 않는다.
//  - 흰 바탕 지우기(기본 켬)를 바꾸거나 [다시 시도]를 누르면 같은 파일을 다시 바꾼다. 앞 변환은 AbortSignal 로 멈춘다(워커를 끝낸다).
//  - 늦게 온 결과(이미 멈춘 변환·다른 파일)는 bitmap 을 닫고 버린다. 새 결과가 오면 앞 결과의 bitmap 을 닫는다.
//  - 창을 닫으면(언마운트) 하던 변환을 멈추고, 넣지 않은 결과의 bitmap 을 닫는다. take() 로 넘긴 결과는 창고(addImage)가 쥔다.
//    넘긴 뒤 넣기가 거절되면(addImage 가 bitmap 을 닫는다) 고른 파일은 남아 있어 retry() 로 같은 그림을 다시 바꾼다 — 창에서 그림이
//    사라지지 않게(과제 17 수정 1회차, 검토 Minor 3. useSignatureDialog insert).
//  - 서명 그림은 MAX_SIGNATURE_PIXELS 로 줄인다(최근 서명이 세션 동안 붙잡는 메모리를 묶는다 — limits.ts).
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { isAbort, messageOf } from "../app/error-kinds.ts";
import type { ConvertedImage, ImageConverter } from "../app/image-client.ts";
import { MAX_SIGNATURE_PIXELS } from "../core/limits.ts";

export type UploadView =
  | { readonly kind: "none" }
  | { readonly kind: "converting"; readonly name: string }
  | { readonly kind: "ready"; readonly name: string; readonly image: ConvertedImage }
  | { readonly kind: "error"; readonly name: string; readonly message: string };

const NONE: UploadView = Object.freeze({ kind: "none" });


export interface SignatureUpload {
  readonly view: UploadView;
  readonly removeWhite: boolean;
  choose(file: File): void;
  setRemoveWhite(on: boolean): void;
  retry(): void;
  /** 바꾸는 중이면 멈추고 고르기 전으로(⌘Z·[취소] — 덧붙임 A13) */
  cancel(): void;
  /** 넣을 결과를 넘긴다(이 뒤로 bitmap 은 받은 쪽이 쥔다). 준비되지 않았으면 null */
  take(): ConvertedImage | null;
}

/** 변환 하나를 시작한다(앞 것은 멈춘다). 늦게 온 결과는 bitmap 을 닫고 버린다 */
function runConvert(converter: ImageConverter, f: File, white: boolean, running: RefObject<AbortController | null>, show: (v: UploadView) => void): void {
  running.current?.abort();
  const ac = new AbortController();
  running.current = ac;
  show({ kind: "converting", name: f.name });
  converter.convert(f, { removeWhite: white, maxPixels: MAX_SIGNATURE_PIXELS }, ac.signal).then(
    (image) => {
      if (running.current !== ac) return image.bitmap.close();
      running.current = null;
      show({ kind: "ready", name: f.name, image });
    },
    (e: unknown) => {
      if (running.current !== ac || isAbort(e)) return;
      running.current = null;
      show({ kind: "error", name: f.name, message: messageOf(e) });
    },
  );
}

export function useSignatureUpload(converter: () => ImageConverter): SignatureUpload {
  const [view, setView] = useState<UploadView>(NONE);
  const [removeWhite, setWhite] = useState(true);
  const file = useRef<File | null>(null);
  const running = useRef<AbortController | null>(null);
  const shown = useRef<UploadView>(NONE);
  const show = useCallback((next: UploadView) => {
    const prev = shown.current;
    if (prev.kind === "ready" && (next.kind !== "ready" || next.image !== prev.image)) prev.image.bitmap.close();
    shown.current = next;
    setView(next);
  }, []);
  const start = useCallback((f: File, white: boolean) => runConvert(converter(), f, white, running, show), [converter, show]);
  // 닫으면 멈추고, 넘기지 않은 bitmap 을 닫는다
  useEffect(() => () => {
    running.current?.abort();
    running.current = null;
    if (shown.current.kind === "ready") shown.current.image.bitmap.close();
    shown.current = NONE;
  }, []);
  return {
    view, removeWhite,
    choose: (f) => {
      file.current = f;
      start(f, removeWhite);
    },
    setRemoveWhite: (on) => {
      setWhite(on);
      if (file.current !== null) start(file.current, on);
    },
    retry: () => void (file.current !== null && start(file.current, removeWhite)),
    cancel: () => {
      if (running.current === null) return;
      running.current.abort();
      running.current = null;
      file.current = null;
      show(NONE);
    },
    take: () => {
      const v = shown.current;
      if (v.kind !== "ready") return null;
      shown.current = NONE; // 넘겼다 — 닫지 않는다. 고른 파일은 남긴다(넣기가 거절되면 retry)
      setView(NONE);
      return v.image;
    },
  };
}
