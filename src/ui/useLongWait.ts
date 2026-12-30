import { useEffect, useState } from "react";

/** busy 가 ms 이상 이어지면 참(진행 문구·취소 수단을 그때부터 보인다). busy 가 꺼지면 바로 거짓 */
export function useLongWait(busy: boolean, ms: number): boolean {
  const [long, setLong] = useState(false);
  // 렌더 중 상태 조정 패턴: busy 가 꺼지면 효과를 기다리지 않고 바로 거짓
  if (!busy && long) setLong(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setLong(true), ms);
    return () => clearTimeout(timer);
  }, [busy, ms]);
  return busy && long;
}
