// 서식 줄의 범위와 그 안의 명령(4단계 B 과제 3 — 계획 D9, 검사 F1·F6): 줄 첫 글자가 든 찍기 명령의 시작 ~ 끝 글자가 든 찍기 명령의 끝.
// 서식은 그 범위 앞에 새 상태를 적고 뒤에 원래 상태를 되적어 "줄 밖은 그대로"를 지킨다. 그러려면 범위 안의 명령이 되적기로 되돌릴 수 있는
// 상태만 바꿔야 한다 — 받는 명령은 D9 의 표(RULES), 그 밖은 format-ops. 명령은 글자 해석과 같은 읽기(iterateContentOps + PDF.js 처럼 가르기)로 얻는다.
import { ContentSyntaxError, iterateContentOps } from "./content-tokens.ts";
import { commands, type PageRead } from "./line-glyphs.ts";
import type { Cmd } from "./line-glyph-ops.ts";
import { spanDepths } from "./line-format-depth.ts";

/** 서식이 바꾸는 것(판정할 명령 표가 다르다) */
export interface FormatNeed { readonly color: boolean; readonly bold: boolean; readonly size: boolean }
/** 범위 안 명령 하나: 연산자, 자리 [start, end)(첫 피연산자 ~ 연산자 낱말 끝), 피연산자 자리 */
export interface SpanOp { readonly op: string; readonly start: number; readonly end: number; readonly at: readonly (readonly [number, number])[] }
/** 서식 줄: 줄 번호(원본), 글자 범위 [first, last](이 읽기의 색인), 바이트 범위 [start, end), 그 안의 명령(찍기 명령 포함, 자리 차례) */
export interface FormatSpan {
  readonly line: number;
  readonly first: number; readonly last: number;
  readonly start: number; readonly end: number;
  readonly ops: readonly SpanOp[];
}
export type SpanResult = { readonly ok: true; readonly span: FormatSpan } | { readonly ok: false; readonly reason: "format-ops" };
/**
 * 거절 원인을 받아 적는 곳(선택 — 크기 거절 비율 재기 scripts/verify/line-size-probe.mjs 가 원인 명령별로 센다. 과제 5 확장).
 * cause = 받지 않은 연산자 이름, 또는 "폼 안·찍기 없음"·"범위 경계"·"찍기(줄 밖 글자)"·"문법 오류"·"크기 막음"·"q/Q 걸침(꼴)"(과제 12a)
 */
export interface SpanTrace { cause?: string }

const SHOWS = new Set(["Tj", "TJ", "'", "\""]);
/** 늘 받는다: 글자 간격·행간·올림, 채움 색(줄 안 색 명령 뒤마다 새 색을 다시 적는다), 폰트, 표시 내용 */
const ALWAYS = new Set(["Tc", "Tw", "TL", "Ts", "g", "rg", "k", "cs", "sc", "scn", "Tf", "BMC", "BDC", "EMC", "MP", "DP"]);
/**
 * 크기가 아니면 받는다: Tm·T*·BT·ET·장평, 그리고 '·" 찍기(줄을 옮긴다 — 4단계 B 과제 5, 검사 F6). 크기의 보정(line-format-size.ts)은 장평이 하나이고
 * 줄 행렬(Tlm)이 범위 안에서 **앞 Tlm 에 대한 이동**으로만 바뀔 때 맞는다 — 그래서 Td·TD(SIZE_MOVES)는 받고(tx 에 늘어난 만큼 더한다 — 과제 5 확장),
 * Tm(절대 행렬)·T*·'·"(TL 로 옮긴다 — 이동 거리를 고칠 피연산자가 없다)는 막는다
 */
const NOT_SIZE = new Set(["Tm", "T*", "BT", "ET", "Tz", "'", "\""]);
/** 크기가 받는 줄 안 자리 명령(과제 5 확장 — 조정자 판정 라운드 1a) */
const SIZE_MOVES = new Set(["Td", "TD"]);
/** 굵게가 아니면 받는다: 획 명령(굵게가 정한 획 상태를 바꾼다). 색 줄의 모드 2·6 은 획 색 명령 뒤마다 새 획 색을 다시 적는다(계획기) */
const NOT_BOLD = new Set(["G", "RG", "K", "CS", "SC", "SCN", "w", "J", "j", "M", "d"]);
/**
 * 크기가 아니면 받는다(과제 12a — 조정자 판정 (가)): q·Q 와 cm. q/Q 의 꼴은 범위를 다 모은 뒤 spanDepths(line-format-depth.ts)로 본다 — 균형과
 * 형제 블록만 받는다. cm 은 채움 색과 무관하고, 굵게의 w 는 그리는 때의 CTM 으로 글자 윤곽과 함께 변환되므로(w 는 사용자 공간 값 — 글자 행렬
 * 배율로만 셈한다, line-format-bold.ts) 블록 CTM 이 서로 닮음 변환으로만 다르면 글자 대비 굵기가 그대로다(아니면 굵게 계획이 format-mode — 과제 12a 수정 1). 크기는 범위 안 Tf 를 따라 펜을 셈하는데 Q 가 Tf 를 되돌리므로 막는다
 * (형제 블록에는 범위 안 BT/ET 도 있어 F6 으로도 막힌다)
 */
