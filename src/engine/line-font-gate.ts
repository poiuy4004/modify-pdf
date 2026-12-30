// 글리프 윤곽을 fontkit 에 묻기 전의 문(4단계 B 최종 검토 C1)이 함께 쓰는 것: 폰트 하나의 일 예산과 "확실하지 않음" 표시.
// 문은 글리프 번호마다 한 번 열린다(line-font-program.ts memoBoxes). 열리면(true) 그 글리프를 fontkit 에 묻고, 닫히면(false) 그 글리프는 모름이다.
// 걷기 자체가 읽은 일도 예산에서 뺀다 — 실패한 걷기를 되풀이해 일을 곱하지 못하게. 예산이 바닥나면 그 폰트의 나머지 글리프는 모두 모름이다.
import type { Budget } from "./line-cmap-table.ts";
import { FONT_GLYPH_WORK_LIMIT, GLYPH_WORK_LIMIT } from "./line-font-limits.ts";

/** 글리프 번호 → fontkit 에 물어도 되는가 */
export type GlyphGate = (gid: number) => boolean;

/** 걷기가 확실하지 않은 곳(파일 밖 읽기·순환·상한·모르는 연산자)을 만났다 — 그 글리프는 모름 */
export class Unsure extends Error {
  constructor() {
    super("unsure");
  }
}

/** 폰트 하나의 일 예산. reader: 문서 하나의 모든 폰트가 나눠 쓰는 예산(ReaderWork.glyphs — 함께 뺀다) */
export class FontWork {
  private spent = 0;
  private readonly max: number;
  private readonly reader: Budget | undefined;
  constructor(max = FONT_GLYPH_WORK_LIMIT, reader?: Budget) {
    this.max = max;
    this.reader = reader;
  }

  /** 이 폰트가 쓴 일 */
  get used(): number {
    return this.spent;
  }

  /** 일을 뺀다. 어느 쪽이든 바닥나면 Unsure */
  spend(n: number): void {
    this.spent += n;
    if (this.reader !== undefined) this.reader.used += n;
    if (this.spent > this.max || (this.reader !== undefined && this.reader.used > this.reader.max)) throw new Unsure();
  }

  get exhausted(): boolean {
    return this.spent >= this.max || (this.reader !== undefined && this.reader.used >= this.reader.max);
  }

  /**
   * 걷기 하나를 문으로: walk 가 fontkit 이 할 일(단위)을 돌려주면, 글리프 상한과 남은 예산 안일 때만 열고 그 일을 뺀다.
   * walk 가 Unsure 를 던지거나 상한을 넘으면 닫는다(다른 예외는 우리 코드의 잘못이라 그대로 던진다)
   */
  gate(walk: (gid: number) => number): GlyphGate {
    return (gid) => {
      if (this.exhausted) return false;
      try {
        const work = walk(gid);
        if (!(work <= GLYPH_WORK_LIMIT)) return false;
        this.spend(work);
        return true;
      } catch (e) {
        if (e instanceof Unsure) return false;
        throw e;
      }
    };
  }
}

/** 큰 수를 더할 때 넘침 대신 상한 근처에 머문다(지수로 펼친 수가 무한이 되지 않게) */
export const capped = (a: number, b: number): number => Math.min(a + b, Number.MAX_SAFE_INTEGER);
