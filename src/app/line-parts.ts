// 줄 고치기 흐름 묶음(4단계 B 과제 8 — 계획 D25, A 최종 검토 N1): 줄 정보 창고·흐름을 만들고 워커가 다시 뜨면 흐름의 "다 만든 원본"
// 기억을 잊게 잇는다. wire-app.ts 에 있던 세 줄을 시험할 수 있는 모듈로 뺐다(그 줄을 지워도 앱 시험이 통과했다 — N1).
// 4단계 B 과제 9: 찾아 바꾸기 흐름도 여기서 같은 엔진·줄 흐름으로 만든다(이은 것을 시험할 수 있게 — 같은 까닭).
import { pickPlace } from "../core/replace-pick.ts";
import type { EngineClient } from "../engine/client.ts";
import type { AppStore } from "./app-store.ts";
import { createLineFlow, type LineFlow } from "./line-flow.ts";
import { createLineInfoStore, type LineInfoStore } from "./line-info-store.ts";
import { createReplaceFlow, type ReplaceFlow } from "./replace-flow.ts";

export interface LineParts {
  readonly flow: LineFlow;
  /** 흐름이 쓰는 줄 정보 창고(화면이 구독한다. 문서가 바뀌면 부르는 쪽이 비운다 — document-swap.ts) */
  readonly infos: LineInfoStore;
  /** 찾아 바꾸기 흐름(4단계 B 과제 9): 같은 엔진, 적용은 이 흐름의 setMany(line-set 한 칸), 곳 고르기는 pickPlace */
  readonly replace: ReplaceFlow;
  /** 다시 뜸 듣기를 떼고 흐름을 멈춘다 */
  dispose(): void;
}

export function createLineParts(deps: {
  readonly store: AppStore;
  readonly engine: Pick<EngineClient, "lineInfo" | "lineGlyphs" | "lineJudge" | "lineReplace" | "onRespawn">;
}): LineParts {
  const infos = createLineInfoStore();
  const flow = createLineFlow({ store: deps.store, engine: deps.engine, infos });
  // 새 워커에는 찍힌 글자 집합이 없다 — 첫 판정이 다시 준비 단계(진행률·취소)를 타게(A 최종 검토 Minor 3)
  const off = deps.engine.onRespawn(() => flow.forgetGlyphs());
  return {
    flow,
    infos,
    replace: createReplaceFlow({ store: deps.store, engine: deps.engine, flow, pick: pickPlace }),
    dispose() {
      off();
      flow.dispose();
    },
  };
}
