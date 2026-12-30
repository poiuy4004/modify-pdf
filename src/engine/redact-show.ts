// 가리기 찍기 다시 쓰기(5단계 B1 과제 3 — 계획 D7·개정 1 I15): 뺄 글자가 든 쪽 수준 찍기 명령마다 연산자 전체를 패치 하나로 통째로 다시 쓴다.
// 남은 코드는 16진 조각으로, 뺀 글자들의 전진 합 Σtx 는 그 자리의 TJ 숫자 n = −Σtx·1000/(크기·Th) 로 바꿔 남은 글자와 뒤 찍기의 원점을 지킨다.
// 뺀 글자 사이·이웃의 원래 숫자는 그 숫자와 더해 하나로, 이웃하지 않은 원래 숫자는 그 자리에 그대로. `'` 는 `T* [..] TJ`, `"` 는 `aw Tw ac Tc T* [..] TJ`.
// 숫자는 전체 정밀도로 적는다(num — 다시 읽으면 같은 수). 그래서 원점은 부동소수 오차 안에서 같다(시험은 1e-6).
// 안전하게 다시 쓸 수 없으면(폼 안·글자 목록이 찍기를 다 덮지 못함·믿을 수 없는 글자·세로쓰기·폭 모름·유한하지 않은 수) "unrewritable" —
// 과제 2 가 그런 쪽을 이미 막지만 여기서도 방어한다(과제 5 가 content-unreadable 로 바꾼다 — 개정 1 M11).
import type { Glyph, PageRead, ShowOp } from "./line-glyphs.ts";
import type { Patch } from "./line-patch.ts";
import { hexString, type ShowPiece } from "./text-show.ts";
import { advance } from "./line-glyph-state.ts";
import { num } from "./build-flatten-geom.ts";
import { tokenPatch } from "./line-keep-syntax.ts";
import { byteChars } from "./byte-chars.ts";

/** 다시 쓸 수 없음 — 부르는 쪽이 그 쪽을 막는다 */
class Unrewritable extends Error {}

/** 찍기 하나를 걸으며 TJ 배열 원소를 모은다: 남은 코드(이어진 것은 한 조각), 미뤄 둔 원래 숫자 합과 뺀 글자 전진 합 */
class TjBuilder {
  private readonly parts: string[] = [];
  private run: number[] = [];
  private numbers = 0;
  private removedTx = 0;
  private readonly scale: number;
  constructor(size: number, hScale: number) {
    this.scale = size * hScale;
  }
  keep(bytes: Uint8Array): void {
    this.flushNumber();
    for (const b of bytes) this.run.push(b);
  }
  number(value: number): void {
    this.numbers += value;
  }
  remove(tx: number): void {
    this.removedTx += tx;
  }
  /** 미뤄 둔 이동을 숫자 하나로. I15: Σtx 가 0 이면 보정 없음, 크기·Th 가 0 인데 Σtx 가 있으면 지킬 수 없다 */
  private flushNumber(): void {
    let n = this.numbers;
    if (this.removedTx !== 0) {
      if (this.scale === 0) throw new Unrewritable("크기·Th 가 0 이라 뺀 글자의 전진을 숫자로 갚을 수 없음");
      n += (-this.removedTx * 1000) / this.scale;
    }
    this.numbers = 0;
    this.removedTx = 0;
    if (!Number.isFinite(n)) throw new Unrewritable("보정 숫자가 유한하지 않음");
    if (n === 0) return;
    this.flushRun();
    this.parts.push(num(n));
  }
  private flushRun(): void {
    if (this.run.length > 0) this.parts.push(byteChars(hexString(Uint8Array.from(this.run))));
    this.run = [];
  }
  /** 배열 원소들(비면 빈 목록) */
  finish(): string[] {
    this.flushNumber();
    this.flushRun();
    return this.parts;
  }
}

/** 찍기 하나의 글자들을 조각 차례로 걷는다. 글자 목록이 문자열 조각을 빈틈없이 덮지 않으면 Unrewritable */
function walk(pieces: readonly ShowPiece[], glyphs: readonly Glyph[], remove: ReadonlySet<number>, out: TjBuilder): void {
  let gi = 0;
  pieces.forEach((p, i) => {
    if (p.kind === "number") return out.number(p.value);
    let offset = 0;
    while (offset < p.data.length) {
      const g = glyphs[gi++];
      if (g === undefined || g.piece !== i || g.offset !== offset) throw new Unrewritable("글자 목록이 찍기를 다 덮지 못함");
      if (!remove.has(g.k)) out.keep(p.data.subarray(offset, offset + g.unit.bytes));
      else {
        const w = g.font.width(g.unit);
        if (w === null) throw new Unrewritable("뺄 글자의 폭을 모름");
        out.remove(advance(w, g.state.size, g.state.tc, g.state.tw, g.state.hScale, g.font.isSpace(g.unit)));
      }
      offset += g.unit.bytes;
    }
  });
  if (gi !== glyphs.length) throw new Unrewritable("찍기에 없는 글자가 남음");
}

/** 찍기 하나의 새 글(연산자 전체를 대신한다) */
function rewriteOne(read: PageRead, s: number, show: ShowOp, remove: ReadonlySet<number>): string {
  const glyphs = read.glyphs.slice(show.first, show.first + show.count);
  const head = glyphs[0];
  if (head === undefined) throw new Unrewritable("글자 없는 찍기");
  for (const g of glyphs) {
    if (g.show !== s || g.inForm || g.bad !== null || g.font.vertical) throw new Unrewritable("믿을 수 없는 글자가 든 찍기");
  }
  const out = new TjBuilder(head.state.size, head.state.hScale);
  walk(show.pieces, glyphs, remove, out);
  const parts = out.finish();
  const tj = parts.length === 0 ? "" : `[${parts.join(" ")}] TJ`;
  if (show.op === "Tj" || show.op === "TJ") return tj;
  const { tw, tc } = head.state; // " 가 정한 값(글자 상태는 " 를 적용한 뒤)
  if (!Number.isFinite(tw) || !Number.isFinite(tc)) throw new Unrewritable("Tw·Tc 가 유한하지 않음");
  const move = show.op === "'" ? "T*" : `${num(tw)} Tw ${num(tc)} Tc T*`;
  return tj === "" ? move : `${move} ${tj}`;
}

/**
 * 뺄 글자(PageRead.glyphs 의 k)가 든 찍기 명령마다 그 명령의 [start, end) 를 덮는 패치 하나(D7). 빈 집합이면 [].
 * 뺄 글자가 폼 안(show < 0·inForm)이거나 목록에 없거나 그 찍기를 안전하게 다시 쓸 수 없으면 "unrewritable".
 * content 는 read 를 낸 바로 그 바이트(readPageContent 가 이은 쪽 내용)여야 한다 — 패치 자리가 ShowOp.start·end 다.
 */
export function rewriteShows(content: Uint8Array, read: PageRead, remove: ReadonlySet<number>): readonly Patch[] | "unrewritable" {
  const touched = new Set<number>();
  for (const k of remove) {
    const g = read.glyphs[k];
    if (g === undefined || g.k !== k || g.show < 0 || g.inForm || read.shows[g.show] === undefined) return "unrewritable";
    touched.add(g.show);
  }
  const patches: Patch[] = [];
  try {
    for (const s of [...touched].sort((a, b) => a - b)) {
      const show = read.shows[s]!;
      patches.push(tokenPatch(content, show.start, show.end, rewriteOne(read, s, show, remove)));
    }
  } catch (e) {
    if (e instanceof Unrewritable) return "unrewritable";
    throw e;
  }
  return patches;
}
