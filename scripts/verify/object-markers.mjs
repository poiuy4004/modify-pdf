// 3단계 검증(과제 19, 스펙 7.1-4 "지운 것은 없다")의 표지: 표지 글(MPDEL-<무작위>, 꼬리는 묶음 글에 없는 키릴 글자)·표지 그림(무작위
// 화소 PNG 61×53)·표지 메모를 넣고, 미리보기·저장을 한 번씩 거친 뒤(워커의 그림 준비물·글꼴 캐시에 들게) 지우기로 뺀다.
// 표지가 있는 대조 저장에서 찾을 것을 뽑는다: 표지 글의 글리프 16진(Tj 의 16진을 그 글꼴의 ToUnicode 로 풀어 표지 글자가 든 것),
// 표지 그림의 이미지 스트림(그 크기의 /Image — 날·풀린 바이트의 SHA-256, SMask 포함).
import { PDFDict, PDFName, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { hexTokens, parseToUnicode, sha256 } from "./object-checks.mjs";
import { markerPng, rng, toPayload } from "./object-images.mjs";
import { contentsOf, latin1, openLib } from "./object-pdf.mjs";

const TAIL = "ЖЩЮЯФЦБДЛПЭ";
const MARKER_SIZE = { width: 61, height: 53 };

/** 문서마다 다른 표지(씨앗). uniqueChars: 표지 글에만 있는 글자(결과의 ToUnicode 에서 찾는다) */
export function markerSpec(seed) {
  const r = rng(seed);
  const tail = Array.from({ length: 8 }, () => TAIL[Math.floor(r() * TAIL.length)]).join("");
  return { text: `MPDEL-${tail}`, note: `MPDEL-NOTE-${seed.toString(36)}-${tail}`, uniqueChars: [...new Set(tail)], seed };
}

/** 표지 개체 셋(쪽 공간 크기 size 의 쪽에). 그림 자산은 session 에 넣는다 */
export async function markerItems(spec, size, session, measure) {
  session.putImage("img-marker", await toPayload(markerPng(spec.seed)));
  const W = size.width, H = size.height, u = Math.min(W, H) / 100;
  const input = { text: spec.text, font: "sans-400", size: Math.max(6, 3 * u), lineHeight: 1.4, align: "left", width: 40 * u };
  const { height } = await measure(input);
  return [
    { id: "del-text", obj: { kind: "text", frame: { cx: 0.3 * W, cy: 0.3 * H, w: input.width, h: height, angle: 0 }, opacity: 1, text: input.text, font: "sans-400", size: input.size, color: "#000000", align: "left", lineHeight: 1.4 } },
    { id: "del-image", obj: { kind: "image", frame: { cx: 0.7 * W, cy: 0.4 * H, w: 12 * u, h: 10.4 * u, angle: 0 }, opacity: 1, asset: "img-marker" } },
    { id: "del-note", obj: { kind: "note", at: { x: 0.1 * W, y: 0.5 * H }, text: spec.note, color: "#ffd54f" } },
  ];
}

const decode = (s) => (s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents());

/** 쪽의 글꼴 이름 → ToUnicode 표 */
function fontMaps(doc, leaf) {
  const c = doc.context;
  const fonts = c.lookup(leaf.Resources()?.get(PDFName.of("Font")));
  const out = new Map();
  if (!(fonts instanceof PDFDict)) return out;
  for (const [name, ref] of fonts.entries()) {
    const tu = c.lookup(c.lookup(ref)?.get?.(PDFName.of("ToUnicode")));
    if (tu) out.set(name.decodeText(), parseToUnicode(latin1(decode(tu))));
  }
  return out;
}

/** 대조 저장(표지가 있는 것)의 쪽 i 에서 표지 글의 글리프 16진(Tj 마다 하나 — 글꼴 이름을 앞의 Tf 에서 읽는다) */
function markerHexes(doc, i, spec) {
  const maps = fontMaps(doc, doc.getPage(i).node);
  const text = contentsOf(doc, i).map(latin1).join("\n");
  const hexes = new Set();
  for (const m of text.matchAll(/\/(\S+)\s+[-\d.]+\s+Tf\s+(<[0-9A-Fa-f]+>\s*Tj)/g)) {
    const map = maps.get(m[1]);
    for (const hex of hexTokens(m[2])) {
      const chars = (hex.match(/.{4}/g) ?? []).map((g) => map?.get(g) ?? "").join("");
      if (spec.uniqueChars.some((ch) => chars.includes(ch))) hexes.add(hex);
    }
  }
  return [...hexes];
}

/** 대조 저장에서 표지 그림(61×53 /Image)과 그 SMask 의 날·풀린 바이트 해시 */
function markerImageHashes(doc) {
  const c = doc.context;
  const hashes = new Set();
  for (const [, obj] of c.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || obj.dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")) continue;
    const w = c.lookup(obj.dict.get(PDFName.of("Width")))?.asNumber?.();
    const h = c.lookup(obj.dict.get(PDFName.of("Height")))?.asNumber?.();
    if (w !== MARKER_SIZE.width || h !== MARKER_SIZE.height) continue;
    hashes.add(sha256(obj.contents));
    try { hashes.add(sha256(decodePDFRawStream(obj).decode())); } catch { /* 풀지 못하는 필터 */ }
  }
  return [...hashes];
}

/** 대조 저장(bytes, 표지가 쪽 i 에 있음)에서 찾을 것. 찾을 것이 비면(뽑기 실패) 검사가 헛돌므로 부르는 쪽이 FAIL 로 둔다 */
export async function markerNeedles(bytes, password, i, spec) {
  const doc = await openLib(bytes, password);
  return { strings: [spec.text, spec.note], hexes: markerHexes(doc, i, spec), hashes: markerImageHashes(doc), chars: spec.uniqueChars };
}
