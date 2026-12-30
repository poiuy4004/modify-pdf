// 기존 그림 편집(5단계 A — 스펙 3.1, 계획 D1·D2): 쪽별 그림 편집 목록. line-edits.ts 의 꼴·연산을 그대로 본뜬다.
// 편집 하나는 "원래 그리기(draw·print) → 지금 모양(delta·removed·replacement)"의 상태다. 같은 그리기를 다시 고치면 그 편집이 바뀐다.
// 불변식: imageEdits 의 키는 order 에 있는 원본 쪽(kind "source")이고, 목록은 비어 있지 않으며 draw 오름차순·중복 없음, 쪽당 IMAGE_EDITS_LIMIT 이하.
// 정규형(D1): removed 면 delta·replacement 가 없고, delta 는 항등이 아니며(성분 차가 모두 IMAGE_MATRIX_EPS 이하면 뺀다) 유한하고 퇴화하지 않는다,
// 셋 다 없으면 편집이 아니다. 쪽을 지우거나 추리면(page-ops.ts) imageEditsKept 로 뺀다.
// 일련번호(imageEditSerial)는 값 안에 두지 않고 객체마다 WeakMap 으로 붙인다 — 실행 취소가 같은 객체로 돌아오면 같은 내용 판이 된다.

import type { Matrix, Rotation } from "./coords.ts";
import type { DocState, PageId } from "./doc-state.ts";
import { IMAGE_EDITS_LIMIT, IMAGE_MATRIX_EPS } from "./image-edit-limits.ts";
import { isIdentity } from "./image-matrix.ts";
import { lineEditablePage } from "./line-edits.ts";
import type { AssetId } from "./objects.ts";
import { hasExactKeys } from "./own-keys.ts";
import { setOwn } from "./own-record.ts";

/**
 * 갈아 끼운 새 그림: 자산 창고의 자산과 그 픽셀 크기, 맞춤 회전 fitRotation = 갈 때의 보이는 회전(원본 /Rotate + 상태 회전).
 * 맞춤 F(image-matrix.ts fitMatrix)는 늘 이 값으로 셈한다 — 지금 회전으로 셈하면 판정이 받은 편집이 쪽을 돌린 뒤 저장·미리보기에서
 * 거절될 수 있다(최종 검토 I1). 그래서 갈아 낀 뒤 쪽을 돌리면 새 그림도 다른 내용처럼 쪽과 함께 돈다
 */
export interface ImageReplacement {
  readonly asset: AssetId;
  readonly width: number;
  readonly height: number;
  readonly fitRotation: Rotation;
}

/** 그림 편집 하나: draw = 그 쪽 원래 내용의 그림 XObject `Do` 순번(0 부터), print = 그리기 지문(16진 16자) */
export interface ImageEdit {
  readonly draw: number;
  readonly print: string;
  /** 사용자 공간 변환 D(결과 M = F·CTM·D — 계획 D3). 없으면 그대로 */
  readonly delta?: Matrix;
  readonly removed?: true;
  readonly replacement?: ImageReplacement;
}

/** 엔진에 보내는 편집 입력의 꼴(프로토콜이 core 를 쓰지 않게 구조로 둔다 — LineEditInputShape 관례). ImageEdit 과 같은 구조 */
export interface ImageEditInputShape {
  readonly draw: number;
  readonly print: string;
  readonly delta?: Matrix;
  readonly removed?: true;
  readonly replacement?: ImageReplacement;
}

/** 편집 값 → 엔진 입력. 선택 필드는 있을 때만 조건부로 펼친다(`undefined` 키를 싣지 않는다) */
export const toImageInput = (e: ImageEdit): ImageEditInputShape => ({
  draw: e.draw,
  print: e.print,
  ...(e.delta !== undefined ? { delta: e.delta } : {}),
  ...(e.removed === true ? { removed: true as const } : {}),
  ...(e.replacement !== undefined ? { replacement: e.replacement } : {}),
});

