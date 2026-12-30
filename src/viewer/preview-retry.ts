// 미리보기 요청의 한 번 다시 하기(3단계 과제 9, 조정자 보충): 지금 상태와 맞는 요청이 엔진에서 "cancelled"(부른 쪽이 끊지 않았는데 —
// 워커 재시작 등) 또는 "source-missing"(원본을 놓는 것과 겹친 늦은 요청)으로 끝나면 에러 상태를 띄우지 않고 한 번 다시 요청한다.
// 되풀이되면 그 오류를 그대로 던진다(저장소가 failed 로 둔다). 낡은 판의 응답·오류는 저장소가 열쇠(내용 판)로 따로 거른다.
import { EngineError } from "../engine/errors.ts";
import type { PreviewMaker } from "./preview-store.ts";

/** 한 번 다시 요청할 오류인가 */
export function isTransientPreviewError(e: unknown): boolean {
  return e instanceof EngineError && (e.code === "cancelled" || e.code === "source-missing");
}

export function retryOnceOnTransient(make: PreviewMaker): PreviewMaker {
  return async (signal) => {
    try {
      return await make(signal);
    } catch (e) {
      if (signal.aborted || !isTransientPreviewError(e)) throw e;
      return make(signal);
    }
  };
}
