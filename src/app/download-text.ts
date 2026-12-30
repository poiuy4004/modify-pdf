// 결과 파일(내려받기·추출·나누기)의 화면 문구: 결과 안내(엔진 BuildNotice + 수치 BuildDetail), 실패 이유, 진행 문구.
// 결과 안내는 사실만 말한다 — 수치는 엔진이 실제로 한 것(BuildDetail)이고, 끼워 넣은 문서 이름은 displayFileName(보이지 않는 글자를
// 빼 문장이 뒤집히지 않게)으로 넣는다. 실패 이유는 오류 종류에서 고른 사용자용 문구다. 엔진 메시지 원문·스택은 보이지 않는다(파일
// 내용·암호가 섞일 수 있다 — describe-error.ts 는 로그용 요약이라 화면 문구로 쓰지 않는다).
import { scrubLimitedLine, scrubLines } from "./redact-scrub-text.ts";
import { displayFileName } from "../core/display-name.ts";
import { formatCount as num } from "../core/format-count.ts";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import type { RedactCounts } from "../core/redact-report.ts";
import { pendingCount } from "../core/redactions.ts";
import { paragraphEditsOn } from "../core/paragraph-edits.ts";
import { withObjectParticle } from "../core/josa.ts";
import { isEngineError } from "../engine/errors.ts";
import type { EngineErrorCode } from "../engine/errors.ts";
import type { LineEditCounts } from "../engine/build-notices.ts";
import type { BuildDetail, BuildNotice } from "../engine/protocol.ts";
import type { ExportJob } from "./app-store.ts";
import { MissingAssetError } from "./engine-payload.ts";
import { imageSummaryLine } from "./image-edit-text.ts";
import { FORM_XFA_TEXT, formFillText, formFlattenText, ZERO_FORMS } from "./form-download-text.ts";
import { paragraphSummary } from "./paragraph-summary.ts";
import { LINE_SAVE_TEXT, refusedAtText, summaryLines } from "./line-text.ts";
import { changedPages, type RedactUi } from "./redact-state.ts";
import { countsChangedText, loaderChangedText, pendingWarningText, REDACT_TAGS_TEXT, REDACT_XFA_TEXT, redactBlockedText, redactSavedText } from "./redact-text.ts";

const NO_IMAGE_EDITS = { transformed: 0, removed: 0, replaced: 0, dataKept: 0 } as const;
const IMAGE_NONE_TEXT = "고친 그림이 없습니다";
const NO_PARAGRAPH_EDITS = { total: 0, fallback: 0, overlap: 0 } as const;
const NO_LINE_EDITS = { total: 0, erased: 0, shifted: 0, bold: 0, imported: 0, sameName: 0, fallback: 0 } as const;

/** 엔진의 칸 이름(sameName) → 갈래 이름("same-name"). 칸이 없는(글자 그대로 적은 detail) 값은 0 으로 읽는다 */
function lineCounts(c: Partial<LineEditCounts> | undefined): Parameters<typeof summaryLines>[0] {
  const n = { ...NO_LINE_EDITS, ...c };
  return { total: n.total, erased: n.erased, shifted: n.shifted, bold: n.bold, imported: n.imported, "same-name": n.sameName, fallback: n.fallback };
}

/** 결과 파일을 만드는 일: 내려받기·추출(AppState 의 같은 이름 칸)과 나누기(과제 15 — AppState.split) */
export type ResultJob = ExportJob | "split";

/** 원본 번호 → 원래 파일 이름(문구에 넣을 때 displayFileName 으로 다듬는다) */
export type SourceNameOf = (id: SourceId) => string;

/**
 * 결과에서 빠진 쪽을 부르는 말. 내려받기는 사용자가 지운 쪽이고, 추출·나누기는 아무것도 지우지 않았다(그 결과에 넣지 않은 쪽 — 스펙 4.5
 * "빠진 쪽은 지운 쪽과 같게 다룬다" — 과제 13 검토 Minor 1)
 */
const goneOf = (job: ResultJob) => (job === "download" ? "지운 쪽" : "결과에 없는 쪽");

type NoticeWriter = (d: BuildDetail, nameOf: SourceNameOf, job: ResultJob) => string;

