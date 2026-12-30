// 속성 패널 줄 서식 묶음의 대상(4단계 B 과제 10 — 계획 D21): ① 입력 중이면 고치는 줄(초안 — 서식은 초안의 것) ② 아니면 줄 층의 포커스 줄
// (layerFormatTarget — 고칠 수 있고 글이 남은 줄). 둘 다 아니면 null(묶음을 그리지 않는다).
// 줄 층의 줄 정보는 서식을 넣으면 판이 바뀌어 다시 읽는다. 그동안 같은 쪽·같은 줄의 앞 판 줄 정보를 그대로 쓴다(묶음이 사라졌다 나타나
// 포커스를 잃지 않게 — 기존 내용 유지). 붙잡기는 상태(useState)로 — 렌더 중 ref 를 쓰지 않는다(수정 1). 그 사이에는 stale(앞 판)이라 화면이 칸을 막는다(옛 판의 글로 서식을 판정하지 않게).
import { useState, useSyncExternalStore } from "react";
import { lineVersion } from "../app/line-info-store.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { lineEditsOn } from "../core/line-edits.ts";
import type { LineFormat } from "../core/line-format.ts";
import type { LineInfo, PageBlock } from "../core/line-info.ts";
import { layerFormatTarget } from "./line-format-view.ts";
import type { LineDraftStatus } from "./line-session.ts";
import type { LineWiring } from "./object-host.ts";
import { useLineSession } from "./useLineStores.ts";

export interface LineFormatTarget {
  readonly page: PageId;
  readonly line: LineInfo;
  readonly format: LineFormat | undefined;
  /** 지금 글(입력 중이면 초안 글) */
  readonly text: string;
  /** 입력 중(초안)이면 그 상태, 줄 층이면 null */
  readonly draft: LineDraftStatus | null;
  /** 줄 층: 줄 정보가 앞 판이다(다시 읽는 중) */
  readonly stale: boolean;
  /** 그 쪽의 쪽 수준 까닭(거절 문구 — refusalText) */
  readonly pageBlock: PageBlock | undefined;
}

const noop = () => () => {};

/** 붙잡아 둔 앞 판 줄 정보(다시 읽는 동안 쓴다) */
interface Held { readonly page: PageId; readonly line: LineInfo; readonly pageBlock: PageBlock | undefined }

/** present: 지금 문서 상태(속성 패널이 받은 앱 상태의 것) */
export function useLineFormatTarget(present: DocState | undefined, lines: LineWiring | undefined): LineFormatTarget | null {
  const snap = useLineSession(lines?.session);
  const page = snap.layer;
  const entry = useSyncExternalStore(lines?.infos.subscribe ?? noop, () =>
    lines === undefined || page === null || present === undefined ? undefined : lines.infos.get(page, lineVersion(present, page)),
  );
  const [held, setHeld] = useState<Held | null>(null);
  const d = snap.draft;
  if (d !== null) return { page: d.page, line: d.line, format: d.format, text: d.text, draft: d.status, stale: false, pageBlock: undefined };
  const focused = snap.focused;
  if (page === null || focused === null || present === undefined) {
    if (held !== null) setHeld(null); // 렌더 중 상태 맞추기(React 의 "앞 렌더의 정보 저장" 꼴 — ref 를 렌더 중에 쓰지 않는다)
    return null;
  }
  const line = entry?.status === "ready" ? entry.info.lines.find((l) => l.line === focused) : undefined;
  const fresh: Held | null = line !== undefined && entry?.status === "ready" ? { page, line, pageBlock: entry.info.block ?? undefined } : null;
  if (fresh !== null && (held === null || held.page !== fresh.page || held.line !== fresh.line || held.pageBlock !== fresh.pageBlock)) setHeld(fresh);
  const kept = fresh === null && entry?.status !== "ready" && held?.page === page && held.line.line === focused ? held : null;
  const info = fresh ?? kept;
  if (info === null) return null;
  const t = layerFormatTarget(info.line, lineEditsOn(present, page).find((e) => e.line === info.line.line));
  return t === null ? null : { page, line: info.line, ...t, draft: null, stale: fresh === null, pageBlock: info.pageBlock };
}
