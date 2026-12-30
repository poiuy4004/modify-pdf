// 문서의 "현재 상태"(스펙 3.3 ②, 2단계 스펙 3장). 값은 바꾸지 않고 새로 만든다.
// 쪽 편집 연산은 page-ops.ts, 편집이 건드린 쪽의 기록은 edit-record.ts 에 있다.
// 새로 넣은 개체(3단계)는 objects·layers 에 두고, 개체 연산은 object-ops.ts 에 있다.
// 기존 글 고치기(4단계 A)는 lineEdits 에 두고, 그 연산은 line-edits.ts 에 있다.
// 기존 그림 고치기(5단계 A)는 imageEdits 에 두고, 그 연산은 image-edits.ts 에 있다.
// 가리기 영역(5단계 B1)은 redactions 에 두고, 그 연산은 redactions.ts 에 있다.

import type { Rotation } from "./coords.ts";
// 타입으로만 가져온다(line-edits.ts 가 이 파일을 값으로 쓰지 않지만, 순환을 값으로 만들지 않는다)
import type { LineEdit } from "./line-edits.ts";
import type { ParagraphEdit } from "./paragraph-edits.ts";
import type { ImageEdit } from "./image-edits.ts";
import type { ObjectId, PageObject } from "./objects.ts";
// redactions.ts 는 이 파일을 타입으로만 가져오므로 값 가져오기가 순환을 만들지 않는다
import { hasApplied, type Redaction } from "./redactions.ts";
// scrubs.ts 도 이 파일을 타입으로만 가져온다
import { NO_SCRUBS, type Scrubs } from "./scrubs.ts";
// form-values.ts 는 이 파일을 가져오지 않는다(순환 없음)
import { NO_FIELD_VALUES, type FieldValues } from "./form-values.ts";

export type SourceId = string;
export type PageId = string;

export interface SourceInfo {
  readonly id: SourceId;
  readonly name: string;
  readonly byteLength: number;
  readonly pageCount: number;
}

// 필드를 늘리면 아래 SOURCE_PAGE_KEYS·BLANK_PAGE_KEYS(DocState·SourceInfo 는 DOC_STATE_KEYS·SOURCE_INFO_KEYS)
// 선언이 컴파일 오류가 나므로 거기와 isPristine 의 판정을 함께 고친다.

/** 원본 문서의 쪽. rotation 은 원본의 /Rotate 에 **더하는** 값이다 */
export interface SourcePage {
  readonly kind: "source";
  readonly id: PageId;
  readonly source: SourceId;
  readonly sourceIndex: number;
  readonly rotation: Rotation;
}

/** 원본이 없는 빈 쪽. width·height 는 pt */
export interface BlankPage {
  readonly kind: "blank";
  readonly id: PageId;
  readonly width: number;
  readonly height: number;
  readonly rotation: Rotation;
}

export type PageState = SourcePage | BlankPage;

