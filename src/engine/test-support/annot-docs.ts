// 시험 전용(3단계 과제 8): 주석(글자 표시·메모) 시험의 합성 문서·개체·되읽기 도우미(Node 전용, 본 코드에서 가져오지 않는다).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import type { PDFRef } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { MarkObject, MarkStyle, NoteObject } from "../../core/objects.ts";

const N = (s: string): PDFName => PDFName.of(s);

/** 글자 표시: 사각 영역 하나(쪽 공간 축 정렬 x0..x1 × y0..y1)의 /QuadPoints 순서 — 왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래 */
export const axisQuad = (x0: number, y0: number, x1: number, y1: number): number[] => [x0, y1, x1, y1, x0, y0, x1, y0];

export function mark(style: MarkStyle, quads: readonly number[], color = "#ffeb3b"): MarkObject {
  return { kind: "mark", style, quads, color };
}

export function note(x: number, y: number, text: string, color = "#ffd54f"): NoteObject {
  return { kind: "note", at: { x, y }, text, color };
}

/** 기존 주석이 어떻게 달렸는가: 없음, 쪽 사전에 직접 배열, 간접 배열, 두 쪽이 나눠 쓰는 간접 배열 */
export type ExistingAnnots = "none" | "direct" | "indirect" | "shared";

/**
 * 검정 Helvetica 24pt 글자 "HIGHLIGHT" 가 (40, 100) 에 있는 쪽들(300×200, 보이는 영역 box). 기존 주석은 /T(글쓴이)가 있는 /Square 하나.
 * rotate: 모든 쪽의 /Rotate. box: MediaBox(원점이 0 이 아니면 글자도 그만큼 옮긴다)
 */
export async function textDoc(opts: { pages?: number; rotate?: number; box?: readonly [number, number, number, number]; annots?: ExistingAnnots } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const box = opts.box ?? [0, 0, 300, 200];
  const font = c.register(c.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica", Encoding: "WinAnsiEncoding" }));
  const square = (): PDFRef => c.register(c.obj({
    Type: "Annot", Subtype: "Square", Rect: [box[0] + 200, box[1] + 20, box[0] + 260, box[1] + 60], F: 4, C: [0, 0, 1],
    T: PDFString.of("Original Author"), Contents: PDFString.of("old note"),
  }));
  const shared = opts.annots === "shared" ? c.register(c.obj([square()])) : null;
  for (let i = 0; i < (opts.pages ?? 1); i++) {
    const page = doc.addPage([box[2] - box[0], box[3] - box[1]]);
    page.node.set(N("MediaBox"), c.obj([...box]));
    page.node.set(N("Resources"), c.obj({ Font: { F1: font } }));
    page.node.set(N("Contents"), c.register(c.stream(`0 0 0 rg BT /F1 24 Tf ${box[0] + 40} ${box[1] + 100} Td (HIGHLIGHT) Tj ET`)));
    if (opts.rotate !== undefined && opts.rotate !== 0) page.node.set(N("Rotate"), PDFNumber.of(opts.rotate));
    if (opts.annots === "direct") page.node.set(N("Annots"), c.obj([square()]));
    if (opts.annots === "indirect") page.node.set(N("Annots"), c.register(c.obj([square()])));
    if (shared !== null) page.node.set(N("Annots"), shared);
  }
  return doc.save({ useObjectStreams: false, addDefaultPage: false });
}

/** 글자 "HIGHLIGHT" 를 덮는 사각 영역(쪽 공간 — box 원점 기준) */
export const WORD_QUAD = axisQuad(36, 94, 172, 124);

export interface PdfjsAnnot {
  readonly subtype: string;
  readonly rect: number[];
  readonly quadPoints: number[] | null;
  readonly color: number[] | null;
  readonly contents: string;
  readonly modificationDate: string | null;
  readonly flags: number;
  readonly name?: string;
}

/** PDF.js getAnnotations() 의 필요한 칸(쪽 1부터) */
export async function pdfjsAnnots(bytes: Uint8Array, page = 1, password?: string): Promise<PdfjsAnnot[]> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...(password !== undefined ? { password } : {}) });
  try {
    const list = await (await (await task.promise).getPage(page)).getAnnotations();
    return list.map((a: Record<string, unknown>) => ({
      subtype: a["subtype"] as string,
      rect: Array.from(a["rect"] as ArrayLike<number>),
      quadPoints: a["quadPoints"] == null ? null : Array.from(a["quadPoints"] as ArrayLike<number>),
      color: a["color"] == null ? null : Array.from(a["color"] as ArrayLike<number>),
      contents: ((a["contentsObj"] as { str?: string } | undefined)?.str) ?? "",
      modificationDate: (a["modificationDate"] as string | null) ?? null,
      flags: a["annotationFlags"] as number,
      ...(typeof a["name"] === "string" ? { name: a["name"] as string } : {}),
    }));
  } finally {
    await task.destroy();
  }
}

