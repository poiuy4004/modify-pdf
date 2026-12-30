// 줄 범위 안 q/Q 깊이(4단계 B 과제 12a — 조정자 판정 (가)): 서식이 받는 q/Q 꼴과, 서식 명령을 다시 적을 자리.
// 깊이는 범위 시작을 0 으로 센다. 받는 꼴은 끝 깊이 0 이고 −1 아래로 내려가지 않으며 줄 글자가 모두 깊이 0 이상에서 찍히는 것이다:
// - 균형(min 0): 블록의 q 가 서식 상태를 이어받고 짝 Q 가 그 상태로 돌아온다 — 줄 안 다시 적기만으로 맞다.
// - 형제 블록(min −1 — 글 조각마다 `q [cm] BT … ET Q`): Q 가 서식 상태를 버리고 바깥 상태(원본과 같다)로 돌아가므로, 시작 깊이로 다시
//   들어가는 q(−1 → 0) 뒤마다 줄 앞 명령을 다시 적는다. 깊이 −1 에서는 아무것도 끼우지 않는다(바깥 상태가 바뀌면 줄 밖으로 샌다).
// 그 밖의 꼴(끝 깊이가 0 이 아님 — 범위 앞의 q 를 닫고 끝나거나 범위 안 q 가 닫히지 않음, −2 아래, 깊이 −1 에서 찍히는 줄 글자)은 받지 않는다.
// 깊이가 Q_DEPTH_LIMIT(글자 읽기의 q 중첩 상한)를 넘어도 받지 않는다. 명령 수에 선형.
import { Q_DEPTH_LIMIT } from "./line-limits.ts";

const SHOWS: ReadonlySet<string> = new Set(["Tj", "TJ", "'", "\""]);

export interface SpanDepths {
  /** 명령마다 그 명령을 실행한 뒤의 깊이 — 그 명령 바로 뒤에 끼우는 명령이 실행되는 깊이 */
  readonly after: readonly number[];
  /** 시작 깊이로 다시 들어가는 q(깊이 −1 → 0)의 명령 색인(차례) */
  readonly reentries: readonly number[];
  /** 깊이 −1 로 내려간 적이 있는가(형제 블록 — 줄 끝 확인이 바깥 상태도 본다) */
  readonly outer: boolean;
}

/** 범위 안 명령의 깊이. 받지 않는 꼴이면 null */
export function spanDepths(ops: readonly { readonly op: string }[]): SpanDepths | null {
  const after: number[] = [], reentries: number[] = [];
  let d = 0, min = 0, max = 0;
  for (const [i, { op }] of ops.entries()) {
    if (op === "q") {
      if (++d === 0) reentries.push(i);
      max = Math.max(max, d);
    } else if (op === "Q") min = Math.min(min, --d);
    else if (SHOWS.has(op) && d < 0) return null;
    after.push(d);
  }
  return d !== 0 || min < -1 || max > Q_DEPTH_LIMIT ? null : { after, reentries, outer: min < 0 };
}
