// 4단계 A 엔진 쪽 수치 한 곳(계획 Global Constraints 12). 다른 파일에 숫자를 다시 적지 않는다.
// 폰트 읽기의 처리 상한은 line-font-limits.ts 에 따로 있다.

export const WIDTH_TOL_UNITS = 0.5;        // 폭 한도(1/1000em) — 글자마다·누적
export const WIDTH_EXACT_UNITS = 1e-6;     // 이 안이면 "폭이 같다"(D15)
export const BASELINE_TOL_PT = 0.5;        // 같은 줄의 기준선 허용
export const LINE_GAP_EM = 1.5;            // 이 틈을 넘으면 줄을 끊는다
export const LINE_BACK_EM = 0.5;           // 이만큼 넘게 뒤로 가면 줄을 끊는다(D8)
export const WORD_GAP_EM = 0.2;            // 가상의 공백 문턱(D8)
export const DEFAULT_GAP_EM = 0.25;        // 낱말 틈이 없는 줄에 공백을 칠 때의 폭
export const LAYOUT_GAP_EM = 0.5;          // 배치 타당성
export const VERIFY_TOL_PT = 1e-3;         // 편집 뒤 확인의 원점 허용
// 흉내 굵게(4단계 B 과제 4 — 계획 D7·D20): 획 굵기 = BOLD_STROKE_EM × 사용자 공간의 글자 크기(Tf × √|det Tm|), 이음은 둥근 이음(모서리 가시를 막는다).
// 값은 scripts/verify/line-bold-measure.mjs 가 본고딕·본명조 보통에 후보 비율의 획을 더해 굵게 판과 잉크 화소 수를 견줘 고른 것이다
export const BOLD_STROKE_EM = 0.03;
export const BOLD_LINE_JOIN = 1;
// 다시 놓기의 간격 규칙(과제 8 — 계획 D17, 값은 실험 spike/lib/spacing-model.mjs 의 것을 그대로)
export const PAIR_SAMPLE_EM = 1;           // 이웃 쌍 표본: 틈이 이 em 미만인 쌍만
export const GRID_MIN_GLYPHS = 6;          // 절대 격자 줄: 공백 아닌 글자가 이만큼 이상
export const GRID_SHARE = 0.9;             // 그 가운데 격자 위 글자의 몫
export const GRID_TOL_UNITS = 0.01;        // 격자 위 판정 허용(격자 단위의 몫)
export const KERN_MIN_GROUPS = 5;          // 쌍 커닝 문서: 같은 쌍이 두 번 이상 나온 묶음 수의 하한
export const KERN_CONSIST_PT = 0.02;       // 그 묶음이 고르다고 보는 퍼짐(pt)
export const KERN_CONSIST_SHARE = 0.8;     // 고른 묶음의 몫
export const KERN_DISTINCT = 5;            // 고른 묶음 값(0.5 단위로 반올림)의 가짓수 하한
export const RELAYOUT_EPS_PT = 1e-6;       // 다시 놓기: 이보다 작은 자리 차는 고치지 않고, 숫자 반올림(fmt)이 남겨도 되는 차(pt)
export const LAYOUT_OVERLAP_ADV = 0.5;     // 배치 타당성: 규칙으로 정한 틈이 앞 글자 전진의 −0.5 배보다 좁으면(겹침) 거절
export const BOX_BELOW_EM = 0.22, BOX_ABOVE_EM = 0.88;   // 줄 상자(D9)
export const DIRECTION_TOL = 1e-3;         // 같은 줄의 진행 방향: 단위 방향 벡터의 차
export const ANGLE_TOL_RAD = 1e-3;         // 진행 방향이 +x 인가·글자 행렬이 기울었는가(rad)
export const GROUP_EPS_PT = 1e-6;          // 줄 묶기 문턱 비교의 부동소수 여유(pt) — 폭 한도(0.5/1000em)보다 훨씬 작게
export const OVERPRINT_EM = 0.1;           // 겹쳐 찍은 글자: 같은 글자의 원점 차가 두 축 모두 이 안(두 em 가운데 작은 것 기준)
export const OVERPRINT_PROBE_LIMIT = 64;   // 겹쳐 찍은 글자 찾기에서 글자 하나가 견주는 후보 수 상한(넘으면 겹친 것으로 본다 — 보수 쪽)
export const PRINT_GRID = 100;             // 지문의 원점 반올림(1/100 pt)
export const PAGE_READ_LIMIT = 32;         // 엔진이 드는 쪽 읽기 수
/**
 * 엔진이 드는 쪽 읽기(쪽 모형)들의 무게 합 상한(과제 9 — 조정자 판정, 수정 1 에서 60만 → 20만). 무게 = 글자 수 + 찍기 명령 수 + 자리 명령 수 +
 * 내용 바이트 / PAGE_WEIGHT_UNIT_BYTES. 2026-12-22 표본 7개 문서에서 잰 한 단위의 힙 크기는 0.37~0.60KB(쪽 모형을 붙든 채 GC 뒤)라 상한까지 차면
 * 약 80~120MB 다. 표본에서 32쪽을 든 무게 합의 최대는 약 12만이라 표본에서는 무게 때문에 놓는 일이 없다. 넘으면 오래 쓰지 않은 쪽부터 놓는다
 * (혼자 넘는 쪽은 그것만 든다). 이 상한은 쪽 모형만 묶는다 — 원본마다 다시 연 읽기 전용 문서(D13)·폰트 리더 캐시·찍힌 글자 집합은 이 상한 밖이고
 * drop-source·close 가 놓는다
 */
