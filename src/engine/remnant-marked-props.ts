// 표시된 내용 대체 글의 속성 사전 읽기(5단계 B3 과제 8 — remnant-marked.ts 에서 나눔, 고침 1 I1·M3).
// BDC·DP 의 속성 피연산자(인라인 사전 또는 /Properties 이름)에서 ALT_KEYS 를 센다. 이름 속성 사전의 "본 것"은 셈마다 따로 둔다(고침 1 I1):
// 쪽 내용의 쓰임(pageProps — 곳으로, 지울 수 있음)과 폼·Type 3·모양 안의 쓰임(innerNamed — 미뤄 둠)을 따로 본다.
// 쪽 자원 /Properties 가운데 그 쪽 내용이 쓰지 않은 항목도 안쪽 쓰임처럼 다룬다(M3).
// 이름 사전 곳의 owner 는 사전이고 쪽을 담지 않는다 — 여러 쪽이 같은 사전을 쓰면 곳은 처음 쪽에서 한 번만 생긴다(pageProps 가 쪽 사이에 공유).
// 지우기(과제 10 고침 1 — D17 개정)는 이름 사전 **원본**에서 그 열쇠를 지우므로 그 사전의 안쪽 쓰임도 함께 비워진다. 그래서 안쪽 쓰임은 바로 세지 않고
// innerNamed 에 미뤄 두었다가, 훑기가 끝나면(finishMarked) 쪽 쓰임 곳이 없는 사전만 altKept 로 센다 — 셈과 지운 결과가 같다.
// 인라인 사전은 지우기와 같은 렉서(inline-dict.ts)로도 읽어, 지우기가 다시 쓰지 못하는 사전은 곳이 아니라 읽지 못함으로 센다(고침 1 I3·M1).
import { PDFDict, PDFName, type PDFContext } from "@cantoo/pdf-lib";
import { LESS } from "./content-lexer.ts";
import type { ContentOp } from "./content-tokens.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { ALT_KEYS } from "./redact-marked.ts";
import { hasAltName, lexedKeys, parseInline } from "./remnant-inline-props.ts";
import { REMNANT_SOURCE_STRINGS_MAX } from "../core/redact-limits.ts";
import { SourceTally, textOf, type SourceScan } from "./remnant-place.ts";

/**
 * 쪽 사이에 나눠 쓰는 "본 것": 안쪽 스트림·Type 3 글꼴, 쪽 쓰임으로 센 속성 사전, 안쪽 쓰임으로 본 속성 사전과 그 셈(finishMarked 가 센다).
 * innerMax = 안쪽 쓰임 사전 수의 상한(사전마다 문자열 ALT_KEYS 개 — 모두 함께 REMNANT_SOURCE_STRINGS_MAX 를 지킨다, 미뤄 둔 T10 M7). 넘으면 innerLimited
 */
export interface MarkedSeen {
  readonly streams: Set<object>; readonly pageProps: Set<PDFDict>; readonly innerNamed: Map<PDFDict, SourceScan>; readonly innerMax: number; innerLimited: boolean;
}
export const markedSeen = (innerMax = Math.floor(REMNANT_SOURCE_STRINGS_MAX / ALT_KEYS.length)): MarkedSeen =>
  ({ streams: new Set(), pageProps: new Set(), innerNamed: new Map(), innerMax, innerLimited: false });

/** 한 쪽 훑기 상태: 쪽 잎, 쪽 내용의 셈(곳 있음), 안쪽 셈(걸린 수만 altKept 로), 본 것, 이 쪽 내용이 쓴 속성 사전 */
export interface MarkedWalk {
  readonly c: PDFContext; readonly leaf: PDFDict; readonly page: SourceTally; readonly inner: SourceTally;
  readonly seen: MarkedSeen; readonly usedHere: Set<PDFDict>;
}

