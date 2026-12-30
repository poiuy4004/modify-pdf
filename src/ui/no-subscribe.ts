/** useSyncExternalStore 에 넘길 "구독할 것이 없음"(가게가 아직 없을 때) */
export const noSubscribe = (): (() => void) => () => {};
