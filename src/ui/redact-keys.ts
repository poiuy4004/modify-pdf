// 가리기 영역의 키(5단계 B1 과제 11b — 계획 D21·D22, 스펙 4.2 "끌기로만 되는 일은 없다"). 영역 층(RedactLayer)의 영역 요소가 자기 keydown 에서 부른다.
//  - 화살표 1pt·Shift 10pt 옮기기, Alt+Shift+화살표 1pt 크기(보이는 오른쪽·아래 변 — → ↓ 넓힘, ← ↑ 좁힘). 모두 화면 방향이고 적용 전 영역만(D21).
//    Alt+화살표만은 받지 않는다(Windows 브라우저의 뒤로 가기 — 가로채면 사용자가 아는 키를 빼앗는다).
//  - Delete·Backspace 지우기(적용된 영역이면 적용을 되돌린다 — 리듀서가 알림).
// 키는 **포커스가 그 영역 요소일 때만** 받는다(5단계 A 최종 검토 교훈 — 다른 요소에 포커스가 있을 때 고른 것을 옮기지 않는다). 받아들이지 못한 키(적용된 영역의
// 화살표·쪽 끝·막힘)도 먹고 까닭을 읽는다 — 문서가 스크롤되지 않게.
import type { PageGeometry } from "../core/coords.ts";
import { pageSpaceSize } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { keyedRect, type ArrowKey } from "../core/redact-draw.ts";
import { redactionsOn } from "../core/redactions.ts";
import { REDACT_AREA_TEXT } from "../app/redact-text.ts";
import { changeArea, removeArea, type RedactEditHost, type RedactTell } from "./redact-edit.ts";

export type RedactKeyCommand =
  | { readonly type: "move"; readonly key: ArrowKey; readonly big: boolean }
  | { readonly type: "resize"; readonly key: ArrowKey }
  | { readonly type: "remove" };

export interface RedactKeyLike {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

const ARROWS: ReadonlySet<string> = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/** 키 → 할 일. 해당 없으면 null(브라우저·다른 단축키에 맡긴다) */
export function redactKeyCommand(e: RedactKeyLike): RedactKeyCommand | null {
  if (e.ctrlKey || e.metaKey) return null;
  if (ARROWS.has(e.key)) {
    if (e.altKey) return e.shiftKey ? { type: "resize", key: e.key as ArrowKey } : null;
    return { type: "move", key: e.key as ArrowKey, big: e.shiftKey };
  }
  if ((e.key === "Delete" || e.key === "Backspace") && !e.altKey && !e.shiftKey) return { type: "remove" };
  return null;
}

interface ElementLike {
  closest(sel: string): { getAttribute(name: string): string | null } | null;
}

/** 포커스한 영역 요소의 쪽·id(영역 요소가 아니면 null) */
export function focusedArea(target: EventTarget | null): { page: PageId; id: number } | null {
  const t = target as unknown as Partial<ElementLike> | null;
  if (t == null || typeof t.closest !== "function") return null;
  const el = t.closest("[data-redact-id]");
  const page = (el as Partial<ElementLike> | null)?.closest?.("[data-redact-page]")?.getAttribute("data-redact-page");
  const id = Number(el?.getAttribute("data-redact-id"));
  return el !== null && page != null && Number.isInteger(id) ? { page, id } : null;
}

export interface RedactKeyDeps {
  readonly host: RedactEditHost & { readonly status: (text: string) => void };
  /** 쪽의 화면 크기(그리는 회전 포함) */
  readonly geometryOf: (page: PageId) => PageGeometry | undefined;
}

/** 키를 처리한다. 받았으면(가로챔) true, 포커스가 영역 요소가 아니거나 그 영역이 없으면 false */
export function runRedactKey(cmd: RedactKeyCommand, target: EventTarget | null, d: RedactKeyDeps): boolean {
  const f = focusedArea(target), present = d.host.store.getState().doc?.history.present;
  const area = f === null || present === undefined ? undefined : redactionsOn(present, f.page).find((r) => r.id === f.id);
  if (f === null || area === undefined) return false;
  const say = d.host.status;
  const tell: RedactTell = { say, refuse: say };
  if (cmd.type === "remove") return (removeArea(d.host, f.page, f.id, tell), true);
  if (area.applied) return (say(REDACT_AREA_TEXT.appliedFixed), true);
  const why = d.host.objects.blockReason();
  if (why !== null) return (say(why), true);
  const g = d.geometryOf(f.page);
  if (g === undefined) return true;
  const how = cmd.type === "move" ? "move" : "resize";
  const step = cmd.type === "move" && cmd.big ? 10 : 1;
  const next = keyedRect(area.rect, how, cmd.key, step, pageSpaceSize(g), g.userUnit, g.rotation);
  if (next === null) return (say(REDACT_AREA_TEXT.tooSmall), true);
  if (next === area.rect) return (say(REDACT_AREA_TEXT.atEdge), true);
  changeArea(d.host, f.page, f.id, next, how, tell);
  return true;
}