/** 끼워 넣은 문서들의 이름(「, 」 로 잇고 뒤에 " 의"). 이름을 모르면 "문서의" */
function insertedNames(d: BuildDetail, nameOf: SourceNameOf): string {
  const names = d.unprotectedSources.map((id) => displayFileName(nameOf(id))).filter((n) => n !== "");
  return names.length === 0 ? "문서의" : `${names.join(", ")} 의`;
}

/**
 * 서명 알림: 엔진이 알려 준 까닭(signatureCauses — 서명 값이 든 칸, 사용 권한 서명 /Perms 를 뺌)대로 있던 것만 말한다(과제 13 검토 Minor 3).
 * 까닭이 없는 옛 결과는 둘을 아우르는 문구. signedFields 는 서명 칸을 셀 수 없었을 때도 참이라 칸 모양은 "있었다면"으로 둔다
 */
function signaturesText(d: BuildDetail): string {
  const causes = d.signatureCauses;
  const fieldsTail = "서명 칸이 있었다면 그 모양은 남습니다.";
  if (causes !== undefined && causes.signedFields && !causes.usageRights) return `문서에 든 전자서명은 결과 파일에서 더 이상 유효하지 않습니다. ${fieldsTail}`;
  if (causes !== undefined && !causes.signedFields && causes.usageRights) return "이 문서의 사용 권한 서명은 결과 파일에서 유효하지 않아 뺐습니다.";
  return `전자서명과 사용 권한 서명은 결과 파일에서 더 이상 유효하지 않습니다. ${fieldsTail}`;
}

/** 그 알림이 가리기가 지운 것 때문인가 — 가리기를 썼고 바탕 쪽은 지우지 않았다(5단계 B1 과제 9 — 과제 6c 이음매). 칸이 없는 옛 detail 은 거짓 */
const byRedaction = (d: BuildDetail): boolean => d.redactions !== undefined && d.basePagesRemoved === false;

function tagsText(d: BuildDetail, job: ResultJob): string {
  const reader = "화면 낭독기가 문서 구조를 읽지 못할 수 있습니다.";
  // 쪽을 지우지 않은 가리기는 구조 정보를 일부만 정리하면 알리지 않고(엔진), 통째로 뺄 때만 이 알림이 난다
  if (byRedaction(d)) return REDACT_TAGS_TEXT;
  if (job === "download") {
    return d.tagsRemovedWhole
      ? `쪽을 지워서 접근성 태그(문서 구조 정보)를 모두 뺐습니다. ${reader}`
      : "지운 쪽의 접근성 태그(문서 구조 정보)를 뺐습니다. 남은 쪽의 태그는 그대로입니다.";
  }
  return d.tagsRemovedWhole
    ? `결과에 없는 쪽이 있어 접근성 태그(문서 구조 정보)를 모두 뺐습니다. ${reader}`
    : "결과에 없는 쪽의 접근성 태그(문서 구조 정보)를 뺐습니다. 결과에 든 쪽의 태그는 그대로입니다.";
}

