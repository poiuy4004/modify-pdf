// 개체 써넣기(3단계 스펙 5.1·5.2, 계획 과제 5). 저장과 미리보기가 이 모듈 하나를 불러 "화면 = 저장"을 만든다.
// 쪽마다: 원래 내용을 q…Q 로 감싸고(page-append.ts) 꼬리 본문 = [쪽 공간 → PDF 사용자 공간 옮김 "1 0 0 1 x0 y0 cm"] + 개체 덩어리들
// (그리는 순서 = 아래 → 위, "\n" 으로 이음). 글자 표시·메모는 쪽 내용이 아니라 주석으로(AnnotWriter — 과제 8), 텍스트는 TextWriter
// (과제 7)가 연산을 만든다. 결과는 실행마다 같은 바이트다: 자원 이름·객체 번호는 개체 차례로만 정해지고, now 는 주석 날짜에만 쓴다.
import type { PDFContext, PDFDocument, PDFPageLeaf, PDFRef } from "@cantoo/pdf-lib";
import type { PageGeometry } from "../core/coords.ts";
import { isPageObject } from "../core/objects.ts";
import type { AssetId, MarkObject, NoteObject, ObjectId, ObjectKind, PageObject, TextObject } from "../core/objects.ts";
import { exact, round4 } from "./content-ops.ts";
import { imageOps, inkOps, lineOps, shapeOps } from "./draw-content.ts";
import { ImageShelf } from "./draw-images.ts";
import type { ImagePayload } from "./draw-images.ts";
import type { PngSource } from "./image-prep.ts";
import { EngineError } from "./errors.ts";
import { appendedTail, wrapAndAppend } from "./page-append.ts";
import type { PageNames } from "./page-append.ts";

export interface ObjectTarget {
  readonly leaf: PDFPageLeaf;
  readonly pageRef: PDFRef;
  readonly geometry: PageGeometry;
  readonly objects: readonly { readonly id: ObjectId; readonly obj: PageObject }[];
}
/** pngs: PNG 준비물 캐시(image-prep.ts — 워커 세션의 것, 없으면 그때마다 만든다) */
export interface ObjectAssets {
  readonly images: ReadonlyMap<AssetId, ImagePayload>;
  readonly text: TextWriter | null;
  readonly annots: AnnotWriter | null;
  readonly pngs?: PngSource | null;
}
export interface WriteReport { readonly pages: number; readonly objects: number; readonly fallbackChars: number; readonly missingChars: number }
/**
 * 텍스트(과제 7 — draw-text.ts)·주석(과제 8)이 채울 자리. prepare: 쓰기 전에 그 문서의 텍스트 개체 전부(써넣는 차례)를 받아 배치를 재고
 * 글꼴을 넣어 둔다(pdf-lib embedFont 가 비동기라 — draw 는 동기). 없으면 부르지 않는다
 */
export interface TextWriter {
  prepare?(objects: readonly TextObject[]): Promise<void>;
  draw(o: TextObject, names: PageNames): { ops: string; fallbackChars: number; missingChars: number };
}
/** 주석(과제 8 — draw-annots.ts). add 는 주석을 썼으면 true, 그릴 것이 없어 쓰지 않았으면 false(그 개체는 보고의 수에 넣지 않는다) */
export interface AnnotWriter { add(target: ObjectTarget, id: ObjectId, o: MarkObject | NoteObject, now: Date): boolean }

/** 한 쪽의 꼬리 본문을 만드는 동안 쓰는 것 */
interface PageWork {
  readonly names: PageNames;
  /** 불투명도의 그래픽 상태 이름(1 이면 null) */
  gs(opacity: number): string | null;
  /** 그림 자산의 XObject 이름 */
  image(asset: AssetId): string;
  readonly text: TextWriter | null;
  fallbackChars: number;
  missingChars: number;
}

type Sink<O extends PageObject> = { readonly to: "content"; draw(o: O, w: PageWork): string } | { readonly to: "annot" };

/** 개체 종류별 쓰기. 종류가 늘면 타입 오류가 난다 */
const WRITERS = {
  shape: { to: "content", draw: (o, w) => shapeOps(o, w.gs(o.opacity)) },
  line: { to: "content", draw: (o, w) => lineOps(o, w.gs(o.opacity)) },
  ink: { to: "content", draw: (o, w) => inkOps(o, w.gs(o.opacity)) },
  image: { to: "content", draw: (o, w) => imageOps(o, w.image(o.asset), w.gs(o.opacity)) },
  text: {
    to: "content",
    draw: (o, w) => {
      const writer = w.text;
      if (writer === null) throw new EngineError("object-unwritable", "텍스트를 쓸 수 없습니다");
      const r = writer.draw(o, w.names);
      w.fallbackChars += r.fallbackChars;
      w.missingChars += r.missingChars;
      // 불투명도는 다른 개체와 같은 자리(이 모듈)에서 건다 — TextWriter 는 불투명도를 다루지 않는다
      const gs = w.gs(o.opacity);
      return gs === null ? r.ops : `q /${gs} gs ${r.ops} Q`;
    },
  },
  mark: { to: "annot" },
  note: { to: "annot" },
} satisfies { readonly [K in ObjectKind]: Sink<Extract<PageObject, { kind: K }>> };

const sinkOf = (o: PageObject): Sink<PageObject> => WRITERS[o.kind] as Sink<PageObject>;

