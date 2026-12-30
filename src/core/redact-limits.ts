// 가리기(5단계 B1)의 수치는 이 파일 한 곳에 둔다(계획 GC12). 단위 "쪽 단위"는 그 쪽 기본 사용자 공간 단위다(UserUnit 은 곱하지 않는다 — 개정 1 M1).

/** 가장 작은 영역의 너비·높이(쪽 단위). 이보다 작으면 실수로 누른 것으로 보고 만들지 않는다 */
export const REDACT_MIN_SIZE = 1;
/** 쪽당 영역 상한. 쪽 훑기·판정이 영역 수에 비례하므로 계산 시간을 묶어 둔다 */
export const REDACT_AREAS_PER_PAGE = 200;
/** "영역 안에 다 든다" 판정의 여유(쪽 단위). 좌표 반올림 때문에 경계에 딱 맞춘 도형이 밖으로 판정되지 않게 */
export const REDACT_INSIDE_EPS = 0.01;
/** 미터 한계를 읽지 못할 때의 기본값(PDF 기본 미터 한계 10). 획 경계 상자를 넓힐 때 쓴다 */
export const REDACT_MITER_DEFAULT = 10;
/** 쪽 하나에서 훑는 경로 점의 상한. 넘으면 그 쪽 내용을 읽지 못한 것으로 보고 막는다(악성·거대 내용 방어) */
export const REDACT_PATH_POINTS = 1_000_000;
/** 계산이 이보다 오래 걸리면 "쪽이 많아 시간이 걸립니다" 문구를 보인다(ms, 전역 규칙의 10초) */
export const REDACT_SLOW_MS = 10_000;
/** 계산 진행을 엔진에 묻는 간격(ms). 진행률 바가 끊기지 않을 만큼 잦고 메시지가 넘치지 않을 만큼 드물게 */
export const REDACT_PROGRESS_POLL_MS = 100;
/** 글꼴 상자(/FontBBox)가 없거나 깨진 글꼴의 대체 상자: 기준선 아래·위 em 배수(계획 D5 — 4단계 상자 0.22·0.88em 보다 넓게) */
export const REDACT_BBOX_BELOW_EM = 0.25;
export const REDACT_BBOX_ABOVE_EM = 1.0;

// ── 넓힌 가리기(5단계 B2) ──

/** 그림 하나를 풀 때 풀린 바이트의 상한(입력 깊이 기준, 16비트는 성분당 2바이트)이자 필터 가운데 겹의 상한. 넘으면 풀지 않고 통째로 지운다(too-large) */
export const REDACT_DECODE_MAX_BYTES = 128 * 1024 * 1024;
/** 한 번의 쓰기 안에서 풀린 표본을 들고 있는 캐시(SampleCache)의 바이트 상한(LRU — 밀려나면 다시 풀며 결과가 같다, 계획 D4·개정 1 M13) */
export const REDACT_DECODE_RUN_BYTES = 128 * 1024 * 1024;
/** 세션의 다시 쓴 결과 기억(Flate 바이트·출력 사전 값)의 바이트 상한(LRU — D4). 미리보기마다 다시 쓰지 않으면서 메모리를 묶는다 */
export const REDACT_REWRITE_CACHE_BYTES = 64 * 1024 * 1024;
/** 세션의 풀기 결과 기억 항목 상한(D4). 실패도 기억해 셈이 흔들리지 않게 하되 항목 수를 묶는다 */
export const REDACT_DECODE_MEMO_ENTRIES = 1024;
/** 세션의 "칸 표본이 이미 채움 값인가" 탐침 기억 항목 상한(과제 12 앞 고침 1 검토 I5 — 결과 열쇠 + CTM + 영역 → 참·거짓). 작은 그림을 수만 번 그리는 쪽에서도 다시 풀지 않게 */
export const REDACT_HELD_MEMO_ENTRIES = 65536;
/** 쪽 하나에서 다시 쓰는 그리기 수의 상한(D9). 넘는 그리기(내용 차례로 뒤의 것)는 통째로 지운다(copy-limit) — 작은 그림을 수만 번 그리는 쪽의 사본 폭증 방어 */
export const REDACT_IMAGE_COPIES_PER_PAGE = 1024;
/** 쪽 하나에서 채움에 드는 표본 바이트 합의 상한(D9). 넘는 그리기는 통째로 지운다(copy-limit) — 메모리·결과 크기를 묶는다 */
export const REDACT_COPY_SAMPLE_BYTES_PER_PAGE = 256 * 1024 * 1024;
/** 쪽 하나에서 펼치는 폼 호출 수의 상한(D12). 넘으면 B1 길로 물러서 겹치는 영역만 form-limit 으로 막는다 — 악성 폼 폭탄 방어 */
export const REDACT_FORM_CALLS_PER_PAGE = 256;
/** 쪽 하나에서 펼치는 폼 내용 바이트 합의 상한(D12, 같은 스트림은 한 번만 센다). 넘으면 form-limit 으로 물러선다 */
export const REDACT_FORM_COPY_BYTES_PER_PAGE = 64 * 1024 * 1024;
/** 쪽 하나에서 만드는 폼 사본 수의 상한(D12·개정 1 M1). 넘으면 겹치는 영역만 form-limit 으로 막는다 — 결과 파일이 부풀지 않게 */
export const REDACT_FORM_COPIES_PER_PAGE = 64;
/** 다시 쓴 인라인 그림(D11)의 16진 데이터 바이트 상한. 넘으면 통째로 지운다(too-large) — 쪽 내용 스트림이 부풀지 않게 */
export const REDACT_INLINE_HEX_MAX_BYTES = 256 * 1024;
/** 영역 → 표본 칸 색인 셈의 여유(D6 — 닫힌 구간, 칸 단위). 부동소수 반올림으로 경계에 걸친 칸이 빠지지 않게(더 지우는 쪽이 안전) */
export const REDACT_CELL_EPS = 1e-6;