export const PAGE_READ_WEIGHT_LIMIT = 200_000;
/** 쪽 모형 무게에서 내용 바이트 몇 개를 한 단위로 치는가(글자·명령 하나의 메모리와 맞춘 값) */
export const PAGE_WEIGHT_UNIT_BYTES = 350;
/** 줄 정보·판정 요청 하나에 실을 수 있는 편집 수(한 쪽의 편집 — 모양 검사) */
export const LINE_EDITS_LIMIT = 10_000;
/**
 * ExtGState /D 의 점선 배열 길이 상한(4단계 B 과제 2 수정 1): 넘으면 그 gs 의 획 값을 모름으로 둔다(보수 — 서식이 획을 되적지 못해 거절할 뿐).
 * 실제 점선은 몇 원소다. gs 값은 자원 이름마다 한 번만 읽지만(line-resources.ts View.gsPaint), 이름이 많은 쪽의 자원 읽기 일도 묶는다
 */
export const DASH_ENTRIES_LIMIT = 256;
/** 세션이 받아 보는 미리 정의된 CMap 이름의 가짓수(설치본 이름은 168개 — 그 밖의 새 이름은 받지 않고 없음으로) */
export const CMAP_NAME_LIMIT = 256;
/** 미리 정의된 CMap(bcmap) 하나의 바이트 상한(설치본 최대 53,629B — 넘으면 받지 않고 없음으로) */
export const CMAP_BYTES_LIMIT = 1024 * 1024;
/** 줄 요청의 편집 값 겉 길이 상한(모양 검사): 지문(16자)·글(UTF-16 단위 — 걸러 낸 글은 MAX_LINE_CHARS 자소 묶음이라 넉넉히) */
export const LINE_PRINT_MAX = 64;
export const LINE_TEXT_MAX = 100_000;
export const GLYPH_SET_CHUNK = 16;         // 찍힌 글자 집합을 한 번에 훑는 쪽 수
/**
 * 찍힌 글자 집합(과제 6)이 문서 전체에서 하는 일의 합: 해석하며 훑은 양(쪽마다 readGlyphs 가 세는 CONTENT_WORK_LIMIT 의 그 양 — 같은 폼을
 * 여러 쪽이 부르면 쪽마다 센다) + 실제로 푼 스트림 바이트(성공·실패 모두, 같은 스트림은 한 번 — 수정 1). 쪽 상한만으로는 2,000쪽 × 32MB 가
 * 묶이지 않는다. 넘으면 그 뒤 쪽은 훑지 않는다(집합이 작아질 뿐 — 안전한 쪽). 표본 58개 최대는 보고서 참조
 */
export const GLYPH_SET_WORK_LIMIT = 256 * 1024 * 1024;
/** 찍힌 글자 집합을 만드는 동안 풀린 스트림을 기억해 두는 양(넘는 것은 다시 푼다 — 다시 센다). 다 만들면 버린다 */
export const GLYPH_SET_DECODE_CACHE_BYTES = 32 * 1024 * 1024;
export const FORM_DEPTH_LIMIT = 8;         // 폼 따라가기 깊이(측정 최대 2 — 넘으면 그 쪽은 읽지 못함)

// 글자 목록(readGlyphs)의 처리량 상한 — 넘으면 그 쪽은 읽지 못함(null). 악의적 문서가 엔진 워커를 붙잡지 않게 한다.
// 근거(2026-12-21 측정, 일회용 스크립트): samples/ 58개 문서 2,586쪽을 이 해석기로 읽어 잰 최대(쪽 하나 최장 약 0.4초 — 폰트 읽기 포함)의
// 넉넉한 배수. 넘는 입력을 끊는 데 드는 일은 상한에 비례한다(이 기계에서 펼친 바이트 상한까지 훑고 끊기는 데 약 1.1초, 글자 수 상한은 약 0.15초).

/**
 * 쪽 하나에서 내는 글자 수(폼 안 포함). 측정 최대 8,602(govinfo 문서) — 약 12배. 엔진이 쪽 읽기 결과를 여럿(PAGE_READ_LIMIT) 붙들므로
 * 쪽 하나의 최악 무게를 수십 MB 로 묶는다(수정 2 — 조정자 판정)
 */
