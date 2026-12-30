// 쪽 미리보기의 상태 알림을 문서 하나의 낭독 영역으로 모은다(최종 검토 B.M3).
// 전에는 쪽마다 role=status 자리를 하나씩 두어 144쪽 문서에 145개가 생겼다. 자리를 쪽마다 없애면 "내용을 담고 새로 생긴 라이브 영역은
// 읽히지 않는" 문제(과제 10 수정 1회차 — preview-wait.ts previewNoteParts 주석)가 다시 생기므로, 늘 있는 영역 하나(PreviewStatusRegion)를
// 두고 쪽은 자기 글만 여기 올린다. 글이 없는 쪽은 빠지고, 같은 글은 한 번만 읽는다.
export interface StatusHub {
  set(key: string, text: string): void;
  remove(key: string): void;
  /** 모은 글(빈 글은 빼고 같은 글은 한 번, 올린 차례로) */
  text(): string;
  subscribe(listener: () => void): () => void;
}

export function createStatusHub(): StatusHub {
  const texts = new Map<string, string>();
  const listeners = new Set<() => void>();
  let joined = "";
  const changed = () => {
    joined = [...new Set([...texts.values()])].join(" ");
    for (const l of [...listeners]) l();
  };
  const remove = (key: string) => {
    if (texts.delete(key)) changed();
  };
  return {
    set(key, text) {
      if (text === "") return remove(key);
      if (texts.get(key) === text) return;
      texts.set(key, text);
      changed();
    },
    remove,
    text: () => joined,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** 문서 영역의 쪽들이 함께 쓰는 것(문서 영역은 한 번에 하나다) */
export const previewStatusHub: StatusHub = createStatusHub();
