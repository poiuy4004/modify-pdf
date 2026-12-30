// 앱 수준 상태 알림(LiveStatus)에 보낼 문구를 고르는 순수 상태. 화면 상태 문구(base)에 일회성 알림(extra — 쪽 그리기 실패, 막힌
// 이유, 찾기 결과 등)을 끼워 넣는다. 일회성 알림은 base 가 바뀌면 버린다(새 화면·새 문서의 문구가 이긴다). nonce 는 같은 문구도
// 다시 읽히게 올린다. 조용히 비우기(quiet)는 남은 알림을 지우되 base 로 돌아가지 않고 빈 문구를 둔다 — base 로 돌아가면 그 문구가
// 다시 읽힌다(최종 검토 Minor 8: 찾기 막대를 닫으면 찾기 문구가 남던 것).
export interface AnnounceState {
  readonly base: string;
  readonly extra: string;
  readonly quiet: boolean;
  readonly nonce: number;
  /** 마지막 retract 로 걷은 글들 — LiveStatus 가 withdrawNonce 가 바뀔 때 기다리는 묶음에서 그 글들만 뺀다(과제 0 검토 M2·재검토 R-M1) */
  readonly withdrawn: readonly string[];
  readonly withdrawNonce: number;
}

export const initialAnnounce = (base: string): AnnounceState => ({ base, extra: "", quiet: false, nonce: 0, withdrawn: [], withdrawNonce: 0 });

export function withBase(s: AnnounceState, base: string): AnnounceState {
  return s.base === base ? s : { ...s, base, extra: "", quiet: false };
}

export const announce = (s: AnnounceState, extra: string): AnnounceState => ({ ...s, extra, quiet: false, nonce: s.nonce + 1 });

/** 남은 일회성 알림이 있을 때만 비운다 — 없으면(바탕 문구가 막 바뀌어 버려졌으면) 그대로 두어 새 바탕 문구를 가리지 않는다 */
export const quiet = (s: AnnounceState): AnnounceState => (s.extra === "" ? s : { ...s, extra: "", quiet: true });

export function announcedText(s: AnnounceState): string {
  if (s.quiet) return "";
  return s.extra !== "" ? s.extra : s.base;
}

/**
 * 글들(texts — 넣기 하나가 낸 진행 문구 모두)을 걷는다. 남은 일회성 알림이 그 가운데 하나면 비운다(빈 문구 — 바탕 문구로 돌아가 다시
 * 읽히지 않게. 3단계 지적 4·6). 다른 알림이 이미 덮었으면 그 알림은 그대로 둔다. 어느 쪽이든 걷은 글들과 걷기 번호를 남겨, live region 이
 * 묶음을 통째로 버리지 않고 그 글들만 빼게 한다(과제 0 검토 M2 — 같은 묶음의 ⌘S 막힌 이유가 버려지던 것, 재검토 R-M1 — 마지막
 * 진행 문구만 걷어 앞선 「읽는 중」이 취소 뒤에 읽히던 것).
 */
export function retract(s: AnnounceState, texts: readonly string[]): AnnounceState {
  if (texts.length === 0) return s;
  const hit = !s.quiet && s.extra !== "" && texts.includes(s.extra);
  return { ...s, ...(hit ? { extra: "", quiet: true } : {}), withdrawn: texts, withdrawNonce: s.withdrawNonce + 1 };
}

/** 묶음 기계가 쓰는 시계(LiveStatus 는 setTimeout, 시험은 가짜 시계) */
export interface BatchTimers {
  set(cb: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/**
 * live region 에 넣을 글의 묶음(3단계 지적 3·4·6). 글이 오면 바로 비우고(clearNow) 첫 글에서 ms 뒤에 채운다(flush). 그 사이에 온 글은
 * 덮지 않고 이어 붙인다(사이 공백 하나, 같은 글은 한 번) — 예전에는 뒤의 글이 앞의 글을 덮어, 넣기 시작 직후의 ⌘S 이유나 저장 완료 낭독이
 * 한 번도 읽히지 않았다. 묶음은 첫 글에서 ms 로 끝난다(뒤의 글이 늦추지 않는다). 빈 글은 묶음을 버리고 바로 비운다.
 * withdraw 는 그 글들만 묶음에서 뺀다(retract 의 짝).
 */
export class AnnounceBatcher {
  private readonly deps: { readonly ms: number; readonly flush: (text: string) => void; readonly clearNow: () => void; readonly timers: BatchTimers };
  private parts: string[] = [];
  private handle: unknown = null;
  constructor(ms: number, flush: (text: string) => void, clearNow: () => void, timers: BatchTimers) {
    this.deps = { ms, flush, clearNow, timers };
  }

  push(text: string): void {
    if (text === "") return this.drop();
    if (this.handle !== null) {
      if (!this.parts.includes(text)) this.parts.push(text);
      return;
    }
    this.deps.clearNow();
    this.parts = [text];
    this.handle = this.deps.timers.set(() => this.fire(), this.deps.ms);
  }
  /**
   * 기다리는 묶음에서 그 글들만 뺀다. 묶음이 비면 버리고 비운다. 기다리는 묶음이 없으면(이미 읽혔으면) clearIdle 일 때만 보이는 글을
   * 비운다(걷은 글이 마지막 알림이었을 때 — 다른 알림이 덮었으면 그 글은 둔다)
   */
  withdraw(texts: readonly string[], clearIdle: boolean): void {
    if (this.handle === null) return void (clearIdle && this.deps.clearNow());
    this.parts = this.parts.filter((p) => !texts.includes(p));
    if (this.parts.length === 0) this.drop();
  }

  /** 기다리는 묶음을 버린다(내리기·빈 글) */
  dispose(): void {
    if (this.handle !== null) this.deps.timers.clear(this.handle);
    this.handle = null;
    this.parts = [];
  }

  /** 묶음을 버리고 바로 비운다 */
  private drop(): void {
    this.dispose();
    this.deps.clearNow();
  }

  /** 묶음이 끝났다 — 모은 글을 채운다 */
  private fire(): void {
    this.handle = null;
    const joined = this.parts.join(" ");
    this.parts = [];
    this.deps.flush(joined);
  }
}
