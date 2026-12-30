// 기존 글 고치기(4단계 A)의 화면 문구: 갈래(스펙 3.2)·고칠 수 없는 까닭(3.3)·거절 까닭(6.2·6.5)·상태 알림·내려받기 요약(5.3).
// 엔진은 코드만 주고 문구는 여기서 고른다(2·3단계의 문구 모듈 방식). 문구는 사실만 말한다 — 엔진 메시지 원문은 보이지 않는다.
import type { LineTag, LineVerdict } from "../core/line-edits.ts";
import { tagsLabelOrder, type LineBlock, type LineJudgement, type LineRefusal, type PageBlock } from "../core/line-info.ts";

const num = (n: number) => n.toLocaleString("ko-KR");

/** 갈래의 짧은 이름(요약·표시선 이름) */
export const LINE_TAG_TEXT = {
  erased: "지움",
  shifted: "자리 달라짐",
  bold: "흉내 굵게",
  imported: "가져온 글자",
  "same-name": "같은 이름 글꼴",
  fallback: "대체 글꼴",
} as const satisfies Record<LineTag, string>;

const SHIFTED_TEXT = "글자 자리가 원래 조판과 조금 다를 수 있습니다";
/** 흉내 굵게(4단계 B — 스펙 3.2 문구 그대로) */
const BOLD_TEXT = "굵게는 획을 더해 표현했습니다";
/** 밀린 끝이 같은 기준선의 다음 줄 첫 글자를 지나치거나 쪽을 넘었다(붙으면 엔진이 bad-layout 으로 거절한다 — 과제 8) */
const OVERFLOW_TEXT = "줄이 길어졌습니다 — 옆 내용과 겹치는지 확인하세요";

/** 갈래 → 판정 문구(스펙 3.2 표) */
const VERDICT_TEXT = {
  erased: (v) => `${num(v.erased)}자를 지웠습니다`,
  shifted: () => SHIFTED_TEXT,
  bold: () => BOLD_TEXT,
  // 새 글자의 글꼴 갈래(4단계 C — 스펙 3.2 문구 그대로). added·fontName 은 정규형상 갈래가 있으면 늘 있다
  imported: (v) => `${num(v.added ?? 0)}자를 ‘${v.fontName ?? ""}’ 글꼴 파일에서 넣었습니다`,
  "same-name": (v) => `${num(v.added ?? 0)}자를 같은 이름의 글꼴 파일(‘${v.fontName ?? ""}’)로 넣었습니다`,
  fallback: (v) => `${num(v.added ?? 0)}자를 다른 글꼴(‘${v.fontName ?? ""}’)로 넣었습니다`,
} as const satisfies Record<LineTag, (v: LineVerdict) => string>;

/** 판정의 문구들(갈래의 정해진 차례, 그다음 줄이 길어짐). "그대로"는 빈 목록 */
export function verdictLines(v: LineVerdict): string[] {
  const out = tagsLabelOrder(v.tags).map((t) => VERDICT_TEXT[t](v));
  if (v.overflow) out.push(OVERFLOW_TEXT);
  return out;
}

/**
 * 줄을 고칠 수 없는 까닭(스펙 3.3 은 까닭의 목록만 적고 문장은 적지 않았다 — 과제 11 요약의 표). overprint·interleaved 는 요약 표에 없어
 * 과제 11 이 정했다(조정자 판정으로 더한 두 까닭 — line-info.ts)
 */
export const LINE_BLOCK_TEXT = {
  // 5단계 B1 과제 8(계획 D25 문구 그대로)
  redacted: "가린 영역에 든 줄은 고칠 수 없습니다",
  invisible: "보이지 않는 글(스캔 문서의 글자 층)은 고칠 수 없습니다",
  "no-unicode": "이 줄의 글자를 읽을 정보가 문서에 없어 고칠 수 없습니다",
  form: "여러 곳에서 함께 쓰는 내용 안의 글은 고칠 수 없습니다",
  vertical: "세로쓰기 글은 고칠 수 없습니다",
  rotated: "기울거나 돌아간 글은 고칠 수 없습니다",
  "marked-alt": "대체 글이 걸린 글은 고칠 수 없습니다",
  overprint: "같은 글자를 겹쳐 찍은 줄(굵게·그림자 흉내)은 고칠 수 없습니다",
  interleaved: "다른 줄의 글과 섞여 찍힌 줄은 고칠 수 없습니다",
  "no-widths": "이 줄의 글자 폭 정보가 문서에 없어 고칠 수 없습니다",
  untrusted: "이 줄의 글자 자리를 확인하지 못해 고칠 수 없습니다",
} as const satisfies Record<LineBlock, string>;

