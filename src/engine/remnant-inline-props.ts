// 표시된 내용의 인라인 속성 사전 읽기(remnant-marked-props.ts 에서 나눔 — 최종 고침). pdf-lib 파서와 지우기의 렉서(inline-dict.ts) 두 길로 읽는다.
import { PDFContext, PDFDict, PDFObjectParser } from "@cantoo/pdf-lib";
import { entriesOf, InlineUnreadable } from "./inline-dict.ts";
import { ALT_KEYS } from "./redact-marked.ts";

/** 인라인 속성 사전 바이트 [s, e) 를 읽는다(간접 참조는 따라가지 않게 빈 문맥으로). 읽지 못하면 undefined */
export function parseInline(bytes: Uint8Array, s: number, e: number): { c: PDFContext; d: PDFDict } | undefined {
  const c = PDFContext.create();
  try {
    const d = PDFObjectParser.forBytes(bytes.subarray(s, e), c).parseObject();
    return d instanceof PDFDict ? { c, d } : undefined;
  } catch {
    return undefined;
  }
}

/** 인라인 사전 [s, e) 의 맨 위 열쇠(지우기와 같은 렉서). 읽지 못하면 null */
export function lexedKeys(bytes: Uint8Array, s: number, e: number): Set<string> | null {
  try {
    return new Set(entriesOf(bytes, s, e).map((x) => x.key));
  } catch (err) {
    if (err instanceof InlineUnreadable) return null;
    throw err;
  }
}

const ALT_NAMES = new RegExp(`/(?:${ALT_KEYS.join("|")})`), LATIN1 = new TextDecoder("latin1");
/** 바이트 [s, e) 에 대체 글 열쇠 이름(/ActualText·/Alt·/E — 접두로 넓게)이 보이는가. 64KiB 를 넘는 사전은 보인다고 본다(더 세는 쪽) */
export const hasAltName = (bytes: Uint8Array, s: number, e: number): boolean => e - s > 65_536 || ALT_NAMES.test(LATIN1.decode(bytes.subarray(s, e)));
