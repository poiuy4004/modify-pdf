// [모두 바꾸기]의 글꼴 정책(4단계 C 과제 9 — 계획 D23). 요약의 둘째 걸음(replace-font-pass.ts)이 glyph-missing 곳의 조각마다 묻는다.
// 구현은 과제 10 의 글꼴 흐름(line-font-flow.ts replacePolicy): ① 세션 기억 ② 보유 글꼴 후보 판정 통과 ③ allowFallback 일 때만 대체 — 사용자에게 묻지
// 않는다. 고를 것이 없으면 null. allowFallback 은 요약의 칸 "글꼴이 없는 곳은 다른 글꼴로 넣기"(기본 꺼짐)이고, 꺼져 있으면 흐름도 대체 선택을 쓰지 않는다.
// signal: 요약의 [취소](수정 1 I1 — 보유 글꼴 받기·판정 워커가 길 수 있다. 끊기면 그 일을 멈추고 던진다). onProgress: 이 조각 하나 안의 진행 0..1
// (받기·판정 워커 — D23a "같은 막대에 환산". 흐름이 단조로 묶으므로 되돌아가는 값·1 을 넘는 값을 주어도 막대는 줄거나 넘치지 않는다)
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import type { GlyphNeed } from "../core/line-info.ts";

export interface ReplaceFontPolicy {
  choose(needs: readonly GlyphNeed[], signal: AbortSignal, onProgress?: (ratio: number) => void): Promise<LineFontChoice | null>;
  readonly allowFallback: boolean;
}
