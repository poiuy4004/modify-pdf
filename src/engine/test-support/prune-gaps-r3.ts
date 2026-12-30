// 시험 전용: 과제 6 재검토 r3(6g-I1·6g-I3·Minor)가 찾은 구조를 날바이트로 그대로 지은 두 쪽 문서(Node 전용, 본 코드에서 가져오지 않는다).
// 검토자의 재현 스크립트(g-names.ts)를 옮긴 것이다. 쪽0 을 남기고 쪽1 을 지운다. 지운 쪽의 자원은 따로인 사전에 남긴 쪽과 같은 값
// (그림 ImP 등)과 지운 쪽만 그리는 그림 ImS 를 나열한다(문서 전체 목록을 쪽마다 복사한 생성기 꼴).
import { rawPdf } from "./raw-pdf.ts";
import type { RawObj } from "./raw-pdf.ts";

/** 4×4 RGB 그림 바이트(48바이트, seed 마다 다른 무늬) */
const pixels = (seed: number): Uint8Array => Uint8Array.from({ length: 48 }, (_, k) => (k * seed + 101) & 0xff);
/** 남긴 쪽이 그리는 그림 ImP */
export const R3_PUBLIC = pixels(29);
/** 지운 쪽만 그리는 그림 ImS */
export const R3_SECRET = pixels(13);

type Obj = RawObj;

const latin = (b: Uint8Array): string => String.fromCharCode(...b);
const image = (b: Uint8Array): Obj => ({ dict: "/Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceRGB /BitsPerComponent 8", data: latin(b) });
const draw = (n: string): string => `q 100 0 0 100 20 20 cm /${n} Do Q`;
const tiling = (resources: string, body: string): Obj => ({ dict: `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 200 200] /XStep 200 /YStep 200 ${resources}`, data: body });
const form = (resources: string, body: string): Obj => ({ dict: `/Type /XObject /Subtype /Form /BBox [0 0 200 200] ${resources}`, data: body });
const stamp = (ap: number): string => `<< /Type /Annot /Subtype /Stamp /Rect [0 0 200 200] /AP << /N ${ap} 0 R >> >>`;

interface Shape {
  /** 남긴 쪽 /Resources 값 */
  readonly keptRes: string;
  readonly content: string;
  readonly removedRes?: string;
  readonly keptAnnots?: string;
  readonly extra?: Readonly<Record<number, Obj>>;
}

