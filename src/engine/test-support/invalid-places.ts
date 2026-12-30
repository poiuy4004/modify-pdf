// 시험 전용: 읽지 못한 객체(pdf-lib 는 못 읽고 PDF.js·poppler 는 읽는 `/Foo bar` 를 넣은 객체)가 문서의 어느 자리에 있느냐에 따른
// 열기 판정 입력(과제 6 재검토 r3 6g-I2, 검토자 g-invalid.ts 를 옮기고 보이지 않는 자리 허용 목록의 경우를 더함). 한 쪽 문서를 날바이트로 짓는다.
import { rawPdf } from "./raw-pdf.ts";
import type { RawObj } from "./raw-pdf.ts";

type Obj = RawObj;

const BAD = "/Foo bar";
const image = (seed: number): Obj => ({
  dict: "/Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceRGB /BitsPerComponent 8",
  data: String.fromCharCode(...Array.from({ length: 48 }, (_, k) => (k * seed + 101) & 0xff)),
});
const DRAW = "q 100 0 0 100 20 20 cm /ImP Do Q";
const STAMP_AP: Obj = { dict: "/Type /XObject /Subtype /Form /BBox [0 0 200 200] /Resources << /XObject << /ImA 6 0 R >> >>", data: "q 60 0 0 60 120 120 cm /ImA Do Q" };
const link = (extra: string): string => `<< /Type /Annot /Subtype /Link /Rect [10 10 100 100] /Border [0 0 0] /A << /S /URI /URI (http://a.example/) >> ${extra} >>`;
const OC_RES = "<< /XObject << /ImP 5 0 R >> /Font << /F1 8 0 R >> /Properties << /MC0 11 0 R >> >>";
/** 날바이트 앞부분(64KB)을 넘기는 긴 문자열 */
const LONG = "x".repeat(70_000);
const OC_CONTENT = `/OC /MC0 BDC ${DRAW} EMC BT /F1 20 Tf 20 150 Td (Hello) Tj ET`;

interface Place { catalog?: string; page?: string; res?: string; content?: string; trailer?: string; extra?: Readonly<Record<number, Obj>> }

/** 무효 객체가 보이는 자리에 있어 보기 전용이어야 하는 경우 */
export const SHOWN_PLACES = {
  "annots-array": { page: "/Annots 10 0 R", extra: { 10: "[11 0 R bar]", 11: "<< /Type /Annot /Subtype /Stamp /Rect [0 0 200 200] /AP << /N 12 0 R >> >>", 12: STAMP_AP } },
  "annot-stamp": { page: "/Annots [11 0 R]", extra: { 11: `<< /Type /Annot /Subtype /Stamp /Rect [0 0 200 200] /AP << /N 12 0 R >> ${BAD} >>`, 12: STAMP_AP } },
  "annot-square-noap": { page: "/Annots [11 0 R]", extra: { 11: `<< /Type /Annot /Subtype /Square /Rect [10 10 150 150] /C [1 0 0] /BS << /W 5 >> ${BAD} >>` } },
  "ocprops": { catalog: "/OCProperties 10 0 R", res: OC_RES, content: OC_CONTENT, extra: { 10: `<< /OCGs [11 0 R] /D << /OFF [11 0 R] >> ${BAD} >>`, 11: "<< /Type /OCG /Name (Hidden) >>" } },
  "ocprops-D": { catalog: "/OCProperties << /OCGs [11 0 R] /D 10 0 R >>", res: OC_RES, content: OC_CONTENT, extra: { 10: `<< /OFF [11 0 R] ${BAD} >>`, 11: "<< /Type /OCG /Name (Hidden) >>" } },
  // 링크라도 모양(/AP)이 있으면 그 모양이 사라진다
  "link-with-ap": { page: "/Annots [11 0 R]", extra: { 11: link(`/AP << /N 12 0 R >> ${BAD}`), 12: STAMP_AP } },
  // 문자열 안의 "/Subtype /Link" 는 링크가 아니다
  "link-in-string": { page: "/Annots [11 0 R]", extra: { 11: `<< /Type /Annot /Subtype /Square /Contents (/Subtype /Link) /Rect [10 10 150 150] ${BAD} >>` } },
  // 같은 깨진 링크를 /AcroForm 도 가리킨다(허용 목록 밖에서도 닿음)
  "link-also-elsewhere": { page: "/Annots [11 0 R]", catalog: "/AcroForm << /Fields [11 0 R] >>", extra: { 11: link(BAD) } },
  "thumb": { page: "/Thumb 10 0 R", extra: { 10: { dict: `/Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 ${BAD}`, data: "\x00" } } },
  "names-javascript": { catalog: "/Names << /JavaScript 10 0 R >>", extra: { 10: `<< /Names [(a) 11 0 R] ${BAD} >>`, 11: "<< /S /JavaScript /JS (1) >>" } },
  // 엔진 재검토 r4 Minor 2: 책갈피 항목 하나가 null 이 되면 그 뒤 형제가 모두 사라지므로(알림 1개로는 규모를 알 수 없다) 보기 전용
  "outlines": { catalog: "/Outlines 10 0 R", extra: { 10: `<< /Type /Outlines /Count 0 ${BAD} >>` } },
  "outline-item": { catalog: "/Outlines << /Type /Outlines /First 10 0 R /Last 10 0 R /Count 1 >>", extra: { 10: `<< /Title (a) /Dest [3 0 R /Fit] ${BAD} >>` } },
  // 엔진 재검토 r4 Minor 3: 판별은 날바이트 전체로 — 64KB 뒤의 진짜 /Subtype·/AP, 중복 /Subtype(poppler 는 첫 값, PDF.js 는 마지막 값)
  "link-stamp-after-head": { page: "/Annots [11 0 R]", extra: { 11: `<< /Type /Annot /Subtype /Link /Contents (${LONG}) /Subtype /Stamp /Rect [0 0 200 200] /AP << /N 12 0 R >> ${BAD} >>`, 12: STAMP_AP } },
  "link-ap-after-head": { page: "/Annots [11 0 R]", extra: { 11: link(`/Contents (${LONG}) /AP << /N 12 0 R >> ${BAD}`), 12: STAMP_AP } },
  "square-then-link": { page: "/Annots [11 0 R]", extra: { 11: `<< /Type /Annot /Subtype /Square /Rect [10 10 150 150] /C [1 0 0] /BS << /W 5 >> /Subtype /Link ${BAD} >>` } },
} as const satisfies Record<string, Place>;

