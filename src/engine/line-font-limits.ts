// 폰트 읽기(line-font*·line-cmap*·line-tounicode·line-bcmap)의 처리 시간·메모리 상한 — 한 곳에 둔다.
// 상한을 넘으면 던지지 않고 "읽지 못함"으로 본다(ToUnicode 는 bad, 인코딩 CMap 은 cmap-unavailable, /W 는 폭 모름). 그 글자들은
// 뒤 과제에서 믿을 수 없음 표시를 받아 그 줄이 고칠 수 없는 줄이 된다.
// 근거(2026-12-21 측정, 일회용 스크립트): samples/ 58개 문서의 폰트 사전 806개(Type0 366·단순 365·Type3 75)와 설치본 bcmap 168개.
//   ToUnicode 스트림 최대 14,013바이트·항목 최대 3,095개(문서 하나의 합 최대 5,771개), codespace 범위 최대 1개,
//   내장 인코딩 CMap 0개, usecmap 1단계(archives 문서의 ToUnicode → Adobe-Korea1-UCS2),
//   /W 최대 원소 2,268개·구간 870개·펼친 CID 18,621개, bcmap 항목 최대 30,284개(Adobe-GB1-5)·codespace 범위 최대 5개(83pv-RKSJ-H).
//   (수정 2) Differences 배열 최대 257개·/Widths 최대 256개·문서 하나의 폰트 사전 최대 105개(govinfo 문서).
//   (수정 4) 이름 길이 최대 52(꼴 그대로, /BaseFont)·Differences 글리프 이름 17·/Registry·/Ordering 14, bfrange 목적값 2바이트·bfchar 6바이트,
//   문서 하나가 로더에 묻는 이름 최대 2개(archives 문서).
// 값은 이 최대들에 넉넉한 여유(대개 수십 배)를 두되, 넘는 입력이 엔진 워커를 수 초 넘게 잡지 않게 정했다.

/** CMap·ToUnicode 스트림을 푸는 상한. 측정 최대 14KB. 2바이트 코드 전부(65,536개)를 bfchar 로 적어도 약 1MB 다 */
export const CMAP_STREAM_LIMIT = 2 * 1024 * 1024;

/**
 * CMap·ToUnicode 표 하나의 항목 수(범위로 적은 것은 펼친 수, 덮어쓰기 포함). 측정 최대 30,284(bcmap)·3,095(ToUnicode).
 * 2바이트 코드 전부(65,536)를 두 번 적어도 들어간다. 이 상한 꽉 찬 ToUnicode 하나가 읽은 뒤 약 9MB(만드는 동안 약 18MB)다
 * (2026-12-21 측정 — 고치기 전 2^20 개에는 약 226MB).
 */
export const MAX_TABLE_ENTRIES = 1 << 17;

/**
 * 폰트 읽는 쪽(문서 하나) 전체가 담는 CMap·ToUnicode 항목 수의 합. 측정 최대는 문서 하나에 약 4만
 * (archives 문서: KSCms-UHC-H·Adobe-Korea1-UCS2 35,216 + ToUnicode). 네 문자 모음의 UCS2 를 모두(약 9만)와 큰 CMap 열 개(약 30만)를
 * 함께 써도 들어가는 값이고, 꽉 차도 약 40MB 다(항목 하나에 약 70바이트).
 * 표를 만드는 동안 센다 — 넣는 항목과 codespace 범위를 넣는 대로 빼고, 표가 끝내 실패해도(표 상한·받을 CMap 없음·codespace 상한)
 * 뺀 것은 남는다(수정 3). 남은 예산을 넘는 줄은 펼치지 않고 그 표만 실패한다 — 예산은 넣은 만큼만 줄고, 넣은 항목의 합이 곧 표를 만든 일이다
 * (수정 4). 이름으로 읽는 bcmap(usecmap 으로 받는 바탕 포함)도 같은 예산으로 넣는 대로 센다(수정 4).
 * 수정 4 뒤 다시 잰 문서 하나의 최대는 35,219 다(bcmap 의 codespace 범위도 세어 3 늘었다 — 14.9배 여유).
 */
