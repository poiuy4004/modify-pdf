// 세션의 원본별 줄 선반(4단계 A 과제 9, 계획 D13): 원본마다 reopenForRewrite 로 새로 연 **읽기 전용** 문서 하나, 그 문서의 FontReader 하나,
// GlyphSetBuilder 하나. 찍힌 글자 집합과 쪽 읽기가 같은 리더를 쓴다(과제 6 약속 — 다른 리더의 폰트는 찍힌 글자로 인정되지 않는다).
// 이 문서는 절대 고치지 않는다(writePageContent 를 부르지 않는다 — 편집은 패치로만 계산하고 출력 문서에 적는 것은 과제 10).
// 저장·미리보기의 다시 열기(build.ts rewritePipeline)와 같은 함수로 같은 바이트를 읽으므로 객체 번호(LineFont.id)와 풀린 쪽 내용이 같다.
// 쪽 모형(줄 정보의 바탕 — 편집과 무관)은 세션 전체에서 LRU 로 든다: PAGE_READ_LIMIT 개 그리고 무게 합 PAGE_READ_WEIGHT_LIMIT 까지.
// 넘으면 가장 오래 쓰지 않은 것부터 놓고, 한 쪽이 혼자 넘으면 그 쪽만 든다(preview-shelf.ts 의 touch 와 같은 꼴).
// 쪽 읽기는 집합의 스트림 기억(line-stream-memo.ts)을 나눠 쓰지 않는다: 빌더가 기억을 안에 두고 다 만들면 버리며(과제 6), 쪽 모형은 쪽마다
// 한 번 읽어 LRU 에 들기 때문이다 — 같은 쪽 내용을 집합과 쪽 읽기가 한 번씩, 많아야 두 번 푼다(과제 9 보고).
import { PDFArray, PDFDict, PDFName, PDFNumber, type PDFDocument } from "@cantoo/pdf-lib";
import type { SourceId } from "../core/doc-state.ts";
import type { Rotation } from "../core/coords.ts";
import { pageResources } from "./build-resource-graph.ts";
import { pageModel, type PageModel } from "./line-apply.ts";
import type { CMapLoader } from "./line-cmap.ts";
import { createFontReader } from "./line-font.ts";
import { createGlyphSetBuilder, type GlyphSet, type GlyphSetBuilder } from "./line-glyph-set.ts";
import { PAGE_READ_LIMIT, PAGE_READ_WEIGHT_LIMIT, PAGE_WEIGHT_UNIT_BYTES } from "./line-limits.ts";
import { resourceView } from "./line-resources.ts";
import type { OpenedDocument } from "./open.ts";
import { pageGeometry } from "./page-geometry.ts";
import { readPageContent } from "./page-content.ts";
import { reopenForRewrite } from "./rewrite-io.ts";

type Rect = readonly [number, number, number, number];

/**
 * 원본 쪽 하나의 모습: 모형(null 이면 그 쪽은 "unreadable" — duplicate 이면 "duplicate-page"), 원본 쪽의 회전(pageGeometry — 상속 포함,
 * 화면이 더한 회전은 들지 않는다), 그 쪽 /Annots 의 /Rect(정규화한 네 수 — 읽지 못하는 것은 건너뛴다). 쪽 상자는 model.deps.bounds.
 * duplicate: 원본 쪽 트리에 같은 쪽 객체가 두 자리 이상이다 — 그 잎에 쓰면 다른 자리 쪽까지 바뀌므로 모형을 만들지 않는다(과제 10 수정 1)
 */
export interface PageView { readonly model: PageModel | null; readonly rotation: Rotation; readonly annots: readonly Rect[]; readonly duplicate: boolean }
export interface SourceLines {
  /** 이 선반의 원본 번호(4단계 C — 새 글자 needs 의 조각 열쇠 D4) */
  readonly sourceId: SourceId;
  readonly builder: GlyphSetBuilder;
  /** 그 쪽의 원본 모형(편집과 무관 — LRU 가 든다). 쪽 번호가 범위 밖이면 RangeError */
  page(index: number): Promise<PageView>;
  /**
   * page(index).duplicate 와 같은 값을 글 모형 없이(쪽 트리 표와 쪽 잎만 보고) — 그림 목록·판정이 쪽 까닭만 볼 때(스펙 9.2 성능 후속).
   * 쪽 번호가 범위 밖이면 RangeError
   */
  duplicate(index: number): boolean;
  /** 선반의 읽기 전용 문서(요약과 다른 점 — 시험이 "고치지 않음"을 저장 바이트로 지키고, 과제 10 이 같은 바이트에서 읽었는지 견준다). 고치지 않는다 */
  readonly doc: PDFDocument;
}
export interface LineShelfOptions {
  /** 시험용: 드는 쪽 모형 수(기본 PAGE_READ_LIMIT) */
  readonly pageLimit?: number;
  /** 시험용: 드는 쪽 모형 무게 합(기본 PAGE_READ_WEIGHT_LIMIT) */
  readonly weightLimit?: number;
}

