// 인라인 그림(BI … ID <바이트> EI)의 끝 찾기. 바이트 안에 EI 비슷한 글자가 있을 수 있어 규칙이 필요하다.
// 규칙은 설치본 pdfjs-dist 6.5.438 의 pdf.worker.mjs `findDefaultInlineStreamEnd`(10130행~)와
// `findASCII85/ASCIIHexDecodeInlineStreamEnd` 를 직접 읽고 맞췄다:
//  - `E` `I` 다음이 공백(SPACE·LF·CR)이면 후보다. EI 앞 공백은 요구하지 않는다(규격은 권장만 한다).
//  - 후보 뒤 15바이트는 인쇄 가능 ASCII 이거나 LF·CR·NUL 이어야 한다(NUL 은 뒤가 NUL 이 아닐 때만).
//  - 이어지는 최대 75바이트를 읽어 처음 나오는 연산자가 아는 연산자이고 피연산자 수가 맞아야 한다(아니면 다음 연산자를 본다).
//  - 끝까지 못 찾으면 마지막 후보를 쓰고, 후보도 없으면 오류다.
// ASCII85(`~`)·ASCIIHex(`>`)·DCT(EOI) 필터는 PDF.js 처럼 종료 표지 뒤의 첫 EI 를 쓰고(inline-image-ei.ts·inline-image-dct.ts — 5단계 B2 과제 3, D32),
// 표지가 없으면 위 기본 규칙으로 처음부터 찾는다.
import { ContentSyntaxError } from "./content-syntax-error.ts";
import { findDctEnd } from "./inline-image-dct.ts";
import { skipToEi } from "./inline-image-ei.ts";

const E = 0x45;
const I = 0x49;
const SPACE = 0x20;
const LF = 0x0a;
const CR = 0x0d;
const NUL = 0x00;
const PEEK = 15;
const LEX_WINDOW = 5 * PEEK;

/** 설치본 pdf.worker.mjs 의 EvaluatorPreprocessor.opMap(37883행~)에서 옮긴 연산자별 피연산자 수: [개수, 가변 여부] */
const FIXED: Record<string, number> = {
  w: 1, J: 1, j: 1, M: 1, d: 2, ri: 1, i: 1, gs: 1, q: 0, Q: 0, cm: 6, m: 2, l: 2, c: 6, v: 4, y: 4, h: 0, re: 4,
  S: 0, s: 0, f: 0, F: 0, "f*": 0, B: 0, "B*": 0, b: 0, "b*": 0, n: 0, W: 0, "W*": 0, BT: 0, ET: 0, Tc: 1, Tw: 1,
  Tz: 1, TL: 1, Tf: 2, Tr: 1, Ts: 1, Td: 2, TD: 2, Tm: 6, "T*": 0, Tj: 1, TJ: 1, "'": 1, '"': 3, d0: 2, d1: 6, CS: 1,
  cs: 1, G: 1, g: 1, RG: 3, rg: 3, K: 4, k: 4, sh: 1, BI: 0, ID: 0, EI: 1, Do: 1, MP: 1, DP: 2, BMC: 1, BDC: 2,
  EMC: 0, BX: 0, EX: 0,
};
const VARIABLE: Record<string, number> = { SC: 4, SCN: 33, sc: 4, scn: 33 };

function isCommand(word: string): boolean {
  return Object.hasOwn(FIXED, word) || Object.hasOwn(VARIABLE, word);
}

/** 앞 바이트를 읽은 토큰: 연산자는 단어, 피연산자는 null. 끝까지 못 읽었으면 거기까지 */
export type Lookahead = (bytes: Uint8Array) => readonly (string | null)[];

/**
 * PDF.js 규칙 그대로: 처음 나오는 연산자의 피연산자 수가 맞으면 받아들이고, 안 맞으면 피연산자 수를 0 으로
 * 되돌려 다음 연산자를 본다. 모르는 연산자나 읽을 것이 없어지면 거부한다.
 */
function acceptsTokens(tokens: readonly (string | null)[]): boolean {
  let numArgs = 0;
  for (const token of tokens) {
    if (token === null) {
      numArgs++;
      continue;
    }
    if (!isCommand(token)) return false;
    const variable = Object.hasOwn(VARIABLE, token);
    const expected = (variable ? VARIABLE[token] : FIXED[token]) as number;
    if (variable ? numArgs <= expected : numArgs === expected) return true;
    numArgs = 0;
  }
  return false;
}