/** BuildNotice 종류가 늘면 satisfies 가 빠진 문구를 타입 오류로 알린다. 모든 줄은 마침표로 끝난다(과제 13 검토 Minor 5) */
const NOTICE_TEXT = {
  "restrictions-removed": () => "결과 파일에는 편집 제한이 없습니다.",
  "encryption-upgraded": () => "암호 방식이 AES-256 으로 바뀝니다. 암호는 같습니다.",
  // 엔진은 입력한 암호가 열기 암호인지 권한 암호인지 가려내지 못한다(build.ts). 권한 암호를 넣었다면 그것이 열기 암호가 된다.
  "entered-password-applied": () => "결과 파일은 이 문서를 열 때 입력한 암호로 열립니다.",
  "inserted-encryption-dropped": (d, nameOf) => `끼워 넣은 ${insertedNames(d, nameOf)} 암호는 결과 파일에 걸리지 않습니다.`,
  "signatures-invalidated": (d) => signaturesText(d),
  "tags-removed": (d, _nameOf, job) => tagsText(d, job),
  "inserted-forms-static": () => "끼워 넣은 문서의 양식 칸은 입력할 수 없는 모양으로만 남습니다.",
  "inserted-forms-missing-appearance": (d) =>
    `끼워 넣은 문서의 양식 칸 ${num(d.lostWidgets)}개는 그릴 모양이 없거나 놓을 자리를 알 수 없어 결과 파일에 나타나지 않습니다.`,
  "inserted-forms-stale-appearance": () => "끼워 넣은 문서는 뷰어가 양식 칸 모양을 다시 그리게 한 문서라, 남은 모양이 입력한 값과 다를 수 있습니다.",
  "bookmarks-removed": (d, _nameOf, job) =>
    `${job === "download" ? "대상 쪽이 없어진" : "대상 쪽이 결과에 없는"} 책갈피 ${num(d.removedBookmarks)}개를 지웠습니다.`,
  // 바탕: 결과에 없는 쪽을 가리킴. 끼워 넣은 쪽: 대상이 함께 들어오지 않았거나 원본에서 목적지를 풀지 못함(build-notices.ts)
  "links-removed": (d) => `대상 쪽이 결과에 없거나 찾을 수 없는 링크 ${num(d.removedLinks)}개를 지웠습니다.`,
  "actions-removed": (d, _nameOf, job) =>
    `결과에 맞지 않는 ${d.removedActions === undefined || d.removedActions === 0 ? "동작을" : `동작 ${num(d.removedActions)}개를`} 뺐습니다` +
    `(${goneOf(job)}·칸을 가리키던 동작, 끼워 넣은 문서의 스크립트·양식 동작 등). 링크·버튼 자체는 남습니다.`,
  // 엔진은 바탕 쪽이 하나라도 빠지면 XFA 에 그 쪽의 내용이 있는지 보지 않고 뺀다(build-doc-rights.ts) — "있을 수 있어"(과제 13 검토 Minor 2)
  "xfa-removed": (d, _nameOf, job) => byRedaction(d) ? REDACT_XFA_TEXT :
    `${goneOf(job)}의 내용이 들어 있을 수 있어 XFA 양식 정보를 뺐습니다. XFA 를 쓰는 뷰어에서는 양식이 원본과 다르게 보일 수 있습니다.`,
  // 편집한 저장 전반(편집 뒤 적합성을 보장할 수 없음)과 열기 암호를 다시 거는 경우를 함께 낸다
  "pdfa-removed": () => "편집한 문서는 PDF/A 적합성을 보장할 수 없어 PDF/A 표시를 뺐습니다.",
  // 3단계 과제 8: 넣은 텍스트의 글자 수는 엔진이 실제로 찍은 수(BuildDetail), 태그 알림은 결과에 태그가 남은 문서에만
  "text-fallback": (d) => `고른 글꼴에 없는 글자 ${num(d.fallbackChars)}자를 본고딕 보통으로 찍었습니다.`,
  // 판정은 "고른 글꼴과 본고딕 보통(대체 글꼴)에 모두 없음"이다(text-layout.ts) — 다른 보유 글꼴은 찾지 않으므로 "보유 글꼴에 없는"이라 하지 않는다
  "text-missing": (d) => `고른 글꼴과 본고딕 보통에 없는 글자 ${num(d.missingChars)}자는 빈 네모로 찍었습니다.`,
  "untagged-additions": () => "넣은 내용에는 접근성 태그가 없습니다.",
  // 4단계 A(과제 11): 글 편집의 곳 수 요약(갈래별 — 0 인 갈래는 뺀다, 스펙 5.3)을 한 줄로. 문구는 line-text.ts
  "line-edits": (d) => summaryLines(lineCounts(d.lineEdits)).map((l) => `${l}.`).join(" "),
  "line-erased-traces": () => LINE_SAVE_TEXT.erasedTraces,
  "line-edits-untagged": () => LINE_SAVE_TEXT.untagged,
  // 5단계 D(과제 11 — D24): 문단 요약 한 줄. paragraphEdits 가 없는 옛 detail 은 0 으로 읽어 빈 문구(noticeLines 가 거른다). 문구는 paragraph-summary.ts(첫 화면 — paragraph-text.ts 가 아니다, D38)
  "paragraph-edits": (d) => { const s = paragraphSummary(d.paragraphEdits ?? NO_PARAGRAPH_EDITS); return s === "" ? "" : `${s}.`; },
  // 5단계 A(과제 5 — D15): 기존 그림 편집의 갈래별 수. 문구는 image-edit-text.ts. images 가 없는 옛 detail 은 0 으로 읽는다(엔진은 0 이면 이 알림을 내지 않는다)
  "image-edits": (d) => `${imageSummaryLine({ ...NO_IMAGE_EDITS, ...d.images }) ?? IMAGE_NONE_TEXT}.`,
  // 5단계 B1(과제 6b·9): 가린 영역에서 지운 것의 합계 — 갈래별(0 은 뺌)·걸쳐 남긴 도형·사실 줄(남는 그림·폼, 다시 쓰기 사실, 풀개 실패 — 5단계 B2 과제 10,
  // 확인 창과 같은 redactFactLines). 문구는 redact-text.ts
  redactions: (d) => redactSavedText(d.redactions),
  // 5단계 C(과제 10 — D22): 양식 채우기 셈. forms 가 없는 옛 detail 은 0 으로 읽는다(image-edits 와 같은 꼴). 문구는 form-download-text.ts
  "form-filled": (d) => formFillText({ ...ZERO_FORMS, ...d.forms }),
  "form-xfa-removed": () => FORM_XFA_TEXT,
  "form-flattened": (d) => formFlattenText({ ...ZERO_FORMS, ...d.forms }),
} as const satisfies Record<BuildNotice, NoticeWriter>;

