// 사건 듣기 여러 개를 한 번에 붙이고 한 번에 떼기. 끌기·패널 놓기(React 밖의 평범한 객체)가 쓴다.

/** [대상, 사건 이름, 듣는 함수, 잡기 단계에서 들을지] */
export type DomListener = readonly [EventTarget, string, EventListener, boolean?];

/** 모두 붙이고, 모두 떼는 함수를 돌려준다 */
export function listenAll(on: readonly DomListener[]): () => void {
  for (const [target, type, fn, capture = false] of on) target.addEventListener(type, fn, capture);
  return () => {
    for (const [target, type, fn, capture = false] of on) target.removeEventListener(type, fn, capture);
  };
}
