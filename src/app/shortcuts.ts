// 키보드 단축키: 키 조합 → 동작 표와 순수 판별 함수. DOM 에 기대지 않는다(이벤트 비슷한 값만 받는다).
// 뒤 과제는 ShortcutAction 에 동작을 더하고 SHORTCUTS 에 줄을 더한다.
// 듣는 쪽(언제 가로채지 않을지 — 입력란·대화상자)은 ui/useShortcuts.ts 가 정한다. 입력란 안에서는 inTextEntry 가 참인
// 줄만 가로챈다(worksInTextEntry).

export type ShortcutAction =
  | "zoom-in" | "zoom-out" | "zoom-reset" | "find" | "find-next" | "find-prev" | "undo" | "redo" | "download" | "open"
  | "rotate-left" | "rotate-right" | "line-edit" | "replace";
export type Platform = "mac" | "other";

/** KeyboardEvent 에서 판별에 쓰는 값만 */
export interface KeyLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export interface ShortcutDef {
  action: ShortcutAction;
  /** event.key 로 맞출 값(자판 배치를 따른다) */
  keys: readonly string[];
  /** event.key 가 글자를 주지 않을 때(한글 입력기의 "Process"·한글 자모 등) 맞출 물리 키 */
  codes: readonly string[];
  /** Shift: true = 눌려야, false = 안 눌려야, "any" = 상관없음 */
  shift: boolean | "any";
  /** 제목(title)에 보일 키 표기. 수정 키 뒤에 붙는다 */
  hint: string;
  /** 이 플랫폼에서만 쓰는 줄(예: 다시 실행 — mac 은 ⌘⇧Z, 그 밖은 Ctrl+Y 도). 없으면 모든 플랫폼 */
  platform?: Platform;
  /** 입력란에 포커스가 있어도 가로챈다(찾기 입력란 안의 Ctrl/⌘+F·G — 브라우저 관례). 없으면 입력란에 맡긴다 */
  inTextEntry?: boolean;
  /** 대화상자가 열려 있으면 동작은 하지 않되 브라우저 기본 동작은 막는다(Ctrl/⌘+S 의 "페이지 저장") */
  swallowInDialog?: boolean;
  /** 입력란 안에서는 동작하지 않되 브라우저 기본 동작은 막는다(mac 의 ⌘[ 는 브라우저 "뒤로 가기" — 편집 중인 앱을 떠나지 않게) */
  swallowInTextEntry?: boolean;
  /** 수정 키 없이 누르는 기능 키(F3). Ctrl·⌘·Alt 가 섞이면 아니다 */
  bare?: boolean;
  /**
   * Alt(⌥)도 눌려야 하는 줄(4단계 B 계획 D19 — mac 의 ⌥⌘F). 없으면 Alt 가 눌리면 맞지 않는다. ⌥ 를 누르면 key 가 다른 글자(예 "ƒ")가 되므로
   * 이 줄은 key 가 ASCII 가 아니면 물리 키(codes)로 맞춘다
   */
  alt?: boolean;
}

