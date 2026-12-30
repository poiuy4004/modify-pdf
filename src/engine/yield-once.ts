// 이벤트 루프에 한 번 양보한다(세션의 Turn.check — 그사이 온 그만두기 알림을 받는다).
// 4단계 B 최종 재검토 Minor 1: 타이머(setTimeout 0)는 브라우저 워커에서 중첩 다섯 번째부터 4ms 로 묶여, 계산이 128번인 쪽에 약 0.5초가 붙었다.
// 메시지 한 번은 묶이지 않는다. 양보마다 새 채널을 쓰고 받으면 두 포트를 닫는다 — 열린 포트가 남으면 Node 프로세스가 끝나지 않는다.

/** 메시지 한 번만큼 양보한다(브라우저·워커·Node 모두 MessageChannel 이 있다. 없는 환경에서만 타이머) */
export function yieldOnce(): Promise<void> {
  if (typeof MessageChannel !== "function") return new Promise((resolve) => setTimeout(resolve, 0));
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      port2.close();
      resolve();
    };
    port2.postMessage(null);
  });
}