export interface Ppm { readonly width: number; readonly height: number; at(px: number, py: number): [number, number, number] }

/** poppler(pdftoppm) 로 쪽 하나(1부터)를 dpi 로 그린 그림. 시험은 poppler 가 없으면 실패한다(건너뛰지 않는다 — fixtures.ts 와 같은 방침) */
export function popplerRaster(bytes: Uint8Array, page = 1, dpi = 72, password?: string): Ppm {
  const dir = mkdtempSync(join(tmpdir(), "modifypdf-annot-"));
  try {
    writeFileSync(join(dir, "a.pdf"), bytes);
    execFileSync("pdftoppm", [...(password !== undefined ? ["-upw", password] : []), "-r", String(dpi), "-f", String(page), "-l", String(page), join(dir, "a.pdf"), join(dir, "out")]);
    const file = readdirSync(dir).find((f) => f.startsWith("out"));
    if (file === undefined) throw new Error("pdftoppm 출력 없음");
    return parsePpm(readFileSync(join(dir, file)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** P6(8비트) PPM */
function parsePpm(buf: Buffer): Ppm {
  const fields: string[] = [];
  let i = 0;
  while (fields.length < 4) {
    while (/\s/.test(String.fromCharCode(buf[i]!))) i++;
    let s = "";
    while (!/\s/.test(String.fromCharCode(buf[i]!))) s += String.fromCharCode(buf[i++]!);
    fields.push(s);
  }
  i++;
  if (fields[0] !== "P6" || fields[3] !== "255") throw new Error(`PPM 모양이 다릅니다: ${fields.join(" ")}`);
  const width = Number(fields[1]), height = Number(fields[2]);
  const data = buf.subarray(i);
  return {
    width, height,
    at: (px, py) => {
      const k = (Math.min(height - 1, Math.max(0, py)) * width + Math.min(width - 1, Math.max(0, px))) * 3;
      return [data[k]!, data[k + 1]!, data[k + 2]!];
    },
  };
}

/** 바이트 안에서 needle 이 나오는 횟수 */
export function countBytes(hay: Uint8Array, needle: Uint8Array): number {
  let n = 0;
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    n++;
  }
  return n;
}

export const latin1 = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0));

/** 글의 UTF-16BE(BOM 없이) 바이트 */
export function utf16be(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) >> 8, s.charCodeAt(i) & 0xff);
  return Uint8Array.from(out);
}

/** 밝기 (R+G+B)/3 */
export const lum = (p: readonly number[]): number => (p[0]! + p[1]! + p[2]!) / 3;

/** pdftoppm 이 있는가(없으면 그 시험을 건너뛰고 건너뛴 사실을 시험 이름 옆에 보인다 — 과제 8 수정 1회차 I2) */
export function hasPdftoppm(): boolean {
  try {
    execFileSync("pdftoppm", ["-v"], { stdio: "ignore" });
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

/** 우리 주석(/NM 이 있는 글자 표시·메모)의 /AP 를 지운 사본 — 뷰어가 모양을 스스로 만드는 길을 본다 */
export async function withoutAppearances(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const c = doc.context;
  for (const page of doc.getPages()) {
    const arr = c.lookup(page.node.get(N("Annots")));
    if (!(arr instanceof PDFArray)) continue;
    for (const x of arr.asArray()) {
      const d = c.lookup(x);
      if (d instanceof PDFDict && d.has(N("NM"))) d.delete(N("AP"));
    }
  }
  return doc.save({ useObjectStreams: false });
}