export const GLYPH_LIMIT = 100_000;

/**
 * 쪽 하나를 해석하며 훑는 바이트의 합 — 쪽 내용 + 폼을 부를 때마다 그 폼의 내용(같은 폼을 여러 번 부르면 그만큼 더한다).
 * 같은 폼을 Do 로 수천 번 부르거나 폼이 폼을 겹쳐 불러 지수로 불어나는 문서를 끊는다. 측정 최대 약 8.9MB(samsungsdi 문서 — 쪽 내용 자체가 큼) — 약 3.6배.
 * 훑는 시간이 바이트에 비례하므로(64MB 에 약 2.5초) 쪽 내용 스트림 하나의 상한(PRUNE_STREAM_BYTE_LIMIT, 64MB)보다 낮게 잡았다
 */
export const CONTENT_WORK_LIMIT = 32 * 1024 * 1024;

/** 폼을 한 번 펼칠 때 내용 바이트에 더해 세는 몫 — 빈 폼을 거듭 불러도 펼치는 횟수가 CONTENT_WORK_LIMIT / 이 값(약 13만)을 넘지 않는다 */
export const FORM_CALL_WORK = 256;

/**
 * 찍기(Tj·TJ·'·")·자리(Td·TD·Tm·T*·BT·ET) 명령 수 — 쪽과 폼 안의 누계, 싣지 않는 빈 찍기도 센다. 명령 하나가 기록·행렬을 잡아
 * 내용 바이트의 수십 배 메모리를 쓰므로 바이트 상한만으로는 묶이지 않는다(검토 I2). 표본 측정 최대 3,735(apple-service-terms-korean
 * 4쪽, 폼 안 포함). 글자마다 BT … ET 로 감싸는 생성기(글자 하나에 BT·Tm·Tj·ET 넷)도 약 3만 7천 자까지 읽도록 15만(수정 3 — 조정자 판정)
 */
export const COMMAND_LIMIT = 150_000;

/**
 * 찍기 피연산자에서 푼 조각(문자열·TJ 숫자) 수 — 쪽과 폼 안의 누계. 조각 하나가 풀린 데이터·원문 자리·표기 정보로 1KB 남짓을 잡으므로
 * 푸는 도중에 세어 끊는다(parseShow 의 onPiece, 재검토 R1). 표본 측정 최대 12,417
 * (govinfo-FR-1936-03-14 13쪽, 폼 안 포함) — 약 8배
 */
export const PIECE_LIMIT = 100_000;

// 쪽 하나의 최악 무게(수정 3 측정, 이 기계, 결과를 붙든 채 GC 뒤 힙 — 쪽 내용 바이트 제외): 자리 명령 149,998 + 한 찍기의 글자 10만 약 91MB,
// 찍기 99,998·자리 5만·글자 10만 약 73MB, 자리 명령 15만 약 57MB. 상한에서 끊는 동안의 최고 힙은 조각 10만을 푼 약 130MB(끊고 나면 버린다).
// CONTENT_WORK_LIMIT 은 훑는 바이트(시간)를 묶을 뿐 결과에 남는 무게와 무관하므로 그대로 둔다.

/**
 * 코드 하나의 가장 긴 바이트 수(PDF 코드 공간은 1~4바이트). 긴 문자열 하나를 코드 단위로 나누기 전에, 그리고 찍기 피연산자를 푸는 동안
 * "풀린 바이트 > MAX_CODE_BYTES × 남은 글자 몫" 이면 글자 수가 반드시 GLYPH_LIMIT 을 넘으므로 그 자리에서 끊는다(재검토 2 R3)
 */
export const MAX_CODE_BYTES = 4;

/** q 중첩 깊이. 측정 최대 6 */
export const Q_DEPTH_LIMIT = 256;

/** 표시 내용(BMC·BDC) 중첩 깊이. 측정 최대 6 */
export const MARKED_DEPTH_LIMIT = 256;

/**
 * 찾아 바꾸기의 받아들이기(acceptLines)가 쪽 하나에서 하는 계산(computeLines)의 상한 — S₀·빠른 길 포함(4단계 B 최종 검토 I1).
 * 덩어리 받아들이기의 계산 수는 거절 수의 몇 배쯤이다(12줄마다 거절인 120·240줄에서 51·101 — 예전 122·242. 쪽 크기에 비례하는 계산이 이 수를 넘지 않아 쪽마다 선형). 넘으면 아직 정하지
 * 못한 곳은 replace-limit 로 바꾸지 않는다. 곳 하나만 바꾸는 [바꾸기](only)는 계산 둘이라 늘 이 안이다 — 그래서 그 까닭 문구의 "이 곳만 [바꾸기]로"가 참이다
 */
export const MAX_ACCEPT_COMPUTES = 128;
