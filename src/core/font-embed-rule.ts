// 글꼴 삽입 허용 판정(4단계 C D17·G9). OS/2 표의 fsType 은 OpenType 명세(Microsoft OpenType OS/2 표 — fsType)의 비트 뜻을 따른다:
// 0x0002 제한(삽입 금지), 0x0004 미리보기·인쇄, 0x0008 편집 가능, 0x0100 부분 집합 금지, 0x0200 비트맵만. 0x0001 은 예약이라 무시한다.
// 1~3번 비트가 함께 서 있으면 가장 덜 막는 것을 따른다(명세: 가장 덜 제한적인 권한이 이긴다).

export type FontEmbedRefusal = "no-os2" | "restricted" | "preview-print" | "no-subset" | "bitmap-only" | "variable";

const RESTRICTED = 0x0002;
const PREVIEW_PRINT = 0x0004;
const EDITABLE = 0x0008;
const NO_SUBSETTING = 0x0100;
const BITMAP_ONLY = 0x0200;

const USAGE_BITS = RESTRICTED | PREVIEW_PRINT | EDITABLE;
const USAGE_MASK = 0x000f; // 버전 0~1 표는 4~15번 비트를 무시한다(명세)

const bitCount = (n: number): number => (n & 1) + ((n >> 1) & 1) + ((n >> 2) & 1) + ((n >> 3) & 1);

/**
 * fsType(OS/2 표가 없으면 null)·OS/2 표 버전·fvar 표 유무로 이 얼굴을 문서에 부분 글꼴로 넣어도 되는지.
 * 버전 0~2 는 가장 덜 막는 것이 이긴다. 버전 3 이상은 1~3번 비트가 서로 배타여야 하는데 둘 이상 서 있으면 깨진 표로 보고
 * 가장 많이 막는 쪽(restricted)으로 닫는다(안전 쪽 — 명세는 이 경우 앱 재량이라 했다). 버전 0~1 은 4~15번 비트를 무시한다.
 * 버전을 모르면 2(가장 덜 막는 것) 기본값.
 */
export function embedRule(fsType: number | null, hasFvar: boolean, os2Version = 2): "editable" | "installable" | FontEmbedRefusal {
  if (hasFvar) return "variable";
  if (fsType === null) return "no-os2";
  const bits = os2Version <= 1 ? fsType & USAGE_MASK : fsType;
  if (os2Version >= 3 && bitCount(bits & USAGE_BITS) > 1) return "restricted";
  const level = bits & EDITABLE ? "editable" : bits & PREVIEW_PRINT ? "preview-print" : bits & RESTRICTED ? "restricted" : "installable";
  if (level === "preview-print" || level === "restricted") return level;
  if (bits & NO_SUBSETTING) return "no-subset";
  if (bits & BITMAP_ONLY) return "bitmap-only";
  return level;
}
