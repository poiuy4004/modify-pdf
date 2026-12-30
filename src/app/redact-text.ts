// 가리기의 화면 문구 한 곳(5단계 B1 — 계획 D3·D15·D17·D26, 개정 1 I9·I10·M16, 스펙 5.2·6.4). 확인 창(과제 12)·내려받기 요약·실패 문구가 함께 쓴다.
// 문구는 사실만 말하고, 수치는 엔진의 셈(RedactCounts·RedactTotals)이나 상태에서 센 값이다. 가린 내용 자체(글·그림)·그림 이름·객체 번호는 어떤 문구에도
// 넣지 않는다 — 입력이 수·참거짓·까닭 열쇠뿐이다. 5단계 B2 과제 10: 그림 일부 지움·통째로 지움 셈, 쪽 사실 줄(redactFactLines — 확인 창과 저장 알림이
// 같은 함수), 진행 단계 이름, 까닭 목록 정리(D22 — 옛 셋을 뺐다).
import type { PageId } from "../core/doc-state.ts";
import { formatBytes } from "../core/format-bytes.ts";
import { formatCount as num } from "../core/format-count.ts";
import {
  REDACT_WHOLE_REASONS, type RedactBlockReason, type RedactCounts, type RedactRewriteFacts, type RedactTotals, type RedactWholeReason,
} from "../core/redact-report.ts";
import type { RedactFault } from "../engine/errors.ts";

/** 막힘 까닭(D26 + D29 + B2 D16·D22). 영역 하나 또는 쪽 전체의 까닭 — 마침표 없이(목록·괄호 안에 들어간다) */
const BLOCK_REASON_TEXT = {
  // D16: 폼 사본으로 다룰 수 없는(읽지 못한·/Subtype 없는) 묶음 그림만 막는다
  form: "영역에 읽을 수 없는 묶음 그림(폼)이 걸쳐 있습니다",
  "glyph-unknown": "이 쪽에 읽지 못한 글자가 있어 글자 위치를 확인할 수 없습니다",
  "glyph-zero-size": "영역에 크기가 0 인 글자가 걸쳐 있습니다",
  "glyph-clip-mode": "영역에 자르기용으로 쓴 글자가 걸쳐 있습니다",
  "glyph-vertical": "이 쪽에 세로쓰기 글자가 있어 글자 위치를 확인할 수 없습니다",
  "glyph-width": "이 쪽에 폭이나 위치를 알 수 없는 글자가 있습니다",
  "content-unreadable": "이 쪽의 내용을 읽지 못했거나 너무 복잡합니다",
  "content-unbalanced": "이 쪽 내용의 그리기 짝이 맞지 않아 검은 상자를 그릴 수 없습니다",
  pattern: "영역에 무늬(타일링 패턴)로 칠한 내용이 걸쳐 있습니다",
  // 5단계 B2(과제 2): 폼 호출·사본 상한을 넘어 물러선 영역
  "form-limit": "이 쪽에서 고쳐야 할 묶음 그림(폼)이 너무 많습니다",
} as const satisfies Record<RedactBlockReason, string>;

export function blockReasonText(r: RedactBlockReason): string {
  return BLOCK_REASON_TEXT[r];
}

/** 고정 문구 */
export const REDACT_TEXT = {
  /** 확인 창(스펙 5.2 — 전체 설계 5.4) */
  confirmNote: "적용한 뒤 내려받은 파일에서만 지워집니다. 이미 내려받은 파일에는 그대로 있습니다",
  /** 적용된 영역을 지웠다(D21) */
  reverted: "가리기를 되돌렸습니다",
  /** 계산하는 사이 문서가 바뀌었다 */
  stale: "문서가 바뀌어 다시 계산합니다",
  /** 계산 실패([다시 시도]) */
  failed: "가리기를 계산하지 못했습니다. 다시 시도해 주세요",
  /** 10초가 넘을 때(GC7) — 풀 그림이 없을 때 */
  slow: "쪽이 많아 시간이 걸립니다",
  /** 10초가 넘을 때 풀 그림이 있었으면(5단계 B2 GC7 — 진행의 images > 0) */
  slowImages: "그림을 풀고 다시 쓰느라 시간이 걸립니다",
  /** 10초가 넘을 때 아직 총량을 모르면(open·survey — 쪽 수도 그림 수도 모른다, 과제 10 고침 1 M3) */
  slowOpen: "문서가 커서 시간이 걸립니다",
  /** 약속 밖 목록(OUT_OF_PROMISE)의 제목 */
  outOfPromiseTitle: "가리기가 지우지 않는 것",
} as const;

