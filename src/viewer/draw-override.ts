// 캔버스가 그릴 판 고르기와 그리기 찾기 함수(3단계 과제 12 — 설계 결정 21 의 보강, 수정 1회차에서 끌기 밖으로 넓혔다).
//  - drawOverrides: 개체가 바뀌면(끌기 중간 판, 화살표 밀기·패널 숫자·실행 취소·붙여넣기·복제·순서 — 검토 I2) 새 판의 미리보기가 올 때까지
//    캔버스는 resolveDrawSource ② 로 마지막 준비된 판(바뀐 개체가 옛 자리·옛 순서에 있는 그림)을 보이고, 덧그리기 층은 그 그림에 없는
//    개체(새 자리)를 그려 개체가 두 번 보인다(엔진 지연 1초에서 123프레임). 그동안은 원래 쪽("")을 그리고 그 쪽의 개체는 모두 덧그리기
//    층이 그리게 한다 — 원래 쪽 그림은 그리기 관리자가 밑그림으로 미리 그려 두어 바로 바뀐다(page-renderer.ts resolveBase).
//    규칙(뒤 과제가 지킬 것): 그 쪽의 개체 가운데 덧그리기 층이 못 그리는 것(글 개체 — runsOf 가 건너뛴다, 비트맵이 없는 그림 —
//    ui/sketchable.ts)이 있으면 바꾸지 않는다: 원래 쪽으로 바꾸면 그 개체가 사라진다. 그런 쪽은 새 판이 올 때까지 옛 판을 그대로
//    보이고 덧그리기 층도 바뀐 개체를 그리지 않는다(object-drag.ts sketchTargets — 옛 판이면 덧그리지 않음). 바뀐 개체는 엔진이
//    새 판을 줄 때까지 옛 자리에 머문다(두 번 보이지도 사라지지도 않는다 — 늦을 뿐).
//    새 판이 실패했으면 바꾸지 않는다(실패 안내를 보인다). 옛 판이 없으면(처음 넣기) 캔버스는 이미 원래 쪽이라 바꿀 것이 없다.
//    쪽을 돌려 새 방향 판을 기다리는 동안(resolveDrawSource ③ — 그리지 않고 스켈레톤)도 덧그릴 수 있으면 원래 쪽으로 바꾼다(과제 13).
//    미리보기 요청·지킬 열쇠는 이 결과가 아니라 중간 판·지금 판 그대로를 쓴다(usePreviewWiring) — 준비되면 그 판으로 넘어간다.
//  - createDrawResolvers: 문서 영역은 위 판으로, 썸네일은 판 바꿈 없이 지금 판으로 찾는다 — 썸네일이 끄는 동안 "옮기는 개체가 빠진
//    그림"을 보이지 않고 마지막 확정 그림을 유지한다. resolveBase 는 위의 원래 쪽 밑그림(바로 바꿀 수 있게 미리 그려 둘 것).
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PageId, SourceId } from "../core/doc-state.ts";
import { previewKey, type ViewPage } from "../core/view-pages.ts";
import type { PreviewStore } from "./preview-store.ts";
import { redactSafe } from "./redact-view.ts";
import type { DrawSource } from "./render-slots.ts";
import { resolveDrawSource } from "./resolve-draw.ts";

function sameEntries(a: ReadonlyMap<PageId, string>, b: ReadonlyMap<PageId, string>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
}

/**
 * 그 판의 미리보기를 기다리는 동안 캔버스가 옛 판(같은 방향의 latestReady)을 보이거나, 쪽을 돌려 새 방향 판을 기다리느라 그리지 않는가
 * (resolveDrawSource ③ — 다른 방향의 준비된 판만 있다). 준비·실패면 아니다. 둘 다 원래 쪽 + 덧그리기가 맞는 모습이다(과제 13 브라우저 확인:
 * 개체를 넣었다 지운 쪽을 돌리고 다시 넣으면 ③ 때문에 넣은 개체가 엔진이 끝날 때까지 보이지 않았다)
 */
