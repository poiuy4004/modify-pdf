// 찾아 바꾸기의 화면 문구(4단계 B 과제 9 — 스펙 5.5, 계획 D16·D29). 수는 한국어 자리 구분으로. 요약 줄은 0 인 줄·0 인 까닭을 뺀다.
// 문구는 그 경우마다 참이어야 한다: 엔진 곳이 화면보다 많은 쪽의 곳이 모두 받아지는 것은 아니므로 "함께 바뀝니다"가 아니라 "위 수에 들어 있습니다",
// 엔진의 곳 상한은 쪽마다 자르므로 "곳이 많은 쪽은" 이라 말한다(과제 9 보고서 「계획과 달라진 것」).
import type { ReplaceSummary } from "../core/line-replace-summary.ts";
import { MAX_FIND_MATCHES } from "../core/limits.ts";

const num = (n: number) => n.toLocaleString("ko-KR");

export const REPLACE_TEXT = {
  /** 요약 끝: 적용된 가리기 영역이 있었다(5단계 B1 I11 — 셈 없이 고정 문구) */
  redacted: "가린 영역의 줄은 바꾸지 않습니다",
  /** 요약에 받아진 곳이 하나도 없다 */
  empty: "바꿀 수 있는 곳이 없습니다",
  /** [바꾸기] 한 곳이 받아졌다 */
  one: "바꿨습니다",
  /** [바꾸기]: 그 곳은 바꿀 말로 바꿔도 글이 같다(수정 1 m1) */
  same: "이미 바꿀 말과 같은 글이라 바뀌지 않았습니다",
  /** [바꾸기]: 강조된 곳과 겹치는 엔진 곳이 없다(스펙 5.5 그대로) */
  none: "이곳은 바꿀 수 없습니다",
  /** 요약·판정을 기다리는 사이 문서가 바뀌어 넣지 않았다 — [다시 확인] */
  stale: "문서가 바뀌어 다시 확인해야 합니다",
  /** 요약이 열려 있거나 도는 동안 문서가 바뀌어(실행 취소 등) 요약을 닫았다(5단계 A 과제 9 — D25) */
  changedClosed: "문서가 바뀌어 요약을 닫았습니다",
  /** 요약을 [취소]로 멈췄다 */
  cancelled: "바꾸기를 멈췄습니다",
  /** D29: 화면 찾기가 잘렸으면 [모두 바꾸기]를 막는 까닭(과제 11 이 단추 설명·상태 알림으로) */
  truncatedFind: `찾기 결과가 ${num(MAX_FIND_MATCHES)}곳을 넘어 모두 바꾸기를 할 수 없습니다 — 찾을 말을 좁혀 주세요`,
  /** D29: 찾기가 아직 도는 중에 [모두 바꾸기]를 눌렀다 */
  waitFind: "찾기가 끝나면 확인합니다",
  /** D29(과제 11): Esc 로 멈춘 일부 결과로는 요약하지 않는다 */
  stoppedFind: "찾기를 멈춰 결과가 일부뿐이라 모두 바꾸기를 할 수 없습니다 — 찾기를 다시 시도해 주세요",
  /** 요약이 엔진 오류로 끝났다 — [다시 시도] */
  summaryFailed: "바꿀 곳을 확인하지 못했습니다",
  /** [바꾸기]: 강조된 곳의 글자층이 화면에 없어(쪽을 벗어나 스크롤함) 자리를 잴 수 없다 */
  /** [바꾸기]: 강조된 곳을 화면에 드러내 보았지만 정해진 시간 안에 그 곳의 글자가 그려지지 않았다(수정 1 I1) */
  offscreen: "찾은 곳을 화면에 보이지 못해 바꾸지 않았습니다 — 그 곳이 보이면 다시 눌러 주세요",
  /** [바꾸기]: 그 곳을 드러내는 사이 찾기 결과·지금 일치가 바뀌었다(수정 1 I1) */
  moved: "찾은 곳이 바뀌어 바꾸지 않았습니다 — 강조된 곳을 확인하고 다시 눌러 주세요",
  /** 칸의 찾을 말을 아직 찾지 않았다(디바운스 사이 — 수정 1 Minor 3) */
  pendingFind: "찾을 말을 찾는 중입니다 — 찾기가 끝난 뒤 바꿀 수 있습니다",
  /** 요약 자리의 이름·진행률 바의 이름 */
  summaryRegion: "모두 바꾸기 요약",
  progressLabel: "바꿀 곳 확인",
  /** 요약의 둘째 단계 이름(4단계 C 과제 9 — D23a: 글꼴이 필요한 곳의 조각마다 글꼴을 고르고 그 쪽을 다시 묻는다) */
  fontStep: "글꼴 확인",
  /** 요약의 칸(4단계 C 과제 12 — D23, 기본 꺼짐): 켜면 글꼴 확인에서 맞는 글꼴이 없는 조각에 대체 글꼴을 쓴다 */
  fallbackBox: "글꼴이 없는 곳은 다른 글꼴로 넣기",
} as const;

/** 요약 진행의 첫 단계(찍힌 글자 집합 — 과제 9 우려 1): 단계 이름과 원본 쪽 n/N. 단계 번호(n/N)는 부르는 쪽(replace-state.ts stepText)이 붙인다 */
export function glyphStepText(done: number, total: number): string {
  const head = "문서의 글자를 확인하는 중";
  return total > 0 ? `${head} — 쪽 ${num(done)}/${num(total)}` : head;
}

