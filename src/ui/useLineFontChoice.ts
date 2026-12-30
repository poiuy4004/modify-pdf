// 입력 칸 아래 글꼴 고르기의 상태와 동작(4단계 C 과제 11 — 계획 D19·D22, 스펙 5.2). 보일 것은 line-font-view.ts 가 정한다.
//  - 미리 판정이 glyph-missing + needs 가 되면(조각 열쇠가 바뀔 때마다 한 번) 흐름의 start(① 세션 기억 ② 보유 글꼴 후보 판정 ③ ask).
//  - 동작 하나 = 고르기 한 번: 앞 동작을 끊고(AbortController) 새로 시작, 진행 바닥(floor — 되돌아가지 않게)을 0 으로. 상태는 지금 동작의 것만
//    받는다(끊은 동작의 상태는 버린다 — 단 [취소]는 같은 동작을 끊어 흐름이 내는 ask 를 받는다).
//  - chosen 상태가 오면(흐름의 어느 길이든 — [다시 시도]가 다시 돈 길도) 초안에 font 를 담는다 → 미리 판정이 그 글꼴로 다시 돈다(판정 자리
//    스피너 — 앞 판정은 흐리게). 포커스가 고르기 자리에 있었으면 입력 칸으로(Enter 로 끝낼 수 있게).
//  - [이 PC 의 글꼴에서 찾기]는 처리기 안에서 곧바로 fromLocal(사용자 활성화 — queryLocalFonts 가 첫 await 앞).
//  - [다른 글꼴로 넣기]: 대체 보유 글꼴 바이트가 없으면 먼저 받는다(FontProgress — 엔진 다시 등록이 창고에서 읽는다) → fallback(동기).
//  - 동작을 시작해 첫 상태가 오기 전(파일 읽기 등)은 busy — 단추 안 스피너(지연·유지), 단추는 곧바로 막는다(aria-disabled).
//  - 새 판정이 글꼴을 필요로 하지 않으면 걷는다(chooserShown). 칸이 닫히면(언마운트) 끊고 흐름이 붙잡은 글꼴을 놓는다(clearPending).
//  수정 1: 상태 상자의 셈은 line-font-box.ts(순수 — 시험), 묻기 상태는 흐름의 ask(needs) 하나로(거절된 [이 PC] 를 다시 보이지 않게),
//  [글꼴 바꾸기]는 키보드로 눌렀을 때만 첫 단추로 포커스를 옮긴다(마우스 누르기는 입력 칸의 포커스를 지킨다).
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { FontChoiceState, LineFontFlow } from "../app/line-font-flow.ts";
import { fallbackChoice } from "../app/line-font-owned.ts";
import { parseGlyphFontKey, type LineFontChoice } from "../core/glyph-font-key.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import { acceptState, beginBox, choicePatch, chosenOf, EMPTY_BOX, fetchToCancel, replaceBox, retryBox, type ChoiceBox, type ChoiceOrigin } from "./line-font-box.ts";
import { chooserShown, fontNeeds, needsSig } from "./line-font-view.ts";
import type { LineDraft, LineSessionStore } from "./line-session.ts";
import type { GlyphFontWiring } from "./object-host.ts";

/** 동작 하나의 문맥 */
interface Act {
  readonly signal: AbortSignal;
  readonly onState: (s: FontChoiceState) => void;
  /** 아직 지금 동작이고 끊기지 않았다 */
  readonly live: () => boolean;
}

