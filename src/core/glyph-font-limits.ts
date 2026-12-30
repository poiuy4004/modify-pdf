// 새 글자 넣기(4단계 C)의 수치를 모아 둔 곳. 다른 파일에는 이 숫자를 다시 적지 않는다.
// (과제 3·5·6 이 아래에 더한다)

// ---- 같은 글꼴 판정(R2) ----
export const JUDGE_WIDTH_TOL = 1; // 폭 허용 오차, 1/1000 em
export const JUDGE_OUTLINE_TOL = 2; // 윤곽 허용 오차, ‰ em
export const JUDGE_MIN_COMPARED = 5; // 견준 글자가 이보다 적으면 판정하지 않는다
export const JUDGE_MAX_UNREADABLE = 0.2; // 대응을 정하지 못한 글자 비율 상한(넘으면 판정하지 않는다)
export const JUDGE_PAGES_BEFORE = 5; // 편집하는 쪽 말고 원본 앞에서 더 모으는 쪽 수

// ---- 윤곽 거리 ----
export const OUTLINE_STEP = 0.5; // ‰, 표본 점 간격
export const OUTLINE_CELL = 5; // ‰, 최근접 탐색 격자 한 칸
export const OUTLINE_STOP = 50; // ‰, 한 방향 거리가 이를 넘으면 일찍 멈춘다
export const OUTLINE_MAX_POINTS = 100_000; // 표본 점 수 상한(0.5‰ 간격 = 둘레 50em, 복잡한 한자도 수십 em 이하) — 넘으면 "견줄 수 없음"
export const OUTLINE_MAX_COORD = 1_000_000; // ‰, 좌표 절댓값 상한(±1000em) — 넘거나 유한하지 않으면 "견줄 수 없음"(격자 칸 계산이 끝나지 않는 것을 막는다)
export const OUTLINE_MAX_RING = 400; // 상한 없이 재는 최근접 탐색의 고리 수 상한
export const PERMILLE = 1000; // 1em = 1000‰ = 1000 단위(폭 환산에도 쓴다)

// ---- 구제(전체 견주기) ----
export const RESCUE_BOX_STEP = 2; // ‰, 글리프 상자를 구할 때의 표본 간격
export const RESCUE_BOX_SLACK = 2.5; // ‰, 상자 오차·표본 오차 여유
export const RESCUE_COARSE_STEP = 4; // ‰, 거친 거르기 표본 간격
export const RESCUE_INDEX_REPORT = 256; // 글리프, 전체 견주기의 색인을 만들며 진행을 알리는 간격(과제 13)
export const RESCUE_COARSE_SLACK = 0.25; // ‰, 거친 거르기에서 표본 간격 때문에 생기는 과대 추정 여유

// ---- 조각 글자표(엔진 폭 표·판정 워커의 PDF.js 글자표) ----
export const MATCH_WIDTH_TOL = 1; // 1/1000em, PDF.js 폰트를 조각에 이을 때 폭 표와 PDF.js 폭이 "맞는다"(선행 측정과 같은 값 — 판정의 JUDGE_WIDTH_TOL 과는 다른 쓰임)
export const SAMPLE_MAX_CODES = 2000; // 글자표 하나에 담는 코드 수 상한 — 넘으면 쪽 차례로 앞에서 자른다

// ---- 글꼴 파일 살피기(D17) ----
export const FONT_FILE_MAX_BYTES = 64 * 1024 * 1024; // 사용자가 고른 글꼴 파일 크기 상한 — 넘으면 읽지 않고 거절한다
export const FONT_FILE_MAX_FACES = 64; // 모음(ttcf) 하나에서 읽는 얼굴 수 상한 — 머리의 얼굴 수가 이보다 크면 깨진 파일로 본다
export const FONT_FILE_MAX_TABLES = 512; // 표 디렉터리 하나의 표 수 상한(바이트 길이로도 따로 막는다)

// ---- 엔진 글꼴 등록소(D5) ----
// 엔진 워커 하나가 원본·선반과 함께 들 몫으로, 24GiB 기기에서 B 의 검증 RSS 최댓값 1.27GB 에 더해도 여유가 있는 값
export const REGISTRY_MAX_FONTS = 16; // 등록해 두는 글꼴 열쇠 수 상한 — 넘으면 가장 오래 안 쓴 것을 잊는다
// 등록해 둔 글꼴 바이트 합 상한 — 넘으면 같다. 셈에 드는 것: 원본 바이트(같은 파일의 얼굴들은 한 벌을 나눠 쓰고 한 번만 — 5단계 A 과제 8) + 모음 머리
// 복사본(healCollection 이 만들었을 때, 얼굴마다). 들지 않는 것: fontkit 이
// 푼 얼굴 객체(글리프 객체는 canonicalize 가 numGlyphs ≤ 65,535 개 안으로 묶는다 — 과제 5 수정 1, 검토 C2)와 FontShelf 가 따로 푼 보유 글꼴
export const REGISTRY_MAX_BYTES = 256 * 1024 * 1024;
// 사용자 글꼴 cmap 의 모든 부분 표가 펼치는 코드 수 합의 상한(sfnt-cmap-bound.ts). 부분 표 하나는 유니코드 전체(0x110000)보다 많은 글자를
// 정당하게 담을 수 없다 — BMP 표와 전체 표를 함께 둔 글꼴까지 들어가도록 그 두 배. 넘으면 겹친 구간으로 부푼 파일로 보고 등록하지 않는다.
// canonicalize 는 이 수에 선형이다(글리프별 Map 한 번 훑기 — 과제 5 수정 1, 검토 C1). 이 상한 안이라도 한 구간이 약 10만 자를 넘으면 fontkit 이
// RangeError 를 던져 "읽지 못함"으로 닫힌다(sfnt-cmap-bound.ts 머리 주석) — 그대로 둔다: 안전 쪽이고, 그런 구간은 fontkit 이 고칠 일이다
export const REGISTRY_MAX_CMAP_CODES = 2 * 0x110000;
// 사용자 글꼴 부분 집합 꼬리표의 씨앗 = 파일 sha-256 16진의 앞 이만큼(스펙 6.1-3·D6 "해시 앞 16자"). 등록소(hash16)와 과제 7 의 glyphSubsetTag 가 같이 쓴다
export const GLYPH_TAG_HASH_CHARS = 16;

// ---- 새 글자 조각(D6) ----
// 엔진 워커가 들고 있는 옆 문서(열쇠 + 글리프 번호 목록 → 부분 집합) 수 상한 — 넘으면 가장 오래 안 쓴 것을 버린다
export const SUBSET_CACHE = 32;

// ---- [모두 바꾸기]와 글꼴(D23·D23a) ----
// line-replace 의 fonts 지도(조각 열쇠 → 글꼴 선택) 항목 수 상한 — 쪽 하나의 조각 수는 그 쪽 /Font 자원 수라 이보다 훨씬 적다. 넘으면 모양 틀림
export const REPLACE_FONTS_MAX = 1024;
// fonts 지도 열쇠(조각 열쇠 `${원본 번호}:${참조}`) 길이 상한 — 원본 번호는 앱이 짓는 짧은 문자열이다. 넘으면 모양 틀림
export const REPLACE_SLOT_KEY_MAX = 256;
// 요약 진행률의 첫 단계("쪽 판정") 몫 — 둘째 단계("글꼴 확인")가 나머지(1 − 이 값)를 맡는다
export const REPLACE_PAGES_WEIGHT = 0.7;
