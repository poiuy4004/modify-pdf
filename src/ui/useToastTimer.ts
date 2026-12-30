import { useEffect, useRef } from "react";

/**
 * key 가 바뀔 때마다 ms 를 새로 세어 끝나면 onExpire 를 부른다. paused 인 동안은 세지 않고(남은 시간을 기억), 풀리면 남은 시간부터
 * 이어 센다. 컴포넌트가 사라지면 타이머도 지운다(문서마다 새로 만들어지는 곳에 두면 앞 문서의 타이머가 새 문서의 알림을 닫지 않는다).
 */
export function useToastTimer(key: unknown, ms: number, paused: boolean, onExpire: () => void): void {
  const remaining = useRef(ms);
  const lastKey = useRef(key);
  const expire = useRef(onExpire);
  useEffect(() => {
    expire.current = onExpire;
  }, [onExpire]);
  useEffect(() => {
    if (lastKey.current !== key) {
      lastKey.current = key;
      remaining.current = ms;
    }
    if (paused || key === null) return;
    const started = performance.now();
    const timer = setTimeout(() => expire.current(), Math.max(0, remaining.current));
    return () => {
      clearTimeout(timer);
      remaining.current -= performance.now() - started;
    };
  }, [key, ms, paused]);
}
