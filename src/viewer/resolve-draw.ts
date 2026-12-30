// 쪽 하나를 어디서 그릴지 고르는 순수 함수(3단계 과제 9 — useDrawSources 가 그때그때 부른다). 과제 9 수정 1회차(검토 C1)에서 훅 밖으로
// 꺼냈다: 미리보기 PDF 에는 만들 때의 쪽 회전이 박혀 있으므로(덧붙임 A6) 지금 회전이 아닌 미리보기는 고르지 않는다.
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Rotation } from "../core/coords.ts";
import type { PageId, SourceId } from "../core/doc-state.ts";
import { previewKey, previewKeyParts, type ViewPage } from "../core/view-pages.ts";
import type { PreviewStore } from "./preview-store.ts";
import { redactSafe } from "./redact-view.ts";
import type { DrawSource } from "./render-slots.ts";

/**
 * content 는 그릴 판(지금 판, 끄는 동안은 중간 판 — 설계 결정 21). 개체 없는 판("")은 원래 쪽(원본 정규화본, 빈 쪽은 null).
 * 개체 있는 판은
 *  ① 그 판·그 쪽의 지금 더한 회전의 미리보기가 준비됐으면 그것(쪽 0)
 *  ② 아니면 같은 회전의 마지막으로 준비된 미리보기(직전 판 — 새 판이 올 때까지 보이던 그림을 지우지 않는다)
 *  ③ 같은 회전 미리보기가 없는데 다른 회전의 준비된 미리보기가 있으면(개체 있는 쪽을 막 돌렸다) null — 새 방향 미리보기가 올 때까지
 *     그리지 않는다(스켈레톤). 옛 방향 미리보기는 종횡비가 달라 쓸 수 없고, 원래 쪽은 개체가 빠진 그림이라 화면 ≠ 저장이 된다.
 *     단 지금 판이 실패했으면 ④ 로 내려간다(실패 안내 아래 원래 쪽)
 *  ④ 원래 쪽(처음 개체를 넣을 때는 보이던 원래 그림을 그대로 둔다 — 그림 키가 같아 다시 그리지도 않는다)
 * rotation 은 화면의 그리는 회전(drawRotation) — 미리보기 PDF 의 /Rotate 가 그것과 같다(render-page.ts viewportFor).
 * 가린 쪽(5단계 B1 과제 10 — 약속 ⑩·D24: 그 쪽 판이나 그릴 판에 가리기 구간이 있다)은 ① 과 같은 적용 영역을 담은 ② 만 쓰고(redact-view.ts
 * redactSafe), 그 밖에는 기다림·실패 모두 null — 원본 쪽(④)·가리기 없는 앞 판으로 돌아가지 않는다(화면은 스켈레톤·실패 안내).
 */
export function resolveDrawSource(
  page: ViewPage,
  content: string,
  previews: Pick<PreviewStore, "get" | "latestReady">,
  sourcePdf: (source: SourceId) => PDFDocumentProxy | null,
): DrawSource | null {
  const rotation = page.drawRotation;
  // 가린 쪽: 그릴 판이 그 쪽 판과 같은 적용 영역을 담지 않으면(판 바꿈이 원래 쪽 ""을 달라는 등) 그리지 않는다
  if (!redactSafe(page.content, content)) return null;
  if (!redactSafe(content, "")) return redactedSource(page, content, previews);
  if (content !== "") {
    const entry = previews.get(previewKey(page.id, page.rotation, content));
    if (entry?.status === "ready" && entry.pdf !== null) return { pdf: entry.pdf, pageIndex: 0, rotation, content };
    const last = previews.latestReady(page.id, page.rotation);
    if (last !== null) return { pdf: last.pdf, pageIndex: 0, rotation, content: previewKeyParts(last.key)?.content ?? "" };
    if (hadReadyPreview(previews, page.id, page.rotation, content)) return null;
  }
  if (page.source === null) return null;
  const pdf = sourcePdf(page.source);
  return pdf === null ? null : { pdf, pageIndex: page.sourceIndex, rotation, content: "" };
}

/** 가린 쪽: 지금 판의 준비된 미리보기, 아니면 같은 적용 영역을 담은 마지막 준비된 미리보기(같은 회전). 없으면 null(원본 아님) */
function redactedSource(page: ViewPage, content: string, previews: Pick<PreviewStore, "get" | "latestReady">): DrawSource | null {
  const rotation = page.drawRotation;
  const entry = previews.get(previewKey(page.id, page.rotation, content));
  if (entry?.status === "ready" && entry.pdf !== null) return { pdf: entry.pdf, pageIndex: 0, rotation, content };
  const last = previews.latestReady(page.id, page.rotation);
  const lastContent = last === null ? null : (previewKeyParts(last.key)?.content ?? null);
  return last !== null && redactSafe(content, lastContent) ? { pdf: last.pdf, pageIndex: 0, rotation, content: lastContent! } : null;
}

/**
 * 그 쪽에 준비된 미리보기(회전·판 무관)가 한 번이라도 있고 지금 판이 실패하지 않았는가. 그렇다면 그 쪽의 "보이던 모습"은 개체가 있는
 * 그림이므로, 그림이 없을 때(막 돌려 새 방향을 기다림 — resolveDrawSource 의 ③, 또는 준비된 판을 아직 칸에 그리는 중) 흰 바탕 대신
 * 스켈레톤을 보인다 — 원래 쪽이든 빈 쪽이든(과제 9 수정 2회차 m1). 처음 개체를 넣을 때(미리보기가 한 번도 없음)는 거짓 — 보이던 흰 바탕 유지.
 */
export function hadReadyPreview(previews: Pick<PreviewStore, "get" | "latestReady">, id: PageId, rotation: Rotation, content: string): boolean {
  if (content === "") return false;
  return previews.get(previewKey(id, rotation, content))?.status !== "failed" && previews.latestReady(id) !== null;
}

/**
 * 그 칸에 스켈레톤을 보이는가(PageView·ThumbnailItem). 그림이 없고 실패도 아닐 때 — 원래 쪽은 늘, 빈 쪽은 개체가 있는데 돌린 뒤 새
 * 방향 미리보기를 기다리거나 준비된 판을 그리는 중일 때만(hadReadyPreview). 그 밖의 빈 쪽은 흰 바탕이 보이던 모습이다(처음 개체를 넣을 때 포함).
 * 가린 쪽(redacted)은 그림이 없으면 늘 스켈레톤이고, 지금 판 미리보기가 실패했으면(previewFailed) 스켈레톤 대신 실패 안내다.
 */
export function drawPending(s: { drawn: boolean; failed: boolean; blank: boolean; awaitingRotation: boolean; redacted?: boolean; previewFailed?: boolean }): boolean {
  // 가린 쪽(과제 10 — ⑩): 그림이 없으면 빈 쪽이라도 스켈레톤(흰 바탕 위 덧그리기로 가린 개체가 비치지 않게), 미리보기가 실패했으면 그 자리 실패 안내
  if (s.redacted === true) return !s.drawn && !s.failed && s.previewFailed !== true;
  return !s.drawn && !s.failed && (!s.blank || s.awaitingRotation);
}
