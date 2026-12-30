// 첫 화면 번들 쪽의 문단 자리(5단계 D — FormSlot 꼴, D38). 문단 화면 덩어리(paragraph-ui.ts)를 정적으로 가져오지 않고, 받은 뒤에만(paragraphUiLoaded)
// 그 층(표시·입력 칸)을 그린다. 문단 편집은 덩어리를 받은 뒤에만 생기므로 받기 전에는 그릴 것이 없다 — 이 자리에 로딩 표시는 없다(기다림은 단추가 보인다).
// 세션 구독은 조각의 ParagraphLayer 가 한다(첫 화면 바이트 — 과제 13 검토 C4). 덩어리를 받았다는 알림(onParagraphUi)만 구독한다 — 받은 뒤 다른 쪽의
// 자리도 다시 그려져 표시가 선다(과제 15 — 과제 13 검토 r2). marks = 편집 표시 보기(줄 층의 marking — 문단 표시도 그 설정을 따른다).
import { useSyncExternalStore, type JSX } from "react";
import type { Matrix } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import type { ObjectHost } from "./object-host.ts";
import { onParagraphUi, paragraphUiLoaded } from "./paragraph-chunk.ts";

export function ParagraphSlot(p: { readonly page: PageId; readonly host: ObjectHost; readonly matrix: Matrix; readonly view: LinePageInfo; readonly marks: boolean }): JSX.Element | null {
  const ui = useSyncExternalStore(onParagraphUi, paragraphUiLoaded), paragraphs = p.host.paragraphs;
  return ui === null || paragraphs === undefined ? null : <ui.ParagraphLayer {...p} paragraphs={paragraphs} />;
}
