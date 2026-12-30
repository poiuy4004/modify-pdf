// 글자 서명의 글자 알림(과제 17 수정 1회차, 검토 Minor 5): 이름을 쓰다 300ms 멈추면 넣을 때와 같은 초안(signatureTextDraft — pen-400 32pt)을
// 엔진으로 재어, 나눔펜글씨에 없는 글자 수(대체 글꼴로 찍힘)와 어느 글꼴에도 없는 글자 수(네모로 찍힘)를 돌려준다. 문구는 텍스트 상자와
// 같다(text-notes.ts — 과제 15). 두 글꼴을 다 받기 전에는 재지 않는다(받기는 창이 시작한다).
// 재기 실패는 조용히 넘긴다(알림은 보탬 — 넣을 때 다시 재고 실패를 알린다). 늦게 온 결과는 버린다.
import { useEffect, useRef, useState } from "react";
import type { AppStore } from "../app/app-store.ts";
import { signatureTextDraft } from "../app/signature-place.ts";
import type { TextFlow } from "../app/text-flow.ts";
import { docPageGeometry } from "../app/object-edit.ts";
import { currentPageId } from "./object-scope.ts";

export interface SignatureNotes { readonly missing: number; readonly fallback: number }
const NONE: SignatureNotes = { missing: 0, fallback: 0 };
const PAUSE_MS = 300;

export function useSignatureNotes(store: Pick<AppStore, "getState">, flow: TextFlow | null, text: string, fontsReady: boolean): SignatureNotes {
  const [notes, setNotes] = useState<SignatureNotes>(NONE);
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    const page = currentPageId(store.getState());
    if (flow === null || !fontsReady || page === null || text.trim() === "") {
      setNotes(NONE);
      return;
    }
    const timer = setTimeout(() => {
      const userUnit = docPageGeometry(store.getState(), page)?.userUnit ?? 1;
      flow.measure(signatureTextDraft(page, text, userUnit)).then((m) => {
        if (n !== seq.current) return;
        const missing = m?.missingChars ?? 0, fallback = m?.fallbackChars ?? 0;
        setNotes((old) => (old.missing === missing && old.fallback === fallback ? old : { missing, fallback }));
      }, () => {});
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [store, flow, text, fontsReady]);
  return notes;
}
