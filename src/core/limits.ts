// 쾌적하게 다룰 수 있는 문서 크기의 기준. 넘으면 경고만 하고 열기는 막지 않는다.
export const MAX_COMFORT_PAGES = 100;
export const MAX_COMFORT_BYTES = 50 * 1024 * 1024;

export function exceedsComfort(input: { pages?: number; bytes?: number }): {
  pages: boolean;
  bytes: boolean;
} {
  return {
    pages: input.pages !== undefined && input.pages > MAX_COMFORT_PAGES,
    bytes: input.bytes !== undefined && input.bytes > MAX_COMFORT_BYTES,
  };
}

/**
 * 지금 든 원본들과 새로 넣을 파일들의 바이트 합이 큰 파일 기준을 넘는가(2단계 스펙 4.3-6, 설계 결정 15 — 끼워 넣을 때 한 번 묻는다).
 * 경계는 exceedsComfort 와 같다(정확히 기준이면 넘지 않는다)
 */
export function exceedsComfortTotal(existingBytes: readonly number[], addedBytes: readonly number[]): boolean {
  let total = 0;
  for (const n of existingBytes) total += n;
  for (const n of addedBytes) total += n;
  return exceedsComfort({ bytes: total }).bytes;
}

/**
 * 그림 하나의 화소 수(폭×높이) 상한. PDF.js 의 maxImageSize 와 엔진의 큰 그림 쪽 세기(engine/large-images.ts)가 함께 쓴다.
 * 값은 사전 검증 P7: 표본 78개·그림 2,312개의 최대 10,135,122화소의 약 6.6배이고, RGBA 로 풀면 256MiB 로 512MB 상한의 절반이다.
 */
export const MAX_IMAGE_PIXELS = 67_108_864;

// ── 그림 넣기(3단계 과제 14). 값의 근거는 과제 14 보고(판정 4 에서 승인) ──

/** 넣는 그림 하나의 화소 상한(넘으면 비율을 지켜 줄인다 — 스펙 5.3) */
export const MAX_IMAGE_INSERT_PIXELS = 16_000_000;
/** 그림 파일 크기 상한(넘으면 읽지도 않고 거절) */
export const MAX_IMAGE_FILE_BYTES = 50 * 1024 * 1024;
/** 풀기 전 선언 크기의 상한(디코딩 폭탄 막기 — 넘으면 풀지 않고 거절). 위 그림 화소 상한(RGBA 256MiB)과 같다 */
export const MAX_IMAGE_DECODE_PIXELS = MAX_IMAGE_PIXELS;
/** 다시 인코딩하는 캔버스의 한 변 상한(브라우저 캔버스 한 변 한계 32,767 의 절반 — 극단 종횡비의 띠 그림) */
export const MAX_IMAGE_SIDE = 16_384;
/** 화면용(덧그리기) bitmap 의 긴 변 상한(ObjectSketch 의 MAX_IMAGE_CANVAS_PX 와 같은 값) */
export const MAX_IMAGE_DISPLAY_SIDE = 4096;
/** 그림 하나를 바꾸는 시간 상한(ms) — 넘으면 워커를 끝내고 알린다 */
export const IMAGE_CONVERT_TIMEOUT_MS = 60_000;

// ── 텍스트 상자(3단계 과제 15 수정 1회차 M5). 스펙에 값이 없어 정한 값 ──

/**
 * 텍스트 상자 하나의 글 길이 상한(UTF-16 단위 — textarea maxLength 와 같은 셈). 넘는 부분은 쓰기·붙여넣기·끝내기에서 잘라 한 번 알린다.
 * A4 한 쪽을 12pt 로 가득 채운 한글이 약 3,000자라 쪽 서너 장 분량 — 한 상자로 넉넉하고, 엔진 배치(글자마다 형태 잡기)가 한 번에 0.1초 안쪽이다
 */
export const MAX_TEXT_BOX_CHARS = 10_000;

/** 메모 하나의 글 길이 상한(과제 16 수정 1회차 — 검토 Minor 4). 텍스트 상자와 같은 값·같은 셈 */
export const MAX_NOTE_CHARS = MAX_TEXT_BOX_CHARS;

// ── 서명(3단계 과제 17). 스펙에 값이 없어 정한 값 ──

