// 가리기 쪽 훑기의 연산자 → 처리 표(5단계 B1 과제 4 — 계획 D8, 개정 1 I16/D29·M6). 걷는 상태는 redact-scan-state.ts.
// 여기 없는 연산자(글자·BT/ET·d0/d1·BX/EX·모르는 낱말 등)는 경로·그림·표시에 닿지 않으므로 넘긴다(클립은 ClipTracker 가 따로 본다).
import { LESS } from "./content-lexer.ts";
import type { Cmd } from "./line-cmd.ts";
import { numbers } from "./line-cmd.ts";
import { mulM } from "../core/image-matrix.ts";
import type { Box, Matrix } from "../core/coords.ts";
import { EVERYWHERE, boundsOf } from "../core/redact-geometry.ts";
import { IMAGE_MATRIX_EPS } from "../core/image-edit-limits.ts";
import { inlineDictNames } from "./redact-scan-res.ts";
import { ScanLimitError, type ScanState } from "./redact-scan-state.ts";
import type { MarkedProps, ScanEntry } from "./redact-scan.ts";
import type { XObjectKind } from "./redact-scan-res.ts";

type Handler = (s: ScanState, c: Cmd) => void;

const lastName = (c: Cmd): string | null => {
  const o = c.operands[c.operands.length - 1];
  return o?.kind === "name" ? o.value : null;
};

function concat(s: ScanState, c: Cmd): void {
  const m = numbers(c, 6) as Matrix | null;
  const next = m === null || s.gfx.ctm === null ? null : mulM(m, s.gfx.ctm);
  s.gfx.ctm = next !== null && next.every(Number.isFinite) ? next : null; // 넘친 CTM 은 모름(image-draws.ts 와 같다)
}

/** 경로 연산자: 피연산자가 n 개의 유한한 수면 점들(CTM 으로 옮김)을 넣는다 */
function pathRow(op: string, n: number, add: (s: ScanState, v: number[]) => void): [string, Handler] {
  return [op, (s, c) => {
    const v = numbers(c, n);
    if (v !== null && s.gfx.ctm !== null) add(s, v);
    s.pathOp(c, v !== null);
  }];
}

const PATH_ROWS: readonly [string, Handler][] = [
  pathRow("m", 2, (s, v) => s.path.move(s.point(v[0]!, v[1]!)!)),
  pathRow("l", 2, (s, v) => s.path.line(s.point(v[0]!, v[1]!)!)),
  pathRow("c", 6, (s, v) => s.path.curve(s.point(v[0]!, v[1]!)!, s.point(v[2]!, v[3]!)!, s.point(v[4]!, v[5]!)!)),
  // v: 첫 조절점 = 지금 점(없으면 끝점), y: 둘째 조절점 = 끝점
  pathRow("v", 4, (s, v) => {
    const end = s.point(v[2]!, v[3]!)!;
    s.path.curve(s.path.current() ?? end, s.point(v[0]!, v[1]!)!, end);
  }),
  pathRow("y", 4, (s, v) => {
    const end = s.point(v[2]!, v[3]!)!;
    s.path.curve(s.point(v[0]!, v[1]!)!, end, end);
  }),
  pathRow("h", 0, (s) => s.path.close()),
  pathRow("re", 4, (s, v) => s.path.rect(v[0]!, v[1]!, v[2]!, v[3]!, s.gfx.ctm!)),
];

