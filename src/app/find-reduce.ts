// 찾기 상태와 전이(과제 13). 검색 실행은 viewer/find-search.ts 가 하고 결과를 쪽마다 find-page 로 넣는다.
// 판 번호(run): 검색어가 바뀌거나 다시 시도·열기·닫기 때마다 올린다. 앞 판의 늦은 결과는 run 이 달라 버린다.
// matches 는 문서 순서다. 검색은 현재 쪽부터 끝까지, 그다음 처음부터 돌므로 앞 쪽 결과가 나중에 오면 앞에 끼우고
// 현재 번호(current)를 그만큼 민다(같은 일치를 계속 가리킨다).
// 드러내기(reveal): 현재 일치로 화면을 옮겨 달라는 요청 번호. 사용자가 스스로 문서를 움직이면(find-user-scroll — 휠·스크롤
// 막대·스크롤 키·터치·썸네일·쪽 번호 이동) 기다리던 요청을 버리고(settled = reveal), 이번 판에서 첫 결과가 와도 현재로
// 삼아 옮기지 않는다(follow 거짓 — 브라우저 찾기처럼 보던 곳을 빼앗지 않는다). 다음·이전은 새 요청을 만든다.
// 4단계 B 과제 11: 바꾸기 줄(replace — 보이는가, replacement — 바꿀 말. 검색어처럼 창을 닫아도 기억한다)과 [바꾸기] 뒤 다음 일치(계획 D30 — resume:
// [바꾸기]가 넣은 line-set 이 refind 로 다시 찾기를 시작하므로 곧바로 find-move 를 보내면 다시 찾기와 겨룬다. 바꾼 일치의 자리를 두었다가 다시 찾기가
// 끝날 때 그 자리 이상인 첫 일치를 현재로 삼는다. 그 사이 사용자가 옮기면(find-move) 버린다).
import { nextMatchIndex, prepareQuery, type ItemPos, type Match } from "../core/find.ts";

export interface FindState {
  readonly open: boolean;
  /** 입력한 그대로(막대를 다시 열면 채운다). 찾을 때는 prepareQuery 결과를 쓴다 */
  readonly query: string;
  readonly status: "idle" | "searching" | "done";
  readonly matches: Match[];
  readonly current: number | null;
  readonly searchedPages: number;
  /** 일치가 상한(MAX_FIND_MATCHES)에 닿아 멈췄다 */
  readonly truncated: boolean;
  /** 글자를 읽지 못한 쪽 수(다시 시도로 처음부터) */
  readonly failedPages: number;
  /** 미리보기가 없어 찾지 않은 가린 쪽 수(5단계 B1 과제 10 — 원본 글로 찾지 않는다) */
  readonly redactSkipped: number;
  /** 읽은 쪽 가운데 글자가 있는 쪽 수(다 읽고 0 이면 "글자 정보가 없는 문서") */
  readonly textPages: number;
  readonly run: number;
  /** 현재 일치로 화면을 옮겨 달라는 요청 번호(바뀔 때마다 한 번) */
  readonly reveal: number;
  /** 입력란에 포커스를 달라는 요청 번호(Ctrl/⌘+F·찾기 버튼으로 열 때마다) */
  readonly focus: number;
  /**
   * 사용자가 다음·이전으로 옮긴 횟수(새 판에서도 이어진다). 「27건 가운데 3번째」 알림은 이 값이 바뀔 때만 읽는다 — 첫 결과가
   * 저절로 현재가 되는 것(드러내기만 오른다)과 가르기 위해서다(최종 검토 Minor 1: 편집 뒤 현재가 없는 판에서의 첫 ⌘G)
   */
  readonly moves: number;
  /** 이 번호까지의 드러내기는 사용자가 움직여 버렸다(revealPending) */
  readonly settled: number;
  /** 이번 판의 첫 결과를 현재로 삼아 옮긴다(검색 시작 뒤 사용자가 움직이면 거짓) */
  readonly follow: boolean;
  /** 찾는 중 Esc 로 멈췄다(status 는 done, 결과는 그대로) */
  readonly stopped: boolean;
  /** 편집 뒤에 다시 찾는 판이면 그 편집 알림 문구(다 찾았다는 알림 앞에 이어 읽는다 — edit-reduce.ts). 새 판마다 "" 로 */
  readonly lead: string;
  /** 바꾸기 줄이 보이는가(과제 11) */
  readonly replace: boolean;
  /** 바꿀 말(입력한 그대로) */
  readonly replacement: string;
  /** 포커스 요청(focus)이 바꿀 말 칸으로 가는가(find-replace-open 이면 참, find-open 이면 거짓) */
  readonly focusReplace: boolean;
  /** D30: 다시 찾기가 끝나면 이 자리(보기 쪽 차례·시작) 이상인 첫 일치를 현재로 */
  readonly resume: { readonly page: number; readonly start: ItemPos } | null;
}

