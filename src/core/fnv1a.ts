// 동기 FNV-1a(5단계 B3 D25 ② — line-print.ts 의 사적 함수를 옮겨 함께 쓴다). 암호용이 아니다 — 열쇠·지문 구분용이다.
// 짧은 글(4자리 번호 등)은 해시를 낱낱이 대어 보면 되짚을 수 있으므로, 말에서 낸 해시는 말과 같게 다룬다(화면·로그·보고에 내지 않는다 — GC29).

/** FNV-1a 32비트(UTF-16 단위마다 두 바이트 — 낮은 바이트 먼저) */
export function fnv1a32(text: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    const u = text.charCodeAt(i);
    h = Math.imul(h ^ (u & 0xff), 0x01000193) >>> 0;
    h = Math.imul(h ^ (u >>> 8), 0x01000193) >>> 0;
  }
  return h;
}

const hex8 = (n: number): string => n.toString(16).padStart(8, "0");

/** 16진 16자: 씨앗 0x811c9dc5·0x01000193 으로 두 번 낸 32비트를 잇는다(줄·그리기 지문과 같은 꼴) */
export function fnv1aHex16(text: string): string {
  return hex8(fnv1a32(text, 0x811c9dc5)) + hex8(fnv1a32(text, 0x01000193));
}
