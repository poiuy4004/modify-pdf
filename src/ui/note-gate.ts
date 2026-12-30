// 메모 창이 열린 동안의 머리 단추·편집 동작(3단계 과제 16 브라우저 확인 — 조정자 판정). 텍스트 상자 쓰기 문(writing-gate.ts)을 그대로 쓴다:
// 「쓰는 중」을 텍스트 상자 세션 또는 메모 창으로 넓힌다(writingSession).
//  - 메모 창은 바깥 누르기(useNoteOutside — pointerdown 가로채기 단계)에서 바로 commit 하고 닫힌다. 문은 그 누르기가 쓰는 중에 시작됐음을
//    기억하므로(armed) [실행 취소]·[다시 실행](막는 단추)의 click 은 먹고 — 방금 저장한 메모를 곧바로 되돌리지 않는다 — 그 밖의 머리
//    단추는 commit 뒤 그대로 돈다("메모를 먼저 저장한 뒤 실행").
//  - 실행 취소·다시 실행(단축키·알림 단추)은 메모 창이 열린 동안 하지 않는다(이름표 이유 NOTE_HISTORY_REASON). 내려받기·파일 열기는
//    메모를 닫아(commit) 저장한 뒤 한다(gateActions).
// 4단계 A 과제 13: 줄을 고치는 중(줄 초안)도 쓰는 중이다(스펙 5.2 "3단계의 쓰는 중 문을 그대로") — 초안 상태를 문의 세 갈래로 옮긴다.
import { LINE_TEXT } from "../app/line-text.ts";
import type { EditActions } from "./edit-actions.ts";
import { finishBlocked } from "./line-finish.ts";
import type { LineDraft, LineDraftStatus, LineSessionStore } from "./line-session.ts";
import type { NoteSessionStore } from "./note-session.ts";
import type { ParagraphSessionStore } from "./paragraph-session.ts";
import type { TextSessionStore } from "./text-session.ts";
import { afterWriting, type GateSession } from "./writing-gate.ts";

/** 텍스트 상자 받기 실패로 미뤄 둔 내려받기·파일 열기를 버렸을 때(과제 15 재검토 새 지적 1 — 화면 띠·낭독 한 번) */
export const DROPPED_DOWNLOAD_TEXT = "텍스트 상자를 끝내지 못해 내려받지 않았습니다 — [다시 시도] 하거나 [쓰기 그만두기] 뒤 다시 내려받으세요";
export const DROPPED_OPEN_TEXT = "텍스트 상자를 끝내지 못해 파일을 열지 않았습니다 — [다시 시도] 하거나 [쓰기 그만두기] 뒤 다시 여세요";

/** 메모 창이 열린 동안 [실행 취소]·[다시 실행]이 막힌 이유(도구 모음 이름표) */
export const NOTE_HISTORY_REASON = "메모를 쓰는 중입니다";

const gateState = (kind: string) => Object.freeze({ status: Object.freeze({ kind }) });
const NOTE_OPEN = gateState("editing");
const PARAGRAPH_HELD = gateState("held");

/**
 * 줄 초안의 상태 → 문의 세 갈래(writing-gate.ts 가 kind 로 가른다): 쓰는 중(editing — 바깥 누르기가 먼저 끝내기를 태운다) /
 * 기다림(waiting — 칸 밖의 키를 먹는다) / 실패(failed — 누름만 먹고 다시 누르지 않는다)
 */
const LINE_GATE: Readonly<Record<LineDraftStatus, ReturnType<typeof gateState>>> = Object.freeze({
  editing: NOTE_OPEN,
  judging: NOTE_OPEN,
  settling: gateState("waiting"),
  refused: gateState("failed"),
  failed: gateState("failed"),
});

/**
 * 줄 초안 → 문의 상태. 끝낼 수 없는 거절(미리 판정이 거절했고 글을 그 뒤로 고치지 않았다 — finishBlocked)은 상태가 editing 이어도
 * failed: 누름은 먹기만 하고 미루지 않는다(과제 13 수정 1 I1 — 미뤄 두면 Esc 뒤에 뜻밖에 돈다). 끝내는 중은 그대로 기다림
 */
export function lineGateState(d: LineDraft): ReturnType<typeof gateState> {
  return d.status !== "settling" && finishBlocked(d) ? LINE_GATE.failed : LINE_GATE[d.status];
}

/** 쓰는 중 문 + 지금(또는 마지막으로) 쓰는 중이던 것이 줄인가(버림 문구를 고른다) */
export interface WritingGate extends GateSession {
  /** 마지막으로 본 쓰는 중이 줄 초안이었으면 "line", 텍스트 상자·메모면 "other", 아직 없으면 null */
  source(): "line" | "other" | null;
}

