// 단순 폰트(Type1·TrueType·Type3): 1바이트 코드, 인코딩(+Differences)·ToUnicode 로 글자, /FirstChar·/Widths 로 폭.
// 기본 인코딩은 설치본 PDF.js 와 같은 규칙으로 고른다(line-font-encoding.ts 의 표). PDF.js 가 폰트 프로그램을 읽거나 짐작하는 경우는 모름.
// Differences 는 기본 인코딩 위에 차례대로 덮는다(수가 나오면 거기서 다시 센다). 수·이름이 아닌 항목이 있으면 PDF.js 는 그 폰트를
// 읽지 못하므로(FormatError) 이름표 전체를 모름으로 둔다.
// Type 3 은 폭이 글리프 공간 단위라 /FontMatrix 의 가로 배율 ÷ 0.001 을 곱하고, 행렬이 [a 0 0 d 0 0](a > 0, d ≠ 0) 꼴이 아니면
// trouble "type3-matrix"(그 폰트의 폭은 모두 null). em 배율(emScale)은 세로 배율 ÷ 0.001(과제 5).
import { PDFArray, PDFDict, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import type { CodeUnit } from "./line-cmap.ts";
import type { FontTrouble, LineFont } from "./line-font.ts";
import { ENCODINGS } from "./font-tables.ts";
import { baseEncoding } from "./line-font-encoding.ts";
import { glyphText } from "./line-glyph-name.ts";
import { toUnicodeHas } from "./line-tounicode.ts";
import { brokenFont, dictAt, get, hasFontProgram, nameOf, nameText, numOf, numbersOf, oncePerChar, stripTag, uniqueUnits, type FontLoaders, type ReaderWork, type ToUnicodeState } from "./line-font-dict.ts";
import { MAX_DIFFERENCES } from "./line-font-limits.ts";
import { type3Glyphs } from "./line-font-type3.ts";
import { programOutlines, type1cInk, type InkOf } from "./line-font-ink.ts";
import { simpleTrueTypeInk, type FontEncoding } from "./line-font-truetype.ts";

/**
 * Differences 를 (코드, 이름) 쌍으로. 수는 다시 세는 자리. 수·이름이 아닌 항목이 있거나(PDF.js FormatError) MAX_DIFFERENCES 를 넘으면 null.
 * MAX_NAME_LENGTH 보다 긴 이름은 풀지 않고 모르는 글리프("")로 둔다 — 공유된 배열의 긴 이름을 폰트마다 글리프 이름표에 견주지 않게.
 */
function differencesOf(ctx: PDFContext, diff: PDFArray, work: ReaderWork): [number, string][] | null {
  if (diff.size() > MAX_DIFFERENCES) return null;
  const out: [number, string][] = [];
  // 첫 수보다 앞의 이름은 코드 0 부터(PDF.js 6.5.438 extractDataStructures 의 "let index = 0" — pdf.worker.mjs 42664. 과제 12b 수정 2)
  let code = 0;
  for (let i = 0; i < diff.size(); i++) {
    work.cells++;
    const o = ctx.lookup(diff.get(i));
    if (o instanceof PDFNumber) code = o.asNumber();
    else if (o instanceof PDFName) out.push([code++, nameText(o) ?? ""]);
    else return null;
  }
  return out;
}

/** 기술자 /FontName·사전 /BaseFont. 있는데 이름 객체가 아니거나 너무 길면(깨진 사전 — PDF.js 는 문자열을 이름으로 바꿔 쓴다) namesBroken */
function fontNames(ctx: PDFContext, dict: PDFDict, descriptor: PDFDict | undefined): { fontName: string | undefined; baseFont: string | undefined; namesBroken: boolean } {
  const fn = get(ctx, descriptor, "FontName");
  const bf = get(ctx, dict, "BaseFont");
  const fontName = nameText(fn);
  const baseFont = nameText(bf);
  return { fontName, baseFont, namesBroken: (fn !== undefined && fontName === undefined) || (bf !== undefined && baseFont === undefined) };
}

const unknownNames = (): string[] => new Array<string>(256).fill("");

/** /Encoding 의 이름(/Encoding 이름 또는 사전의 /BaseEncoding)과 Differences. 이름도 사전도 아닌 /Encoding·읽지 못한 Differences 는 null */
function encodingOf(ctx: PDFContext, dict: PDFDict, loaders: FontLoaders): FontEncoding | null {
  const enc = get(ctx, dict, "Encoding");
  // 이름도 사전도 아닌 /Encoding 은 PDF.js 가 FormatError 로 본다 — 모름
  if (enc !== undefined && !(enc instanceof PDFName) && !(enc instanceof PDFDict)) return null;
  const diffObj = enc instanceof PDFDict ? get(ctx, enc, "Differences") : undefined;
  // 여러 폰트가 같은 배열을 가리키면 한 번만 읽는다
  const diff = diffObj instanceof PDFArray ? loaders.memo("differences", diffObj, () => differencesOf(ctx, diffObj, loaders.work)) : [];
  if (diff === null) return null;
  return { name: enc instanceof PDFName ? nameText(enc) : enc instanceof PDFDict ? nameOf(ctx, enc, "BaseEncoding") : undefined, diff };
}

/** 코드 → 글리프 이름(256칸, 모르면 ""). PDF.js 가 합성 폰트로 바꿔 읽는 경우는 "composite" */
function glyphNames(ctx: PDFContext, dict: PDFDict, descriptor: PDFDict | undefined, embedded: boolean, encoding: FontEncoding | null): string[] | "composite" {
  if (encoding === null) return unknownNames();
  const { diff } = encoding;
  const flags = numOf(get(ctx, descriptor, "Flags"));
  const base = baseEncoding({
    subtype: nameOf(ctx, dict, "Subtype"), embedded, hasDescriptor: descriptor !== undefined,
    flags: flags !== undefined && Number.isInteger(flags) ? flags : 0,
    ...fontNames(ctx, dict, descriptor),
    encodingName: encoding.name,
    // PDF.js 의 differences.size(이름 항목 수)
    hasDifferences: diff.length > 0,
  });
  if (base === "composite") return base;
  const names = base === null ? unknownNames() : [...ENCODINGS[base]];
  for (const [code, name] of diff) if (Number.isInteger(code) && code >= 0 && code < 256) names[code] = name;
  return names;
}

interface Widths { readonly first: number; readonly values: readonly (number | null)[]; readonly missing: number | null; readonly scale: number }

/** 폭 표. /FirstChar·/Widths 가 없으면 null(폭의 근거가 없다) */
function widthTable(ctx: PDFContext, dict: PDFDict, descriptor: PDFDict | undefined, scale: number, work: ReaderWork): Widths | null {
  const first = numOf(get(ctx, dict, "FirstChar"));
  const arr = get(ctx, dict, "Widths");
  if (first === undefined || !Number.isInteger(first) || first < 0 || !(arr instanceof PDFArray)) return null;
  const last = numOf(get(ctx, dict, "LastChar"));
  // 코드는 0~255 뿐이라 그 자리(256 − FirstChar 칸)까지만 읽는다 — 공유된 긴 /Widths 를 폰트마다 끝까지 읽지 않게
  const byLast = last !== undefined && Number.isInteger(last) ? last - first + 1 : Infinity;
  const values = numbersOf(ctx, arr, Math.max(0, Math.min(byLast, 256 - first)), work);
  return { first, values, missing: numOf(get(ctx, descriptor, "MissingWidth")) ?? null, scale };
}

/** Type 3 의 폭 배율(가로)과 em 배율(세로 — 음수면 뒤집힘). 행렬이 [a 0 0 d 0 0](a > 0, d ≠ 0)가 아니면 null */
function type3Scale(ctx: PDFContext, dict: PDFDict): { readonly x: number; readonly y: number } | null {
  const m = get(ctx, dict, "FontMatrix");
  if (!(m instanceof PDFArray) || m.size() !== 6) return null;
  const [a, b, c, d, e, f] = numbersOf(ctx, m);
  if (a == null || d == null || !(a > 0) || d === 0 || b !== 0 || c !== 0 || e !== 0 || f !== 0) return null;
  return { x: a / 0.001, y: d / 0.001 };
}

/** 1바이트 코드 단위인가 */
const oneByte = (u: CodeUnit): boolean => u.bytes === 1 && Number.isInteger(u.code) && u.code >= 0 && u.code < 256;

/** 1바이트 코드의 폭(배율을 곱한 것). useMissing: 표 밖이면 /MissingWidth 를 쓰는가(아니면 null — tableWidth) */
function widthAt(widths: Widths | null, u: CodeUnit, useMissing: boolean): number | null {
  if (!oneByte(u) || widths === null) return null;
  const i = u.code - widths.first;
  const w = i >= 0 && i < widths.values.length ? widths.values[i]! : useMissing ? widths.missing : null;
  return w === null ? null : w * widths.scale;
}

/** 이름으로 짠 CFF(/FontFile3 /Type1C)의 윤곽(4단계 B 과제 12b — line-font-ink.ts 의 표). 단순 TrueType 은 line-font-truetype.ts, Type1(/FontFile)은 읽지 않는다 */
async function type1cOf(ctx: PDFContext, dict: PDFDict, descriptor: PDFDict | undefined, names: readonly string[], loaders: FontLoaders): Promise<InkOf | null> {
  if (nameOf(ctx, dict, "Subtype") !== "Type1") return null;
  const outlines = await programOutlines(ctx, descriptor, "Type1C", loaders);
  return outlines === null ? null : type1cInk(outlines, names);
}

export async function readSimpleFont(ctx: PDFContext, dict: PDFDict, id: string, tu: ToUnicodeState, loaders: FontLoaders): Promise<LineFont> {
  const type3 = nameOf(ctx, dict, "Subtype") === "Type3";
  const descriptor = dictAt(ctx, dict, "FontDescriptor");
  const baseName = stripTag(nameOf(ctx, dict, "BaseFont") ?? "");
  const program = hasFontProgram(ctx, descriptor);
  const embedded = type3 || program;
  const encoding = encodingOf(ctx, dict, loaders);
  const names = glyphNames(ctx, dict, descriptor, program, encoding);
  // PDF.js 가 GBK 합성 폰트로 바꿔 읽는 폰트: 1바이트로 읽으면 틀린다
  if (names === "composite") return brokenFont(id);
  const dingbats = /Dingbats/i.test(baseName);
  const encText = names.map((n) => glyphText(n, dingbats));
  const scale = type3 ? type3Scale(ctx, dict) : { x: 1, y: 1 };
  const trouble: FontTrouble | null = scale === null ? "type3-matrix" : null;
  const t3 = type3 ? type3Glyphs(ctx, dict, names, loaders, scale) : null;
  const ink = t3 !== null ? t3.ink : (await type1cOf(ctx, dict, descriptor, names, loaders)) ?? (await simpleTrueTypeInk(ctx, dict, descriptor, encoding, loaders));
  const widths = scale === null ? null : widthTable(ctx, dict, descriptor, scale.x, loaders.work);
  const text = (u: CodeUnit): string | null => {
    if (!oneByte(u) || tu.kind === "bad") return null;
    if (tu.kind === "ok" && toUnicodeHas(tu.tu, u.code, 1)) return tu.tu.text(u.code, 1);
    return encText[u.code] ?? null;
  };

  return {
    id, kind: type3 ? "type3" : "simple", baseName, embedded, vertical: false, trouble,
    // Type 3 만: 글리프 절차가 바깥 색으로 그려지는가(줄 색 서식 — 4단계 B 과제 4)
    ...(t3 !== null ? { type3UsesTextColor: t3.usesTextColor } : {}),
    ...(ink === null ? {} : { ink }),
    emScale: scale?.y ?? 1, widthless: widths === null,
    split: (data) => Array.from(data, (code) => ({ code, bytes: 1 })),
    text,
    width: (u) => widthAt(widths, u, true),
    tableWidth: (u) => widthAt(widths, u, false),
    drawnText: (u) => (oneByte(u) ? (encText[u.code] ?? null) : null),
    // char 는 정규화하지 않고 그대로 견준다(NFC 등은 부르는 쪽 몫). NBSP(U+00A0)는 보통 글자로 다룬다 — 인코딩에 이름 "nbspace" 가
    // 없으면(WinAnsi 의 A0 은 "space") 후보가 없고, 찍힌 적 없는 글자의 거절은 과제 7 이 한다.
    // 어느 갈래의 후보든 text 로 다시 읽어 그 글자일 때만 낸다(ToUnicode 가 덮은 인코딩 코드, 2바이트로 적힌 ToUnicode 키를 거른다).
    codesFor: oncePerChar((char) => {
      if (tu.kind === "bad") return [];
      if (tu.kind === "ok") {
        const fromTu = uniqueUnits(tu.tu.codesOf(char).filter((u) => u.code < 256).map((u) => ({ code: u.code, bytes: 1 })))
          .filter((u) => text(u) === char);
        if (fromTu.length > 0) return fromTu;
      }
      return encText.flatMap((t, code) => (t === char && text({ code, bytes: 1 }) === char ? [{ code, bytes: 1 }] : []));
    }),
    isSpace: (u) => u.bytes === 1 && u.code === 32,
  };
}
