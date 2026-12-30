// 쓰는 중인 텍스트 상자의 바깥 끝(3단계 과제 15):
//  - 도구가 바뀌면(도구 모음·단축키) 끝낸다 — 넣기 도구로 새 상자를 시작한 채 다른 도구로 가면 쓴 글을 넣는다.
//  - 문서가 바뀌면(닫힘·다른 문서) 버린다(앞 문서에 넣지 않는다).
//  - 고치던 상자가 다른 길로 사라지면(롤백 등) 버린다.
//  - 텍스트 도구를 고르면 대체 글꼴(본고딕 보통)을 미리 받기 시작하고, 받으면 엔진을 한 번 데운다(text-flow warm) — 첫 글을 끝낼 때
//    기다림을 줄인다(브리프: 처음 쓸 때 받기, 수정 1회차 I2).
import { useEffect } from "react";
import { onDocumentChange } from "../app/asset-release.ts";
import type { ObjectHost } from "./object-host.ts";
import { abandonText, finishText } from "./text-editing.ts";

export function useTextLifecycle(host: ObjectHost): void {
  useEffect(() => {
    const text = host.text;
    if (text === undefined) return;
    let tool = host.store.getState().tool;
    const offDoc = onDocumentChange(host.store, () => abandonText(host));
    const offState = host.store.subscribe(() => {
      const s = host.store.getState();
      if (s.tool !== tool) {
        tool = s.tool;
        if (tool === "text") void text.flow.warm(); // 대체 글꼴을 받고 엔진을 데운다(수정 1회차 I2 — 첫 끝내기의 글꼴 풀기를 미리)
        // 새 상자를 넣으면 도구가 선택으로 돌아간다(objects.add) — 그 끝내기는 이미 진행 중이다(waiting 이면 아무것도 하지 않는다)
        finishText(host);
      }
      const id = text.session.get()?.draft.id ?? null;
      if (id !== null && s.doc !== null && !Object.hasOwn(s.doc.history.present.objects, id) && text.session.get()?.status.kind !== "waiting") abandonText(host);
    });
    return () => {
      offDoc();
      offState();
    };
  }, [host]);
}
