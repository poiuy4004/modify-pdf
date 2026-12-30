// 5단계 A(기존 그림)의 수치를 한 곳에 둔다(계획 Global Constraints 12).
/** 결과 넓이가 쪽 상자 넓이의 이 비율 이상이면 누름으로 잡지 않는다(스펙 5.1 — 스캔 쪽) */
export const IMAGE_PICK_MAX_AREA = 0.9;
/** 클립 상자 안 판정 여유(pt) */
export const IMAGE_CLIP_SLACK = 0.01;
/** 지문 격자(1/값 pt) — 0.01pt */
export const IMAGE_PRINT_GRID = 100;
/** 항등 판정·퇴화 판정의 허용 오차 */
export const IMAGE_MATRIX_EPS = 1e-9;
/** 쪽 하나의 그림 그리기 상한(넘으면 그 쪽은 고를 수 없음) */
export const IMAGE_DRAWS_LIMIT = 2000;
/** 한 쪽의 그림 편집 상한(요청 꼴 검사) */
export const IMAGE_EDITS_LIMIT = 2000;
/** 고친 그림 모서리 표시 길이(px) */
export const MARK_CORNER_PX = 10;
