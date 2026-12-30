// TrueType 글리프의 문(4단계 B 최종 검토 C1): fontkit 에 윤곽을 묻기 전에 glyf 의 복합 그래프를 우리가 걷는다.
// 설치본 @cantoo/fontkit 2.0.12 src/glyph/TTFGlyph.js 확인:
//  - _decode: loca.offsets[id] === loca.offsets[id + 1] 이면 데이터 없음(윤곽 없음 — 둘 다 undefined 인 표 밖 번호 포함). 아니면 glyf 표 자리 +
//    offsets[id] 에서 머리(int16 윤곽 수 + 상자 4개)를 읽고, 윤곽 수 > 0 이면 _decodeSimple, < 0 이면 _decodeComposite, 0 이면 아무것도 없다.
//  - _decodeSimple: 끝점 윤곽 수 개(uint16) → 명령 길이(uint16)와 그만큼의 바이트 → 깃발(REPEAT 이면 다음 바이트만큼 되풀이 — 끝점 + 1 을
//    넘을 수 있고 넘친 만큼 점이 더 생긴다) → x·y. 점마다 endPtsOfContours.indexOf(i)(윤곽 수 × 점 수).
//  - _decodeComposite: 깃발(uint16)·부품 번호(uint16)·이동(ARG_1_AND_2_ARE_WORDS 면 int16 둘, 아니면 int8 둘)·배율(WE_HAVE_A_SCALE 2바이트,
//    X_AND_Y 4, TWO_BY_TWO 8)을 MORE_COMPONENTS 가 꺼질 때까지.
//  - _getContours: 부품마다 _getBaseGlyph(번호)._getContours() 를 메모 없이·깊이 상한 없이 다시 부르고 점을 하나씩 옮겨 담는다.
// 그래서 fontkit 의 일 = 펼친 트리의 마디마다 (머리 + 부품 읽기 + 잎이면 끝점·명령·깃발·좌표·indexOf) + 부모로 옮겨 담는 점. 우리는 같은 표
// 자리(fontkit 이 푼 loca 표·표 디렉터리의 glyf 자리·fontkit 의 스트림 바이트)에서 읽어, 글리프마다 (높이, 펼친 마디 수, 점 수, 일)을 메모하며 걷는다.
// 메모가 있어도 다이아몬드 사슬은 펼친 수가 지수라 상한(GLYPH_COMPONENTS_LIMIT·GLYPH_POINTS_LIMIT·GLYPH_WORK_LIMIT)이 막는다. 순환·파일 밖 읽기는 모름.
import type { Font as FontkitFont } from "@cantoo/fontkit";
import { capped, Unsure, type FontWork, type GlyphGate } from "./line-font-gate.ts";
import { GLYPH_COMPONENTS_LIMIT, GLYPH_DEPTH_LIMIT, GLYPH_POINTS_LIMIT } from "./line-font-limits.ts";

/** 글리프 하나를 펼친 값: 높이(잎 1), 펼친 마디 수, fontkit 이 만드는 점 수, 일(단위) */
interface Cost { readonly height: number; readonly nodes: number; readonly points: number; readonly work: number }

const MORE_COMPONENTS = 0x20, WORDS = 0x01, SCALE = 0x08, XY_SCALE = 0x40, TWO_BY_TWO = 0x80, REPEAT = 0x08;
/** indexOf 비교는 점 객체 하나 만들기보다 훨씬 싸다 — 비교 이만큼을 일 1 로 센다(잰 값은 보고서) */
const INDEXOF_PER_UNIT = 16;

interface Glyf { readonly offsets: readonly unknown[]; readonly at: number; readonly buf: Uint8Array }

/** fontkit 이 쓰는 표 자리(꼴이 맞지 않으면 null — 그 폰트의 글리프는 모두 모름) */
function glyfOf(font: FontkitFont): Glyf | null {
  try {
    const f = font as unknown as { loca?: { offsets?: unknown }; directory?: { tables?: { glyf?: { offset?: unknown } } }; stream?: { buffer?: unknown } };
    const offsets = f.loca?.offsets, at = f.directory?.tables?.glyf?.offset, buf = f.stream?.buffer;
    return Array.isArray(offsets) && typeof at === "number" && buf instanceof Uint8Array ? { offsets, at, buf } : null;
  } catch {
    return null;
  }
}

/** 글리프 번호 → 펼친 값. 메모는 끝까지 걸은 글리프만 — 걷다 멈춘 길의 글리프는 다음에 다시 걷되 그 일도 budget 에서 뺀다 */
class Walker {
  private readonly memo = new Map<number, Cost>();
  private readonly onPath = new Set<number>();
  private readonly g: Glyf;
  private readonly budget: FontWork;
  constructor(g: Glyf, budget: FontWork) {
    this.g = g;
    this.budget = budget;
  }

