// 화면이 그릴 쪽 목록(2단계 스펙 4.2): 편집 상태의 순서대로, 각 쪽을 어느 원본의 몇 쪽에서 어떤 회전으로 그리고 어떤
// 크기로 놓을지. 각 쪽은 자기 원본에서 "원본 회전 + 더한 회전"으로 그린다(설계 결정 6) — 원본 쪽은 원본의 box·userUnit
// 그대로, 빈 쪽은 [0, 0, 폭, 높이]·userUnit 1. DOM·PDF.js 에 기대지 않는 순수 함수다.
// 3단계(과제 9): 쪽마다 내용 판(content — 개체 목록에서 정해지는 값, content-key.ts)을 단다. 개체가 있는 쪽은 엔진이 만든 한 쪽짜리
// 미리보기 PDF 를 그리고(그 미리보기의 열쇠 previewKey), 글자층·찾기도 그 미리보기의 글(previewTextKey)을 쓴다.
// 과제 9 수정 1회차(검토 C1): 미리보기 PDF 에는 만들 때의 쪽 회전(/Rotate)이 박힌다(덧붙임 A6). 그래서 미리보기 열쇠는 쪽 + 그 쪽의
// 더한 회전 + 내용 판이다 — 개체 있는 쪽을 돌리면 열쇠가 바뀌어 새 방향의 미리보기를 만든다(옛 방향 미리보기를 새 칸에 늘려 그리지 않는다).
// 미리보기 결과를 정하는 나머지(previewState = subsetState(state, [쪽]) 가 읽는 것)는 열쇠에 없어도 쪽 번호 하나에 대해 바뀌지 않는다:
//   - 쪽의 원본·원본 쪽 번호(insertSource 가 만들 때 정하고 바꾸는 조작이 없다)·빈 쪽 크기(insertBlank 가 정한다)
//   - 바탕(base)과 원본 정보(SourceInfo — 원본 번호마다 한 번 정해진다). 문서를 새로 열면 저장소째 비운다(usePreviewStore)
//   - 개체: 내용 판이 개체 객체마다의 번호라 속성이 바뀌면 판이 바뀐다
//   - 자산 바이트: 그림 자산 번호 img-n 은 세션 안에서 다시 쓰지 않고(계획 결정 23), 글꼴은 FontKey 마다 같은 파일(결정 14)
// 다른 쪽(순서·지운 쪽)은 한 쪽짜리 상태에 들어가지 않는다.
import { contentKey, redactPartOf } from "./content-key.ts";
import { normalizeRotation, type PageGeometry, type Rotation } from "./coords.ts";
import type { DocState, PageId, SourceId } from "./doc-state.ts";
import { FALLBACK_GEOMETRY, sameGeometry } from "./page-layout.ts";

export interface ViewPage {
  readonly id: PageId;
  readonly kind: "source" | "blank";
  /** 빈 쪽은 null */
  readonly source: SourceId | null;
  /** 원본 쪽 번호(0부터). 빈 쪽은 -1 */
  readonly sourceIndex: number;
  /** getViewport 에 넘길 절대 회전: (원본 회전 + 더한 회전) mod 360. 빈 쪽은 더한 회전 */
  readonly drawRotation: Rotation;
  /** 그 쪽의 더한 회전(PageState.rotation) — 미리보기 열쇠에 들어간다(3단계 과제 9 수정 1회차) */
  readonly rotation: Rotation;
  /** 화면에 놓을 크기: box·userUnit 은 원본 것, rotation 은 drawRotation */
  readonly geometry: PageGeometry;
  /** 그 쪽의 내용 판(contentKey). 개체가 없으면 "" */
  readonly content: string;
}

/**
 * 편집 순서의 쪽 목록. geometryOf 는 원본 쪽의 크기(원본 쪽 번호 순서의 LoadedSource.pages)이고, 모르면 undefined —
 * 그 쪽은 FALLBACK_GEOMETRY(A4) 자리에 더한 회전으로 놓는다. order 에 있는데 pages 에 없는 쪽은 건너뛴다.
 */
export function viewPages(state: DocState, geometryOf: (source: SourceId, index: number) => PageGeometry | undefined): ViewPage[] {
  const out: ViewPage[] = [];
  for (const id of state.order) {
    const page = state.pages[id];
    if (page === undefined) continue;
    if (page.kind === "blank") {
      const geometry: PageGeometry = { box: [0, 0, page.width, page.height], userUnit: 1, rotation: page.rotation };
      out.push({ id, kind: "blank", source: null, sourceIndex: -1, drawRotation: page.rotation, rotation: page.rotation, geometry, content: contentKey(state, id) });
      continue;
    }
    const g = geometryOf(page.source, page.sourceIndex) ?? FALLBACK_GEOMETRY;
    const drawRotation = normalizeRotation(g.rotation + page.rotation);
    const geometry: PageGeometry = { box: g.box, userUnit: g.userUnit, rotation: drawRotation };
    out.push({ id, kind: "source", source: page.source, sourceIndex: page.sourceIndex, drawRotation, rotation: page.rotation, geometry, content: contentKey(state, id) });
  }
  return out;
}

