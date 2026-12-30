// 선반 문서의 쪽 하나를 그림 목록·계획이 쓸 꼴로 읽는다(5단계 A 과제 2·3 — 계획 D9, 개정 1 D2′). 쪽 잎·자원(상속 포함)·내용(이은 바이트)은 늘
// 선반의 읽기 전용 문서(lines.doc)에서 — 글 모형(PageModel)에 기대지 않으므로 글꼴이 깨진 쪽도 그림은 고를 수 있다.
// 줄 요청(line-requests.ts)도 그림 편집 계획에 쓰므로 그 파일을 import 하지 않는다(값 순환을 피한다).
// unreadable = 쪽 자원·내용을 읽지 못함, 내용 문법이 깨짐(ContentSyntaxError), q 중첩이 너무 깊음(ClipDepthError).
import type { PDFDict } from "@cantoo/pdf-lib";
import type { ImageDrawList } from "../core/image-draw-info.ts";
import { pageResources } from "./build-resource-graph.ts";
import { ContentSyntaxError } from "./content-tokens.ts";
import { ClipDepthError } from "./image-draw-clip.ts";
import type { ImagePageSource } from "./image-edit-plan.ts";
import { listImageDraws } from "./image-draws.ts";
import type { SourceLines } from "./line-shelf.ts";
import { readPageContent } from "./page-content.ts";

const UNREADABLE: ImageDrawList = { draws: [], block: "unreadable" };

/** 선반 문서의 쪽 index: 문맥·내용·자원. 자원 사슬이나 내용을 읽지 못하면 null */
export function readImagePage(lines: SourceLines, index: number): ImagePageSource | null {
  const ctx = lines.doc.context;
  const leaf = lines.doc.getPage(index).node;
  let resources: PDFDict | undefined;
  try {
    resources = pageResources(ctx, leaf);
  } catch {
    return null; // 물려받는 사슬이 너무 길거나 /Parent 가 사전이 아니다(line-shelf.ts readView 와 같다)
  }
  const content = readPageContent(ctx, leaf);
  return content === null ? null : { ctx, content: content.bytes, resources };
}

/** 읽은 쪽의 그림 목록(문법 오류·q 중첩 초과는 unreadable, 상한 초과는 too-many) */
export function listOnPage(page: ImagePageSource): ImageDrawList {
  try {
    const draws = listImageDraws(page.ctx, page.content, page.resources);
    return draws === "too-many" ? { draws: [], block: "too-many" } : { draws };
  } catch (e) {
    if (e instanceof ContentSyntaxError || e instanceof ClipDepthError) return UNREADABLE;
    throw e;
  }
}

/** 선반 문서의 쪽 index 의 그림 목록(쪽 까닭 duplicate-page 는 부르는 쪽이 먼저 본다) */
export function pageImageDraws(lines: SourceLines, index: number): ImageDrawList {
  const page = readImagePage(lines, index);
  return page === null ? UNREADABLE : listOnPage(page);
}