/** 쪽 내용에 그릴 것이 있는가(선·채움이 모두 없는 도형은 그리지 않는다 — 값 검사가 이미 막지만 한 번 더) */
const drawsContent = (o: PageObject): boolean => sinkOf(o).to === "content" && !(o.kind === "shape" && o.stroke === null && o.fill === null);

/** 쓰기 전에 막을 것을 본다: 값 검사(core isPageObject — NaN·잘못된 색이 파일에 조용히 들어가지 않게)와 텍스트·주석을 쓸 것이 없음 */
function checkWriters(targets: readonly ObjectTarget[], assets: ObjectAssets): void {
  for (const t of targets) {
    for (const { id, obj } of t.objects) {
      if (!isPageObject(obj)) throw new EngineError("object-unwritable", `개체 값이 올바르지 않습니다: ${id}`);
      if (obj.kind === "text" && assets.text === null) throw new EngineError("object-unwritable", `텍스트를 쓸 수 없습니다: ${id}`);
      if ((obj.kind === "mark" || obj.kind === "note") && assets.annots === null) {
        throw new EngineError("object-unwritable", `주석을 쓸 수 없습니다: ${id}`);
      }
    }
  }
}

/**
 * 불투명도 → 그래픽 상태 << /Type /ExtGState /ca a /CA a >>(문서마다 값별로 하나). 열쇠와 적는 값은 1e-4 로 반올림한 값이다
 * (0.3 과 0.30000000000000004 가 하나)
 */
function opacityStates(c: PDFContext): (opacity: number) => PDFRef {
  const states = new Map<number, PDFRef>();
  return (opacity) => {
    const a = round4(opacity);
    let ref = states.get(a);
    if (ref === undefined) {
      ref = c.register(c.obj({ Type: "ExtGState", ca: a, CA: a }));
      states.set(a, ref);
    }
    return ref;
  };
}

/**
 * 쪽마다 개체를 써넣는다. 감쌀 수 없는 쪽(쪽 내용을 읽지 못함) → EngineError("content-unwrappable"), 그림 자산이 없거나 받지 못함·
 * 텍스트·주석을 쓸 것이 없음 → EngineError("object-unwritable"). 개체가 없는 쪽은 아무것도 건드리지 않는다.
 * tails 를 주면 내용을 덧붙인 쪽마다 쪽 ref → 덧붙인 꼬리 스트림 ref 를 적는다(가리기의 ownStart — 5단계 B1 개정 1 I2).
 */
export async function writePageObjects(pdf: PDFDocument, targets: readonly ObjectTarget[], assets: ObjectAssets, now: Date, tails?: Map<PDFRef, PDFRef>): Promise<WriteReport> {
  checkWriters(targets, assets);
  const texts = targets.flatMap((t) => t.objects.flatMap(({ obj }) => (obj.kind === "text" ? [obj] : [])));
  if (texts.length > 0) await assets.text?.prepare?.(texts);
  const c = pdf.context;
  // 그림은 개체 차례대로 하나씩 넣는다(객체 번호가 실행마다 같게 — 동시에 넣으면 번호 차례가 갈릴 수 있다)
  const shelf = new ImageShelf(pdf, assets.images, assets.pngs ?? null);
  const images = new Map<AssetId, PDFRef>();
  for (const t of targets) {
    for (const { obj } of t.objects) if (obj.kind === "image" && !images.has(obj.asset)) images.set(obj.asset, await shelf.ref(obj.asset));
  }
  const stateOf = opacityStates(c);
  let pages = 0, objects = 0, fallbackChars = 0, missingChars = 0;
  for (const t of targets) {
    const content = t.objects.filter(({ obj }) => drawsContent(obj));
    const annots = t.objects.filter(({ obj }) => sinkOf(obj).to === "annot");
    if (content.length > 0) {
      const [x0, y0] = t.geometry.box;
      const ok = wrapAndAppend(c, t.leaf, (names) => {
        const work: PageWork = {
          names,
          gs: (a) => (round4(a) >= 1 ? null : names.add("ExtGState", "MPGs", stateOf(a))),
          image: (asset) => names.add("XObject", "MPIm", images.get(asset) as PDFRef),
          text: assets.text,
          fallbackChars: 0,
          missingChars: 0,
        };
        const chunks = content.map(({ obj }) => {
          const sink = sinkOf(obj);
          return sink.to === "content" ? sink.draw(obj, work) : "";
        });
        fallbackChars += work.fallbackChars;
        missingChars += work.missingChars;
        const shift = x0 === 0 && y0 === 0 ? "" : `1 0 0 1 ${exact(x0)} ${exact(y0)} cm\n`;
        return shift + chunks.join("\n");
      });
      if (!ok) throw new EngineError("content-unwrappable", "쪽의 원래 내용을 읽지 못해 넣은 내용을 쓸 수 없습니다");
      const tail = appendedTail(t.leaf);
      if (tails !== undefined && tail !== null) tails.set(t.pageRef, tail);
    }
    let written = 0;
    for (const { id, obj } of annots) if (assets.annots?.add(t, id, obj as MarkObject | NoteObject, now) === true) written++;
    if (content.length + written > 0) pages++;
    objects += content.length + written;
  }
  return { pages, objects, fallbackChars, missingChars };
}
