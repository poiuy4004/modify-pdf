// 목적지 이름 풀기를 "어느 항목인가"까지 따라 하기(5단계 B3 과제 12 — 계획 D19). build-dest-names.ts 의 nameLookup 과 같은 규칙이다:
//  1차 — 가리키는 이름을 푼 글과 날 열쇠가 같은 트리 항목(같은 열쇠가 여럿이면 뒤 항목), 다음 카탈로그 /Dests 열쇠. 값이 목적지가 아니면 다음 자리.
//  2차 — 모든 열쇠를 푼 글의 표(트리가 먼저 — 트리 안에서는 뒤가 이긴다, /Dests 는 비어 있는 글에만, 목적지 값만).
// nameLookup 은 값만 돌려주는데, 같은 목적지 값을 여러 이름이 나눠 쓸 수 있어 값으로는 항목을 가를 수 없다. 그래서 항목(트리 쌍 차례·카탈로그 열쇠)을 돌려준다.
// 가리키는 곳은 바꾸기 전에 풀린 항목의 새 이름으로 고친다 — 날 바이트가 달라도(UTF-16 등) 같은 항목을 가리키던 곳은 같은 새 이름이 되어 쪽이 바뀌지 않는다.
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { isDest, nameKey } from "./build-dest-names.ts";
import { decodeRawText } from "./pdf-text-string.ts";

/** 항목: 트리 쌍 "t:차례", 카탈로그 열쇠 "c:날 열쇠" */
export type DestEntry = `t:${number}` | `c:${string}`;

/** 날 열쇠 → 풀리는 항목과 그 값(없으면 undefined) */
export type Resolve = (raw: string) => { readonly entry: DestEntry; readonly value: PDFObject } | undefined;

/** 트리 쌍(없으면 null)과 카탈로그 /Dests 의 [날 열쇠, 값]으로 푸는 함수 — 바꾸기 전 문서로도, 계획한 바꾼 뒤 모양으로도 만든다 */
export function destResolver(c: PDFContext, pairs: readonly [PDFObject, PDFObject][] | null, catalog: readonly (readonly [string, PDFObject])[]): Resolve {
  const treeRaw = new Map<string, number>();
  pairs?.forEach(([k], i) => {
    const key = nameKey(c.lookup(k) as PDFObject);
    if (key !== undefined) treeRaw.set(key, i);
  });
  const cat = new Map(catalog);
  const decoded = new Map<string, DestEntry>();
  // nameLookup 의 Map 과 같은 차례(열쇠가 처음 나온 자리, 값은 뒤 항목)
  for (const [key, i] of treeRaw) if (isDest(c, pairs![i]![1])) decoded.set(decodeRawText(key), `t:${i}`);
  for (const [key, v] of cat) if (!decoded.has(decodeRawText(key)) && isDest(c, v)) decoded.set(decodeRawText(key), `c:${key}`);
  const valueOf = (e: DestEntry): PDFObject => (e.startsWith("t:") ? pairs![Number(e.slice(2))]![1] : cat.get(e.slice(2))!);
  return (raw) => {
    const id = decodeRawText(raw);
    const i = treeRaw.get(id);
    const e: DestEntry | undefined = i !== undefined && isDest(c, pairs![i]![1]) ? `t:${i}` : isDest(c, cat.get(id)) ? `c:${id}` : decoded.get(id);
    return e === undefined ? undefined : { entry: e, value: valueOf(e) };
  };
}
