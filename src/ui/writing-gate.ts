// 텍스트 상자를 쓰는 중의 머리 단추·키(3단계 과제 15 수정 1회차 I1). 입력 칸 밖을 누르면 끝내기(비동기 — 글꼴·높이를 재고 commit)가
// 시작되는데, 그 누르기의 click 이 바로 동작하면 순서가 뒤집힌다: [실행 취소]가 앞 칸을 되돌린 뒤 쓰던 상자가 들어가 다시 실행 칸을
// 지우고, 쪽 지우기·회전·내려받기가 commit 전 상태에 돈다(쓰던 글을 잃거나 파일에 빠진다).
//  - 쓰는 중(세션이 있음)에 누른 단추(<button>)의 click 은 먹고, 끝내기가 끝나(commit) 세션이 닫히면 그 단추를 한 번 다시 누른다
//    ("먼저 끝낸 뒤 실행"). 끝내기가 실패하면(글꼴 — 글은 입력 칸에 남는다) 다시 누르지 않는다.
//  - [실행 취소]·[다시 실행](WRITING_BLOCK_ATTR)은 쓰는 중 막힘(이유 WRITING_HISTORY_REASON — 도구 모음 이름표)이라 다시 누르지 않는다.
//    입력 칸 안의 ⌘Z·⇧⌘Z 는 브라우저 글 되돌리기 그대로다(단축키 표가 입력란 안 실행 취소를 맡지 않는다).
//  - 파일 창을 여는 단추(WRITING_PASS_ATTR — 다른 파일 열기·PDF 끼워 넣기·이미지)는 그대로 둔다: 파일 창은 누르기라는 사용자 동작 안에서만
//    열리고, 고르는 동안 끝내기가 먼저 끝난다.
//  - 넣기 도구 단추도 먼저 끝낸 뒤 다시 누른다: 바로 바꾸면 늦게 온 commit(새 개체 넣기)이 도구를 선택으로 되돌려 고른 도구를 잃는다.
//    다시 누를 때는 마우스 누르기의 detail 을 살린다(pressAgain — detail 0 은 키보드로 넣기가 된다).
//  - 입력 칸·속성 패널 안 단추는 손대지 않는다(쓰는 동안 서식을 바꾼다).
//  - 받기 실패 상태(글은 입력 칸에 남고 [다시 시도]·[쓰기 그만두기]를 기다린다)에서 누른 단추는 먹기만 한다(검토 M1).
//  - 끝내기를 기다리는 동안 입력 칸 밖의 키(쪽 썸네일 Delete·Enter 등)는 먹는다(Tab·입력란 안 키는 그대로) — 기다림은 짧다.
import type { EditStatus } from "./edit-actions.ts";

/** 쓰는 중 [실행 취소]·[다시 실행]이 막힌 이유(도구 모음 이름표) */
export const WRITING_HISTORY_REASON = "텍스트 상자를 쓰는 중입니다";
/** 쓰는 중 막는 단추(다시 누르지 않는다) */
export const WRITING_BLOCK_ATTR = "data-writing-block";
/** 쓰는 중에도 그대로 두는 단추(파일 창) */
export const WRITING_PASS_ATTR = "data-writing-pass";
/**
 * 문단 편집이 열린 동안(held) 막는 단추·묶음 — 그 쪽의 줄을 바꾸는 동작(쪽 동작·줄 팁 [원래대로]·바꾸기·가리기 적용). 누르기를 먹고 까닭을 알린다
 * (5단계 D 과제 14 고침 3회차). WRITING_BLOCK_ATTR 와 따로 둔다 — 줄 칸의 「끝내고 다시 누르기」를 깨지 않는다
 */
export const PARAGRAPH_BLOCK_ATTR = "data-paragraph-block";
/** held 에서 막은 단추의 까닭(상태 알림) */
export const PARAGRAPH_HELD_TEXT = "고치던 문단을 끝내거나 취소한 뒤 다시 눌러 주세요.";

// .line-editor: 줄 입력 칸(4단계 A 과제 13) — 칸 안의 누르기·[다시 시도]·[원래대로]·키는 칸이 다룬다. .paragraph-editor: 문단 칸(5단계 D)
const SKIP = ".text-editor, .note-popover, .editor__props, .line-editor, .paragraph-editor";
const ENTRY = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";

