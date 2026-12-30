// 문단 층(5단계 D — 문단 조각 안): 그 쪽의 문단 표시(ParagraphMarks — 과제 15)와, 열린 문단 세션이 이 쪽의 것이면 입력 칸(ParagraphEditor — 과제 14).
// 세션 구독은 첫 화면의 자리(ParagraphSlot)가 아니라 여기서 한다(과제 13 검토 C4 — 첫 화면 바이트). 이 쪽의 세션만 고른다 — 다른 쪽 세션의 글이
// 바뀌어도 이 층은 다시 그리지 않는다(과제 13 검토 r1: 세션 객체는 고칠 때마다 새것이라 그대로 돌려줘도 된다, 다른 쪽이면 늘 null).
// 표시는 줄 정보(view.paragraphs — 받아진 문단)와 상태의 문단 편집을 견준다: 상태에만 있는 편집은 받아지지 않는 편집(refusedMarks). 상태가 바뀌면
// 그 쪽 줄 정보 판도 바뀌어 줄 층이 이 층을 다시 그린다. 고치는 중인 문단은 입력 칸이 막대를 따로 그리므로 표시에서 뺀다. marks = 편집 표시 보기 —
// 받아진 막대만 따른다. 받아지지 않는 편집의 표시와 [원래대로] 는 늘 그린다(고침 1 — 검토 I2).
import { useCallback, useSyncExternalStore, type JSX } from "react";
import type { Matrix } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import { paragraphEditsOn } from "../core/paragraph-edits.ts";
import type { ObjectHost, ParagraphWiring } from "./object-host.ts";
import { ParagraphEditor } from "./ParagraphEditor.tsx";
import { ParagraphMarks } from "./ParagraphMarks.tsx";
import { pageMarks } from "./paragraph-marks.ts";
import { paragraphFlowOf } from "./paragraph-open.ts";
import { sessionOnPage } from "./paragraph-session-watch.ts";

interface Props { readonly page: PageId; readonly host: ObjectHost; readonly matrix: Matrix; readonly view: LinePageInfo; readonly paragraphs: ParagraphWiring; readonly marks: boolean }

export function ParagraphLayer(p: Props): JSX.Element | null {
  const store = p.paragraphs.session;
  const get = useCallback(() => sessionOnPage(store, p.page), [store, p.page]);
  const session = useSyncExternalStore(store.subscribe, get);
  return (
    <>
      <Marks {...p} editing={session?.lines ?? NONE} />
      {session !== null && <ParagraphEditor page={p.page} host={p.host} matrix={p.matrix} infos={p.view.lines} paragraphs={p.paragraphs} session={session} />}
    </>
  );
}

const NONE: readonly number[] = [];

function Marks({ page, matrix, view, paragraphs, marks, editing }: Props & { readonly editing: readonly number[] }): JSX.Element | null {
  const state = paragraphs.store.getState().doc?.history.present;
  const free = (lines: readonly number[]): boolean => !lines.some((n) => editing.includes(n)); // 고치는 중인 문단과 줄을 나누지 않는다
  const infos = (view.paragraphs ?? []).filter((i) => free(i.lines));
  const edits = state === undefined ? [] : paragraphEditsOn(state, page).filter((e) => free(e.lines));
  return <ParagraphMarks {...pageMarks(matrix, marks, infos, edits, view.lines)} onRevert={(first) => paragraphFlowOf(paragraphs).revert(page, first)} />;
}
