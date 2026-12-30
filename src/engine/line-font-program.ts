// 내장 폰트 프로그램의 글리프 윤곽 경계(4단계 B 과제 12b — 줄의 잉크 상자). 기술자의 /FontFile2(TrueType)·/FontFile3 /CIDFontType0C·/Type1C
// (맨 CFF)를 @cantoo/fontkit 2.0.12 로 읽는다. 맨 CFF 는 fontkit 이 받지 않으므로(probe 는 'true'·'OTTO'·0x00010000·woff·ttc 만 — 설치본
// src/TTFFont.js·src/base.js) 'CFF ' 표 하나만 든 OpenType 껍데기에 넣어 연다(fontkit 은 표 checksum 을 보지 않는다).
// 설치본 확인: Font.getGlyph(gid) → Glyph(.type "TTF"·"CFF", .path.commands·.path.cbox — 윤곽의 조절점 상자, 실제 윤곽을 늘 덮는다),
// Font.unitsPerEm·numGlyphs. 맨 CFF 는 fontkit 내부 값(font["CFF "] — src/cff/CFFFont.js: isCIDFont·topDict.FontMatrix·charset·FDArray·
// CharStrings, string(sid), fdForGlyph(gid))을 꼴을 확인하며 읽는다. 없는 DICT 값은 기본값(FontMatrix 0.001)으로 채워져 있다(src/cff/CFFDict.js).
// 경계는 1/1000 em(글자 공간 1 = 1000)이다: TrueType 은 × 1000 / unitsPerEm, CFF 는 FontMatrix × 1000.
// 신뢰하지 않는 입력이다 — fontkit 이 던지면(깨진 표·끝없는 부름 순환의 스택 넘침) 그 글리프는 모름. 글리프마다 한 번만 읽는다(메모).
// fontkit 에 묻기 전에 문을 지난다(최종 검토 C1): 복합 글리프·서브루틴의 의존 그래프를 우리가 먼저 걸어 일을 세고(line-font-ttf-gate.ts·
// line-font-cff-gate.ts), 상한·폰트 예산을 넘거나 걷기가 확실하지 않은 글리프는 fontkit 에 묻지 않고 모름으로 둔다.
import type { Font as FontkitFont } from "@cantoo/fontkit";
import type { FontkitModule, ReaderWork } from "./line-font-dict.ts";
import type { InkBox } from "./line-font-ink.ts";
import { readCmap31, type Cmap31 } from "./line-font-cmap31.ts";
import { FontWork, type GlyphGate } from "./line-font-gate.ts";
import { trueTypeGate } from "./line-font-ttf-gate.ts";
import { cffGate } from "./line-font-cff-gate.ts";

export type ProgramKind = "truetype" | "cff";

/** 프로그램 하나의 윤곽 */
export interface Outlines {
  readonly kind: ProgramKind;
  /** CFF 가 CID 로 짠 폰트인가(TrueType 은 false) */
  readonly cid: boolean;
  /** 글리프 번호 → 윤곽 경계(1/1000 em), 그리는 것이 없으면 "empty", 모르면 null */
  box(gid: number): InkBox | "empty" | null;
  /** CID 로 짠 CFF: CID → 글리프 번호(charset — 뒤 번호가 이긴다, PDF.js CFFFont.getGlyphMapping 과 같다). 없으면 null */
  gidOfCid(cid: number): number | null;
  /** 이름으로 짠 CFF: 글리프 이름 → 처음 나오는 번호(PDF.js type1FontGlyphMapping 의 indexOf). 없으면 null */
  gidOfName(name: string): number | null;
  /** TrueType: 프로그램의 cmap (3,1) 표(PDF.js 규칙으로 직접 읽음 — line-font-cmap31.ts). 없거나 읽지 못하면 null(CFF 도 null) */
  cmap31(): Cmap31 | null;
}

type Mat = readonly [number, number, number, number, number, number];
interface CffLike {
  readonly isCIDFont: boolean;
  readonly version: number;
  readonly topDict: { readonly FontMatrix?: unknown; readonly charset?: unknown; readonly FDArray?: unknown; readonly CharStrings?: unknown };
  string(sid: number): string | null;
  fdForGlyph(gid: number): number | null;
}

const DEFAULT_MATRIX: Mat = [0.001, 0, 0, 0.001, 0, 0];
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-12 + 1e-9 * Math.abs(b);
const isMatrix = (m: unknown): m is Mat => Array.isArray(m) && m.length === 6 && m.every((v) => typeof v === "number" && Number.isFinite(v));
const sameMatrix = (a: Mat, b: Mat): boolean => a.every((v, i) => near(v, b[i]!));
const diagonal = (m: Mat): boolean => m[1] === 0 && m[2] === 0 && m[4] === 0 && m[5] === 0;

