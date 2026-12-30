// 사용자가 준 파일이 PDF 인지 열기 전에 가볍게 거른다(내용의 온전함은 엔진이 따로 판정한다).

export type FileRejection = "empty" | "not-pdf";

const HEAD_BYTES = 1024;
const SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

// PDF 규격은 서명이 앞 1024바이트 안에 있으면 받아들인다(앞에 덧붙은 쓰레기 허용).
export function looksLikePdf(head: Uint8Array): boolean {
  const limit = Math.min(head.length, HEAD_BYTES) - SIGNATURE.length;
  for (let start = 0; start <= limit; start++) {
    let matched = true;
    for (let k = 0; k < SIGNATURE.length; k++) {
      if (head[start + k] !== SIGNATURE[k]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

export function checkFile(input: {
  size: number;
  head: Uint8Array;
}): { ok: true } | { ok: false; reason: FileRejection } {
  if (input.size === 0) return { ok: false, reason: "empty" };
  if (!looksLikePdf(input.head)) return { ok: false, reason: "not-pdf" };
  return { ok: true };
}