/**
 * 결과 안내 한 줄(스펙 5.4). nameOf 는 끼워 넣은 원본의 이름을 찾는다(만들기를 시작한 상태의 sources). job 은 빠진 쪽을 부르는 말을
 * 고른다(기본 내려받기). 나누기는 파일마다의 알림을 모은 문구가 따로 있다(split-text.ts)
 */
export function noticeText(notice: BuildNotice, detail: BuildDetail, nameOf: SourceNameOf, job: ResultJob = "download"): string {
  return NOTICE_TEXT[notice](detail, nameOf, job);
}

/** 결과 안내 창의 줄들(알림 차례대로) */
export function noticeLines(notices: readonly BuildNotice[], detail: BuildDetail, nameOf: SourceNameOf, job: ResultJob = "download"): string[] {
  return notices.map((n) => noticeText(n, detail, nameOf, job)).filter((t) => t !== ""); // 빈 문구(셈이 모두 0 인 양식 줄 — 5단계 C 개정 2 N5)는 줄을 내지 않는다
}

/**
 * 가리기의 앱 쪽 요약 줄(5단계 B1 과제 9): 만든 상태의 적용하지 않은 영역 수(개정 1 I9 — 원본 그대로 저장이면 엔진 알림이 없으므로 상태에서 센다)와
 * 적용 때 기억한 셈·쪽 사실과 다른 쪽(I10 — detail.redactionReports 와 견준다, 쪽 번호는 만든 상태의 차례. 쪽 사실은 5단계 B2 과제 9). 풀개 불러오기 실패가 낀
 * 다름은 편집 탓으로 말하지 않고 따로 알린다(과제 10 — 조정 판정 3). 없으면 빈 배열
 */
export function redactDownloadLines(state: DocState, detail: BuildDetail | null, memory: Pick<RedactUi, "appliedCounts" | "appliedPages">): string[] {
  const changed = changedPages(detail?.redactionReports ?? [], memory.appliedCounts, state.order, memory.appliedPages);
  const scrubbed = [...scrubLines(detail?.scrubs ?? {}), scrubLimitedLine(detail?.scrubsLimited ?? 0)]; // 지운 것과 지우지 못한 것(5단계 B3 과제 13)
  return [pendingWarningText(pendingCount(state)), countsChangedText(changed.edited), loaderChangedText(changed.loader), ...scrubbed].filter((l): l is string => l !== null);
}

export const DOWNLOAD_PROGRESS_TEXT = "결과 파일을 만드는 중…";
export const EXTRACT_PROGRESS_TEXT = "추출할 파일을 만드는 중…";

/** 저장 함수(임시 링크)가 실패했을 때 실패 문구에 넘기는 표시 */
export const SAVE_FAILED = Symbol("save-failed");

/** 보기 전용 문서에 편집 기록이 있을 때(리듀서가 막으므로 생기지 않아야 한다 — 이중 안전) */
export const VIEW_ONLY_EDITED = Symbol("view-only-edited");

const SOURCE_RETRY = "파일이 옮겨지거나 바뀌지 않았는지 확인한 뒤 다시 시도해 주세요";
const REOPEN_FAILED = "원본 파일을 다시 읽지 못했습니다";
const PASSWORD_REOPEN = "암호 문서를 다시 여는 데 실패했습니다";

