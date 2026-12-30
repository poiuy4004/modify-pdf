// 저장 알림(과제 7): 딸린 것 정리의 결과를 알림 종류(BuildNotice)와 세부 수치(BuildDetail)로 모은다. 화면 문구는 과제 13 이 붙인다.
// 3단계 과제 8: 개체 써넣기의 글자 수(text-fallback·text-missing)와 태그 문서에 넣은 내용(untagged-additions)도 여기서 모은다.
import type { DocState, SourceId } from "../core/doc-state.ts";
import type { PageRebuild } from "./build-pages.ts";
import type { Settled } from "./build-dependents.ts";
import type { OpenedDocument } from "./open.ts";
import type { WriteReport } from "./draw-objects.ts";
import type { LineWriteReport } from "./text-edit-write.ts";
import type { ImageWriteReport } from "./image-edit-write.ts";
import type { RedactWriteResult } from "./redact-write.ts";
import type { Reach } from "./build-sweep.ts";
import type { ScrubHookResult } from "./build-scrub-hook.ts";
import { paragraphCounts } from "../core/paragraph-edits.ts";
import { redactTotals, type RedactPageReport, type RedactTotals } from "../core/redact-report.ts";
import type { ScrubCounts, ScrubFlag } from "../core/remnant-report.ts";
import type { FormFillReport } from "./form-fill.ts";
import type { FormFinishReport } from "./form-finish.ts";
import type { FormBuildCounts } from "./form-notices.ts";

/**
 * restrictions-removed: 원본의 편집·인쇄·복사·주석 제한이 결과에 없다.
 * encryption-upgraded: 원본 암호 방식이 pdf-lib 에 없어 AES-256 으로 올렸다.
 * entered-password-applied: 결과 파일은 사용자가 방금 입력한 암호로 열린다(입력한 것이 권한 암호였어도 — open.ts 참고).
 * inserted-encryption-dropped: 끼워 넣은 문서의 암호·제한은 결과에 따라오지 않는다(detail.unprotectedSources).
 * signatures-invalidated: 전자서명이 있던 문서(바탕 또는 끼워 넣은 것)를 다시 써서 서명이 더는 맞지 않는다. 사용 권한 서명(/Perms)을
 *   뺐을 때도(서명 칸이 없어도 — build-doc-rights.ts). 어느 쪽인지는 detail.signatureCauses.
 * tags-removed: 구조 정보(태그)에서 지운 쪽 부분을 뺐다(detail.tagsRemovedWhole 이면 통째로).
 * inserted-forms-static: 끼워 넣은 문서의 양식 칸을 모양만 남긴 그림으로 바꿨다(입력·값은 따라오지 않는다).
 * inserted-forms-missing-appearance: 그 가운데 모양이 없거나 놓을 수 없어 그리지 못한 칸이 있다(detail.lostWidgets).
 * inserted-forms-stale-appearance: 원본이 뷰어에게 모양을 다시 만들라고 했다(NeedAppearances) — 굳힌 모양이 값과 다를 수 있다.
 * bookmarks-removed: 지운 쪽을 가리키던 책갈피를 뺐다(detail.removedBookmarks).
 * links-removed: 링크 주석을 뺐다(detail.removedLinks) — 바탕: 결과에 없는 쪽을 가리킴. 끼워 넣은 쪽: 대상 쪽이 함께 들어오지 않았거나
 *   이름·쪽 번호 목적지를 원본에서 풀지 못함.
 * actions-removed: 주석·쪽·책갈피 등의 동작을 뺐다(주석 자체는 남는다, detail.removedActions) — 바탕: 동작이 가리키던 칸·주석·쪽이
 *   결과에 없음. 끼워 넣은 쪽: URI·GoTo·GoToR 밖의 동작(스크립트·양식 동작·실행 등)과 /AA 는 따라오지 않는다(스펙 5.2).
 * xfa-removed: 바탕 쪽을 지워 XFA 양식 정보(/AcroForm /XFA)를 뺐다(지운 쪽의 글을 들고 있다 — build-doc-rights.ts).
 * pdfa-removed: PDF/A 표시를 뺐다 — 편집한 저장(편집 뒤 적합성을 보장할 수 없다), 또는 열기 암호를 다시 걸어야 해서(암호를 건 문서는
 *   PDF/A 일 수 없다).
 * text-fallback: 넣은 텍스트에 고른 글꼴에 없는 글자가 있어 본고딕 보통(sans-400)으로 찍었다(detail.fallbackChars — 3단계 설계 결정 7·29).
 * text-missing: 고른 글꼴과 본고딕 보통에 모두 없는 글자가 있어 고른 글꼴의 .notdef(네모)로 찍었다(detail.missingChars — 다른 보유 글꼴은
 *   찾지 않는다, 3단계 설계 결정 7).
 * untagged-additions: 결과에 구조 정보(/StructTreeRoot)가 남아 있는 문서에 개체를 넣었다 — 넣은 내용(쪽 내용의 꼬리·주석)은 구조 트리에
 *   넣지 않는다(스펙 5.4).
 * line-edits: 기존 글을 고쳤다(4단계 A, 계획 D22 — 갈래별 곳 수는 detail.lineEdits).
 * line-erased-traces: "지움" 갈래의 편집이 있다 — 지운 글자는 쪽에서 사라지지만 문서 정보·글꼴 자료에 흔적이 남을 수 있다(스펙 6.4).
 * line-edits-untagged: 결과에 구조 정보가 남아 있는 문서에서 글을 고쳤다 — 화면 낭독기가 읽는 글(구조 트리의 대체 글)은 그대로다(스펙 5.3).
 * paragraph-edits: 문단으로 다시 흘린 글이 있다(5단계 D 과제 11 — 계획 D24, 셈은 detail.paragraphEdits. 상태에서 센다).
 * image-edits: 기존 그림을 옮기거나 지우거나 갈았다(5단계 A 과제 5 — 계획 D15, 갈래별 수는 detail.images).
 * redactions: 적용된 가리기 영역의 내용을 지웠다(5단계 B1 과제 6b — 셈 합계와 파일에 남은 그림 수는 detail.redactions). 적용하지 않은 영역 수는
 *   앱이 상태에서 센다(개정 1 I9 — 원본 그대로 저장이면 이 알림이 없으므로).
 */
