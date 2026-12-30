// 글꼴 이름 정리(1A-2 Task 4 수정 1차 C·D). 부분집합 접두(ABCDEF+)를 떼고, 한국어 이름이 EUC-KR 바이트를 Latin-1 로
// 읽은 꼴(예: 'ÈÞ¸Õ¸íÁ¶')이면 EUC-KR 로 다시 읽는다(Node 내장 TextDecoder 'euc-kr', fatal — 실패하면 그대로 둔다).
export const SUBSET_PREFIX = /^[A-Z]{6}\+/;
const euckr = new TextDecoder('euc-kr', { fatal: true });

export function fontDisplayName(name) {
  const bare = String(name ?? '').replace(SUBSET_PREFIX, '');
  if (!/[\x80-\xff]/.test(bare) || /[^\x00-\xff]/.test(bare)) return bare;
  try { return euckr.decode(Buffer.from(bare, 'latin1')); } catch { return bare; }
}

// 부분집합 접두(없으면 null).
export const subsetPrefix = (name) => String(name ?? '').match(SUBSET_PREFIX)?.[0].slice(0, 6) ?? null;
