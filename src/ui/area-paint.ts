// 「영역으로 칠하기」의 넣기(MarkProps.tsx AreaPaint — 글자 표시 도구의 키보드 길, 최종 검토 B.I1).
// 넣은 뒤 새 표시를 고르지 않는다: 고르면 속성 패널이 표시 속성(색·지우기)으로 바뀌어 [칠하기]가 사라지고 포커스를 잃는다. 키보드 그리기
// (useKeyboardPlace.ts inkKey)처럼 선택을 비워 도구 칸을 그대로 두면 이어서 칠할 수 있다. 넣었다는 알림은 commit 의 상태 알림 한 번이다.
import type { PageId } from "../core/doc-state.ts";
import type { PageObject } from "../core/objects.ts";
import type { ObjectEdit } from "../app/object-edit.ts";
import { addOrReport } from "./insert-object.ts";

interface PaintHost {
  readonly objects: Pick<ObjectEdit, "add" | "select" | "blockReason">;
  readonly report: (text: string) => void;
}

/** 표시 하나를 넣고 선택을 비운다. 넣었으면 true(못 넣으면 까닭을 알리고 false) */
export function paintArea(host: PaintHost, page: PageId, mark: PageObject): boolean {
  if (addOrReport(host, page, mark) === null) return false;
  host.objects.select(null, []);
  return true;
}