/** 'CFF ' 표 하나만 든 OpenType 껍데기(머리 12바이트 + 표 기록 16바이트 + 표) */
export function wrapCff(cff: Uint8Array): Uint8Array {
  const out = new Uint8Array(28 + cff.length);
  const v = new DataView(out.buffer);
  out.set([0x4f, 0x54, 0x54, 0x4f]); // "OTTO"
  v.setUint16(4, 1); // 표 수
  v.setUint16(6, 16);
  out.set([0x43, 0x46, 0x46, 0x20], 12); // "CFF "
  v.setUint32(20, 28);
  v.setUint32(24, cff.length);
  out.set(cff, 28);
  return out;
}

/** TrueType 프로그램의 머리(0x00010000 또는 "true") */
const trueTypeMagic = (b: Uint8Array): boolean =>
  b.length >= 4 && ((b[0] === 0 && b[1] === 1 && b[2] === 0 && b[3] === 0) || (b[0] === 0x74 && b[1] === 0x72 && b[2] === 0x75 && b[3] === 0x65));

/** fontkit 으로 연다. 모음(TTC)이나 열지 못하면 null */
function open(fk: FontkitModule, bytes: Uint8Array): FontkitFont | null {
  try {
    const f = fk.create(bytes) as FontkitFont | { fonts: unknown };
    return "getGlyph" in f ? f : null;
  } catch {
    return null;
  }
}

