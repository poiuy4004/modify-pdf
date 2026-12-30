// [글 고치기](4단계 A 과제 12, 스펙 5.1·5.6): 지금 쪽의 줄 정보를 읽어 줄 층을 켜고 끈다(단추·F2 가 같은 함수). 그리고 줄 층이 쪽을
// 따라가거나 닫히는 때(line-entry-rules layerChange)와 글 편집 상태 알림(line-status) 낭독.
//  - 읽는 동안 단추는 즉시 막히고(aria-disabled·aria-busy) 스피너는 단추 안(LineEditButton — 지연·유지). 끊긴 읽기(cancelled·
//    source-missing — 문서를 바꿈)는 조용히 끝난다. 읽는 사이 쪽이 바뀌었으면 켜지 않는다(req 로 늦은 응답을 버린다).
//  - 다 읽으면 줄 층을 켜고 포커스를 첫 고칠 수 있는 줄(읽는 차례)에 둔다(줄 층이 옮긴다). 오류·빈 결과도 층을 켜 그 자리에 보인다.
//  - 쪽을 넘기면 층이 새 쪽의 줄 정보를 읽어 옮겨 간다(스펙 5.1 — 수정 1). 포커스는 층 안에 있었을 때만 새 층의 첫 줄로.
import { useCallback, useEffect, useRef, useState } from "react";
import type { AppState } from "../app/app-store.ts";
import type { LineNotice } from "../app/line-reduce.ts";
import type { PageId } from "../core/doc-state.ts";
import { layerChange, lineWatch, type LineWatch } from "./line-entry-rules.ts";
import { firstLineOf } from "./line-layer-keys.ts";
import { openedNotice } from "./line-layer-text.ts";
import { LINE_EDIT_BUTTON_ID } from "./LineEditButton.tsx";
import type { ObjectHost } from "./object-host.ts";
import { currentPageId } from "./object-scope.ts";
import { useLineSession } from "./useLineStores.ts";

export interface LineEntry {
  /** 줄 층이 켜져 있다 */
  readonly pressed: boolean;
  /** 줄 정보를 읽는 중 */
  readonly busy: boolean;
  /** 문서가 없거나 보기 전용·끼워 넣는 중, 또는 글 고치기가 없는 화면 */
  readonly disabled: boolean;
  /** 단추·F2: 켜져 있으면 끄고(포커스는 단추로), 아니면 지금 쪽의 줄 층을 켠다. 막혔으면 까닭을 읽는다 */
  readonly toggle: () => void;
}

type Lines = NonNullable<ObjectHost["lines"]>;

/** 포커스가 줄 층 안에 있는가 */
const focusInLayer = (): boolean => document.activeElement instanceof Element && document.activeElement.closest(".line-layer") !== null;

/** 그 쪽의 줄 정보를 읽어 층을 켠다. 늦은 응답(req 가 바뀜·지금 쪽이 다름·still 이 거짓)은 버린다 */
function useLayerOpener(host: ObjectHost | null, lines: Lines | undefined, req: { current: number }) {
  const [busy, setBusy] = useState(false);
  const open = useCallback(
    (page: PageId, withFocus: boolean, still: () => boolean) => {
      if (lines === undefined || host === null) return;
      const n = ++req.current;
      setBusy(true);
      const settle = () => void (n === req.current && setBusy(false));
      lines.flow.load(page).then((entry) => {
        settle();
        if (n !== req.current || currentPageId(host.store.getState()) !== page || !still()) return;
        const first = entry.status === "ready" ? firstLineOf(entry.info.lines) : null;
        // 층 안의 포커스를 옮겨야 하는데 새 층에 줄이 없으면 문서 영역으로(사라지는 단추에 남지 않게)
        if (withFocus && first === null && focusInLayer()) document.querySelector<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
        lines.session.openLayer(page, withFocus ? first?.line : undefined);
        const notice = openedNotice(entry);
        if (notice !== null) lines.status(notice);
      }, settle);
    },
    [host, lines, req],
  );
  // stop: 늦은 응답을 버리고(req) 읽는 중 표시도 곧바로 걷는다 — 쪽을 빠르게 넘겨 지나간 쪽의 읽기는 엔진에서 끊지 않는다(LineFlow.load 에
  // 끊는 길이 없다. 같은 판은 inflight 로 합쳐진다) — 결과만 버린다(수정 2)
  const stop = useCallback(() => {
    req.current += 1;
    setBusy(false);
  }, [req]);
  return { busy, open, stop };
}

