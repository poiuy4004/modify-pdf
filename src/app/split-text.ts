// 나누기(과제 15)의 화면 문구: 파일마다의 결과 안내를 모은 줄, 실패 문구. 안내는 사실대로 — 파일마다 따로 센 수(책갈피·링크·동작)는
// 같은 책갈피가 여러 파일에서 다시 세여 합이 원본의 수보다 훨씬 커지므로(500개 파일이면 수십만) 수를 말하지 않고, 몇 개 파일에서
// 무엇이 빠졌고 파일마다 무엇이 남는지를 말한다(과제 15 검토 B-4).
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import { addTotals } from "../core/redact-report.ts";
import type { BuildDetail, BuildNotice } from "../engine/protocol.ts";
import { failureReason, noticeText, SAVE_FAILED, type SourceNameOf, type SourceNames } from "./download-text.ts";
import { redactSavedText } from "./redact-text.ts";
import { mergeScrubDetail } from "./split-scrubs.ts";
import { mergeFormDetail } from "./split-forms.ts";

/** 4GB 초과(과제 15 검토 B-6): 같은 방식으로 다시 해도 같으므로 [다시 시도] 대신 조각 수를 줄이라고 안내한다 */
export const SPLIT_TOO_LARGE_TEXT =
  "결과가 4GB 를 넘어 ZIP 하나로 묶을 수 없습니다. 이 편집기는 4GB 를 넘는 ZIP 을 만들지 않습니다. 조각 수를 줄이면(한 파일에 더 많은 쪽을 묶으면) 크기가 줄 수 있습니다.";
/** 진행 이름표(과제 15 검토 B-5): 「파일 4개를 만드는 중 (1/4)」 — 괄호 안은 끝난 파일 수 */
export const SPLIT_PROGRESS_LABEL = (done: number, total: number) => `파일 ${num(total)}개를 만드는 중 (${num(done)}/${num(total)})`;

const num = (n: number) => n.toLocaleString("ko-KR");

/** 파일 하나의 결과 안내 */
export interface PieceNotices {
  readonly notices: readonly BuildNotice[];
  readonly detail: BuildDetail;
}

/** 파일마다의 알림을 하나로 모은다: 종류는 합집합(처음 나온 차례), 개수는 더하고, 원본 목록은 합친다 */
export function mergeNotices(results: readonly PieceNotices[]): { notices: BuildNotice[]; detail: BuildDetail } {
  const notices = [...new Set(results.flatMap((r) => r.notices))];
  const sum = (pick: (d: BuildDetail) => number | undefined) => results.reduce((n, r) => n + (pick(r.detail) ?? 0), 0);
  const unprotected = [...new Set<SourceId>(results.flatMap((r) => r.detail.unprotectedSources))];
  const causes = results.map((r) => r.detail.signatureCauses).filter((c) => c !== undefined);
  const detail: BuildDetail = {
    removedBookmarks: sum((d) => d.removedBookmarks),
    removedLinks: sum((d) => d.removedLinks),
    unprotectedSources: unprotected,
    lostWidgets: sum((d) => d.lostWidgets),
    tagsRemovedWhole: results.some((r) => r.detail.tagsRemovedWhole),
    removedActions: sum((d) => d.removedActions),
    // 넣은 텍스트의 글자 수: 파일마다 실제로 찍은 수의 합(3단계 과제 8)
    fallbackChars: sum((d) => d.fallbackChars),
    missingChars: sum((d) => d.missingChars),
    ...(causes.length === 0 ? {} : { signatureCauses: { signedFields: causes.some((c) => c.signedFields), usageRights: causes.some((c) => c.usageRights) } }),
    ...mergeRedactions(results.map((r) => r.detail)),
    ...mergeScrubDetail(results.map((r) => r.detail)), // 지운 셈(5단계 B3 과제 13 — split-scrubs.ts)
    ...mergeFormDetail(results.map((r) => r.detail)), // 양식 채우기 셈(5단계 C 과제 10 — split-forms.ts)
  };
  return { notices, detail };
}

/**
 * 가리기 칸(5단계 B1 과제 9 — 과제 6b 넘김): 셈은 갈래별로 더하고(addTotals — 쪽 rewrite·whole 합과 풀개 불러오기 실패도, 5단계 B2 과제 9. 파일에 남는 그림·폼 수는 파일마다의 합 — 화면 줄은 합을 쓰지 않는다, redactionsLine), 쪽별 셈은 잇고, 바탕 쪽 지움은 하나라도 참
 * (칸이 없는 옛 값은 참으로 — 지금 문구 그대로)이면 참. 가리기를 쓴 조각이 없으면 칸이 없다
 */
