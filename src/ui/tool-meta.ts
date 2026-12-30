// 넣기 도구 줄의 도구 목록과 키 가르기(3단계 과제 11 — 스펙 4.1·4.2, 계획 설계 결정 26·27). DOM 에 기대지 않는 순수 함수만 둔다.
//  - Esc: 도구가 켜져 있으면 선택 도구로, 선택 도구면 개체 선택 해제(runEscape — 과제 12 의 개체 키 처리도 이 함수를 쓴다).
//  - ⌘/Ctrl+[ ]: 창 전체 단축키 표(app/shortcuts.ts)의 rotate-left·rotate-right 를 그대로 두고, 듣는 쪽(Editor)이 routeBracket 으로
//    "개체 고름 + 포커스가 문서 영역 안"이면 개체 순서, 아니면 2단계 쪽 회전으로 보낸다.
//  - 한 글자 도구 단축키는 스펙·계획에 없어 두지 않는다. 도구 키를 가로챌지의 판단(toolKeyApplies)은 Esc 가 쓰고, 뒤에 도구 키를
//    더하면 같은 판단을 쓴다(글 입력 중·창이 열림·IME 조합 중에는 먹지 않는다).
import type { ObjectSelection, ToolId } from "../app/app-store.ts";
import type { ObjectEdit } from "../app/object-edit.ts";
import { OBJECT_INSERTING_REASON, OBJECT_VIEW_ONLY_REASON } from "../app/object-text.ts";
import { REDACT_TOOL_TEXT, redactApplyLabel } from "../app/redact-text.ts";
import type { RedactLoad } from "./redact-chunk.ts";

export interface ToolMeta { readonly id: ToolId; readonly label: string }

/** 도구 줄의 순서와 이름(스펙 4.1, 계획 결정 27). 가리기는 5단계 B1 과제 11a(D22)가 맨 끝 묶음으로 더했다 */
export const TOOLS: readonly ToolMeta[] = Object.freeze([
  { id: "select", label: "선택" },
  { id: "text", label: "텍스트" },
  { id: "image", label: "이미지" },
  { id: "signature", label: "서명" },
  { id: "rect", label: "사각형" },
  { id: "ellipse", label: "타원" },
  { id: "line", label: "선" },
  { id: "arrow", label: "화살표" },
  { id: "draw", label: "그리기" },
  { id: "highlight", label: "형광펜" },
  { id: "underline", label: "밑줄" },
  { id: "strike", label: "취소선" },
  { id: "note", label: "메모" },
  { id: "redact", label: "가리기" },
] as const satisfies readonly ToolMeta[]);

/** 도구 이름. 모르는 번호는 없다(ToolId 는 TOOLS 와 같은 집합) */
export function toolLabel(id: ToolId): string {
  return TOOLS.find((t) => t.id === id)?.label ?? id;
}

/** 그림을 넣는 동안 [이미지] 단추의 까닭 */
export const IMAGE_BUSY_REASON = "그림을 넣는 중입니다";

/** 넣기 도구 줄 단추 하나의 상태를 정하는 값 */
export interface ToolButtonCtx {
  /** 문서가 없다(여는 중) — 까닭 없이 모두 막는다 */
  readonly disabled: boolean;
  /** 선택 말고 모든 도구를 막는 까닭(toolBlockReason) */
  readonly blocked: string | null;
  /** [이미지]가 파일 창 단추이고 그림을 넣는 중이다 */
  readonly imageBusy: boolean;
  /** 가리기 화면 덩어리의 불러오기 단계(redact-chunk.ts) */
  readonly redactLoad: RedactLoad;
}

/**
 * 도구 단추 하나의 상태: off = aria-disabled(즉시 — 스피너보다 앞선다), suffix = 이름표 뒤 " — 까닭", busy = 단추 안 스피너 대상
 * (200ms 지연·최소 유지는 useDelayGate). 막힌 까닭 → 그림 넣는 중([이미지]) → 가리기 불러오는 중(막음)·실패(막지 않음 — 다시 누르면 다시 시도)
 */
export function toolButtonState(id: ToolId, ctx: ToolButtonCtx): { off: boolean; suffix: string; busy: boolean } {
  if (ctx.blocked !== null && id !== "select") return { off: true, suffix: ` — ${ctx.blocked}`, busy: false };
  if (id === "image" && ctx.imageBusy) return { off: true, suffix: ` — ${IMAGE_BUSY_REASON}`, busy: false };
  if (id === "redact" && ctx.redactLoad === "loading") return { off: true, suffix: ` — ${REDACT_TOOL_TEXT.loading}`, busy: true };
  if (id === "redact" && ctx.redactLoad === "failed") return { off: ctx.disabled, suffix: ` — ${REDACT_TOOL_TEXT.loadFailed}`, busy: false };
  return { off: ctx.disabled, suffix: "", busy: false };
}

/**
 * 도구 막대 [가리기 적용 (N)](D22): N = 적용하지 않은 영역 수. 막힌 까닭(보기 전용·끼워 넣는 중) → 계산 중(확인 창이 열려 있다) →
 * N = 0 순서로 막고 그 까닭을 돌려준다
 */
export function redactApplyState(pending: number, blocked: string | null, planning: boolean): { label: string; off: boolean; why: string | null } {
  const why = blocked ?? (planning ? REDACT_TOOL_TEXT.applyPlanning : pending === 0 ? REDACT_TOOL_TEXT.applyNone : null);
  return { label: redactApplyLabel(pending), off: why !== null, why };
}

