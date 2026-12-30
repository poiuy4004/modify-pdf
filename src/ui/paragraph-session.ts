// 열린 문단 편집 하나의 초안(5단계 D — 계획 D22). 첫 화면 번들에 든다(단추가 열고, 조각의 문단 입력 칸이 읽고 고친다). 한 번에 하나만 열린다.
// 줄 묶음의 지킴(마지막 문 — 과제 12 검토 m3, 과제 13 검토 m3): ① 다른 문단 편집에 든 줄(taken)이 든 lines(D40 — 끝내면 그 문단을 말없이 지운다)
// ② 두 줄이 못 되는 lines(D3·D11 — 문단 편집은 두 줄 이상)는 받지 않고 false 를 돌려준다. 사슬 안·이어짐은 줄 더하기·빼기 단추(과제 14)가 지킨다.
// 과제 14 의 단추는 이 문에 기대지 말고 먼저 taken·줄 수를 보고 문구(in-other-paragraph 등)를 보인다.
import type { PageId } from "../core/doc-state.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import { PARAGRAPH_MIN_LINES } from "../core/paragraph-limits.ts";

/** chain = 엔진 후보(줄 더하기의 한계), lines = 지금 묶은 줄(위 → 아래, chain 의 이어진 부분), text = 입력란의 글,
 *  taken = 그 쪽의 다른 문단 편집에 든 줄(더할 수 없다 — D40), reopened = 이미 있던 문단 편집을 다시 열었다 */
export interface ParagraphSession { readonly page: PageId; readonly chain: readonly number[]; readonly lines: readonly number[]; readonly text: string; readonly taken: readonly number[]; readonly reopened: boolean; readonly font?: LineFontChoice }
export interface ParagraphSessionStore {
  getState(): ParagraphSession | null;
  subscribe(listener: () => void): () => void;
  open(session: ParagraphSession): void;
  /** 받았는가(같은 값이면 받았지만 알리지 않는다). 닫혔거나, taken 의 줄이 들었거나 두 줄이 못 되는 lines 면 그 고침 전체를 버리고 false */
  update(patch: Partial<Pick<ParagraphSession, "lines" | "text" | "font">>): boolean;
  close(): void;
}

const sameLines = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((n, i) => n === b[i]);

export function createParagraphSession(): ParagraphSessionStore {
  let state: ParagraphSession | null = null;
  const listeners = new Set<() => void>();
  const set = (next: ParagraphSession | null): void => {
    if (next === state) return;
    state = next;
    for (const l of [...listeners]) l();
  };
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    open: (session) => set(session),
    update(patch) {
      if (state === null) return false;
      const next = { ...state, ...patch };
      if (next.lines.length < PARAGRAPH_MIN_LINES || next.lines.some((n) => state!.taken.includes(n))) return false;
      if (next.text !== state.text || !sameLines(next.lines, state.lines) || next.font !== state.font) set(next);
      return true;
    },
    close: () => set(null),
  };
}