/** 「가리기」 도구 단추와 도구 막대 [가리기 적용 (N)](과제 11a — GC7 첫 줄, D22) */
export const REDACT_TOOL_TEXT = {
  /** 가리기 화면 덩어리를 처음 불러오는 동안 도구 단추의 까닭 */
  loading: "가리기 화면을 불러오는 중입니다",
  /** 불러오기 실패 — 단추 옆 알림과 이름표. 다시 누르면 다시 시도한다 */
  loadFailed: "가리기 화면을 불러오지 못했습니다. 다시 누르면 다시 시도합니다",
  /** 적용하지 않은 영역이 없을 때 [가리기 적용]의 까닭 */
  applyNone: "적용하지 않은 가리기 영역이 없습니다",
  /** 계산 중 [가리기 적용]의 까닭(확인 창이 열려 있다 — 과제 12) */
  applyPlanning: "가리기를 계산하는 중입니다",
} as const;

/** 가리기 영역 층·「이 쪽의 가리기」 목록·속성 패널(과제 11b — D17·D21·D22, 개정 1 M17) */
export const REDACT_AREA_TEXT = {
  added: "가리기 영역을 넣었습니다",
  moved: "가리기 영역을 옮겼습니다",
  resized: "가리기 영역의 크기를 바꿨습니다",
  removed: "가리기 영역을 지웠습니다",
  /** 적용된 영역을 끌거나 화살표를 눌렀다(D21) */
  appliedFixed: "적용된 가리기는 옮기거나 크기를 바꿀 수 없습니다. 지우면 적용을 되돌립니다",
  /** 줄여서 REDACT_MIN_SIZE 보다 작아진다·칸 영역이 쪽 밖이거나 너무 얇다 */
  tooSmall: "가리기 영역이 쪽 안에 없거나 너무 작습니다",
  /** 쪽 끝에 붙어 더 옮기거나 넓힐 수 없다 */
  atEdge: "쪽 끝이라 더 옮기거나 넓힐 수 없습니다",
  /** 3단계 개체를 적용된 영역에 놓거나 옮겼다(D17·M17) */
  objectInside: "가린 영역 안이라 내려받은 파일에서는 지워집니다",
  listTitle: "이 쪽의 가리기",
  listEmpty: "이 쪽에 가리기 영역이 없습니다",
  pending: "적용 전",
  applied: "적용됨",
  blocked: "막힘",
  /** 속성 패널의 짧은 사용법 */
  howTo: "쪽에서 끌어 가릴 영역을 그립니다. 영역을 끌면 옮기고 모서리를 끌면 크기를 바꿉니다. [가리기 적용]을 눌러야 내려받은 파일에서 지워집니다",
  /** 영역 요소의 설명(aria-describedby) */
  keysPending: "화살표로 옮기기(Shift 는 10pt), Alt+Shift+화살표로 크기 바꾸기, Delete 로 지우기",
  keysApplied: "적용된 영역입니다. Delete 로 지우면 적용을 되돌립니다",
  addHeading: "영역 넣기",
  addButton: "영역 넣기",
  /** 목록 줄의 지우기 단추(적용 전 영역) */
  removeButton: "지우기",
  /** 목록 줄의 지우기 단추(적용된 영역 — 지우면 적용을 되돌린다, D21) */
  revertButton: "적용 되돌리기",
} as const;

/** 영역 이름 "가리기 영역 n"(n = 그 쪽의 차례) */
export const redactAreaName = (n: number): string => `가리기 영역 ${num(n)}`;

/** 목록 줄 지우기 단추의 이름: "가리기 영역 n 지우기" / "가리기 영역 n 적용 되돌리기" */
export const redactRemoveLabel = (n: number, applied: boolean): string =>
  `${redactAreaName(n)} ${applied ? REDACT_AREA_TEXT.revertButton : REDACT_AREA_TEXT.removeButton}`;

/** 영역 요소·목록 줄의 이름: "가리기 영역 n — 상태" */
export const redactAreaLabel = (n: number, status: string): string => `${redactAreaName(n)} — ${status}`;

/** 쪽당 상한에 닿았다 */
export const redactAreaFullText = (max: number): string => `이 쪽에는 가리기 영역을 ${num(max)}개까지 넣을 수 있습니다`;

