// 입력 칸(TextEditor — 3단계 과제 15)의 바깥 사건: 상자 밖 누르기·포커스 이탈로 끝내기, 고치는 동안 캔버스에서 그 개체 빼 두기,
// 글에 맞춰 높이 자라기, 쓰다 멈추면(300ms) 찍지 못할 글자 재기.
//  - 한글 조합 중(compositionstart~end)에는 바깥 누르기로 끝내지 않는다(문서 영역 누르기는 삼킨다 — 조합이 끝난 뒤 다시 누른다).
//  - 문서 영역의 바깥 누르기는 끝내기만 하고 삼킨다(가로채기 단계 — 도구 틀·선택 조작이 새 상자를 만들거나 고름을 바꾸지 않게).
//    속성 패널 안 누르기·포커스 옮김은 끝내지 않는다(쓰는 동안 글꼴·크기를 바꾼다). 그 밖(도구 모음 등)의 누르기는 끝내고 그대로 둔다.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { TextDraft } from "../app/text-flow.ts";
import type { ObjectHost } from "./object-host.ts";
import { finishText, hideWhileEditing, outsidePressFinishes, shouldRehide } from "./text-editing.ts";

const PROPS = ".editor__props";
const PANE = "[data-doc-pane]";

/** 바깥 누르기·포커스 이탈. composing 은 조합 중인가(ref) */
export function useOutsideFinish(host: ObjectHost, rootRef: RefObject<HTMLElement | null>, composing: RefObject<boolean>): void {
  useEffect(() => {
    const inside = (t: EventTarget | null) => t instanceof Node && rootRef.current?.contains(t) === true;
    const inPanel = (t: EventTarget | null) => t instanceof Element && t.closest(PROPS) !== null;
    // 받기 실패 상태에서는 바깥 누르기·포커스 이탈로 다시 받지 않는다([다시 시도]·[쓰기 그만두기]·Esc 로 고른다 — 검토 M1)
    const pressFinishes = () => {
      const s = host.text?.session.get() ?? null;
      return s !== null && outsidePressFinishes(s.status);
    };
    const down = (e: PointerEvent) => {
      if (inside(e.target) || inPanel(e.target)) return;
      const inPane = e.target instanceof Element && e.target.closest(PANE) !== null;
      if (inPane) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (!composing.current && pressFinishes()) finishText(host);
    };
    const focusout = (e: FocusEvent) => {
      const to = e.relatedTarget;
      if (!inside(e.target) || to === null || inside(to) || inPanel(to) || !pressFinishes()) return;
      finishText(host);
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("focusout", focusout, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("focusout", focusout, true);
    };
  }, [host, rootRef, composing]);
}

/** 고치는 개체를 캔버스에서 빼 둔다 — 쓰는 동안 패널이 상태를 바꾸면 그 상태로 다시(끝내는 중의 commit 은 빼지 않는다 — shouldRehide) */
export function useHideEdited(host: ObjectHost, draft: TextDraft): void {
  const { page, id } = draft;
  useEffect(() => {
    if (id === null) return;
    let last = host.store.getState().doc?.history.present;
    return host.store.subscribe(() => {
      const now = host.store.getState().doc?.history.present;
      if (now === last) return;
      last = now;
      if (shouldRehide(host.text?.session.get() ?? null, now, id)) hideWhileEditing(host, page, id);
    });
  }, [host, page, id]);
}

/** 글·서식이 바뀌거나 글꼴 등록이 끝나면 높이를 글에 맞춘다(스크롤 막대 없이 아래로 자란다) */
export function useAutoHeight(ref: RefObject<HTMLTextAreaElement | null>, deps: readonly unknown[], maxWidth = Infinity): void {
  const [fontsDone, setFontsDone] = useState(0);
  useEffect(() => {
    if (typeof document === "undefined" || document.fonts === undefined) return;
    const bump = () => setFontsDone((n) => n + 1);
    document.fonts.addEventListener("loadingdone", bump);
    return () => document.fonts.removeEventListener("loadingdone", bump);
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    // 한 줄 칸(글자 서명 — wrap off)은 너비도 글에 맞춰 오른쪽으로 자란다(상자 너비 아래로는 줄지 않는다 — 과제 17 수정 2회차).
    // 쪽 경계(maxWidth)에서 멈추고 그 뒤로는 칸 안에서 가로로 넘긴다 — 쪽 밖으로 자라지 않는다(수정 3회차 — 재검토 I3)
    if (el.wrap === "off") {
      el.style.width = "0px";
      const box = el.parentElement?.clientWidth ?? 0;
      el.style.width = `${Math.max(box, Math.min(maxWidth, el.scrollWidth))}px`;
    }
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [ref, fontsDone, maxWidth, ...deps]);
}

/** 쓰다 300ms 멈추면 찍지 못할 글자·대체 글꼴로 찍을 글자 수를 잰다 */
export function useMissingNotes(host: ObjectHost, draft: TextDraft): { missing: number; fallback: number } {
  const [notes, setNotes] = useState({ missing: 0, fallback: 0 });
  const seq = useRef(0);
  const latest = useRef(draft);
  useLayoutEffect(() => {
    latest.current = draft;
  });
  // 잴 값이 바뀔 때만(새 상자의 초안은 그릴 때마다 새 객체다)
  const b = draft.base;
  const key = [draft.text, b.font, b.size, b.lineHeight, b.frame.w].join("\u0000");
  useEffect(() => {
    const flow = host.text?.flow;
    if (flow === undefined) return;
    const n = ++seq.current;
    const timer = setTimeout(() => {
      flow.measure(latest.current).then((m) => {
        const missing = m?.missingChars ?? 0, fallback = m?.fallbackChars ?? 0;
        if (n === seq.current) setNotes((old) => (old.missing === missing && old.fallback === fallback ? old : { missing, fallback }));
      }, () => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [host, key]);
  return notes;
}

/** 열리면 칸에 포커스를 두고 캐럿을 글 끝에(쪽을 스크롤하지 않는다 — TextEditor 에서 옮김. 줄 입력 칸(input)도 쓴다 — 4단계 A 과제 13) */
export function useFocusAtEnd(ref: RefObject<HTMLTextAreaElement | HTMLInputElement | null>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [ref]);
}
