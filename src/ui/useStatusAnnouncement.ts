import { useCallback, useState } from "react";
import { announce as addExtra, announcedText, initialAnnounce, quiet as silence, retract as withdraw, withBase } from "./announce-state.ts";

// 앱 수준 상태 알림(LiveStatus)에 화면 상태 문구(base) 말고 일회성 알림(예: 쪽 그리기 실패)을 끼워 넣는다(announce-state.ts).
// quiet 는 남은 알림을 지우고 아무것도 읽히지 않게 둔다(찾기 막대를 닫을 때 — 최종 검토 Minor 8).
// retract 는 넣기 하나가 낸 진행 문구들을 걷는다: 남은 알림이 그 가운데 하나면 quiet 처럼 비우고(3단계 지적 4·6), 걷은 글들과 걷기 번호를
// 돌려주어 LiveStatus 가 기다리는 묶음에서 그 글들만 빼게 한다(과제 0 검토 M2·재검토 R-M1).
export function useStatusAnnouncement(base: string): {
  text: string;
  nonce: number;
  withdrawn: readonly string[];
  withdrawNonce: number;
  announce: (text: string) => void;
  quiet: () => void;
  retract: (texts: readonly string[]) => void;
} {
  const [state, setState] = useState(() => initialAnnounce(base));
  // 렌더 중 상태 조정 패턴: base 가 바뀌면 일회성 알림을 버린다
  const current = withBase(state, base);
  if (current !== state) setState(current);
  const announce = useCallback((extra: string) => setState((s) => addExtra(s, extra)), []);
  const quiet = useCallback(() => setState(silence), []);
  const retract = useCallback((texts: readonly string[]) => setState((s) => withdraw(s, texts)), []);
  return { text: announcedText(current), nonce: current.nonce, withdrawn: current.withdrawn, withdrawNonce: current.withdrawNonce, announce, quiet, retract };
}
