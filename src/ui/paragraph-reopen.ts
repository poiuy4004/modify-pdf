// 문단 편집에 든 줄을 누르면 줄 입력 칸 대신 그 문단을 다시 연다(5단계 D 과제 15 — 계획 D40). 첫 화면 번들에 든다: 줄 층(LineLayer.tsx)의
// 줄 단추와 글 두 번 누르기(useLineDoubleClick.ts)가 함께 쓴다. 조각을 받아(loadParagraphUi) 조각의 openParagraph 에 넘길 뿐이다 —
// 다시 열기의 판단(저장된 줄·글·글꼴, 가린 줄이 낀 문단의 거절(과제 12 I2·개정 2 F3), 낡은 답, 이미 열린 세션의 openBusy)은 모두 조각이 한다.
// 상태의 문단 편집으로 고른다(줄 정보의 paragraph 는 받아진 편집에만 있다 — 받아지지 않는 편집의 줄도 다시 열거나 막힘 문구를 받게).
import type { PageId } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import { paragraphEditsOn } from "../core/paragraph-edits.ts";
import type { ObjectHost } from "./object-host.ts";
import { loadParagraphUi } from "./paragraph-chunk.ts";
import { openWith } from "./paragraph-toggle-steps.ts";

export type ReopenHost = Pick<ObjectHost, "store" | "paragraphs" | "lines" | "report">;

/** 끊지 않는 신호(누름으로 연 다시 열기는 끊을 컴포넌트가 없다 — 세션을 여는 것은 조각이 답이 온 뒤 다시 본다) */
const LIVE = new AbortController().signal;

/**
 * 그 쪽의 문단 편집에 든 줄이면 다시 열기를 시작하고 그 끝(열지 못한 까닭 문구를 줄 상태 알림으로 알린 뒤)을 돌려준다. 아니면 null(줄 칸으로).
 * 기다리는 사이 줄 칸이 열리면(clean 거짓) 조각이 열지 않는다
 */
export function reopenParagraph(host: ReopenHost, page: PageId, line: number, infos: readonly LineInfo[], load = loadParagraphUi): Promise<void> | null {
  const p = host.paragraphs, lines = host.lines, state = host.store.getState().doc?.history.present;
  if (p === undefined || lines === undefined || state === undefined || !paragraphEditsOn(state, page).some((e) => e.lines.includes(line))) return null;
  return openWith(load, (ui) => ui.openParagraph(p, page, line, infos, undefined, () => lines.session.get() === null, host.report), LIVE)
    .then((text) => void (text && lines.status(text)));
}
