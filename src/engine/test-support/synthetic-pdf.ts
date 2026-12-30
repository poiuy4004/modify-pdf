// 엔진 테스트 전용: 내용 스트림 문자열로 쪽을 만든 PDF 바이트를 만든다(Node 전용, 본 코드에서 가져오지 않는다).
import { deflateSync } from "node:zlib";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { PDFObject, PDFRef } from "@cantoo/pdf-lib";

/** pdf-lib 의 ctx.obj 가 받는 리터럴(타입이 내보내져 있지 않아 같은 모양으로 적는다) */
export type PdfLiteral = PDFObject | string | number | boolean | null | undefined | PdfLiteral[] | { [key: string]: PdfLiteral };

export interface SyntheticPage {
  /** 내용 스트림(latin1 글자로 바이트를 만든다). 배열이면 스트림 여러 개 */
  content: string | readonly string[];
  /** /Resources /XObject 에 넣을 이름 → 만들어 둔 XObject 이름(아래 xobjects) */
  uses?: readonly string[];
  /** 내용 스트림을 Flate 로 압축 */
  compress?: boolean;
}

export type SyntheticXObject =
  /** 1×1 8비트 회색 그림. sample = 그 표본(기본 0 — 검정). 가리기의 "바꿀 표본 없음"(과제 12 앞 고침 1 검토 I5)을 피하려면 0 이 아닌 값을 준다 */
  | { kind: "image"; sample?: number }
  | { kind: "form"; content: string; uses?: readonly string[]; compress?: boolean; noResources?: boolean };

export interface SyntheticSpec {
  pages: readonly SyntheticPage[];
  /** 이름 → XObject. 양식 XObject 끼리 서로 가리켜도(순환) 된다 */
  xobjects?: Readonly<Record<string, SyntheticXObject>>;
  /** 모든 쪽이 같은 /Resources 사전(간접 객체 하나)을 가리키게 한다. 쪽의 uses 를 모두 합친다 */
  sharedResources?: boolean;
}

const bytesOf = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 0xff);

/** pdf-lib 저수준 API 로 문서를 만들어 저장한 바이트와, 호출한 쪽이 더 손볼 수 있게 PDFDocument 를 준다 */
export async function buildSynthetic(spec: SyntheticSpec): Promise<PDFDocument> {
  const doc = await PDFDocument.create();
  const ctx = doc.context;
  const names = Object.keys(spec.xobjects ?? {});
  // 순환을 만들 수 있도록 ref 를 먼저 정한다
  const refs = new Map<string, PDFRef>(names.map((n) => [n, ctx.nextRef()]));
  const xobjectDict = (uses: readonly string[] | undefined) => {
    const entries: Record<string, PDFRef> = {};
    for (const u of uses ?? []) entries[u] = refs.get(u) as PDFRef;
    return ctx.obj({ XObject: entries });
  };
  const makeStream = (content: string, extra: Record<string, PdfLiteral>, compress: boolean | undefined) => {
    const raw = bytesOf(content);
    const body = compress ? new Uint8Array(deflateSync(raw)) : raw;
    return ctx.stream(body, compress ? { ...extra, Filter: "FlateDecode" } : extra);
  };

  for (const [name, x] of Object.entries(spec.xobjects ?? {})) {
    const ref = refs.get(name) as PDFRef;
    if (x.kind === "image") {
      ctx.assign(ref, ctx.stream(Uint8Array.of(x.sample ?? 0), {
        Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8,
      }));
    } else {
      ctx.assign(ref, makeStream(x.content, {
        Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 200], ...(x.noResources ? {} : { Resources: xobjectDict(x.uses) }),
      }, x.compress));
    }
  }

  const shared = spec.sharedResources
    ? ctx.register(xobjectDict([...new Set(spec.pages.flatMap((p) => p.uses ?? []))]))
    : null;
  for (const p of spec.pages) {
    const page = doc.addPage([200, 200]);
    const contents = (typeof p.content === "string" ? [p.content] : [...p.content]).map((c) =>
      ctx.register(makeStream(c, {}, p.compress)),
    );
    page.node.set(PDFName.of("Contents"), ctx.obj(contents));
    page.node.set(PDFName.of("Resources"), shared ?? xobjectDict(p.uses));
  }
  return doc;
}

export async function syntheticBytes(spec: SyntheticSpec): Promise<Uint8Array> {
  return (await buildSynthetic(spec)).save({ useObjectStreams: false });
}
