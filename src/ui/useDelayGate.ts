import { useEffect, useRef, useState } from "react";
import { gateStep, initialGate, nextWake, type GateEvent } from "../core/delay-gate.ts";

// busy 를 받아 스피너를 보일지 돌려준다: 200ms 이어져야 나타나고, 나타나면 300ms 는 유지한다.
// 컨트롤 비활성화는 이 값이 아니라 busy 를 직접 써서 즉시 한다.
export function useDelayGate(busy: boolean): boolean {
  const [visible, setVisible] = useState(false);
  const gateRef = useRef(initialGate);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const apply = (type: GateEvent["type"]) => {
      const now = performance.now();
      gateRef.current = gateStep(gateRef.current, { type, now });
      setVisible(gateRef.current.visible);
      const wake = nextWake(gateRef.current, now);
      clearTimeout(timer);
      if (wake !== null) timer = setTimeout(() => apply("tick"), Math.max(0, wake - now));
    };

    apply(busy ? "start" : "stop");
    return () => clearTimeout(timer);
  }, [busy]);

  return visible;
}