/** 1 카탈로그, 2 쪽 트리, 3 쪽0(남김), 4 쪽1(지움), 5 ImP, 6 ImS, 7 쪽0 내용, 8 쪽1 내용(ImS·ImP), 9 Helvetica, 10 Courier, 11~ 경우별 */
function twoPages(s: Shape): Uint8Array {
  return rawPdf({
    1: "<< /Type /Catalog /Pages 2 0 R >>",
    2: "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    3: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources ${s.keptRes} /Contents 7 0 R ${s.keptAnnots ?? ""} >>`,
    4: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources ${s.removedRes ?? "<< /XObject << /ImS 6 0 R /ImP 5 0 R >> /Font << /F1 9 0 R /F2 10 0 R >> >>"} /Contents 8 0 R >>`,
    5: image(R3_PUBLIC),
    6: image(R3_SECRET),
    7: { dict: "", data: s.content },
    8: { dict: "", data: `${draw("ImS")} ${draw("ImP")}` },
    9: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    10: "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
    ...s.extra,
  });
}

const KEPT_IMAGES = "<< /XObject << /ImP 5 0 R /ImS 6 0 R >> >>";

/** 남긴 쪽의 그림 ImP 를 이름으로 찾을 때 자기 자원에 없어 부른 쪽 자원으로 되짚는 꼴(6g-I1) */
export const CHAIN_SHAPES = {
  // 무늬 /Resources 에 ImP 가 없다 — PDF.js 는 무늬 자원과 부른 쪽 자원을 합친다
  "scn-partial": { keptRes: "<< /Pattern << /P0 11 0 R >> /XObject << /ImP 5 0 R /ImS 6 0 R >> >>", content: "/Pattern cs /P0 scn 0 0 200 200 re f",
    extra: { 11: tiling("/Resources << /ProcSet [/PDF /ImageC] >>", draw("ImP")) } },
  // 양식 /Resources 에 ImP 가 없다 — poppler 는 부모 자원으로 내려간다
  "form-partial": { keptRes: "<< /XObject << /Fm 11 0 R /ImP 5 0 R /ImS 6 0 R >> >>", content: "/Fm Do", extra: { 11: form("/Resources << /ProcSet [/PDF] >>", draw("ImP")) } },
  // 주석 모양 /Resources 에 ImP 가 없다 — poppler 는 쪽 자원으로 내려간다
  "ap-partial": { keptRes: KEPT_IMAGES, content: "", keptAnnots: "/Annots [11 0 R]", extra: { 11: stamp(12), 12: form("/Resources << /ProcSet [/PDF] >>", draw("ImP")) } },
  // 같은 자원 사전 객체를 지운 쪽과 나눠 쓰고, 그 무늬의 /Resources 에 ImP 가 없다(옛 하위 사전 정리의 구멍)
  "shared-resobj-scn": { keptRes: "11 0 R", content: "/Pattern cs /P0 scn 0 0 200 200 re f", removedRes: "11 0 R",
    extra: { 11: "<< /XObject << /ImP 5 0 R /ImS 6 0 R >> /Pattern << /P0 12 0 R >> >>", 12: tiling("/Resources << /ProcSet [/PDF] >>", draw("ImP")) } },
} as const satisfies Record<string, Shape>;
export type ChainShape = keyof typeof CHAIN_SHAPES;

export function chainDoc(shape: ChainShape): Uint8Array {
  return twoPages(CHAIN_SHAPES[shape]);
}

/** `Tf` 앞에 피연산자가 남음(`/F1 /F2 40 Tf`) — 뷰어는 마지막 둘(/F2 40)을 쓴다(Minor 2) */
export function extraOperandDoc(): Uint8Array {
  return twoPages({ keptRes: "<< /Font << /F1 9 0 R /F2 10 0 R >> /XObject << /ImS 6 0 R >> >>", content: "BT /F1 /F2 40 Tf 20 80 Td (Hi) Tj ET" });
}

/** 남긴 쪽 내용이 엔진이 못 읽는 꼴(배열 70단 — 읽기 상한 64 초과)이고 뷰어는 그 뒤의 ImP 를 그린다(6g-I3) */
export function unreadNestDoc(): Uint8Array {
  return twoPages({ keptRes: KEPT_IMAGES, content: `${"[".repeat(70)}${"]".repeat(70)} ${draw("ImP")}` });
}

/** 남긴 쪽 주석 /AP 가 양식 11(ImP 를 그림)을 바로 가리키고, 그 양식을 지운 쪽이 이름 /Fm 으로 나열(Minor 1 — 거짓 저장 실패) */
export function appearanceDirectDoc(): Uint8Array {
  return twoPages({ keptRes: "<< /XObject << /ImS 6 0 R /Fm 11 0 R >> >>", content: "", keptAnnots: "/Annots [12 0 R]", removedRes: "<< /XObject << /ImS 6 0 R /Fm 11 0 R >> >>",
    extra: { 11: form("/Resources << /XObject << /ImP 5 0 R >> >>", draw("ImP")), 12: stamp(11) } });
}

/** 양식 둘이 서로를 그리는 순환(Fa → Fb → Fa …, 저마다 자기 /Resources) — 이름 찾기 사슬이 끝없이 늘지 않아야 한다(표본 samsungsdi 꼴) */
export function formCycleDoc(): Uint8Array {
  return twoPages({ keptRes: "<< /XObject << /Fa 11 0 R /ImS 6 0 R >> >>", content: "/Fa Do",
    extra: { 11: form("/Resources << /XObject << /Fb 12 0 R /ImP 5 0 R >> >>", `${draw("ImP")} /Fb Do`), 12: form("/Resources << /XObject << /Fa 11 0 R >> >>", "q 0.5 0 0 0.5 0 0 cm /Fa Do Q") } });
}
