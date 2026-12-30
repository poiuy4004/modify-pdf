// 문단 입력란의 입력 처리(5단계 D — 계획 D22). 한글 조합은 줄 입력 칸과 같은 세 겹: compositionstart~end 사이의 ref(composing) + isComposing + keyCode 229.
// 조합 중에는 판정을 미룬다(paused) — 조합이 끝나면 한 번 판정한다. 조합 중에도 글은 저장소에 넣는다(입력란이 저장소의 글을 보여 준다 — 멈추는 것은 판정뿐).
// 붙여 넣은 줄바꿈·탭은 공백(정리는 판정·끝내기 앞에서 흐름이 한다). 바꿀 때 입력란의 값을 먼저 같은 길이로 고쳐 캐럿을 지킨다.
// 키: 조합 중이 아닌 Enter = 끝내기, Escape = 취소 — 줄 층(Esc = 층 닫기)으로 새지 않게 막는다. 문단 조각에만 든다.
import { useLayoutEffect, useRef, useState, type ChangeEvent, type RefObject, type CompositionEvent, type KeyboardEvent } from "react";
import { paragraphKey, pasteText } from "./paragraph-editor-keys.ts";
import type { ParagraphSessionStore } from "./paragraph-session.ts";

type Area = HTMLTextAreaElement;
export interface ParagraphInput {
  readonly paused: boolean;
  readonly props: {
    readonly onChange: (e: ChangeEvent<Area>) => void;
    readonly onKeyDown: (e: KeyboardEvent<Area>) => void;
    readonly onCompositionStart: () => void;
    readonly onCompositionEnd: (e: CompositionEvent<Area>) => void;
  };
}

/** 줄바꿈·탭을 공백으로 바꾼 값(입력란도 그 값으로 — \r\n 은 입력란 값에서 이미 \n 하나라 길이가 같다) */
function spaced(el: Area, composing: boolean): string {
  const v = pasteText(el.value);
  if (v === el.value || composing) return v;
  const at = el.selectionStart;
  el.value = v;
  el.setSelectionRange(at, at);
  return v;
}

export function useParagraphInput(store: ParagraphSessionStore, act: (k: "finish" | "cancel") => void, touched: () => void): ParagraphInput {
  const composing = useRef(false);
  const [paused, setPaused] = useState(false);
  const write = (el: Area): void => { touched(); store.update({ text: spaced(el, composing.current) }); };
  return {
    paused,
    props: {
      onChange: (e) => write(e.currentTarget),
      onCompositionStart: () => { composing.current = true; setPaused(true); },
      onCompositionEnd: (e) => { composing.current = false; setPaused(false); write(e.currentTarget); },
      onKeyDown: (e) => {
        const k = paragraphKey({ key: e.key, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode }, composing.current);
        if (k === "none") return;
        e.preventDefault();
        e.stopPropagation();
        act(k);
      },
    },
  };
}

/** 입력란 높이를 글에 맞춘다(문단 상자 높이 이상) — 글이 상자보다 길어져도 안쪽 스크롤 없이 다 보인다 */
export function useParagraphAutoHeight(ref: RefObject<HTMLTextAreaElement | null>, text: string, min: number): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(min, el.scrollHeight)}px`;
  }, [ref, text, min]);
}
