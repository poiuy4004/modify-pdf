// 이름 있는 목적지 찾기(엔진 재검토 r4 Minor 4·5·12 — 바탕 풀기와 끼워 넣기 다시 적기가 함께 쓰는 한 곳).
// PDF.js(설치본 pdfjs-dist 6.5.438 worker 의 Catalog.getDestination·#readDests·destinations)와 같은 규칙:
//  - 링크의 이름(이름 객체·문자열)은 디코드한 글(stringToPDFString — UTF-16BE·UTF-16LE·UTF-8 BOM, 아니면 PDFDocEncoding)로 찾는다.
//  - 1차: 그 글과 **날 열쇠가 같은** 항목을 이름 트리(/Names /Dests)에서, 다음 카탈로그 /Dests 사전에서.
//  - 2차: 모든 열쇠를 디코드한 표(이름 트리가 먼저 — 트리 안에서는 뒤 항목이 이긴다, /Dests 는 비어 있는 열쇠에만)에서.
//  - 값이 목적지(배열, 또는 /D 가 배열인 사전)가 아니면 없는 것으로 보고 다음 자리를 본다.
// 이름 트리·/Dests 는 처음 찾을 때(또는 snapshot) 한 번 읽어 그 표를 계속 쓴다(build-trees.ts 의 한도 — 넘으면 트리는 없는 것으로, tree() 는 null).
// 그래서 이름을 지운 뒤(build-dests.ts)의 찾기(동작 정리)도 지우기 전 표로 판정한다 — 지운 쪽을 가리키던 이름의 /GoTo 를 뺀다.
// pdf-lib 설치본(2.11.1) 확인: PDFString·PDFHexString.asBytes, PDFName.decodeText(#xx 를 푼 바이트를 latin1 글자로). 날 열쇠를 글로 푸는 decodeRawText 는
// pdf-text-string.ts(5단계 B3 과제 4 — 남은 곳 찾기와 함께 쓴다).
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { treeEntries } from "./build-trees.ts";
import { decodeRawText } from "./pdf-text-string.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** 이름·문자열의 날 열쇠(바이트를 latin1 글자로). 이름·문자열이 아니면 undefined */
export function nameKey(value: PDFObject): string | undefined {
  if (value instanceof PDFString || value instanceof PDFHexString) {
    let s = ""; // 워커에는 Buffer 가 없다
    for (const b of value.asBytes()) s += String.fromCharCode(b);
    return s;
  }
  if (value instanceof PDFName) return value.decodeText();
  return undefined;
}

export interface NameLookup {
  /** 이름 있는 목적지의 값(날 열쇠 raw — nameKey). 없으면 undefined */
  find(raw: string): PDFObject | undefined;
  /** 이름 트리의 날 열쇠 → 값. 한도를 넘었으면 null */
  tree(): ReadonlyMap<string, PDFObject> | null;
  /** 이름 표(트리·/Dests)를 지금 읽어 둔다 — 이름을 지우기 전에 불러, 뒤의 찾기도 지우기 전 표로 판정하게(build-dests.ts) */
  snapshot(): void;
}

/** 값이 목적지인가(PDF.js fetchDest: 배열, 또는 /D 가 배열인 사전). 목적지 이름 바꾸기(scrub-dest-resolve.ts)가 같은 풀기를 따라 하며 쓴다 */
export function isDest(c: PDFContext, v: PDFObject | undefined): v is PDFObject {
  const d = c.lookup(v);
  return (d instanceof PDFDict ? c.lookup(d.get(N("D"))) : d) instanceof PDFArray;
}

/** 문서 하나(바탕 결과·끼워 넣는 원본 사본)의 이름 있는 목적지 찾기 */
export function nameLookup(c: PDFContext, catalog: PDFDict): NameLookup {
  let tree: Map<string, PDFObject> | null | undefined;
  let decoded: Map<string, PDFObject> | undefined;
  let destsRaw: Map<string, PDFObject> | undefined;
  // /Dests 사전의 날 열쇠(이름의 #xx 를 푼 글) → 값. PDFName.of(글) 로 찾으면 글 속의 "#xx" 를 한 번 더 풀어 버린다
  const dests = (): Map<string, PDFObject> =>
    (destsRaw ??= new Map((lookupAs(c, catalog.get(N("Dests")), PDFDict)?.entries() ?? []).map(([k, v]) => [k.decodeText(), v] as [string, PDFObject])));
  const readTree = (): Map<string, PDFObject> | null => {
    if (tree !== undefined) return tree;
    const root = lookupAs(c, catalog.get(N("Names")), PDFDict)?.get(N("Dests"));
    const entries = root === undefined ? [] : treeEntries(c, root, "Names");
    tree = entries === null ? null : new Map(entries.flatMap(([k, v]) => { const key = nameKey(c.lookup(k) as PDFObject); return key === undefined ? [] : [[key, v] as [string, PDFObject]]; }));
    return tree;
  };
  const readDecoded = (): Map<string, PDFObject> => {
    if (decoded !== undefined) return decoded;
    decoded = new Map();
    for (const [k, v] of readTree() ?? []) if (isDest(c, v)) decoded.set(decodeRawText(k), v);
    for (const [k, v] of dests()) {
      const key = decodeRawText(k);
      if (!decoded.has(key) && isDest(c, v)) decoded.set(key, v);
    }
    return decoded;
  };
  return {
    tree: readTree,
    snapshot() {
      readTree();
      dests();
    },
    find(raw) {
      const id = decodeRawText(raw);
      const first = [readTree()?.get(id), dests().get(id)].find((v) => isDest(c, v));
      return first ?? readDecoded().get(id);
    },
  };
}
