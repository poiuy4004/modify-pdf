// 큰 그림 상한(F16)에 걸릴 쪽 세기(스펙 5.5, 계획 설계 결정 8).
// PDF.js 는 상한(maxImageSize)을 넘은 그림을 워커 경고만 남기고 빼고, 쪽 단위로 알려 주는 공개 API 가 없다.
// 그래서 엔진이 열 때 그림 XObject 사전의 /Width × /Height 만 읽어(디코딩하지 않는다) 상한을 넘는 그림을 쓰는 쪽을 센다.
// pdf-lib 설치본(2.11.1)에서 확인한 API: PDFContext.enumerateIndirectObjects·lookup(형 없이 부르면 던지지 않는다),
// PDFDict.get·lookup·entries, PDFNumber.asNumber, PDFDocument.getPages.
//
// 한계(세지 않는 것): 인라인 그림(BI), 주석 모양 스트림(/Annots /AP)·패턴·Type3 글꼴의 자원 안 그림, 그림의 /SMask 만 큰 경우.
// 쪽의 자원 사전에 이름만 걸려 있고 내용이 실제로 그리지 않는 그림도 "쓰는" 것으로 센다(내용 스트림은 읽지 않는다).
// 크기 판정은 PDF.js 6.5.438 buildPaintImageXObject 와 같다: dict.get("W", "Width")·dict.get("H", "Height")(약어가 있으면 약어),
// 둘 다 수이고 곱이 상한을 엄격히 넘으면(부호는 곱으로만 — 둘 다 음수여도 넘는다) 그 그림을 뺀다.
import { PDFDict, PDFName, PDFNumber, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { createDeadline, deadlinePassed } from "./deadline.ts";
import type { Deadline, DeadlineOptions } from "./deadline.ts";
import type { OpenedDocument } from "./open.ts";
import { pdfOf } from "./pdf-handle.ts";
import { MAX_FORM_DEPTH, pageResources } from "./scan-detect.ts";

const SUBTYPE = PDFName.of("Subtype");
const IMAGE = PDFName.of("Image");
const FORM = PDFName.of("Form");
const WIDTH = PDFName.of("Width");
const HEIGHT = PDFName.of("Height");
const W = PDFName.of("W");
const H = PDFName.of("H");
const XOBJECT = PDFName.of("XObject");
const RESOURCES = PDFName.of("Resources");

/** 간접 객체 몇 개·자원 항목 몇 개마다 시계를 볼지 */
const CLOCK_CHECK_ITEMS = 4096;
/** 문서 전체에서 훑는 /XObject 항목 수 상한(거대한 자원 사전·폼 그물이 시간을 잡아먹지 않게) */
const MAX_ITEMS = 1_000_000;

/** 다 보지 못했다(시간 한도·깊이·항목 상한) — 결과는 null */
class Incomplete extends Error {
  override name = "Incomplete";
}

interface Walk {
  readonly ctx: PDFContext;
  readonly large: ReadonlySet<PDFStream>;
  readonly deadline: Deadline;
  items: number;
}

/** PDF.js 의 dict.get(약어, 원래 이름)처럼 약어 키가 있으면 그 값(수가 아니어도), 없으면 원래 이름의 값 */
function sizeEntry(dict: PDFDict, short: PDFName, long: PDFName): unknown {
  return dict.get(short) !== undefined ? dict.lookup(short) : dict.lookup(long);
}

/** 너비×높이가 limitPixels 를 넘는 그림 스트림들. 둘 중 하나라도 수가 아니면 넘지 않은 것으로 본다(PDF.js 는 그리지 않는다) */
function findLargeImages(ctx: PDFContext, limitPixels: number, deadline: Deadline): Set<PDFStream> {
  const large = new Set<PDFStream>();
  const entries = ctx.enumerateIndirectObjects();
  for (let i = 0; i < entries.length; i++) {
    if (i % CLOCK_CHECK_ITEMS === CLOCK_CHECK_ITEMS - 1 && deadlinePassed(deadline)) throw new Incomplete();
    const obj = entries[i]?.[1];
    if (!(obj instanceof PDFStream) || obj.dict.lookup(SUBTYPE) !== IMAGE) continue;
    const width = sizeEntry(obj.dict, W, WIDTH);
    const height = sizeEntry(obj.dict, H, HEIGHT);
    if (!(width instanceof PDFNumber) || !(height instanceof PDFNumber)) continue;
    // limitPixels 는 양수이므로 곱이 넘으면 둘 다 0 이 아니다(PDF.js 의 0 검사와 같다)
    if (width.asNumber() * height.asNumber() > limitPixels) large.add(obj);
  }
  return large;
}

/**
 * 자원 사전(깊이 depth: 쪽이 0)의 /XObject 가 큰 그림을 쓰는가. 양식 XObject 는 자기 /Resources 를 따라 깊이 MAX_FORM_DEPTH
 * 까지 본다(scan-detect.ts 와 같은 깊이). 자기 자원이 없는 양식은 부른 쪽 자원을 쓰므로 이미 보는 중이다.
 * seen: 이 쪽에서 이미 본 양식(순환 방지).
 */
function usesLarge(walk: Walk, resources: PDFDict, depth: number, seen: Set<PDFStream>): boolean {
  const xobjects = walk.ctx.lookup(resources.get(XOBJECT));
  if (!(xobjects instanceof PDFDict)) return false;
  for (const [, value] of xobjects.entries()) {
    walk.items++;
    if (walk.items > MAX_ITEMS) throw new Incomplete();
    if (walk.items % CLOCK_CHECK_ITEMS === 0 && deadlinePassed(walk.deadline)) throw new Incomplete();
    const target = walk.ctx.lookup(value);
    if (!(target instanceof PDFStream)) continue;
    if (walk.large.has(target)) return true;
    if (target.dict.lookup(SUBTYPE) !== FORM || seen.has(target)) continue;
    seen.add(target);
    const own = walk.ctx.lookup(target.dict.get(RESOURCES));
    if (!(own instanceof PDFDict)) continue;
    if (depth >= MAX_FORM_DEPTH) throw new Incomplete(); // 이 양식은 깊이 MAX_FORM_DEPTH 를 넘는다
    if (usesLarge(walk, own, depth + 1, seen)) return true;
  }
  return false;
}

/**
 * 그림 하나가 limitPixels(폭×높이 화소)를 넘는 그림을 쓰는 쪽(0부터, 오름차순). 그런 그림이 문서에 없으면 쪽을 훑지 않고 [].
 * 시간 한도(options, 기본 DIAGNOSE_TIME_LIMIT_MS)를 넘기거나, 양식이 너무 깊거나, 구조가 어긋나 다 보지 못하면 null.
 */
export function largeImagePages(doc: OpenedDocument, limitPixels: number, options?: DeadlineOptions): number[] | null {
  const pdf = pdfOf(doc); // 엔진이 연 문서가 아니면 호출 규약 위반이므로 예외로 알린다
  const deadline = createDeadline(options);
  try {
    const large = findLargeImages(pdf.context, limitPixels, deadline);
    if (large.size === 0) return [];
    const walk: Walk = { ctx: pdf.context, large, deadline, items: 0 };
    // 여러 쪽이 같은 자원 사전을 쓰면(흔하다) 한 번만 훑는다. 깊이 0 에서 시작한 결과는 사전에만 달려 있다
    const byResources = new Map<PDFDict, boolean>();
    const out: number[] = [];
    const pages = pdf.getPages();
    for (let i = 0; i < pages.length; i++) {
      if (deadlinePassed(deadline)) return null;
      const resources = pageResources(pdf.context, pages[i]!.node);
      if (resources === undefined) continue;
      let uses = byResources.get(resources);
      if (uses === undefined) {
        uses = usesLarge(walk, resources, 0, new Set());
        byResources.set(resources, uses);
      }
      if (uses) out.push(i);
    }
    return out;
  } catch (e) {
    // 다 보지 못함. 구조가 어긋난 문서(쪽 트리가 너무 깊음 등)도 여기로 온다 — 문서 내용이 섞일 수 있어 이름만 남긴다
    if (!(e instanceof Incomplete)) console.warn(`[large-images] 세지 못함: ${e instanceof Error ? e.name : typeof e}`);
    return null;
  }
}
