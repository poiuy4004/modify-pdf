// 확인 창 「남을 곳」 절의 문구 한 곳(5단계 B3 과제 15 — 계획 D12·D13·D15·D19, GC17·GC29). 입력은 셈·쪽 번호·참거짓뿐이다 —
// 걸린 말·찾은 글은 어떤 문구에도 넣지 않는다(B1 D25′). 줄을 엮는 일은 ui/redact-remnants-view.ts 가 한다.
import { formatCount as num } from "../core/format-count.ts";
import { SCRUB_FLAGS, type RemnantDocSource } from "../core/remnant-report.ts";
import type { Scrubs } from "../core/scrubs.ts";

export const REMNANT_TEXT = {
  title: "남을 곳",
  /** 진행률 바의 이름 — 남은 곳 구간("remnant", D14) */
  phase: "남은 곳 찾기",
  /** 남은 곳 구간에서 10초가 넘으면 */
  slow: "문서의 다른 곳을 찾느라 시간이 걸립니다",
  groupPage: "쪽의 글·그림",
  groupInfo: "문서 정보·XMP",
  groupAlt: "읽기용 대체 글",
  groupFound: "주석·양식 값·책갈피·목적지 이름·쪽 레이블·레이어 이름",
  groupAttach: "첨부 파일·JavaScript",
  markText: "그곳도 가리기 표시",
  markImages: "같은 그림도 가리기 표시",
  docInfo: "문서 정보 지우기",
  altText: "찾은 대체 글 지우기",
  found: "찾은 것 지우기",
  attachments: "첨부 파일 모두 빼기",
  /** 켠 토글 옆 글 */
  willScrub: "적용할 때 지웁니다",
  /** 켠 첨부 토글 옆 글(첨부는 빼는 것 — 고침 1 M9) */
  willRemove: "적용할 때 뺍니다",
  /** 적용할 수 있는 영역이 없는 결과의 토글 옆 글(최종 고침 M-1 — 토글은 aria-disabled) */
  needArea: "적용할 수 있는 영역이 있어야 켤 수 있습니다",
  /** 잠긴 토글 옆 글(D13) */
  locked: "앞서 적용할 때 켰습니다 — 끄려면 실행 취소를 쓰세요",
  /** 목적지 이름이 걸렸을 때(위험 9) */
  destRisk: "목적지 이름을 바꾸면 다른 파일·주소에서 이 이름으로 가는 링크는 작동하지 않습니다",
  scripts: "문서 JavaScript 가 있습니다(내용은 찾지 않았습니다)",
  /** 말이 있고 찾은 곳이 없을 때(최종 고침 I-2 — 찾는 범위를 직접 적는다) */
  empty: "찾은 곳이 없습니다 — 쪽의 글·같은 그림의 다른 그리기·주석·양식 값·책갈피·목적지 이름·쪽 레이블·레이어 이름·문서 정보·XMP·읽기용 대체 글을 찾았습니다",
  missesTitle: "찾지 못했거나 지우지 못한 곳",
  /** 실린 사각형이 모두 그 쪽에 이미 있는 영역과 같다(최종 고침 I-4 — 표시 단추를 두지 않는다) */
  already: "이미 가리기 영역으로 표시했습니다 — 그 영역이 막혔으면 까닭은 위 「적용하지 못하는 영역」에 있습니다",
} as const;

/** 결과 상태 알림에 덧붙이는 남을 곳 묶음 수(최종 고침 M-3 — 셈만, GC29) */
export const remnantStatusText = (groups: number): string => `남을 곳 ${num(groups)}묶음 — 「${REMNANT_TEXT.title}」을 확인하세요`;

/** 가리기 패널의 켠 지우기 줄(최종 고침 M-2 — 이름만, 말은 넣지 않는다). 켠 것이 없으면 null */
export function scrubsOnText(s: Scrubs): string | null {
  const on = SCRUB_FLAGS.filter((f) => s[f]).map((f) => REMNANT_TEXT[f]);
  return on.length === 0 ? null : `켠 지우기: ${on.join("·")} — 내려받을 때 적용합니다(끄려면 실행 취소)`;
}

/** "n곳" — 한도에 걸린 하한이면 "n곳 이상" */
export const places = (n: number, limited = false, unit = "곳"): string => `${num(n)}${unit}${limited ? " 이상" : ""}`;

/** 쪽 번호 목록에 이름을 보일 쪽 수(그 뒤는 "외 n쪽" — 고침 1 M5) */
const PAGE_LIST_MAX = 10;

