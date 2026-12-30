import { useSyncExternalStore } from "react";
import { isMobileLike } from "../core/mobile-like.ts";

const COARSE_QUERY = "(pointer: coarse)";

function subscribe(callback: () => void): () => void {
  const media = window.matchMedia(COARSE_QUERY);
  media.addEventListener("change", callback);
  window.addEventListener("resize", callback);
  return () => {
    media.removeEventListener("change", callback);
    window.removeEventListener("resize", callback);
  };
}

function getSnapshot(): boolean {
  return isMobileLike({ coarsePointer: window.matchMedia(COARSE_QUERY).matches, width: window.innerWidth });
}

export function useIsMobileLike(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}