/** 이름 속성 사전 하나: 쪽 쓰임이면 곳으로 센다(쪽 사이 한 번), 안쪽 쓰임이면 따로 세어 미룬다(finishMarked — 상한을 넘으면 세지 않고 innerLimited) */
function namedProps(w: MarkedWalk, t: SourceTally, d: PDFDict): void {
  if (t !== w.page) {
    if (w.seen.innerNamed.has(d)) return;
    if (w.seen.innerNamed.size >= w.seen.innerMax) return void (w.seen.innerLimited = true);
    const own = new SourceTally("marked", t.index);
    for (const key of ALT_KEYS) own.add({ source: "marked", owner: d, key }, textOf(w.c, d.get(N(key))));
    w.seen.innerNamed.set(d, own.result());
    return;
  }
  w.usedHere.add(d);
  if (w.seen.pageProps.has(d)) return;
  w.seen.pageProps.add(d);
  for (const key of ALT_KEYS) t.add({ source: "marked", owner: d, key }, textOf(w.c, d.get(N(key))));
}

const COUNTED: SourceScan = Object.freeze({ places: [], hits: 0, limited: false, unreadable: 0 });

/**
 * 훑기 끝: 안쪽에서만 쓰인 이름 사전(쪽 쓰임 곳이 없는 것)의 걸린 수를 altKept 로 돌려주고, 그 읽지 못함·한도를 t 에 옮긴다.
 * 쪽 쓰임 곳이 있는 사전은 지우기가 원본에서 비우므로 세지 않는다. 쪽 걸음을 다 돈 뒤 한 번 부른다
 */
export function finishMarked(t: SourceTally, seen: MarkedSeen): number {
  let kept = 0;
  if (seen.innerLimited) t.limit(); // 안쪽 쓰임 사전을 다 세지 못했다(M7)
  for (const [d, r] of seen.innerNamed) {
    if (seen.pageProps.has(d)) continue;
    kept += r.hits;
    for (let i = 0; i < r.unreadable; i++) t.unreadable();
    if (r.limited) t.limit();
    seen.innerNamed.set(d, COUNTED); // 같은 seen 으로 다시 불러도 두 번 세지 않는다
  }
  return kept;
}

/** BDC·DP 하나의 속성 사전에서 대체 글을 센다 */
export function markedProps(w: MarkedWalk, t: SourceTally, bytes: Uint8Array, op: ContentOp, res: PDFDict | undefined): void {
  const props = op.operands[1];
  if (op.operands.length !== 2 || props === undefined) return;
  if (props.kind === "name") {
    const d = lookupAs(w.c, lookupAs(w.c, res?.get(N("Properties")), PDFDict)?.get(PDFName.of(props.value)), PDFDict);
    if (d !== undefined) namedProps(w, t, d);
    return;
  }
  const [s, e] = op.at?.[1] ?? [0, 0];
  if (props.kind !== "other" || bytes[s] !== LESS || bytes[s + 1] !== LESS) return;
  const parsed = parseInline(bytes, s, e);
  const lexed = lexedKeys(bytes, s, e);
  // 못 읽는 사전은 대체 글 열쇠 이름이 보일 때만 읽지 못함으로 센다(미뤄 둔 T10 M6 — 대체 글이 없는 깨진 사전을 남는다고 보이지 않게. 더 세는 쪽으로 넓게 본다)
  if (parsed === undefined) return void (hasAltName(bytes, s, e) && t.unreadable());
  for (const key of ALT_KEYS) {
    const text = textOf(parsed.c, parsed.d.get(N(key)));
    // 지우기가 다시 쓰지 못하는 사전(렉서가 못 읽거나 그 열쇠를 못 찾음)의 대체 글은 곳이 아니라 읽지 못함(남는다고 보인다)
    if (text !== undefined && (lexed === null || !lexed.has(key))) t.unreadable();
    else t.add({ source: "marked", owner: w.leaf, key, index: s }, text);
  }
}

/** 쪽 자원 /Properties 가운데 이 쪽 내용이 쓰지 않은 항목은 안쪽 쓰임으로 미룬다(M3 — finishMarked 가 쪽 쓰임 곳이 없을 때만 센다) */
export function unusedProps(w: MarkedWalk, res: PDFDict | undefined): void {
  for (const [, raw] of lookupAs(w.c, res?.get(N("Properties")), PDFDict)?.entries() ?? []) {
    const d = lookupAs(w.c, raw, PDFDict);
    if (d !== undefined && !w.usedHere.has(d)) namedProps(w, w.inner, d);
  }
}
