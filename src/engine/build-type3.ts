// 자원 정리(build-resource-walk.ts)에서 Type3 글꼴이 실제로 그리는 글리프 고르기(과제 6 검토 Minor 1).
// Type3 글리프는 저마다 내용 스트림이고 글꼴의 /Resources(없으면 부른 쪽의 자원)를 쓴다. 글꼴을 통째로 "쓴다"고 보면 지운 쪽만 쓰던
// 글리프가 그리는 그림이 남는다. 그래서 글자 보이기 연산(Tj · ' · " · TJ)의 문자열에서 글자 코드를 읽어 /Encoding /Differences 로
// 글리프 이름을 찾고, 그 글리프만 따라 들어간다. 확신할 수 없으면(문자열을 읽지 못함, /Encoding 이 사전이 아니거나 /BaseEncoding 이
// 있음, /Differences 에 없는 코드) 그 글꼴의 모든 글리프를 쓴다고 본다(지우지 않는 쪽이 안전하다).
// Type3 은 단순 글꼴이라 글자 하나가 1바이트 코드다(ISO 32000-1 9.6.5).
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import type { ContentOp } from "./content-tokens.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { readStringBytes } from "./content-strings.ts";

export const SHOW_TEXT_OPS: ReadonlySet<string> = new Set(["Tj", "'", '"', "TJ"]);

/** 글꼴 /Encoding 의 코드 → 글리프 이름. 확신할 수 없으면 null */
function codeNames(ctx: PDFContext, font: PDFDict): Map<number, string> | null {
  const encoding = ctx.lookup(font.get(N("Encoding")));
  if (!(encoding instanceof PDFDict) || encoding.get(N("BaseEncoding")) !== undefined) return null;
  const differences = lookupAs(ctx, encoding.get(N("Differences")), PDFArray);
  const map = new Map<number, string>();
  let code = -1;
  for (const item of differences?.asArray() ?? []) {
    const v = ctx.lookup(item);
    if (v instanceof PDFNumber) code = v.asNumber();
    else if (v instanceof PDFName && code >= 0) map.set(code++, v.decodeText());
    else return null;
  }
  return map;
}

/** 글자 보이기 연산이 보이는 글자 코드(마지막 피연산자 — 문자열 또는 TJ 배열). 읽지 못하면 null */
export function shownCodes(op: ContentOp, bytes: Uint8Array): Uint8Array | null {
  const last = op.operands[op.operands.length - 1];
  if (last?.kind !== "other" || last.start === undefined || last.end === undefined) return null;
  return readStringBytes(bytes, last.start, last.end);
}

export interface GlyphPick {
  readonly streams: readonly PDFStream[];
  /** 글리프가 쓰는 자원 사전(글꼴의 /Resources). 없으면 부른 쪽의 자원 */
  readonly resources: PDFDict | undefined;
}

/** Type3 글꼴 font 로 글자 코드 codes(shownCodes — 읽지 못했으면 null)를 보일 때 그리는 글리프 스트림들(확신할 수 없으면 모든 글리프) */
export function shownGlyphs(ctx: PDFContext, font: PDFDict, codes: Uint8Array | null): GlyphPick {
  const procs = lookupAs(ctx, font.get(N("CharProcs")), PDFDict);
  const resources = lookupAs(ctx, font.get(N("Resources")), PDFDict);
  const names = codes === null ? null : codeNames(ctx, font);
  let wanted: Set<string> | null = null;
  if (codes !== null && names !== null) {
    wanted = new Set();
    for (const code of codes) {
      const name = names.get(code);
      if (name === undefined) {
        wanted = null; // /Differences 에 없는 코드 — 뷰어마다 다르게 고를 수 있다
        break;
      }
      wanted.add(name);
    }
  }
  const streams: PDFStream[] = [];
  for (const [key, value] of procs?.entries() ?? []) {
    const s = ctx.lookup(value);
    if (s instanceof PDFStream && (wanted === null || wanted.has(key.decodeText()))) streams.push(s);
  }
  return { streams, resources };
}
