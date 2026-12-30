// 넣기 도구가 개체 하나를 넣는 한 곳(3단계 과제 13 — 끌어 그리기·클릭·그리기 획·키보드로 넣기가 함께 쓴다).
// 넣지 못하면(objects.add 가 null) 조용히 지나가지 않고 화면에 까닭을 알린다(덧붙임 A9): 막힌 까닭이 있으면 그것, 없으면 거절 문구.
import { insertFailedText } from "../app/object-text.ts";
import type { PageId } from "../core/doc-state.ts";
import { objectLabel, type ObjectId, type PageObject } from "../core/objects.ts";
import type { ObjectEdit } from "../app/object-edit.ts";

interface AddHost {
  readonly objects: Pick<ObjectEdit, "add" | "blockReason">;
  readonly report: (text: string) => void;
}

export function addOrReport(host: AddHost, page: PageId, obj: PageObject): ObjectId | null {
  const id = host.objects.add(page, obj);
  if (id === null) host.report(host.objects.blockReason() ?? insertFailedText(objectLabel(obj)));
  return id;
}