export const MAX_READER_ENTRIES = 1 << 19;

/**
 * 폰트 읽는 쪽(문서 하나)이 CMap·ToUnicode 스트림을 푸는 바이트의 합. 성공·실패와 무관하게, 푸는 동안 센다 — 작게 압축된 스트림이 크게 풀리는
 * 것을 폰트마다 따로 두어 일을 곱하지 못하게(수정 3·4). 바닥나면 더 풀지 않는다. 측정 최대: ToUnicode 하나 14,013바이트, 문서 하나의 합
 * 81,620바이트(samsungsdi 문서) — 51배 여유. 스트림 상한(2MiB)의 두 배다.
 * 수정 4 에서 16MiB 를 줄였다: 푼 글은 모두 낱말로 나뉘고(2MiB 의 수 토큰에 약 190ms·약 200MB), 16MiB 를 꽉 채우면 그것만 2.5초였다.
 */
export const MAX_READER_DECODED_BYTES = 4 * 1024 * 1024;

/** CMap 하나의 codespace 범위 수. 측정 최대 5. split 은 바이트마다 같은 길이의 범위를 훑으므로 일의 양이 이 수에 비례한다 */
export const MAX_CODESPACE_RANGES = 256;

/** usecmap 을 따라가는 깊이. 측정 최대 1단계, 이론상 내장 CMap → 이름(V) → 이름(H) 의 2단계. 순환은 따로 막는다 */
export const MAX_USE_DEPTH = 4;

/** /W 의 구간 수(c [..] 하나 또는 c1 c2 w 하나가 한 구간). 측정 최대 870 */
export const MAX_W_SEGMENTS = 8192;

/** /W 의 배열 꼴 안에 적힌 폭 수의 합. 측정 최대 원소 2,268개(펼친 CID 18,621개) */
export const MAX_W_VALUES = 1 << 17;

/** 단순 폰트 Differences 배열의 길이. 측정 최대 257(이름 256 + 수). 코드 256개를 모두 다시 적어도 512 안쪽이다 — 넘으면 이름표 전체를 모른다 */
export const MAX_DIFFERENCES = 1024;

/** 이름 객체의 길이 상한(꼴 그대로의 글자 수, 앞의 "/" 포함). PDF 구현 한계는 이름 127바이트이고 #xx 로 적으면 그 세 배. 측정 최대 52 */
export const MAX_NAME_LENGTH = 384;

/** CIDSystemInfo 의 /Registry·/Ordering 문자열 길이 상한(꼴 그대로). 측정 최대 14 */
export const MAX_SHORT_STRING_LENGTH = 256;

/** bfrange 끝 값 하나 꼴의 목적값 바이트 수 상한. 측정 최대 2. 칸마다 이 글자열을 하나씩 만들므로 일·메모리가 (칸 수 × 길이)다 */
export const MAX_BF_RANGE_DST_BYTES = 32;

/** 읽는 쪽(문서 하나)이 로더에 물을 수 있는 서로 다른 CMap 이름 수(usecmap 사슬 포함). 측정 최대 2, 설치본 bcmap 168개 */
export const MAX_CMAP_NAMES = 32;

// ─ 글리프 윤곽(4단계 B 과제 12b — 줄의 잉크 상자). 근거(2026-12-23 측정, 일회용 스크립트): samples/ 58개 문서의 /FontFile2·/FontFile3
//   푼 크기 최대 809,301바이트(apple-applecareplus), 문서 하나의 합 최대 3,927,480바이트.

/** 폰트 프로그램 하나를 푸는 상한(측정 최대의 약 30배 — 통째로 내장한 CJK 폰트까지). 넘으면 그 폰트의 윤곽은 모름 */
export const FONT_PROGRAM_LIMIT = 24 * 1024 * 1024;

/** 폰트 읽는 쪽(문서 하나)이 폰트 프로그램을 푸는 바이트의 합(측정 최대의 약 17배). 바닥나면 더 풀지 않는다(윤곽 모름) */
export const MAX_READER_PROGRAM_BYTES = 64 * 1024 * 1024;