// ── 남은 곳 찾기(5단계 B3) ──

/** 줄 말(지운 글 조각 하나를 접은 것)의 UTF-16 길이 상한(계획 D3 ①). 넘는 조각은 줄 말로 넣지 않고 낱말로만 찾는다 */
export const REMNANT_LINE_MAX_CHARS = 200;
/** 낱말·이음 말의 UTF-16 길이 상한(최종 고침 I2·M6). 넘는 말은 찾지 않고 termsDropped 로 센다 — 말 하나의 대조 비용을 묶는다 */
export const REMNANT_WORD_MAX_CHARS = 200;
/**
 * 남은 곳 찾기 요청 하나(계획의 쪽 걸음·출처 걸음, 저장의 지우기 훑기)의 대조 일 예산(최종 고침 I2 — 대조한 말 길이의 합, UTF-16 단위).
 * 다 쓰면 그 뒤 글은 찾지 않는다: 쪽 글이면 그 쪽을 unreadPages, 출처면 limited(GC18). 보통 문서는 이 수에 한참 못 미친다
 */
export const REMNANT_MATCH_WORK_MAX = 400_000_000;
/** 찾을 말 수의 상한(D3 ⑤). 넘으면 줄 말부터, 다음은 짧은 낱말부터 버리고 버린 수를 보인다 — 일치 시간을 묶는다 */
export const REMNANT_TERMS_MAX = 2000;
/** 출처(책갈피·이름 트리·주석 등)에서 모으는 문자열 수의 상한(D8). 넘으면 그 출처를 limited 로 센다 — 악성 문서 방어 */
export const REMNANT_SOURCE_STRINGS_MAX = 200_000;
/** XMP 스트림 하나를 풀 때 풀린 바이트의 상한(D9). 넘으면 풀지 않고 limited 로 센다 */
export const REMNANT_XMP_MAX_BYTES = 16 * 1024 * 1024;
/** 진행률 바에서 남은 곳 찾기의 출처 걸음 수(D14 — 주석·양식 / 책갈피·목적지·레이블·OCG / 문서 정보·XMP / 구조 대체 글) */
export const REMNANT_SOURCE_STEPS = 4;
/**
 * 찾기 창 요청(redact-find — 과제 14 고침 1, 검토 I2)의 가상 공백 문턱(em). 화면 찾기 창이 쓰는 설치본 PDF.js 6.5.438 getTextContent 의 낱말 틈 문턱과 같게 한다:
 * node_modules/pdfjs-dist/build/pdf.worker.mjs 35956·35959줄(legacy/build/pdf.worker.mjs 41862·41865줄)의 TRACKING_SPACE_FACTOR = SPACE_IN_FLOW_MIN_FACTOR = 0.102.
 * 편집·남은 곳 찾기의 문턱(line-limits.ts WORD_GAP_EM 0.2)은 그대로 둔다 — 남은 곳 찾기는 공백을 버리고 맞춘다(remnant-text.ts foldRemnant)
 */
export const FIND_SPACE_EM = 0.102;
