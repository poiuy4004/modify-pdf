// 텍스트 상자 입력 칸(3단계 과제 15, 스펙 4.4): 쪽 위 상자 자리의 <textarea>. 상자 각만큼 돌리고, 글꼴 `MP {이름표}`(받기 전이면
// 본고딕 보통 — text-css.ts fontStack), 크기 = 글자 크기 × 화면 배율, 줄 간격·색·정렬이 같고, 높이는 글에 맞춰 아래로 자란다(위 변 고정).
//  - Enter = 줄바꿈(기본 동작). Esc·상자 밖 누르기 = 끝내기. 한글 조합 중(isComposing·229·compositionstart~end)에는 끝내지 않는다.
//  - 끝내기를 기다리는 동안(글꼴·높이 재기) 입력 칸은 그대로 두고 읽기 전용 + 상태 알림(200ms 뒤 — 짧은 기다림은 번쩍이지 않게). 문구는
//    받는 중이면 "글꼴을 받는 중", 모두 받았으면 "글자 자리를 재는 중"(waitingText — 수정 1회차 I2).
//    글꼴을 받지 못하면 글을 둔 채 오류 "글꼴을 받지 못했습니다" + [다시 시도].
//  - 쓰다 300ms 멈추면 찍지 못할 글자 수를 재 칸 아래에 "보유 글꼴에 없는 글자 {n}자는 네모로 찍힙니다"(대체 글꼴로 찍을 글자도 한 줄 — 덧붙임 A9).
//  - 열리면 포커스를 스스로 옮긴다(도구 틀이 누르기 기본 동작을 막아도 된다). 받은 글꼴로 바뀌어 높이가 달라져도 포커스·커서·스크롤은 그대로다.
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ChangeEvent, type CompositionEvent, type KeyboardEvent } from "react";
import { MAX_TEXT_BOX_CHARS } from "../core/limits.ts";
import { cleanBoxText, cleanSignatureText } from "../core/text-input.ts";
import { pageSpaceSize, type Matrix, type Rotation } from "../core/coords.ts";
import { signatureRoom } from "../core/signature-text.ts";
import { docPageGeometry } from "../app/object-edit.ts";
import type { TextObject } from "../core/objects.ts";
import type { ObjectHost, PageItem } from "./object-host.ts";
import { abandonText, discardNoteText, escapeAction, finishText, liveDraft, TEXT_DISCARD_BUTTON, waitingText } from "./text-editing.ts";
import type { TextSession } from "./text-session.ts";
import { textBoxStyle } from "./text-css.ts";
import { getToolDefaults, subscribeToolDefaults } from "./tool-defaults.ts";
import { useDelayGate } from "./useDelayGate.ts";
import { useAutoHeight, useFocusAtEnd, useHideEdited, useMissingNotes, useOutsideFinish } from "./useTextEditorEvents.ts";
import { SIGNATURE_CLIPPED_TEXT, fallbackNoteText, missingNoteText } from "./text-notes.ts";
import "./TextEditor.css";

interface Props {
  readonly host: ObjectHost;
  readonly session: TextSession;
  readonly items: readonly PageItem[];
  readonly matrix: Matrix;
  readonly drawRotation: Rotation;
}

const noSubscribe = () => () => {};

/** 상한을 넘어 자름(검토 M5 — 상자를 연 동안 한 줄로 계속 보인다) */
export const clippedNoteText = `글은 상자 하나에 ${MAX_TEXT_BOX_CHARS.toLocaleString("ko-KR")}자까지 — 넘는 부분은 넣지 않았습니다`;

/** 보일 서식: 고치는 상자는 지금 상태의 개체(쓰는 동안 패널이 바꾼 것), 새 상자는 지금 도구 기본값 */
function shownObject(host: ObjectHost, session: TextSession, items: readonly PageItem[]): TextObject {
  const { draft } = session;
  if (draft.id === null) return liveDraft(host, draft).base;
  const now = items.find((it) => it.id === draft.id)?.obj;
  return now?.kind === "text" ? now : draft.base;
}