/** 동작 시작·끊기와 상태 상자. onChosen: 지금 동작이 끊기지 않은 채 chosen 을 냈다 */
function useActs(onChosen: (c: LineFontChoice) => void) {
  const [box, setBox] = useState<ChoiceBox>(EMPTY_BOX);
  const cur = useRef<{ ac: AbortController; box: ChoiceBox } | null>(null);
  const chosen = useRef(onChosen);
  chosen.current = onChosen;
  const put = useCallback((next: ChoiceBox) => {
    if (cur.current !== null) cur.current.box = next;
    setBox(next);
  }, []);
  const begin = useCallback((origin: ChoiceOrigin = "auto"): Act => {
    cur.current?.ac.abort();
    const ac = new AbortController();
    const started = beginBox(cur.current?.box ?? EMPTY_BOX, origin);
    cur.current = { ac, box: started };
    setBox(started);
    const act = started.act;
    const onState = (s: FontChoiceState) => {
      const c = cur.current;
      if (c === null) return;
      const choice = chosenOf(c.box, act, s, ac.signal.aborted);
      put(acceptState(c.box, act, s));
      if (choice !== null) chosen.current(choice);
    };
    return { signal: ac.signal, onState, live: () => cur.current?.box.act === act && !ac.signal.aborted };
  }, [put]);
  const abort = useCallback(() => cur.current?.ac.abort(), []);
  /** 화면이 상태를 직접 바꾼다(앞 동작을 끊고 새 번호로 — 늦은 상태를 버린다). s 가 없으면 처음(idle)으로 */
  const replace = useCallback((s?: FontChoiceState) => {
    const c = cur.current;
    c?.ac.abort();
    const next = s === undefined ? { ...EMPTY_BOX, act: (c?.box.act ?? 0) + 1 } : replaceBox(c?.box ?? EMPTY_BOX, s);
    cur.current = { ac: new AbortController(), box: next };
    setBox(next);
  }, []);
  const retry = useCallback(() => {
    if (cur.current !== null) put(retryBox(cur.current.box));
  }, [put]);
  return { box, begin, abort, replace, retry };
}

export interface LineFontChoiceDeps {
  readonly fonts: GlyphFontWiring;
  /** 글꼴 담기(patch)만 쓴다 — 문단 입력 칸도 이 고르기를 쓴다(5단계 D 과제 14) */
  readonly session: Pick<LineSessionStore, "patch">;
  readonly draft: LineDraft;
  readonly inputRef: RefObject<HTMLElement | null>;
  readonly rootRef: RefObject<HTMLElement | null>;
}

export function useLineFontChoice({ fonts, session, draft, inputRef, rootRef }: LineFontChoiceDeps) {
  const toInput = useCallback(() => {
    const a = document.activeElement;
    if (a === null || a === document.body || rootRef.current?.contains(a) === true) inputRef.current?.focus({ preventScroll: true });
  }, [inputRef, rootRef]);
  const needsRef = useRef<readonly GlyphNeed[] | null>(null);
  const { box, begin, abort, replace, retry } = useActs((c) => {
    session.patch(choicePatch(c, needsRef.current ?? [])); // 고를 때의 조각도 — 그 밖의 조각에 새 글자가 들면 고르기를 다시(수정 2 I2)
    toInput();
  });
  // 누른 단추가 상태 바뀜으로 사라지면(예: 이 PC 글꼴 권한 거절 뒤 그 단추가 빠짐) 포커스가 몸으로 떨어진다 — 입력 칸으로 되돌린다
  useEffect(() => {
    const a = document.activeElement;
    if (a === null || a === document.body) inputRef.current?.focus({ preventScroll: true });
  }, [box.state, inputRef]);
  const started = useRef<string | null>(null);
  const frame = useRef(0);
  useAutoStart(fonts.flow, draft, needsRef, started, begin);
  const shown = chooserShown(draft, box.state);
  useEffect(() => {
    if (shown !== "reset") return;
    started.current = null;
    replace();
  }, [shown, replace]);
  useEffect(() => () => {
    abort();
    cancelAnimationFrame(frame.current);
    started.current = null; // 다시 붙으면(StrictMode 의 두 번 붙이기) 처음부터
    fonts.flow.clearPending(); // 칸이 닫혔다(끝내기·버림): 붙잡은 사용자 글꼴을 놓는다 — 이력이 가리키면 남는다
  }, [abort, fonts.flow]);
  const deps: ActionDeps = { fonts, session, needsRef, frame, begin, abort, replace, retry, toInput, rootRef, box };
  return {
    box, shown: shown === "show",
    onLocal: () => onLocal(deps), onFile: (f: File) => onFile(deps, f), onFallback: () => onFallback(deps),
    ...plainActions(deps),
  };
}

/** 미리 판정이 새 조각들의 glyph-missing 이 되면 한 번 start(같은 조각이면 다시 시작하지 않는다 — [글꼴 바꾸기] 뒤에도) */
function useAutoStart(flow: LineFontFlow, draft: LineDraft, needsRef: { current: readonly GlyphNeed[] | null }, started: { current: string | null }, begin: (origin?: ChoiceOrigin) => Act): void {
  const needs = fontNeeds(draft);
  const sig = needs === null ? null : needsSig(needs);
  const latest = useRef(needs);
  latest.current = needs;
  const page = draft.page;
  useEffect(() => {
    const now = latest.current; // sig 가 같으면 같은 고르기다(글자만 늘어난 판정에 다시 시작하지 않는다)
    if (now === null || sig === null || sig === started.current) return;
    started.current = sig;
    needsRef.current = now;
    const act = begin();
    void flow.start(page, now, act.onState, act.signal);
  }, [sig, page, flow, begin, needsRef, started]);
}