export interface DocState {
  /** 바탕 문서(처음 연 문서). 쪽이 하나도 남지 않아도 sources 에 남는다 */
  readonly base: SourceId;
  /** 바탕 문서 + 지금 쪽이 하나라도 가리키는 원본 */
  readonly sources: Readonly<Record<SourceId, SourceInfo>>;
  readonly pages: Readonly<Record<PageId, PageState>>;
  readonly order: readonly PageId[];
  /** 새로 넣은 개체(3단계). 번호 → 개체 */
  readonly objects: Readonly<Record<ObjectId, PageObject>>;
  /**
   * 쪽마다 그 쪽 개체 번호(그리는 순서 = 아래 → 위). 개체가 있는 쪽만 키가 있다(빈 목록을 두지 않는다).
   * 불변식(계획 설계 결정 1): 모든 번호는 objects 에 있고, 모든 개체는 정확히 한 쪽 목록에 있으며, 키는 order 에 있는 쪽이다.
   */
  readonly layers: Readonly<Record<PageId, readonly ObjectId[]>>;
  /**
   * 쪽마다 그 쪽의 글 편집(4단계 A — 줄 번호 오름차순, 한 줄에 편집 하나). 편집이 있는 쪽만 키가 있다(빈 목록을 두지 않는다).
   * 불변식: 키는 order 에 있는 원본 쪽(kind "source")이다. 연산은 line-edits.ts
   */
  readonly lineEdits: Readonly<Record<PageId, readonly LineEdit[]>>;
  /**
   * 쪽마다 그 쪽의 문단 편집(5단계 D — 첫 줄 오름차순). 편집이 있는 쪽만 키가 있다(빈 목록을 두지 않는다).
   * 불변식: 키는 order 에 있는 원본 쪽(kind "source")이고, 한 줄은 한 문단 편집에만 들며 같은 쪽 lineEdits 와 줄이 겹치지 않는다. 연산은 paragraph-edits.ts
   */
  readonly paragraphEdits: Readonly<Record<PageId, readonly ParagraphEdit[]>>;
  /**
   * 쪽마다 그 쪽의 그림 편집(5단계 A — draw 오름차순, 한 그리기에 편집 하나). 편집이 있는 쪽만 키가 있다(빈 목록을 두지 않는다).
   * 불변식: 키는 order 에 있는 원본 쪽(kind "source")이다. 연산은 image-edits.ts
   */
  readonly imageEdits: Readonly<Record<PageId, readonly ImageEdit[]>>;
  /**
   * 쪽마다 그 쪽의 가리기 영역(5단계 B1 — id 오름차순). 영역이 있는 쪽만 키가 있다(빈 목록을 두지 않는다).
   * 불변식: 키는 order 에 있는 쪽(원본·빈 쪽 모두)이다. 적용하지 않은 영역은 파일에 영향이 없다(계획 D3). 연산은 redactions.ts
   */
  readonly redactions: Readonly<Record<PageId, readonly Redaction[]>>;
  /** 지우기 선택(5단계 B3 D13 — 켜진 것이 있으면 효력, [적용] 커밋만 켠다. isPristine 은 보지 않고 저장 갈래가 scrubsInEffect 를 함께 본다). 연산은 scrubs.ts */
  readonly scrubs: Scrubs;
  /** 양식 칸 값(5단계 C D4 — 칸 전체 이름 → 값). 바탕 문서의 칸만. 원래 값과 같으면 키가 없다. 연산은 form-values.ts */
  readonly fieldValues: FieldValues;
}

// isPristine 이 아는 쪽 필드. 쪽 모양에 필드가 늘면 satisfies 가 컴파일 오류를 낸다.
// 런타임에서는 여기에 없는 필드가 있으면 변경이 있는 것으로 본다(외부 데이터는 타입이 막지 못한다).
const SOURCE_PAGE_KEYS = { kind: true, id: true, source: true, sourceIndex: true, rotation: true } as const satisfies Record<
  keyof SourcePage,
  true
>;
const BLANK_PAGE_KEYS = { kind: true, id: true, width: true, height: true, rotation: true } as const satisfies Record<
  keyof BlankPage,
  true
>;
// 상태 최상위·원본 정보의 필드도 같은 방식으로 지킨다. 편집 필드(예: 3단계의 주석)를 더하고 isPristine 을 고치지 않으면
// 그 편집만 한 상태가 "원본 그대로"로 판정되어 내려받기가 원본 바이트를 준다 — 모르는 필드가 있으면 거짓으로 둔다.
// 내보낸 상수이고 isPristine 이 런타임에 이 키를 읽으므로 얼려 둔다
export const DOC_STATE_KEYS = Object.freeze({
  base: true,
  sources: true,
  pages: true,
  order: true,
  objects: true,
  layers: true,
  lineEdits: true,
  paragraphEdits: true,
  imageEdits: true,
  redactions: true,
  scrubs: true,
  fieldValues: true,
} as const) satisfies Record<keyof DocState, true>;
const SOURCE_INFO_KEYS = { id: true, name: true, byteLength: true, pageCount: true } as const satisfies Record<
  keyof SourceInfo,
  true
>;
const KNOWN_PAGE_KEYS: Readonly<Record<PageState["kind"], readonly string[]>> = {
  source: Object.keys(SOURCE_PAGE_KEYS),
  blank: Object.keys(BLANK_PAGE_KEYS),
};

export function createDocState(source: SourceInfo): DocState {
  const pages: Record<PageId, PageState> = {};
  const order: PageId[] = [];
  for (let index = 0; index < source.pageCount; index++) {
    const id = `${source.id}:${index}`;
    pages[id] = { kind: "source", id, source: source.id, sourceIndex: index, rotation: 0 };
    order.push(id);
  }
  return { base: source.id, sources: { [source.id]: { ...source } }, pages, order, objects: {}, layers: {}, lineEdits: {}, paragraphEdits: {}, imageEdits: {}, redactions: {}, scrubs: NO_SCRUBS, fieldValues: NO_FIELD_VALUES };
}

const NO_OBJECTS: readonly ObjectId[] = Object.freeze([]);

