// 찾기 창 [찾은 곳 가리기 표시]의 앱 상태 꼴(5단계 B3 과제 16 — 계획 D21, GC7·GC17·GC29). 전이는 redact-find-reduce.ts, 흐름은 redact-find-flow.ts.
//  - 열쇠(FindMarkKey): 시작할 때의 문서 상태(쪽 차례 포함 — DocState 객체가 같아야 같은 판), 찾기 질의의 지문, 찾기 창 일치 수. 질의 글 자체는 담지 않는다(GC29).
//  - 엔진 결과는 found 에 두고, 영역 더하기(redact-find-commit)는 이 값을 읽는다 — 동작이 사각형을 싣지 않는다(과제 3 고침 1 I1·과제 15 와 같은 까닭).
//  - run: 시작마다 1 씩 오른다. 늦은 진행·답은 run 이 달라 버린다.
//  - 질의와 그 지문은 시작할 때 한 번 고정한다(고침 1 I1). 도는 사이 지문이 달라지면 stale 로 끝낸다 — 다시 같은 질의로 돌아와도 다른 판이다.
// app-store 가 이 꼴을 쓰므로 이 파일은 다른 앱 모듈의 값을 가져오지 않는다(순환 가져오기를 만들지 않게).
import type { DocState } from "../core/doc-state.ts";
import { prepareQuery } from "../core/find.ts";
import { fnv1aHex16 } from "../core/fnv1a.ts";
import type { RedactFindProgress, RedactFindResult } from "../engine/protocol-remnant.ts";

export interface FindMarkKey {
  readonly expected: DocState;
  /** 찾기 질의(접은 것)의 지문 — 질의가 바뀌었는지만 가린다 */
  readonly fp: string;
  /** 시작할 때 찾기 창(PDF.js)의 일치 수와 상한에 닿았는지(D21 — 두 수를 함께 보인다) */
  readonly pdfjs: number;
  readonly truncated: boolean;
}

/** 끝난 뒤의 셈(GC17 — 0 이 아닌 것은 모두 보인다). 질의 글은 없다 */
export interface FindMarkCounts {
  /** 엔진이 찾은 곳 */
  readonly matches: number;
  /** 새로 더한 영역 수(사각형 단위) */
  readonly added: number;
  /** 그 쪽에 이미 같은 사각형의 영역이 있어 더하지 않은 수(사각형 단위 — 이번 결과 안의 겹침은 세지 않는다, 고침 1 I2) */
  readonly already: number;
  /** 쪽당 영역 상한 때문에 표시하지 못한 곳(엔진 셈. 더할 때 상한에 걸린 사각형은 방어용으로 더한다 — 고침 1 M1) */
  readonly capped: number;
  readonly unplaced: number;
  readonly unreadPages: number;
  readonly pdfjs: number;
  readonly truncated: boolean;
}

/** 실패 까닭: 엔진·덩어리 실패, 또는 그 사이 문서·질의가 바뀌어 답을 버림 */
export type FindMarkFailure = "error" | "stale";

export type FindMarkState =
  | { readonly kind: "idle"; readonly run: number }
  | { readonly kind: "loading-chunk"; readonly run: number; readonly key: FindMarkKey }
  | { readonly kind: "running"; readonly run: number; readonly key: FindMarkKey; readonly progress: RedactFindProgress }
  /** 엔진 결과를 받았고 아직 더하지 않았다(흐름이 곧바로 redact-find-commit 을 보낸다) */
  | { readonly kind: "found"; readonly run: number; readonly key: FindMarkKey; readonly result: RedactFindResult }
  /**
   * present: 끝난 뒤의 문서 상태(되돌리기·편집으로 바뀌면 끝 줄을 걷는다 — 고침 1 M5).
   * spoken: 끝 문구를 commit 이 부른 다시 찾기의 lead 로 넘겼다(찾기 창의 결과 알림이 이어 읽는다 — 고침 1 I3). 거짓이면 화면이 직접 알린다
   */
  | { readonly kind: "done"; readonly run: number; readonly fp: string; readonly counts: FindMarkCounts; readonly present: DocState; readonly spoken: boolean }
  | { readonly kind: "failed"; readonly run: number; readonly fp: string; readonly why: FindMarkFailure };

export const initialFindMark: FindMarkState = Object.freeze({ kind: "idle", run: 0 });

/** 돌고 있는가(단추를 막고 진행을 보인다) */
export const findMarkBusy = (s: FindMarkState): s is Extract<FindMarkState, { kind: "loading-chunk" | "running" | "found" }> =>
  s.kind === "loading-chunk" || s.kind === "running" || s.kind === "found";

/** 접은 질의의 지문(core/fnv1a.ts — D25 ②, 말과 같게 다뤄 상태 밖으로 내지 않는다). 접으면 같은 질의는 같은 값 */
export const queryFingerprint = (raw: string): string => fnv1aHex16(prepareQuery(raw));
