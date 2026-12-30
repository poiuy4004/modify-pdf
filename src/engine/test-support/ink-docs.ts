// 엔진 시험 전용(4단계 B 과제 12b): 보유 글꼴(public/fonts/)을 부분 글꼴로 내장한 쪽을 손으로 짠 내용으로 만들고, PDF.js 로 그린 잉크의
// 화소 경계를 잰다. 제품 코드가 import 하지 않는다.
// pdf-lib 설치본(2.11.1) 확인: PDFFont.encodeText(글) → PDFHexString(부분 글꼴의 글리프 번호 — 처음 쓴 차례), PDFPageLeaf.newFontDictionary,
// 글꼴은 save 때 내장된다(/W 를 고치려면 저장한 뒤 다시 읽어 고친다).
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import fontkit from "@cantoo/fontkit";
import type { FontKey } from "../../core/objects.ts";
import { fontBytes } from "./fonts.ts";
import type { Raster } from "./pdfjs-raster.ts";

export interface InkDocOptions {
  /** 쪽 /Rotate */
  readonly rotate?: number;
  /** 저장한 뒤 CIDFont 의 /W 를 이것으로 갈아 끼운다(전진폭을 윤곽보다 좁게 — 상자와 윤곽을 가르는 시험) */
  readonly w?: readonly (number | readonly number[])[];
  /** 내장할 글꼴 바이트를 바꾼다(예: head.unitsPerEm 을 고친 사본 — withUnitsPerEm) */
  readonly program?: (bytes: Uint8Array) => Uint8Array;
}

/** sfnt 표 디렉터리에서 표 자리 [offset, length](없으면 null) */
export function sfntTable(bytes: Uint8Array, tag: string): [number, number] | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < v.getUint16(4); i++) {
    const o = 12 + 16 * i;
    if (String.fromCharCode(...bytes.subarray(o, o + 4)) === tag) return [v.getUint32(o + 8), v.getUint32(o + 12)];
  }
  return null;
}

/** head.unitsPerEm 만 바꾼 TrueType 사본(윤곽 단위는 그대로 — 글자가 그만큼 작아지거나 커진다). checksum 은 고치지 않는다(fontkit·PDF.js 가 보지 않는다) */
export function withUnitsPerEm(bytes: Uint8Array, upem: number): Uint8Array {
  const out = bytes.slice();
  const [head] = sfntTable(out, "head")!;
  new DataView(out.buffer).setUint16(head + 18, upem);
  return out;
}

/**
 * key 글꼴을 부분 글꼴로 내장한 612×792 쪽 하나. chars 의 글자를 차례로 부분 글꼴에 넣고(글리프 번호 = 처음 쓴 차례), content 는
 * (글 → 16진 문자열, 자원 이름) 으로 내용을 짠다
 */
export async function inkDoc(key: FontKey, chars: string, content: (hex: (s: string) => string, name: string) => string, opts: InkDocOptions = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const page = pdf.addPage([612, 792]);
  const program = opts.program === undefined ? fontBytes(key) : opts.program(fontBytes(key));
  const font = await pdf.embedFont(program, { subset: true });
  const name = page.node.newFontDictionary(font.name, font.ref).asString();
  font.encodeText(chars);
  const hex = (s: string): string => font.encodeText(s).toString();
  page.node.set(PDFName.of("Contents"), pdf.context.register(pdf.context.stream(content(hex, name))));
  if (opts.rotate !== undefined) page.setRotation({ type: "degrees", angle: opts.rotate } as never);
  const saved = await pdf.save({ useObjectStreams: false });
  if (opts.w === undefined) return saved;
  const again = await PDFDocument.load(saved, { updateMetadata: false });
  for (const [, obj] of again.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(PDFName.of("DescendantFonts")) === undefined && obj.get(PDFName.of("CIDSystemInfo")) !== undefined) {
      obj.set(PDFName.of("W"), again.context.obj(opts.w.map((v) => (typeof v === "number" ? PDFNumber.of(v) : again.context.obj([...v])))) as PDFArray);
    }
  }
  return again.save({ useObjectStreams: false });
}

