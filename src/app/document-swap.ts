// 문서가 바뀔 때 앞 문서에 매인 것을 비운다(wire-app.ts 의 onDocumentChange — 과제 17 수정 1회차에서 시험하려고 떼어 냈다, 검토 변이 S12).
//  - 넣는 중이던 그림은 조용히 멈춘다(앞 문서에 넣지 않는다). 미리보기·중간 상태·클립보드를 비운다.
//  - 자산은 놓되 최근 서명의 그림은 남긴다(세션 동안 문서를 바꿔도 다시 넣을 수 있게 — 과제 17). 자산 번호는 세션 안에서 다시 쓰지 않아
//    새 문서의 번호와 겹치지 않는다.
//  - 줄 정보 창고를 비우고, 글 고치기 흐름의 "다 만든 글자 집합" 기억·진행 중 읽기를 잊는다(4단계 A 과제 11).
//  - 그림 목록 캐시를 비운다(5단계 A 과제 5 — 진행 중 읽기의 늦은 답도 버린다).
import type { PageId } from "../core/doc-state.ts";
import type { AssetId } from "../core/objects.ts";
import type { AssetStore } from "./asset-store.ts";

export interface DocumentSwapParts {
  readonly images: { cancel(quiet?: boolean): unknown } | null;
  readonly previews: { clear(): void };
  readonly interim: { contents(): ReadonlyMap<PageId, string>; set(page: PageId, state: null): void };
  readonly clipboard: { set(items: readonly never[]): void };
  readonly assets: Pick<AssetStore, "release">;
  readonly signatures: { assets(): ReadonlySet<AssetId> };
  readonly lineInfos: { clear(): void };
  readonly lines: { reset(): void };
  readonly imageDraws?: { clear(): void };
}

export function clearForNewDocument(p: DocumentSwapParts): void {
  p.images?.cancel(true);
  p.previews.clear();
  for (const page of [...p.interim.contents().keys()]) p.interim.set(page, null);
  p.clipboard.set([]);
  p.assets.release(p.signatures.assets());
  p.lineInfos.clear();
  p.lines.reset();
  p.imageDraws?.clear();
}
