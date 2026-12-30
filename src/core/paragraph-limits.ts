// src/core/paragraph-limits.ts
// 문단 편집(5단계 D)의 모든 문턱·상한(계획 GC12 — 수치는 여기 한 곳). 스펙 8.1·8.2·8.4·9.1 D.

/** 같은 왼쪽 끝으로 보는 차(pt — 8.1) */
export const PARAGRAPH_LEFT_TOL_PT = 1;
/** 고른 줄 간격으로 보는 차(pt — 8.1) */
export const PARAGRAPH_PITCH_TOL_PT = 0.5;
/** 줄 간격의 상한(글자 크기 배) — 이보다 벌어진 줄은 다른 문단 */
export const PARAGRAPH_PITCH_MAX_EM = 3;
/** 첫 줄 들여쓰기·내어쓰기로 받는 왼쪽 끝 차의 상한(글자 크기 배) */
export const PARAGRAPH_INDENT_MAX_EM = 4;
/**
 * 같은 상태 열쇠(paragraph-shape.ts stateKey)의 반올림 자리(과제 2 고침 2 — 검토 M2). 두 줄을 같은 상태로 볼지 정하므로 문턱과 같이 여기 둔다.
 * SIZE_KEY_DECIMALS: 유효 글자 크기(pt)를 소수 몇째 자리까지 견주는가. LINEAR_REL: 글 행렬 선형 부분(Tm·CTM 2×2)의 각 성분을 가장 큰 성분에
 * 대한 비로 견줄 때의 반올림 단위. SCALE_DIGITS: 그 가장 큰 성분(배율 자체)을 유효숫자 몇 자리까지 견주는가
 */
export const PARAGRAPH_SIZE_KEY_DECIMALS = 4;
export const PARAGRAPH_LINEAR_REL = 1e-4;
export const PARAGRAPH_SCALE_DIGITS = 5;
/** 문단 편집의 줄 수 범위(D11) */
export const PARAGRAPH_MIN_LINES = 2;
export const PARAGRAPH_MAX_LINES = 200;
/** 양쪽 맞춤 판별(8.2 — D19·D20): 오른쪽 끝이 이 안에 든 줄의 비율이 RATIO 이상. 마지막 줄을 뺀 줄이 MIN_LINES 이상일 때만 본다 */
export const PARAGRAPH_JUSTIFY_TOL_PT = 0.5;
export const PARAGRAPH_JUSTIFY_RATIO = 0.8;
export const PARAGRAPH_JUSTIFY_MIN_LINES = 2;
/** 찍은 글자의 원점 확인 허용 오차(pt). 도장 수치는 exact 로 적으므로(D33) 반올림 오차가 아니라 다시 읽을 때의 부동소수 잡음만 덮는다 */
export const PARAGRAPH_STAMP_TOL_PT = 0.01;
/** 새로 찍는 줄이 클립 상자 안인지 볼 때의 허용 오차(pt — 개정 1 C2·D34) */
export const PARAGRAPH_CLIP_TOL_PT = 0.5;
/**
 * 바탕으로 보는 상자의 여유(pt — D18, 과제 8 검토 I1): 원래 문단 상자 전체를 이 여유 안에서 덮는 칠·음영·주석만 장애물에서 뺀다.
 * 문단 상자에 일부만 닿는 것(이웃 글 줄의 잉크·위젯·작은 칠)은 장애물로 남는다
 */
export const PARAGRAPH_BACKDROP_TOL_PT = 0.5;
/** 늘어난 줄의 기준선 간격 확인(9.1 D ④) */
export const PARAGRAPH_GROW_PITCH_TOL_PT = 0.1;
/** 문단 글의 상한(D21 — 텍스트 상자와 같다) */
export const MAX_PARAGRAPH_CHARS = 10_000;
/** 한 쪽의 문단 편집 수 상한 */
export const PARAGRAPH_EDITS_LIMIT = 2_000;
/** 선행 측정(8.4): 후보 표본 수·사람 확인 수·씨앗·자동 제안 문턱 */
export const PARAGRAPH_MEASURE_SAMPLE = 200;
export const PARAGRAPH_HUMAN_SAMPLE = 40;
export const PARAGRAPH_MEASURE_SEED = 20261230;
export const PARAGRAPH_AUTO_THRESHOLD = 0.9;
/** 받아짐 측정이 문서마다 보는 쪽 수(앞에서부터 — D39, 과제 9) */
export const PARAGRAPH_ACCEPT_PAGES = 30;
/** verify:paragraphs 가 문서마다 보는 쪽 수(앞에서부터 — 과제 16) */
export const PARAGRAPH_VERIFY_PAGES = 30;
/** verify:paragraphs 가 문서마다 고르는 후보 수(씨앗 고정) */
export const PARAGRAPH_VERIFY_PER_DOC = 6;
/** 상자에 잉크가 있다고 보는 화소 수의 하한(그 상자의 최빈색과 다른 화소 — 한 글자의 획 하나보다 작은 수) */
export const PARAGRAPH_INK_MIN_PIXELS = 4;
/**
 * 처음 문단 상자를 엔진 후보 전체로 채울 것인가(D15). 과제 2 의 측정 뒤 조정자가 정한다 — 거짓이면 누른 줄과 이웃 한 줄로 시작한다.
 * 사용자가 줄을 더하고 빼는 기능은 값과 무관하게 있다
 */
export const PARAGRAPH_AUTO_SUGGEST: boolean = false;

/** 찍을 수 없는 공백의 띄움 여유(em): 낱말 틈 문턱(WORD_GAP_EM)보다 이만큼 넉넉히 띄워 다시 읽을 때 낱말 틈으로 읽히게 한다 */
export const PARAGRAPH_GAP_MARGIN_EM = 0.02;
/** 줄 나눔 폭의 부동소수 여유(pt): 원래 줄이 꼭 맞게 든 폭에서 합계 오차로 넘쳐 보이지 않게 한다 */
export const PARAGRAPH_WRAP_TOL_PT = 1e-6;