/** 쪽 번호 목록 "2·5쪽", 많으면 "1·…·10쪽 외 5쪽" */
export const pageList = (nums: readonly number[]): string =>
  `${nums.slice(0, PAGE_LIST_MAX).map(num).join("·")}쪽${nums.length > PAGE_LIST_MAX ? ` 외 ${num(nums.length - PAGE_LIST_MAX)}쪽` : ""}`;

/** 진행률 바의 자세한 값 "남은 곳 찾기 n/N"(n·N 은 전체 기준 — 단계마다 0 으로 되감지 않는다, GC7) */
export const remnantStepProgress = (next: number, total: number): string => `${REMNANT_TEXT.phase} ${num(next)}/${num(total)}`;

/** 표시할 사각형이 있는 쪽이 모두 영역 상한에 찼다(고침 1 M2 — 표시 단추를 두지 않는다. 쪽 번호 — 미뤄 둔 T15 N2) */
export const fullText = (pages: readonly number[]): string => `${pageList(pages)}은 둘 수 있는 가리기 영역 수가 차서 더 표시하지 못합니다 — 그 쪽에서 직접 가려 주세요`;
export const otherPageText = (n: number, pages: readonly number[]): string => `다른 쪽의 같은 글 ${places(n)}(${pageList(pages)})`;
export const samePageText = (n: number, pages: readonly number[]): string => `같은 쪽 영역 밖의 같은 글 ${places(n)}(${pageList(pages)})`;
export const imageDrawText = (n: number, pages: readonly number[]): string => `같은 그림의 다른 그리기 ${places(n)}(${pageList(pages)})`;
export const notesText = (n: number, pages: readonly number[]): string =>
  `직접 쓴 메모에 남음 ${num(n)}개(${pageList(pages)}) — [찾은 것 지우기]는 직접 쓴 메모를 지우지 않습니다. 메모를 고치거나 지워 주세요`;
export const attachText = (n: number, limited: boolean): string => `첨부 파일 ${places(n, limited, "개")}${limited ? "이" : "가"} 있습니다(내용은 찾지 않았습니다)`;

/** 찾지 못한 곳의 줄(GC17 — 셈으로 보인다). 0 인 것은 부르는 쪽이 거른다 */
export const MISS_TEXT = {
  /** 찾을 말이 0(최종 고침 I-2 — GC17: 찾지 않은 것이 "없음"으로 보이지 않게) */
  noTerms: "가린 글에서 찾을 말을 얻지 못해 문서의 다른 곳에서 글을 찾지 않았습니다 — 그림만 가렸거나 가린 글이 두 글자 미만입니다",
  unlocated: (n: number) => `자리를 정하지 못한 그리기 ${places(n)} — 그 쪽에서 직접 가려 주세요`,
  unplaced: (n: number, pages: readonly number[]) => `자리를 정하지 못한 같은 글 ${places(n)}(${pageList(pages)}) — 그 쪽에서 직접 가려 주세요`,
  capped: (n: number, pages: readonly number[]) => `쪽마다 둘 수 있는 영역 수를 넘어 표시하지 못한 곳 ${places(n)}(${pageList(pages)}) — 그 쪽에서 직접 가려 주세요`,
  unreadPages: (n: number) => `읽지 못한 쪽 ${num(n)}쪽 — 그 쪽의 글은 찾지 못했습니다`,
  unmapped: (n: number) => `글이 없는 글자 ${num(n)}개는 찾을 말이 되지 못했습니다`,
  dropped: (n: number) => `말이 많아 찾지 않은 말 ${num(n)}개가 있습니다`,
  limited: (names: readonly string[]) => `다 훑지 못한 출처(한도에 걸림): ${names.join("·")}`,
  unreadable: (parts: readonly string[]) => `읽지 못한 출처: ${parts.join("·")} — 그 안의 글은 찾지 못했습니다`,
  altKept: (n: number) => `폼 안의 대체 글 ${places(n)}은 지우지 못합니다`,
  external: (n: number, limited: boolean) => `다른 파일로 가는 링크의 목적지 이름 ${places(n, limited)} — 바꾸지 않으므로 남습니다`,
} as const;

/** 출처 이름(셈 줄·한도·읽지 못한 출처 줄) */
export const SOURCE_NAME = {
  annot: "주석", field: "양식 값", outline: "책갈피", dest: "목적지 이름", label: "쪽 레이블", layer: "레이어 이름",
  info: "문서 정보", xmp: "XMP", alt: "구조 대체 글", marked: "표시된 내용 대체 글",
} as const satisfies Record<RemnantDocSource, string>;