/** 이 쪽의 보이는 크기(pt, userUnit 과 회전 반영) — 빈 쪽을 같은 크기로 만들 때 쓴다 */
export function visibleSizePt(page: ViewPage): { width: number; height: number } {
  const { box, userUnit, rotation } = page.geometry;
  const w = (box[2] - box[0]) * userUnit;
  const h = (box[3] - box[1]) * userUnit;
  return rotation === 90 || rotation === 270 ? { width: h, height: w } : { width: w, height: h };
}

/**
 * 원본 쪽의 글자 캐시 키: 원본 + 원본 쪽 번호(회전 없음 — 글자열은 회전으로 달라지지 않는다, 설계 결정 5).
 * 글자 캐시(viewer/page-text-cache.ts)와 textKey 가 이 규칙 하나를 함께 쓴다. 쪽 번호는 숫자뿐이라 마지막 ":" 뒤가 쪽 번호다
 */
export function sourceTextKey(source: SourceId, index: number): string {
  return `${source}:${index}`;
}

/**
 * 미리보기 저장소(viewer/preview-store.ts)의 열쇠: 쪽 + 더한 회전 + 내용 판(`쪽#회전#판`). 회전은 숫자, 내용 판은 [0-9a-z._] 라
 * "#" 와 겹치지 않는다 — 쪽 번호에 "#" 가 있어도 뒤에서 두 번째 "#" 까지가 쪽이다(previewKeyParts)
 */
export function previewKey(page: PageId, rotation: Rotation, content: string): string {
  return `${page}#${rotation}#${content}`;
}

/** previewKey 를 되읽는다. 그 꼴이 아니면 null */
export function previewKeyParts(key: string): { page: PageId; rotation: Rotation; content: string } | null {
  const last = key.lastIndexOf("#");
  const mid = last <= 0 ? -1 : key.lastIndexOf("#", last - 1);
  if (mid <= 0) return null;
  const rotation = Number(key.slice(mid + 1, last));
  if (rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) return null;
  return { page: key.slice(0, mid), rotation, content: key.slice(last + 1) };
}

/** 미리보기 글자 열쇠의 머리. 글자 캐시(page-text-cache.ts)는 이것으로 시작하는 열쇠를 미리보기 문서로 찾는다 */
const PREVIEW_TEXT_PREFIX = "preview:";

/** 미리보기 PDF 의 글자 캐시 키(`preview:` + previewKey) */
export function previewTextKey(page: PageId, rotation: Rotation, content: string): string {
  return PREVIEW_TEXT_PREFIX + previewKey(page, rotation, content);
}

/** 글자 캐시 키가 미리보기 글자 열쇠인가 */
export function isPreviewTextKey(key: string): boolean {
  return key.startsWith(PREVIEW_TEXT_PREFIX);
}

/** 미리보기 글자 열쇠 → 미리보기 열쇠. 미리보기 글자 열쇠가 아니면 null */
export function previewKeyOfText(key: string): string | null {
  return isPreviewTextKey(key) ? key.slice(PREVIEW_TEXT_PREFIX.length) : null;
}

/**
 * 두 그릴 쪽이 같은 그림인가(값 비교 — useViewPages 가 앞 객체를 다시 쓸지 정한다). 내용 판·더한 회전도 본다: 빠지면 내용만 바뀐
 * 쪽이 옛 객체로 남아 미리보기를 요청하지 않는다
 */
export function sameViewPage(a: ViewPage, b: ViewPage): boolean {
  return (
    a.kind === b.kind &&
    a.source === b.source &&
    a.sourceIndex === b.sourceIndex &&
    a.drawRotation === b.drawRotation &&
    a.rotation === b.rotation &&
    a.content === b.content &&
    sameGeometry(a.geometry, b.geometry)
  );
}

/**
 * 가린 쪽인가(5단계 B1 과제 10 — 약속 ⑩·D24): 그 쪽에 적용된 가리기 영역이 있다(판에 가리기 구간). 그런 쪽은 원본 그림·원본 글자층·원본 글
 * 찾기로 돌아가지 않는다 — 판이 ""가 아니라 글자 열쇠(textKey)도 늘 그 판의 미리보기 글이다
 */
export function redactedView(page: Pick<ViewPage, "content">): boolean {
  return redactPartOf(page.content) !== "";
}

/** 쪽 글자 캐시의 키: 개체가 있으면 미리보기 글자 열쇠, 아니면 sourceTextKey. 개체 없는 빈 쪽은 null */
export function textKey(page: ViewPage): string | null {
  if (page.content !== "") return previewTextKey(page.id, page.rotation, page.content);
  return page.source === null ? null : sourceTextKey(page.source, page.sourceIndex);
}
