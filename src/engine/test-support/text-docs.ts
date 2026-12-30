// 시험 전용(3단계 과제 7): 텍스트 써넣기 시험의 문서·개체·PDF.js 글자 조각 도우미(Node 전용, 본 코드에서 가져오지 않는다).
import { execFileSync } from "node:child_process";
import { requirePoppler, withTempFile } from "./fixtures.ts";
import { PDFDict, PDFDocument, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PageGeometry } from "../../core/coords.ts";
import type { FontKey, PageObject, TextObject } from "../../core/objects.ts";
import { writePageObjects } from "../draw-objects.ts";
import type { WriteReport } from "../draw-objects.ts";
import { makeObjectAssets } from "../object-assets.ts";
import type { AssetPayload } from "../protocol.ts";
import { NOW, open, save, targetOf } from "./object-docs.ts";

export function textObj(text: string, over: Partial<Omit<TextObject, "kind">> = {}): TextObject {
  return {
    kind: "text", frame: { cx: 150, cy: 150, w: 200, h: 100, angle: 0 }, opacity: 1, text, font: "sans-400" as FontKey,
    size: 12, color: "#000000", align: "left", lineHeight: 1.4, ...over,
  };
}

/** w×h 빈 쪽 하나(rotate 를 주면 /Rotate) */
export async function blankPage(w = 300, h = 300, rotate = 0): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const page = d.addPage([w, h]);
  if (rotate !== 0) page.node.set(PDFName.of("Rotate"), PDFNumber.of(rotate));
  return d.save({ useObjectStreams: false });
}

/** 바이트를 열어 쪽 0 에 개체를 써넣고 저장한다(자산은 makeObjectAssets 로 — 저장·미리보기와 같은 길) */
export async function writeText(bytes: Uint8Array, objs: readonly PageObject[], fonts: AssetPayload["fonts"], geometry: Partial<PageGeometry> = {}): Promise<{ bytes: Uint8Array; report: WriteReport }> {
  const doc = await open(bytes);
  const size = doc.getPages()[0]!.getSize();
  const assets = await makeObjectAssets(doc, { images: {}, fonts });
  const report = await writePageObjects(doc, [targetOf(doc, 0, objs, { box: [0, 0, size.width, size.height], ...geometry })], assets, NOW);
  return { bytes: await save(doc), report };
}

export interface TextItem { readonly str: string; readonly transform: readonly number[]; readonly width: number; readonly fontName: string }

/** PDF.js getTextContent 의 글자 조각(빈 조각 포함, 그대로의 차례) */
export async function textItems(bytes: Uint8Array, page = 1): Promise<TextItem[]> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  try {
    const p = await (await task.promise).getPage(page);
    const tc = await p.getTextContent();
    return tc.items.filter((i) => "str" in i).map((i) => ({ str: i.str, transform: [...i.transform], width: i.width, fontName: i.fontName }));
  } finally {
    await task.destroy();
  }
}

/** 저장한 문서의 Type0 글꼴 /BaseFont 이름들(간접 객체 차례) */
export async function baseFonts(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const out: string[] = [];
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    if (o instanceof PDFDict && o.get(PDFName.of("Subtype")) === PDFName.of("Type0")) out.push((o.get(PDFName.of("BaseFont")) as PDFName).decodeText());
  }
  return out;
}

/**
 * Type0 글꼴의 /BaseFont 에서 부분 글꼴 태그(대문자 여섯 + "+")를 확인하고 뗀 이름들. 태그는 부분 글꼴의 글리프 집합에서 뽑으므로
 * (과제 7 검토 M6) 시험은 이름만 견준다
 */
export async function psNames(bytes: Uint8Array): Promise<string[]> {
  return (await baseFonts(bytes)).map((n) => {
    if (!/^[A-Z]{6}\+/.test(n)) throw new Error(`부분 글꼴 태그가 아니다: ${n}`);
    return n.slice(7);
  });
}

/**
 * pdftotext -raw(내용 흐름 차례 그대로). 기울어진 글은 보통 모드가 자리로 다시 묶어 글자가 섞이므로(poppler 의 배치 추정) 회전 상자는
 * 이것으로 차례를 본다. 기울기에 따라 글자 사이에 공백을 끼우므로 공백을 모두 뺀 글로 견준다
 */
export function pdftotextRaw(bytes: Uint8Array): string {
  requirePoppler("pdftotext");
  return withTempFile(bytes, (path) => execFileSync("pdftotext", ["-raw", path, "-"], { encoding: "utf8" })).replace(/\s+/g, "");
}

/** 공백을 한 칸으로 모으고 앞뒤를 뺀 글 */
export const squash = (s: string): string => s.replace(/\s+/g, " ").trim();