/** 잉크(밝기 합 < 3·200) 화소의 경계 [px0, py0, px1, py1](끝 포함). 없으면 null */
export function inkPixels(r: Raster): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let py = 0; py < r.height; py++) {
    for (let px = 0; px < r.width; px++) {
      const i = (py * r.width + px) * 4;
      if (r.data[i]! + r.data[i + 1]! + r.data[i + 2]! >= 3 * 200) continue;
      x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
    }
  }
  return x0 === Infinity ? null : [x0, y0, x1, y1];
}

/** PDF 상자 [x0, y0, x1, y1] 의 화소 경계(쪽 회전 반영 — 네 꼭짓점의 화소를 감싼 것) */
export function boxPixels(r: Raster, [x0, y0, x1, y1]: readonly number[]): [number, number, number, number] {
  const pts = [[x0!, y0!], [x1!, y0!], [x0!, y1!], [x1!, y1!]].map(([x, y]) => r.pixelOf(x!, y!));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** a(화소 경계)가 b 안에 드는가(slack 화소 여유 — 안티에일리어스 한 칸) */
export const pixelsInside = (a: readonly number[], b: readonly number[], slack = 1): boolean =>
  a[0]! >= b[0]! - slack && a[1]! >= b[1]! - slack && a[2]! <= b[2]! + slack && a[3]! <= b[3]! + slack;

/** CFF INDEX(offSize 4) */
function cffIndex(items: readonly Uint8Array[]): number[] {
  if (items.length === 0) return [0, 0];
  const out = [(items.length >> 8) & 0xff, items.length & 0xff, 4];
  let off = 1;
  const be4 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
  out.push(...be4(off));
  for (const it of items) out.push(...be4((off += it.length)));
  for (const it of items) out.push(...it);
  return out;
}
const dictInt = (v: number): number[] => [29, (v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
const csNum = (v: number): number[] => [28, (v >> 8) & 0xff, v & 0xff];

/**
 * 이름으로 짠 맨 CFF(Type1C) — 글리프마다 사각형 하나 [x0, y0, x1, y1](글리프 공간 1/1000 em). 이름은 CFF 표준 문자열(SID < 391)만
 * 쓴다(String INDEX 를 비운다): sids 는 글리프 1부터의 SID(예: "a" = 66, "b" = 67)
 */
export function nameKeyedCff(glyphs: readonly { readonly sid: number; readonly rect: readonly [number, number, number, number] }[]): Uint8Array {
  const charstring = (r: readonly number[]): Uint8Array => Uint8Array.from([
    ...csNum(r[0]!), ...csNum(r[1]!), 21, ...csNum(r[2]! - r[0]!), 6, ...csNum(r[3]! - r[1]!), 7, ...csNum(r[0]! - r[2]!), 6, 14,
  ]);
  const strings = [Uint8Array.of(14), ...glyphs.map((g) => charstring(g.rect))];
  const header = [1, 0, 4, 4];
  const name = cffIndex([new TextEncoder().encode("TestC")]);
  const charset = [0, ...glyphs.flatMap((g) => [(g.sid >> 8) & 0xff, g.sid & 0xff])];
  const charStrings = cffIndex(strings);
  // 위 사전: charset(15)·CharStrings(17)·Private(18, 크기 0) — 자리는 정해진 길이(5바이트 정수)로 셈한다
  const topLen = 5 + 1 + 5 + 1 + 5 + 5 + 1;
  const topIndexLen = 2 + 1 + 8 + topLen;
  const base = header.length + name.length + topIndexLen + 2 + 2; // + String INDEX(빈) + Global Subr INDEX(빈)
  const csAt = base, stringsAt = base + charset.length, privAt = stringsAt + charStrings.length;
  const top = Uint8Array.from([...dictInt(csAt), 15, ...dictInt(stringsAt), 17, ...dictInt(0), ...dictInt(privAt), 18]);
  return Uint8Array.from([...header, ...name, ...cffIndex([top]), 0, 0, 0, 0, ...charset, ...charStrings]);
}
