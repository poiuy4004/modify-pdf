// 찍힌 글자 집합(4단계 A 과제 6, 스펙 3.1 "찍힌 글자"·7.1-0): 원본 문서의 모든 쪽 내용(과 그 쪽이 실행하는 폼)을 훑어 폰트 사전마다
// 실제로 찍힌 코드를 모은다. 내장된 부분집합 폰트에는 찍힌 글자의 글리프만 들어 있으므로, 찍힌 적 없는 코드를 새 글자로 허락하면
// 빈 네모·엉뚱한 글자가 찍힌다 — 틀리게 허락하느니 거절한다. 그래서 빠짐(읽지 못한 쪽·건너뛴 찍기·상한)은 받아들이고 과한 포함은 막는다.
// - 넣는 것: readGlyphs 가 낸 글자 전부(믿을 수 없음 표시가 있어도 코드는 확실하다), 잘라내기 밖·폭 0 글자 포함.
// - 넣지 않는 것: 보이지 않게 찍은 글자(Tr 3·7 — 범위 밖 Tr 은 PDF.js 처럼 접힌다, line-glyph-ops.ts. OCR 글자층의 글꼴은 글리프를 비워 두기도 한다),
//   주석 모양 스트림·무늬·Type 3 글리프 절차.
// - 판정은 문서에 묶인다(수정 1): 집합은 만든 문서(PDFContext)를 기억하고, 그 문서의 리더가 낸 폰트(fontContext)만 받는다(owns). 찍힌 글자는
//   거기에 더해 집합을 만든 리더가 낸 바로 그 LineFont(===)여야 한다(holds). id("N G R"·"direct:N")는 같은 리더 안에서만 뜻이 있다.
//   한계: 같은 리더에 다른 문서의 **참조**(PDFRef — pdf-lib 의 전역 풀이라 번호만 같으면 같은 객체)를 직접 주면 이 문서의 폰트로 읽힌다.
//   자원 사전을 거치면 resourceView 가 막는다(다른 문서의 자원 사전이면 던진다) — 리더에 raw 를 직접 주는 쪽은 그 리더의 문서에서 꺼낸 것만 준다.
// - 작업량(수정 1): 해석한 양(readGlyphsCounted)에 더해 실제로 푼 스트림 바이트를 성공·실패와 무관하게 센다. 같은 스트림은 한 번만 푼다(실패도 기억).
// 원본 문서는 고치지 않는다(읽기만 — 쪽 자원은 pageResources 로 찾고 PDFPageLeaf.Resources() 의 재귀를 쓰지 않는다).
import type { PDFContext, PDFDict, PDFDocument } from "@cantoo/pdf-lib";
import { INVISIBLE_MODES } from "../core/glyph-sample.ts";
import type { CodeUnit } from "./line-cmap.ts";
import { fontContext, fontReaderContext, type FontReader, type LineFont } from "./line-font.ts";
import { readGlyphsCounted } from "./line-glyphs.ts";
import { resourceView } from "./line-resources.ts";
import { readPageContent } from "./page-content.ts";
import { pageResources } from "./build-resource-graph.ts";
import { GLYPH_SET_CHUNK, GLYPH_SET_WORK_LIMIT } from "./line-limits.ts";
import { unitBytes } from "./line-cmap-table.ts";
import { createStreamMemo, type StreamMemo } from "./line-stream-memo.ts";

