// 쪽 밖 출처의 "곳"과 셈(5단계 B3 과제 7 — 계획 D8·D10). 모든 출처(주석·양식·책갈피·목적지·레이블·층, 과제 8 의 문서 정보·XMP·대체 글)가
// 문자열 하나를 scanString 하나로 찾고, SourceTally 로 셈·곳·한도·읽지 못함을 모은다. 걸린 글·말은 곳에 담지 않는다(GC29 — 자리와 셈만).
// 읽지 못한 글은 0 으로 세지 않고 unreadable 로 센다(GC17), 한도에 걸린 출처는 limited(GC18).
import { PDFHexString, PDFName, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDict, PDFObject } from "@cantoo/pdf-lib";
import { REMNANT_SOURCE_STRINGS_MAX } from "../core/redact-limits.ts";
import { findTerms, indexSpent, mergeSpans, type TermIndex } from "../core/remnant-match.ts";
import type { RemnantDocSource } from "../core/remnant-report.ts";
import { foldRemnantText } from "../core/remnant-text.ts";
import { xmlText } from "../core/xml-text.ts";
import { decodePdfText } from "./pdf-text-string.ts";
import { bomlessUtf8, LIMITED, streamText } from "./remnant-stream-text.ts";

export { LIMITED };

/**
 * 걸린 곳 하나: 출처, 그 글을 가진 사전(값이 실제로 든 사전 — 상속 값이면 부모 칸)과 열쇠(배열 값이면 항목 번호). 지우기(과제 10~12)가 이 자리를 고친다.
 * - 곳은 엔진 안에서만 쓴다. 워커 밖 메시지·기록·오류 문구에 넣지 않는다 — 카탈로그 /Dests 곳의 key 는 걸린 이름 자체다(GC29, 고침 1 M5).
 * - dest 이름 트리 곳: owner 는 트리 뿌리, key "Names", index 는 treeEntries(뿌리, "Names") 의 쌍 차례다. 노드 /Limits 곳은 owner 그 노드,
 *   key "Limits", index 0·1. 지우기는 모든 곳을 먼저 모은 뒤(D15) 트리를 바꾸므로 같은 차례로 다시 훑어 옛 열쇠를 얻는다(고침 1 M6).
 * - owner 는 정체로 가른다: 뿌리 사전과 카탈로그 /Dests 가 같은 객체이고 그 열쇠가 /Names 인 병적 꼴에서는 두 곳이 같은 owner·key 를 갖는다.
 */
export interface RemnantPlace { readonly source: RemnantDocSource; readonly owner: PDFDict; readonly key: string; readonly index?: number }
/** 출처 하나의 훑은 결과 */
export interface SourceScan { readonly places: readonly RemnantPlace[]; readonly hits: number; readonly limited: boolean; readonly unreadable: number }
/** 값 하나의 글: 글, 같은 바이트를 달리 읽은 글들(그 가운데 많이 걸린 쪽으로 한 번 센다), 읽지 못함(null), 상한에 걸림(LIMITED), 글이 아님(undefined) */
export type PlaceText = string | readonly string[] | null | typeof LIMITED | undefined;

/** 글 하나를 접어 찾고 걸린 곳 수(합친 구간 수)를 돌려준다 — 모든 출처가 이것 하나를 쓴다(D8) */
export function scanString(index: TermIndex, text: string): number {
  return mergeSpans(findTerms(index, foldRemnantText(text))).length; // 글만 접는다(자리표 없이 — 최종 고침 M2)
}

/**
 * 값(간접이면 따라감)의 글. 문자열·16진 문자열·이름은 decodePdfText(이름은 UTF-8 바이트), 스트림은 streamText.
 * xml 이면(/RC — 리치 텍스트는 XHTML) 꼬리표를 걷어낸 글. 그 밖의 값은 undefined
 */
export function textOf(c: PDFContext, value: PDFObject | undefined, xml = false): PlaceText {
  if (value === undefined) return undefined;
  const v = c.lookup(value);
  if (v instanceof PDFString || v instanceof PDFHexString || v instanceof PDFName) {
    const readings = [decodePdfText(v)];
    if (!(v instanceof PDFName)) readings.push(...bomlessUtf8(v.asBytes()));
    const out = xml ? readings.map(xmlText) : readings;
    return out.length === 1 ? out[0] : out;
  }
  if (v instanceof PDFStream) return streamText(v, xml);
  return undefined;
}

const samePlace = (a: RemnantPlace | undefined, b: RemnantPlace): boolean =>
  a !== undefined && a.owner === b.owner && a.key === b.key && a.index === b.index;

/** 출처 하나의 셈. 문자열 수가 max(기본 REMNANT_SOURCE_STRINGS_MAX)를 넘으면 limited 로 두고 그 뒤 글은 찾지 않는다 */
export class SourceTally {
  /** 이 셈의 출처(곳의 source 와 같다) */
  readonly source: RemnantDocSource;
  readonly #index: TermIndex;
  readonly #max: number;
  readonly #places: RemnantPlace[] = [];
  #hits = 0;
  #strings = 0;
  #limited = false;
  #unreadable = 0;

  constructor(source: RemnantDocSource, index: TermIndex, max: number = REMNANT_SOURCE_STRINGS_MAX) {
    this.source = source;
    this.#index = index;
    this.#max = max;
  }

  /** 곳 하나의 글을 센다. 이어서 같은 곳이 걸리면 곳은 하나로 두고 셈만 더한다. 걸린 수를 돌려준다(과제 8 — 같은 글의 다른 곳을 also 로 더할 때) */
  add(place: RemnantPlace, text: PlaceText): number {
    if (text === undefined) return 0;
    if (text === null) return this.#unreadable++, 0;
    if (text === LIMITED || this.#strings >= this.#max || indexSpent(this.#index)) return (this.#limited = true), 0;
    this.#strings++;
    const n = typeof text === "string" ? scanString(this.#index, text) : Math.max(0, ...text.map((t) => scanString(this.#index, t)));
    if (indexSpent(this.#index)) this.#limited = true; // 대조 일 예산을 다 써 이 글을 끝까지 찾지 못했다 — 셈은 하한(최종 고침 I2, GC18)
    if (n === 0) return 0;
    this.#hits += n;
    if (!samePlace(this.#places.at(-1), place)) this.#places.push(place);
    return n;
  }

  /** 이미 센 같은 글을 가진 다른 곳(같은 스트림의 다른 주인 — 과제 8). 셈은 더하지 않는다 */
  also(place: RemnantPlace): void {
    if (!samePlace(this.#places.at(-1), place)) this.#places.push(place);
  }

  /** 이 셈의 말 색인(같은 말로 따로 세는 셈을 만들 때 — 과제 8 폼 안 대체 글) */
  get index(): TermIndex {
    return this.#index;
  }

  /** 한도·고리에 걸려 다 훑지 못했다 */
  limit(): void {
    this.#limited = true;
  }

  /** 읽지 못한 글 하나 */
  unreadable(): void {
    this.#unreadable++;
  }

  result(): SourceScan {
    return { places: [...this.#places], hits: this.#hits, limited: this.#limited, unreadable: this.#unreadable };
  }
}
