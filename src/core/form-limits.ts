// 양식 채우기의 수치는 이 한 곳에 둔다(5단계 C 전역 규칙 12).
/** 열 때 칸 읽기 시간 한도(ms) — 넘으면 다 읽지 못한 것으로 본다 */
export const FORM_READ_TIME_LIMIT_MS = 1000;
/** MaxLen 이 없는 글 칸의 글자 수 상한 */
export const FORM_TEXT_MAX = 10_000;
/** 양식 칸 트리 걸음의 노드 수 상한(엔진 걸음과 앱의 응답 거름이 함께 쓴다) */
export const FORM_MAX_NODES = 100_000;
/** 양식 칸 트리 걸음의 깊이 상한 */
export const FORM_MAX_DEPTH = 32;
/** /DA 글 길이 상한 — 넘으면 그 /DA 는 없는 것으로 보고 다음 단계(상속·AcroForm·기본값)로 내려간다(최종 고침 E2) */
export const FORM_DA_MAX = 4096;
/** 고르기·단추 칸 /Opt 항목 수 상한 — 넘으면 그 칸은 unreadable-value 로 막는다(최종 고침 E6) */
export const FORM_OPT_MAX = 10_000;
/** 글 칸 /V 를 풀어 읽는 바이트 상한 — 넘으면 unreadable-value(최종 고침 E7) */
export const FORM_VALUE_BYTES_MAX = 262_144;