/**
 * 정규형으로 고친다(D1): removed 면 delta·replacement 를 빼고, 항등 delta 는 뺀다. 남는 것이 없으면 null(편집이 아님).
 * 꼴 검사는 하지 않는다 — 넣기 전에 isImageEdit 로 본다(putImageEdit 가 본다)
 */
export function normalizeImageEdit(e: ImageEdit): ImageEdit | null {
  const head = { draw: e.draw, print: e.print };
  if (e.removed === true) return { ...head, removed: true };
  const delta = e.delta !== undefined && !isIdentity(e.delta) ? e.delta : undefined;
  if (delta === undefined && e.replacement === undefined) return null;
  return { ...head, ...(delta !== undefined ? { delta } : {}), ...(e.replacement !== undefined ? { replacement: e.replacement } : {}) };
}

const NO_EDITS: readonly ImageEdit[] = Object.freeze([]);

/** 그 쪽의 그림 편집(draw 오름차순). 없으면 빈 배열(공유 상수) */
export function imageEditsOn(state: DocState, page: PageId): readonly ImageEdit[] {
  return Object.hasOwn(state.imageEdits, page) ? (state.imageEdits[page] ?? NO_EDITS) : NO_EDITS;
}

/** 그 쪽 그 그리기의 편집. 없으면 undefined */
export function imageEditOf(state: DocState, page: PageId, draw: number): ImageEdit | undefined {
  return imageEditsOn(state, page).find((e) => e.draw === draw);
}

/** 그림 편집이 하나라도 있는가 */
export function hasImageEdits(state: DocState): boolean {
  return Object.keys(state.imageEdits).length > 0;
}

/** imageEdits 에서 page 키만 바꾼 새 표(rest 가 비면 키를 뺀다) */
function withPage(state: DocState, page: PageId, rest: readonly ImageEdit[]): DocState {
  const imageEdits: Record<PageId, readonly ImageEdit[]> = {};
  for (const id of Object.keys(state.imageEdits)) {
    if (id !== page) setOwn(imageEdits, id, state.imageEdits[id]!);
  }
  if (rest.length > 0) setOwn(imageEdits, page, rest);
  return { ...state, imageEdits };
}

/**
 * 그 쪽의 같은 그리기 편집을 바꾸거나 더한다(draw 오름차순). 새 상태.
 * 원본 쪽이 아니거나(lineEditablePage 와 같은 조건), 꼴·정규형이 아니거나(isImageEdit), 쪽당 상한을 넘으면 RangeError
 */
export function putImageEdit(state: DocState, page: PageId, edit: ImageEdit): DocState {
  if (lineEditablePage(state, page) === null) throw new RangeError(`그림을 고칠 수 없는 쪽입니다: ${page}`);
  if (!isImageEdit(edit)) throw new RangeError("그림 편집의 꼴이 맞지 않습니다");
  const next = [...imageEditsOn(state, page).filter((e) => e.draw !== edit.draw), edit].sort((a, b) => a.draw - b.draw);
  if (next.length > IMAGE_EDITS_LIMIT) throw new RangeError(`한 쪽의 그림 편집은 ${IMAGE_EDITS_LIMIT}개까지입니다`);
  return withPage(state, page, next);
}

/** 그 그리기의 편집을 없앤다. 없으면 state 그대로(같은 객체) */
export function dropImageEdit(state: DocState, page: PageId, draw: number): DocState {
  const now = imageEditsOn(state, page);
  if (!now.some((e) => e.draw === draw)) return state;
  return withPage(state, page, now.filter((e) => e.draw !== draw));
}

/** pred 가 참인 쪽의 편집만 남긴 imageEdits. 빠지는 쪽이 없으면 같은 참조 */
export function imageEditsKept(state: DocState, pred: (page: PageId) => boolean): DocState["imageEdits"] {
  const pages = Object.keys(state.imageEdits);
  if (pages.every(pred)) return state.imageEdits;
  const out: Record<PageId, readonly ImageEdit[]> = {};
  for (const page of pages) if (pred(page)) setOwn(out, page, state.imageEdits[page]!);
  return out;
}

