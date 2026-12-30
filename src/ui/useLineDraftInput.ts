// 줄 입력 칸(LineEditor — 4단계 A 과제 13)의 글 받기: 쓰기·붙여넣기마다 cleanLineText(제어 문자 빼기, 줄바꿈·탭은 공백 한 칸, 줄당 1,000자)를
// 거쳐 초안에 넣는다. 잘렸으면 clipped(칸 아래 한 줄). 한글 조합 중에는 거르지도 초안에 넣지도 않는다(칸에만 보인다) — 조합이 끝난
// compositionend 에서 한 번. 그래서 미리 판정(useLineJudge)도 조합이 끝난 글로만 돈다.
//  - 붙여넣기의 줄바꿈: <input type="text"> 는 값에 들어오는 줄바꿈을 지워 버린다(낱말이 붙는다) — 줄바꿈·탭이 든 붙여넣기는 직접 받아
//    공백으로 바꿔 넣는다(스펙 5.1).
//  - 글을 고치면 거절·실패 상태는 쓰는 중(editing)으로 돌아간다.
//  - 거른 글이 원래 줄 글을 거른 것과 같으면 원래 글(탭 그대로)을 넣는다 — 같은 글 되쓰기는 "그대로"(restoreOriginal — 과제 16).
import { useLayoutEffect, useRef, useState, type ChangeEvent, type ClipboardEvent } from "react";
import { cleanLineText } from "../core/text-input.ts";
import { commitPatch, pasteInsert, restoreOriginal } from "./line-input-steps.ts";
import type { LineSessionStore } from "./line-session.ts";

export interface DraftInput {
  readonly value: string;
  readonly clipped: boolean;
  /** 조합 중인가(compositionstart~end) */
  readonly composing: { readonly current: boolean };
  readonly onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  readonly onPaste: (e: ClipboardEvent<HTMLInputElement>) => void;
  readonly onCompositionStart: () => void;
  readonly onCompositionEnd: (e: { readonly currentTarget: HTMLInputElement }) => void;
}

export function useLineDraftInput(session: LineSessionStore, initial: string, inputRef: { readonly current: HTMLInputElement | null }): DraftInput {
  const [value, setValue] = useState(initial);
  const [clipped, setClipped] = useState(false);
  const composing = useRef(false);
  const caret = useRef<number | null>(null);
  const commit = (raw: string) => {
    const r = cleanLineText(raw);
    if (r.clipped) setClipped(true);
    const d = session.get();
    const text = d === null ? r.text : restoreOriginal(d.line.text, r.text);
    // 되살린 원래 글로 값을 바꾸면 브라우저가 캐럿을 끝으로 옮긴다 — 같은 길이라 지금 자리를 지킨다
    if (text !== r.text && caret.current === null) caret.current = inputRef.current?.selectionStart ?? null;
    setValue(text);
    const patch = commitPatch(d, text);
    if (patch !== null) session.patch(patch);
  };
  useLayoutEffect(() => {
    const at = caret.current, el = inputRef.current;
    if (at === null || el === null) return;
    caret.current = null;
    el.setSelectionRange(at, at);
  }, [value, inputRef]);
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (composing.current || (e.nativeEvent as InputEvent).isComposing === true) setValue(e.target.value);
    else commit(e.target.value);
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget, start = el.selectionStart ?? el.value.length;
    const put = pasteInsert(el.value, start, el.selectionEnd ?? start, e.clipboardData.getData("text/plain"), el.readOnly);
    if (put === null) return; // 줄바꿈이 없으면 브라우저 기본 붙여넣기 → onChange
    e.preventDefault();
    if (put === "blocked") return; // 끝내는 중(읽기 전용)
    caret.current = put.caret;
    commit(put.next);
  };
  return {
    value,
    clipped,
    composing,
    onChange,
    onPaste,
    onCompositionStart: () => void (composing.current = true),
    onCompositionEnd: (e) => {
      composing.current = false;
      commit(e.currentTarget.value);
    },
  };
}