export interface GlyphSet {
  /**
   * 그 id 의 폰트로 그 코드가 찍혔는가 — **판정에 쓰지 않는다**(진단용). id 는 집합을 만든 리더 안에서만 뜻이 있고 문서·리더를 가리지 않는다.
   * 판정은 usableCode(또는 holds)로 한다
   */
  has(fontId: string, unit: CodeUnit): boolean;
  /** 그 폰트가 이 집합을 만든 문서의 리더가 낸 것인가 */
  owns(font: LineFont): boolean;
  /** 이 문서의 폰트이고, 집합을 만든 리더가 준 바로 그 폰트(같은 객체)로 그 코드가 찍혔는가 */
  holds(font: LineFont, unit: CodeUnit): boolean;
  /** (폰트, 코드) 원소 수 */
  readonly size: number;
  /** 폰트마다 찍힌 코드(코드 오름차순) — 검증·측정용 */
  entries(): [LineFont, CodeUnit[]][];
}
export interface GlyphSetBuilder {
  /** 원본의 쪽 수 */
  readonly total: number;
  /** 다음에 훑을 쪽(0부터). total 이면 다 만들었다 */
  readonly next: number;
  /** 쪽을 count 개 더 훑는다. 새 next 를 돌려준다 */
  step(count: number): Promise<number>;
  /** 남은 쪽을 모두 훑는다 */
  finish(): Promise<void>;
  /** 지금까지 모은 집합(다 만들기 전에는 쓰지 않는다 — complete 를 본다) */
  readonly set: GlyphSet;
  readonly complete: boolean;
  /** 문서 작업량 상한(GLYPH_SET_WORK_LIMIT)에 걸려 뒤 쪽을 훑지 않고 끝냈다(complete 도 참) */
  readonly truncated: boolean;
  /** 지금까지의 작업량: 해석하며 훑은 양(쪽 내용 + 폼을 부를 때마다 그 내용과 FORM_CALL_WORK) + 실제로 푼 스트림 바이트(실패 포함) */
  readonly work: number;
}
export interface GlyphSetOptions {
  /** 문서 작업량 상한(시험용 — 기본 GLYPH_SET_WORK_LIMIT) */
  readonly workLimit?: number;
}

/** 코드 하나의 열쇠(코드는 4바이트까지 — code × 8 + bytes 는 2^35 안이라 정확하다) */
const keyOf = (u: CodeUnit): number => u.code * 8 + u.bytes;

class Collected implements GlyphSet {
  private readonly byId = new Map<string, { readonly font: LineFont; readonly codes: Set<number> }>();
  private count = 0;
  private readonly ctx: PDFContext;
  constructor(ctx: PDFContext) { this.ctx = ctx; }
  get size(): number { return this.count; }
  add(font: LineFont, unit: CodeUnit): void {
    let e = this.byId.get(font.id);
    if (e === undefined) this.byId.set(font.id, (e = { font, codes: new Set() }));
    // 같은 리더 안에서 id ↔ LineFont 는 하나뿐이다(리더가 사전마다 한 번 읽는다). 어긋나면 리더를 섞어 쓴 프로그래밍 오류
    if (e.font !== font) throw new Error(`폰트 신원이 겹침: ${font.id}`);
    const k = keyOf(unit);
    if (!e.codes.has(k)) {
      e.codes.add(k);
      this.count++;
    }
  }
  has(fontId: string, unit: CodeUnit): boolean {
    return this.byId.get(fontId)?.codes.has(keyOf(unit)) ?? false;
  }
  owns(font: LineFont): boolean {
    return fontContext(font) === this.ctx;
  }
  holds(font: LineFont, unit: CodeUnit): boolean {
    const e = this.byId.get(font.id);
    return e !== undefined && e.font === font && this.owns(font) && e.codes.has(keyOf(unit));
  }
  entries(): [LineFont, CodeUnit[]][] {
    return [...this.byId.values()].map((e) => [e.font, [...e.codes].sort((a, b) => a - b).map((k) => ({ code: Math.floor(k / 8), bytes: k % 8 }))]);
  }
}

/** 쪽 하나를 훑어 집합에 더한다. 해석한 양을 돌려준다(푼 양은 memo 가 센다). 쪽 사전이 깨져 자원을 찾지 못하면(던지면) 그 쪽은 건너뛴다(0) */
async function scanPage(pdf: PDFDocument, leaf: PDFDict, reader: FontReader, memo: StreamMemo, into: Collected): Promise<number> {
  let resources: PDFDict | undefined;
  try {
    resources = pageResources(pdf.context, leaf);
  } catch {
    return 0; // 물려받는 사슬이 너무 길거나 /Parent 가 사전이 아니다(RangeError·pdf-lib 의 형 오류) — 그 쪽만 빠진다
  }
  const decode = memo.decode.bind(memo);
  const content = readPageContent(pdf.context, leaf, decode);
  if (content === null) return 0;
  // 아래 둘은 깨진 데이터로 던지지 않는다(폰트 읽기·폼 풀기는 안에서 막고, 문법·상한은 null) — 던지면 프로그래밍 오류라 삼키지 않는다
  const res = await resourceView(pdf.context, resources, reader, decode);
  const { read, work } = readGlyphsCounted(content.bytes, res);
  for (const g of read?.glyphs ?? []) if (!INVISIBLE_MODES.has(g.state.mode)) into.add(g.font, g.unit);
  return work;
}

