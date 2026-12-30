import { useCallback, useEffect, useRef } from "react";
import type { ObjectNotice, ToolId } from "../app/app-store.ts";
import { initialSeen, planAnnouncement, type AnnounceSeen } from "./object-announce.ts";

/** 포커스가 넣기 도구 줄 안인가(그러면 누른 단추의 aria-pressed 가 바뀜을 읽는다 — live region 에 또 쓰지 않는다) */
function focusInInsertTools(): boolean {
  return document.activeElement?.closest("[data-insert-tools]") != null;
}

/**
 * 개체 편집의 상태 알림·오류 알림·도구 바뀜·막힘 시작을 앱 수준 상태 알림(LiveStatus)으로 읽는다(과제 11 — 규칙은 object-announce.ts).
 * 같은 차례에 여럿이면 한 번에 이어 읽는다(announce 를 연달아 부르면 뒤의 글이 앞의 글을 덮는다). 거둘 글은 먼저 retract 로 뺀다.
 * 막힘 까닭은 다음 차례(setTimeout 0)에 따로 보낸다: 끼워 넣기가 시작되는 같은 차례에 앱이 끼워 넣기 진행 문구를 보내 덮어 썼다(과제 11
 * 재검토 Minor 1 — 실제 끼워 넣기에서 한 번도 읽히지 않았다). 다음 차례의 글은 LiveStatus 묶음이 진행 문구 뒤에 이어 붙인다.
 * 돌려주는 quietNextStatus: 숫자 칸이 commit 에 성공한 직후 부른다 — 그 commit 의 상태 알림(「바꿨습니다: …」)을 읽지 않는다.
 */
export function useObjectAnnouncement(
  status: ObjectNotice | null,
  error: ObjectNotice | null,
  tool: ToolId,
  docKey: string | null,
  blocked: string | null,
  announce: (text: string) => void,
  retract: (texts: readonly string[]) => void,
): () => void {
  const quiet = useRef(false);
  const seen = useRef<AnnounceSeen | null>(null);
  const later = useRef(new Set<ReturnType<typeof setTimeout>>());
  seen.current ??= initialSeen({ status, error, tool, docKey, blocked, focusInTools: false, quietStatus: false });
  useEffect(() => {
    const quietStatus = quiet.current;
    const plan = planAnnouncement(seen.current!, { status, error, tool, docKey, blocked, focusInTools: focusInInsertTools(), quietStatus });
    // 표시는 새 상태 알림이 왔을 때만 쓴다(다른 까닭의 다시 그리기에서 지우지 않게)
    if (status !== null && status.seq !== seen.current!.status) quiet.current = false;
    seen.current = plan.seen;
    if (plan.retract.length > 0) retract(plan.retract);
    const now = plan.texts.filter((t) => t !== blocked);
    if (now.length > 0) announce(now.join(" "));
    // 다시 실행돼도(도구가 선택으로 돌아감 등) 걷지 않는다 — 떼어질 때만 걷는다
    if (blocked !== null && now.length < plan.texts.length) {
      const timers = later.current;
      const t = setTimeout(() => {
        timers.delete(t);
        announce(blocked);
      }, 0);
      timers.add(t);
    }
  }, [status, error, tool, docKey, blocked, announce, retract]);
  useEffect(() => {
    const timers = later.current;
    return () => timers.forEach(clearTimeout);
  }, []);
  return useCallback(() => void (quiet.current = true), []);
}
