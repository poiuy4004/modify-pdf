// 텍스트 상자 쓰기의 시작·끝(3단계 과제 15, 스펙 4.4). 화면 쪽 조각들(텍스트 도구·두 번 누르기·Enter·입력 칸·도구 바뀜)이 이 함수들을 부른다.
//  - 새 상자: text-flow begin 이 만든 초안을 세션에 둔다(그 글꼴을 미리 받기 시작한다). 쓰는 동안 속성 패널에서 바꾼 도구 기본값은
//    입력 칸과 끝낼 때 함께 따른다(liveDraft).
//  - 고치기: 그 개체를 고르고, 캔버스가 그 개체를 뺀 중간 판을 보이게 한다(interim — 입력 칸과 두 번 보이지 않게). 끝낸 뒤 바뀐 것이
//    없으면 중간 판을 바로 걷고, commit 했으면 목표 판이 준비될 때 걷는다(interim-release.ts).
//  - 끝내기: 기다리는 동안 입력 칸은 그대로(waiting), 글꼴을 받지 못하면 글을 둔 채 failed("글꼴을 받지 못했습니다" + [다시 시도]),
//    넣지 못하면(막힘·사라진 개체) 까닭을 알리고 닫는다.
import { withoutObjects } from "../core/object-drag.ts";
import { docPageGeometry } from "../app/object-edit.ts";
import { FALLBACK_FONT, unitFontSize, type FontKey, type ObjectId } from "../core/objects.ts";

/** 대체 글꼴(text-flow 의 FALLBACK 과 같다 — 설계 결정 7) */
import type { FontStore } from "../app/font-store.ts";
import { TextFlowError, type TextDraft, type TextFlow } from "../app/text-flow.ts";
import type { ObjectHost } from "./object-host.ts";
import { getToolDefaults } from "./tool-defaults.ts";
import type { TextSession, TextSessionStore } from "./text-session.ts";
import type { DocState } from "../core/doc-state.ts";

export interface TextHost {
  readonly flow: TextFlow;
  readonly fonts: FontStore;
  readonly session: TextSessionStore;
}

/** brief 문구 */
export const TEXT_FONT_FAILED_TEXT = "글꼴을 받지 못했습니다";
export const TEXT_FONT_WAIT_TEXT = "글꼴을 받는 중";
/** 글꼴은 모두 받았고 엔진이 높이를 재는 중(수정 1회차 I2 — 받는 중이 아닐 때 "글꼴을 받는 중"이라 하지 않는다) */
export const TEXT_MEASURE_WAIT_TEXT = "글자 자리를 재는 중";

/** 끝내기를 기다리는 동안의 문구: 쓸 글꼴(고른 것·대체 본고딕 보통) 중 받지 않은 것이 있으면 받는 중, 아니면 재는 중 */
export function waitingText(fonts: Pick<FontStore, "state">, font: FontKey): string {
  return [font, FALLBACK_FONT].every((k) => fonts.state(k).status === "ready") ? TEXT_MEASURE_WAIT_TEXT : TEXT_FONT_WAIT_TEXT;
}
/** 넣지 못한 까닭이 없을 때(과제 15 가 정함) */
export const TEXT_REJECTED_TEXT = "텍스트 상자를 넣지 못했습니다";

type Host = Pick<ObjectHost, "store" | "objects" | "interim" | "report"> & { readonly text?: TextHost };

/** 끝낼 초안: 새 상자는 지금 도구 기본값의 서식을 입힌다(크기는 pt → 쪽 단위, 범위로 죈다 — text-flow newBox 와 같다, 최종 검토 A2.M1) */
export function liveDraft(host: Pick<Host, "store">, draft: TextDraft): TextDraft {
  if (draft.id !== null) return draft;
  const d = getToolDefaults().text;
  const u = docPageGeometry(host.store.getState(), draft.page)?.userUnit ?? 1;
  return { ...draft, base: { ...draft.base, ...d, size: unitFontSize(d.size, u) } };
}

/** 새 상자를 쓰기 시작한다. draft 가 null(막힘·없는 쪽)이면 까닭을 알린다 */
export function startNewText(host: Host, draft: TextDraft | null): boolean {
  const text = host.text;
  if (text === undefined) return false;
  if (draft === null) {
    host.report(host.objects.blockReason() ?? TEXT_REJECTED_TEXT);
    return false;
  }
  void text.fonts.ensure(liveDraft(host, draft).base.font);
  text.session.start(draft);
  return true;
}

/** 넣은 텍스트 상자를 고치기 시작한다(선택 도구에서 두 번 누르기·고른 채 Enter). 시작했으면 true */
export function startEditText(host: Host, id: ObjectId): boolean {
  const text = host.text;
  if (text === undefined || text.session.get() !== null) return false;
  const draft = text.flow.edit(id);
  if (draft === null) {
    const why = host.objects.blockReason();
    if (why !== null) host.report(why);
    return false;
  }
  host.objects.select(draft.page, [id]);
  hideWhileEditing(host, draft.page, id);
  void text.fonts.ensure(draft.base.font);
  text.session.start(draft);
  return true;
}