interface Closest {
  closest(sel: string): unknown;
}
interface Pressable extends Closest {
  readonly isConnected: boolean;
  click(): void;
  dispatchEvent?(e: Event): boolean;
}

/**
 * 먹은 누르기를 다시 누른다. 마우스 누르기(detail > 0)는 detail 을 살린 click 사건으로 — button.click() 은 detail 0 이라 넣기 도구가
 * 키보드 누르기(가운데에 넣기 — 과제 12)로 읽는다. 키보드 누르기(detail 0)는 click() 그대로
 */
function pressAgain(button: Pressable, detail: number): void {
  const Mouse = (globalThis as { MouseEvent?: typeof MouseEvent }).MouseEvent;
  if (detail > 0 && Mouse !== undefined && button.dispatchEvent !== undefined) {
    button.dispatchEvent(new Mouse("click", { bubbles: true, cancelable: true, detail }));
  } else button.click();
}

export interface GateSession {
  get(): { readonly status: { readonly kind: string } } | null;
  subscribe(l: () => void): () => void;
  /**
   * 방금 끝난 세션이 끝내기로 닫혔는가(없으면 늘 그렇다고 본다 — 텍스트 상자·메모). 거짓이면(줄을 Esc·[원래대로]로 버림) 미뤄 둔
   * 단추·동작은 돌지 않는다(과제 13 수정 1 I1)
   */
  endedOk?(): boolean;
}

export interface GateEvent {
  readonly target: unknown;
  /** click 의 누른 횟수(키보드로 누르면 0) */
  readonly detail?: number;
  preventDefault(): void;
  stopPropagation(): void;
}

interface GateWindow {
  addEventListener(type: string, l: (e: Event) => void, capture: boolean): void;
  removeEventListener(type: string, l: (e: Event) => void, capture: boolean): void;
}

const asEl = (t: unknown): Closest | null => (t !== null && typeof (t as Closest).closest === "function" ? (t as Closest) : null);

/** 쓰는 중이면 실행 취소·다시 실행이 막힌 이유(reason — 메모 창이면 note-gate.ts 의 이유)를 단다(다른 이유가 이미 있으면 그대로) */
export function writingEditStatus(status: EditStatus | null, writing: boolean, reason: string = WRITING_HISTORY_REASON): EditStatus | null {
  return status === null || !writing || status.locked !== null ? status : { ...status, locked: reason };
}

/**
 * 세션이 끝내기로 끝나면 run. 실패 상태가 되거나 끝내기가 아닌 길로 끝나면(endedOk 거짓) 버리고 dropped(까닭 알리기).
 * held 로 넘어감도 끝남이다(5단계 D 최종 검토 I1): 텍스트 상자·다른 쪽 줄 초안이 문단 세션과 함께 열려 있으면 그것이 끝나도 null 이 아니라
 * held 가 된다. 끝으로 보지 않으면 미뤄 둔 누르기·내려받기가 문단이 닫힐 때까지 매달렸다가 엉뚱한 때 돌거나 말없이 사라진다.
 * held 에서 시작한 기다림(지금 경로상 생기지 않는다)은 기존대로 null·failed 만 끝으로 본다
 */
function whenEnded(session: GateSession, run: () => void, dropped: () => void = () => {}): void {
  const fromHeld = session.get()?.status.kind === "held";
  const off = session.subscribe(() => {
    const s = session.get();
    const ended = s === null || (!fromHeld && s.status.kind === "held");
    if (!ended && s.status.kind !== "failed") return;
    off();
    if (ended && session.endedOk?.() !== false) run();
    else dropped();
  });
}

/**
 * 쓰지 않으면 바로 run, 쓰는 중이면 finish(끝내기 시작) 뒤 끝나면 run — 입력란 안에서도 도는 단축키(⌘S)·고른 파일 열기용.
 * 끝내기가 받기 실패로 멈추면 run 을 버리고 dropped 로 까닭을 알린다(과제 15 재검토 새 지적 1 — 말없이 버리지 않는다). 이미 실패
 * 상태면 다시 받기를 시작하지 않고 바로 알린다(바깥 누르기와 같은 규칙 — 검토 M1)
 */
