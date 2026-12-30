import { platformFromNavigator, type NavigatorLike, type Platform } from "../app/shortcuts.ts";

/** 이 브라우저의 단축키 규칙(mac 은 ⌘, 그 밖은 Ctrl). userAgentData 는 TS DOM 타입에 없어 NavigatorLike 로 읽는다 */
export const PLATFORM: Platform = typeof navigator === "undefined" ? "other" : platformFromNavigator(navigator as Navigator & NavigatorLike);
