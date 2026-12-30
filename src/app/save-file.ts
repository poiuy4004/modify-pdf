// 브라우저에서 파일 저장: Blob URL 을 만든 임시 링크의 download 로 저장한다(브라우저가 정한 내려받기 폴더로).
// showSaveFilePicker 는 Chromium 전용이라 쓰지 않는다.
// Blob URL 은 클릭 직후 바로 해제하면 일부 브라우저에서 내려받기가 시작되기 전에 끊길 수 있어, 지연을 두고 해제한다.
// 40초는 FileSaver.js(eligrey, saveAs 의 download 속성 경로)가 쓰는 값이다. 해제 전까지는 Blob 이 메모리에 남으므로
// 만든 URL 을 모두 세어(pendingBlobUrls) 새지 않는지 확인할 수 있게 한다.
// 문서를 닫거나 다른 문서로 바꿀 때도 남은 URL 을 앞당겨 해제하지 않는다: 그 URL 은 이미 브라우저에 넘긴 내려받기라
// 저장 창이 떠 있거나 파일을 쓰는 중일 수 있고, 앞당겨 끊으면 그 내려받기가 실패한다. 편집 전 문서는 원본 Blob 을
// 그대로 넘기므로(download.ts) 새 사본이 생기지 않아, 40초 동안 붙잡히는 것은 엔진이 새로 만든 결과뿐이다.

export type SaveFile = (blob: Blob, name: string) => void;

export const REVOKE_DELAY_MS = 40_000;

const pending = new Set<string>();

/** 아직 해제하지 않은 Blob URL 수(시험·확인용) */
export function pendingBlobUrls(): number {
  return pending.size;
}

function revoke(url: string): void {
  if (!pending.delete(url)) return;
  URL.revokeObjectURL(url);
}

export const browserSave: SaveFile = (blob, name) => {
  const url = URL.createObjectURL(blob);
  pending.add(url);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.rel = "noopener";
    link.hidden = true;
    document.body.append(link); // 문서에 붙여야 클릭을 받는 브라우저가 있다
    link.click();
    link.remove();
  } catch (e) {
    revoke(url);
    throw e;
  }
  setTimeout(() => revoke(url), REVOKE_DELAY_MS);
};
