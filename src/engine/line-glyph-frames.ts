// 쪽 수준 글자의 행렬(4단계 A 과제 5 — line-group.ts 에서 옮김, 5단계 B1 과제 2): 줄 묶기·잉크 상자와 가리기의 글자 판정 상자가 같은 셈을 쓴다.
// 찍기 명령 안에서는 글자 행렬이 평행 이동(펜)만 바뀌므로 선형 부분은 명령마다 하나 — 명령마다 한 번만 셈한다.
import type { Glyph, PageRead } from "./line-glyphs.ts";
import { mul } from "./line-glyph-state.ts";
import type { GlyphFrame } from "./line-ink.ts";

export class GlyphFrames {
  private readonly cache: (readonly [number, number, number, number] | undefined)[] = [];
  protected readonly read: PageRead;
  constructor(read: PageRead) { this.read = read; }
  /** 글자 행렬 × CTM 의 선형 부분(ShowOp.tm 은 읽을 때마다 새로 셈한다). 폼 안 글자면 null */
  of(g: Glyph): readonly [number, number, number, number] | null {
    if (g.show < 0) return null;
    let f = this.cache[g.show];
    if (f === undefined) {
      const op = this.read.shows[g.show]!;
      const m = mul(op.tm, op.ctm);
      this.cache[g.show] = f = [m[0], m[1], m[2], m[3]];
    }
    return f;
  }
  /** 잉크 상자에 쓰는 행렬들(글자 행렬 × CTM, 글자 행렬, CTM 의 선형 부분 — line-ink.ts 의 획 여유). 폼 안 글자면 null */
  inkFrame(g: Glyph): GlyphFrame | null {
    const frame = this.of(g);
    if (frame === null) return null;
    const op = this.read.shows[g.show]!;
    return { frame, tm: [op.tm[0], op.tm[1], op.tm[2], op.tm[3]], ctm: [op.ctm[0], op.ctm[1], op.ctm[2], op.ctm[3]] };
  }
}
