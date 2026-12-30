// 문단 열기(5단계 D — 계획 D22·D38·D40). 문단 조각(paragraph-ui)에만 든다: 첫 화면의 단추는 조각을 받은 뒤 이 함수만 부른다.
// 흐름(후보 계산·처음 글·다시 열기)은 연결(wiring)마다 하나를 지어 둔다.
//  - 낡은 답(stale — 기다리는 사이 문서가 바뀜)은 한 번 다시 묻는다. 둘째도 낡으면 문구 없이 빈 글을 돌려준다 — 거절 문구를 보이지 않는다(과제 12 검토).
//  - 막힌 줄(blocked + block)은 문단 문구로 그 까닭을 보인다(가림·양식 — 과제 12 검토 m7, 과제 13 검토 m2). 그 밖은 문단 거절 문구.
//  - 엔진 오류는 던지지 않고 실패 문구를 돌려준다(첫 화면 단추에 문구를 두지 않는다 — 과제 13 검토 V1).
//  - 다른 문단 편집에 든 줄(taken)은 흐름이 처음 상자에서 이미 뺐고, 세션이 그 줄을 더하는 고침을 받지 않는다(paragraph-session.ts — D40).
//  - 문단 세션이 이미 열려 있으면(묻기 전·답이 온 뒤 모두) 열지 않고 openBusy 문구 — 고치던 문단 글을 말없이 바꾸지 않는다(과제 14 — 과제 13 검토 c3,
//    줄 입력 칸이 고치던 줄을 덮지 않는 것과 같다).
//  - clean(있으면): 답이 온 뒤 줄 입력 칸의 글이 아직 그대로인가. 기다리는 사이 친 글이 있으면 열지 않고 빈 글 — 단추 자리가 「고치던 줄을…」 문구를
//    보인다(친 글을 말없이 버리지 않는다 — 과제 13 검토 m1).
//  - 연 세션에는 지킴(paragraph-session-watch.ts)을 건다: 그 쪽이나 줄이 밑에서 바뀌면 닫히고(과제 13 검토 c1), say(화면 알림 띠 host.report — 고침 3회차: 줄 상태 알림은 쪽이 바뀌면 화면 문구에 밀려 사라진다)로 닫힘 문구를
//    알린다(과제 14 고침 2회차 G1).
import { createParagraphFlow, type ParagraphFlow, type ParagraphOpened } from "../app/paragraph-flow.ts";
import { PARAGRAPH_TEXT, paragraphBlockText, paragraphRefusalText } from "../app/paragraph-text.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LineInfo } from "../core/line-info.ts";
import type { ParagraphWiring } from "./object-host.ts";
import { ownChange, watchParagraphPage } from "./paragraph-session-watch.ts";

const flows = new WeakMap<ParagraphWiring, ParagraphFlow>();

/** 그 연결의 문단 흐름(처음 부를 때 짓는다) */
export function paragraphFlowOf(wiring: ParagraphWiring): ParagraphFlow {
  let flow = flows.get(wiring);
  if (flow === undefined) {
    // 자기 끝내기·[원래대로]의 dispatch 는 지킴이 알리지 않는다(ownChange — 그 dispatch 한 번에만 표지)
    flow = createParagraphFlow({ store: wiring.store, engine: wiring.engine, commit: (a) => ownChange(wiring.session, () => wiring.store.dispatch(a)) });
    flows.set(wiring, flow);
  }
  return flow;
}

/** 열지 못한 까닭 문구(낡은 답은 빈 글 — 보이지 않는다) */
function refusedText(r: Extract<ParagraphOpened, { ok: false }>): string {
  if (r.reason === "stale") return "";
  if (r.reason === "blocked") return paragraphBlockText(r.block);
  return paragraphRefusalText(r.reason, r.line);
}

/** 누른 줄로 문단 세션을 연다. null = 열렸다(또는 끊겼다 — 부른 쪽이 signal 을 먼저 본다), 글 = 열지 못한 까닭 문구(빈 글 = 보일 것 없음, 엔진 오류 = 실패 문구) */
export async function openParagraph(wiring: ParagraphWiring, page: PageId, line: number, infos: readonly LineInfo[], signal?: AbortSignal, clean?: () => boolean, say?: (text: string) => void): Promise<string | null> {
  try {
    return await opened(wiring, page, line, infos, signal, clean, say);
  } catch {
    return signal?.aborted === true ? null : PARAGRAPH_TEXT.openFailed;
  }
}

async function opened(
  wiring: ParagraphWiring, page: PageId, line: number, infos: readonly LineInfo[], signal?: AbortSignal, clean?: () => boolean, say?: (text: string) => void,
): Promise<string | null> {
  if (wiring.session.getState() !== null) return PARAGRAPH_TEXT.openBusy;
  const flow = paragraphFlowOf(wiring);
  let opened = await flow.open(page, line, infos, signal);
  if (!opened.ok && opened.reason === "stale" && signal?.aborted !== true) opened = await flow.open(page, line, infos, signal);
  if (signal?.aborted === true) return null;
  if (!opened.ok) return refusedText(opened);
  if (wiring.session.getState() !== null) return PARAGRAPH_TEXT.openBusy;
  if (clean?.() === false) return "";
  const { chain, lines, text, taken, reopened, font } = opened.opening;
  wiring.session.open({ page, chain, lines, text, taken, reopened, ...(font !== undefined ? { font } : {}) });
  watchParagraphPage(wiring.store, wiring.session, page, say);
  return null;
}
