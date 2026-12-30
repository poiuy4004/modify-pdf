import { useCallback, useEffect, useMemo, useRef } from "react";
import { formatZoom } from "../core/zoom.ts";
import type { ZoomActions } from "./zoom-actions.ts";

/** 배율이 이만큼 멈춰 있어야 알린다(휠로 연속해서 바꾸면 멈춘 뒤 한 번) */
export const ZOOM_ANNOUNCE_MS = 400;

/**
 * 사용자가 배율을 바꾼 동작(버튼·휠·단축키·맞춤 버튼)만 상태 알림(LiveStatus)에 "배율 125%" 로 알린다. 연속 변경은 멈춘 뒤
 * 한 번(디바운스). 알릴 때의 배율을 읽으므로 맞춤 버튼처럼 배율이 뒤따라 정해지는 동작도 결과를 알린다.
 * 알리지 않는 것: 문서를 열 때의 배율(처음 맞춤), 맞춤이 켜진 채 창 크기를 바꿔 따라간 배율(사용자가 바꾼 배율이 아니다),
 * 결과 배율이 그대로인 동작(최대에서 [+] 단축키, 맞춤 끄기).
 * 돌려주는 동작 묶음은 change·chooseFit 에 알림 요청을 얹은 것이다(applyFit 은 그대로 — 알리지 않는다).
 */
export function useZoomAnnouncement(zoom: number, actions: ZoomActions, announce: (text: string) => void): ZoomActions {
  const latest = useRef({ zoom, announce });
  useEffect(() => {
    latest.current = { zoom, announce };
  });
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; from: number } | null>(null);
  useEffect(() => () => clearTimeout(pending.current?.timer), []);

  const request = useCallback(() => {
    const from = pending.current?.from ?? latest.current.zoom;
    clearTimeout(pending.current?.timer);
    const timer = setTimeout(() => {
      pending.current = null;
      const { zoom: now, announce: say } = latest.current;
      if (now !== from) say(`배율 ${formatZoom(now)}`);
    }, ZOOM_ANNOUNCE_MS);
    pending.current = { timer, from };
  }, []);

  return useMemo(
    () => ({
      change: (z: number) => {
        request();
        actions.change(z);
      },
      chooseFit: (fit: "width" | "page") => {
        request();
        actions.chooseFit(fit);
      },
      applyFit: actions.applyFit,
    }),
    [actions, request],
  );
}