/** [가리기 적용 (N)]의 이름(N = 적용하지 않은 영역 수) */
export const redactApplyLabel = (n: number): string => `가리기 적용 (${num(n)})`;

/**
 * 가린 쪽의 화면(과제 10 — 약속 ⑩·D17·개정 1 M18). 가린 쪽은 미리보기가 없으면 원본을 보이지 않으므로, 실패하면 그 자리에 이 안내를 둔다.
 * blocked = redact-blocked(적용 뒤 편집으로 영역을 다시 지울 수 없게 됨 — [까닭 보기]), failed = 그 밖의 실패([다시 시도])
 */
export const REDACT_VIEW_TEXT = {
  blocked: "가린 영역을 다시 지울 수 없게 되어 이 쪽을 표시하지 않습니다",
  blockedHint: "그 영역을 실행 취소하거나 막는 편집을 되돌리세요",
  failed: "가린 쪽을 표시하지 못했습니다",
  reasons: "까닭 보기",
  hideReasons: "까닭 숨기기",
} as const;

/** 가린 쪽 미리보기 실패의 상태 알림 글(role=status) */
export const redactPreviewFailedStatus = (blocked: boolean): string =>
  blocked ? `${REDACT_VIEW_TEXT.blocked}. ${REDACT_VIEW_TEXT.blockedHint}` : REDACT_VIEW_TEXT.failed;

/** 찾기가 미리보기가 없어 건너뛴 가린 쪽(D24 — 원본 글로 찾지 않는다). 0 이면 null */
export const redactFindSkippedText = (n: number): string | null => (n > 0 ? `가린 쪽 ${num(n)}개는 미리보기를 만들지 못해 찾지 못했습니다` : null);

/** 약속 밖(스펙 6.4 — 확인 창과 문서에 적는다) */
export const OUT_OF_PROMISE: readonly string[] = Object.freeze([
  "글꼴 자료(글자 모양·글자 대응표·Type 3 글자 프로그램 — 어떤 글자가 그 글꼴에 있었는지)",
  "영역에 걸친 선·도형",
  "같은 글이나 같은 그림이 문서의 다른 곳에 있는 것",
  "첨부 파일·JavaScript 의 내용",
]);

/** 같은 쪽을 복제한 다른 쪽(M16). 0 이면 null */
export const duplicateText = (n: number): string | null => (n > 0 ? `같은 쪽을 복제한 쪽 ${num(n)}개에는 적용되지 않습니다` : null);

/** [가리기 적용] 확인 창(과제 12 — 스펙 5.2·6.2, GC7 둘째 줄). 셈·막힘 까닭·약속 밖 목록은 위의 함수와 상수를 그대로 쓴다 */
export const REDACT_APPLY_TEXT = {
  title: "가리기 적용",
  /** 진행률 바의 이름 — 총량을 안 뒤(work) */
  progressLabel: "가리기 계산",
  /** 진행률 바의 이름 — 문서를 여는 동안(open, 값 0·최대 1 — 5단계 B2 D23·M7) */
  phaseOpen: "문서를 여는 중",
  /** 진행률 바의 이름 — 쪽을 훑어 풀 그림을 모으는 동안(survey, 값 0·최대 1) */
  phaseSurvey: "가리기 준비 중",
  /** 확인 창 사실 줄의 머리(과제 10 고침 1 I2): 사실 줄은 파일 전체 합계라 셈 줄(이번 후보 영역)과 범위가 다르다. 저장 알림에는 두지 않는다 */
  factsHead: "내려받을 파일 전체 기준(이미 적용한 영역 포함)",
  cancel: "취소",
  close: "닫기",
  apply: "적용",
  retry: "다시 시도",
  /** 셈 칸의 제목 */
  countsTitle: "지울 것",
  /** 적용할 영역은 있으나 그 안에서 지울 것이 없다(빈 결과) — 검은 상자는 그린다(스펙 6.1 ⑦) */
  nothing: "영역 안에 지울 내용이 없습니다. 검은 상자만 그립니다",
  /** 적용할 영역이 하나도 없다(모두 막힘·결과에 없음) — 셈 칸을 비워 두지 않는다 */
  noneAppliable: "적용할 수 있는 영역이 없습니다",
  blockedTitle: "적용하지 못하는 영역",
  /** 막힌 영역은 markApplied 에 들지 않아 적용 전으로 남고, 목록에 「막힘」으로 보인다(D20) */
  blockedHint: "막힌 영역은 적용하지 않고 적용 전으로 남습니다. 영역을 옮기거나 지운 뒤 다시 적용하세요",
} as const;