/** 후보 EI 뒤의 바이트가 15바이트 검사를 통과하는가(싸다) */
function peekLooksLikeContent(bytes: Uint8Array, from: number): boolean {
  const end = Math.min(bytes.length, from + PEEK);
  for (let i = from; i < end; i++) {
    const ch = bytes[i] as number;
    // NUL 은 뒤가 NUL 이 아닐 때만 받는다. 창(15바이트) 밖의 바이트는 보지 않는다(전과 같은 규칙)
    if (ch === NUL && (i + 1 >= end || bytes[i + 1] !== NUL)) continue;
    if (ch !== LF && ch !== CR && (ch < SPACE || ch > 0x7f)) return false;
  }
  return true;
}

/**
 * 그림 하나의 끝을 찾을 때 뒤를 토큰으로 읽어 보는(비싼) 후보 수 상한. 넘으면 끝을 정하지 못한 것으로 본다(그 쪽 unknown).
 * 실제 그림 바이트에서 비싼 후보가 되려면 `EI`+공백 뒤 15바이트가 모두 인쇄 가능해야 해서 이진 데이터에서는 거의 없다.
 * 후보마다 최대 75바이트를 읽으므로 그림 하나의 이 작업은 약 77KB 로 묶인다(검토 N10: 4MiB 가 후보로 가득한 입력).
 */
export const INLINE_IMAGE_MAX_LEXED_CANDIDATES = 1024;
/**
 * 스트림 하나 전체에서 토큰으로 읽어 보고 거절한 후보 수 상한. 그림마다 상한 바로 아래만큼 거절될 후보를 둔 그림을
 * 수천 개 이어 붙이면 그림당 상한만으로는 4MiB 스트림에서 약 25배(75바이트 창 / 3바이트 간격)를 다시 읽게 된다.
 * 넘으면 그 쪽 unknown. 약 1.2MB 를 다시 읽는 양. 받아들인 후보(그림마다 하나)는 세지 않는다 — 작은 인라인 그림을
 * 수만 개 쓰는 정상 쪽(글자를 그림으로 찍는 문서)이 걸리지 않게.
 */
export const INLINE_IMAGE_MAX_REJECTED_PER_STREAM = 16 * 1024;
/**
 * 스트림 하나에서 DCT 표지 걷기(EOI 찾기)에 쓸 수 있는 바이트 합 = 스트림 길이 × 이 배수 + 아래 여유. 넘으면 그 쪽 unknown.
 * EOI 가 있는 정상 그림들은 서로 겹치지 않는 범위를 걸어 합이 스트림 길이를 넘지 않는다. EOI 가 없는 그림은 남은 스트림 끝까지 걷고
 * 기본 규칙으로 넘어가므로, 그런 그림이 많으면 제곱 시간이 된다(검토 C1) — 그 꼴을 이 상한으로 끊는다.
 */
export const INLINE_DCT_WALK_FACTOR = 2;
export const INLINE_DCT_WALK_SLACK = 1024 * 1024;
/** 싼 검사만 하며 지나간 바이트를 이만큼마다 알린다(마감 확인 기회) */
const SPEND_CHUNK = 16 * 1024;

/**
 * 내용 스트림 하나에서 인라인 그림들의 끝을 찾는다. 스트림마다 하나씩 만든다.
 * - 한 일의 양(바이트)을 spend 로 알린다. 부르는 쪽은 그때 마감을 확인할 수 있다(던지면 그대로 올라간다).
 * - 같은 시작 위치의 찾기 결과와 종료 표지 위치를 기억한다. ASCII85 그림이 많고 표지가 멀리 하나만 있으면
 *   전에는 그림마다 표지까지(그리고 표지 뒤 끝까지) 다시 훑어 스트림 길이의 제곱으로 느려졌다.
 */
export class InlineImageFinder {
  private readonly bytes: Uint8Array;
  private readonly lookahead: Lookahead;
  private readonly spend: (units: number) => void;
  /** scanForEnd(from) 의 결과(후보 없음은 -1) */
  private readonly ends = new Map<number, number>();
  /** 표지 바이트 → 마지막으로 찾은 구간 [from, at]: from 이상 at 이하의 시작에서는 답이 at(없으면 -1)이다 */
  private readonly markers = new Map<number, { from: number; at: number }>();
  /** 이 스트림에서 지금까지 토큰으로 읽어 보고 거절한 후보 수 */
  private rejectedInStream = 0;
  /** 이 스트림에서 지금까지 DCT 표지 걷기에 쓴 바이트 */
  private dctWalked = 0;