// ─ 글리프 윤곽을 fontkit 에 묻기 전의 일 예산(4단계 B 최종 검토 C1). fontkit 은 복합 글리프의 부품·CFF 서브루틴을 메모 없이·상한 없이 되부르므로
//   (설치본 src/glyph/TTFGlyph.js _getContours, src/glyph/CFFGlyph.js callsubr·callgsubr) 우리가 먼저 의존 그래프를 걸어 일을 센다
//   (line-font-ttf-gate.ts·line-font-cff-gate.ts). 일의 단위는 fontkit 이 글리프 하나를 읽으며 하는 일의 어림이다 — 근거와 잰 값은 그 두 파일.

/** TrueType 복합 글리프를 펼친 깊이(글리프 자신이 1). 넘으면 그 글리프는 모름 */
export const GLYPH_DEPTH_LIMIT = 16;

/** TrueType 글리프 하나를 펼친 구성 요소(글리프 자신과 펼친 부품 모두) 수 */
export const GLYPH_COMPONENTS_LIMIT = 1000;

/** TrueType 글리프 하나를 펼친 점 수(fontkit 이 점마다 객체를 만든다) */
export const GLYPH_POINTS_LIMIT = 100_000;

/** CFF 서브루틴 부름 깊이(Type2 charstring 규격의 상한 10) */
export const CFF_SUBR_DEPTH_LIMIT = 10;

/** CFF 피연산자 스택 길이(Type2 규격 48 — fontkit 은 연산 뒤 남는 피연산자를 비우지 않아 여유를 둔다). 넘으면 모름 */
export const CFF_STACK_LIMIT = 96;

// 근거(2026-12-23 측정, 일회용 스크립트 — samples/ 58개 문서의 내장 TrueType·CFF 395개, 글리프 1,576,626개 모두에 문을 돌림):
//   fontkit 이 읽는 글리프를 문이 막은 수 0, 글리프 하나의 일 최대 2,956, 폰트 하나(쓰지 않는 글리프까지 모두)의 합 최대 718,510, 문서 하나(모든
//   폰트의 모든 글리프)의 합 최대 1,537,705. fontkit 시간은 일 1 에 약 20~60ns(큰 단순 글리프·복합·서브루틴 사슬로 잼).

/** 글리프 하나의 일(단위) 상한(측정 최대의 약 338배 — 약 20~60ms) */
export const GLYPH_WORK_LIMIT = 1_000_000;

/** 폰트 프로그램 하나가 쓰는 일(단위)의 합(측정 최대의 약 11배 — 약 0.2~0.5초). 다 쓰면 그 폰트의 나머지 글리프는 모름 */
export const FONT_GLYPH_WORK_LIMIT = 8_000_000;

/** 폰트 읽는 쪽(문서 하나)의 모든 폰트가 나눠 쓰는 일의 합(측정 최대의 약 15.6배 — 약 0.5~1.4초). 다 쓰면 그 문서의 나머지 글리프는 모름 */
export const MAX_READER_GLYPH_WORK = 24_000_000;

/**
 * 글리프 윤곽 경계가 믿을 만한 범위(em — 글자 원점에서). 이것을 넘는 좌표(NaN·무한 포함)는 병적인 값으로 보고 그 글자의 윤곽을 모름으로 둔다 —
 * 줄 상자를 쓸모없게 부풀리지 않게. 측정: 본고딕·나눔 펜의 글리프는 −0.3~1.2em
 */
export const INK_MAX_EM = 4;

/**
 * cmap (3,1) 형식 4 에서 구간이 겹치는 표(드물다 — 정렬·겹치지 않은 표는 이분 탐색, 4단계 B 최종 검토 I2)를 PDF.js 의 첫 대응 규칙으로 선형으로
 * 훑을 때, 표 하나가 훑는 구간 수의 합(코드마다 메모하므로 다른 코드만 센다). 넘으면 그 표의 나머지 코드는 모름 — 구간 32,767개 표에서 약 60코드.
 */
export const CMAP31_SCAN_LIMIT = 2_000_000;
