// 5단계 B3 최종 고침(T17 M9 잔여 — task-17-review 의 권고대로 해석기 없이): r2 코퍼스의 XMP 스트림 해시 행. 저장 전 문서에서 /Metadata 로 가리키는 스트림
// 가운데 푼 글의 꼬리표를 거칠게 걷어(속성 값은 남김) 접은 글(foldRemnant)에 말이 든 것을 고르고, 지우기를 켠 저장의 XMP 꼴 스트림(/Type /Metadata 또는 /Subtype /XML)
// 푼 바이트 해시에 같은 것이 있는지 본다. 엔진은 걸린 스트림을 모든 주인에서 통째로 빼므로(D16) 같은 해시가 남으면 남은 값이다.
// 행 꼴은 corpusR2 의 값 행과 같다({ id, source: "xmp", before, after }) — 면제(xmp limited·unreadable)도 같은 규칙. 보고에는 해시 앞 12자리만(GC29).
import { createHash } from "node:crypto";
import { PDFDict, PDFName, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { foldRemnantText } from "../../src/core/remnant-text.ts";
import { openLib } from "./object-pdf.mjs";

/** 문서마다 보는 XMP 스트림 수 상한(보고 크기를 묶는다) */
export const XMP_STREAMS_MAX = 20;

const decoded = (s) => { try { return decodePDFRawStream(s).decode(); } catch { return null; } };
const hashOf = (b) => createHash("sha256").update(Buffer.from(b)).digest("hex");
/** 꼬리표를 걷되 속성 값은 남긴다(XMP 는 속성 꼴 값이 흔하다 — rdf:Description dc:title="…") */
const tagValues = (tag) => ` ${(tag.match(/"[^"]*"|'[^']*'/gu) ?? []).map((q) => q.slice(1, -1)).join(" ")} `;
const isXmpLike = (d) => d.get(PDFName.of("Type"))?.toString() === "/Metadata" || d.get(PDFName.of("Subtype"))?.toString() === "/XML";

/** /Metadata 로 가리키는 스트림들(같은 것은 한 번) */
function metadataStreams(doc) {
  const out = new Set();
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    const d = o instanceof PDFRawStream ? o.dict : o;
    if (!(d instanceof PDFDict) || !d.has(PDFName.of("Metadata"))) continue;
    const s = doc.context.lookup(d.get(PDFName.of("Metadata")));
    if (s instanceof PDFRawStream) out.add(s);
  }
  return [...out];
}

/** 저장 전 XMP 스트림 가운데 말이 걸린 것마다 행 하나(after = 지운 저장의 XMP 꼴 스트림에 같은 푼 바이트가 있음) */
export async function xmpStreamRows(preBytes, savedBytes, password, terms) {
  if (terms.length === 0) return [];
  const pre = await openLib(preBytes, password);
  const hits = [];
  for (const s of metadataStreams(pre)) {
    const body = decoded(s);
    if (body === null) continue; // 풀지 못한 스트림은 엔진이 읽지 못함(unreadable)으로 센다
    const text = foldRemnantText(Buffer.from(body).toString("utf8").replace(/<[^>]*>/gu, tagValues));
    if (terms.some((t) => text.includes(t))) hits.push(hashOf(body));
    if (hits.length >= XMP_STREAMS_MAX) break;
  }
  if (hits.length === 0) return [];
  const saved = await openLib(savedBytes, password);
  const after = new Set();
  for (const [, o] of saved.context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream) || !isXmpLike(o.dict)) continue;
    const body = decoded(o);
    if (body !== null) after.add(hashOf(body));
  }
  return [...new Set(hits)].map((h) => ({ id: `xmp-stream:${h.slice(0, 12)}`, source: "xmp", before: true, after: after.has(h) }));
}