/** 쪽 수준 까닭 */
export const PAGE_BLOCK_TEXT = {
  "no-text": "이 쪽에는 고칠 수 있는 글이 없습니다",
  unreadable: "이 쪽의 내용을 읽지 못해 글을 고칠 수 없습니다",
  "duplicate-page": "이 쪽은 문서 안에서 여러 번 쓰여 글을 고칠 수 없습니다",
} as const satisfies Record<PageBlock, string>;

export const LINE_TEXT = {
  toolLabel: "글 고치기",
  loading: "줄을 읽는 중",
  empty: "이 쪽에는 고칠 수 있는 글이 없습니다",
  failed: "줄을 읽지 못했습니다",
  retry: "다시 시도",
  glyphSet: "문서의 글자를 확인하는 중",
  judging: "확인하는 중",
  settling: "적용하는 중",
  previewNote: "입력 중 모습은 실제 글꼴과 다를 수 있습니다",
  notFound: "줄을 찾지 못했습니다",
  failedApply: "고치지 못했습니다",
  /**
   * 거절 까닭 conflict: 같은 글 조각(찍기 명령)을 나눠 쓰는 다른 줄을 이미 고쳤다 — 다시 해도 같으므로 나갈 길을 알린다(최종 검토 Minor 8).
   * 5단계 D: 문단에 든 줄의 편집·받아진 문단을 밀어내는 편집도 엔진이 conflict 로 낸다(줄 판정·바꾸기 — 과제 12 검토 m8). 문구 하나로 둘 다 말한다
   * (화면이 어느 쪽인지 가리려면 첫 화면에 문구와 판단이 더 든다 — D38 예산)
   */
  conflict: "이 줄은 같은 글 조각을 나눠 쓰는 이미 고친 다른 줄이나, 문단으로 고친 내용과 함께 고칠 수 없습니다 — 다시 해도 같습니다. 그 줄이나 문단을 먼저 원래대로 돌린 뒤 다시 해 볼 수 있습니다",
  revert: "원래대로",
  annotNote: "이 줄의 형광펜·링크 자리는 그대로입니다",
  clipped: "한 줄에 1,000자까지 넣을 수 있습니다",
  writingBlocked: "줄을 고치는 중입니다",
  keptNote: "글자 자리는 그대로입니다",
  reverted: "줄을 원래대로 돌렸습니다",
  /**
   * [원래대로]의 되돌리기 연쇄가 던졌다(4단계 B 과제 10 — 흐름은 엔진 실패를 스스로 받아 그 줄만 되돌리므로 여기 오는 것은 상태 넣기 자체가
   * 던진 경우뿐이다. 어디까지 들어갔는지 모르므로 "돌리지 못했다"고 단정하지 않는다)
   */
  revertFailed: "원래대로 돌리는 중 오류가 났습니다 — 그 줄의 지금 모습을 확인해 주세요",
  /** 줄 층에서 글을 모두 지운 줄의 이름(과제 12 가 더함 — 빈 이름의 단추가 되지 않게) */
  emptyLine: "빈 줄",
  /** 가린 영역에 든 줄의 이름(5단계 B1 과제 8 — 엔진이 글을 비워 보낸다. "빈 줄"과 가른다) */
  redactedLine: "가린 줄",
  /**
   * 거절 까닭 stale(화면 전용): 판정을 기다리는 사이 문서가 바뀌었거나 다른 작업(끼워 넣기) 중이라 넣지 않았다. 입력 칸은 열린 채 다시
   * 끝낼 수 있다(과제 11 이 더하고 수정 1 에서 두 경우를 아우르게 고침)
   */
  stale: "그 사이 문서가 바뀌었거나 다른 작업 중이라 고치지 못했습니다. 다시 시도해 주세요",
  /**
   * 미리 판정이 접힌 글(LineJudgement.text — 친 공백의 연속·앞뒤가 다시 읽으면 하나로 남는다)을 낼 때 판정 자리에(과제 13 — 조정자 판정).
   * 칸의 글은 바꾸지 않는다(끝낸 뒤 미리보기가 실제 글을 보인다)
   */
  spacesFolded: "겹친 공백은 하나로 남습니다",
  /**
   * 줄을 끝내지 못해(거절·실패·Esc 로 버림) 미뤄 둔 내려받기·파일 열기를 버렸을 때(과제 13 수정 1 — 텍스트 상자 문구 note-gate.ts
   * DROPPED_* 의 줄 판. 줄에는 [쓰기 그만두기]가 없다: 글을 고쳐 끝내거나 Esc 로 버린다)
   */
  droppedDownload: "고치던 줄·문단을 끝내지 못해 내려받지 않았습니다 — 끝내거나 Esc 로 버린 뒤 다시 내려받으세요",
  droppedOpen: "고치던 줄·문단을 끝내지 못해 파일을 열지 않았습니다 — 끝내거나 Esc 로 버린 뒤 다시 여세요",
  /** 편집 표시(과제 14 — 스펙 5.3): 고친 줄 단추 이름의 머리, 줄 층의 [i] 단추 이름, 상자 이름, 상자의 [고치기] */
  editedLine: "고친 줄",
  infoButton: "이 줄의 편집 정보",
  tipDialog: "줄 편집 정보",
  edit: "고치기",
  /** 속성 패널의 글 편집 요약 제목과 표시 보기 체크박스 */
  summaryTitle: "글 편집",
  marksToggle: "편집 표시 보기",
} as const;

