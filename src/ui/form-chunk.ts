// 양식 화면 덩어리 늦게 불러오기(5단계 C 과제 14). redact-ui 와 같은 꼴 — form-ui.ts 를 정적으로 가져오면 첫 화면에 합쳐진다.
// 약속 하나를 기억하는 로더는 redact-chunk.ts 의 createChunkLoader 를 쓴다(vite 동적 import·CSS 분리 확인은 그 파일 머리 주석).
import { createChunkLoader } from "./redact-chunk.ts";

export type FormUiModule = typeof import("./form-ui.ts");

const formUi = createChunkLoader<FormUiModule>(() => import("./form-ui.ts"));

/** 양식 화면 덩어리를 받는다(실패하면 다음 부름에서 다시 시도) */
export const loadFormUi = (): Promise<FormUiModule> => formUi.load();

/** 이미 받은 양식 화면 덩어리(없으면 null) */
export const formUiLoaded = (): FormUiModule | null => formUi.loaded();