export type FindAction =
  | { type: "find-open" }
  | { type: "find-close" }
  | { type: "find-query"; query: string }
  | { type: "find-retry" }
  | { type: "find-page"; run: number; page: number; matches: Match[]; hasText: boolean }
  | { type: "find-page-failed"; run: number; page: number }
  | { type: "find-page-skipped"; run: number; page: number }
  | { type: "find-done"; run: number; truncated: boolean }
  | { type: "find-move"; dir: 1 | -1; fromPage: number }
  | { type: "find-stop" }
  | { type: "find-user-scroll" }
  | { type: "find-replace-open" }
  | { type: "find-replace-close" }
  | { type: "find-replacement"; replacement: string }
  | { type: "find-resume"; page: number; start: ItemPos }
  | { type: "find-reveal" };

// FindAction 에 종류가 늘면 satisfies 가 여기 빠진 것을 타입 오류로 알린다(최종 검토 F11: 이름 앞머리 "find-" 로 가리면
// 다른 동작이 그 이름으로 생겼을 때 조용히 찾기 리듀서로 갔다)
const FIND_TYPES = {
  "find-open": true, "find-close": true, "find-query": true, "find-retry": true, "find-page": true,
  "find-page-failed": true, "find-page-skipped": true, "find-done": true, "find-move": true, "find-stop": true, "find-user-scroll": true,
  "find-replace-open": true, "find-replace-close": true, "find-replacement": true, "find-resume": true, "find-reveal": true,
} as const satisfies Record<FindAction["type"], true>;

export function isFindAction(action: { type: string }): action is FindAction {
  return Object.hasOwn(FIND_TYPES, action.type);
}

export const initialFind: FindState = {
  open: false,
  query: "",
  status: "idle",
  matches: [],
  current: null,
  searchedPages: 0,
  truncated: false,
  failedPages: 0,
  redactSkipped: 0,
  textPages: 0,
  run: 0,
  reveal: 0,
  moves: 0,
  focus: 0,
  settled: 0,
  follow: true,
  stopped: false,
  lead: "",
  replace: false,
  replacement: "",
  focusReplace: false,
  resume: null,
};

/** 아직 처리할 드러내기 요청이 있는가(사용자가 움직여 버리지 않았다) */
export function revealPending(s: FindState): boolean {
  return s.reveal > s.settled;
}

/** 결과를 비우고 새 판을 시작한다. 찾을 검색어가 없거나 막대가 닫혀 있으면 쉬는 상태 */
function restart(s: FindState, query: string, open: boolean): FindState {
  const status = open && prepareQuery(query) !== "" ? "searching" : "idle";
  return {
    ...initialFind, open, query, status, run: s.run + 1, reveal: s.reveal, moves: s.moves, focus: s.focus, settled: s.settled,
    replace: s.replace, replacement: s.replacement, focusReplace: s.focusReplace,
  };
}

/** 쪽 결과 끼우기: 문서 순서 자리(쪽 번호 이분 탐색) */
function insertPage(s: FindState, page: number, found: readonly Match[], hasText: boolean): FindState {
  let lo = 0;
  let hi = s.matches.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((s.matches[mid]?.page ?? 0) < page) lo = mid + 1;
    else hi = mid;
  }
  const matches = found.length === 0 ? s.matches : [...s.matches.slice(0, lo), ...found, ...s.matches.slice(lo)];
  let { current, reveal } = s;
  if (current === null && found.length > 0 && s.follow) {
    current = lo;
    reveal += 1;
  } else if (current !== null && lo <= current) current += found.length;
  return { ...s, matches, current, reveal, searchedPages: s.searchedPages + 1, textPages: s.textPages + (hasText ? 1 : 0) };
}

/** (쪽, 시작) 차례로 a 가 b 앞인가 */
function before(a: { page: number; start: ItemPos }, b: { page: number; start: ItemPos }): boolean {
  if (a.page !== b.page) return a.page < b.page;
  return a.start.item !== b.start.item ? a.start.item < b.start.item : a.start.offset < b.start.offset;
}

/** D30: resume 이상인 첫 일치(없으면 첫 일치, 일치가 없으면 null)를 현재로 삼고 드러낸다 */
function resumeAt(s: FindState, at: NonNullable<FindState["resume"]>): FindState {
  if (s.matches.length === 0) return { ...s, current: null, resume: null };
  const i = s.matches.findIndex((m) => !before(m, at));
  return { ...s, current: i < 0 ? 0 : i, reveal: s.reveal + 1, resume: null };
}

