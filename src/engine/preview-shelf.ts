// 쪽 미리보기(page-preview.ts)가 워커 세션에 드는 것: 원본별 정규화본(바이트·파싱본)과 길 판정, 끼워 넣은 쪽의 subset 길이 쓰는
// 바탕 껍데기. 원본을 놓을 때(drop-source)·바탕을 새로 열거나 닫을 때(clear) 함께 놓는다. 워커가 죽으면 새 세션은 비어 있다.
//  - 정규화본: 원본마다 한 칸(바이트 + 읽었으면 그 파싱본), 최근 limit 칸까지(오래된 칸부터 바이트·파싱본을 함께 놓는다 — 재검토 M-E).
//    화면이 정규화 요청(normalize)을 보내면 세션이 그 바이트의 사본을 칸에 남긴다(과제 6 검토 M5) — 첫 미리보기가 정규화를 다시 돌지 않고
//    파싱만 한다. 미리보기가 스스로 정규화한 바이트도 남긴다. pdf-lib 의 파싱본은 스트림 바이트를 입력 바이트의 조각으로 들므로
//    파싱본과 함께 든 바이트는 메모리를 거의 더 쓰지 않는다. 카탈로그에 /OCProperties·/AcroForm 이 있는 원본은 subset 표시만 두고 칸을 놓는다.
//  - 바탕 껍데기: 쪽 하나(빈 쪽)짜리 문서에 바탕 /OCProperties /D /BaseState 만 옮긴 것(page-preview.ts 머리 주석).
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { SourceId } from "../core/doc-state.ts";
import { baseStateOff } from "./build-layers.ts";
import { loadPdf } from "./load.ts";
import { openDocument } from "./open.ts";
import type { OpenedDocument } from "./open.ts";
import { normalizeDocument } from "./rewrite.ts";

/** 원본 하나의 미리보기 길(카탈로그 판정). copy 면 정규화본 파싱본을 함께 준다 — 쪽마다 위젯 판정은 page-preview.ts 가 더 한다 */
export type Normalized = { readonly path: "copy"; readonly pdf: PDFDocument } | { readonly path: "subset" };

/** 정규화본(바이트·파싱본)을 드는 원본 수(최근 쓴 것부터) */
export const NORMALIZED_LIMIT = 2;

/** 카탈로그에 기대는 그림이 있는가(덧붙임 A1 S1 의 조건) */
function catalogDependent(pdf: PDFDocument): boolean {
  return pdf.catalog.has(PDFName.of("OCProperties")) || pdf.catalog.has(PDFName.of("AcroForm"));
}

/** 바탕의 기본 층 구성이 /BaseState /OFF 인가(끼워 넣은 층을 합칠 때 /ON·/OFF 어느 쪽에 적는지만 바탕에 기댄다 — build-layers.ts 와 같은 판정) */
function baseOff(pdf: PDFDocument): boolean {
  const c = pdf.context;
  const props = c.lookup(pdf.catalog.get(PDFName.of("OCProperties")));
  const d = props instanceof PDFDict ? c.lookup(props.get(PDFName.of("D"))) : undefined;
  return baseStateOff(c, d instanceof PDFDict ? d : undefined);
}

/** 바탕 껍데기 문서를 만들어 연다. 빈 쪽 하나는 상태에 없으므로 저장 경로가 "지운 쪽"으로 버린다 */
async function makeShell(base: OpenedDocument): Promise<OpenedDocument> {
  const shell = await PDFDocument.create({ updateMetadata: false });
  shell.addPage([10, 10]);
  if (baseOff(base.pdf as PDFDocument)) {
    const c = shell.context;
    shell.catalog.set(PDFName.of("OCProperties"), c.obj({ OCGs: [], D: c.obj({ BaseState: "OFF", ON: [] }) }));
  }
  return openDocument(await shell.save({ useObjectStreams: false, addDefaultPage: false }));
}

/** 최근에 쓴 차례로 옮기고 limit 을 넘는 오래된 것을 놓는다 */
function touch<V>(map: Map<SourceId, V>, id: SourceId, value: V, limit: number): void {
  map.delete(id);
  map.set(id, value);
  while (map.size > limit) map.delete(map.keys().next().value as SourceId);
}