// 수정 키(mac 은 ⌘, 그 밖은 Ctrl)는 모든 줄에 공통이다.
// zoom-in 은 Shift 상관없음: "+" 는 대개 Shift+= 로 친다. 숫자패드 +·− 는 key 가 "+"·"−" 로 온다.
export const SHORTCUTS: readonly ShortcutDef[] = [
  { action: "zoom-in", keys: ["+", "="], codes: ["Equal", "NumpadAdd"], shift: "any", hint: "+" },
  { action: "zoom-out", keys: ["-", "_"], codes: ["Minus", "NumpadSubtract"], shift: "any", hint: "−" },
  { action: "zoom-reset", keys: ["0"], codes: ["Digit0", "Numpad0"], shift: false, hint: "0" },
  // 찾기: 브라우저 자체 찾기(Ctrl/⌘+F)를 가로챈다 — 문서가 없거나 대화상자가 열려 있으면 가로채지 않는다(useShortcuts)
  { action: "find", keys: ["f", "F"], codes: ["KeyF"], shift: false, hint: "F", inTextEntry: true },
  { action: "find-next", keys: ["g", "G"], codes: ["KeyG"], shift: false, hint: "G", inTextEntry: true },
  { action: "find-prev", keys: ["g", "G"], codes: ["KeyG"], shift: true, hint: "G", inTextEntry: true },
  // F3 / Shift+F3: Windows 관례의 다음·이전. mac 에서도 해가 없어 가리지 않는다(표기는 위 Ctrl/⌘+G 줄)
  { action: "find-next", keys: ["F3"], codes: ["F3"], shift: false, hint: "F3", inTextEntry: true, bare: true },
  { action: "find-prev", keys: ["F3"], codes: ["F3"], shift: true, hint: "F3", inTextEntry: true, bare: true },
  // 실행 취소·다시 실행(과제 14): 입력란 안에서는 입력란의 실행 취소(브라우저 기본)에 맡긴다
  { action: "undo", keys: ["z", "Z"], codes: ["KeyZ"], shift: false, hint: "Z" },
  { action: "redo", keys: ["z", "Z"], codes: ["KeyZ"], shift: true, hint: "Z" },
  { action: "redo", keys: ["y", "Y"], codes: ["KeyY"], shift: false, hint: "Y", platform: "other" },
  // 내려받기: 브라우저의 "페이지 저장"을 가로챈다. 문서가 없으면 가로채지 않는다(useShortcuts). 입력란 안에서도 동작
  { action: "download", keys: ["s", "S"], codes: ["KeyS"], shift: false, hint: "S", inTextEntry: true, swallowInDialog: true },
  // 다른 파일 열기(과제 14 수정 1차): 브라우저의 "파일 열기"(탭에서 파일을 열어 앱을 떠난다)를 대신한다. 첫 화면에서도,
  // 입력란 안에서도 동작하고, 대화상자가 열려 있으면 삼킨다. 듣는 쪽은 App(ui/useOpenShortcut) 하나다
  { action: "open", keys: ["o", "O"], codes: ["KeyO"], shift: false, hint: "O", inTextEntry: true, swallowInDialog: true },
  // 쪽 회전(2단계 스펙 4.1): Shift 없이. 입력란 안·대화상자에서는 돌리지 않고, mac 의 ⌘[ ⌘] (브라우저 뒤로·앞으로)만 막는다
  { action: "rotate-left", keys: ["["], codes: ["BracketLeft"], shift: false, hint: "[", swallowInDialog: true, swallowInTextEntry: true },
  { action: "rotate-right", keys: ["]"], codes: ["BracketRight"], shift: false, hint: "]", swallowInDialog: true, swallowInTextEntry: true },
  // 글 고치기(4단계 A 과제 12, 계획 D18): 수정 키 없는 F2. 입력란 안에서는 듣지 않는다 — 줄 층 단추 위의 F2(그 줄로 들어가기)는 줄 층이
  // 먼저 받아 막는다(line-layer-keys.ts — 막힌 이벤트는 shortcutDecision 이 건너뛴다)
  { action: "line-edit", keys: ["F2"], codes: ["F2"], shift: false, hint: "F2", bare: true },
  // 찾아 바꾸기(4단계 B 과제 11, 계획 D19): mac 이 아닌 곳 Ctrl+H, mac 은 ⌥⌘F(⌘H 는 macOS 의 "가리기"라 페이지가 받지 못한다).
  // 찾기 입력란 안에서도 연다(Ctrl/⌘+F 와 같다)
  { action: "replace", keys: ["h", "H"], codes: ["KeyH"], shift: false, hint: "H", platform: "other", inTextEntry: true },
  { action: "replace", keys: ["f", "F", "ƒ"], codes: ["KeyF"], shift: false, alt: true, hint: "F", platform: "mac", inTextEntry: true },
];

