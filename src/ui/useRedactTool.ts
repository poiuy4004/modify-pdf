import { useCallback, useEffect, useRef, useState } from "react";
import type { ToolId } from "../app/app-store.ts";
import type { SourceId } from "../core/doc-state.ts";
import { REDACT_TOOL_TEXT } from "../app/redact-text.ts";
import { loadRedactUi, redactUiLoaded, type RedactLoad } from "./redact-chunk.ts";

export interface RedactTool {
  /** 가리기 화면 덩어리의 불러오기 단계 — 도구 단추가 본다(tool-meta.ts toolButtonState) */
  readonly load: RedactLoad;
  /** 「가리기」 단추를 눌렀다 */
  readonly press: () => void;
}

// 「가리기」 도구 단추(5단계 B1 과제 11a — 계획 D23, GC7 첫 줄). 처음 누를 때 가리기 화면 덩어리를 받고(loadRedactUi), 받은 뒤에 도구를 켠다.
//  - 받는 동안: 단추는 즉시 aria-disabled(눌러도 다시 받지 않는다), 단추 안 스피너는 200ms 뒤·최소 유지(useDelayGate — InsertToolbar).
//  - 실패: 상태 알림으로 읽고 단추 옆에 알림을 둔다. 단추는 막지 않는다 — 다시 누르면 다시 받는다(loadRedactUi 가 실패를 기억하지 않는다).
//  - 받는 사이 문서가 바뀌었으면(닫기·다른 문서) 도구를 켜지 않는다 — 새 문서에 옛 누름이 닿지 않게(5단계 A 최종 검토 교훈).
//  - 한 번 받은 덩어리는 세션 내내 남으므로 다음 누름부터는 바로 켠다.
export function useRedactTool(sourceId: SourceId | null, setTool: (tool: ToolId) => void, onAnnounce: (text: string) => void): RedactTool {
  const [load, setLoad] = useState<RedactLoad>(() => (redactUiLoaded() === null ? "idle" : "ready"));
  const source = useRef(sourceId);
  source.current = sourceId;
  const alive = useRef(true);
  const loading = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const press = useCallback(() => {
    if (redactUiLoaded() !== null) {
      setLoad("ready");
      setTool("redact");
      return;
    }
    if (loading.current) return;
    loading.current = true;
    setLoad("loading");
    const from = source.current;
    loadRedactUi().then(
      () => {
        loading.current = false;
        if (!alive.current) return;
        setLoad("ready");
        if (from !== null && source.current === from) setTool("redact");
      },
      () => {
        loading.current = false;
        if (!alive.current) return;
        setLoad("failed");
        onAnnounce(REDACT_TOOL_TEXT.loadFailed);
      },
    );
  }, [setTool, onAnnounce]);
  return { load, press };
}
