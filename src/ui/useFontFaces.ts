// 받은 보유 글꼴을 문서 글꼴로 등록한다(3단계 과제 15): ready 가 된 글꼴마다 한 번 new FontFace(`MP {이름표}`, 바이트) → load() →
// document.fonts.add. 바이트로 만든 글꼴은 주소를 받지 않으므로 CSP font-src 와 무관하다(MDN FontFace — 바이트 원본은 받기가 없다;
// 브라우저에서 확인할 일). 입력 칸·덧그리기는 그 이름(text-css.ts fontStack)을 쓰고, 등록 전에는 다음 글꼴(본고딕 보통 → 고딕)로 보인다.
// 등록은 문서와 무관하게 페이지가 사는 동안 남는다(같은 열쇠를 두 번 더하지 않는다).
import { useEffect } from "react";
import { FONT_FILES } from "../app/font-manifest.ts";
import type { FontStore } from "../app/font-store.ts";
import { FONT_KEYS, type FontKey } from "../core/objects.ts";

const added = new Set<FontKey>();

function register(fonts: FontStore): void {
  if (typeof FontFace === "undefined" || typeof document === "undefined") return;
  for (const key of FONT_KEYS) {
    const bytes = fonts.bytes(key);
    if (bytes === null || added.has(key)) continue;
    added.add(key);
    // 사본을 넘긴다 — 창고의 바이트는 엔진 짐으로도 쓴다
    const face = new FontFace(FONT_FILES[key].family, bytes.slice());
    face.load().then(
      (f) => void document.fonts.add(f),
      () => void added.delete(key), // 풀지 못하면 다음 알림 때 다시 해 본다(입력 칸은 본고딕 보통으로 보인다)
    );
  }
}

export function useFontFaces(fonts: FontStore | null): void {
  useEffect(() => {
    if (fonts === null) return;
    register(fonts);
    return fonts.subscribe(() => register(fonts));
  }, [fonts]);
}