/** 막힌 영역이 있거나 결과에 없는 영역이 있을 때의 적용 단추 */
export const applyRestLabel = (n: number): string => `나머지 ${num(n)}개 적용`;

/**
 * 진행률 바의 자세한 값 "가리기 계산 n/N"(N = 1(문서 열기) + 영역이 있는 쪽 수 + 풀 그림 수 — 5단계 B2 GC7·M7). 쪽만 세지 않으므로 "쪽"을 붙이지 않고,
 * 무엇을 센 수인지 화면에 보이도록 이름을 앞에 둔다(진행률 바는 이름을 aria-label 로만 쓴다 — 과제 10 고침 1 I1)
 */
export const redactStepProgress = (next: number, total: number): string => `${REDACT_APPLY_TEXT.progressLabel} ${num(next)}/${num(total)}`;

/** 보낸 후보 가운데 계산 결과에 없는 영역(지운 쪽 등 — 적용하지 않는다, 과제 7 판정). 0 이면 null */
export const missingAreasText = (n: number): string | null => (n > 0 ? `계산 결과에 없는 영역 ${num(n)}개는 적용하지 않습니다` : null);

/** 막힌 영역 한 줄: "2쪽 가리기 영역 1: 까닭; 까닭"(까닭 모두 — D21, 쪽이 차례에 없으면 쪽 없이) */
export const blockedAreaLine = (page: number | null, n: number, reasons: readonly RedactBlockReason[]): string =>
  `${page === null ? "" : `${num(page)}쪽 `}${redactAreaName(n)}: ${reasons.map(blockReasonText).join("; ")}`;

/** 계산이 끝났을 때의 상태 알림 */
export function reviewStatusText(appliable: number, blocked: number, missing: number): string {
  const parts = [`적용할 수 있는 영역 ${num(appliable)}개`];
  if (blocked > 0) parts.push(`막힌 영역 ${num(blocked)}개`);
  if (missing > 0) parts.push(`결과에 없는 영역 ${num(missing)}개`);
  return `가리기 계산을 마쳤습니다. ${parts.join(", ")}`;
}

/** 원래 객체가 파일에 남는 까닭(C1 — 읽지 못한 내용이 그릴 수 있는 경우도 든다, 8c P11) */
const KEPT_WHY = "다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 원래 내용이 파일에 남습니다";

/** 그리기를 지웠지만 원래 그림 객체가 파일에 남는 수(D15). 0 이면 null */
export const imagesKeptText = (n: number): string | null => (n > 0 ? `그림 ${num(n)}개는 ${KEPT_WHY}` : null);

/** 사본을 뜬 원래 폼이 파일에 남는 수(D19·C1). 0 이면 null */
export const formsKeptText = (n: number): string | null => (n > 0 ? `묶음 그림 ${num(n)}개는 ${KEPT_WHY}` : null);

/** 그림을 여는 기능(풀개)을 불러오지 못한 쪽이 있다(M8 — 기억하지 않아 다시 시도하면 달라질 수 있다). 거짓이면 null. 내부 말 "풀개"는 화면에 쓰지 않는다(고침 1 M2) */
export const loaderFailedText = (failed: boolean): string | null =>
  failed ? "그림을 여는 기능을 불러오지 못해 일부 그림을 통째로 지웁니다. 다시 시도하면 달라질 수 있습니다" : null;

/** 통째로 지운 까닭의 이름(D20) */
const WHOLE_REASON_TEXT = {
  "decode-failed": "풀지 못함",
  unsupported: "지원하지 않는 형식",
  "too-large": "너무 큼",
  "copy-limit": "사본 한도",
} as const satisfies Record<RedactWholeReason, string>;

/**
 * 쪽 사실 줄(5단계 B2 과제 10 — 0 인 줄은 없다): 통째로 지운 까닭(0 이 아닌 것만), 손실 압축 다시 씀, 깊이 바뀜, 다시 쓴 데이터가 커짐, 남는 폼.
 * 바이트는 그리기마다 센 데이터 바이트의 합이라(같은 사본도 다시 세고 사전·JBIG2 globals 는 빠진다 — T10-2) 파일 크기로 말하지 않고 "약"으로만, 커질 때만 말한다
 */