/** 화면 찾기가 읽지 못한 쪽(수정 1 I1): 그 쪽은 보지도 바꾸지도 않는다. 쪽 번호는 찾기 상태가 수만 들고 있어 수로 말한다 */
export function unreadText(pages: number): string {
  return `찾기가 읽지 못한 쪽 ${num(pages)}쪽은 보지 않아 그 쪽의 곳은 바꾸지 않습니다`;
}

/** [모두 바꾸기]를 적용했다. dropped = 다시 묶기(D24)로 함께 뺀 편집 수, unread = 찾기가 읽지 못한 쪽 수 */
export function appliedText(accepted: number, dropped: number, unread = 0): string {
  const tail = [
    ...(dropped > 0 ? [`함께 되돌린 줄 ${num(dropped)}개`] : []),
    ...(unread > 0 ? [`찾기가 읽지 못한 쪽 ${num(unread)}쪽은 바꾸지 않았습니다`] : []),
  ];
  return `${num(accepted)}곳을 바꿨습니다${tail.length > 0 ? ` — ${tail.join(", ")}` : ""}`;
}

/** [바꾸기] 한 곳이 받아졌다(dropped 는 appliedText 와 같다) */
export function oneText(dropped: number): string {
  return dropped > 0 ? `${REPLACE_TEXT.one} — 함께 되돌린 줄 ${num(dropped)}개` : REPLACE_TEXT.one;
}

/** 요약의 둘째 단계 진행(4단계 C 과제 9 — D23a, 수정 1 m4): 단계 이름과 그 안의 걸음 — 조각 판정 n/M 다음 쪽 다시 묻기 n/K */
export function fontStepText(step: "font-slots" | "font-pages", done: number, total: number): string {
  return `${REPLACE_TEXT.fontStep} — ${step === "font-slots" ? "조각" : "쪽"} ${num(done)}/${num(total)}`;
}

/** 요약의 진행(쪽 n/N) */
export function progressText(done: number, total: number): string {
  return `쪽 ${num(done)}/${num(total)} 확인 중`;
}

// 받아짐 갈래: 스펙 5.5 차례 — 그대로 / 자리 달라짐 / (지움) / C 의 새 글자 셋(4단계 C 과제 9 수정 1 m3 — "가져온 글자·대체 글꼴 n곳", 셋끼리는 대체가 먼저)
const KEPT_ORDER = [
  ["kept", "그대로"], ["shifted", "자리 달라짐"], ["erased", "지움"], ["fallback", "대체 글꼴"], ["imported", "가져온 글자"], ["same-name", "같은 이름 글꼴"],
] as const;
const UNABLE_ORDER = [
  ["font", "글꼴 필요"], ["blocked", "고칠 수 없는 줄"],
  // 쪽 수준 까닭은 까닭별로(수정 2 Minor 1 — line-text.ts PAGE_BLOCK_TEXT 와 같은 뜻)
  ["duplicate-page", "문서에 여러 번 쓰인 쪽"], ["unreadable", "내용을 읽지 못한 쪽"], ["no-text", "고칠 수 있는 글이 없는 쪽"],
  ["conflict", "함께 고칠 수 없음"],
  // 최종 검토 I1: 쪽 하나의 받아들이기 계산 상한에 닿아 정하지 못한 곳(line-text.ts 의 replace-limit 문구와 같은 뜻)
  ["limit", "한 쪽에 함께 확인할 곳이 많음"],
  ["refused", "그 밖의 까닭"],
] as const;

/**
 * 요약 줄(스펙 5.5): 머리, (바뀌는 곳이 없으면 빈 결과), 받아짐 갈래, 바꿀 수 없음(까닭별), 이미 같은 글, 그 밖, 화면보다 많음, 잘림, 함께 되돌리는 줄,
 * 읽지 못한 쪽, 가린 영역의 줄(적용된 영역이 있을 때 고정 문구 — 5단계 B1 I11)
 */
export function summaryText(s: ReplaceSummary): string[] {
  const b = s.buckets;
  const out = [`찾기 결과 ${num(s.screenTotal)}곳 가운데 바꿀 수 있는 곳 ${num(s.accepted)}곳`];
  if (s.accepted === 0) out.push(REPLACE_TEXT.empty);
  for (const [k, label] of KEPT_ORDER) if (b[k] > 0) out.push(`${label} ${num(b[k])}곳`);
  const unable = UNABLE_ORDER.filter(([k]) => b[k] > 0);
  if (unable.length > 0) {
    const total = unable.reduce((n, [k]) => n + b[k], 0);
    out.push(`바꿀 수 없음 ${num(total)}곳 — ${unable.map(([k, label]) => `${label} ${num(b[k])}곳`).join(", ")}`);
  }
  if (b.same > 0) out.push(`이미 바꿀 말과 같은 글 ${num(b.same)}곳(바뀌지 않습니다)`);
  if (b.unseen > 0) out.push(`그 밖 ${num(b.unseen)}곳(줄을 넘는 일치·넣은 텍스트 상자 등 — 바꾸지 않습니다)`);
  if (s.extra > 0) out.push(`화면 찾기에 보이지 않던 곳 ${num(s.extra)}곳이 위 수에 함께 들어 있습니다`);
  if (s.truncated) out.push(`곳이 많은 쪽은 앞의 ${num(MAX_FIND_MATCHES)}곳까지만 보았습니다 — 그 뒤의 곳은 바꾸지 않습니다`);
  if (s.dropped > 0) out.push(`함께 되돌리는 고친 줄 ${num(s.dropped)}개(바꾼 뒤 쪽의 편집을 함께 계산하면 받아지지 않는 줄)`);
  if (s.unreadPages > 0) out.push(unreadText(s.unreadPages));
  if (s.redacted) out.push(REPLACE_TEXT.redacted);
  return out;
}
