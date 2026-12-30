import type { ShortcutAction } from "../app/shortcuts.ts";
import { openFilePicker } from "./file-picker.ts";
import { PLATFORM } from "./platform.ts";
import { useShortcuts } from "./useShortcuts.ts";

const ONLY_OPEN: readonly ShortcutAction[] = ["open"];
const open = () => void openFilePicker();

/**
 * Ctrl/⌘+O: 화면에 있는 파일 선택 버튼을 누른다(첫 화면·오류 화면의 [파일 선택], 편집 화면의 [다른 파일 열기]).
 * 브라우저의 "파일 열기"는 탭에서 PDF 를 열어 앱을 떠나므로, 누를 버튼이 없는 때(읽는 중·대화상자)에도 기본 동작은 막는다.
 */
export function useOpenShortcut(enabled: boolean): void {
  useShortcuts(enabled, PLATFORM, open, { only: ONLY_OPEN });
}