/**
 * [원래대로]의 되돌리기 연쇄(4단계 B 과제 8 — 계획 D24): 그 줄을 되돌리자 남는 편집 가운데 n개가 받아지지 않게 되어 함께 되돌렸다
 */
export function revertedWith(n: number): string {
  return `원래대로 되돌렸습니다 — 함께 되돌린 줄 ${num(n)}개`;
}

/** 속성 패널 쪽 목록의 한 항목: "3쪽 2곳"(쪽 번호는 1부터, 지금 차례) */
export function editedPageText(pageNumber: number, count: number): string {
  return `${num(pageNumber)}쪽 ${num(count)}곳`;
}

/** 속성 패널 쪽 목록이 앞 20쪽만 보일 때 나머지 */
export function morePagesText(n: number): string {
  return `외 ${num(n)}쪽`;
}

type RefusalWriter = (j: Extract<LineJudgement, { ok: false }>, pageBlock: PageBlock | undefined) => string;

const REFUSAL_TEXT = {
  "print-mismatch": () => LINE_TEXT.notFound,
  // block 이 없는 blocked 는 쪽 수준 까닭(같은 쪽 줄 정보의 block — 예: duplicate-page). 호출자가 그 쪽 까닭을 준다
  blocked: (j, pageBlock) =>
    j.block !== undefined ? LINE_BLOCK_TEXT[j.block] : pageBlock !== undefined ? PAGE_BLOCK_TEXT[pageBlock] : LINE_TEXT.failedApply,
  "too-long": () => LINE_TEXT.clipped,
  "glyph-missing": (j) => (j.char === undefined ? "이 문서에 없는 글자가 있어 넣을 수 없습니다" : `"${j.char}" 글자가 이 문서에 없어 넣을 수 없습니다`),
  // 글꼴 고르기 자리가 다음 길을 따로 보인다 — glyph-missing 문구는 그대로 둔다(4단계 C 의 D25)
  "font-lacks": (j) => (j.char === undefined ? "고른 글꼴에 없는 글자가 있어 넣을 수 없습니다" : `‘${j.char}’ 글자가 고른 글꼴에도 없어 넣을 수 없습니다`),
  "glyph-type3": () => "이 줄의 글꼴에는 새 글자를 넣을 수 없습니다(Type 3 글꼴)",
  ligature: () => "이어 붙은 글자(합자)가 든 줄은 고칠 수 없습니다",
  "quote-op": () => "이 줄은 줄바꿈과 함께 찍혀 있어 고칠 수 없습니다",
  "mixed-state": () => "서식이 다른 글자에 걸쳐 고칠 수 없습니다 — 한 서식 안에서 고쳐 보세요",
  "bad-layout": () => "글자 자리를 정하지 못해 고칠 수 없습니다",
  readback: () => LINE_TEXT.failedApply,
  verify: () => LINE_TEXT.failedApply,
  conflict: () => LINE_TEXT.conflict,
  // 서식 거절 다섯(4단계 B 의 D5 + 과제 5 수정 1 의 format-overflow — 까닭은 core/line-info.ts LineRefusal). 엔진이 그 까닭을 내는 모든 경우에 참이어야 한다(과제 4 — 경우 표는
  // line-text.test.ts 「서식 거절 문구는 엔진이 그 까닭을 내는 모든 경우에 맞는다」): 색·굵게·크기 어느 서식에서 나와도 "이 서식"이라 말한다
  "format-color": () => "이 줄의 글자 색이나 테두리 색(무늬·특수 색)으로는 이 서식을 줄 수 없습니다",
  "format-mode": () =>
    "이 줄은 글자를 그리는 방식(테두리·잘라내기·보이지 않게 찍기, 채움과 다른 테두리 투명도, 글자를 그림 명령으로 그리는 글꼴, 아주 작게 찍힌 글자, 줄 안에서 서로 다르게 늘이거나 기울여 찍힌 글자 등)이 이 서식을 받지 않습니다",
  "format-ops": () =>
    "이 줄은 문서에 적힌 짜임(줄 안에 섞인 다른 명령, 줄바꿈과 함께 찍힌 글자, 폭을 셈할 수 없는 글자, 알 수 없거나 되돌릴 수 없는 그리기 상태 등)을 서식이 다룰 수 없어 이 서식을 줄 수 없습니다",
  "format-check": () => "서식을 넣은 뒤 확인에 실패해 적용하지 않았습니다",
  // 넘침(D11)의 거절 꼴: 길어진 줄이 같은 기준선의 이웃 줄과 한 줄로 이어졌다(과제 5 수정 1). 받아진 넘침 문구(OVERFLOW_TEXT)와 같은 말로 시작한다
  "format-overflow": () => "줄이 길어져 옆 내용과 한 줄로 이어지므로 적용하지 않았습니다 — 크기를 줄여 보세요",
  // 줄 글에 탭·줄바꿈 글자가 있을 때만 낸다: 바꾸기(4단계 B 과제 7 수정 1 — 엔진 line-replace.ts)와 탭 줄의 서식 바꾸기(과제 8 —
  // line-format-flow.ts). 편집 글은 걸러진 글이라 그 글자를 둘 수 없다. 그 글자가 바꿀 곳 밖이면 공백이 되고, 바꿀 곳 안에만 있으면(찾기가
  // 탭을 공백으로 접는다) 바꿀 말로 갈아 끼워져 사라진다 — 한 결과로 단정하지 않는다(과제 7 재검토 r2)
  "tab-break": () => "이 줄에는 탭이나 줄바꿈 글자가 있어 바꾸지 않았습니다 — 고친 줄에는 그 글자를 둘 수 없어 공백으로 바뀌거나 사라질 수 있습니다",
  // 화면 전용(과제 8 수정 1): 글을 모두 지운 줄의 서식 바꾸기(line-format-flow.ts 만 낸다 — D1)
  "format-empty": () => "글을 모두 지운 줄에는 서식을 줄 수 없습니다 — 글을 되살린 뒤 서식을 바꿔 보세요",
  stale: () => LINE_TEXT.stale,
  // 찾아 바꾸기만 낸다(4단계 B 최종 검토 I1 — 엔진 line-replace.ts acceptLines): 쪽 하나의 받아들이기 계산이 상한(MAX_ACCEPT_COMPUTES)에 닿아
  // 정하지 못한 곳. 곳 하나만 바꾸는 [바꾸기]는 계산 둘이라 상한에 닿지 않는다 — 그래서 "이 곳만 [바꾸기]로"가 늘 할 수 있는 길이다
  "replace-limit": () => "한 쪽에서 함께 확인할 곳이 많아 이 곳은 바꾸지 않았습니다 — 이 곳만 [바꾸기]로 바꿔 보세요",
  // 5단계 A(계획 개정 1 D12′): 글 패치가 같은 쪽의 고친 그림과 겹친다 — 엔진이 글 판정 요청에 실린 그림 편집과 견주어 낸다
  "image-overlap": () => "고친 그림과 겹쳐 이 줄을 고칠 수 없습니다",
} as const satisfies Record<LineRefusal, RefusalWriter>;