/** [가리기 적용 (N)]을 둘지: 가리기 도구일 때, 또는 적용하지 않은 영역이 남아 있을 때(다른 도구로 바꿔도 적용할 길을 잃지 않게) */
export const showRedactApply = (tool: ToolId, pending: number): boolean => tool === "redact" || pending > 0;

/** 선택 말고 모든 도구를 막는 이유: 보기 전용 → 끼워 넣는 중 → 없음(null). 문구는 ObjectEdit.blockReason 과 같다 */
export function toolBlockReason(viewOnly: boolean, inserting: boolean): string | null {
  if (viewOnly) return OBJECT_VIEW_ONLY_REASON;
  return inserting ? OBJECT_INSERTING_REASON : null;
}

/** ⌘/Ctrl+[ ] 를 누른 자리: 문서 영역 안·열린 속성 패널 안·그 밖 */
export type BracketScope = "doc-pane" | "panel" | "other";

/** 포커스 요소의 자리(입력란은 단축키 표가 먼저 삼키므로 여기 오지 않는다) */
export function bracketScope(el: Element | null): BracketScope {
  if (el?.closest("[data-doc-pane]") != null) return "doc-pane";
  return el?.closest(".editor__props:not([data-collapsed])") != null ? "panel" : "other";
}

/**
 * ⌘/Ctrl+[ ] 의 대상: 개체를 골랐고 포커스가 문서 영역 또는 열린 속성 패널 안이면 개체 순서(뒤로·앞으로), 아니면 쪽 회전
 * (스펙 4.2, 계획 결정 26 을 덧붙임 A10 이 넓힘 — 고른 개체의 속성을 고치던 자리에서 쪽이 돌지 않게)
 */
export function routeBracket(
  action: "rotate-left" | "rotate-right",
  objectSelected: boolean,
  scope: BracketScope,
): "page-rotate" | "object-backward" | "object-forward" {
  if (!objectSelected || scope === "other") return "page-rotate";
  return action === "rotate-left" ? "object-backward" : "object-forward";
}

export type EscapeEffect = "tool-select" | "clear-selection" | null;

/** Esc 의 효과: 선택이 아닌 도구 → 선택 도구로, 선택 도구에서 고른 개체가 있으면 → 선택 해제, 그 밖 → 없음 */
export function escapeEffect(tool: ToolId, selectedCount: number): EscapeEffect {
  if (tool !== "select") return "tool-select";
  return selectedCount > 0 ? "clear-selection" : null;
}

/** Esc 를 처리한다(과제 11 의 문서 영역·도구 줄, 과제 12 의 개체 요소가 함께 쓴다). 처리했으면 참 — 부르는 쪽이 기본 동작을 막는다 */
export function runEscape(tool: ToolId, sel: ObjectSelection, objects: Pick<ObjectEdit, "setTool" | "select">): boolean {
  const effect = escapeEffect(tool, sel.ids.length);
  if (effect === "tool-select") objects.setTool("select");
  else if (effect === "clear-selection") objects.select(null, []);
  return effect !== null;
}

/** 도구가 바뀌었을 때 읽는 글(포커스가 도구 줄 밖일 때만 — 도구 줄 안이면 단추의 aria-pressed 가 읽힌다) */
export function toolAnnounceText(id: ToolId): string {
  return `${toolLabel(id)} 도구`;
}

/** Esc·속성 패널 닫기로 고른 개체를 풀었을 때 읽는 글 */
export const SELECTION_CLEARED_TEXT = "선택을 해제했습니다";

/**
 * 속성 패널 닫기(좁은 창의 겹친 패널의 [닫기]·패널 안 Esc): 고른 개체를 풀고 선택 도구로 — 패널이 접히는 조건(고른 것 없음 + 선택 도구).
 * 고른 것을 풀었으면 참(부르는 쪽이 SELECTION_CLEARED_TEXT 를 읽는다. 도구 바뀜은 useObjectAnnouncement 가 읽는다)
 */
export function closeProperties(tool: ToolId, sel: ObjectSelection, objects: Pick<ObjectEdit, "setTool" | "select">): boolean {
  const had = sel.ids.length > 0;
  if (had) objects.select(null, []);
  if (tool !== "select") objects.setTool("select");
  return had;
}

/** toolKeyApplies 가 보는 키 이벤트 값 */
export interface ToolKeyLike {
  readonly key: string;
  readonly isComposing: boolean;
  /** IME 조합 중의 keydown 은 브라우저에 따라 isComposing 없이 keyCode 229 로만 온다 */
  readonly keyCode: number;
  readonly defaultPrevented: boolean;
}

export interface ToolKeyContext {
  readonly dialogOpen: boolean;
  /** 글 입력 중(input·textarea·select·contenteditable — ui/text-entry.ts) */
  readonly inTextEntry: boolean;
  /** 이 키를 받는 자리(문서 영역·넣기 도구 줄) 안인가 */
  readonly inScope: boolean;
}

/** 도구 키(Esc 등 수정 키 없는 키)를 이 앱이 가로챌지: 다른 곳이 막았거나·IME 조합 중·창이 열림·글 입력 중·자리 밖이면 아니다 */
export function toolKeyApplies(e: ToolKeyLike, ctx: ToolKeyContext): boolean {
  if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.key === "Process") return false;
  return !ctx.dialogOpen && !ctx.inTextEntry && ctx.inScope;
}
