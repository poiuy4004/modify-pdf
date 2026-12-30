// 시험 전용: 문서를 엔진의 읽기(loadPdf — 암호 문서면 풀어서)로 읽어 객체 번호마다 「문자열은 바이트로, 스트림은 내용 바이트까지」 적은
// 견주기용 글을 만든다. 문자열의 적는 꼴(리터럴·16진·탈출)과 사전 키 순서는 지우고 값만 남긴다.
// 빼는 것: 객체 스트림·교차 참조 스트림(다시 쓰면 새로 짠다), 암호 사전(/Filter /Standard), 문서 정보의 /ModDate(저장이 고친다),
// 스트림 /Length(암호문 길이와 평문 길이가 다르다), 참조의 번호(쪽 트리를 한 층으로 다시 짜면 /Parent·/Pages 번호가 바뀐다 — R 로만 적는다).
import { createHash } from "node:crypto";
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { loadPdf } from "../load.ts";

const hex = (b: Uint8Array): string => Buffer.from(b).toString("hex");
const IGNORED_KEYS = new Set([PDFName.of("ModDate"), PDFName.of("Length")]);

function show(o: PDFObject | undefined, ignored: ReadonlySet<PDFName>): string {
  if (o === undefined) return "undefined";
  if (o instanceof PDFString || o instanceof PDFHexString) return `<${hex(o.asBytes())}>`;
  if (o instanceof PDFRef) return "R";
  if (o instanceof PDFArray) return `[${o.asArray().map((x) => show(x, ignored)).join(" ")}]`;
  if (o instanceof PDFDict) {
    const keys = o.keys().filter((k) => !IGNORED_KEYS.has(k) && !ignored.has(k)).sort((a, b) => a.asString().localeCompare(b.asString()));
    return `<<${keys.map((k) => `${k.asString()} ${show(o.get(k), ignored)}`).join(" ")}>>`;
  }
  if (o instanceof PDFRawStream) return `${show(o.dict, ignored)}stream:${createHash("sha256").update(o.contents).digest("hex")}`;
  if (o instanceof PDFStream) return `${show(o.dict, ignored)}stream:${createHash("sha256").update(o.getContents()).digest("hex")}`;
  return o.toString();
}

const skipped = (o: PDFObject): boolean => {
  const dict = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null;
  if (dict === null) return false;
  const type = dict.get(PDFName.of("Type"));
  return type === PDFName.of("ObjStm") || type === PDFName.of("XRef") || dict.get(PDFName.of("Filter")) === PDFName.of("Standard");
};

/** 객체 번호(세대 포함) → 견주기용 글. ignoreKeys: 더 뺄 사전 키(쪽을 지운 저장이 빼는 /PageLabels 등) */
export async function objectStrings(bytes: Uint8Array, password?: string, ignoreKeys: readonly string[] = []): Promise<Map<string, string>> {
  return contextStrings((await loadPdf(bytes, password)).context, ignoreKeys);
}

/** 메모리 문서의 객체 번호 → 견주기용 글(저장 전후로 메모리 문서가 그대로인지 볼 때도 쓴다) */
export function contextStrings(ctx: PDFContext, ignoreKeys: readonly string[] = []): Map<string, string> {
  const ignored = new Set(ignoreKeys.map((k) => PDFName.of(k)));
  const out = new Map<string, string>();
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!skipped(obj)) out.set(ref.toString(), show(obj, ignored));
  }
  return out;
}

/** 결과(after)에 있는 객체 가운데 원본(before)에도 있는 것이 모두 같은 값인지. 다른 것의 번호들(없으면 빈 배열)과 견준 수 */
export function diffObjects(before: Map<string, string>, after: Map<string, string>): { differ: string[]; compared: number } {
  const differ: string[] = [];
  let compared = 0;
  for (const [ref, value] of after) {
    const old = before.get(ref);
    if (old === undefined) continue;
    compared++;
    if (old !== value) differ.push(ref);
  }
  return { differ, compared };
}