function sameMatrix(a: Matrix | undefined, b: Matrix | undefined): boolean {
  return a === undefined || b === undefined ? a === b : a.every((v, i) => v === b[i]);
}

function sameReplacement(a: ImageReplacement | undefined, b: ImageReplacement | undefined): boolean {
  return a === undefined || b === undefined ? a === b : a.asset === b.asset && a.width === b.width && a.height === b.height && a.fitRotation === b.fitRotation;
}

/** 두 편집이 같은 내용인가(객체가 달라도 같으면 참). 행렬은 성분이 정확히 같아야 같다 */
export function sameImageEdit(a: ImageEdit, b: ImageEdit): boolean {
  return a.draw === b.draw && a.print === b.print && a.removed === b.removed && sameMatrix(a.delta, b.delta) && sameReplacement(a.replacement, b.replacement);
}

const serials = new WeakMap<ImageEdit, string>();
let lastSerial = 0;

/** 편집 객체마다 한 번 정해지는 36진 번호(WeakMap). 같은 객체 = 같은 값. 세션 안에서 1부터 늘린다 */
export function imageEditSerial(edit: ImageEdit): string {
  let serial = serials.get(edit);
  if (serial === undefined) {
    lastSerial += 1;
    serial = lastSerial.toString(36);
    serials.set(edit, serial);
  }
  return serial;
}

/** "" 또는 일련번호를 "." 로 이은 것(draw 차례) */
export function imageEditsKey(edits: readonly ImageEdit[]): string {
  return edits.map(imageEditSerial).join(".");
}

const PRINT = /^[0-9a-f]{16}$/;

function isCount(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0;
}

/** 여섯 성분이 유한한 배열이고 |det| > IMAGE_MATRIX_EPS(퇴화하지 않음) */
function isDelta(v: unknown): v is Matrix {
  if (!Array.isArray(v) || v.length !== 6) return false;
  for (let i = 0; i < 6; i++) if (!Object.hasOwn(v, i) || typeof v[i] !== "number" || !Number.isFinite(v[i])) return false;
  const m = v as unknown as Matrix;
  return Math.abs(m[0] * m[3] - m[1] * m[2]) > IMAGE_MATRIX_EPS;
}

/** 갈기 값: 자기 필드 asset(빈 글 아님)·width·height(유한한 양수 — 픽셀)·fitRotation(0·90·180·270)뿐 */
function isReplacement(v: unknown): v is ImageReplacement {
  if (!hasExactKeys(v, ["asset", "width", "height", "fitRotation"])) return false;
  const { asset, width, height, fitRotation } = v;
  const positive = (n: unknown): boolean => typeof n === "number" && Number.isFinite(n) && n > 0;
  const quarter = fitRotation === 0 || fitRotation === 90 || fitRotation === 180 || fitRotation === 270;
  return typeof asset === "string" && asset !== "" && positive(width) && positive(height) && quarter;
}

/**
 * 그림 편집 값의 꼴과 정규형(D1): draw 0 이상 정수, print 16진 16자, 선택 필드 delta(유한·비퇴화·항등 아님)·removed(true 만)·
 * replacement, 그 밖의 필드 없음. removed 면 다른 둘이 없고, 셋 다 없으면 편집이 아니다
 */
export function isImageEdit(v: unknown): v is ImageEdit {
  if (!hasExactKeys(v, ["draw", "print"], ["delta", "removed", "replacement"])) return false;
  const { draw, print } = v;
  if (!isCount(draw) || typeof print !== "string" || !PRINT.test(print)) return false;
  const hasDelta = Object.hasOwn(v, "delta"), hasRemoved = Object.hasOwn(v, "removed"), hasReplacement = Object.hasOwn(v, "replacement");
  if (hasRemoved) return v["removed"] === true && !hasDelta && !hasReplacement;
  if (hasDelta && (!isDelta(v["delta"]) || isIdentity(v["delta"]))) return false;
  if (hasReplacement && !isReplacement(v["replacement"])) return false;
  return hasDelta || hasReplacement;
}
