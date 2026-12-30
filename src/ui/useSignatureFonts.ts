// 서명 창의 글꼴(3단계 과제 17, 덧붙임 A13): 창을 열 때 나눔펜글씨(pen-400)와 엔진이 잴 때 함께 있어야 하는 대체 글꼴(sans-400 — 설계 결정 7)을
// 받기 시작한다(FontStore.ensure — 이미 받았으면 그대로). 받는 동안의 진행률 바·[취소]·실패 [다시 시도]는 FontProgress 가 그린다.
// 창을 닫을 때 이 창이 시작한 받기가 아직 끝나지 않았으면 멈춘다(FontStore.cancel — 누수 없이). 다른 곳(텍스트 도구)이 먼저 시작한 받기는 그대로 둔다.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { FontStore } from "../app/font-store.ts";
import type { FontKey } from "../core/objects.ts";
import type { InsertInput } from "./signature-logic.ts";

const KEYS: readonly FontKey[] = ["pen-400", "sans-400"];

export function useSignatureFonts(fonts: FontStore): InsertInput["fonts"] {
  useEffect(() => {
    const mine = KEYS.filter((k) => fonts.state(k).status !== "ready" && fonts.state(k).status !== "loading");
    for (const k of KEYS) void fonts.ensure(k);
    return () => {
      for (const k of mine) if (fonts.state(k).status === "loading") fonts.cancel(k);
    };
  }, [fonts]);
  const pen = useSyncExternalStore(fonts.subscribe, useCallback(() => fonts.state("pen-400").status, [fonts]));
  const fallback = useSyncExternalStore(fonts.subscribe, useCallback(() => fonts.state("sans-400").status, [fonts]));
  return { pen, fallback };
}