  constructor(bytes: Uint8Array, lookahead: Lookahead, spend: (units: number) => void) {
    this.bytes = bytes;
    this.lookahead = lookahead;
    this.spend = spend;
  }

  /** 종료 표지(`~` 또는 `>`) 다음 위치. 없으면 -1 */
  private afterMarker(from: number, marker: number): number {
    const known = this.markers.get(marker);
    if (known !== undefined && known.from <= from && (known.at < 0 || from <= known.at)) {
      return known.at < 0 ? -1 : known.at + 1;
    }
    const at = this.bytes.indexOf(marker, from);
    this.spend((at < 0 ? this.bytes.length : at) - from);
    this.markers.set(marker, { from, at });
    return at < 0 ? -1 : at + 1;
  }

  /** from 이후에서 EI 후보를 찾아 그 다음 위치(EI 끝)를 준다. 후보가 없으면 -1 */
  private scanForEnd(from: number): number {
    const known = this.ends.get(from);
    if (known !== undefined) return known;
    const { bytes } = this;
    let lastCandidate = -1;
    let lexed = 0;
    let reported = from;
    let result = -1;
    for (let k = from; k + 1 < bytes.length; k++) {
      if (k - reported >= SPEND_CHUNK) {
        this.spend(k - reported);
        reported = k;
      }
      if (bytes[k] !== E || bytes[k + 1] !== I) continue;
      const after = bytes[k + 2];
      if (after === undefined) {
        result = k + 2; // 스트림 끝의 EI
        break;
      }
      if (after !== SPACE && after !== LF && after !== CR) continue;
      lastCandidate = k + 2;
      if (!peekLooksLikeContent(bytes, k + 3)) continue;
      if (k + 3 >= bytes.length) {
        result = k + 2; // 뒤에 읽을 것이 없다
        break;
      }
      if (++lexed > INLINE_IMAGE_MAX_LEXED_CANDIDATES) throw new ContentSyntaxError("인라인 그림의 끝 후보가 너무 많음");
      this.spend(LEX_WINDOW);
      if (acceptsTokens(this.lookahead(bytes.subarray(k + 3, k + 3 + LEX_WINDOW)))) {
        result = k + 2;
        break;
      }
      if (++this.rejectedInStream > INLINE_IMAGE_MAX_REJECTED_PER_STREAM) {
        throw new ContentSyntaxError("인라인 그림의 끝 후보가 스트림 전체에서 너무 많음");
      }
    }
    if (result < 0) result = lastCandidate;
    this.spend(Math.max(0, (result < 0 ? bytes.length : result) - reported));
    this.ends.set(from, result);
    return result;
  }

  /**
   * dataStart 는 `ID` 바로 다음 위치. 반환값은 EI 다음 위치.
   * filter 는 헤더의 /F 또는 /Filter 값의 이름(배열이면 첫 원소 — PDF.js 와 같다, 없으면 null).
   */
  findEnd(dataStart: number, filter: string | null): number {
    // ID 뒤의 공백 한 바이트는 데이터가 아니다
    const start = dataStart + 1;
    if (filter === "DCT" || filter === "DCTDecode") {
      // EOI 가 없으면 PDF.js 처럼 처음부터 기본 규칙으로 찾는다
      const dct = findDctEnd(this.bytes, start, (units) => this.spendDct(units));
      if (dct !== null) return dct;
    } else {
      const marker = filter === "A85" || filter === "ASCII85Decode" ? 0x7e : filter === "AHx" || filter === "ASCIIHexDecode" ? 0x3e : -1;
      const after = marker < 0 ? -1 : this.afterMarker(start, marker);
      // 표지를 찾았으면 그 뒤의 첫 EI(PDF.js inlineStreamSkipEI), 없으면 기본 규칙
      if (after >= 0) return skipToEi(this.bytes, after, marker === 0x7e ? "ASCII85" : "ASCIIHex", this.spend);
    }
    const end = this.scanForEnd(start);
    if (end >= 0) return end;
    throw new ContentSyntaxError("인라인 그림에 EI 가 없음");
  }

  /** DCT 표지 걷기의 일을 세고 상한(INLINE_DCT_WALK_*)을 넘으면 던진다 */
  private spendDct(units: number): void {
    this.dctWalked += units;
    if (this.dctWalked > this.bytes.length * INLINE_DCT_WALK_FACTOR + INLINE_DCT_WALK_SLACK) {
      throw new ContentSyntaxError("DCT 인라인 그림의 EOI 찾기가 스트림 전체에서 너무 많음");
    }
    this.spend(units);
  }
}
