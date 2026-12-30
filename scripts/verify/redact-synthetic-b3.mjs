// 5단계 B3 과제 17(계획 D24): 코퍼스에 없는 남은 곳 출처를 밟게 하는 합성 문서. verify-redact.mjs 가 실행 때마다 임시 폴더에 지어 대상에 더한다.
// 1쪽 첫 줄 "KIM 7731" 을 글 영역(B3_AREAS[0])이, 1쪽 그림을 그림 영역(B3_AREAS[1])이 덮는다. 걸리는 말은 kim·7731·kim7731 이다.
// 출처마다 영역 글의 일부를 품은 글(plantText(id) — "KIM-7731-<id>")을 심는다. 대상: 주석 /Contents·/RC·/T·/Subj·UTF-16LE·UTF-8, 양식 /V,
// 칸 위젯의 모양 스트림(/AP — 같은 칸 글, 고침 1 I3), 책갈피, 이름 목적지(이름 트리·카탈로그 /Dests — 링크·책갈피·/Next 사슬이 가리킴), 쪽 레이블 /P, OCG 이름, /Info /Title, 다른 열쇠로도 닿는
// /Info 값(과제 10 검토 M3 — B3_ALIAS_KEY), 다른 열쇠로도 닿는 원래 /ModDate(B3_MODDATE_KEY — 고침 2 N6), 카탈로그·쪽 XMP, 구조 /E, /Properties 대체 글, 첨부(이름 트리·FileAttachment·그림 /AF·쪽 /AF),
// 읽지 못하는 /RC·XMP(셈으로 보여야 한다 — GC17), 2쪽의 같은 글과 줄바꿈으로 갈라진 하이픈 번호, 같은 그림을 그리는 3쪽.
// 글꼴은 /Widths 를 준 내장 글꼴(remnantDoc 길 — GC23). 심는 글은 지어낸 값(GC8)이고 보고에는 줄 id 만 나간다(GC29).
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { plantDoc, hexText } from "../../src/engine/test-support/remnant-plant.ts";
import { brokenRcAnnot, brokenXmpImage, fieldAppearance, namedDests, pageAfAndMeta, sharedImage, textAnnot } from "./redact-synthetic-b3-parts.mjs";

/** 합성 문서에서 걸리는 말(접은 꼴 — 머리말의 kim·7731·kim7731). 합성 r1 의 기대는 이 셋으로 세고 엔진의 termList 와 같은지도 본다(최종 고침 M-10) */
export const B3_TERMS = Object.freeze(["kim7731", "kim", "7731"]);
/** 합성 문서의 대상 이름(--only 로 고를 때 쓴다) */
export const B3_SYNTHETIC_NAME = "synthetic-b3-remnants.pdf";
/** 영역(쪽 번호 0부터, 쪽 공간): 1쪽 첫 줄 "KIM 7731" 과 1쪽 그림 */
export const B3_AREAS = Object.freeze([{ index: 0, rect: [101, 693, 179, 725], kind: "line" }, { index: 0, rect: [290, 290, 390, 390], kind: "image" }]);
/** 다른 열쇠로도 닿는 /Info 값을 함께 가리키는 카탈로그 열쇠(과제 10 검토 M3) */
export const B3_ALIAS_KEY = "PieceInfoAlias";
/** 원래 /ModDate 를 함께 가리키는 카탈로그 열쇠(고침 2 N6) */
export const B3_MODDATE_KEY = "ModDateAlias";

/**
 * 심은 줄: kind "hit"(그 출처의 hits 로 세어야 함 — 지우기 flag 를 켜면 바이트에서 사라져야 함), "unreadable"(그 출처의 unreadable 로 세어야 함),
 * places = 그 글이 출처의 곳으로 세이는 자리 수(없으면 1). "gone"(곳으로 세지 않지만 flag 를 켜면 바이트에서 사라져야 함 — /ModDate, 고침 2 N6). "attach"(첨부 셈 — attachments 를 켜면 내용 attachedText(name) 이 사라져야 함), "text"·"image"(그 쪽이 쪽 글·그림 남은 곳에 있어야 함)
 */