const NOT_SIZE_GRAPHICS = new Set(["q", "Q", "cm"]);

/** D9: 범위 안에서 받는 명령인가(찍기 명령은 따로 본다) */
function accepts(op: string, need: FormatNeed): boolean {
  if (ALWAYS.has(op) || NOT_SIZE.has(op) || SIZE_MOVES.has(op)) return true; // 크기를 막는 명령은 범위를 다 모은 뒤 sizeBlockers 로 본다
  if (NOT_BOLD.has(op)) return !need.bold;
  if (NOT_SIZE_GRAPHICS.has(op)) return !need.size;
  return false;
}

/** 범위 안 명령 가운데 크기를 막는 것(F6 — 나온 차례, 같은 연산자는 한 번). 크기 거절 비율 재기(scripts/verify/line-size-probe.mjs)도 쓴다 */
export function sizeBlockers(ops: readonly SpanOp[]): string[] {
  return [...new Set(ops.filter((o) => NOT_SIZE.has(o.op)).map((o) => o.op))];
}

/** 범위 안 줄 안 자리 명령(Td·TD — 나온 차례, 같은 연산자는 한 번). 확장 전 규칙(이것도 막던)의 거절 비율을 재는 데 쓴다 */
export function sizeMoves(ops: readonly SpanOp[]): string[] {
  return [...new Set(ops.filter((o) => SIZE_MOVES.has(o.op)).map((o) => o.op))];
}

/**
 * 범위 안 q/Q 의 꼴(과제 12a): 깊이를 범위 시작 0 에서 셈해 가장 낮은 깊이 min 과 끝 깊이 d 를 본다. min < 0 이면 범위 앞의 q 를 범위 안의 Q 가
 * 닫는다(down), d > min 이면 범위 안의 q 가 범위 안에서 닫히지 않는다(up — 닫히지 않은 q 의 수가 d − min 이다), 둘 다면 both, 둘 다 아니고 q/Q 가
 * 있으면 balanced(시작 깊이로 돌아오고 그 아래로 내려가지 않는다), q/Q 가 없으면 none. 명령 수에 선형
 */
export type QShape = "none" | "balanced" | "down" | "up" | "both";
export function qShape(ops: readonly { readonly op: string }[]): QShape {
  let d = 0, min = 0, seen = false;
  for (const { op } of ops) {
    if (op === "q") d++;
    else if (op === "Q") min = Math.min(min, --d);
    else continue;
    seen = true;
  }
  const down = min < 0, up = d > min;
  return down && up ? "both" : down ? "down" : up ? "up" : seen ? "balanced" : "none";
}

/** 줄 [first, last] 의 범위(첫 글자가 든 찍기 명령의 시작 ~ 끝 글자가 든 찍기 명령의 끝) 안 q/Q 의 꼴 — 거절 비율 재기(scripts/verify/line-qq-probe.mjs)가 쓴다 */
export function spanQShape(content: Uint8Array, read: PageRead, first: number, last: number, cmds: PageCommands): QShape {
  const head = read.glyphs[first], tail = read.glyphs[last];
  if (head === undefined || tail === undefined || head.show < 0 || tail.show < 0) return "none";
  const start = read.shows[head.show]!.start, end = read.shows[tail.show]!.end;
  const inRange: Cmd[] = [];
  for (let i = firstEnding(cmds.list, start); i < cmds.list.length && cmds.list[i]!.start < end; i++) inRange.push(cmds.list[i]!);
  return qShape(inRange);
}

/**
 * 쪽 내용을 한 번 훑은 명령 목록(자리 차례). 서식 단계는 쪽의 서식 줄마다 이것을 나눠 써서 줄마다 내용을 처음부터 다시 훑지 않는다
 * (과제 6 — 과제 3 검토 Minor 3: 한 차례 O(서식 줄 수 × 내용 길이) → O(내용 길이 + 범위 합)). broken = 끝까지 읽기 전에 문법 오류가 났다(목록은
 * 그 앞까지 — 오류를 낸 명령은 들지 않는다. 훑기가 그 자리에서 던지는 것과 같다)
 */
