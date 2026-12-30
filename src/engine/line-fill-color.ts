// 채움 지문 → 색(4단계 B 과제 2 — 계획 D12): 줄 정보의 fill(화면의 서식 묶음이 지금 색으로 보인다)과 무늬 채움 판정(서식 단계의 format-color).
// 지문은 글자 해석(line-glyph-ops.ts fill)이 만든 `${공간}|${연산자} ${피연산자 원문}`. 공간은 g·rg·k 면 장치 이름, cs 뒤면 cs 피연산자의 원문
// (`/이름` — 빗금이 붙고 #xx 이스케이프가 남은 꼴).
// 색 변환은 단순 식이다: 회색 v → (v, v, v), CMYK → r = (1−c)(1−k) 등. 설치본 PDF.js(6.5.438 pdf.worker.mjs DeviceCmykCS)는 CMYK 를 다항식으로,
// ICCBased 는 프로필로 바꾸므로 화면의 색과 몇 단계 다를 수 있다 — 화면에 "지금 색"을 보이는 데만 쓴다(쓰는 값이 아니다).
import type { Color } from "../core/objects.ts";
import type { ColorSpaceKind } from "./line-resources.ts";

/** 지문을 공간·연산자·원문으로. 공간은 공백 없는 낱말 하나(이름이면 `|` 가 들 수 있다 — 연산자 앞의 마지막 `|` 가 아니라 공백 없는 접두까지) */
const PRINT = /^(\S*)\|(g|rg|k|cs|sc|scn) (.*)$/s;
/** 이름 하나(빗금 + 구분 글자·공백이 아닌 바이트) */
const NAME = /^\/[^\s()<>[\]{}/%]*$/;
/** PDF 수 낱말(부호, 정수부, 점, 소수부) */
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)$/;

const COMPONENTS: Readonly<Record<string, number>> = { gray: 1, rgb: 3, cmyk: 4 };
const DEVICE: Readonly<Record<string, ColorSpaceKind>> = { DeviceGray: "gray", DeviceRGB: "rgb", DeviceCMYK: "cmyk" };
const OP_KIND: Readonly<Record<string, ColorSpaceKind>> = { g: "gray", rg: "rgb", k: "cmyk" };

interface Parsed { readonly space: string; readonly op: string; readonly words: readonly string[] }
function parse(fill: string): Parsed | null {
  const m = PRINT.exec(fill);
  return m === null ? null : { space: m[1]!, op: m[2]!, words: m[3]!.split(" ").filter((w) => w !== "") };
}

/** 공간 낱말의 갈래: 장치 이름은 바로, `/이름` 은 빗금을 떼어 kindOf 에 묻는다 */
function kindOfSpace(space: string, kindOf: (name: string) => ColorSpaceKind): ColorSpaceKind {
  if (Object.hasOwn(DEVICE, space)) return DEVICE[space]!;
  return NAME.test(space) ? kindOf(space.slice(1)) : "other";
}

const hex2 = (v: number): string => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0");

/** 성분 → #rrggbb */
function toHex(kind: ColorSpaceKind, v: readonly number[]): Color {
  if (kind === "gray") return `#${hex2(v[0]!).repeat(3)}`;
  if (kind === "rgb") return `#${hex2(v[0]!)}${hex2(v[1]!)}${hex2(v[2]!)}`;
  const [c, m, y, k] = v.map((x) => Math.min(1, Math.max(0, x)));
  return `#${hex2((1 - c!) * (1 - k!))}${hex2((1 - m!) * (1 - k!))}${hex2((1 - y!) * (1 - k!))}`;
}

/**
 * 채움 지문 → `#rrggbb`. g·rg·k 는 그 공간, sc·scn 은 공간 갈래가 gray·rgb·cmyk 이고 원문이 그 개수의 수일 때만. 그 밖(cs 만 — 설치본 PDF.js 는
 * cs 에서 채움 색을 바꾸지 않아 명세의 초기 색과 화면이 갈린다, 무늬·Separation 등, 읽지 못한 원문)은 null. 0~1 밖의 값은 잘라 쓴다
 */
export function fillHex(fill: string, kindOf: (name: string) => ColorSpaceKind): Color | null {
  const p = parse(fill);
  if (p === null) return null;
  const kind = OP_KIND[p.op] ?? (p.op === "sc" || p.op === "scn" ? kindOfSpace(p.space, kindOf) : "other");
  const n = COMPONENTS[kind];
  if (n === undefined || p.words.length !== n || !p.words.every((w) => NUMBER.test(w))) return null;
  return toHex(kind, p.words.map(Number));
}

/** 무늬 채움: 공간이 /Pattern 이거나 그 갈래가 pattern, 또는 scn 원문의 마지막 낱말이 이름(무늬 이름) */
export function isPatternFill(fill: string, kindOf: (name: string) => ColorSpaceKind): boolean {
  const p = parse(fill);
  if (p === null) return false;
  if (p.op === "scn" && p.words.at(-1)?.startsWith("/") === true) return true;
  return p.space === "/Pattern" || kindOfSpace(p.space, kindOf) === "pattern";
}

/** 채움 색 명령(서식 단계가 줄 안에서 그 뒤에 새 색·같은 색 획을 다시 적는다 — 색·굵게가 함께 쓴다) */
export const FILL_COLOR_OPS: ReadonlySet<string> = new Set(["g", "rg", "k", "cs", "sc", "scn"]);