/** event.key 가 쓸 만한 글자인가. 아니면(입력기 처리 중·한글·알 수 없음) 물리 키(code)로 판별한다 */
function keyIsUsable(key: string): boolean {
  if (key === "Process" || key === "Unidentified" || key === "Dead") return false;
  return !(key.length === 1 && key.charCodeAt(0) > 0x7f && /\p{Script=Hangul}/u.test(key));
}

/** 수정 키: Alt 는 줄이 alt 를 가질 때만 눌려야 하고, 아니면 눌리지 않아야 한다(사전 검토 I8). 그 밖은 mac ⌘ 만, 그 밖 Ctrl 만 */
function modifierMatches(e: KeyLike, platform: Platform, def: ShortcutDef): boolean {
  if (e.altKey !== (def.alt === true)) return false;
  return platform === "mac" ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
}

/** ⌥ 줄의 key: ASCII 글자일 때만 key 로 맞춘다(⌥ 가 만든 "ƒ"·"Ï" 등은 자판마다 달라 물리 키로) */
function keyIsUsableWithAlt(key: string): boolean {
  return keyIsUsable(key) && key.length === 1 && key.charCodeAt(0) < 0x80;
}

/** table 은 시험용(기본은 SHORTCUTS) */
export function matchShortcut(e: KeyLike, platform: Platform, table: readonly ShortcutDef[] = SHORTCUTS): ShortcutAction | null {
  const bare = !e.ctrlKey && !e.metaKey && !e.altKey;
  for (const def of table) {
    if (def.bare === true ? !bare : !modifierMatches(e, platform, def)) continue;
    if (def.platform !== undefined && def.platform !== platform) continue;
    if (def.shift !== "any" && def.shift !== e.shiftKey) continue;
    const byKey = def.alt === true ? keyIsUsableWithAlt(e.key) || def.keys.includes(e.key) : keyIsUsable(e.key);
    if (byKey ? def.keys.includes(e.key) : def.codes.includes(e.code)) return def.action;
  }
  return null;
}

/**
 * 버튼 제목에 붙일 단축키 표기: mac "⌘+"·"⇧⌘G"·"⌥⌘F", 그 밖 "Ctrl++"·"Shift+Ctrl+G". 수정 키 없는 기능 키(bare)는 키 이름만("F2").
 * 그 플랫폼의 첫 줄을 쓴다(없으면 "")
 */
export function shortcutHint(action: ShortcutAction, platform: Platform, table: readonly ShortcutDef[] = SHORTCUTS): string {
  const def = table.find((d) => d.action === action && (d.platform === undefined || d.platform === platform));
  if (def === undefined) return "";
  const shift = def.shift === true ? (platform === "mac" ? "⇧" : "Shift+") : "";
  if (def.bare === true) return `${shift}${def.hint}`;
  // mac 은 ⌥⇧⌘ 차례(Apple 표기 관례), 그 밖은 "Shift+Ctrl+Alt+"
  const alt = def.alt === true ? (platform === "mac" ? "⌥" : "Alt+") : "";
  return platform === "mac" ? `${alt}${shift}⌘${def.hint}` : `${shift}Ctrl+${alt}${def.hint}`;
}

/** 붙여넣기 단축키 표기(브라우저 기본 동작이라 SHORTCUTS 표에는 없다). 도구 모음 제목과 같은 꼴: mac "⌘V", 그 밖 "Ctrl+V" */
export function pasteHint(platform: Platform): string {
  return platform === "mac" ? "⌘V" : "Ctrl+V";
}

/** 입력란에 포커스가 있어도 가로챌 동작인가 */
export function worksInTextEntry(action: ShortcutAction, table: readonly ShortcutDef[] = SHORTCUTS): boolean {
  return table.some((d) => d.action === action && d.inTextEntry === true);
}

