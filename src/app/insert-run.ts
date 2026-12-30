// 끼워 넣는 파일 하나가 쥔 자원(과제 12): PDF.js 가 원본으로 연 문서, 엔진에 올린 원본(addSource), 재열기용으로 쥔 File(holdSource).
// 어느 갈래(성공·실패·취소·문서가 바뀜)로 끝나도 각 자원은 정확히 한 번 놓인다 — 놓은 것은 null 로 지워 두 번 놓지 않는다.
// 성공하면 엔진 원본과 정규화본은 열린 문서(sources)로 넘어가고(handOver), 그 뒤의 놓기는 원본 놓기 감시자(source-release.ts)와
// 문서 닫기(open-flow.ts 의 release) 몫이다. 정규화본 PDF.js 문서는 openEditableSource 가 돌려준 뒤 부르는 쪽이 따로 다룬다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { SourceId } from "../core/doc-state.ts";
import type { OpenResult } from "../engine/protocol.ts";
import type { InsertDeps } from "./insert-flow.ts";

const ignore = () => {};

/** 엔진에 올린 원본 하나(addSource) — 보내는 순간부터 쥘 수 있음으로 적고, 한 번만 놓는다 */
export class EngineSlot {
  private readonly engine: InsertDeps["engine"];
  /** 엔진에 보낸(또는 보내는 중인) 원본 번호. 엔진이 거절했거나 놓았거나 문서로 넘겼으면 null */
  private id: SourceId | null = null;

  constructor(engine: InsertDeps["engine"]) {
    this.engine = engine;
  }

  /**
   * 엔진에 올린다. 보내는 순간부터 "엔진이 쥘 수 있음"으로 적는다 — 그 사이 취소되면 dropSource 를 보내고, 엔진 요청은 차례대로
   * 처리되므로 늦게 끝난 addSource 뒤에 놓인다. 엔진이 거절하면 쥔 것이 없다(놓지 않는다)
   */
  async add(sourceId: SourceId, bytes: ArrayBuffer, password: string | null, onAdded: () => void): Promise<OpenResult> {
    this.id = sourceId;
    try {
      const result = await this.engine.addSource(sourceId, bytes, password ?? undefined);
      onAdded();
      return result;
    } catch (e) {
      if (this.id === sourceId) this.id = null;
      throw e;
    }
  }

  drop(): void {
    const id = this.id;
    this.id = null;
    if (id === null) return;
    try {
      void this.engine.dropSource(id).catch(ignore);
    } catch {
      // 보내지 못해도 화면 쪽 정리는 이어 간다(엔진은 build 의 needs 에 없는 원본을 쓰지 않는다)
    }
  }

  /** 열린 문서로 넘겼다: 놓지 않는다 */
  handOver(): void {
    this.id = null;
  }
}

export class FileRun {
  private readonly deps: InsertDeps;
  /** 엔진에 올린 원본(add·drop — insert-file.ts 가 부른다) */
  readonly engine: EngineSlot;
  private original: PDFDocumentProxy | null = null;
  private unhold: (() => void) | null = null;

  constructor(deps: InsertDeps) {
    this.deps = deps;
    this.engine = new EngineSlot(deps.engine);
  }

  setOriginal(pdf: PDFDocumentProxy): void {
    this.original = pdf;
  }

  /** 재열기(엔진 워커 재시작)가 이 원본을 다시 읽을 수 있게 File 을 쥔다(OpenFlow.holdSource) */
  hold(sourceId: SourceId, file: Blob): void {
    this.unhold = this.deps.holdSource(sourceId, file);
  }

  closeOriginal(): void {
    const pdf = this.original;
    this.original = null;
    if (pdf !== null) void this.deps.viewer.close(pdf).catch(ignore);
  }

  releaseHold(): void {
    const unhold = this.unhold;
    this.unhold = null;
    unhold?.();
  }

  /** 실패·취소·문서가 바뀜: 쥔 것을 모두 놓는다(여러 번 불러도 된다) */
  releaseAll(): void {
    this.closeOriginal();
    this.engine.drop();
    this.releaseHold();
  }

  /** 성공: 엔진 원본은 열린 문서가 쥔다(놓지 않는다). File 은 sources 가 쥐므로 따로 쥔 것을 놓는다 */
  handOver(): void {
    this.closeOriginal();
    this.engine.handOver();
    this.releaseHold();
  }
}