export interface ShelfOptions {
  limit?: number;
  /** 정규화 함수(시험이 부른 횟수를 세려고 넘긴다). 기본은 화면용 정규화본과 같은 normalizeDocument */
  normalize?: (doc: OpenedDocument) => Promise<Uint8Array>;
}

/** 원본 하나의 정규화본: 바이트와(읽었으면) 그 파싱본 — 한 칸에 묶어 함께 놓는다(재검토 M-E: 따로 두면 최대 2 + 2 개가 든다) */
interface Entry {
  readonly bytes: Uint8Array;
  readonly pdf?: PDFDocument;
}

export class NormalizedShelf {
  /** 넣은 차례 = 최근에 쓴 차례(앞이 오래됨). 최근 limit 칸까지 */
  private readonly entries = new Map<SourceId, Entry>();
  private readonly subset = new Set<SourceId>();
  private readonly shells = new Map<SourceId, Promise<OpenedDocument>>();
  private readonly limit: number;
  private readonly normalize: (doc: OpenedDocument) => Promise<Uint8Array>;

  constructor(opts: ShelfOptions = {}) {
    this.limit = opts.limit ?? NORMALIZED_LIMIT;
    this.normalize = opts.normalize ?? ((doc) => normalizeDocument(doc));
  }

  /** 원본의 미리보기 길. 처음이면 정규화본(남긴 바이트가 있으면 그것)을 읽어 판정한다 */
  async get(id: SourceId, doc: OpenedDocument): Promise<Normalized> {
    if (this.subset.has(id)) return { path: "subset" };
    const known = this.entries.get(id);
    if (known?.pdf !== undefined) {
      touch(this.entries, id, known, this.limit);
      return { path: "copy", pdf: known.pdf };
    }
    const bytes = known?.bytes ?? (await this.normalize(doc));
    const pdf = await loadPdf(bytes, undefined);
    if (this.subset.has(id)) return { path: "subset" }; // 기다리는 동안 다른 미리보기가 판정했다
    if (catalogDependent(pdf)) {
      this.subset.add(id);
      this.entries.delete(id);
      return { path: "subset" };
    }
    touch(this.entries, id, { bytes, pdf }, this.limit);
    return { path: "copy", pdf };
  }

  /** 정규화본을 새로 읽는다(남기지 않는다 — 시험의 대조용) */
  async parse(doc: OpenedDocument): Promise<PDFDocument> {
    return loadPdf(await this.normalize(doc), undefined);
  }

  /** 정규화 요청의 결과(사본 — 화면으로 transfer 한 것과 버퍼를 나누지 않는다)를 남긴다. subset 표시가 있거나 이미 든 칸이면 최근으로만 옮긴다 */
  keep(id: SourceId, bytes: Uint8Array): void {
    if (this.subset.has(id)) return;
    touch(this.entries, id, this.entries.get(id) ?? { bytes }, this.limit);
  }

  /** 바탕 base 의 껍데기(바탕마다 한 번 만든다) */
  shell(id: SourceId, base: OpenedDocument): Promise<OpenedDocument> {
    let known = this.shells.get(id);
    if (known === undefined) {
      known = makeShell(base);
      known.catch(() => this.shells.delete(id));
      this.shells.set(id, known);
    }
    return known;
  }

  drop(id: SourceId): void {
    this.entries.delete(id);
    this.subset.delete(id);
    this.shells.delete(id);
  }

  clear(): void {
    this.entries.clear();
    this.subset.clear();
    this.shells.clear();
  }

  /** 지금 든 파싱본의 원본 번호(오래된 것부터) — 시험·잼용 */
  held(): SourceId[] {
    return [...this.entries].filter(([, e]) => e.pdf !== undefined).map(([id]) => id);
  }

  /** 지금 든 칸(정규화본 바이트)의 원본 번호(오래된 것부터) — 시험·잼용 */
  heldBytes(): SourceId[] {
    return [...this.entries.keys()];
  }
}
