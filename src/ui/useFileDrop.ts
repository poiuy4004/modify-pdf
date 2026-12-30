import { useEffect, useState } from "react";
import { draggedKind, filesFromTransfer } from "../app/drop-files.ts";
import { hasDraggedFiles as hasFiles, isClaimedFileDrop } from "./file-drop-claim.ts";

type DraggedKind = ReturnType<typeof draggedKind>;

interface Options {
  enabled: boolean; // 거짓이면 강조도 전달도 하지 않는다(휴대폰 화면)
  accepting: boolean; // 거짓이면 끌기는 추적하되 "놓을 수 없음" 커서로 보인다
  onDrop: (files: File[], folders: number) => void;
}

// 창 전체를 파일을 놓는 자리로 만든다. 끌고 들어오는 동안 dragging 이 참이고, kind 는 끄는 항목의 갈래(drop-files.ts draggedKind —
// 모두 그림이면 "images", MIME 을 모르는 파일이 섞이면 "unknown")
// (과제 14 — 놓기 틀이 "그림을 넣습니다"로 바뀐다. 놓은 뒤 어느 길로 갈지는 onDrop 을 받은 쪽이 파일로 다시 정한다).
// 놓기를 막지 않으면 브라우저가 PDF 를 이 탭에 열어 버리므로, 파일이 올 때는 항상 기본 동작을 막는다.
// 썸네일 패널이 맡은 사건(끼워 넣기 — file-drop-claim.ts)은 열지 않고, 놓기 효과도 패널이 정한 대로 둔다.
export function useFileDrop({ enabled, accepting, onDrop }: Options): { dragging: boolean; kind: DraggedKind } {
  const [dragging, setDragging] = useState(false);
  const [kind, setKind] = useState<DraggedKind>("other");

  useEffect(() => {
    const handlers = dropHandlers({ enabled, accepting, onDrop }, setDragging, setKind);
    for (const [type, h] of handlers) window.addEventListener(type, h);
    return () => {
      for (const [type, h] of handlers) window.removeEventListener(type, h);
      setDragging(false);
    };
  }, [enabled, accepting, onDrop]);

  return { dragging, kind };
}

/** 창에 걸 끌기·놓기 처리 넷(과제 17 수정 1회차 — 검토 Minor 9 로 useFileDrop 에서 떼어 냈다). 깊이는 이 묶음 하나가 센다 */
function dropHandlers(
  { enabled, accepting, onDrop }: Options, setDragging: (on: boolean) => void, setKind: (k: DraggedKind) => void,
): readonly (readonly ["dragenter" | "dragover" | "dragleave" | "drop", (event: DragEvent) => void])[] {
  let depth = 0; // 자식 요소를 넘나들 때 dragenter/dragleave 가 짝으로 오므로 깊이로 센다
  const onDragEnter = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (isClaimedFileDrop(event)) return; // 서명 창 덮개처럼 놓기를 받지 않는 창이 맡은 들어오기는 세지 않는다(나가기도 같이 맡는다)
    depth++;
    if (enabled) setDragging(true);
    if (depth === 1) setKind(draggedKind(event.dataTransfer));
  };
  const onDragOver = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (isClaimedFileDrop(event)) return;
    if (event.dataTransfer) event.dataTransfer.dropEffect = enabled && accepting ? "copy" : "none";
  };
  const onDragLeave = (event: DragEvent) => {
    if (!hasFiles(event) || isClaimedFileDrop(event)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) setDragging(false);
  };
  const onDropEvent = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth = 0;
    setDragging(false);
    if (!enabled || !event.dataTransfer || isClaimedFileDrop(event)) return;
    const { files, folders } = filesFromTransfer(event.dataTransfer); // 이벤트 안에서 동기로
    if (files.length > 0 || folders > 0) onDrop(files, folders);
  };
  return [["dragenter", onDragEnter], ["dragover", onDragOver], ["dragleave", onDragLeave], ["drop", onDropEvent]];
}
