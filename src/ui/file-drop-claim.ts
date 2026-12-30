// 파일 끌어 놓기 사건의 "맡음" 표시(과제 12). 썸네일 패널이 자기 위에 놓인 파일을 끼워 넣기로 받으면 그 사건을 맡았다고 적고,
// 창 전체의 놓기(useFileDrop — 1단계의 "놓으면 그 파일을 연다")는 맡은 사건을 건너뛴다. 사건은 패널 → 창 순서로 거품처럼 올라오므로
// 패널이 먼저 적는다. 맡은 dragover 는 패널이 놓기 효과(copy·none)를 정하고 창이 덮어쓰지 않는다.
const claimed = new WeakSet<Event>();

export function claimFileDrop(event: Event): void {
  claimed.add(event);
}

export function isClaimedFileDrop(event: Event): boolean {
  return claimed.has(event);
}

/** 끄는 것이 파일인가(쪽 끌기·글자 끌기는 아니다) */
export function hasDraggedFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes("Files") ?? false;
}