/** 쪽 모형의 무게(조정자 판정 — 단위는 line-limits.ts PAGE_READ_WEIGHT_LIMIT 의 주석). 모형이 없으면 0 */
export function pageWeight(model: PageModel | null): number {
  if (model === null) return 0;
  const { glyphs, shows, moves } = model.read;
  return glyphs.length + shows.length + moves.length + Math.ceil(model.content.length / PAGE_WEIGHT_UNIT_BYTES);
}

/** /Rect 하나(숫자 넷)를 [x0, y0, x1, y1] 로. 아니면 null */
export function rectOf(dict: PDFDict): Rect | null {
  const r = dict.lookup(PDFName.of("Rect"));
  if (!(r instanceof PDFArray) || r.size() !== 4) return null;
  const n: number[] = [];
  for (let i = 0; i < 4; i++) {
    const v = r.lookup(i);
    if (!(v instanceof PDFNumber) || !Number.isFinite(v.asNumber())) return null;
    n.push(v.asNumber());
  }
  const [a, b, c, d] = n as [number, number, number, number];
  return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
}

/** 쪽 /Annots 의 상자들(상속하지 않는다). 깨진 항목은 건너뛴다 */
function annotRects(leaf: PDFDict): Rect[] {
  const out: Rect[] = [];
  let list: unknown;
  try {
    list = leaf.lookup(PDFName.of("Annots"));
  } catch {
    return out;
  }
  if (!(list instanceof PDFArray)) return out;
  for (let i = 0; i < list.size(); i++) {
    try {
      const a = list.lookup(i);
      const rect = a instanceof PDFDict ? rectOf(a) : null;
      if (rect !== null) out.push(rect);
    } catch {
      // 읽지 못하는 항목(깨진 참조 등)은 건너뛴다
    }
  }
  return out;
}

/** readView 가 돌려줄 duplicate 와 같은 판정: 쪽 트리의 여러 자리에 나오고, 크기·회전·자원을 찾을 수 있다(찾지 못하면 readView 는 duplicate 거짓) */
function duplicateLeaf(pdf: PDFDocument, leaf: PDFDict, places: number): boolean {
  if (places <= 1) return false;
  try {
    pageGeometry(leaf);
    pageResources(pdf.context, leaf);
  } catch {
    return false;
  }
  return true;
}

/** 원본 쪽 하나의 모습을 읽는다. 쪽 트리가 깨져 크기·회전·자원을 찾지 못하면 모형 없음(unreadable) */
async function readView(pdf: PDFDocument, leaf: PDFDict, read: (res: PDFDict | undefined) => ReturnType<typeof resourceView>, set: GlyphSet, duplicate: boolean): Promise<PageView> {
  let geo: ReturnType<typeof pageGeometry>, resources: PDFDict | undefined;
  try {
    geo = pageGeometry(leaf);
    resources = pageResources(pdf.context, leaf);
  } catch {
    return { model: null, rotation: 0, annots: [], duplicate: false }; // 물려받는 사슬이 너무 길거나 /Parent 가 사전이 아니다(RangeError·pdf-lib 의 형 오류)
  }
  const annots = annotRects(leaf);
  if (duplicate) return { model: null, rotation: geo.rotation, annots, duplicate };
  const content = readPageContent(pdf.context, leaf);
  if (content === null) return { model: null, rotation: geo.rotation, annots, duplicate };
  // 아래는 깨진 데이터로 던지지 않는다(폰트 읽기·폼 풀기는 안에서 막고, 문법·상한은 null) — 던지면 프로그래밍 오류라 삼키지 않는다
  const res = await read(resources);
  const model = pageModel(content.bytes, { res, set, bounds: geo.box, rotate: geo.rotation });
  return { model, rotation: geo.rotation, annots, duplicate };
}

interface SourceEntry {
  readonly doc: OpenedDocument;
  readonly lines: Promise<SourceLines>;
  resolved?: SourceLines;
}
interface PageEntry { readonly source: SourceId; readonly view: PageView; readonly weight: number }

export class LineShelf {
  private readonly loadCMap: CMapLoader;
  private readonly pageLimit: number;
  private readonly weightLimit: number;
  private readonly sources = new Map<SourceId, SourceEntry>();
  /** 넣은 차례 = 최근에 쓴 차례(앞이 오래됨). 열쇠는 원본 번호·쪽 번호 */
  private readonly pages = new Map<string, PageEntry>();
  private readonly reading = new Map<string, Promise<PageView>>();
  private total = 0;

  constructor(loadCMap: CMapLoader, opts: LineShelfOptions = {}) {
    this.loadCMap = loadCMap;
    this.pageLimit = opts.pageLimit ?? PAGE_READ_LIMIT;
    this.weightLimit = opts.weightLimit ?? PAGE_READ_WEIGHT_LIMIT;
  }