/** 경계 상자의 네 꼭짓점을 m(× 1000)으로 옮긴 경계 */
function mapped(m: Mat, x0: number, y0: number, x1: number, y1: number): InkBox {
  const xs: number[] = [], ys: number[] = [];
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]] as const) {
    xs.push((x * m[0] + y * m[2] + m[4]) * 1000);
    ys.push((x * m[1] + y * m[3] + m[5]) * 1000);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** 글리프 하나의 윤곽 경계를 m 으로 옮긴다(그리는 것이 없으면 "empty", fontkit 이 던지거나 type 이 다르면 null) */
function glyphBox(font: FontkitFont, gid: number, type: "TTF" | "CFF", m: Mat): InkBox | "empty" | null {
  try {
    const g = font.getGlyph(gid);
    if (g === null || (g as unknown as { type?: string }).type !== type) return null;
    const path = g.path;
    // 그리는 것이 없다. TrueType 의 길이 0(≤ 12바이트) 글리프는 PDF.js 6.5.438 이 없는 글리프로 본다(pdf.worker.mjs sanitizeGlyph·
    // sanitizeGlyphLocations 의 missingGlyphs → adjustMapping 이 그 코드를 toFontChar 에 넣지 않는다 → Glyph.isInFont false) — 내장 폰트면
    // 캔버스 showText(pdf.mjs "glyph.isInFont || font.missingFile")가 그 글자를 그리지 않는다. .notdef 를 그리지 않으므로 "empty" 가 맞다
    if (path.commands.length === 0) return "empty";
    const c = path.cbox;
    return mapped(m, c.minX, c.minY, c.maxX, c.maxY);
  } catch {
    return null;
  }
}

/** 글리프 번호마다 한 번만 읽는다(work.outlines 에 센다). 문이 닫힌(또는 없는) 글리프는 fontkit 에 묻지 않고 모름 */
function memoBoxes(read: (gid: number) => InkBox | "empty" | null, count: number, work: ReaderWork, gate: GlyphGate | null): (gid: number) => InkBox | "empty" | null {
  const memo = new Map<number, InkBox | "empty" | null>();
  return (gid) => {
    if (!Number.isInteger(gid) || gid < 0 || gid >= count) return null;
    const hit = memo.get(gid);
    if (hit !== undefined) return hit;
    work.outlines++;
    const box = gate !== null && gate(gid) ? read(gid) : null;
    memo.set(gid, box);
    return box;
  };
}

function trueTypeOutlines(fk: FontkitModule, bytes: Uint8Array, work: ReaderWork, budget: FontWork): Outlines | null {
  if (!trueTypeMagic(bytes)) return null;
  const font = open(fk, bytes);
  if (font === null) return null;
  let upem: number, count: number;
  try {
    upem = font.unitsPerEm;
    count = font.numGlyphs;
  } catch {
    return null;
  }
  if (!(upem >= 16 && upem <= 16384) || !(count > 0)) return null;
  const m: Mat = [1 / upem, 0, 0, 1 / upem, 0, 0];
  let cmap: Cmap31 | null | undefined;
  return {
    kind: "truetype", cid: false, box: memoBoxes((gid) => glyphBox(font, gid, "TTF", m), count, work, trueTypeGate(font, budget)), gidOfCid: () => null, gidOfName: () => null,
    cmap31: () => (cmap === undefined ? (cmap = readCmap31(bytes)) : cmap),
  };
}

/** fontkit 내부의 CFF 값(꼴이 맞지 않으면 null) */
function cffOf(font: FontkitFont): CffLike | null {
  try {
    const c = (font as unknown as Record<string, unknown>)["CFF "] as CffLike | undefined;
    if (c === undefined || c === null || typeof c.string !== "function" || typeof c.fdForGlyph !== "function" || c.version >= 2) return null;
    return Array.isArray(c.topDict.CharStrings) ? c : null;
  } catch {
    return null;
  }
}

/**
 * 글리프의 실제 FontMatrix(PDF.js 6.5.438 — CFFCompiler 는 CID 폰트의 위 사전 FontMatrix 가 있으면 FD 마다 위 × FD 로 바꾸고, 글리프는 그
 * FD 의 행렬로 그린다). fontkit 은 없는 값을 기본값 0.001 로 채워 "없음"과 "0.001 로 적음"을 가르지 못한다 — 그래서 위가 0.001 꼴이면 FD 의 값,
 * 아니면 FD 가 0.001 꼴일 때 위의 값, 둘 다 아니면 위 × FD. 갈 수 없는 경우는 늘 더 큰 쪽을 고른다(작게 잡아 잉크를 놓치지 않게 —
 * 1000배 커진 값은 INK_MAX_EM 이 모름으로 돌린다). CID 폰트의 행렬은 대각(돌림·밀기 없음)만 받는다
 */
export function cidMatrix(top: Mat, fd: Mat): Mat | null {
  if (!diagonal(top) || !diagonal(fd)) return null;
  if (sameMatrix(top, DEFAULT_MATRIX)) return fd;
  if (sameMatrix(fd, DEFAULT_MATRIX)) return top;
  return [top[0] * fd[0], 0, 0, top[3] * fd[3], 0, 0];
}

/** charset: 글리프 번호(1부터) → SID(이름 폰트)·CID. 미리 정한 charset(이름 배열)이면 그 이름들. 꼴이 맞지 않으면 null */
function charsetOf(cff: CffLike, count: number): (number | string)[] | null {
  const cs = cff.topDict.charset as unknown;
  const out: (number | string)[] = [cff.isCIDFont ? 0 : ".notdef"];
  if (Array.isArray(cs)) {
    if (cff.isCIDFont) return null;
    for (let gid = 1; gid < count; gid++) out.push(typeof cs[gid] === "string" ? (cs[gid] as string) : "");
    return out;
  }
  const t = cs as { version?: unknown; glyphs?: unknown; ranges?: unknown } | null;
  if (t === null || typeof t !== "object") return null;
  if (t.version === 0 && Array.isArray(t.glyphs)) {
    for (let i = 0; i < t.glyphs.length && out.length < count; i++) out.push(t.glyphs[i] as number);
  } else if ((t.version === 1 || t.version === 2) && Array.isArray(t.ranges)) {
    for (const r of t.ranges as { first: number; nLeft: number }[]) {
      for (let k = 0; k <= r.nLeft && out.length < count; k++) out.push(r.first + k);
    }
  } else return null;
  return out.every((v) => typeof v === "string" || Number.isInteger(v)) ? out : null;
}

function cffOutlines(fk: FontkitModule, bytes: Uint8Array, work: ReaderWork, budget: FontWork): Outlines | null {
  const font = open(fk, wrapCff(bytes));
  const cff = font === null ? null : cffOf(font);
  if (font === null || cff === null) return null;
  const count = (cff.topDict.CharStrings as unknown[]).length;
  const top = cff.topDict.FontMatrix;
  if (!isMatrix(top) || count <= 0) return null;
  const fds = cff.topDict.FDArray;
  const matrixOf = (gid: number): Mat | null => {
    if (!cff.isCIDFont) return top;
    const fd = Array.isArray(fds) ? (fds[cff.fdForGlyph(gid) ?? -1] as { FontMatrix?: unknown } | undefined) : undefined;
    return fd !== undefined && isMatrix(fd.FontMatrix) ? cidMatrix(top, fd.FontMatrix) : null;
  };
  const box = memoBoxes((gid) => {
    const m = matrixOf(gid);
    return m === null ? null : glyphBox(font, gid, "CFF", m);
  }, count, work, cffGate(font, budget));
  let byCid: Map<number, number> | null = null, byName: Map<string, number> | null = null;
  const charset = (): (number | string)[] | null => charsetOf(cff, count);
  return {
    kind: "cff", cid: cff.isCIDFont, box, cmap31: () => null,
    gidOfCid(cid) {
      if (!cff.isCIDFont) return null;
      byCid ??= new Map((charset() ?? []).map((v, gid) => [v as number, gid] as const)); // 같은 CID 는 뒤 번호가 남는다
      return byCid.get(cid) ?? null;
    },
    gidOfName(name) {
      if (cff.isCIDFont) return null;
      if (byName === null) {
        byName = new Map();
        (charset() ?? []).forEach((v, gid) => {
          const n = gid === 0 ? ".notdef" : typeof v === "string" ? v : cff.string(v);
          if (n !== null && n !== "" && !byName!.has(n)) byName!.set(n, gid);
        });
      }
      return byName.get(name) ?? null;
    },
  };
}

/** 푼 프로그램 바이트 → 윤곽(읽지 못하면 null). budget: 이 프로그램의 글리프들이 나눠 쓰는 일 예산(시험이 작게 준다) */
export function readOutlines(fk: FontkitModule, kind: ProgramKind, bytes: Uint8Array, work: ReaderWork, budget = new FontWork()): Outlines | null {
  return kind === "truetype" ? trueTypeOutlines(fk, bytes, work, budget) : cffOutlines(fk, bytes, work, budget);
}
