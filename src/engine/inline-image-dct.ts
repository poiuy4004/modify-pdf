// DCT(JPEG) 인라인 그림의 끝 찾기(5단계 B2 과제 3 — 계획 D32, 개정 1 I6). 데이터 안에 `EI ` 가 들어 있어도 PDF.js 와 같은 EI 를 고르려고
// 설치본 pdfjs-dist 6.5.438 의 pdf.worker.mjs `findDCTDecodeInlineStreamEnd`(10221행~)와 `inlineStreamSkipEI`(10313행~)를 옮겼다:
//  - 0xFF 뒤 표지 바이트를 본다. 0x00 은 넘김, 0xFF 는 한 칸 되돌림, 0xD9(EOI)면 멈춘다.
//  - 길이를 가진 표지(SOFn·DHT·DAC·SOS·DQT·DNL·DRI·DHP·EXP·APPn·COM)는 두 바이트 길이를 읽어 길이가 2 보다 크면 (길이 - 2) 만큼 건너뛰고,
//    아니면 두 칸 되돌린다(PDF.js Stream.getUint16·skip 과 같게 — 끝에서 못 읽은 바이트는 위치를 옮기지 않는다).
//  - EOI 를 찾으면 그 뒤에서 처음 나오는 `E` `I` 까지를 그림으로 본다(inline-image-ei.ts — PDF.js 와 다르게 두는 곳도 거기 적었다).
//    EOI 가 없으면 기본 끝 찾기로 넘긴다.
// PDF.js 와 다르게 두는 곳(읽지 못함으로 — ContentSyntaxError. 이 토크나이저를 쓰는 모든 기능에서 그 쪽이 읽지 못함이 된다):
//  - 스트림 끝에 걸린 표지 머리(`FF C0` 로 끝남)에서 PDF.js 는 같은 자리를 끝없이 되풀이한다. 나아가지 못하면 막는다.
import { ContentSyntaxError } from "./content-syntax-error.ts";
import { skipToEi } from "./inline-image-ei.ts";

const FF = 0xff;
const EOI = 0xd9;

/** 길이 두 바이트가 뒤따르는 표지(PDF.js 의 case 목록 그대로) */
const WITH_LENGTH: ReadonlySet<number> = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf, 0xc4, 0xcc, 0xda, 0xdb, 0xdc, 0xdd, 0xde, 0xdf,
  0xe0, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xeb, 0xec, 0xed, 0xee, 0xef, 0xfe,
]);

/** start 부터 EOI 를 찾아 그 다음 자리. 못 찾으면 -1(나아가지 못하는 꼴은 던진다) */
function afterEoi(bytes: Uint8Array, start: number): number {
  let pos = start;
  const byte = (): number => (pos < bytes.length ? (bytes[pos++] as number) : -1);
  for (let b = byte(); b !== -1; b = byte()) {
    if (b !== FF) continue;
    const markerAt = pos - 1;
    const marker = byte();
    if (marker === EOI) return pos;
    if (marker === FF) pos--;
    else if (WITH_LENGTH.has(marker)) {
      const b0 = byte(), b1 = byte();
      const length = b0 === -1 || b1 === -1 ? -1 : (b0 << 8) + b1;
      if (length > 2) pos += length - 2;
      else {
        pos -= 2;
        if (pos <= markerAt) throw new ContentSyntaxError("DCT 인라인 그림의 표지 머리가 스트림 끝에 걸림");
      }
    }
  }
  return -1;
}

/**
 * DCT 인라인 그림의 끝: EI 다음 자리(EI 낱말 시작은 그 두 바이트 앞). start 는 데이터 첫 바이트(`ID` 뒤 공백 다음).
 * EOI 를 못 찾으면 null(부르는 쪽이 기본 끝 찾기로). spend 로 지나간 바이트 수를 알린다.
 */
export function findDctEnd(bytes: Uint8Array, start: number, spend: (units: number) => void): number | null {
  const eoi = afterEoi(bytes, start);
  spend((eoi < 0 ? bytes.length : Math.min(eoi, bytes.length)) - start);
  if (eoi < 0) return null;
  return skipToEi(bytes, eoi, "DCT", spend);
}