/** 원본 문서 pdf 의 찍힌 글자 집합을 쪽을 나눠 만든다. reader 는 그 문서의 리더여야 한다(다르면 던진다) */
export function createGlyphSetBuilder(pdf: PDFDocument, reader: FontReader, options: GlyphSetOptions = {}): GlyphSetBuilder {
  const readerCtx = fontReaderContext(reader);
  if (readerCtx !== null && readerCtx !== pdf.context) throw new Error("다른 문서의 폰트 리더");
  const leaves = pdf.getPages().map((p) => p.node);
  const limit = options.workLimit ?? GLYPH_SET_WORK_LIMIT;
  const set = new Collected(pdf.context);
  let memo: StreamMemo | null = createStreamMemo();
  let next = 0, scanned = 0, decodedDone = 0, truncated = false, running = false;
  const work = (): number => scanned + decodedDone + (memo?.decoded ?? 0);
  const builder: GlyphSetBuilder = {
    total: leaves.length,
    get next() { return next; },
    get complete() { return next >= leaves.length; },
    get truncated() { return truncated; },
    get work() { return work(); },
    set,
    async step(count) {
      if (running) throw new Error("step 을 겹쳐 불렀다");
      running = true;
      try {
        const end = Math.min(leaves.length, next + (Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0));
        while (next < end && memo !== null) {
          scanned += await scanPage(pdf, leaves[next]!, reader, memo, set);
          next++;
          if (work() > limit) {
            truncated = true;
            next = leaves.length;
          }
        }
        // 다 만들면 기억한 풀기 결과를 놓는다(푼 양은 남긴다)
        if (next >= leaves.length && memo !== null) {
          decodedDone = memo.decoded;
          memo = null;
        }
        return next;
      } finally {
        running = false;
      }
    },
    async finish() {
      while (!builder.complete) await builder.step(GLYPH_SET_CHUNK);
    },
  };
  return builder;
}

/** 글자로 읽히는 글인가(null·빈 글·U+FFFD 가 든 글이 아니다) */
const readable = (t: string | null): t is string => t !== null && t !== "" && !t.includes("�");

/**
 * 7.1-0 의 둘째 길: 내장되지 않은 폰트(Type 3 은 늘 내장)에서 찍힌 적 없는 코드. 모두 참이어야 한다 —
 * 코드 꼴이 그 폰트의 것이고(나눴다 다시 이으면 같은 단위), 뷰어가 그릴 글자(drawnText — 인코딩·CJK 문자 모음)가 있고 그것이 읽히는 글(text)과
 * 같으며(다르면 보이는 글자와 읽히는 글이 갈린다), 폭 표가 준 폭(tableWidth — /Widths·/W·/DW, /MissingWidth 는 아님)이 **0 보다 크다**
 * (Word 등은 쓰지 않은 코드 자리의 /Widths 를 0 으로 채운다 — 그 코드로 찍으면 진행폭 0 이라 다음 글자와 겹친다. 수정 1 C1)
 */
function usableUnembedded(font: LineFont, unit: CodeUnit): boolean {
  if (font.embedded || font.kind === "type3" || font.widthless) return false;
  const back = font.split(unitBytes(unit));
  if (back === null || back.length !== 1 || back[0]!.code !== unit.code || back[0]!.bytes !== unit.bytes) return false;
  const drawn = font.drawnText(unit);
  const w = font.tableWidth(unit);
  return readable(drawn) && font.text(unit) === drawn && w !== null && w > 0;
}

/**
 * 그 코드를 이 문서에서 새 글자로 찍어도 되는가(스펙 3.1·7.1-0):
 * 찍힌 글자이거나, 내장되지 않은 폰트이고 대응표가 그 코드를 글자로 옮기며 폭 표에 0 보다 큰 폭이 있다.
 * 집합을 만든 문서의 리더가 낸 폰트가 아니면(다른 문서·리더 밖의 폰트) 늘 거짓. 찍힌 글자는 폭 0 이어도 찍힌 글자다
 */
export function usableCode(font: LineFont, unit: CodeUnit, set: GlyphSet): boolean {
  if (font.trouble !== null || !set.owns(font)) return false;
  return set.holds(font, unit) || usableUnembedded(font, unit);
}