function mergeRedactions(details: readonly BuildDetail[]): Pick<BuildDetail, "redactions" | "redactionReports" | "basePagesRemoved"> {
  const redacted = details.filter((d) => d.redactions !== undefined);
  if (redacted.length === 0) return {};
  return {
    redactions: redacted.map((d) => d.redactions!).reduce(addTotals),
    redactionReports: redacted.flatMap((d) => d.redactionReports ?? []),
    basePagesRemoved: redacted.some((d) => d.basePagesRemoved !== false),
  };
}

function tagsLine(results: readonly PieceNotices[]): string {
  const withTags = results.filter((r) => r.notices.includes("tags-removed"));
  const whole = withTags.filter((r) => r.detail.tagsRemovedWhole).length;
  const partial = withTags.length - whole;
  const reader = "화면 낭독기가 문서 구조를 읽지 못할 수 있습니다.";
  if (whole === 0) return `파일 ${num(partial)}개에서 그 파일에 없는 쪽의 접근성 태그(문서 구조 정보)를 뺐습니다. 파일에 든 쪽의 태그는 그대로입니다.`;
  if (partial === 0) return `파일 ${num(whole)}개에서 접근성 태그(문서 구조 정보)를 모두 뺐습니다. ${reader}`;
  return `파일 ${num(whole)}개에서는 접근성 태그(문서 구조 정보)를 모두 뺐고, 파일 ${num(partial)}개에서는 그 파일에 없는 쪽의 태그만 뺐습니다. ${reader}`;
}

/**
 * 가리기 줄: 지운 갈래의 셈·쪽 사실은 쪽마다 한 파일에만 들어 더해도 겹치지 않는다. 남는 그림·폼 수는 같은 객체가 여러 파일에서 다시 세이므로 합하지 않고
 * 그런 파일 수를 말한다(모듈 머리의 B-4 규칙, 5단계 B2 과제 10 — T10-1)
 */
function redactionsLine(results: readonly PieceNotices[], merged: BuildDetail): string {
  const c = merged.redactions;
  const head = redactSavedText(c === undefined ? undefined : { ...c, imageObjectsKept: 0, formObjectsKept: 0 });
  const files = (pick: (t: NonNullable<BuildDetail["redactions"]>) => number) => results.filter((r) => r.detail.redactions !== undefined && pick(r.detail.redactions) > 0).length;
  const kept: [number, string][] = [[files((t) => t.imageObjectsKept), "그림"], [files((t) => t.formObjectsKept), "묶음 그림"]];
  const tail = kept.filter(([n]) => n > 0).map(([n, what]) => ` 파일 ${num(n)}개에 다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 원래 내용이 남는 ${what}이 있습니다.`);
  return `${head}${tail.join("")}`;
}

/** 나누기 결과 안내 줄(알림 종류마다 한 줄, 처음 나온 차례). nameOf: 끼워 넣은 원본의 이름(나누기를 시작한 상태의 sources) */
export function splitNoticeLines(results: readonly PieceNotices[], nameOf: SourceNameOf): string[] {
  const merged = mergeNotices(results);
  const files = (kind: BuildNotice) => num(results.filter((r) => r.notices.includes(kind)).length);
  return merged.notices.map((kind) => {
    switch (kind) {
      case "bookmarks-removed":
        return `파일 ${files(kind)}개에서 대상 쪽이 그 파일에 없는 책갈피를 지웠습니다. 파일마다 그 파일의 쪽을 가리키는 책갈피만 남습니다.`;
      case "links-removed":
        return `파일 ${files(kind)}개에서 대상 쪽이 그 파일에 없거나 찾을 수 없는 링크를 지웠습니다. 파일마다 그 파일의 쪽을 가리키는 링크만 남습니다.`;
      case "actions-removed":
        return `파일 ${files(kind)}개에서 그 파일에 맞지 않는 동작을 뺐습니다. ` +
          "그 파일에 없는 쪽·칸을 가리키던 동작, 끼워 넣은 문서의 스크립트·양식 동작 등이고, 링크·버튼 자체는 남습니다.";
      case "tags-removed":
        return tagsLine(results);
      case "redactions":
        return redactionsLine(results, merged.detail);
      default:
        return noticeText(kind, merged.detail, nameOf, "split");
    }
  });
}

/** 파일 하나를 만들지 못함: "나누기에 실패했습니다. 3번째 파일을 만들지 못했습니다. (이유)" — index 는 1부터. order·docs: 지금 쪽 차례·상태(failureReason) */
export function splitFailureText(index: number, e: unknown, sources: SourceNames, order: readonly PageId[] = [], docs?: Pick<DocState, "paragraphEdits">): string {
  return `나누기에 실패했습니다. ${num(index)}번째 파일을 만들지 못했습니다. (${failureReason("split", e, sources, order, docs)})`;
}

/** ZIP 을 저장하지 못함 */
export function splitSaveFailureText(): string {
  return `나누기에 실패했습니다. (${failureReason("split", SAVE_FAILED)})`;
}