/** 쪽의 개체 번호(아래 → 위). 없으면 빈 배열(공유 상수) */
export function objectsOn(state: DocState, page: PageId): readonly ObjectId[] {
  return Object.hasOwn(state.layers, page) ? (state.layers[page] ?? NO_OBJECTS) : NO_OBJECTS;
}

/** 개체가 하나라도 있는가 */
export function hasObjects(state: DocState): boolean {
  return Object.keys(state.objects).length > 0;
}

/** 값이 평범한 객체이고 자기 필드가 없는가 */
function isEmptyRecord(v: unknown): boolean {
  return typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length === 0;
}

/** 객체의 자기 필드가 known 에 든 것뿐인가 */
function onlyKeys(obj: object, known: readonly string[]): boolean {
  return Object.keys(obj).every((k) => known.includes(k));
}

/** 쪽이 자기 모양의 필드만 갖는가(모르는 kind·필드가 있으면 거짓) */
function hasOnlyKnownKeys(page: PageState): boolean {
  const known = Object.hasOwn(KNOWN_PAGE_KEYS, page.kind) ? KNOWN_PAGE_KEYS[page.kind] : undefined;
  if (known === undefined) return false;
  return Object.keys(page).length === known.length && onlyKeys(page, known);
}

/** order 의 index 번째 쪽이 바탕 문서의 index 번째 쪽인가(회전은 보지 않는다) */
function isBasePageAt(state: DocState, index: number): boolean {
  const pageId = state.order[index];
  if (pageId === undefined) return false;
  const page = state.pages[pageId];
  return page !== undefined && page.kind === "source" && page.id === pageId && page.source === state.base && page.sourceIndex === index;
}

/** 결과의 쪽 차례가 바탕 문서와 같은가(회전은 보지 않는다): 원본 하나, 빈 쪽 없음, 순서 그대로 */
export function sameSequenceAsBase(state: DocState): boolean {
  const sourceIds = Object.keys(state.sources);
  if (sourceIds.length !== 1 || sourceIds[0] !== state.base) return false;
  const source = state.sources[state.base];
  if (source === undefined || source.id !== state.base) return false;

  if (state.order.length !== source.pageCount) return false;
  if (Object.keys(state.pages).length !== state.order.length) return false;
  for (let index = 0; index < state.order.length; index++) {
    if (!isBasePageAt(state, index)) return false;
  }
  return true;
}

/** 값이 평범한 객체인가(배열·null 이 아님) */
function isRecord(v: unknown): v is object {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// 원본이 하나(= base)이고, 쪽 순서가 원본 그대로이며, 빈 쪽·회전·개체·글 편집·그림 편집·적용된 가리기 영역·모르는 필드가 없으면 참.
// 적용하지 않은 가리기 영역은 파일을 바꾸지 않으므로 있어도 참이다(계획 D3·약속 16-①③ — 개정 1 I9).
// 참조가 아니라 구조로 판정한다 — 편집했다가 손으로 되돌린 상태도 참이다(내려받기는 원본 바이트 그대로).
export function isPristine(state: DocState): boolean {
  if (!onlyKeys(state, Object.keys(DOC_STATE_KEYS))) return false;
  // 개체·글 편집·그림 편집이 하나도 없어야 한다. 필드가 빠진(외부 데이터) 상태도 원본 그대로로 보지 않는다
  if (!isEmptyRecord(state.objects) || !isEmptyRecord(state.layers) || !isEmptyRecord(state.lineEdits) || !isEmptyRecord(state.paragraphEdits) || !isEmptyRecord(state.imageEdits)) return false;
  // 가리기는 표가 있어야 하고(빠진 외부 데이터는 원본 그대로가 아님) 적용된 영역이 없어야 한다 — 꼴이 깨진 영역은 hasApplied 가 적용된 것으로 본다
  if (!isRecord(state.redactions) || hasApplied(state)) return false;
  // 채운 양식 칸 값이 있으면(5단계 C) 원본 그대로가 아니다. 표가 빠진 외부 데이터도 거짓
  if (!isRecord(state.fieldValues) || Object.keys(state.fieldValues).length > 0) return false;
  if (!sameSequenceAsBase(state)) return false;
  // sameSequenceAsBase 가 참이면 원본은 base 하나다
  const source = state.sources[state.base];
  if (source === undefined || !onlyKeys(source, Object.keys(SOURCE_INFO_KEYS))) return false;
  for (const pageId of state.order) {
    const page = state.pages[pageId];
    if (page === undefined || page.rotation !== 0 || !hasOnlyKnownKeys(page)) return false;
  }
  return true;
}