type ReasonWriter = (gone: string) => string;

const REASON_BY_CODE = {
  "not-pdf": () => REOPEN_FAILED,
  damaged: () => REOPEN_FAILED,
  "password-required": () => PASSWORD_REOPEN,
  "password-incorrect": () => PASSWORD_REOPEN,
  undecryptable: () => PASSWORD_REOPEN,
  "encryption-unverified": () => "문서의 암호 정보를 확인하지 못했습니다",
  "content-undecodable": () => "문서 내용을 풀지 못했습니다",
  "structure-mismatch": () => "화면과 편집 엔진이 문서 구조를 다르게 읽었습니다",
  internal: () => "결과 파일을 만드는 엔진에 문제가 생겼습니다",
  // 사용자가 만들기를 취소했다(cancelBuild). 화면은 취소를 실패로 알리지 않는다(export-run.ts) — 이중 안전용 문구
  cancelled: () => "결과 파일 만들기를 취소했습니다",
  // 화면이 쥔 원본 파일을 다시 읽지 못했다(옮기거나 바꿈). 엔진은 기억을 남겨 다음 시도 때 다시 읽는다. 이름은 sourceUnreadable 이 붙인다
  "source-unreadable": () => `${REOPEN_FAILED}. ${SOURCE_RETRY}`,
  // 만들기가 편집 엔진이 더는 들고 있지 않은 원본을 가리켰다(그 원본을 뺀 뒤의 늦은 요청 — 과제 6 재검토 M-D). 화면 상태와 엔진이 어긋났다
  "source-missing": () => "편집 엔진이 이 결과에 필요한 원본 파일을 더는 들고 있지 않습니다. 문서를 다시 열어 주세요",
  // 결과에서 빠진 쪽의 내용이 남지 않는다고 확인하지 못해 멈춘 안전 실패(엔진 과제 7). 빠진 쪽을 부르는 말은 일의 종류대로
  "unsafe-unreadable": (gone) => `${gone}과 함께 쓰는 내용을 읽지 못해, ${gone}의 내용이 결과에 남지 않는다고 확인할 수 없었습니다`,
  "unsafe-limit": (gone) => `문서가 너무 크거나 복잡해, ${gone}의 내용이 결과에 남지 않는다고 끝까지 확인하지 못했습니다`,
  "unsafe-remnant": (gone) => `${gone}의 내용이 정리하지 못한 다른 경로로 결과에 남을 수 있어 만들지 않았습니다`,
  "pdfa-unencryptable": () => "암호를 다시 걸려면 PDF/A 표시를 빼야 하는데 빼지 못했습니다",
  "content-unwrappable": () => "이 쪽의 원래 내용을 읽지 못해, 넣은 내용을 그 쪽에 쓸 수 없습니다",
  "object-unwritable": () => "넣은 내용 가운데 파일에 쓰지 못한 것이 있습니다",
  "font-unavailable": () => "글꼴 파일이 준비되지 않아 글을 쓸 수 없습니다",
  // 글 편집을 저장에서 다시 계산했더니 받아들일 수 없다(4단계 A 과제 9). 줄(EngineError.line)의 쪽을 알면 failureReason 이 그 쪽을 가리킨다
  "line-edit-refused": () => LINE_SAVE_TEXT.refused,
  // 새 글자 글꼴 등록소(4단계 C D5): 모르는 열쇠는 엔진 클라이언트가 한 번 다시 등록하고도 모를 때만 여기까지 온다
  "font-unknown": () => "글꼴 파일이 준비되지 않아 글을 쓸 수 없습니다",
  "font-limit": () => "넣은 글꼴이 너무 많아 처리하지 못했습니다",
  // 그림 편집을 저장에서 다시 계획했더니 받아들일 수 없다(5단계 A — 계획 D11). 그리기별 문구는 앱의 image-edit-text.ts(뒤 과제)
  "image-edit-refused": () => "고친 그림을 결과 파일에 쓸 수 없습니다",
  // 적용된 가리기 영역을 다시 지울 수 없게 되었다(5단계 B1 — 계획 D17). 막힌 영역(EngineError.redact)이 있으면 failureReason 이 쪽·까닭·고칠 길을 붙인다
  "redact-blocked": () => redactBlockedText(undefined, []),
} as const satisfies Record<EngineErrorCode, ReasonWriter>;