export type BuildNotice =
  | "restrictions-removed"
  | "encryption-upgraded"
  | "entered-password-applied"
  | "inserted-encryption-dropped"
  | "signatures-invalidated"
  | "tags-removed"
  | "inserted-forms-static"
  | "inserted-forms-missing-appearance"
  | "inserted-forms-stale-appearance"
  | "bookmarks-removed"
  | "links-removed"
  | "actions-removed"
  | "xfa-removed"
  | "pdfa-removed"
  | "text-fallback"
  | "text-missing"
  | "untagged-additions"
  | "line-edits"
  | "line-erased-traces"
  | "line-edits-untagged"
  | "paragraph-edits"
  | "image-edits"
  | "redactions"
  /** 5단계 C(과제 10): 양식 칸을 채웠다(셈 detail.forms) · 채워서 /XFA 를 뺐다 · 칸을 굳혔다(과제 11) */
  | "form-filled" | "form-xfa-removed" | "form-flattened";

/** 알림에 딸린 수치(원본 그대로면 모두 0·빈 것) */
export interface BuildDetail {
  removedBookmarks: number;
  removedLinks: number;
  /** 암호·제한이 있었는데 결과에 쪽이 든 끼워 넣은 원본(상태의 sources 순서) */
  unprotectedSources: SourceId[];
  lostWidgets: number;
  tagsRemovedWhole: boolean;
  /**
   * 뺀 동작 수(actions-removed). 선택 필드인 까닭: 화면 시험(src/app/download.test.ts)이 detail 을 글자 그대로 적고 있어, 그 파일의
   * 주인(과제 13)이 고칠 때까지 없으면 0 으로 읽는다. 엔진은 다시 쓴 저장에서 늘 채운다.
   */
  removedActions?: number;
  /**
   * signatures-invalidated 의 까닭(둘 다일 수 있다). signedFields: 서명 값이 든 서명 칸이 있었다(바탕 또는 결과에 쪽이 든 끼워 넣은 원본.
   * 서명 칸 구조를 셀 수 없었으면 있는 것으로 — 알림과 같은 규칙). usageRights: 바탕 카탈로그의 사용 권한 서명(/Perms)을 뺐다.
   * 둘 다 false 면 알림이 없다. 선택 필드인 까닭은 removedActions 와 같다(화면은 없으면 까닭을 모르는 것으로 읽는다). 엔진은 늘 채운다.
   */
  signatureCauses?: SignatureCauses;
  /** 본고딕 보통으로 대신 찍은 글자 수(text-fallback — 3단계 과제 8). 개체 없는 저장은 0 */
  readonly fallbackChars: number;
  /** 고른 글꼴과 본고딕 보통에 모두 없어 네모로 찍은 글자 수(text-missing). 개체 없는 저장은 0 */
  readonly missingChars: number;
  /**
   * 글 편집 수와 갈래별 곳 수(편집 하나가 두 갈래면 두 수에 모두 든다 — 4단계 A 과제 10). 선택 필드인 까닭은 removedActions 와 같다
   * (화면 시험들이 detail 을 글자 그대로 적고 있다 — 없으면 0 으로 읽는다). 엔진은 늘 채운다
   */
  readonly lineEdits?: LineEditCounts;
  /**
   * 기존 그림 편집 수(5단계 A 과제 4 — 계획 D15): 옮김·크기·돌림, 지움, 갈아 끼움, 그리고 지우거나 갈았는데 그림 자료가 다른 곳에 남은 그림 객체 수.
   * 선택 필드인 까닭은 lineEdits 와 같다(글자 그대로 적은 detail 은 없으면 0 으로 읽는다). 엔진은 늘 채운다
   */
  readonly images?: ImageEditCounts;
  /** 문단 편집 수(5단계 D 과제 11 — D24). 선택 필드인 까닭은 lineEdits 와 같다(글자 그대로 적은 detail 은 없으면 0 으로 읽는다). 엔진은 늘 채운다 */
  readonly paragraphEdits?: ParagraphEditCounts;
  /** 가리기 셈 합계와 쓸기 뒤 남은 그림 객체 수(5단계 B1 — RedactTotals). 적용된 영역이 없는 저장에는 없다 */
  readonly redactions?: RedactTotals;
  /**
   * 쪽별·영역별 가리기 셈(5단계 B1 과제 9 — 개정 1 I10: 화면이 적용 때 기억한 셈과 견줘 달라진 쪽을 알린다). redactions 와 함께만 있다.
   * 쪽 고유 번호·영역 id·까닭 코드·셈뿐이라 파일 내용이 없다
   */
  readonly redactionReports?: readonly RedactPageReport[];
  /**
   * 바탕 쪽을 하나라도 지웠는가(5단계 B1 과제 9): 거짓이면 tags-removed·xfa-removed 는 가리기가 지운 것 때문이다 — 화면이 "쪽을 지워서" 대신 가리기 문구를
   * 고른다. redactions 와 함께만 있다(가리기가 없는 저장은 쪽 지우기만이 그 알림의 까닭이다)
   */
  readonly basePagesRemoved?: boolean;
  /**
   * 지우기 걸이가 켜진 깃발마다 실제로 지운 셈(5단계 B3 과제 13 — D15: 확인 창의 scrubsIf 와 같은 규칙). 걸이가 돈 저장에만 있다(효력이 없으면 칸이 없다 —
   * 지금 detail 그대로). 나누기에서 모든 조각이 null 이면 null(mergeNotices). 셈·출처 이름뿐이라 글이 없다(GC29)
   */
  readonly scrubs?: Partial<Record<ScrubFlag, ScrubCounts>> | null;
  /** 한도에 걸려 지우지 못한 출처 수(책갈피·목적지 이름 — 조정자 판정 2). scrubs 와 함께만 있다 */
  readonly scrubsLimited?: number;
  /** 양식 채우기 셈(5단계 C 과제 10 — D22·D31). 셈이 하나라도 0 이 아닌 저장에만 있다. 셈뿐이라 칸 값이 없다(GC21) */
  readonly forms?: FormBuildCounts;
}