  /** 이 선반의 CMap 로더(가리기 쓰기가 결과 문서의 글꼴을 같은 로더로 읽는다 — 5단계 B1 개정 1 I5) */
  get cmapLoader(): CMapLoader {
    return this.loadCMap;
  }

  /** 시험용: 지금 든 쪽 모형 수 */
  get held(): number {
    return this.pages.size;
  }
  /** 시험용: 지금 든 쪽 모형의 무게 합 */
  get weight(): number {
    return this.total;
  }

  /** 그 원본의 선반(없으면 reopenForRewrite 로 읽기 전용 사본을 만든다). 같은 번호에 다른 원본이 오면 새로 만든다 */
  of(sourceId: SourceId, doc: OpenedDocument): Promise<SourceLines> {
    const known = this.sources.get(sourceId);
    if (known !== undefined && known.doc === doc) return known.lines;
    if (known !== undefined) this.drop(sourceId);
    const entry: SourceEntry = { doc, lines: this.open(sourceId, doc).then((l) => (entry.resolved = l)) };
    entry.lines.catch(() => {
      if (this.sources.get(sourceId) === entry) this.sources.delete(sourceId); // 다음 요청이 다시 연다
    });
    this.sources.set(sourceId, entry);
    return entry.lines;
  }

  /** 시험용: 이미 만든 선반(만드는 중이거나 없으면 undefined) */
  peek(sourceId: SourceId): SourceLines | undefined {
    return this.sources.get(sourceId)?.resolved;
  }

  drop(sourceId: SourceId): void {
    this.sources.delete(sourceId);
    for (const [key, e] of this.pages) if (e.source === sourceId) this.release(key, e);
  }

  clear(): void {
    this.sources.clear();
    this.pages.clear();
    this.total = 0;
  }

  private async open(sourceId: SourceId, doc: OpenedDocument): Promise<SourceLines> {
    const pdf = await reopenForRewrite(doc);
    const reader = createFontReader(pdf.context, this.loadCMap);
    const builder = createGlyphSetBuilder(pdf, reader);
    const leaves = pdf.getPages().map((p) => p.node);
    const uses = new Map<PDFDict, number>(); // 같은 쪽 객체가 쪽 트리의 몇 자리에 나오는가(build-pages.ts ownLeaf 의 경우)
    for (const leaf of leaves) uses.set(leaf, (uses.get(leaf) ?? 0) + 1);
    const read = (res: PDFDict | undefined) => resourceView(pdf.context, res, reader);
    const me = (): boolean => this.sources.get(sourceId)?.doc === doc;
    const leafAt = (index: number): PDFDict | undefined => (Number.isInteger(index) ? leaves[index] : undefined);
    return {
      sourceId,
      builder,
      doc: pdf,
      duplicate: (index) => {
        const leaf = leafAt(index);
        if (leaf === undefined) throw new RangeError(`쪽 번호가 범위 밖: ${index}`);
        return duplicateLeaf(pdf, leaf, uses.get(leaf) ?? 0);
      },
      page: (index) => {
        const leaf = leafAt(index);
        if (leaf === undefined) return Promise.reject(new RangeError(`쪽 번호가 범위 밖: ${index}`));
        // 열쇠는 원본 번호·쪽 번호뿐이다(선반 세대가 없다). 같은 번호의 옛 선반과 새 선반이 동시에 읽으면 진행 중인 읽기를 나눠 가질 수 있지만,
        // 세션은 요청을 차례로 돌리고 한 요청 안에서 읽기를 끝까지 기다리므로 일어나지 않는다(그 전제가 바뀌면 열쇠에 세대를 넣는다). me() 는
        // 놓은 뒤 끝난 읽기를 들지 않게 하는 겹 방어다
        const key = JSON.stringify([sourceId, index]);
        const hit = this.pages.get(key);
        if (hit !== undefined && me()) {
          this.pages.delete(key);
          this.pages.set(key, hit);
          return Promise.resolve(hit.view);
        }
        let p = this.reading.get(key);
        if (p === undefined) {
          p = readView(pdf, leaf, read, builder.set, (uses.get(leaf) ?? 0) > 1).finally(() => this.reading.delete(key));
          this.reading.set(key, p);
          void p.then((view) => {
            if (me()) this.keep(key, { source: sourceId, view, weight: pageWeight(view.model) });
          }, () => undefined);
        }
        return p;
      },
    };
  }

  private release(key: string, e: PageEntry): void {
    this.pages.delete(key);
    this.total -= e.weight;
  }

  /** 최근 칸으로 넣고 수·무게를 넘는 오래된 칸을 놓는다(방금 넣은 칸은 혼자 넘어도 남긴다) */
  private keep(key: string, e: PageEntry): void {
    const old = this.pages.get(key);
    if (old !== undefined) this.release(key, old);
    this.pages.set(key, e);
    this.total += e.weight;
    for (const [k, v] of this.pages) {
      if (this.pages.size <= 1 || (this.pages.size <= this.pageLimit && this.total <= this.weightLimit)) break;
      this.release(k, v);
    }
  }
}