/** 무효 객체가 보이지 않는 자리(허용 목록)에서만 닿아 편집 가능·droppedObjects 1 이어야 하는 경우 */
export const HIDDEN_PLACES = {
  "link": { page: "/Annots [11 0 R]", extra: { 11: link(BAD) } },
  "link-border": { page: "/Annots [11 0 R]", extra: { 11: link(BAD).replace("/Border [0 0 0]", "/Border [0 0 3] /C [1 0 0]") } },
  "link-escaped": { page: "/Annots [11 0 R]", extra: { 11: link(BAD).replace("/Subtype /Link", "/Sub#74ype /L#69nk") } },
  "info": { trailer: "/Info 10 0 R", extra: { 10: `<< /Title (t) ${BAD} >>` } },
  "metadata": { catalog: "/Metadata 10 0 R", extra: { 10: { dict: `/Type /Metadata /Subtype /XML ${BAD}`, data: "<x/>" } } },
  "dests": { catalog: "/Dests 10 0 R", extra: { 10: `<< /a [3 0 R /Fit] ${BAD} >>` } },
  "names-dests": { catalog: "/Names << /Dests 10 0 R >>", extra: { 10: `<< /Names [(a) [3 0 R /Fit]] ${BAD} >>` } },
  "struct": { catalog: "/StructTreeRoot 10 0 R /MarkInfo << /Marked true >>", extra: { 10: `<< /Type /StructTreeRoot ${BAD} >>` } },
} as const satisfies Record<string, Place>;

export type ShownPlace = keyof typeof SHOWN_PLACES;
export type HiddenPlace = keyof typeof HIDDEN_PLACES;

/** 1 카탈로그, 2 쪽 트리, 3 쪽, 4 자원, 5·6 그림, 7 내용(그림·글자), 8 글꼴, 10~ 경우별 */
export function invalidPlaceDoc(name: ShownPlace | HiddenPlace): Uint8Array {
  const c: Place = (SHOWN_PLACES as Record<string, Place>)[name] ?? (HIDDEN_PLACES as Record<string, Place>)[name] ?? {};
  return rawPdf({
    1: `<< /Type /Catalog /Pages 2 0 R ${c.catalog ?? ""} >>`,
    2: "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources ${c.res ?? "4 0 R"} /Contents 7 0 R ${c.page ?? ""} >>`,
    4: "<< /XObject << /ImP 5 0 R >> /Font << /F1 8 0 R >> >>",
    5: image(29),
    6: image(31),
    7: { dict: "", data: c.content ?? `${DRAW} BT /F1 20 Tf 20 150 Td (Hello) Tj ET` },
    8: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ...c.extra,
  }, c.trailer ?? "");
}
