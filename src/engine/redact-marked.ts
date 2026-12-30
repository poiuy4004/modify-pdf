// 가리기의 읽기용 대체 글 빼기(5단계 B1 과제 5 — 계획 D13, 개정 1 M6): 뺀 글자·지운 그림을 감싼 BDC 속성에 /ActualText·/Alt·/E 가 있으면
// 인라인 사전은 그 열쇠들 없이 다시 쓰고(나머지 열쇠는 원문 바이트 그대로), 이름 속성(/Properties 자원)은 피연산자를 새 이름으로 바꾸고
// 그 이름으로 넣을 복제(열쇠를 뺀 사본)를 renames 로 알린다 — 공유 사전은 고치지 않는다(복제는 과제 6 이 쪽 자원 사본에 넣는다).
// /OC 태그의 이름 속성은 선택 내용 그룹이라 복제하지 않는다 — 그 안을 건드리거나, 바꿀 이름을 같은 쪽 /OC 묶음도 쓰면 부르는 쪽이 영역을 막는다
// (ocAltConflict, M6·최종 재검토 N-1).
import { readName, skipSpace, type Cursor } from "./content-lexer.ts";
import { ContentSyntaxError, iterateContentOps } from "./content-tokens.ts";
import type { Patch } from "./line-patch.ts";
import { pdfName } from "./line-keep-syntax.ts";
import { dropInlineKeys, entriesOf, InlineUnreadable as Unreadable } from "./inline-dict.ts";
import type { ScanItem } from "./redact-scan.ts";

/** 빼는 대체 글 열쇠(D13) */
export const ALT_KEYS: readonly string[] = ["ActualText", "Alt", "E"];
const ALT = new Set(ALT_KEYS);
/** 새 이름의 머리(쓰인 이름과 겹치지 않을 때까지 번호를 올린다) */
const RENAME_PREFIX = "RedactAlt";

export interface PropertyRename { readonly from: string; readonly to: string; readonly dropKeys: readonly string[] }
export interface AltTextResult { readonly patches: readonly Patch[]; readonly renames: readonly PropertyRename[]; readonly count: number }
export interface AltTextOptions {
  /** 이름 속성에 대체 글 열쇠가 있는가(ResourceView.propsMarked). 주지 않으면 있다고 본다(더 지우는 쪽) */
  readonly propsMarked?: (name: string) => boolean;
  /** 그 쪽 /Properties 에 이미 있는 이름(새 이름이 피한다) */
  readonly taken?: ReadonlySet<string>;
}

type Marked = Extract<ScanItem, { kind: "marked" }>;

const contains = (m: Marked, ranges: readonly (readonly [number, number])[]): boolean => ranges.some(([s, e]) => m.start <= s && e <= m.end);

/** 대체 글이 있는 이름 속성 묶음의 이름(아니면 null) */
const markedName = (i: ScanItem, propsMarked: (name: string) => boolean): string | null =>
  i.kind === "marked" && i.props.kind === "named" && propsMarked(i.props.name) ? i.props.name : null;

/**
 * 영역을 막아야 하는 /OC 충돌인가: ① /OC 태그·대체 글이 있는 이름 속성의 묶음이 건드린 범위를 감싼다(M6), 또는 ② 건드린 범위를 감싸 바꿀
 * 이름 속성을 같은 쪽의 /OC 묶음도 쓴다(최종 재검토 N-1 — 쪽 자원 사본에서 원래 이름 항목을 대체 글 뺀 복제로 바꾸면 그 /OC 묶음이
 * 등록된 OCG 를 잃어 꺼진 층이 보이게 된다. 바꾸지 않으면 대체 글이 남으므로 막는다)
 */
export function ocAltConflict(items: readonly ScanItem[], ranges: readonly (readonly [number, number])[], propsMarked: (name: string) => boolean): boolean {
  const ocNames = new Set<string>();
  for (const i of items) {
    const name = markedName(i, propsMarked);
    if (name !== null && (i as Marked).tag === "OC") ocNames.add(name);
  }
  return items.some((i) => {
    const name = markedName(i, propsMarked);
    return name !== null && ocNames.has(name) && contains(i as Marked, ranges);
  });
}

/** BDC 연산자 [opStart, opEnd) 의 속성 피연산자 자리(이은 내용 기준) */
function propsSpan(content: Uint8Array, m: Marked): readonly [number, number] {
  const [op] = iterateContentOps(content.subarray(m.opStart, m.opEnd), { spans: true });
  const at = op?.op === "BDC" ? op.at?.[1] : undefined;
  if (at === undefined) throw new Unreadable("BDC 피연산자 자리를 찾지 못함");
  return [m.opStart + at[0], m.opStart + at[1]];
}

