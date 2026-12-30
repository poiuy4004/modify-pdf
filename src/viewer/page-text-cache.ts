// 쪽 글자 캐시(찾기용, 열린 문서 하나에 하나). getTextContent() 를 기본 옵션으로 불러 str·hasEOL 만 남긴다 — 글자층
// (text-layer.ts 의 TextLayer, streamTextContent 기본 옵션)과 항목 번호가 같아야 강조가 맞는 글자에 걸린다.
// 설치본 pdfjs-dist 6.5.438 으로 확인: getTextContent({ includeMarkedContent = false, disableNormalization = false }).
// 표시 내용 묶음(str 이 없는 항목)은 includeMarkedContent 를 켤 때만 오지만, 와도 글자층처럼 번호에서 뺀다.
//  - 키는 원본 + 원본 쪽 번호(2단계 설계 결정 5): 순서를 바꾸거나 돌려도 글자열은 같아 다시 읽지 않는다. 원본의 PDF.js
//    문서는 resolve 로 그때그때 찾는다(끼워 넣은 원본도 같은 캐시).
//  - 같은 쪽을 동시에 물으면 한 번만 읽는다. 실패는 담지 않는다(다시 시도하면 다시 읽는다).
//  - 상한: 담은 글자 수 합(원본을 합쳐 하나로 센다)이 maxChars 를 넘으면 오래 안 쓴 쪽부터 버린다(필요하면 다시 읽는다).
//  - dropSource(): 원본을 놓을 때 그 원본의 항목을 지운다. clear(): 문서를 닫을 때. 그 전에 시작한 읽기의 결과는 담지 않는다.
//  - 3단계(과제 9): 원본 자리에 미리보기 글자 열쇠(view-pages.ts previewTextKey — isPreviewTextKey 로 가린다)도 받는다. resolve 가 그 열쇠의
//    준비된 미리보기 문서(없으면 null)를 주고, 그 문서의 첫 쪽(index 0)을 읽는다. 캐시 키는 열쇠 그대로(textKey 와 같다) — 열쇠가
//    내용 판을 품어 같은 열쇠의 글은 바뀌지 않는다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { SourceId } from "../core/doc-state.ts";
import type { TextItem } from "../core/find.ts";
import { isPreviewTextKey, sourceTextKey } from "../core/view-pages.ts";


/**
 * 담아 둘 글자 수 합의 상한. 실측(과제 13 보고서, Chromium 힙 증가량): rfc9110(194쪽, 약 46만 자)을 다 읽고 접은 뒤
 * 약 13MB — PDF.js 쪽 객체 몫을 빼면 글자 캐시와 접은 본문(대응표)이 글자당 대략 10~15바이트다. 8백만 자면 100MB 안팎이라
 * 글자 많은 3,000쪽 문서(쪽당 2~3천 자)까지 대부분 담고, 넘으면 오래 안 쓴 쪽을 버리고 다시 읽는다.
 */
export const MAX_CACHE_CHARS = 8_000_000;

export interface PageTextCache {
  /** 원본 source 의 index 쪽(0부터). source 가 미리보기 글자 열쇠면 그 미리보기의 index 쪽(0). 원본·미리보기를 찾지 못하거나(놓임·준비 전) 문서가 닫혔거나 읽기에 실패하면 거절 */
  get(source: SourceId, index: number): Promise<TextItem[]>;
  /** 그 원본의 항목을 지운다(원본을 놓을 때). 그 전에 시작한 그 원본의 읽기 결과는 담지 않는다 */
  dropSource(source: SourceId): void;
  clear(): void;
  /** 담은 쪽 수와 글자 수(실측·시험용) */
  stats(): { pages: number; chars: number };
}

interface Entry {
  source: SourceId;
  items: TextItem[];
  chars: number;
}

/** 캐시 키: 화면의 쪽 목록과 같은 규칙(view-pages.ts 의 textKey — 원본 + 원본 쪽 번호, 미리보기는 열쇠 그대로) */
const keyOf = (source: SourceId, index: number) => (isPreviewTextKey(source) ? source : sourceTextKey(source, index));

function toItems(raw: readonly object[]): TextItem[] {
  const out: TextItem[] = [];
  for (const it of raw) if ("str" in it && typeof it.str === "string") out.push({ str: it.str, hasEOL: "hasEOL" in it && it.hasEOL === true });
  return out;
}

/** 글자 수 합으로 상한을 두는 LRU. Map 의 넣은 순서 = 오래 안 쓴 순서(쓸 때 뒤로 옮긴다) */
function createLru(maxChars: number) {
  const entries = new Map<string, Entry>();
  let chars = 0;
  return {
    get(key: string): TextItem[] | undefined {
      const hit = entries.get(key);
      if (hit === undefined) return undefined;
      entries.delete(key);
      entries.set(key, hit);
      return hit.items;
    },
    put(key: string, source: SourceId, items: TextItem[]): void {
      const size = items.reduce((n, it) => n + it.str.length, 0);
      entries.set(key, { source, items, chars: size });
      chars += size;
      for (const [k, e] of entries) {
        if (chars <= maxChars || k === key) break;
        entries.delete(k);
        chars -= e.chars;
      }
    },
    dropSource(source: SourceId): void {
      for (const [k, e] of entries) {
        if (e.source !== source) continue;
        entries.delete(k);
        chars -= e.chars;
      }
    },
    clear(): void {
      entries.clear();
      chars = 0;
    },
    stats: () => ({ pages: entries.size, chars }),
  };
}

export function createPageTextCache(resolve: (source: SourceId) => PDFDocumentProxy | null, options: { maxChars?: number } = {}): PageTextCache {
  const lru = createLru(options.maxChars ?? MAX_CACHE_CHARS);
  const pending = new Map<string, { source: SourceId; promise: Promise<TextItem[]> }>();
  // 판 번호: clear 는 전체를, dropSource 는 그 원본을 올린다. 읽기를 시작할 때의 판과 같을 때만 담는다
  let generation = 0;
  const sourceGen = new Map<SourceId, number>();
  const genOf = (source: SourceId) => `${generation}/${sourceGen.get(source) ?? 0}`;

  const read = async (source: SourceId, index: number, gen: string): Promise<TextItem[]> => {
    const pdf = resolve(source);
    if (pdf === null) throw new Error("원본을 찾지 못했다(놓였다)");
    // 닫힌 문서의 getPage 는 거절이 아니라 동기 예외를 던진다(render-page.ts 의 isDocumentClosed 와 같은 판정)
    if (pdf.loadingTask.destroyed) throw new Error("문서가 닫혔다");
    const content = await (await pdf.getPage(index + 1)).getTextContent();
    const items = toItems(content.items);
    if (gen === genOf(source)) lru.put(keyOf(source, index), source, items);
    return items;
  };

  return {
    get(source, index) {
      const key = keyOf(source, index);
      const hit = lru.get(key);
      if (hit !== undefined) return Promise.resolve(hit);
      const inFlight = pending.get(key);
      if (inFlight !== undefined) return inFlight.promise;
      const promise = read(source, index, genOf(source)).finally(() => {
        if (pending.get(key)?.promise === promise) pending.delete(key);
      });
      pending.set(key, { source, promise });
      return promise;
    },
    dropSource(source) {
      sourceGen.set(source, (sourceGen.get(source) ?? 0) + 1);
      lru.dropSource(source);
      for (const [key, p] of pending) if (p.source === source) pending.delete(key);
    },
    clear() {
      generation += 1;
      lru.clear();
      pending.clear();
    },
    stats: lru.stats,
  };
}
