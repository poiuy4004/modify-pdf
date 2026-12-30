import { useEffect } from "react";

// Ctrl/⌘+V 로 붙여넣은 파일을 받는다. 글자 입력란에 붙여넣는 것은 건드리지 않는다.
// 받은 파일의 길은 onFiles 가 정한다(App — 문서가 열려 있고 모두 그림이면 그림 넣기(과제 14, 스크린숏 포함), 아니면 열기).
// 파일이 없는 붙여넣기(앱 개체 토큰·글)는 여기서 건드리지 않는다(useObjectClipboard — 계획 설계 결정 25 의 ①·② 순서).
export function usePasteFiles(enabled: boolean, onFiles: (files: File[]) => void): void {
  useEffect(() => {
    if (!enabled) return;
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea"))) return;
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length === 0) return;
      event.preventDefault();
      onFiles(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [enabled, onFiles]);
}
