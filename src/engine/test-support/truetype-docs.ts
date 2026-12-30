// 엔진 시험 전용(4단계 B 과제 12b 수정 1): 단순 TrueType(/Subtype /TrueType + /FontFile2) 쪽을 손으로 만든다. 나눔 펜(public/fonts)을
// fontkit 으로 부분 글꼴로 줄이고(TTFSubset 은 cmap 을 쓰지 않는다 — 설치본 src/subset/TTFSubset.js encode), 시험이 정한 cmap 표를 붙인다.
// 제품 코드가 import 하지 않는다.
import { PDFDocument } from "@cantoo/pdf-lib";
import fontkit from "@cantoo/fontkit";
import { fontBytes } from "./fonts.ts";

/** cmap 하위 표 하나: (플랫폼, 인코딩) 과 유니코드 → 부분 글꼴 글리프 번호 */
export interface CmapRecord { readonly pid: number; readonly eid: number; readonly map: ReadonlyMap<number, number> }

const be16 = (v: number): number[] => [(v >> 8) & 0xff, v & 0xff];
const be32 = (v: number): number[] => [(v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];

/** 형식 4 하위 표(코드마다 한 구간, idDelta 로 번호 — 끝에 0xFFFF 구간) */
function format4(map: ReadonlyMap<number, number>): number[] {
  const codes = [...map.keys()].sort((a, b) => a - b);
  const segs = [...codes.map((c) => ({ start: c, end: c, delta: (map.get(c)! - c) & 0xffff })), { start: 0xffff, end: 0xffff, delta: 1 }];
  const n = segs.length;
  const body = [
    ...segs.flatMap((s) => be16(s.end)), 0, 0, ...segs.flatMap((s) => be16(s.start)), ...segs.flatMap((s) => be16(s.delta)), ...segs.flatMap(() => be16(0)),
  ];
  const len = 14 + body.length;
  return [...be16(4), ...be16(len), ...be16(0), ...be16(2 * n), ...be16(0), ...be16(0), ...be16(0), ...body];
}

/** cmap 표(기록 차례 그대로) */
export function cmapTable(records: readonly CmapRecord[]): Uint8Array {
  const subs = records.map((r) => format4(r.map));
  const out: number[] = [...be16(0), ...be16(records.length)];
  let off = 4 + 8 * records.length;
  records.forEach((r, i) => {
    out.push(...be16(r.pid), ...be16(r.eid), ...be32(off));
    off += subs[i]!.length;
  });
  for (const s of subs) out.push(...s);
  return Uint8Array.from(out);
}

/** sfnt 의 표를 더하거나 바꾼 새 파일(표 자리는 4바이트 맞춤, checksum 은 0 — fontkit·PDF.js 는 보지 않는다) */
export function withTables(bytes: Uint8Array, change: Readonly<Record<string, Uint8Array>>): Uint8Array {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const o = 12 + 16 * i;
    tables.set(String.fromCharCode(...bytes.subarray(o, o + 4)), bytes.subarray(v.getUint32(o + 8), v.getUint32(o + 8) + v.getUint32(o + 12)));
  }
  for (const [tag, t] of Object.entries(change)) tables.set(tag, t);
  const tags = [...tables.keys()].sort();
  const out: number[] = [...bytes.subarray(0, 4), ...be16(tags.length), 0, 0, 0, 0, 0, 0];
  let off = 12 + 16 * tags.length;
  const pad = (n: number): number => (n + 3) & ~3;
  for (const tag of tags) {
    const t = tables.get(tag)!;
    out.push(...[...tag].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...be32(off), ...be32(t.length));
    off += pad(t.length);
  }
  const file = new Uint8Array(off);
  file.set(out);
  let at = 12 + 16 * tags.length;
  for (const tag of tags) {
    file.set(tables.get(tag)!, at);
    at += pad(tables.get(tag)!.length);
  }
  return file;
}

/** 나눔 펜의 글자들을 부분 글꼴로: 글자 → 새 글리프 번호와 파일(cmap 없음) */
export function penSubset(chars: string): { bytes: Uint8Array; gid: ReadonlyMap<string, number> } {
  const font = fontkit.create(fontBytes("pen-400")) as unknown as import("@cantoo/fontkit").Font;
  const subset = font.createSubset();
  const gid = new Map<string, number>();
  for (const c of chars) gid.set(c, subset.includeGlyph(font.glyphForCodePoint(c.codePointAt(0)!)!));
  return { bytes: subset.encode(), gid };
}

export interface SimpleTrueTypeOptions {
  /** 붙일 cmap 기록 */
  readonly cmap: readonly CmapRecord[];
  /** /Encoding 값(PDF 원문 — 없으면 넣지 않는다) */
  readonly encoding?: string;
  readonly flags?: number;
  /** 모든 코드의 폭(/Widths — 윤곽보다 좁게 두어 상자와 잉크를 가른다) */
  readonly width?: number;
}

/** 단순 TrueType 폰트 하나(/F1)로 content 를 찍은 쪽(원문으로 짜서 pdf-lib 으로 다시 쓴다 — 상호 참조 표를 맞추려고) */
export async function simpleTrueTypeDoc(program: Uint8Array, content: string, opts: SimpleTrueTypeOptions): Promise<Uint8Array> {
  const file = withTables(program, { cmap: cmapTable(opts.cmap) });
  const hex = Array.from(file, (b) => b.toString(16).padStart(2, "0")).join("") + ">";
  const widths = new Array(256).fill(opts.width ?? 100).join(" ");
  const parts = [
    "%PDF-1.7",
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >> endobj",
    `4 0 obj << /Length ${content.length} >> stream\n${content}\nendstream endobj`,
    `5 0 obj << /Type /Font /Subtype /TrueType /BaseFont /PenTest /FirstChar 0 /LastChar 255 /Widths [${widths}] /FontDescriptor 6 0 R` +
      `${opts.encoding === undefined ? "" : ` /Encoding ${opts.encoding}`} >> endobj`,
    `6 0 obj << /Type /FontDescriptor /FontName /PenTest /Flags ${opts.flags ?? 32} /FontBBox [-100 -300 1100 1000] /ItalicAngle 0 /Ascent 800 ` +
      "/Descent -200 /CapHeight 700 /StemV 80 /FontFile2 7 0 R >> endobj",
    `7 0 obj << /Length ${hex.length} /Length1 ${file.length} /Filter /ASCIIHexDecode >> stream\n${hex}\nendstream endobj`,
    "trailer << /Root 1 0 R >>",
    "%%EOF",
  ];
  const doc = await PDFDocument.load(new TextEncoder().encode(parts.join("\n")), { updateMetadata: false });
  return doc.save({ useObjectStreams: false });
}