/** 거절 문구. pageBlock: 그 쪽 줄 정보의 쪽 까닭(block 없는 blocked 에 쓴다) */
export function refusalText(j: Extract<LineJudgement, { ok: false }>, pageBlock?: PageBlock): string {
  return REFUSAL_TEXT[j.reason](j, pageBlock);
}

/** 줄 층이 켜졌을 때의 상태 알림 */
export function layerOpened(count: number): string {
  return `${LINE_TEXT.toolLabel}: 줄 ${num(count)}개. 위·아래 화살표로 줄을 고르고 Enter 로 고칩니다`;
}

/**
 * 요약의 갈래 차례: 스펙 5.3 의 예시("대체 글꼴 2곳, 가져온 글자 5곳, 자리 달라짐 3곳, 지움 1곳")를 따른다 — 판정 문구의 차례(LINE_TAGS,
 * 스펙 3.2 표)와 다르다(수정 1, 스펙이 계획보다 우선). 새 글자의 글꼴 갈래(C 의 D12)는 예시 차례대로 앞에 둔다.
 * 흉내 굵게(B — 계획 D27)는 스펙 예시에 없어 뒤에 둔다
 */
const SUMMARY_ORDER = ["fallback", "imported", "same-name", "shifted", "erased", "bold"] as const satisfies readonly LineTag[];