export function rewriteLines(rewrite: RedactRewriteFacts, whole: Readonly<Record<RedactWholeReason, number>>, formObjectsKept: number): readonly string[] {
  const out: string[] = [];
  const reasons = REDACT_WHOLE_REASONS.filter((k) => whole[k] > 0).map((k) => `${WHOLE_REASON_TEXT[k]} ${num(whole[k])}개`);
  // 셈 줄의 "그림 통째로 지움 N개"(영역 단위 — D20)와 달리 파일 전체 그리기 단위의 수라 단위를 밝힌다(고침 1 I2)
  if (reasons.length > 0) out.push(`파일 전체에서 통째로 지운 그리기의 까닭: ${reasons.join(" · ")}`);
  if (rewrite.lossy > 0) out.push(`손실 압축 그림 ${num(rewrite.lossy)}개를 다시 써 영역 밖도 미세하게 달라질 수 있습니다`);
  if (rewrite.depthChanged > 0) out.push(`그림 ${num(rewrite.depthChanged)}개의 색 깊이가 8비트로 바뀝니다`);
  if (rewrite.bytesAfter > rewrite.bytesBefore) out.push(`다시 쓴 그림 데이터가 원래보다 약 ${formatBytes(rewrite.bytesAfter - rewrite.bytesBefore)} 큽니다`);
  const forms = formsKeptText(formObjectsKept);
  if (forms !== null) out.push(forms);
  return out;
}

/** 사실 줄이 읽는 합계 칸(확인 창은 redactTotals(계획 결과), 저장 알림은 detail.redactions — 같은 칸을 같은 문구로, T10-5) */
export type RedactFacts = Pick<RedactTotals, "rewrite" | "whole" | "formObjectsKept" | "imageObjectsKept" | "loaderFailed">;

/** 확인 창 알림·저장 알림이 함께 쓰는 사실 줄(마침표 없이): 쪽 사실 줄 → 남는 그림 → 풀개 불러오기 실패 */
export function redactFactLines(t: RedactFacts): readonly string[] {
  return [...rewriteLines(t.rewrite, t.whole, t.formObjectsKept), imagesKeptText(t.imageObjectsKept), loaderFailedText(t.loaderFailed)]
    .filter((s): s is string => s !== null);
}

/** 그림 일부 지움·통째로 지움(5단계 B2 D20 — 영역마다 센다) — [수, 명사구, 덧붙임] */
function imageParts(c: RedactCounts): [number, string, string][] {
  return [
    [c.imagesPartial, `그림 일부 지움 ${num(c.imagesPartial)}개`, "그림을 풀어 영역 안 화소를 지우고 다시 씁니다"],
    [c.imagesWhole, `그림 통째로 지움 ${num(c.imagesWhole)}개`, "다시 쓸 수 없어 그 그리기를 통째로 지웁니다"],
  ];
}

/** 지우는 것(셈이 0 인 갈래는 뺀다) — 명사구 */
function removedParts(c: RedactCounts): string[] {
  const parts: [number, string][] = [
    [c.glyphs, `글자 ${num(c.glyphs)}자`],
    [c.images, `그림 그리기 ${num(c.images)}개`],
    [c.newImages, `넣은 그림 ${num(c.newImages)}개`],
    [c.shapes, `도형 ${num(c.shapes)}개`],
    [c.shadings, `음영 ${num(c.shadings)}개`],
    [c.annots, `주석 ${num(c.annots)}개`],
    [c.altTexts, `읽기용 대체 글 ${num(c.altTexts)}개`],
  ];
  return parts.filter(([n]) => n > 0).map(([, t]) => t);
}

/** 확인 창의 셈 줄(0 인 갈래는 뺀다). 그림 일부·통째로 지움은 무엇을 하는지 덧붙이고, 걸쳐 남는 도형은 지우지 않는 것이라 따로 끝에 */
export function countsLines(c: RedactCounts): readonly string[] {
  const lines = removedParts(c);
  for (const [n, part, how] of imageParts(c)) if (n > 0) lines.push(`${part} — ${how}`);
  if (c.shapesCrossing > 0) lines.push(`영역에 걸쳐 남는 도형 ${num(c.shapesCrossing)}개`);
  return lines;
}

/**
 * 내려받기 요약의 가리기 줄(엔진은 쓴 영역이 있을 때만 알림을 낸다). 지운 갈래(그림 일부·통째로 지움 포함)·걸쳐 남긴 도형·사실 줄(redactFactLines —
 * 확인 창과 같은 함수, T10-5)을 사실대로. 나누기는 남는 객체 수를 0 으로 넘기고 파일 수로 따로 말한다(split-text.ts)
 */