/**
 * 가리기 셈 합계(5단계 B1 — 영역 셈 합과 쓸기 뒤 남는 그림 객체 수. 5단계 B2 과제 9 가 쪽 rewrite·whole 합, loaderFailed, formObjectsKept 를 더해
 * core/redact-report.ts 로 옮겼다 — 확인 창과 같은 함수 redactTotals 로 낸다)
 */
export type { RedactTotals } from "../core/redact-report.ts";

/** 기존 그림 편집 수(D15 — 내려받기 요약 "그림: 옮김·크기 n, 지움 n, 갈아 끼움 n(그림 자료가 다른 곳에 남은 것 n)") */
export interface ImageEditCounts { readonly transformed: number; readonly removed: number; readonly replaced: number; readonly dataKept: number }

/** 글 편집 수와 갈래별 곳 수. bold = 흉내 굵게(4단계 B 의 D27), imported·sameName·fallback = 새 글자의 글꼴 갈래(4단계 C 의 D26 — 엔진은 늘 채우고, 글자 그대로 적은 detail 은 없으면 0 으로 읽는다) */
export interface LineEditCounts { readonly total: number; readonly erased: number; readonly shifted: number; readonly bold: number; readonly imported?: number; readonly sameName?: number; readonly fallback?: number }

/** 문단 편집 수(5단계 D — D24): 합계, 대체 글꼴로 찍은 문단, 겹침을 알고 적용한 문단 */
export interface ParagraphEditCounts { readonly total: number; readonly fallback: number; readonly overlap: number }