interface ActionDeps {
  readonly fonts: GlyphFontWiring;
  readonly session: Pick<LineSessionStore, "patch">;
  readonly needsRef: { readonly current: readonly GlyphNeed[] | null };
  readonly frame: { current: number };
  readonly begin: (origin?: ChoiceOrigin) => Act;
  readonly abort: () => void;
  readonly replace: (s?: FontChoiceState) => void;
  readonly retry: () => void;
  readonly toInput: () => void;
  readonly rootRef: RefObject<HTMLElement | null>;
  readonly box: ChoiceBox;
}

/** [이 PC 의 글꼴에서 찾기] — 처리기 안에서 곧바로(첫 await 앞에서 queryLocalFonts) */
function onLocal({ fonts, needsRef, begin }: ActionDeps): void {
  const needs = needsRef.current;
  if (needs === null) return;
  const act = begin("local");
  void fonts.flow.fromLocal(needs, act.onState, act.signal);
}

function onFile({ fonts, needsRef, begin }: ActionDeps, file: File): void {
  const needs = needsRef.current;
  if (needs === null) return;
  const act = begin("file");
  void fonts.flow.fromFile(file, needs, act.onState, act.signal);
}

/** [다른 글꼴로 넣기]: 대체 보유 글꼴 바이트를 받은 뒤(받기 진행은 FontProgress — 실패면 그 자리의 [다시 시도]가 이것을 다시 부른다) */
function onFallback(d: ActionDeps): void {
  const { fonts, needsRef, begin } = d;
  const needs = needsRef.current;
  const k = needs === null ? null : parseGlyphFontKey(fallbackChoice(needs).key);
  if (needs === null || k?.kind !== "owned") return;
  const act = begin("fallback");
  // 등록소 상한을 미리 센다(5단계 A 과제 8 — D24): 넘으면 failed, [다시 시도]는 묻기로
  const done = () => void (act.live() && act.onState(fonts.flow.admit(fonts.flow.fallback(needs), () => act.live() && act.onState(fonts.flow.ask(needs)))));
  if (fonts.owned.bytes(k.font) !== null) return done();
  act.onState({ step: "loading-owned", key: k.font });
  void fonts.owned.ensure(k.font).then((ok) => {
    if (ok) return done();
    if (act.live() && fonts.owned.state(k.font).status !== "failed") act.onState(fonts.flow.ask(needs)); // 취소면 ask — 실패면 받기 자리의 [다시 시도]
  });
}

/** [취소]·[글꼴 바꾸기]·[다시 시도]·목록 고르기·자리 안 Esc */
function plainActions({ fonts, session, needsRef, frame, abort, replace, retry, toInput, rootRef, box }: ActionDeps) {
  const s = box.state;
  const onCancel = () => {
    const fetching = fetchToCancel(s); // 판정 일의 보유 글꼴 받기도 끊는다(따로 붙던 FontProgress 의 [취소]와 같게 — 과제 13 수정 1)
    abort(); // 흐름이 ask 를 낸다(지금 동작의 상태로 받는다)
    if (fetching !== null) fonts.owned.cancel(fetching);
    toInput();
  };
  /** byKeyboard: 키보드로 눌렀다(그때만 첫 단추로 포커스를 옮긴다 — 마우스 누르기는 입력 칸의 포커스를 지킨다) */
  const onChange = (byKeyboard: boolean) => {
    const needs = needsRef.current;
    if (needs === null) return;
    session.patch({ ...choicePatch(undefined, []), stale: true }); // 앞 판정(그 글꼴로 통과)은 흐리게 — 다시 판정 전에 "새 글자 없음"으로 읽혀 걷히지 않게
    replace(fonts.flow.ask(needs));
    if (!byKeyboard) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true }));
  };
  const onRetry = () => {
    if (s.step !== "failed") return;
    retry();
    s.retry();
    toInput();
  };
  const onPick = (value: number) => {
    if (s.step === "pick-face") s.pick(value);
    else if (s.step === "pick-local" && s.faces[value] !== undefined) s.pick(s.faces[value]);
    toInput();
  };
  const onEscape = () => (s.step === "pick-local" || s.step === "pick-face" ? onCancel() : toInput());
  return { onCancel, onChange, onRetry, onPick, onEscape };
}
