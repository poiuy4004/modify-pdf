// 문단 입력 칸의 도구 줄(5단계 D — 스펙 5.4): 줄 더하기·빼기, [끝내기]·[취소], 다시 연 문단이면 [원래대로]. 문단 조각에만 든다.
// 줄 더하기·빼기를 할 수 없는 까닭(다른 문단 편집의 줄·글을 고친 뒤의 빼기)은 그 자리 아래 한 줄로 알린다. 사슬 끝·두 줄 밑은 단추를 막는다(aria-disabled —
// 포커스를 지킨다). 세션 저장소는 taken·두 줄 미만을 말없이 버리므로(paragraph-session.ts) 단추가 먼저 보고 문구를 보인다(과제 13 검토 r3).
// 끝내는 중(settling)에는 모든 단추를 막는다 — 이미 이력에 들어갔을 수 있다(줄 입력 칸이 끝내는 중 Esc 를 듣지 않는 것과 같다).
import { useState, type JSX } from "react";
import { PARAGRAPH_TEXT } from "../app/paragraph-text.ts";
import type { LineInfo } from "../core/line-info.ts";
import { canGrow, growNote, growSession, type Grow } from "./paragraph-select.ts";
import type { ParagraphSession, ParagraphSessionStore } from "./paragraph-session.ts";

const GROWS: readonly (readonly [Grow, string])[] = [["add-above", PARAGRAPH_TEXT.addAbove], ["add-below", PARAGRAPH_TEXT.addBelow], ["drop-above", PARAGRAPH_TEXT.dropAbove], ["drop-below", PARAGRAPH_TEXT.dropBelow]];

interface Props {
  readonly session: ParagraphSession; readonly store: ParagraphSessionStore; readonly infos: readonly LineInfo[]; readonly settling: boolean;
  readonly onFinish: () => void; readonly onCancel: () => void; readonly onRevert: () => void; readonly onChanged: () => void;
}

export function ParagraphTools({ session, store, infos, settling, onFinish, onCancel, onRevert, onChanged }: Props): JSX.Element {
  const [note, setNote] = useState("");
  const grow = (how: Grow): void => {
    if (settling) return;
    const r = growSession(session, infos, how);
    if (r.ok) { setNote(""); onChanged(); store.update({ lines: r.lines, text: r.text }); }
    else setNote(growNote(r.reason, session.reopened));
  };
  const off = settling || undefined;
  return (
    <div className="paragraph-editor__tools">
      <div className="paragraph-editor__buttons">
        {GROWS.map(([how, label]) => (
          <button key={how} type="button" className="btn paragraph-editor__btn" aria-disabled={!canGrow(session.chain, session.lines, how) || off} onClick={() => grow(how)}>{label}</button>
        ))}
      </div>
      <div className="paragraph-editor__buttons">
        <button type="button" className="btn paragraph-editor__btn" aria-disabled={off} onClick={() => void (!settling && onFinish())}>{PARAGRAPH_TEXT.finish}</button>
        <button type="button" className="btn paragraph-editor__btn" aria-disabled={off} onClick={() => void (!settling && onCancel())}>{PARAGRAPH_TEXT.cancel}</button>
        {session.reopened ? <button type="button" className="btn paragraph-editor__btn" aria-disabled={off} onClick={() => void (!settling && onRevert())}>{PARAGRAPH_TEXT.revert}</button> : null}
      </div>
      <span className="paragraph-editor__tools-note" role="status" aria-live="polite">{note}</span>
    </div>
  );
}
