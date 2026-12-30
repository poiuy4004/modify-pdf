// 쪽 수준 찍기 명령의 기록(PageRead.shows 의 원소, 4단계 A 과제 4 수정 1). 명령 하나가 조각마다 형식화 배열 넷과 표기 정보를 잡으므로
// (text-show.ts parseShow) 해석 중에 만든 조각은 버리고, 뒤 과제가 처음 pieces 를 읽을 때 같은 바이트에서 다시 풀어 그 뒤로는 같은 객체를
// 돌려준다(splicePiece 의 표기 정보가 조각 객체에 묶여 있으므로 같은 객체여야 한다). tm 도 저장하지 않고 tlm·펜으로 셈한다.
// 전제: 넘겨받은 쪽 내용 배열은 아무도 제자리에서 고치지 않는다(편집은 applyPatches 처럼 새 배열을 만든다). 고치면 다시 푼 조각이 해석 때와 달라진다.
import type { Matrix } from "../core/coords.ts";
import { parseShow, type ShowPiece } from "./text-show.ts";
import { textMatrix } from "./line-glyph-state.ts";
import type { ShowOp } from "./line-glyphs.ts";

/** 기록을 만들 때 넘기는 값(pen 은 명령 직전의 펜, bytes 는 이 명령이 든 쪽 내용 — 쪽 전체가 나눠 쓴다) */
export interface ShowFields {
  readonly op: ShowOp["op"];
  readonly start: number;
  readonly end: number;
  readonly operand: readonly [number, number];
  readonly first: number;
  readonly block: number;
  readonly tlm: Matrix;
  readonly ctm: Matrix;
  readonly pen: number;
  readonly bytes: Uint8Array;
}

export class ShowRecord implements ShowOp {
  readonly op: ShowOp["op"];
  readonly start: number;
  readonly end: number;
  readonly operand: readonly [number, number];
  readonly first: number;
  count = 0;
  readonly block: number;
  readonly tlm: Matrix;
  readonly ctm: Matrix;
  private readonly pen: number;
  private readonly bytes: Uint8Array;
  private parsed: readonly ShowPiece[] | null = null;

  constructor(f: ShowFields) {
    this.op = f.op;
    this.start = f.start;
    this.end = f.end;
    this.operand = f.operand;
    this.first = f.first;
    this.block = f.block;
    this.tlm = f.tlm;
    this.ctm = f.ctm;
    this.pen = f.pen;
    this.bytes = f.bytes;
  }

  get tm(): Matrix {
    return textMatrix({ tlm: this.tlm, pen: this.pen });
  }

  get pieces(): readonly ShowPiece[] {
    // 해석 때 이미 한 번 풀린 자리이므로 null 이 될 수 없다
    this.parsed ??= parseShow(this.bytes, this.operand[0], this.operand[1])!;
    return this.parsed;
  }
}