export function afterWriting(session: GateSession, finish: () => void, run: () => void, dropped: () => void = () => {}): void {
  const s = session.get();
  if (s === null) return run();
  if (s.status.kind === "failed" || s.status.kind === "held") return dropped(); // held: 문단은 바깥에서 끝낼 수 없다
  // 끝난 뒤 다시 판단한다(5단계 D 최종 검토 I1): null 이면 run, held(문단이 남음)면 held 에서 거절하는 것과 같이 dropped. whenEnded 는 null·held 를
  // 본 그 알림 안에서 이것을 부르므로 상태는 그대로다 — 기다림을 다시 걸지 않아 되풀이가 없다
  whenEnded(session, () => afterWriting(session, finish, run, dropped), dropped);
  finish();
}

/** 창에 문을 단다. held = 문단 편집 중 막은 단추의 까닭 알리기. 돌려준 함수로 뗀다 */
export function installWritingGate(win: GateWindow, session: GateSession, held: () => void = () => {}): () => void {
  let armed = false; // 이 누르기가 쓰는 중에 시작됐다
  let pending: (() => void) | null = null;
  const down = (e: GateEvent) => {
    const t = asEl(e.target);
    armed = session.get() !== null && t !== null && t.closest(SKIP) === null;
  };
  const click = (e: GateEvent) => {
    const writing = armed || session.get() !== null;
    armed = false;
    const t = asEl(e.target);
    if (!writing || t === null) return;
    // 문단 편집 중(held): 보기 누르기는 그대로, 표지 단추만 먹고 알린다(속성 패널 안이어도)
    if (session.get()?.status.kind === "held") {
      if (t.closest(`[${PARAGRAPH_BLOCK_ATTR}]`) === null) return;
      e.preventDefault();
      e.stopPropagation();
      return held();
    }
    if (t.closest(SKIP) !== null) return;
    const button = t.closest("button") as Pressable | null;
    if (button === null || button.closest(`[${WRITING_PASS_ATTR}]`) !== null) return;
    e.preventDefault();
    e.stopPropagation();
    // 막는 단추이거나 받기 실패 상태(끝내기가 멈춰 있다 — [다시 시도]·[쓰기 그만두기]를 고를 때까지)면 다시 누르지 않는다.
    // 실패 상태에서 미뤄 두면 한참 뒤 그만둘 때 뜻밖에 돈다
    if (button.closest(`[${WRITING_BLOCK_ATTR}]`) !== null || session.get()?.status.kind === "failed") return;
    const detail = e.detail ?? 0;
    const replay = () => {
      if (pending !== replay) return;
      pending = null;
      if (button.isConnected) pressAgain(button, detail);
    };
    pending = replay;
    if (session.get() === null) replay();
    else whenEnded(session, replay);
  };
  const key = (e: GateEvent & { readonly key: string }) => {
    if (session.get()?.status.kind !== "waiting" || e.key === "Tab" || ["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
    const t = asEl(e.target);
    if (t !== null && (t.closest(SKIP) !== null || t.closest(ENTRY) !== null)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  win.addEventListener("pointerdown", down as never, true);
  win.addEventListener("click", click as never, true);
  win.addEventListener("keydown", key as never, true);
  return () => {
    win.removeEventListener("pointerdown", down as never, true);
    win.removeEventListener("click", click as never, true);
    win.removeEventListener("keydown", key as never, true);
  };
}

// 창에 끌어 놓거나 붙여넣은 파일 열기(App useFileInput — 편집 화면 밖에서 듣는다)도 쓰는 중 문을 거치게 한다(과제 16 수정 1회차 I2 의 같은 꼴).
// 편집 화면(useWritingGate)이 떠 있는 동안 자기 문을 여기 걸어 둔다. 없으면 바로 연다.
let openGate: ((run: () => void) => void) | null = null;

/** 편집 화면이 "쓰는 중이면 끝낸 뒤 run"을 건다. 돌려준 함수로 뗀다 */
export function registerOpenGate(gate: (run: () => void) => void): () => void {
  openGate = gate;
  return () => void (openGate === gate && (openGate = null));
}

/** 놓기·붙여넣기로 받은 파일 열기: 쓰는 중이면 끝낸(commit) 뒤 연다 */
export function afterWritingOpen(run: () => void): void {
  if (openGate === null) run();
  else openGate(run);
}