/**
 * 글자 서명 한 줄의 길이 상한(UTF-16 단위, 글자를 쪼개지 않는 자리에서 자른다). 이름·직함을 함께 써도 서른 자 안팎이라 두 배를 둔다.
 * 나눔펜글씨 32pt 로 60자는 쪽 너비를 넘어(약 840pt) 넣을 때 글자 크기를 줄인다(signature-place.ts) — 그보다 길면 서명으로 읽히지 않는다
 */
export const MAX_SIGNATURE_CHARS = 60;
/**
 * 서명 그림 하나의 화소 상한(넘으면 비율을 지켜 줄인다). 서명은 150pt 너비로 놓이므로 긴 변 4,000 화소면 약 1,900dpi 로 넉넉하다.
 * 최근 서명 셋이 세션 동안 붙잡는 그림 메모리를 묶는다: 화면용 bitmap 4MP × 4B = 16MiB 에 PNG 바이트를 더해 하나에 많아야 약 32MiB
 */
export const MAX_SIGNATURE_PIXELS = 4_000_000;

// ── 찾기(2단계 과제 13 — 화면 찾기에서 옮김. 4단계 B 의 엔진 줄 안 찾기가 함께 쓴다 — 스펙 5.5 "상한은 찾기와 같다") ──

/**
 * 일치 상한. "이"·"a" 같은 흔한 글자는 수십만 건이 될 수 있다 — 상태에 넣고 개수를 세고 이동하는 데 문제없는 크기이고,
 * 사람이 하나씩 넘겨 볼 수 있는 수를 훨씬 넘는다. 넘으면 "10,000건 이상"으로 보이고 검색을 멈춘다.
 * 엔진의 바꾸기(line-replace)는 쪽 하나의 곳을 이 수에서 자른다(truncated)
 */
export const MAX_FIND_MATCHES = 10_000;

// ── 기존 글 고치기(4단계 A — 스펙 2.1 "줄당 1,000자") ──

/** 고친 줄 하나의 글 길이 상한(UTF-16 단위, 글자를 쪼개지 않는 자리에서 자른다 — MAX_TEXT_BOX_CHARS 와 같은 셈) */
export const MAX_LINE_CHARS = 1000;

/**
 * 줄 서식 크기 배율의 값 검사 범위(4단계 B — 계획 D2). 원본 줄 첫 글자 크기에 곱하는 수다. 엔진의 겉 검사와 core 의 꼴 검사가 함께 쓴다.
 * 화면이 받는 크기(pt)는 fontSizeRangePt(스펙 [4, 400]pt)가 정한다 — 이 범위는 그보다 넓은 겉 울타리다
 */
export const LINE_SCALE_RANGE = [0.01, 100] as const;

/** 줄 입력 칸에서 글이 멈춘 뒤 미리 판정을 묻기까지(ms — 스펙 5.2 "약 300ms", 4단계 A 과제 13) */
export const LINE_JUDGE_DELAY_MS = 300;

/**
 * 줄을 끝낸 뒤 새 그림을 기다리는 상한(ms — 4단계 A 과제 13 수정 2). 편집은 이미 이력에 있으므로 넘으면 칸을 닫는다: 기다리는 동안은
 * 쓰는 중 문이 앱 전체를 묶는다. 쪽의 미리보기 기다림 표시·긴 기다림 문구(PREVIEW_LONG_WAIT_MS 10초)가 이어서 맡는다
 */
export const LINE_SETTLE_MAX_MS = 15_000;

/**
 * [바꾸기] 한 곳(4단계 B 과제 9 — 계획 D18, 스펙 5.5 "겹침이 상자 넓이의 절반 이상"): 지금 강조된 찾기 일치의 상자와 엔진 곳 상자의 겹친 넓이 ÷
 * 강조 상자 넓이가 이 값 이상인 곳만 고른다
 */
export const REPLACE_OVERLAP_MIN = 0.5;

/**
 * [바꾸기] 한 곳이 화면 밖(글자층이 내려간 쪽)의 지금 일치를 드러낸 뒤 그 쪽 글자층·강조가 생기기를 기다리는 상한과 살피는 간격(ms — 4단계 B 과제 11
 * 수정 1 I1). 넘으면 바꾸지 않고 까닭을 알린다
 */
export const REPLACE_REVEAL_WAIT_MS = 5_000;
export const REPLACE_REVEAL_POLL_MS = 50;
