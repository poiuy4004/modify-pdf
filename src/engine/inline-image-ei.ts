// 종료 표지(DCT 의 EOI, ASCII85 의 `~`, ASCIIHex 의 `>`) 뒤에서 인라인 그림의 `EI` 를 찾는다(5단계 B2 과제 3 — 계획 D32).
// 설치본 pdfjs-dist 6.5.438 의 pdf.worker.mjs `inlineStreamSkipEI`(10313행~)의 상태 기계를 옮겼다: 뒤를 검사하지 않고 처음 나오는 `E` `I` 를 쓴다
// (E 다음 바이트가 I 가 아니면 처음으로 — 그래서 `EEI` 는 맞지 않는다).
// PDF.js 와 다르게 두는 곳(읽지 못함으로 — ContentSyntaxError. 이 토크나이저를 쓰는 모든 기능에서 그 쪽이 읽지 못함이 된다):
//  - PDF.js 는 `EI` 뒤 한 바이트를 무엇이든 삼킨다. 그 바이트가 공백이 아니면(`EIQ`) 두 해석기가 다음 연산자를 다르게 읽으므로 막는다.
//  - 표지 뒤에 `EI` 가 없으면 PDF.js 는 스트림 끝까지를 그림으로 삼킨다. 같은 꼴로 낼 수 없어 막는다.
import { ContentSyntaxError } from "./content-syntax-error.ts";

const E = 0x45;
const I = 0x49;

/** PDF 공백 문자(ISO 32000-1 7.2.2) */
function isPdfSpace(b: number): boolean {
  return b === 0x00 || b === 0x09 || b === 0x0a || b === 0x0c || b === 0x0d || b === 0x20;
}

/** from(표지 다음 자리)부터 처음 나오는 `EI` 의 다음 자리. what 은 오류 문구용. spend 로 지나간 바이트 수를 알린다 */
export function skipToEi(bytes: Uint8Array, from: number, what: string, spend: (units: number) => void): number {
  let state = 0;
  for (let k = from; k < bytes.length; k++) {
    const ch = bytes[k] as number;
    if (state === 0) state = ch === E ? 1 : 0;
    else if (ch === I) {
      spend(k + 1 - from);
      const after = bytes[k + 1];
      if (after !== undefined && !isPdfSpace(after)) throw new ContentSyntaxError(`${what} 인라인 그림의 EI 뒤가 공백이 아님`);
      return k + 1;
    } else state = 0;
  }
  spend(bytes.length - from);
  throw new ContentSyntaxError(`${what} 인라인 그림의 종료 표지 뒤에 EI 가 없음`);
}