  /** 글리프 하나의 fontkit 일(상한을 넘거나 확실하지 않으면 Unsure) */
  walk(gid: number): number {
    this.onPath.clear();
    const c = this.cost(gid, 1);
    if (c.nodes > GLYPH_COMPONENTS_LIMIT || c.points > GLYPH_POINTS_LIMIT) throw new Unsure();
    return c.work;
  }

  private u16(p: number): number {
    const buf = this.g.buf;
    if (!(p >= 0 && p + 2 <= buf.length)) throw new Unsure();
    return (buf[p]! << 8) | buf[p + 1]!;
  }

  private cost(id: number, depth: number): Cost {
    const hit = this.memo.get(id);
    if (hit !== undefined) {
      if (depth + hit.height - 1 > GLYPH_DEPTH_LIMIT) throw new Unsure();
      return hit;
    }
    if (depth > GLYPH_DEPTH_LIMIT || this.onPath.has(id)) throw new Unsure();
    this.budget.spend(1);
    const a = this.g.offsets[id], b = this.g.offsets[id + 1];
    let c: Cost = EMPTY;
    if (a !== b) {
      if (typeof a !== "number") throw new Unsure();
      const p = this.g.at + a;
      const nc = (this.u16(p) << 16) >> 16;
      if (nc > 0) c = this.simple(p, nc);
      else if (nc < 0) c = this.composite(p, id, depth);
    }
    this.memo.set(id, c);
    return c;
  }

  /** 잎(단순 글리프): 끝점 nc 개·명령 길이·점 수(fontkit 의 깃발 읽기와 같이 센다 — REPEAT 로 끝점 + 1 을 넘칠 수 있다) */
  private simple(p: number, nc: number): Cost {
    const coords = this.u16(p + 10 + 2 * (nc - 1)) + 1;
    const instructions = this.u16(p + 10 + 2 * nc);
    const points = this.flagCount(p + 12 + 2 * nc + instructions, coords);
    const work = 1 + nc + instructions + 3 * points + Math.ceil((nc * points) / INDEXOF_PER_UNIT);
    return { height: 1, nodes: 1, points, work };
  }

  /** fontkit _decodeSimple 의 깃발 수: coords 에 닿을 때까지 깃발 하나(+ REPEAT 면 다음 바이트만큼 더) */
  private flagCount(at: number, coords: number): number {
    const buf = this.g.buf;
    let n = 0;
    while (n < coords) {
      if (!(at < buf.length)) throw new Unsure();
      const flag = buf[at++]!;
      n++;
      if (flag & REPEAT) {
        if (!(at < buf.length)) throw new Unsure();
        n += buf[at++]!;
      }
    }
    this.budget.spend(Math.ceil(n / INDEXOF_PER_UNIT)); // 걷기가 깃발을 읽은 일
    return n;
  }

  private composite(p: number, id: number, depth: number): Cost {
    this.onPath.add(id);
    let height = 1, nodes = 1, points = 0, work = 1;
    for (const part of this.parts(p)) {
      const c = this.cost(part, depth + 1);
      height = Math.max(height, c.height + 1);
      nodes = capped(nodes, c.nodes);
      points = capped(points, c.points);
      work = capped(work, capped(c.work, c.points) + 1); // 부품의 일 + 부모로 옮겨 담는 점
      if (nodes > GLYPH_COMPONENTS_LIMIT || points > GLYPH_POINTS_LIMIT) throw new Unsure();
    }
    this.onPath.delete(id);
    return { height, nodes, points, work };
  }

  /** 복합 글리프의 부품 번호들(fontkit _decodeComposite 와 같은 읽기) */
  private parts(p: number): number[] {
    const out: number[] = [];
    let at = p + 10, flags = MORE_COMPONENTS;
    while (flags & MORE_COMPONENTS) {
      this.budget.spend(1);
      flags = this.u16(at);
      out.push(this.u16(at + 2));
      at += 4 + (flags & WORDS ? 4 : 2) + (flags & SCALE ? 2 : flags & XY_SCALE ? 4 : flags & TWO_BY_TWO ? 8 : 0);
    }
    if (at > this.g.buf.length) throw new Unsure(); // 마지막 부품의 이동·배율까지 파일 안이어야 fontkit 이 던지지 않는다
    return out;
  }
}

const EMPTY: Cost = { height: 1, nodes: 1, points: 0, work: 1 };

/** TrueType 폰트의 문(fontkit 의 표 자리를 읽지 못하면 null — 그 폰트의 글리프는 모두 모름) */
export function trueTypeGate(font: FontkitFont, budget: FontWork): GlyphGate | null {
  const g = glyfOf(font);
  if (g === null) return null;
  const w = new Walker(g, budget);
  return budget.gate((gid) => w.walk(gid));
}
