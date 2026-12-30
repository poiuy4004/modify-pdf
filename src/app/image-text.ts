// 그림 넣기(3단계 과제 14)의 화면 문구. 따옴표 안 글자는 계획·과제 요약 그대로이고, "(과제 14 가 정함)" 표시는 요약에 없어 같은 어조로 정한 것이다.

export const IMAGE_TOO_LARGE_TEXT = "그림 파일이 50MB 를 넘어 넣을 수 없습니다";
export const IMAGE_DAMAGED_TEXT = "그림 파일을 열지 못했습니다. 파일이 손상되었을 수 있습니다";
export const IMAGE_UNSUPPORTED_TEXT = "이 브라우저는 이 그림 형식을 열지 못합니다. 받는 형식: PNG, JPEG, WebP, GIF, BMP, AVIF";
/** 머리의 선언 화소가 풀기 상한(6,710만)을 넘음 — 디코딩 폭탄 막기(과제 14 가 정함) */
export const IMAGE_PIXELS_TEXT = "그림의 화소가 너무 많아(약 6,700만 화소 넘음) 넣을 수 없습니다";
/** 흰 바탕을 지우니 남는 것이 없음(서명 그림 — 과제 17 이 정함) */
export const IMAGE_EMPTY_TEXT = "흰 바탕을 지우니 남는 것이 없습니다. 「흰 바탕 지우기」를 끄거나 다른 그림을 골라 주세요";
/** 변환이 시간 상한을 넘어 멈춤(과제 14 가 정함) */
export const IMAGE_TIMEOUT_TEXT = "그림을 여는 데 너무 오래 걸려 멈췄습니다. 다시 넣어 보세요";
/** 넣는 중에 또 넣으려 함(과제 14 가 정함) */
export const IMAGE_BUSY_TEXT = "그림을 넣는 중입니다. 끝난 뒤 다시 넣어 주세요";
/** 10초가 넘을 때 보이는 문구(과제 14 가 정함) */
export const IMAGE_LONG_WAIT_TEXT = "그림을 읽는 데 시간이 걸리고 있습니다";
/** 취소했을 때 읽는 글(과제 14 가 정함) */
export const IMAGE_CANCELLED_TEXT = "그림 넣기를 취소했습니다";
/** 넣는 사이 대상 쪽이 지워졌다(과제 14 검토 Minor 2) */
export const IMAGE_PAGE_GONE_TEXT = "넣으려던 쪽이 없어져 그림을 넣지 못했습니다";
/** 끌어 오는 파일이 모두 그림일 때 놓기 틀의 문구(과제 14 가 정함) */
export const IMAGE_DROP_TEXT = "여기에 놓으면 그림을 넣습니다";
/** 문서가 열려 있고 끄는 파일의 형식을 끄는 동안 알 수 없을 때(MIME 이 빈 HEIC 등 — 놓은 뒤 이름으로 가른다; 과제 14 판정 4) */
export const UNKNOWN_DROP_TEXT = "여기에 놓으면 PDF 는 바꿔 열고 그림은 쪽에 넣습니다";
export const IMAGE_RATIO_HINT = "Shift 를 누른 채 끌면 비율을 풀 수 있습니다";

/** 읽는 중 상태 알림. 여럿이면 지금 몇 번째인지(n/N) */
export function imageReadingText(index: number, total: number): string {
  return total > 1 ? `그림을 읽는 중 (${index + 1}/${total})` : "그림을 읽는 중";
}

export function downscaledText(width: number, height: number): string {
  return `그림이 커서 ${width}×${height} 화소로 줄여 넣었습니다`;
}

export function downscaledFromText(width: number, height: number): string {
  return `원래 ${width}×${height} 화소를 줄여 넣었습니다`;
}

/** 여럿 가운데 한 파일의 오류: 파일 이름을 앞에 붙인다 */
export function fileErrorText(name: string, message: string, many: boolean): string {
  return many ? `${name}: ${message}` : message;
}
