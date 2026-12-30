// 줄 고치기 흐름 시험의 공용 준비(4단계 B 과제 8): 열린 문서의 상태 창고, 호출을 기록하는 가짜 엔진(줄 정보·글자 집합·판정·다시 뜸 — 과제 9 에서 바꾸기),
// 첫 쪽. line-flow.test.ts 와 line-parts.test.ts 가 함께 쓴다.
import type { LineGlyphsProgress, LineReplaceResult } from "../../engine/protocol.ts";
import type { LineJudgement, LinePageInfo } from "../../core/line-info.ts";
import { openedStore } from "./object-fixtures.ts";
import { makeOpenDoc } from "./open-doc.ts";

export interface FakeLineEngine {
  lineInfo(...a: unknown[]): Promise<LinePageInfo>;
  lineGlyphs(...a: unknown[]): Promise<LineGlyphsProgress>;
  lineJudge(...a: unknown[]): Promise<LineJudgement>;
  lineReplace(...a: unknown[]): Promise<LineReplaceResult>;
  onRespawn(listener: () => void): () => void;
}

const EMPTY_INFO: LinePageInfo = { lines: [], block: null };
const NO_PLACES: LineReplaceResult = { places: [], changes: null, block: null, truncated: false };
const OK_JUDGE: LineJudgement = { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false };

/** 원본 "a"(두 쪽)를 연 창고와 가짜 엔진. over 의 메서드가 기본 답을 바꾼다. calls 에는 [이름, ...인자] 가 쌓인다 */
export function setupLineFlow(over: Partial<FakeLineEngine> = {}) {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const calls: unknown[][] = [];
  const engine: FakeLineEngine = {
    lineInfo: (...a) => (calls.push(["info", ...a]), over.lineInfo?.(...a) ?? Promise.resolve(EMPTY_INFO)),
    lineGlyphs: (...a) => (calls.push(["glyphs", ...a]), over.lineGlyphs?.(...a) ?? Promise.resolve({ next: 1, total: 1 })),
    lineJudge: (...a) => (calls.push(["judge", ...a]), over.lineJudge?.(...a) ?? Promise.resolve(OK_JUDGE)),
    lineReplace: (...a) => (calls.push(["replace", ...a]), over.lineReplace?.(...a) ?? Promise.resolve(NO_PLACES)),
    onRespawn: (listener) => over.onRespawn?.(listener) ?? (() => {}),
  };
  const present = () => store.getState().doc!.history.present;
  return { store, engine, calls, present, page: present().order[0]! };
}