const UNKNOWN_REASON = "알 수 없는 문제가 생겼습니다";
/** 상태가 가리키는 그림·글꼴이 창고에 없어 엔진에 보낼 짐을 만들지 못함(3단계 과제 10 — engine-payload.ts) */
const MISSING_ASSET_REASON = "넣은 그림이나 글꼴을 찾지 못해 결과 파일을 만들지 못했습니다";
const SAVE_REASON = "브라우저가 파일을 저장하지 못했습니다";
const VIEW_ONLY_REASON = "보기 전용 문서라 편집한 내용을 결과 파일에 넣을 수 없습니다";

/** 만들기가 쓰던 원본들(번호 → 이름). 실패 문구가 다시 읽지 못한 원본의 이름을 찾는다 */
export type SourceNames = Readonly<Record<SourceId, { readonly name: string }>>;

/**
 * 원본을 다시 읽지 못함: 엔진이 원본 번호(EngineError.sourceId)를 알려 주면 그 파일, 모르면 만들기가 쓰던 원본 — 하나면 그 파일,
 * 여럿이면 "가운데 하나". 조사는 이름의 끝소리로 고른다(과제 13 검토 Minor 4)
 */
function sourceUnreadable(sourceId: SourceId | undefined, sources: SourceNames): string {
  const known = sourceId === undefined ? undefined : sources[sourceId];
  const names = (known !== undefined ? [known] : Object.values(sources)).map((s) => displayFileName(s.name)).filter((n) => n !== "");
  if (names.length === 0) return REASON_BY_CODE["source-unreadable"]();
  const which = names.length === 1 ? withObjectParticle(names[0]!) : `${names.join(", ")} 가운데 하나를`;
  return `원본 파일 ${which} 다시 읽지 못했습니다. ${SOURCE_RETRY}`;
}

const FAILED_PREFIX = {
  download: "내려받기에 실패했습니다.",
  extract: "추출에 실패했습니다.",
  split: "나누기에 실패했습니다.",
} as const satisfies Record<ResultJob, string>;

/**
 * 실패의 이유(괄호 안 부분). sources: 그 만들기가 쓰던 원본(원본을 다시 읽지 못함에). order: 지금 상태의 쪽 차례 — 저장에서 거절된 글
 * 편집(line-edit-refused)의 줄(EngineError.line)이 그 차례에 있으면 "○쪽의 고친 줄…"로 가리킨다(4단계 A 과제 11). docs: 지금 상태 — 그 줄이 그 쪽
 * 문단 편집에 들면 "○쪽의 고친 문단…"으로 가른다(5단계 D 과제 15 고침 2)
 */
export function failureReason(job: ResultJob, e: unknown, sources: SourceNames = {}, order: readonly PageId[] = [], docs?: Pick<DocState, "paragraphEdits">): string {
  if (e === SAVE_FAILED) return SAVE_REASON;
  if (e === VIEW_ONLY_EDITED) return VIEW_ONLY_REASON;
  if (e instanceof MissingAssetError) return MISSING_ASSET_REASON;
  if (!isEngineError(e)) return UNKNOWN_REASON;
  if (e.code === "line-edit-refused" && e.line !== undefined && order.includes(e.line.page)) {
    const { page, line } = e.line;
    return refusedAtText(order.indexOf(page) + 1, docs !== undefined && paragraphEditsOn(docs, page).some((p) => p.lines.includes(line)));
  }
  if (e.code === "redact-blocked") return redactBlockedText(e.redact, order);
  return e.code === "source-unreadable" ? sourceUnreadable(e.sourceId, sources) : REASON_BY_CODE[e.code](goneOf(job));
}

/** 결과 파일 만들기 실패 문구: "내려받기에 실패했습니다. (이유)". order·docs 는 failureReason 과 같다 */
export function exportFailureText(job: ResultJob, e: unknown, sources: SourceNames = {}, order: readonly PageId[] = [], docs?: Pick<DocState, "paragraphEdits">): string {
  return `${FAILED_PREFIX[job]} (${failureReason(job, e, sources, order, docs)})`;
}

/** 결과 파일을 저장한 뒤 상태 알림으로 읽는 문구(과제 15 검토 B-2): 「보고서-편집.pdf를 저장했습니다.」 */
export function savedFileText(name: string): string {
  return `${withObjectParticle(displayFileName(name) || name)} 저장했습니다.`;
}
