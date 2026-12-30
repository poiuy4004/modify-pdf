// 풀기 전 코드스트림 머리 읽기(5단계 B2 과제 1a — 계획 D39). 사전만 믿지 않고 풀개를 부르기 전에 크기·성분 수를 본다.
// JPEG 은 SOF0~SOF15 표지(ITU T.81 B.2.2), JPX 는 SIZ 의 성분 깊이와 COD/COC 의 웨이블릿 변환(ITU T.800 A.5.1·A.6.1·A.6.2)을 읽는다.
// JPX 의 크기·성분 수는 설치본 JpxImage.parseImageProperties 로 읽는다(image-decode.ts) — 여기서는 그것이 주지 않는 깊이·손실 여부만.
// 손실 여부는 정보용(9/7 웨이블릿이 하나라도 있으면 손실, 5/3 의 층 자르기는 보지 않는다) — 다시 쓰기 문턱은 과제 1b 가 화소로 잰다.

export interface JpegHeader { readonly width: number; readonly height: number; readonly comps: number }

const u16 = (b: Uint8Array, i: number): number => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);

/** SOI 앞의 쓸모없는 바이트를 건넌다(설치본 JpegStream 의 #skipUselessBytes 와 같다) */
export function skipToSoi(data: Uint8Array): Uint8Array {
  for (let i = 0; i < data.length - 1; i++) {
    if (data[i] === 0xff && data[i + 1] === 0xd8) return i > 0 ? data.subarray(i) : data;
  }
  return data;
}

/**
 * SOF 표지의 크기·성분 수. SOI 가 없거나 SOF 전에 SOS·끝이 오면 null.
 * 한계: 표지 사이의 쓰레기 바이트와 SOF 높이 0(DNL 로 높이를 뒤에 주는 꼴)은 받지 않는다(PDF.js 는 복구한다) — 안전 쪽(decode-failed)이다.
 */
export function jpegHeader(data: Uint8Array): JpegHeader | null {
  if (u16(data, 0) !== 0xffd8) return null;
  let i = 2;
  while (i + 1 < data.length) {
    if (data[i] !== 0xff) return null;
    const m = data[i + 1]!;
    if (m === 0xff) { i++; continue; } // 채움 바이트
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; } // 길이 없는 표지
    if (m === 0xd9 || m === 0xda) return null; // EOI·SOS 가 SOF 보다 먼저
    const len = u16(data, i + 2);
    if (len < 2) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (i + 9 >= data.length) return null;
      return { height: u16(data, i + 5), width: u16(data, i + 7), comps: data[i + 9]! };
    }
    i += 2 + len;
  }
  return null;
}

export interface JpxHeader {
  /** 성분마다의 깊이(비트) */
  readonly depths: readonly number[];
  /** 9/7 비가역 웨이블릿이 하나라도 있음(주 머리·타일 파트 머리의 COD 또는 COC) */
  readonly lossy: boolean;
}

/** COD·COC 표지 묶음의 변환이 9/7(비가역)인지. seg = Lxxx 자리 */
function irreversibleAt(data: Uint8Array, marker: number, seg: number, comps: number): boolean {
  if (marker === 0xff52) return data[seg + 11] === 0;
  if (marker === 0xff53) return data[seg + 2 + (comps >= 257 ? 2 : 1) + 1 + 4] === 0;
  return false;
}

/**
 * 주 머리(SOC 부터 첫 SOT 까지)의 SIZ·COD·COC 와 타일 파트 머리(SOT 부터 SOD 까지)의 COD·COC. 찾지 못하거나 표지가 깨졌으면 null.
 * 타일 파트는 SOT 의 Psot 로 건너뛴다(Psot 0 = 마지막 타일 파트, 거기서 멈춘다).
 */
export function jpxHeader(data: Uint8Array): JpxHeader | null {
  let i = 0;
  while (i + 3 < data.length && !(data[i] === 0xff && data[i + 1] === 0x4f && data[i + 2] === 0xff && data[i + 3] === 0x51)) i++;
  if (i + 3 >= data.length) return null;
  i += 2;
  let depths: number[] | null = null;
  let lossy = false;
  let tileEnd = -1; // 지금 타일 파트의 끝(타일 머리 안이 아니면 -1)
  while (i + 3 < data.length) {
    const marker = u16(data, i);
    if (marker === 0xffd9) break; // EOC
    if (marker === 0xff93) { // SOD — 타일 데이터를 건너 다음 타일 파트로
      if (tileEnd <= i) break;
      i = tileEnd;
      tileEnd = -1;
      continue;
    }
    if ((marker & 0xff00) !== 0xff00) return null;
    const len = u16(data, i + 2);
    if (len < 2) return null;
    const seg = i + 2; // Lxxx 자리
    if (marker === 0xff51) {
      const csiz = u16(data, seg + 36);
      depths = Array.from({ length: csiz }, (_, c) => ((data[seg + 38 + c * 3] ?? 0) & 0x7f) + 1);
    } else if (marker === 0xff90) {
      const psot = ((data[seg + 4] ?? 0) * 2 ** 24) + ((data[seg + 5] ?? 0) << 16) + ((data[seg + 6] ?? 0) << 8) + (data[seg + 7] ?? 0);
      tileEnd = psot === 0 ? -1 : i + psot;
    } else lossy ||= irreversibleAt(data, marker, seg, depths?.length ?? 0);
    i = seg + len;
  }
  return depths === null ? null : { depths, lossy };
}
