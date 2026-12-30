// 문단 화면 덩어리 늦게 불러오기(5단계 D — 계획 D22·D27). form-chunk.ts 와 같은 꼴 — paragraph-ui.ts 를 정적으로 가져오면 첫 화면에 합쳐진다.
import { createChunkLoader } from "./redact-chunk.ts";

export type ParagraphUiModule = typeof import("./paragraph-ui.ts");

const paragraphUi = createChunkLoader<ParagraphUiModule>(() => import("./paragraph-ui.ts"));

/** 문단 화면 덩어리를 받는다(실패하면 다음 부름에서 다시 시도) */
export const loadParagraphUi = (): Promise<ParagraphUiModule> => paragraphUi.load();

/** 이미 받은 문단 화면 덩어리(없으면 null) */
export const paragraphUiLoaded = (): ParagraphUiModule | null => paragraphUi.loaded();

/** 문단 화면 덩어리를 받으면 알린다(첫 화면의 문단 자리가 구독 — 과제 15, 과제 13 검토 r2) */
export const onParagraphUi = (f: () => void): (() => void) => paragraphUi.subscribe(f);
