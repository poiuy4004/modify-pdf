// 결과 문서가 쪽 밖에 들고 있는 글(스펙 5.2 로 남는 것): 문서 정보(/Info), 카탈로그 /Metadata(XMP), 첨부 파일(/EmbeddedFile),
// 글꼴 프로그램(FontFile·FontFile2·FontFile3 — 글꼴 안의 저작권 글 등). 지운 쪽의 줄이 파일 안에서 "이 객체들 안에만" 나오면
// 지운 쪽의 내용이라 볼 수 없다(leak-check.mjs 의 면제). 최종 검토 m6 로 면제를 좁혔다 — 예전에는 원본의 이 글에 든 줄이면 파일의
// 어디서 나와도 세지 않았고(문서 제목과 같은 책갈피 제목이 가려졌다), 이제는 이 객체 밖(책갈피·주석 등)에서 나오면 센다.
import { PDFDict, PDFHexString, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import { loadPdf } from "../../src/engine/load.ts";

const N = (name) => PDFName.of(name);
const FONT_PROGRAM_SUBTYPES = ["Type1C", "CIDFontType0C", "OpenType"];
const cache = new WeakMap();

const isFontProgram = (d) => ["Length1", "Length2", "Length3"].some((k) => d.has(N(k))) || FONT_PROGRAM_SUBTYPES.some((t) => d.get(N("Subtype")) === N(t));

/** pdf(pdf-lib 문서)의 문서 수준 객체들(같은 문서에서 다시 묻지 않게 캐시) */
export function docLevelObjects(pdf) {
  if (cache.has(pdf)) return cache.get(pdf);
  const c = pdf.context;
  const set = new Set();
  const info = c.lookup(c.trailerInfo.Info);
  if (info instanceof PDFDict) set.add(info);
  const meta = c.lookup(pdf.catalog.get(N("Metadata")));
  if (meta instanceof PDFRawStream) set.add(meta);
  for (const [, obj] of c.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream && (obj.dict.get(N("Type")) === N("EmbeddedFile") || isFontProgram(obj.dict))) set.add(obj);
  }
  cache.set(pdf, set);
  return set;
}

/** 문서 수준 객체의 글(문자열 값과 풀어 낸 스트림을 UTF-8·latin1 두 꼴로) */
function textOf(objects) {
  const out = [];
  for (const o of objects) {
    if (o instanceof PDFDict) for (const [, v] of o.entries()) if (v instanceof PDFString || v instanceof PDFHexString) out.push(v.decodeText());
    if (!(o instanceof PDFRawStream)) continue;
    try { const b = decodePDFRawStream(o).decode(); out.push(new TextDecoder().decode(b), Buffer.from(b).toString("latin1")); } catch { /* 풀지 못하면 건너뜀 */ }
  }
  return out.join("\n");
}

/** 다른 객체를 묶어 담는 그릇(객체 스트림·교차 참조 스트림) — 담긴 객체는 따로도 읽히므로 다시 찾을 때 빼야 문서 정보가 그릇으로 새지 않는다 */
const isContainer = (obj) => obj instanceof PDFRawStream && [N("ObjStm"), N("XRef")].includes(obj.dict.get(N("Type")));

/** 결과 bytes 의 문서 수준 글과, 그 객체(와 객체를 담는 그릇)를 고르는 건너뛰기(leak-search.ts appearsInObjectsMany 에 넘긴다) */
export async function docLevelOf(bytes, password) {
  const pdf = await loadPdf(bytes, password ?? undefined);
  return { text: textOf(docLevelObjects(pdf)), skip: (_ref, obj, doc) => isContainer(obj) || docLevelObjects(doc).has(obj) };
}