export interface SignatureCauses {
  signedFields: boolean;
  usageRights: boolean;
}

export const EMPTY_DETAIL: BuildDetail = {
  removedBookmarks: 0, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, removedActions: 0,
  signatureCauses: { signedFields: false, usageRights: false }, fallbackChars: 0, missingChars: 0,
  lineEdits: { total: 0, erased: 0, shifted: 0, bold: 0, imported: 0, sameName: 0, fallback: 0 },
  images: { transformed: 0, removed: 0, replaced: 0, dataKept: 0 },
  paragraphEdits: { total: 0, fallback: 0, overlap: 0 },
};

/** 다시 쓰기 한 번의 보고(rewritePipeline) */
export interface RewriteReport {
  readonly settled: Settled;
  readonly rebuilt: PageRebuild;
  /** 바탕 문서의 서명 수(다시 읽은 사본, 바꾸기 전). 셀 수 없으면 null */
  readonly baseSignatures: number | null;
  /** 카탈로그 /Perms(사용 권한 서명 등)를 뺐다 */
  readonly usageRightsRemoved: boolean;
  /** 개체 써넣기의 보고(3단계 과제 6). 개체가 없는 상태는 써넣기를 부르지 않아 null */
  readonly objects: WriteReport | null;
  /** 개체 써넣기 뒤 결과 카탈로그에 구조 정보(/StructTreeRoot 사전)가 남아 있다(untagged-additions) */
  readonly tagged: boolean;
  /** 글 편집 쓰기의 보고(4단계 A 과제 10). 글 편집이 없으면 NO_LINE_WRITES */
  readonly lineEdits: LineWriteReport;
  /** 그림 편집 쓰기의 보고(5단계 A 과제 4 — dataKept 는 쓸기 뒤). 그림 편집이 없으면 NO_IMAGE_WRITES */
  readonly images: ImageWriteReport;
  /** 가리기 쓰기의 보고(5단계 B1 과제 6a — 쪽마다 셈, 6b 가 정리할 계획). 적용된 영역이 없으면 걸음을 부르지 않아 null */
  readonly redactions: RedactWriteResult | null;
  /** 그리기를 지웠지만 쓸기 뒤에도 결과에 남는 그림 객체 수(D15 — 다른 곳에도 그려짐). 가리기가 없으면 0 */
  readonly redactionsKept: number;
  /** 사본을 뜬 원래 폼 가운데 쓸기 뒤에도 결과에 남는 수(D19 — 5단계 B2 과제 8b). 가리기가 없으면 0 */
  readonly redactionFormsKept: number;
  /** 마지막 쓸기의 닿음(지우기 걸이가 다시 쓸었으면 그 닿음 — 계획 요청의 같은 그림 대상 거르기, 5단계 B3 과제 9) */
  readonly reach: Reach;
  /** 지우기 걸이의 결과(D15 — 과제 10 이 알림·detail 에 쓴다). 효력이 없거나 report 모드면 null */
  readonly scrubs: ScrubHookResult | null;
  /** 양식 채우기(5단계 C 과제 10 — 채운 값이 없으면 NO_FILL)와 파이프라인 끝(report 모드면 NO_FINISH) */
  readonly forms: FormFillReport;
  readonly formsFinish: FormFinishReport;
}

