import { useLayoutEffect, useState } from "react";
import type { AppPhase } from "../app/app-store.ts";
import { REPLACE_DROP_TEXT } from "../app/insert-text.ts";
import { IMAGE_DROP_TEXT, UNKNOWN_DROP_TEXT } from "../app/image-text.ts";
import { replaceFrameEdge } from "./drop-frame.ts";
import "./DropOverlay.css";

// 놓아도 받지 않는 단계별 문구. 막는 단계는 읽는 중·큰 파일 질문·변경 경고뿐이다(app-store 의 acceptsFiles).
function blockedMessage(kind: AppPhase["kind"]): string {
  switch (kind) {
    case "confirm-large":
    case "confirm-discard":
      return "지금은 놓을 수 없습니다. 먼저 질문에 답해 주세요.";
    default:
      return "지금은 놓을 수 없습니다. 파일을 읽는 중입니다.";
  }
}

// 파일을 끌고 창에 들어오면 창 전체를 강조한다. 끌기는 마우스 동작이라 보조기기에는 숨긴다.
// blocked: 지금은 놓아도 받지 않는 상태(그때의 단계를 알려 문구를 맞춘다). replacing: 열린 문서가 있어 새 파일이 그것을 대신한다.
// insertZone(과제 12): 문서가 열려 있으면 썸네일 패널([data-drop-zone="insert"]) 위에 따로 "끼워 넣기" 자리를 보인다. 막혔으면
// (보기 전용·넣는 중) 그 이유. 패널 밖은 바꿔 열기다.
interface Props {
  phase: AppPhase["kind"];
  blocked: boolean;
  replacing: boolean;
  insertZone?: { text: string; blocked: boolean } | null;
  /**
   * 과제 14: 문서가 열려 있을 때 끄는 것의 갈래. "images" 면 놓으면 그림을 넣는다(바꿔 열기·끼워 넣기 자리를 보이지 않는다),
   * "unknown"(MIME 이 빈 HEIC 등)이면 형식을 놓은 뒤에야 알 수 있어 중립 문구. 문서가 없으면 "other"
   */
  dragged?: "images" | "unknown" | "other";
}

function acceptMessage(replacing: boolean, dragged: "images" | "unknown" | "other"): string {
  if (dragged === "images") return IMAGE_DROP_TEXT;
  if (dragged === "unknown") return UNKNOWN_DROP_TEXT;
  return replacing ? REPLACE_DROP_TEXT : "여기에 놓으면 파일이 열립니다";
}

/** 끼워 넣기 자리의 화면 위치(끌기가 시작될 때 한 번 잰다 — 끄는 동안 패널은 움직이지 않는다) */
function useZoneRect(on: boolean): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    setRect(on ? (document.querySelector("[data-drop-zone='insert']")?.getBoundingClientRect() ?? null) : null);
  }, [on]);
  return rect;
}

export function DropOverlay({ phase, blocked, replacing, insertZone = null, dragged = "other" }: Props) {
  const rect = useZoneRect(insertZone !== null && !blocked);
  // 바꿔 열기 틀은 끼워 넣기 자리 밖만 감싼다(겹치면 어디에 놓아야 하는지 헷갈린다 — 과제 12 검토 Minor 7)
  const edge = rect === null ? null : replaceFrameEdge(rect, window.innerWidth);
  const frame = edge === null ? undefined : { [edge.side]: `calc(${edge.px}px + var(--space-3))` };
  return (
    <div className={blocked ? "drop-overlay drop-overlay--blocked" : "drop-overlay"} style={frame} aria-hidden="true">
      <span className="drop-overlay__label">{blocked ? blockedMessage(phase) : acceptMessage(replacing, dragged)}</span>
      {insertZone !== null && rect !== null && (
        <div
          className={insertZone.blocked ? "drop-overlay__zone drop-overlay__zone--blocked" : "drop-overlay__zone"}
          style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
        >
          <span className="drop-overlay__zone-label">{insertZone.text}</span>
        </div>
      )}
    </div>
  );
}