/** 고른 개체 Enter(useObjectKeys onEdit): 텍스트 상자 하나만 골랐으면 고치기 시작 */
export function editText(host: Host): (sel: { readonly ids: readonly ObjectId[] }) => boolean {
  return (sel) => {
    const id = sel.ids.length === 1 ? sel.ids[0]! : null;
    if (id === null || host.store.getState().doc?.history.present.objects[id]?.kind !== "text") return false;
    return startEditText(host, id);
  };
}

/** 고치는 개체를 뺀 중간 판을 둔다(지금 상태 기준 — 쓰는 동안 패널이 바꾸면 TextEditor 가 다시 부른다) */
export function hideWhileEditing(host: Pick<Host, "store" | "interim">, page: string, id: ObjectId): void {
  const present = host.store.getState().doc?.history.present;
  if (present !== undefined) host.interim.set(page, withoutObjects(present, [id]));
}

/**
 * 고치는 동안 지금 상태가 바뀌었을 때 그 개체를 캔버스에서 다시 뺄까(useHideEdited). 패널이 서식을 바꾼 것만 — 끝내는 중(waiting)의
 * commit 을 다시 빼면 중간 판이 commit 뒤 상태로 새로 놓여 걷기(interim-release.ts)가 "바뀐 뒤"를 보지 못하고, 캔버스가 그 개체 없는
 * 판에 머물며 덧그리기만 남는다(과제 15 브라우저 확인).
 */
export function shouldRehide(session: TextSession | null, present: DocState | undefined, id: ObjectId): boolean {
  return session !== null && session.status.kind !== "waiting" && present !== undefined && Object.hasOwn(present.objects, id);
}

/** 쓰기를 끝낸다(Esc·바깥 누르기·도구 바뀜·[다시 시도]). 기다리는 중이면 아무것도 */
export function finishText(host: Host): void {
  const text = host.text;
  const s = text?.session.get() ?? null;
  if (text === undefined || s === null || s.status.kind === "waiting") return;
  const before = host.store.getState().doc?.history.present;
  const { page, id } = s.draft;
  // 이 끝내기의 세션이 그대로인가(같은 초안 — 기다리는 동안 입력 칸은 읽기 전용이다). 버려졌으면(문서 바뀜) 늦은 결과는 조용히 버린다(검토 M2)
  const mine = () => text.session.get()?.draft === s.draft;
  const done = () => {
    if (!mine()) return;
    text.session.end();
    // 바뀐 것이 없으면(글 그대로·빈 새 상자) 고치던 개체를 뺀 중간 판을 바로 걷는다 — commit 했으면 목표 판이 준비될 때 걷힌다
    if (id !== null && host.store.getState().doc?.history.present === before) host.interim.set(page, null);
  };
  text.session.setStatus({ kind: "waiting" });
  text.flow.finish(liveDraft(host, s.draft)).then(done, (e: unknown) => {
    if (!mine()) return;
    if (e instanceof TextFlowError && e.reason === "font") return text.session.setStatus({ kind: "failed", text: TEXT_FONT_FAILED_TEXT });
    host.report(e instanceof TextFlowError && e.reason === "rejected" ? (host.objects.blockReason() ?? TEXT_REJECTED_TEXT) : TEXT_REJECTED_TEXT);
    done();
  });
}

/** [쓰기 그만두기] 단추(검토 M1 — 받기 실패 상태에서 빠져나가는 길) */
export const TEXT_DISCARD_BUTTON = "쓰기 그만두기";
/** 그만두면 무엇을 잃는지(새 상자: 쓴 글이 사라짐, 고치던 상자: 고치기 전 글로) */
export function discardNoteText(editing: boolean): string {
  return editing ? "그만두면(Esc) 고친 글은 버리고 고치기 전 글로 돌아갑니다" : "그만두면(Esc) 쓴 글은 넣지 않고 사라집니다";
}

/**
 * 입력 칸의 Esc(조합 중이 아닐 때): 쓰는 중이면 끝내기, 받기 실패 상태면 쓰기 그만두기(글을 버림 — 실패 문구 옆에 그 뜻을 적는다),
 * 끝내기를 기다리는 중이면 아무것도(검토 M1)
 */
export function escapeAction(status: TextSession["status"]): "finish" | "discard" | "none" {
  return status.kind === "editing" ? "finish" : status.kind === "failed" ? "discard" : "none";
}

/** 입력 칸 밖 누르기·포커스 이탈이 끝내기를 시작하나. 받기 실패 상태에서는 다시 받지 않는다(다시 시도·그만두기는 사용자가 고른다 — 검토 M1) */
export function outsidePressFinishes(status: TextSession["status"]): boolean {
  return status.kind === "editing";
}

/** 쓰던 것을 버린다(문서가 바뀜·받기 실패 뒤 쓰기 그만두기) */
export function abandonText(host: Host): void {
  const s = host.text?.session.get() ?? null;
  if (s === null) return;
  host.text!.session.end();
  if (s.draft.id !== null) host.interim.set(s.draft.page, null);
}