export interface PageCommands { readonly list: readonly Cmd[]; readonly broken: boolean }

export function pageCommands(content: Uint8Array): PageCommands {
  const list: Cmd[] = [];
  try {
    for (const raw of iterateContentOps(content, { spans: true })) list.push(...commands(raw));
  } catch (e) {
    if (e instanceof ContentSyntaxError) return { list, broken: true };
    throw e;
  }
  return { list, broken: false };
}

/** 자리 start 에서 끝나지 않는(끝 > start) 첫 명령의 색인 — 이분 탐색(명령의 끝 자리는 늘어나는 차례다). 줄 끝 확인의 closingQ 도 쓴다 */
export function firstEnding(list: readonly Cmd[], start: number): number {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid]!.end <= start) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * 자리 start 에서 끝나지 않는 첫 명령부터 차례로(scanSpan 의 훑기). cached 가 있으면 그 목록에서 이분 탐색으로 시작하고 끝에서 broken 이면
 * 훑기처럼 ContentSyntaxError, 없으면 내용을 처음부터 훑는다(앞 명령은 scanSpan 이 건너뛴다 — 명령의 끝 자리는 늘어나는 차례다)
 */
function* commandsFrom(content: Uint8Array, start: number, cached: PageCommands | undefined): Generator<Cmd> {
  if (cached === undefined) {
    for (const raw of iterateContentOps(content, { spans: true })) yield* commands(raw);
    return;
  }
  const list = cached.list;
  for (let i = firstEnding(list, start); i < list.length; i++) yield list[i]!;
  if (cached.broken) throw new ContentSyntaxError("명령 목록이 문법 오류에서 끊겼다");
}

/**
 * 글자 [first, last] 의 서식 범위와 그 안의 명령. 받지 않는 명령이 있거나, 범위 안 찍기 명령이 줄 밖 글자를 사이에 가지거나(첫 글자 앞·끝 글자
 * 뒤는 괜찮다 — 그 자리는 계획기가 가른다), 글자가 쪽 수준 찍기 명령에 들지 않으면 format-ops. line 은 돌려줄 span 에 싣는 원본 줄 번호
 * (계획과 달라진 것 — 브리프의 시그니처에 줄 번호 인자가 없어 선택 인자로 더했다).
 * cmds(pageCommands — content 의 것)를 주면 그 목록에서 범위만 보고, 없으면 내용을 처음부터 훑고 범위를 지나면 멈춘다(결과는 같다)
 */
export function scanSpan(content: Uint8Array, read: PageRead, first: number, last: number, need: FormatNeed, line = -1, trace?: SpanTrace, cmds?: PageCommands): SpanResult {
  const refuse = { ok: false, reason: "format-ops" } as const;
  const because = (cause: string): typeof refuse => { if (trace !== undefined) trace.cause = cause; return refuse; };
  const head = read.glyphs[first], tail = read.glyphs[last];
  if (head === undefined || tail === undefined || last < first) return because("범위 없음");
  for (let k = first; k <= last; k++) if (read.glyphs[k]!.inForm || read.glyphs[k]!.show < 0) return because("폼 안·찍기 없음");
  const s0 = read.shows[head.show]!, s1 = read.shows[tail.show]!;
  const start = s0.start, end = s1.end;
  const shows = new Map(read.shows.map((s) => [s.start, s] as const));
  const ops: SpanOp[] = [];
  try {
    for (const c of commandsFrom(content, start, cmds)) {
      if (c.end <= start) continue;
      if (c.start >= end) break;
      if (c.start < start || c.end > end) return because("범위 경계"); // 범위 경계에 걸친 명령(찍기 명령의 자리와 맞지 않는 읽기)
      if (SHOWS.has(c.op)) {
        const s = shows.get(c.start);
        if (s === undefined || s.end !== c.end) return because("찍기(글자 없음)"); // 글자를 내지 못한 찍기(쪽이 이미 고칠 수 없다 — 그래도 막는다)
        const inside = s.count === 0 || (s.first >= first && s.first + s.count - 1 <= last);
        if (s !== s0 && s !== s1 && !inside) return because("찍기(줄 밖 글자)");
      } else if (!accepts(c.op, need)) return because(c.op);
      ops.push({ op: c.op, start: c.start, end: c.end, at: c.at });
    }
  } catch (e) {
    if (e instanceof ContentSyntaxError) return because("문법 오류");
    throw e;
  }
  if (spanDepths(ops) === null) return because(`q/Q 걸침(${qShape(ops)})`);
  if (need.size && sizeBlockers(ops).length > 0) return because("크기 막음");
  return { ok: true, span: { line, first, last, start, end, ops } };
}