function showsStale(page: ViewPage, content: string, previews: Pick<PreviewStore, "get" | "latestReady">): boolean {
  // 가린 쪽(5단계 B1 과제 10 — ⑩)은 원래 쪽으로 바꾸지 않는다: 원래 쪽이 가린 내용을 비춘다. pageSketchable 도 거짓이지만 여기서 따로 지킨다
  if (content === "" || !redactSafe(content, "") || !redactSafe(page.content, "")) return false;
  const status = previews.get(previewKey(page.id, page.rotation, content))?.status;
  return status !== "ready" && status !== "failed" && previews.latestReady(page.id) !== null;
}

/**
 * 쪽마다 캔버스가 그릴 판(지금 판과 다른 쪽만 담는다). interim 은 끄는 중의 중간 판(interim.contents()), sketchable(page) 는 그 쪽의
 * 개체(중간 상태가 있으면 그것)를 덧그리기 층이 모두 그릴 수 있는가. prev 와 내용이 같으면 prev 를 그대로 돌려준다
 */
export function drawOverrides(
  interim: ReadonlyMap<PageId, string>,
  pages: ReadonlyMap<PageId, ViewPage>,
  previews: Pick<PreviewStore, "get" | "latestReady">,
  sketchable: (page: PageId) => boolean,
  prev?: ReadonlyMap<PageId, string>,
): ReadonlyMap<PageId, string> {
  const out = new Map<PageId, string>();
  for (const [id, content] of interim) {
    const page = pages.get(id);
    out.set(id, page !== undefined && showsStale(page, content, previews) && sketchable(id) ? "" : content);
  }
  for (const [id, page] of pages) {
    if (!interim.has(id) && showsStale(page, page.content, previews) && sketchable(id)) out.set(id, "");
  }
  return prev !== undefined && sameEntries(out, prev) ? prev : out;
}

export interface DrawResolvers {
  /** 문서 영역: 판 바꿈(override)을 따른다 */
  resolve(id: PageId): DrawSource | null;
  /** 썸네일: 지금 판(확정된 상태)만 */
  resolveConfirmed(id: PageId): DrawSource | null;
  /** 문서 영역의 밑그림: 개체 있는(있던) 쪽의 원래 쪽 그림(덧그리기가 그 쪽 개체를 모두 그릴 수 있을 때만 — 아니면 null) */
  resolveBase(id: PageId): DrawSource | null;
}

export interface DrawLatest {
  readonly pages: ReadonlyMap<PageId, ViewPage>;
  readonly override: ReadonlyMap<PageId, string>;
  readonly sketchable: (page: PageId) => boolean;
}

/** latest 는 그때그때의 쪽 목록·판 바꿈·덧그릴 수 있음(useDrawSources 가 레이아웃 단계에서 맞춰 둔다) */
export function createDrawResolvers(
  latest: () => DrawLatest,
  previews: Pick<PreviewStore, "get" | "latestReady">,
  sourcePdf: (source: SourceId) => PDFDocumentProxy | null,
): DrawResolvers {
  const find = (id: PageId, withOverride: boolean): DrawSource | null => {
    const { pages, override } = latest();
    const page = pages.get(id);
    if (page === undefined) return null;
    const content = withOverride ? (override.get(id) ?? page.content) : page.content;
    return resolveDrawSource(page, content, previews, sourcePdf);
  };
  // 개체가 있거나, 막 모두 지워 캔버스가 아직 옛 판일 수 있는 쪽(이 회전의 준비된 미리보기가 있다)
  const resolveBase = (id: PageId): DrawSource | null => {
    const { pages, sketchable } = latest();
    const page = pages.get(id);
    if (page === undefined || !sketchable(id)) return null;
    const hadObjects = page.content !== "" || previews.latestReady(id, page.rotation) !== null;
    return hadObjects ? resolveDrawSource(page, "", previews, sourcePdf) : null;
  };
  return { resolve: (id) => find(id, true), resolveConfirmed: (id) => find(id, false), resolveBase };
}