/** shortcutDecision 의 상황. only·except: 듣는 쪽이 여럿일 때 이 듣는 쪽이 맡은 동작만 판단한다(나머지는 손대지 않음) */
export interface DecisionContext {
  dialogOpen: boolean;
  inTextEntry: boolean;
  /**
   * 포커스가 글 실행 취소를 가진 자리에 있는가(ui/text-entry.ts ownsTextUndo). 실행 취소·다시 실행만 이것으로 판단한다 — 체크박스처럼
   * inTextEntry 지만 글을 받지 않는 자리에서는 앱이 맡는다(4단계 C 최종 수정 1). 없으면 inTextEntry 를 따른다
   */
  inTextUndo?: boolean;
  only?: readonly ShortcutAction[];
  except?: readonly ShortcutAction[];
}

/** shortcutDecision 이 보는 키 이벤트 값 */
export interface KeyEventLike extends KeyLike {
  defaultPrevented: boolean;
  isComposing: boolean;
}

/**
 * 창 전체 단축키의 판단(ui/useShortcuts 가 그대로 따른다). null = 손대지 않음(브라우저·입력란에 맡김).
 * run 이 null 이면 기본 동작만 막는다(대화상자가 열린 채 Ctrl/⌘+S).
 * 가로채지 않는 때: 다른 곳이 이미 막은 이벤트, 한글 조합 중, 대화상자(swallowInDialog 줄만 막기), 입력란(inTextEntry 줄만,
 * swallowInTextEntry 줄은 막기만). 실행 취소·다시 실행의 "입력란"은 글 실행 취소를 가진 자리(ctx.inTextUndo)다.
 */
export function shortcutDecision(e: KeyEventLike, platform: Platform, ctx: DecisionContext): { run: ShortcutAction | null; prevent: true } | null {
  if (e.defaultPrevented || e.isComposing) return null;
  const action = matchShortcut(e, platform);
  if (action === null) return null;
  if (ctx.only !== undefined && !ctx.only.includes(action)) return null;
  if (ctx.except !== undefined && ctx.except.includes(action)) return null;
  if (ctx.dialogOpen) return swallowsInDialog(action) ? { run: null, prevent: true } : null;
  const inEntry = action === "undo" || action === "redo" ? (ctx.inTextUndo ?? ctx.inTextEntry) : ctx.inTextEntry;
  if (inEntry && !worksInTextEntry(action)) return swallowsInTextEntry(action) ? { run: null, prevent: true } : null;
  return { run: action, prevent: true };
}

/** 입력란 안에서 브라우저 기본 동작만 막을 동작인가 */
export function swallowsInTextEntry(action: ShortcutAction, table: readonly ShortcutDef[] = SHORTCUTS): boolean {
  return table.some((d) => d.action === action && d.swallowInTextEntry === true);
}

/** 대화상자가 열려 있을 때 브라우저 기본 동작만 막을 동작인가 */
export function swallowsInDialog(action: ShortcutAction, table: readonly ShortcutDef[] = SHORTCUTS): boolean {
  return table.some((d) => d.action === action && d.swallowInDialog === true);
}

/** 플랫폼 문자열로 판별: "MacIntel"(navigator.platform), "macOS"(userAgentData.platform) */
export function detectPlatform(platform: string): Platform {
  return /^mac/i.test(platform) ? "mac" : "other";
}

/** navigator 에서 판별에 쓰는 값만 */
export interface NavigatorLike {
  userAgentData?: { platform?: string };
  platform?: string;
  userAgent?: string;
}

/**
 * userAgentData.platform(Chromium 계열) → navigator.platform(폐기 예정이지만 Firefox·Safari 에 있음) → userAgent 의
 * "Macintosh"·"Mac OS X" 순서로 본다. 비어 있는 값은 건너뛴다.
 */
export function platformFromNavigator(nav: NavigatorLike): Platform {
  const uaData = nav.userAgentData?.platform;
  if (uaData) return detectPlatform(uaData);
  if (nav.platform) return detectPlatform(nav.platform);
  return /Macintosh|Mac OS X/.test(nav.userAgent ?? "") ? "mac" : "other";
}
