// 서명 넣기(3단계 과제 17): 서명 창의 [넣기]·최근 서명 단추가 부르는 곳. 지금 쪽 가운데에 넣고(objects.add — 그림은 addImage 가 창고에 두는
// 일과 넣기를 한 차례에: 덧붙임 A9), 넣은 개체를 고르고(add 가 고른다), 도구는 선택으로(과제 10 규칙 — 켜 두는 도구였어도), 최근 서명 맨
// 앞에 둔다. 넣지 못하면 까닭을 알리고(덧붙임 A9 — 막힌 까닭, 없으면 거절 문구) 최근 서명에 두지 않는다. 올린 그림을 넣지 못하면
// addImage 가 창고에서 놓으며 bitmap 도 닫는다.
// 넣은 개체에는 서명 표시(signature: true — 이름표·비율 고정 기본)가 붙는다.
// 최근 서명에는 넣자마자 두고, 그 넣기가 미리보기 실패로 롤백되면(A12 — preview-flow.ts) 거둔다(watchRollback). 확정을 기다렸다 두는 길은
// 쓰지 않았다: 롤백은 "직전 판이 확인된 쪽"에서만 일어나 확정 시점이 쪽 판 상태에 달렸고, 미리보기가 요청되지 않으면 영영 오지 않는다.
import { pageSpaceSize, type PageGeometry } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { ImageObject, ObjectId, PageObject } from "../core/objects.ts";
import type { TextMeasure } from "../engine/protocol.ts";
import type { AppStore } from "./app-store.ts";
import type { ConvertedImage } from "./image-client.ts";
import type { ObjectEdit } from "./object-edit.ts";
import { insertFailedText } from "./object-text.ts";
import type { RecentSignatures, SignatureTemplate } from "./recent-signatures.ts";
import { signatureFrame, signatureObject } from "./signature-place.ts";

export interface SignatureInsertDeps {
  readonly store: Pick<AppStore, "getState" | "subscribe">;
  readonly objects: Pick<ObjectEdit, "add" | "addImage" | "blockReason" | "setTool">;
  readonly recent: Pick<RecentSignatures, "push">;
  readonly geometryOf: (page: PageId) => PageGeometry | undefined;
  /** 넣지 못한 까닭(화면 알림) */
  readonly report: (text: string) => void;
}

/** 넣지 못한 까닭에 쓰는 이름(objectLabel 의 서명 이름과 같다) */
const LABEL_OF: Readonly<Record<SignatureTemplate["kind"], string>> = { ink: "그린 서명", text: "글자 서명", image: "그림 서명" };

/** 넣지 못했을 때의 까닭 */
function failReason(deps: SignatureInsertDeps, label: string): string {
  return deps.objects.blockReason() ?? insertFailedText(label);
}

/** 넣은 뒤: 도구는 선택으로(넣은 개체의 고름은 그대로), 최근 서명 맨 앞 — 롤백되면 거둔다 */
function afterPlaced(deps: SignatureInsertDeps, t: SignatureTemplate): void {
  deps.objects.setTool("select");
  watchRollback(deps.store, deps.recent.push(t));
}

/**
 * 넣은 상태(지금 history.present)가 다음에 어떻게 바뀌는지 한 번 본다:
 *  - 실행 취소(그 상태가 future 맨 앞) · 뒤 조작(그 상태가 past 에) · 문서 바뀜 → 그만 본다(최근 서명 그대로).
 *  - 그 밖(그 상태가 past·future 어디에도 없다 = history.rollback — future 를 비운 실행 취소) → withdraw.
 */
export function watchRollback(store: Pick<AppStore, "getState" | "subscribe">, withdraw: () => void): void {
  const start = store.getState().doc;
  const after = start?.history.present;
  if (start === null || start === undefined || after === undefined) return;
  const stop = store.subscribe(() => {
    const doc = store.getState().doc;
    const h = doc?.history;
    if (h?.present === after && doc?.sourceId === start.sourceId) return;
    stop();
    if (h === undefined || doc?.sourceId !== start.sourceId || h.future[0] === after || h.past.includes(after)) return;
    withdraw();
  });
}

/** 서명 틀 하나를 그 쪽 가운데에 넣는다. 글자 서명은 measure(엔진이 잰 값)가 있어야 한다 */
export function placeSignature(deps: SignatureInsertDeps, page: PageId, t: SignatureTemplate, measure: TextMeasure | null): ObjectId | null {
  const g = deps.geometryOf(page);
  const why = deps.objects.blockReason();
  if (why !== null || g === undefined) {
    deps.report(why ?? insertFailedText(LABEL_OF[t.kind]));
    return null;
  }
  const obj: PageObject = signatureObject(t, pageSpaceSize(g), g.userUnit, measure, g.rotation);
  const id = deps.objects.add(page, obj);
  if (id === null) {
    deps.report(failReason(deps, LABEL_OF[t.kind]));
    return null;
  }
  afterPlaced(deps, t);
  return id;
}

/** 올린 그림(변환을 마친 것)을 그 쪽 가운데에 넣고, 받은 자산 번호로 최근 서명에 둔다 */
export function placeUploadedSignature(deps: SignatureInsertDeps, page: PageId, image: ConvertedImage): ObjectId | null {
  const g = deps.geometryOf(page);
  const aspect = image.payload.width / image.payload.height;
  // 쪽이 없어도 addImage 를 부른다 — 거절되면 창고에 둔 그림을 놓고 bitmap 을 닫는 일을 addImage 가 맡는다
  const frame = signatureFrame(aspect, g === undefined ? { width: 1, height: 1 } : pageSpaceSize(g), g?.userUnit ?? 1, g?.rotation ?? 0);
  const id = deps.objects.addImage(page, { kind: "image", frame, opacity: 1, signature: true }, image);
  if (id === null) {
    deps.report(failReason(deps, LABEL_OF.image));
    return null;
  }
  const placed = deps.store.getState().doc?.history.present.objects[id] as ImageObject | undefined;
  if (placed !== undefined) afterPlaced(deps, { kind: "image", asset: placed.asset, aspect });
  else deps.objects.setTool("select");
  return id;
}