/**
 * 텍스트 상자 세션 또는 메모 창 또는 줄 초안 또는 문단 편집 — 하나라도 열려 있으면 쓰는 중(차례: 텍스트 → 메모 → 줄 → 문단).
 * 문단(5단계 D 과제 14 고침 2·3회차)은 끝내기가 조각의 문단 칸에만 있어 바깥에서 끝낼 수 없고 오래 열려 있다 — held 갈래: 보기 누르기는 지나가고
 * 바꾸는 단추(PARAGRAPH_BLOCK_ATTR)만 먹고 까닭을 알린다. 실행 취소는 막고, 내려받기·열기는 하지 않고 줄·문단 문구로 알린다
 */
export function writingSession(
  text: TextSessionStore | undefined, notes: NoteSessionStore | undefined, lines?: LineSessionStore, paragraphs?: ParagraphSessionStore,
): WritingGate {
  let source: "line" | "other" | null = null;
  // 문단이 아닌 마지막 쓰는 중(5단계 D 최종 검토 I1). held 를 돌려줄 때는 바꾸지 않는다 — 텍스트 상자·줄이 끝나 held 로 넘어갈 때 endedOk 가
  // 방금 끝난 그것을 보게 한다(source 는 held 에서 "line" 이 되어 텍스트 상자의 끝을 줄의 끝처럼 읽는다)
  let writer: "line" | "other" | null = null;
  const get = () => {
    const other = text?.get() ?? (notes?.get() == null ? null : NOTE_OPEN);
    if (other !== null) {
      source = writer = "other";
      return other;
    }
    const d = lines?.get() ?? null;
    if (d === null && paragraphs?.getState() == null) return null;
    source = "line"; // 버림 문구는 held 에서도 줄·문단 문구
    if (d === null) return PARAGRAPH_HELD;
    writer = "line";
    return lineGateState(d);
  };
  return {
    get,
    source: () => source,
    // 줄 초안은 끝내기로 닫혔을 때만(Esc·[원래대로]·문서 바뀜은 버림). 텍스트 상자·메모는 기존대로 늘 그렇다
    endedOk: () => writer !== "line" || lines?.ended() === "done",
    subscribe(l) {
      const a = text?.subscribe(l), b = notes?.subscribe(l), c = lines?.subscribe(l), d = paragraphs?.subscribe(l);
      return () => {
        a?.();
        b?.();
        c?.();
        d?.();
      };
    },
  };
}

/** 버림 문구 고르기: 미뤄 둔 동작 → 문구 */
export type DroppedText = (what: "download" | "open") => string;

const BOX_DROPPED: DroppedText = (what) => (what === "download" ? DROPPED_DOWNLOAD_TEXT : DROPPED_OPEN_TEXT);

/** 버림 문구: 쓰는 중이던 것이 줄이면 줄 문구(LINE_TEXT — 줄에는 [쓰기 그만두기]가 없다), 아니면 텍스트 상자 문구(과제 13 수정 1) */
export function lineAwareDropped(gate: WritingGate): DroppedText {
  return (what) => (gate.source() !== "line" ? BOX_DROPPED(what) : what === "download" ? LINE_TEXT.droppedDownload : LINE_TEXT.droppedOpen);
}

/**
 * 쓰는 중이면 실행 취소·다시 실행은 하지 않고(blocked — 막힌 까닭을 한 번 알린다: 단축키는 단추와 달리 이름표가 없다, 검토 Minor 9),
 * 내려받기·파일 열기는 끝낸(finish — 메모는 닫아 commit) 뒤에 한다. 텍스트 상자 받기 실패로 하지 못하면 report 로 까닭을 알린다
 */
export function gateActions(
  actions: EditActions, session: GateSession, finish: () => void, blocked: () => void = () => {}, report: (text: string) => void = () => {},
  dropped: DroppedText = BOX_DROPPED,
): EditActions {
  const free = () => session.get() === null || (blocked(), false);
  // 문구는 버리는 때에 고른다(쓰는 중이던 것이 무엇이었는가)
  const after = (run: () => void, what: "download" | "open") => afterWriting(session, finish, run, () => report(dropped(what)));
  return {
    ...actions,
    undo: () => void (free() && actions.undo()),
    redo: () => void (free() && actions.redo()),
    download: () => after(actions.download, "download"),
    openFiles: (files) => after(() => actions.openFiles(files), "open"),
  };
}
