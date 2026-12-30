// 서명 창의 「글자로」 탭(3단계 과제 17): 이름 입력 칸(aria-label "서명할 이름") + 나눔펜글씨 미리보기(480×180 자리).
//  - 글은 텍스트 상자와 같은 걷기(제어·방향 문자) + 한 줄(줄바꿈은 공백) + 60자 상한(cleanSignatureText — 덧붙임 A14). 넘으면 알리고,
//    다음 고침이 상한 안이면 알림을 걷는다(과제 17 수정 1회차, 검토 Minor 4).
//  - 나눔펜글씨에 없는 글자·어느 글꼴에도 없는 글자는 텍스트 상자와 같은 문구로 알린다(useSignatureNotes — 검토 Minor 5).
//  - 미리보기 자리(네 상태): 글꼴을 받는 중 = 진행률 바 + [취소](FontProgress — 받은 바이트/전체, 사용자가 연 창이 시작했고 총량을 안다),
//    실패 = 오류 + [다시 시도](FontProgress), 받기를 취소함 = 문구 + [다시 받기], 글이 없음 = 빈 안내, 그 밖 = 등록한 글꼴(FontFace)로 그린 글.
//    미리보기는 자리 너비를 넘으면 글자를 줄여 한 줄로 보인다(넣을 때는 엔진이 잰 값을 쓴다 — signature-place.ts).
//  - Enter(한글 조합 중이 아닐 때)는 [넣기]. 조합 중 Esc 는 창을 닫지 않는다(useDialogFocus).
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { FontStore } from "../app/font-store.ts";
import { cleanSignatureText, isBlankText } from "../core/text-input.ts";
import { FontProgress } from "./FontProgress.tsx";
import { SIGNATURE_CLIPPED_TEXT, fallbackNoteText, missingNoteText } from "./text-notes.ts";
import type { SignatureNotes } from "./useSignatureNotes.ts";
import { SIGNATURE_FONT_CANCELLED_TEXT, SIGNATURE_NAME_LABEL, fontToWatch, type InsertInput } from "./signature-logic.ts";
import { fontStack } from "./text-css.ts";

export const SIGNATURE_TEXT_EMPTY_HINT = "이름을 쓰면 여기에 서명이 보입니다";
/** 미리보기 글자 크기(CSS px) — 32pt */
const PREVIEW_PX = 32 * (96 / 72);

interface Props {
  readonly text: string;
  readonly onText: (text: string) => void;
  readonly fonts: FontStore;
  readonly status: InsertInput["fonts"];
  readonly notes: SignatureNotes;
  readonly onSubmit: () => void;
}

export function SignatureText({ text, onText, fonts, status, notes, onSubmit }: Props) {
  const [clipped, setClipped] = useState(false);
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    onSubmit();
  };
  return (
    <div className="signature-text">
      <label className="signature-text__label">
        {SIGNATURE_NAME_LABEL}
        <input type="text" className="signature-text__input" aria-label={SIGNATURE_NAME_LABEL} value={text} autoComplete="off" spellCheck={false}
          onChange={(e) => {
            const r = cleanSignatureText(e.currentTarget.value);
            setClipped(r.clipped);
            onText(r.text);
          }} onKeyDown={onKeyDown} />
      </label>
      {clipped && <p className="signature-dialog__hint" role="status">{SIGNATURE_CLIPPED_TEXT}</p>}
      {notes.missing > 0 && <p className="signature-dialog__hint">{missingNoteText(notes.missing)}</p>}
      {notes.fallback > 0 && <p className="signature-dialog__hint">{fallbackNoteText(notes.fallback)}</p>}
      <TextPreview text={text} fonts={fonts} status={status} />
    </div>
  );
}

/** 미리보기 자리: 글꼴 받기 진행·오류·취소, 빈 글, 글 */
function TextPreview({ text, fonts, status }: Pick<Props, "text" | "fonts" | "status">) {
  const watch = fontToWatch(status);
  const busy = status.pen === "loading" || status.fallback === "loading";
  if (watch !== null && fonts.state(watch).status === "idle") {
    return (
      <div className="signature-preview signature-preview--note">
        <p>{SIGNATURE_FONT_CANCELLED_TEXT}</p>
        <button type="button" className="btn" onClick={() => void fonts.ensure(watch)}>다시 받기</button>
      </div>
    );
  }
  if (watch !== null) {
    return (
      <div className="signature-preview signature-preview--note" aria-busy={busy || undefined}>
        <FontProgress fonts={fonts} fontKey={watch} />
      </div>
    );
  }
  if (isBlankText(text)) return <div className="signature-preview signature-preview--note"><p className="signature-dialog__hint">{SIGNATURE_TEXT_EMPTY_HINT}</p></div>;
  return <FittedText text={text} />;
}

/** 자리 너비에 맞춰 줄인 한 줄 글(나눔펜글씨) */
function FittedText({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const [scale, setScale] = useState(1);
  const shown = useRef(1);
  useLayoutEffect(() => {
    const fit = () => {
      const b = box.current, l = line.current;
      if (b === null || l === null || l.scrollWidth === 0) return;
      const natural = l.scrollWidth / shown.current; // 지금 배율을 걷은 원래 너비
      const room = b.clientWidth - 16;
      shown.current = natural > room ? room / natural : 1;
      setScale(shown.current);
    };
    fit();
    // 등록한 글꼴이 늦게 풀리면 글 너비가 바뀐다 — 다시 맞춘다
    document.fonts?.addEventListener("loadingdone", fit);
    return () => document.fonts?.removeEventListener("loadingdone", fit);
  }, [text]);
  return (
    <div ref={box} className="signature-preview" aria-hidden="true">
      <span ref={line} className="signature-preview__text" style={{ fontFamily: fontStack("pen-400"), fontSize: PREVIEW_PX * scale }}>{text}</span>
    </div>
  );
}
