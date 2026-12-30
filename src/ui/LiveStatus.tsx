import { useEffect, useRef, useState } from "react";
import { AnnounceBatcher } from "./announce-state.ts";
import type { BatchTimers } from "./announce-state.ts";
import "./LiveStatus.css";

interface Props {
  text: string;
  /** 같은 문구를 다시 읽히고 싶을 때 바꾼다(예: 막힌 놓기가 되풀이될 때) */
  nonce?: number;
  /** 마지막 걷기(retract)의 글들과 번호 — 번호가 바뀌면 기다리는 묶음에서 그 글들만 뺀다(묶음을 통째로 버리지 않는다 — 과제 0 검토 M2·재검토 R-M1) */
  withdrawn?: readonly string[];
  withdrawNonce?: number;
}

// 앱 전체에 하나뿐인 상태 알림 영역(App 이 둔다). 화면이 바뀌어도 이 요소는 그대로이고 내용만 바뀐다.
// 스크린리더는 내용이 "바뀔 때" 읽으므로, 문구가 바뀌거나 nonce 가 바뀌면 잠깐 비웠다가 다시 채운다. 다시 채울 때는 문구를 새
// 요소(채울 때마다 다른 key)로 넣는다 — 같은 문구가 연달아 와도 「글자 바뀜」이 아니라 「새 내용 더함」으로 전해져, 같은 말을 거르는
// 보조기기도 다시 읽는다(최종 검토 Minor 2: 막힌 이유를 두 번째 누를 때).
// 비운 뒤 채우기까지(100ms) 사이에 온 글은 앞의 글을 덮지 않고 이어 붙여 한 번에 읽는다(AnnounceBatcher — 3단계 지적 3·4·6).
const REFILL_MS = 100;

const NONE: readonly string[] = [];

const TIMERS: BatchTimers = {
  set: (cb, ms) => setTimeout(cb, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export function LiveStatus({ text, nonce = 0, withdrawn = NONE, withdrawNonce = 0 }: Props) {
  const [shown, setShown] = useState({ text: "", fill: 0 });
  const batcher = useRef<AnnounceBatcher | null>(null);
  batcher.current ??= new AnnounceBatcher(
    REFILL_MS,
    (joined) => setShown((s) => ({ text: joined, fill: s.fill + 1 })),
    () => setShown((s) => (s.text === "" ? s : { text: "", fill: s.fill })),
    TIMERS,
  );
  const seen = useRef({ text: null as string | null, nonce: -1, withdrawNonce });
  useEffect(() => {
    const b = batcher.current;
    const last = seen.current;
    seen.current = { text, nonce, withdrawNonce };
    if (b === null) return;
    const withdrawing = withdrawNonce !== last.withdrawNonce;
    // 걷기가 알림을 비웠으면(text 가 빈 글) 그 빈 글은 밀지 않는다 — 묶음의 다른 글까지 버리게 된다
    if (withdrawing) b.withdraw(withdrawn, text === "");
    if ((text !== last.text || nonce !== last.nonce) && !(withdrawing && text === "")) b.push(text);
  }, [text, nonce, withdrawNonce, withdrawn]);
  useEffect(() => () => batcher.current?.dispose(), []);
  return (
    <div role="status" aria-live="polite" className="visually-hidden">
      {shown.text !== "" && <span key={shown.fill}>{shown.text}</span>}
    </div>
  );
}