export function useLineEntry(host: ObjectHost | null, state: AppState, onAnnounce: (text: string) => void): LineEntry {
  const lines = host?.lines;
  const snap = useLineSession(lines?.session);
  const req = useRef(0);
  const { busy, open, stop } = useLayerOpener(host, lines, req);
  const disabled = lines === undefined || host === null || state.doc === null || state.doc.viewOnly !== null || state.editLock !== null;
  const toggle = useCallback(() => {
    if (lines === undefined || host === null) return;
    if (lines.session.layer() !== null) {
      stop();
      lines.session.closeLayer();
      document.getElementById(LINE_EDIT_BUTTON_ID)?.focus();
      return;
    }
    // 글을 고칠 수 없는 까닭(개체 편집과 같은 문 — 보기 전용·끼워 넣는 중). 단추는 aria-disabled 라 여기 오지 않고, F2 가 온다
    const why = host.objects.blockReason();
    if (why !== null) return onAnnounce(why);
    const page = currentPageId(host.store.getState());
    if (page === null || busy) return;
    open(page, true, () => lines.session.layer() === null);
  }, [lines, host, busy, onAnnounce, open, stop]);
  useLayerWatch(lines, state, open, stop);
  useLineAnnouncement(state.lineStatus, onAnnounce);
  return { pressed: snap.layer !== null, busy, disabled, toggle };
}

/**
 * 지금 쪽·도구·문서·막힘이 바뀌면(layerChange): 쪽을 넘기면 층이 따라가고(고치는 중이면 그대로), 도구 바꿈·보기 전용·끼워 넣는 중이면
 * 닫는다. 문서를 닫거나 바꾸면 층과 초안을 모두 걷는다(앞 문서의 줄이다). 닫을 때 포커스가 층 안에 있었으면 문서 영역으로 옮긴다
 */
type Opener = ReturnType<typeof useLayerOpener>;

function useLayerWatch(lines: Lines | undefined, state: AppState, open: Opener["open"], stop: Opener["stop"]): void {
  const w = lineWatch(state);
  const { page, tool, docKey, blocked } = w;
  const prev = useRef<LineWatch>(w);
  useEffect(() => {
    const before = prev.current;
    const now: LineWatch = { page, tool, docKey, blocked };
    prev.current = now;
    if (lines === undefined) return;
    const s = lines.session;
    const change = layerChange(before, now, { layer: s.layer(), drafting: s.get() !== null });
    if (now.docKey !== before.docKey) stop(); // 앞 문서의 늦은 읽기는 층을 켜지 않는다(Minor 4)
    if (change === "follow" && now.page !== null) {
      const inside = focusInLayer();
      open(now.page, inside, () => s.layer() !== null && s.get() === null);
    } else if (change === "close") {
      stop();
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest(".line-layer") !== null) active.closest<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
      s.closeLayer();
    }
    if (now.docKey !== before.docKey) s.end();
  }, [lines, page, tool, docKey, blocked, open, stop]);
}

/** 글 편집 상태 알림(line-status — 고칠 수 없는 까닭·줄 층 안내·원래대로)을 앱 수준 상태 알림으로 읽는다. 처음 붙을 때 있던 알림은 읽지 않는다 */
function useLineAnnouncement(status: LineNotice | null, announce: (text: string) => void): void {
  const seen = useRef(status);
  useEffect(() => {
    if (status === seen.current) return;
    seen.current = status;
    if (status !== null) announce(status.text);
  }, [status, announce]);
}