// ── 되적기(4단계 B 과제 3 — 계획 D6·규칙 5): 서식 단계가 줄 끝 뒤에 원래 색 상태를 다시 적는 명령 ──

/** 채움·획 지문(대소문자 연산자 모두): 공간·연산자·피연산자 원문 낱말 */
const ANY_PRINT = /^(\S*)\|(g|rg|k|cs|sc|scn|G|RG|K|CS|SC|SCN) (.*)$/s;
/** 장치 공간 이름 → 그 공간의 장치 연산자(채움)와 성분 수 */
const DEVICE_OP: Readonly<Record<string, readonly [string, number]>> = { DeviceGray: ["g", 1], DeviceRGB: ["rg", 3], DeviceCMYK: ["k", 4] };
const upper = (op: string, stroke: boolean): string => (stroke ? op.toUpperCase() : op.toLowerCase());

interface AnyParsed { readonly space: string; readonly op: string; readonly raw: string; readonly words: readonly string[] }
function parseAny(print: string): AnyParsed | null {
  const m = ANY_PRINT.exec(print);
  if (m === null) return null;
  const raw = m[3]!;
  return { space: m[1]!, op: m[2]!.toLowerCase(), raw, words: raw.split(" ").filter((w) => w !== "") };
}

/**
 * 지문 → 그 색 상태를 다시 만드는 명령(stroke 면 획 연산자). g·rg·k 는 그대로, sc·scn 은 공간이 `/이름` 이면 `이름 cs 원문 sc`, 공간이 빗금 없는
 * 장치 이름(g·rg·k 뒤의 sc)이면 장치 연산자로 — `/DeviceGray cs` 로 쓰면 다시 읽은 지문의 공간이 달라진다(사전 검토 M6). 장치 연산자로 쓸 때 성분
 * 수가 틀리면 null(PDF.js 가 건너뛴다). cs 만 있는 지문(색을 정하지 않음)은 null: 설치본 PDF.js 는 cs 에서 색을 바꾸지 않아(과제 2 보고 6) 되적은
 * 뒤에도 줄의 새 색이 남는다. 읽지 못하는 지문도 null — 부르는 쪽은 서식을 거절한다
 */
function opsOf(print: string, stroke: boolean): string | null {
  const p = parseAny(print);
  if (p === null || p.op === "cs") return null;
  if (p.op === "g" || p.op === "rg" || p.op === "k") return `${p.raw} ${upper(p.op, stroke)}`;
  if (p.space.startsWith("/")) return `${p.space} ${upper("cs", stroke)} ${p.raw} ${upper(p.op, stroke)}`;
  const device = Object.hasOwn(DEVICE_OP, p.space) ? DEVICE_OP[p.space]! : null;
  if (device === null || p.words.length !== device[1]) return null;
  return `${p.words.join(" ")} ${upper(device[0], stroke)}`;
}

/** 채움 지문 → 되적는 채움 명령(초기값 "DeviceGray|g 0" → "0 g"). 되적을 수 없으면 null */
export const restoreFillOps = (fill: string): string | null => opsOf(fill, false);
/** 채움 지문 → 같은 색의 획 명령(흉내 굵게 — g→G, rg→RG, k→K, cs→CS, sc→SC, scn→SCN). 쓸 수 없으면 null */
export const strokeOpsOf = (fill: string): string | null => opsOf(fill, true);
/** 획 지문(line-paint.ts Paint.stroke) → 되적는 획 명령. 되적을 수 없으면 null */
export const restoreStrokeOps = (stroke: string): string | null => opsOf(stroke, true);

/**
 * 채움 지문 → 같은 색의 획 지문(흉내 굵게 확인 D10 ④ 의 기대 — 4단계 B 과제 4): 연산자만 대문자로, 공간·원문은 그대로. strokeOpsOf 로 적은 명령을
 * 다시 읽은 획 지문과 printKey 로 견주면 같다. 읽지 못하는 지문은 그대로 돌려준다(견주기가 어긋나 거절된다)
 */
export function strokePrintOf(fill: string): string {
  const m = ANY_PRINT.exec(fill);
  return m === null ? fill : `${m[1]}|${m[2]!.toUpperCase()} ${m[3]}`;
}

/**
 * 지문 견주기 열쇠(D10 ⑤): 장치 공간의 sc·scn(SC·SCN)을 장치 연산자 꼴로 맞춘다 — 되적기가 그것을 장치 연산자로 적으므로 다시 읽은 지문의
 * 연산자만 다르다. 그 밖은 지문 그대로(빗금 붙은 공간은 cs 로 고른 것이라 되적기도 cs 로 적는다)
 */
export function printKey(print: string): string {
  const m = ANY_PRINT.exec(print);
  if (m === null) return print;
  const op = m[2]!, lower = op.toLowerCase();
  if ((lower !== "sc" && lower !== "scn") || !Object.hasOwn(DEVICE_OP, m[1]!)) return print;
  const words = m[3]!.split(" ").filter((w) => w !== "");
  return `${m[1]}|${upper(DEVICE_OP[m[1]!]![0], op !== lower)} ${words.join(" ")}`;
}