/** 폼 Do 의 상자(D11): /BBox 를 /Matrix·CTM 으로 옮긴 네 꼭짓점의 경계 상자. 어느 하나라도 모르면 모든 곳 */
function formBox(s: ScanState, bbox: Box | null, matrix: Matrix | null): Box {
  if (bbox === null || matrix === null || s.gfx.ctm === null) return EVERYWHERE;
  const m = mulM(matrix, s.gfx.ctm);
  const at = (x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
  const box = boundsOf([at(bbox[0], bbox[1]), at(bbox[2], bbox[1]), at(bbox[2], bbox[3]), at(bbox[0], bbox[3])]);
  return box.every(Number.isFinite) ? box : EVERYWHERE;
}

/** 축 정렬 또는 90° 돌림 행렬인가(ClipTracker 의 사각 클립과 같은 판정) */
function axisAligned(m: Matrix): boolean {
  const small = (x: number): boolean => Math.abs(x) <= IMAGE_MATRIX_EPS;
  return (small(m[1]) && small(m[2])) || (small(m[0]) && small(m[3]));
}

/**
 * 폼 내용의 시작 클립(D14): 바깥 클립 ∩ 폼 상자. 바깥이 복잡하거나, 폼 상자를 모르거나(/BBox·행렬·CTM), 폼 공간이 기울어 상자가 사각이 아니면 "complex".
 * 겹치지 않으면 넓이 0 상자(ClipTracker 의 교집합과 같다)
 */
function startClip(s: ScanState, box: Box, m: Matrix | null): Box | "complex" {
  const outer = s.clip.current().clip;
  if (outer.kind === "complex" || m === null || !axisAligned(m) || !box.every(Number.isFinite)) return "complex";
  if (outer.kind === "none") return box;
  const x0 = Math.max(outer.box[0], box[0]), y0 = Math.max(outer.box[1], box[1]);
  return [x0, y0, Math.max(x0, Math.min(outer.box[2], box[2])), Math.max(y0, Math.min(outer.box[3], box[3]))];
}

/** 폼 Do 의 시작 상태(D14·I10): /Matrix 를 곱한 CTM(넘치면 모름), 지금 선 굵기·미터·무늬, 바깥 클립 ∩ 폼 상자 */
function formEntry(s: ScanState, x: Extract<XObjectKind, { kind: "form" }>, box: Box): ScanEntry {
  const m = x.matrix === null || s.gfx.ctm === null ? null : mulM(x.matrix, s.gfx.ctm);
  const ctm = m !== null && m.every(Number.isFinite) ? m : null;
  return { ctm, lw: s.gfx.lw, ml: s.gfx.ml, clip: startClip(s, box, ctm), fillPattern: s.gfx.fill, strokePattern: s.gfx.stroke };
}

/** Do: 쪽 자원의 그림·폼만 낸다(없는 이름·다른 갈래는 그리는 것이 없다). 글 객체 안이어도 낸다 */
function drawXObject(s: ScanState, c: Cmd): void {
  const name = lastName(c);
  const x = name === null ? null : s.res.xobject(name);
  if (x === null) return;
  const nameAt = c.at[c.at.length - 1]!; // lastName 이 읽은 마지막 피연산자의 자리(5단계 B2 과제 6a·7 — 새 이름을 그 자리에 적는다)
  if (x.kind === "image") s.items.push({ kind: "image", start: c.start, end: c.end, name: name!, nameAt, ref: x.ref, quad: s.quad(), ctm: s.gfx.ctm });
  else {
    const box = formBox(s, x.bbox, x.matrix);
    s.items.push({ kind: "form", start: c.start, end: c.end, name: name!, nameAt, ref: x.ref, box, ctm: s.gfx.ctm, entry: formEntry(s, x, box) });
  }
}

/** BDC: 태그 이름 + 속성(이름 또는 인라인 사전). 그 밖의 꼴은 어느 대체 글이 붙는지 몰라 쪽을 읽지 못함으로 */
function beginMarked(s: ScanState, c: Cmd): void {
  const [tag, props] = c.operands;
  if (c.operands.length !== 2 || tag?.kind !== "name") throw new ScanLimitError("BDC 피연산자를 알 수 없음");
  let p: MarkedProps;
  if (props?.kind === "name") p = { kind: "named", name: props.value };
  else {
    const [st, en] = c.at[1]!;
    if (props?.kind !== "other" || s.bytes[st] !== LESS || s.bytes[st + 1] !== LESS) throw new ScanLimitError("BDC 속성을 알 수 없음");
    p = { kind: "inline", keys: inlineDictNames(s.bytes, st, en) };
  }
  s.beginMarked(c, tag.value, p);
}

function beginMarkedNoProps(s: ScanState, c: Cmd): void {
  const [tag] = c.operands;
  if (c.operands.length !== 1 || tag?.kind !== "name") throw new ScanLimitError("BMC 피연산자를 알 수 없음");
  s.beginMarked(c, tag.value, { kind: "none" });
}

/** gs 의 /LW·/ML(없으면 그대로, 모르면 null). 피연산자가 틀리면 어느 사전인지 몰라 둘 다 모름 */
function gstate(s: ScanState, c: Cmd): void {
  const name = c.operands.length === 1 ? lastName(c) : null;
  const v = name === null ? { lw: null, ml: null } : s.res.gsStroke(name);
  if (v.lw !== undefined) s.gfx.lw = v.lw;
  if (v.ml !== undefined) s.gfx.ml = v.ml;
}

/** 색 연산자(D29): scn·SCN 의 이름 피연산자면 그 무늬의 갈래, 그 밖의 색·색 공간 바꾸기는 무늬 없음 */
function colorRows(ops: readonly string[], key: "fill" | "stroke", named: boolean): [string, Handler][] {
  return ops.map((op) => [op, (s, c) => {
    const name = named ? lastName(c) : null;
    s.gfx[key] = name === null ? null : s.res.pattern(name);
  }]);
}

const scalar = (key: "lw" | "ml"): Handler => (s, c) => {
  const v = numbers(c, 1);
  s.gfx[key] = v === null ? null : v[0]!;
};

const PAINT_OPS = ["S", "s", "f", "F", "f*", "B", "B*", "b", "b*"];

export const SCAN_OPS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  ["q", (s) => s.push()],
  ["Q", (s) => s.pop()],
  ["cm", concat],
  ["w", scalar("lw")],
  ["M", scalar("ml")],
  ["gs", gstate],
  ...PATH_ROWS,
  ...PAINT_OPS.map((op): [string, Handler] => [op, (s, c) => s.paint(c)]),
  ["n", (s) => s.endPath()],
  ["W", (s) => { s.pendingClip = true; }],
  ["W*", (s) => { s.pendingClip = true; }],
  ["sh", (s, c) => { s.items.push({ kind: "shading", start: c.start, end: c.end, clip: s.clipBox(), pattern: null }); }],
  ["Do", drawXObject],
  ["BDC", beginMarked],
  ["BMC", beginMarkedNoProps],
  ["EMC", (s, c) => s.endMarked(c)],
  ...colorRows(["g", "rg", "k", "cs", "sc"], "fill", false),
  ...colorRows(["G", "RG", "K", "CS", "SC"], "stroke", false),
  ...colorRows(["scn"], "fill", true),
  ...colorRows(["SCN"], "stroke", true),
]);