/** 창을 연다(이미 열렸으면 포커스만 다시). toReplace = 바꿀 말 칸으로 포커스 */
function openBar(s: FindState, toReplace: boolean): FindState {
  const base = s.open ? s : restart(s, s.query, true);
  return { ...base, focus: s.focus + 1, focusReplace: toReplace, replace: base.replace || toReplace };
}

function finish(s: FindState, truncated: boolean): FindState {
  const done: FindState = { ...s, status: "done", truncated };
  return s.resume === null ? done : resumeAt(done, s.resume);
}

export function reduceFind(s: FindState, a: FindAction): FindState {
  switch (a.type) {
    case "find-open":
      return openBar(s, false);
    case "find-replace-open":
      return openBar(s, true);
    case "find-replace-close":
      return s.replace ? { ...s, replace: false } : s;
    case "find-replacement":
      return a.replacement === s.replacement ? s : { ...s, replacement: a.replacement };
    case "find-resume": {
      if (!s.open) return s;
      const at = { page: a.page, start: a.start };
      return s.status === "searching" ? { ...s, resume: at } : resumeAt(s, at);
    }
    case "find-reveal":
      // [바꾸기]가 화면 밖(글자층이 내려간 쪽)의 지금 일치를 바꾸려 할 때 그 곳을 다시 보인다(과제 11 수정 1 I1)
      return s.open && s.current !== null ? { ...s, reveal: s.reveal + 1 } : s;
    case "find-close":
      return s.open ? { ...restart(s, s.query, false), replace: false } : s;
    case "find-query":
      if (a.query === s.query) return s;
      // 접으면 같은 검색어(끝에 공백만 붙임·대소문자만 바꿈)면 진행 중이거나 끝난 결과를 그대로 둔다
      if (s.status !== "idle" && prepareQuery(a.query) === prepareQuery(s.query)) return { ...s, query: a.query };
      return restart(s, a.query, s.open);
    case "find-retry":
      return s.open ? restart(s, s.query, true) : s;
    case "find-page":
      return a.run === s.run && s.status === "searching" ? insertPage(s, a.page, a.matches, a.hasText) : s;
    case "find-page-failed":
      return a.run === s.run && s.status === "searching" ? { ...s, failedPages: s.failedPages + 1, searchedPages: s.searchedPages + 1 } : s;
    case "find-page-skipped":
      return a.run === s.run && s.status === "searching" ? { ...s, redactSkipped: s.redactSkipped + 1, searchedPages: s.searchedPages + 1 } : s;
    case "find-done":
      return a.run === s.run && s.status === "searching" ? finish(s, a.truncated) : s;
    case "find-move": {
      if (!s.open) return s;
      const next = nextMatchIndex(s.matches, s.current, { page: a.fromPage }, a.dir);
      if (next === null) return s.resume === null ? s : { ...s, resume: null };
      return { ...s, current: next, reveal: s.reveal + 1, moves: s.moves + 1, resume: null };
    }
    case "find-stop":
      // 멈춘 일부 결과에서는 바꾼 자리 다음을 고르지 않는다(resume 버림)
      return s.status === "searching" ? { ...s, status: "done", stopped: true, run: s.run + 1, resume: null } : s;
    case "find-user-scroll":
      return s.settled === s.reveal && !s.follow ? s : { ...s, settled: s.reveal, follow: false };
  }
}

/**
 * 찾기 막대가 열려 있으면 같은 검색어로 처음부터 다시 찾는다(스펙 4.2 — 쪽 차례가 바뀌어 옛 결과의 쪽 자리가 틀린다).
 * 다시 찾은 첫 결과로 화면을 옮기지는 않는다(사용자가 움직인 것과 같게 follow 를 끈다): 편집 뒤에는 보던 자리를 지키는
 * 스크롤 요청(editScroll)이 이겨야 한다. 막대가 닫혀 있으면 그대로. lead = 이 편집의 알림 문구.
 * (2단계 edit-reduce.ts 에 있던 것을 옮겼다 — 개체 commit(object-reduce.ts, 과제 15)도 쓴다)
 */
export function refind(find: FindState, lead: string): FindState {
  const restarted = reduceFind(find, { type: "find-retry" });
  // 다 찾았다는 알림이 편집 알림을 곧바로 덮으면 낭독기가 편집 문구를 놓친다 — 이 판의 결과 알림에 편집 문구를 이어 붙인다
  return restarted === find ? find : { ...reduceFind(restarted, { type: "find-user-scroll" }), lead };
}