export const B3_ROWS = Object.freeze([
  ...["Contents", "RC", "T", "Subj", "utf16le", "utf8"].map((k) => ({ id: `annot.${k}`, source: "annot", kind: "hit", flag: "found" })),
  { id: "annot.RCBroken", source: "annot", kind: "unreadable" },
  { id: "field.V", source: "field", kind: "hit", flag: "found", places: 2 }, // 위젯 /V 와 /Contents(plantField)
  { id: "outline.kid", source: "outline", kind: "hit", flag: "found" },
  { id: "dest.tree", source: "dest", kind: "hit", flag: "found" },
  { id: "dest.catalog", source: "dest", kind: "hit", flag: "found" },
  { id: "label.P", source: "label", kind: "hit", flag: "found" },
  { id: "layer.Name", source: "layer", kind: "hit", flag: "found" },
  { id: "info.Title", source: "info", kind: "hit", flag: "docInfo" },
  { id: "info.alias", source: "info", kind: "hit", flag: "docInfo" },
  { id: "info.moddate", source: "info", kind: "gone", flag: "docInfo" }, // 원래 /ModDate(간접 글, 카탈로그도 가리킴) — 곳으로 세지 않지만 사라져야 한다(고침 2 N6)
  { id: "xmp.catalog", source: "xmp", kind: "hit", flag: "docInfo" },
  { id: "xmp.page", source: "xmp", kind: "hit", flag: "docInfo" },
  { id: "xmp.broken", source: "xmp", kind: "unreadable" },
  { id: "alt.E", source: "alt", kind: "hit", flag: "altText" },
  { id: "marked.named", source: "marked", kind: "hit", flag: "altText" },
  ...["f0.txt", "a.txt", "af.txt", "pageaf.txt"].map((name) => ({ id: `attach.${name}`, source: "attachments", kind: "attach", name, flag: "attachments" })),
  { id: "text.p2", kind: "text", index: 1 },
  { id: "image.p3", kind: "image", index: 2 },
]);

/** 줄 id 의 심은 글(지어낸 값). 자식 프로세스 안에서만 쓰고 보고에 내지 않는다(GC29) */
export const plantText = (id) => `KIM-7731-${id.replaceAll(".", "-")}`;

/** 합성 문서 바이트(네 쪽, 612×792) */
export async function syntheticB3Doc() {
  const plants = Object.fromEntries(["annot", "field", "label", "layer", "info", "xmp", "alt", "marked"].map((s) => [s, plantText(B3_ROWS.find((r) => r.source === s).id)]));
  const at = { annot: "Contents", field: "V", info: "Title", xmp: "element", alt: "E", marked: "named" };
  const pages = [["KIM 7731", "plain"], ["KIM 7731", "ref KIM-", "7731 end"], ["plain"], ["plain"]];
  const doc = await plantDoc(plants, "pdfdoc", at, { embedded: 1, fileAnnot: true, imageAF: true, js: true }, pages);
  for (const [k, enc] of [["RC", "pdfdoc"], ["T", "pdfdoc"], ["Subj", "pdfdoc"], ["utf16le", "utf16le"], ["utf8", "utf8"]]) textAnnot(doc, 0, k.startsWith("utf") ? "Contents" : k, plantText(`annot.${k}`), enc);
  brokenRcAnnot(doc, 0);
  fieldAppearance(doc, 0, plantText("field.V"));
  namedDests(doc, { treeName: plantText("dest.tree"), catName: plantText("dest.catalog"), outlineText: plantText("outline.kid"), target: 2, linkPage: 3 });
  pageAfAndMeta(doc, 0, "pageaf.txt", plantText("xmp.page"));
  brokenXmpImage(doc, 0);
  sharedImage(doc, [0, 2], [300, 300, 380, 380]);
  const c = doc.context, alias = c.register(hexText(plantText("info.alias"), "pdfdoc"));
  c.lookup(c.trailerInfo.Info, PDFDict).set(PDFName.of("Custom"), alias);
  doc.catalog.set(PDFName.of(B3_ALIAS_KEY), alias);
  const mod = c.register(hexText(plantText("info.moddate"), "pdfdoc"));
  c.lookup(c.trailerInfo.Info, PDFDict).set(PDFName.of("ModDate"), mod);
  doc.catalog.set(PDFName.of(B3_MODDATE_KEY), mod);
  return (await PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false })).save({ useObjectStreams: false });
}