/** 인라인 사전을 대체 글 열쇠 없이 다시 쓴 패치. 뺄 열쇠가 없으면 null */
function inlinePatch(content: Uint8Array, m: Marked): Patch | null {
  const [s, e] = propsSpan(content, m);
  return dropInlineKeys(content, s, e, ALT);
}

/** 이름 → 새 이름(같은 이름은 같은 새 이름) */
class Renamer {
  private readonly map = new Map<string, string>();
  private next = 1;
  private readonly taken: ReadonlySet<string>;
  constructor(taken: ReadonlySet<string>) {
    this.taken = taken;
  }
  to(from: string): string {
    const known = this.map.get(from);
    if (known !== undefined) return known;
    while (this.taken.has(`${RENAME_PREFIX}${this.next}`)) this.next++;
    const to = `${RENAME_PREFIX}${this.next++}`;
    this.map.set(from, to);
    return to;
  }
  renames(): PropertyRename[] {
    return [...this.map].map(([from, to]) => ({ from, to, dropKeys: ALT_KEYS }));
  }
}

/** 묶음 하나의 패치(대체 글이 없으면 null) */
function markedPatch(content: Uint8Array, m: Marked, opts: AltTextOptions, renamer: Renamer): Patch | null {
  if (m.props.kind === "none") return null;
  if (m.props.kind === "inline") return inlinePatch(content, m);
  if (!(opts.propsMarked?.(m.props.name) ?? true)) return null;
  if (m.tag === "OC") throw new Unreadable("/OC 이름 속성은 복제하지 않는다(부르는 쪽이 막았어야 함)");
  const [s, e] = propsSpan(content, m);
  const name = pdfName(renamer.to(m.props.name));
  if (name === null) throw new Unreadable("이름을 적을 수 없음");
  return { start: s, end: e, bytes: Uint8Array.from(name, (c) => c.charCodeAt(0)) };
}

/**
 * touched(뺀 글자의 찍기·지운 그림 Do 의 바이트 범위)를 감싸는 BDC 마다 대체 글 빼기 패치(D13). count = 대체 글을 뺀 묶음 수.
 * 사전을 읽을 수 없거나 /OC 이름 속성을 건드리면 "unreadable"(부르는 쪽이 막는다 — 조용히 남기지 않는다)
 */
export function altTextPatches(
  content: Uint8Array,
  items: readonly ScanItem[],
  touched: readonly (readonly [number, number])[],
  opts: AltTextOptions = {},
): AltTextResult | "unreadable" {
  const renamer = new Renamer(opts.taken ?? new Set());
  const patches: Patch[] = [];
  try {
    for (const m of items) {
      if (m.kind !== "marked" || !contains(m, touched)) continue;
      const p = markedPatch(content, m, opts, renamer);
      if (p !== null) patches.push(p);
    }
  } catch (e) {
    if (e instanceof Unreadable || e instanceof ContentSyntaxError) return "unreadable";
    throw e;
  }
  return { patches, renames: renamer.renames(), count: patches.length };
}

const DIGITS = /^\d+$/;

/** 인라인 사전의 /MCID 값(음 아닌 정수). 없으면 undefined, 읽을 수 없으면 Unreadable */
function inlineMcid(content: Uint8Array, m: Marked): number | undefined {
  const [s, e] = propsSpan(content, m);
  const entry = entriesOf(content, s, e).find((x) => x.key === "MCID");
  if (entry === undefined) return undefined;
  const cur: Cursor = { bytes: content.subarray(0, entry.end), pos: entry.start };
  readName(cur);
  skipSpace(cur);
  const value = String.fromCharCode(...content.subarray(cur.pos, entry.end));
  if (!DIGITS.test(value)) throw new Unreadable("MCID 가 정수가 아님");
  return Number(value);
}

/**
 * touched(뺀 글자의 찍기·지운 그림 Do 의 바이트 범위)를 감싸는 묶음들의 MCID(개정 1 I13/D13′ — 그 MCID 를 아이로 가진 구조 요소의 대체 글을
 * 과제 6c 가 뺀다). 이름 속성은 namedMcid 로 찾는다. 인라인 사전을 읽을 수 없으면 "unreadable"(부르는 쪽이 막는다)
 */
export function markedMcids(
  content: Uint8Array,
  items: readonly ScanItem[],
  touched: readonly (readonly [number, number])[],
  namedMcid: (name: string) => number | undefined,
): number[] | "unreadable" {
  const out = new Set<number>();
  try {
    for (const m of items) {
      if (m.kind !== "marked" || !contains(m, touched)) continue;
      const id = m.props.kind === "inline" ? inlineMcid(content, m) : m.props.kind === "named" ? namedMcid(m.props.name) : undefined;
      if (id !== undefined) out.add(id);
    }
  } catch (e) {
    if (e instanceof Unreadable || e instanceof ContentSyntaxError) return "unreadable";
    throw e;
  }
  return [...out].sort((a, b) => a - b);
}