export function redactSavedText(t: RedactTotals | undefined): string {
  if (t === undefined) return "가린 영역의 내용을 파일에서 지웠습니다.";
  const removed = [...removedParts(t), ...imageParts(t).filter(([n]) => n > 0).map(([, part]) => part)];
  const head = removed.length === 0 ? "가린 영역의 내용을 파일에서 지웠습니다." : `가린 영역의 내용을 파일에서 지웠습니다(${removed.join(", ")}).`;
  const crossing = t.shapesCrossing > 0 ? ` 영역에 걸친 도형 ${num(t.shapesCrossing)}개는 남겼습니다.` : "";
  return `${head}${crossing}${redactFactLines(t).map((l) => ` ${l}.`).join("")}`;
}

/** 적용하지 않은 영역(D3·I9 — 경고). 0 이면 null */
export const pendingWarningText = (n: number): string | null => (n > 0 ? `적용하지 않은 가리기 영역 ${num(n)}개 — 내려받은 파일에서 지워지지 않았습니다.` : null);

/** 적용 때와 내려받기 때의 셈이 다른 쪽(I10 — 스펙 6.3). 없으면 null */
export const countsChangedText = (pages: readonly number[]): string | null =>
  pages.length === 0 ? null : `적용 뒤 편집으로 지운 것이 달라졌습니다(쪽 ${pages.map(num).join(", ")}).`;

/**
 * 그 다름에 그림을 여는 기능의 불러오기 실패가 끼었다(조정 판정 3 — "편집으로"라고 단정하지 않는다). 같은 쪽에서 편집도 바뀌었을 수 있어 단정하지 않고
 * 편집 안내도 남긴다(고침 1 M1·M2). 없으면 null
 */
export const loaderChangedText = (pages: readonly number[]): string | null =>
  pages.length === 0
    ? null
    : `그림을 여는 기능을 불러오는 결과가 달라져 지운 것이 달라졌을 수 있습니다(쪽 ${pages.map(num).join(", ")}). 적용 뒤 편집했다면 그것도 까닭일 수 있습니다.`;

/** 가리기가 지운 것 때문에 구조 정보를 통째로 뺐다(쪽을 지우지 않은 저장 — 과제 6c 이음매) */
export const REDACT_TAGS_TEXT = "가린 영역의 내용을 지우면서 접근성 태그(문서 구조 정보)를 모두 뺐습니다. 화면 낭독기가 문서 구조를 읽지 못할 수 있습니다.";
/** 가리기가 양식 칸(위젯)을 지워 XFA 를 뺐다(쪽을 지우지 않은 저장) */
export const REDACT_XFA_TEXT = "가린 영역의 양식 칸 내용이 들어 있을 수 있어 XFA 양식 정보를 뺐습니다. XFA 를 쓰는 뷰어에서는 양식이 원본과 다르게 보일 수 있습니다.";

/** 고칠 길(5단계 B2 D22 — 그림이 일부만 걸쳐 막히는 일이 없어져 그림 갈래를 뺐다) */
const FIX_OTHER = "그 영역을 실행 취소하거나 막는 편집을 되돌리세요";

/**
 * 내려받기·추출의 redact-blocked 거절 이유(D17 — 괄호 안에 들어가 마침표 없음): 막힌 영역 수, 쪽(지금 차례로 1부터 — 차례에 없으면 쪽 없이)과 까닭, 고칠 길
 */
export function redactBlockedText(fault: RedactFault | undefined, order: readonly PageId[]): string {
  const areas = fault?.pages.flatMap((p) => p.areas.map((a) => ({ page: p.page, reason: a.reason }))) ?? [];
  if (areas.length === 0) return `가린 영역을 다시 지울 수 없게 되었습니다. ${FIX_OTHER}`;
  const seen = new Map<string, string>();
  for (const a of areas) {
    const at = order.indexOf(a.page);
    const where = at >= 0 ? `${num(at + 1)}쪽: ` : "";
    seen.set(`${where}${a.reason}`, `${where}${blockReasonText(a.reason)}`);
  }
  return `가린 영역 ${num(areas.length)}개를 다시 지울 수 없게 되었습니다 — ${[...seen.values()].join("; ")}. ${FIX_OTHER}`;
}