function Notes({ session, host, waiting, clipped }: { session: TextSession; host: ObjectHost; waiting: boolean; clipped: boolean }) {
  const draft = liveDraft(host, session.draft);
  const notes = useMissingNotes(host, draft);
  // 기다림 문구: 받는 중이면 "글꼴을 받는 중", 모두 받았으면 "글자 자리를 재는 중"(수정 1회차 I2)
  const fonts = host.text?.fonts;
  const wait = useSyncExternalStore(fonts?.subscribe ?? noSubscribe, () => (fonts === undefined ? "" : waitingText(fonts, draft.base.font)));
  const failed = session.status.kind === "failed" ? session.status.text : null;
  return (
    <div className="text-editor__notes">
      <p className="text-editor__status" role="status" aria-live="polite">{waiting ? wait : ""}</p>
      {clipped && <p className="text-editor__note" role="status">{session.draft.base.signature === true ? SIGNATURE_CLIPPED_TEXT : clippedNoteText}</p>}
      {notes.missing > 0 && <p className="text-editor__note">{missingNoteText(notes.missing)}</p>}
      {notes.fallback > 0 && <p className="text-editor__note">{fallbackNoteText(notes.fallback)}</p>}
      {failed !== null && (
        <p className="text-editor__error" role="alert">
          {failed}{" "}
          <button type="button" className="btn text-editor__retry" onClick={() => finishText(host)}>다시 시도</button>{" "}
          <button type="button" className="btn text-editor__retry" onClick={() => abandonText(host)}>{TEXT_DISCARD_BUTTON}</button>
          <span className="text-editor__discard">{discardNoteText(session.draft.id !== null)}</span>
        </p>
      )}
    </div>
  );
}

/** 글자 서명 입력 칸이 자랄 수 있는 너비(CSS px): 상자 왼쪽 변에서 상자 가로 방향으로 쪽 경계까지(signatureRoom) × 화면 배율 */
function signatureRoomPx(host: ObjectHost, session: TextSession, obj: TextObject, widthPx: number): number {
  const g = docPageGeometry(host.store.getState(), session.draft.page);
  if (g === undefined || obj.frame.w <= 0) return Infinity;
  return Math.floor(signatureRoom(obj.frame, pageSpaceSize(g)) * (widthPx / obj.frame.w));
}

export function TextEditor({ host, session, items, matrix, drawRotation }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const notesId = useId();
  useSyncExternalStore(subscribeToolDefaults, getToolDefaults); // 새 상자는 도구 기본값을 따른다
  const obj = shownObject(host, session, items);
  const waiting = session.status.kind === "waiting";
  const showWait = useDelayGate(waiting);
  const [clipped, setClipped] = useState(false);
  useOutsideFinish(host, rootRef, composing);
  useHideEdited(host, session.draft);
  const style = textBoxStyle(obj, matrix, drawRotation);
  const signature = session.draft.base.signature === true;
  useAutoHeight(areaRef, [session.draft.text, style.fontFamily, style.fontSize, style.lineHeight, style.width], signature && typeof style.width === "number" ? signatureRoomPx(host, session, obj, style.width) : Infinity);
  useFocusAtEnd(areaRef);
  useEffect(() => () => void (composing.current = false), []);
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Escape" || composing.current || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    e.stopPropagation();
    const act = escapeAction(session.status); // 받기 실패 상태의 Esc = 쓰기 그만두기(검토 M1)
    if (act === "finish") finishText(host);
    else if (act === "discard") abandonText(host);
  };
  // 쓰기·붙여넣기마다 제어·방향 문자를 지우고 탭을 공백으로, 상한을 넘으면 잘라 칸 아래에 한 줄로 알린다(검토 M4·M5)
  // 글자 서명은 서명 창과 같은 규칙으로 걷는다(한 줄 — 줄바꿈은 공백, 60자 — 과제 17 수정 2회차). 칸도 꺾지 않고 오른쪽으로 자란다
  const onChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    const r = signature ? cleanSignatureText(e.target.value) : cleanBoxText(e.target.value);
    if (r.clipped) setClipped(true);
    host.text?.session.setText(r.text);
  };
  const onComposition = (e: CompositionEvent<HTMLTextAreaElement>) => void (composing.current = e.type !== "compositionend");
  const { left, top, width, transform, transformOrigin, ...font } = style;
  return (
    <div ref={rootRef} className="text-editor" data-object-layer-skip="" style={{ left, top, width, transform, transformOrigin }} aria-busy={waiting || undefined}>
      <textarea ref={areaRef} className="text-editor__input" aria-label="텍스트 상자 입력" aria-describedby={notesId} value={session.draft.text}
        readOnly={waiting} spellCheck={false} rows={1} style={font} wrap={signature ? "off" : undefined}
        onChange={onChange} onKeyDown={onKeyDown}
        onCompositionStart={onComposition} onCompositionUpdate={onComposition} onCompositionEnd={onComposition} />
      <div id={notesId}>
        <Notes session={session} host={host} waiting={showWait} clipped={clipped} />
      </div>
    </div>
  );
}
