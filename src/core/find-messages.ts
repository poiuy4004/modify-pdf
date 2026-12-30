// 찾기 막대의 문구(스펙 4.3·4.4). 화면 문구와 보조기기 알림(앱의 공용 상태 알림 영역 하나로만 — 막대 안의 개수는
// 알림 영역이 아니라서 같은 말을 두 번 읽지 않는다)을 같은 상태에서 만든다.

export interface FindSummary {
  query: string;
  status: "idle" | "searching" | "done";
  count: number;
  current: number | null;
  truncated: boolean;
  failedPages: number;
  textPages: number;
  /** 찾는 중 Esc 로 멈췄다(status 는 done) */
  stopped: boolean;
  searchedPages: number;
  /** 가린 쪽을 건너뛴 안내 문구(5단계 B1 과제 10 — 화면이 redact-text 로 만들어 넘긴다). 없거나 "" 면 없음 */
  skippedNote?: string;
  /** 이 판이 편집 뒤에 다시 찾은 것이면 그 편집 알림 문구 — 다 찾았다는 알림 앞에 이어 붙인다(없거나 "" 면 붙이지 않음) */
  lead?: string;
}

const num = (n: number) => n.toLocaleString("ko-KR");

/** "3 / 27", 상한이면 "3 / 10,000건 이상". 일치가 없으면 "" */
export function findCountText(f: FindSummary): string {
  if (f.query.trim() === "" || f.count === 0) return "";
  const total = f.truncated ? `${num(f.count)}건 이상` : num(f.count);
  return `${f.current === null ? "–" : num(f.current + 1)} / ${total}`;
}

/** 막대 아래 안내. 다 찾은 뒤에만(찾는 중에는 진행 문구) */
export function findMessage(f: FindSummary): { text: string; retry: boolean } | null {
  if (f.status !== "done") return null;
  if (f.stopped) return { text: `찾기를 멈췄습니다(${num(f.searchedPages)}쪽 살펴봄)`, retry: true };
  const skipped = f.skippedNote !== undefined && f.skippedNote !== "" ? f.skippedNote : null;
  // 읽기 실패와 가린 쪽 건너뜀이 함께면 둘 다(다시 시도는 읽기 실패를 풀 수 있다 — 과제 10 수정 1, 검토 Minor 5)
  if (f.failedPages > 0) return { text: skipped === null ? "일부 쪽을 읽지 못했습니다" : `일부 쪽을 읽지 못했습니다. ${skipped}`, retry: true };
  // 찾기를 다시 해도 가린 쪽의 미리보기가 생기지 않으므로 다시 시도는 두지 않는다. 일치가 있어도 알린다(찾지 않은 쪽이 있다)
  if (skipped !== null) return { text: skipped, retry: false };
  if (f.count > 0) return null;
  return { text: f.textPages === 0 ? "글자 정보가 없는 문서입니다" : "찾는 내용이 없습니다", retry: false };
}

/** 찾는 동안의 진행 문구: "12쪽 / 전체 777쪽 찾는 중" */
export function findProgressText(searchedPages: number, pageCount: number): string {
  return `${num(searchedPages)}쪽 / 전체 ${num(pageCount)}쪽 찾는 중`;
}

/** 다 찾았을 때 보조기기에 읽힐 문구(찾는 중에는 "") */
/** 다음·이전으로 옮긴 뒤의 알림: 「27건 가운데 3번째」(current 는 0부터) */
export function findPositionText(count: number, current: number): string {
  return `${count.toLocaleString("ko-KR")}건 가운데 ${(current + 1).toLocaleString("ko-KR")}번째`;
}

export function findAnnouncement(f: FindSummary): string {
  if (f.status !== "done") return "";
  // 편집 알림이 상태 알림에 들어간 직후 찾기 결과가 덮으면 낭독기가 편집 문구를 읽지 못할 수 있어 함께 읽는다
  if (f.lead !== undefined && f.lead !== "") return `${f.lead}. ${findAnnouncement({ ...f, lead: "" })}`;
  if (f.stopped) return `찾기를 멈췄습니다. ${f.count === 0 ? "찾은 곳이 없습니다." : `${num(f.count)}건을 찾았습니다.`}`;
  const failed = (f.failedPages > 0 ? " 일부 쪽을 읽지 못했습니다." : "") + (f.skippedNote !== undefined && f.skippedNote !== "" ? ` ${f.skippedNote}.` : "");
  if (f.count === 0) return `${findMessage(f)?.text ?? "찾는 내용이 없습니다"}.`;
  if (f.truncated) return `${num(f.count)}건 이상을 찾았습니다. ${num(f.count)}건까지만 보입니다.${failed}`;
  return `${num(f.count)}건을 찾았습니다.${failed}`;
}

/** 찾기 막대를 열 때의 선택 상태(ui/useFindInput 이 DOM 에서 잰다) */
export interface SelectionLike {
  text: string;
  /** 선택의 시작·끝 노드가 문서 영역의 글자층 안인가 */
  anchorInText: boolean;
  focusInText: boolean;
  /** 포커스가 입력란·편집 가능한 곳에 있다(그 안의 선택도 getSelection 에 잡힌다 — 쪽 번호 "12") */
  activeInEntry: boolean;
}

/** 열 때 검색어로 채울 선택 글: 문서 글자층 안의 선택이고 입력란에 포커스가 없을 때만. 아니면 null */
export function pickSelectionQuery(sel: SelectionLike): string | null {
  if (sel.activeInEntry || !sel.anchorInText || !sel.focusInText) return null;
  return queryFromSelection(sel.text);
}

/** 선택한 글을 검색어로 채울 만한가(브라우저 관례): 한 줄이고 비어 있지 않으며 200자 이하. 아니면 null */
export function queryFromSelection(text: string): string | null {
  if (text.length > 200 || /[\r\n]/.test(text) || text.trim() === "") return null;
  return text.trim();
}