/** 서명이 있었거나 셀 수 없었다(셀 수 없는 서명 칸 구조는 서명이 있을 수 있다 — 알리는 쪽이 안전) */
const signed = (n: number | null): boolean => n === null || n > 0;

/** 딸린 것 정리의 알림과 수치 */
export function dependentNotices(report: RewriteReport, sources: ReadonlyMap<SourceId, OpenedDocument>, state: DocState): { notices: BuildNotice[]; detail: BuildDetail } {
  const { settled, rebuilt } = report;
  const notes = [...rebuilt.insertedNotes.values()];
  const lostWidgets = notes.reduce((n, x) => n + x.flatten.lost, 0);
  const unprotectedSources = Object.keys(state.sources).filter((id) => rebuilt.insertedNotes.has(id) && sources.get(id)?.encryption != null);
  const notices: BuildNotice[] = [];
  const add = (cond: boolean, n: BuildNotice): void => {
    if (cond) notices.push(n);
  };
  add(unprotectedSources.length > 0, "inserted-encryption-dropped");
  const signatureCauses: SignatureCauses = {
    signedFields: signed(report.baseSignatures) || notes.some((x) => signed(x.signatures)),
    usageRights: report.usageRightsRemoved,
  };
  add(signatureCauses.signedFields || signatureCauses.usageRights, "signatures-invalidated");
  add(settled.structure.tagsRemoved, "tags-removed");
  add(notes.some((x) => x.flatten.touched > 0), "inserted-forms-static");
  add(lostWidgets > 0, "inserted-forms-missing-appearance");
  add(notes.some((x) => x.flatten.stale), "inserted-forms-stale-appearance");
  add(settled.removedBookmarks > 0, "bookmarks-removed");
  add(settled.removedLinks > 0, "links-removed");
  add(settled.removedActions > 0, "actions-removed");
  add(settled.xfaRemoved, "xfa-removed");
  const objects = report.objects;
  const fallbackChars = objects?.fallbackChars ?? 0, missingChars = objects?.missingChars ?? 0;
  add(fallbackChars > 0, "text-fallback");
  add(missingChars > 0, "text-missing");
  add(report.tagged && (objects?.objects ?? 0) > 0, "untagged-additions");
  const lines = report.lineEdits;
  add(lines.edits > 0, "line-edits");
  add(lines.erased > 0, "line-erased-traces");
  add(report.tagged && lines.edits > 0, "line-edits-untagged");
  const paragraphs = paragraphCounts(state); // 5단계 D(D24): 상태에서 센다 — 쓰기가 받지 못한 문단은 저장 자체가 거절된다(검사 6)
  add(paragraphs.total > 0, "paragraph-edits");
  const images = report.images;
  add(images.transformed + images.removed + images.replaced > 0, "image-edits");
  const redacted = report.redactions;
  add(redacted !== null && redacted.written.length > 0, "redactions");
  const detail: BuildDetail = {
    removedBookmarks: settled.removedBookmarks, removedLinks: settled.removedLinks, unprotectedSources, lostWidgets,
    tagsRemovedWhole: settled.structure.whole, removedActions: settled.removedActions, signatureCauses, fallbackChars, missingChars,
    lineEdits: { total: lines.edits, erased: lines.erased, shifted: lines.shifted, bold: lines.bold, imported: lines.imported, sameName: lines.sameName, fallback: lines.fallback },
    paragraphEdits: paragraphs,
    images: { transformed: report.images.transformed, removed: report.images.removed, replaced: report.images.replaced, dataKept: report.images.dataKept },
    ...(redacted === null ? {} : {
      redactions: redactTotals({ pages: redacted.reports, imageObjectsKept: report.redactionsKept, formObjectsKept: report.redactionFormsKept }),
      redactionReports: redacted.reports,
      basePagesRemoved: rebuilt.removedBase.length > 0,
    }),
    ...(report.scrubs === null ? {} : { scrubs: report.scrubs.counts, scrubsLimited: report.scrubs.limited }),
  };
  return { notices, detail };
}