/** 글 편집 요약(내려받기 안내·속성 패널): 총수, 그리고 0 이 아닌 갈래의 곳 수(SUMMARY_ORDER 차례) */
export function summaryLines(counts: { readonly total: number } & Readonly<Record<LineTag, number>>): string[] {
  const parts = SUMMARY_ORDER.filter((t) => counts[t] > 0).map((t) => `${LINE_TAG_TEXT[t]} ${num(counts[t])}곳`);
  const head = `글 ${num(counts.total)}곳을 고쳤습니다`;
  return parts.length === 0 ? [head] : [head, `그 가운데 ${parts.join(", ")}`];
}

/** 내려받기 안내·실패의 글 편집 문구(과제 9·10 이 download-text.ts 에 임시로 둔 것을 옮김) */
export const LINE_SAVE_TEXT = {
  erasedTraces: "지운 글자는 쪽에서 사라지지만, 문서 정보나 글꼴 자료에는 흔적이 남을 수 있습니다.",
  untagged: "화면 낭독기가 읽는 글(구조 정보)은 고쳐지지 않았습니다.",
  /** 저장에서 다시 계산한 글 편집을 받아들일 수 없다 — 그 줄의 쪽을 모를 때 */
  refused: "고친 글 가운데 다시 확인해 받아들일 수 없는 줄이 있습니다",
} as const;

/**
 * 저장에서 거절된 줄의 쪽(1부터, 지금 차례)을 가리키는 실패 이유. paragraph: 그 줄이 그 쪽 문단 편집에 든다 — 문단 줄에는 줄 [원래대로] 가 없고
 * 문단 위의 판에 있다(5단계 D 과제 15 고침 2 — 재검토 R-m2)
 */
export function refusedAtText(pageNumber: number, paragraph = false): string {
  return paragraph
    ? `${num(pageNumber)}쪽의 고친 문단을 저장할 수 없습니다 — 문단 위의 [원래대로] 로 치운 뒤 다시 시도하세요`
    : `${num(pageNumber)}쪽의 고친 줄을 저장할 수 없습니다 — 그 줄을 원래대로 돌린 뒤 다시 시도하세요`;
}
