// 과제 13: 결과 안내(엔진 BuildNotice 전 종류)와 실패 문구(EngineErrorCode 전 종류). 문구는 사실만 — 수치는 BuildDetail 의 값.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EngineError, type EngineErrorCode } from "../engine/errors.ts";
import type { BuildDetail, BuildNotice } from "../engine/protocol.ts";
import {
  DOWNLOAD_PROGRESS_TEXT,
  EXTRACT_PROGRESS_TEXT,
  exportFailureText,
  noticeLines,
  noticeText,
  redactDownloadLines,
  SAVE_FAILED,
} from "./download-text.ts";
import { imageSummaryLine } from "./image-edit-text.ts";
import { emptyCounts, emptyPageFacts, emptyRewrite, emptyWhole, redactAreaReport, redactTotals, type RedactPageReport } from "../core/redact-report.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import { redactFactLines } from "./redact-text.ts";
import { baseState } from "./test-support/open-doc.ts";
import type { DocState } from "../core/doc-state.ts";
import { splitFailureText } from "./split-text.ts";

const D: BuildDetail = { removedBookmarks: 0, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, removedActions: 0, fallbackChars: 0, missingChars: 0 };
const names: Record<string, string> = { b: "보고서.pdf", c: "부록‮.pdf" };
const nameOf = (id: string) => names[id] ?? id;
const text = (n: BuildNotice, d: Partial<BuildDetail> = {}) => noticeText(n, { ...D, ...d }, nameOf);

test("기존 세 알림은 글자 그대로", () => {
  assert.equal(text("restrictions-removed"), "결과 파일에는 편집 제한이 없습니다.");
  assert.equal(text("encryption-upgraded"), "암호 방식이 AES-256 으로 바뀝니다. 암호는 같습니다.");
  assert.equal(text("entered-password-applied"), "결과 파일은 이 문서를 열 때 입력한 암호로 열립니다.");
});

test("수치가 있는 알림은 BuildDetail 의 실제 값(자릿점)", () => {
  assert.equal(text("bookmarks-removed", { removedBookmarks: 3 }), "대상 쪽이 없어진 책갈피 3개를 지웠습니다.");
  assert.equal(text("bookmarks-removed", { removedBookmarks: 1200 }), "대상 쪽이 없어진 책갈피 1,200개를 지웠습니다.");
  assert.equal(text("links-removed", { removedLinks: 2 }), "대상 쪽이 결과에 없거나 찾을 수 없는 링크 2개를 지웠습니다.");
  assert.equal(
    text("actions-removed", { removedActions: 4 }),
    "결과에 맞지 않는 동작 4개를 뺐습니다(지운 쪽·칸을 가리키던 동작, 끼워 넣은 문서의 스크립트·양식 동작 등). 링크·버튼 자체는 남습니다.",
  );
  assert.equal(
    text("inserted-forms-missing-appearance", { lostWidgets: 5 }),
    "끼워 넣은 문서의 양식 칸 5개는 그릴 모양이 없거나 놓을 자리를 알 수 없어 결과 파일에 나타나지 않습니다.",
  );
});

test("3단계 알림 셋(과제 8): 글자 수는 BuildDetail 의 값(자릿점), 문구 그대로", () => {
  assert.equal(text("text-fallback", { fallbackChars: 2 }), "고른 글꼴에 없는 글자 2자를 본고딕 보통으로 찍었습니다.");
  assert.equal(text("text-fallback", { fallbackChars: 1234 }), "고른 글꼴에 없는 글자 1,234자를 본고딕 보통으로 찍었습니다.");
  assert.equal(text("text-missing", { missingChars: 3 }), "고른 글꼴과 본고딕 보통에 없는 글자 3자는 빈 네모로 찍었습니다.");
  assert.equal(text("untagged-additions"), "넣은 내용에는 접근성 태그가 없습니다.");
  assert.equal(noticeText("untagged-additions", D, nameOf, "extract"), "넣은 내용에는 접근성 태그가 없습니다.");
});

test("끼워 넣은 문서 이름: displayFileName(보이지 않는 글자 지움), 여럿이면 「, 」 로", () => {
  assert.equal(text("inserted-encryption-dropped", { unprotectedSources: ["b"] }), "끼워 넣은 보고서.pdf 의 암호는 결과 파일에 걸리지 않습니다.");
  assert.equal(
    text("inserted-encryption-dropped", { unprotectedSources: ["b", "c"] }),
    "끼워 넣은 보고서.pdf, 부록.pdf 의 암호는 결과 파일에 걸리지 않습니다.",
  );
  assert.equal(text("inserted-encryption-dropped"), "끼워 넣은 문서의 암호는 결과 파일에 걸리지 않습니다.", "번호가 없으면 이름 없이");
});

test("구조 정보: 통째로 뺐는지 일부만 뺐는지를 사실대로", () => {
  assert.equal(
    text("tags-removed", { tagsRemovedWhole: true }),
    "쪽을 지워서 접근성 태그(문서 구조 정보)를 모두 뺐습니다. 화면 낭독기가 문서 구조를 읽지 못할 수 있습니다.",
  );
  assert.equal(text("tags-removed"), "지운 쪽의 접근성 태그(문서 구조 정보)를 뺐습니다. 남은 쪽의 태그는 그대로입니다.");
});

test("서명·PDF/A·XFA·양식 문구", () => {
  assert.equal(text("pdfa-removed"), "편집한 문서는 PDF/A 적합성을 보장할 수 없어 PDF/A 표시를 뺐습니다.");
  assert.equal(text("inserted-forms-static"), "끼워 넣은 문서의 양식 칸은 입력할 수 없는 모양으로만 남습니다.");
  assert.equal(
    text("inserted-forms-stale-appearance"),
    "끼워 넣은 문서는 뷰어가 양식 칸 모양을 다시 그리게 한 문서라, 남은 모양이 입력한 값과 다를 수 있습니다.",
  );
});

test("서명: 엔진이 알려 준 까닭(signatureCauses)대로 — 있던 것만 말한다(과제 13 검토 Minor 3)", () => {
  const sig = (signedFields: boolean, usageRights: boolean) => text("signatures-invalidated", { signatureCauses: { signedFields, usageRights } });
  assert.equal(sig(true, false), "문서에 든 전자서명은 결과 파일에서 더 이상 유효하지 않습니다. 서명 칸이 있었다면 그 모양은 남습니다.");
  assert.equal(sig(false, true), "이 문서의 사용 권한 서명은 결과 파일에서 유효하지 않아 뺐습니다.");
  assert.equal(
    sig(true, true),
    "전자서명과 사용 권한 서명은 결과 파일에서 더 이상 유효하지 않습니다. 서명 칸이 있었다면 그 모양은 남습니다.",
  );
  // 엔진이 까닭을 주지 않은 옛 결과: 둘 다 아우르는 지금 문구
  assert.equal(
    text("signatures-invalidated"),
    "전자서명과 사용 권한 서명은 결과 파일에서 더 이상 유효하지 않습니다. 서명 칸이 있었다면 그 모양은 남습니다.",
  );
});

test("XFA: 지운 쪽의 내용이 「들어 있었다」고 단정하지 않는다(과제 13 검토 Minor 2)", () => {
  assert.equal(
    text("xfa-removed"),
    "지운 쪽의 내용이 들어 있을 수 있어 XFA 양식 정보를 뺐습니다. XFA 를 쓰는 뷰어에서는 양식이 원본과 다르게 보일 수 있습니다.",
  );
  assert.ok(!text("xfa-removed").includes("들어 있었습니다"));
});

test("추출: 사용자가 지운 쪽이 없으니 「지운 쪽」 대신 「결과에 없는 쪽」(과제 13 검토 Minor 1)", () => {
  const ex = (n: BuildNotice, d: Partial<BuildDetail> = {}) => noticeText(n, { ...D, ...d }, nameOf, "extract");
  assert.equal(ex("tags-removed"), "결과에 없는 쪽의 접근성 태그(문서 구조 정보)를 뺐습니다. 결과에 든 쪽의 태그는 그대로입니다.");
  assert.equal(
    ex("tags-removed", { tagsRemovedWhole: true }),
    "결과에 없는 쪽이 있어 접근성 태그(문서 구조 정보)를 모두 뺐습니다. 화면 낭독기가 문서 구조를 읽지 못할 수 있습니다.",
  );
  assert.equal(
    ex("xfa-removed"),
    "결과에 없는 쪽의 내용이 들어 있을 수 있어 XFA 양식 정보를 뺐습니다. XFA 를 쓰는 뷰어에서는 양식이 원본과 다르게 보일 수 있습니다.",
  );
  assert.equal(ex("bookmarks-removed", { removedBookmarks: 2 }), "대상 쪽이 결과에 없는 책갈피 2개를 지웠습니다.");
  assert.equal(
    ex("actions-removed", { removedActions: 1 }),
    "결과에 맞지 않는 동작 1개를 뺐습니다(결과에 없는 쪽·칸을 가리키던 동작, 끼워 넣은 문서의 스크립트·양식 동작 등). 링크·버튼 자체는 남습니다.",
  );
  const all: BuildNotice[] = [
    "restrictions-removed", "encryption-upgraded", "entered-password-applied", "inserted-encryption-dropped", "signatures-invalidated",
    "tags-removed", "inserted-forms-static", "inserted-forms-missing-appearance", "inserted-forms-stale-appearance", "bookmarks-removed",
    "links-removed", "actions-removed", "xfa-removed", "pdfa-removed", "text-fallback", "text-missing", "untagged-additions",
  ];
  for (const n of all) for (const whole of [true, false]) assert.ok(!ex(n, { tagsRemovedWhole: whole, removedActions: 1 }).includes("지운"), n);
});

test("모든 결과 안내 줄은 마침표로 끝난다(과제 13 검토 Minor 5)", () => {
  const all: BuildNotice[] = [
    "restrictions-removed", "encryption-upgraded", "entered-password-applied", "inserted-encryption-dropped", "signatures-invalidated",
    "tags-removed", "inserted-forms-static", "inserted-forms-missing-appearance", "inserted-forms-stale-appearance", "bookmarks-removed",
    "links-removed", "actions-removed", "xfa-removed", "pdfa-removed", "text-fallback", "text-missing", "untagged-additions",
  ];
  for (const job of ["download", "extract"] as const) {
    for (const n of all) assert.ok(noticeText(n, { ...D, removedActions: 2 }, nameOf, job).endsWith("."), `${job} ${n}`);
  }
});

test("모든 알림 종류에 문구가 있고 서로 다르다(빠짐 없음 — 타입은 satisfies 가 잡는다)", () => {
  const all: BuildNotice[] = [
    "restrictions-removed", "encryption-upgraded", "entered-password-applied", "inserted-encryption-dropped", "signatures-invalidated",
    "tags-removed", "inserted-forms-static", "inserted-forms-missing-appearance", "inserted-forms-stale-appearance", "bookmarks-removed",
    "links-removed", "actions-removed", "xfa-removed", "pdfa-removed", "text-fallback", "text-missing", "untagged-additions",
  ];
  const texts = all.map((n) => text(n, { removedBookmarks: 1, removedLinks: 1, lostWidgets: 1, removedActions: 1, unprotectedSources: ["b"], fallbackChars: 1, missingChars: 1 }));
  assert.ok(texts.every((t) => t.length > 0));
  assert.equal(new Set(texts).size, all.length);
});

test("removedActions 가 없으면(옛 결과) 수치 없이", () => {
  const { removedActions: _, ...old } = D;
  assert.equal(noticeText("actions-removed", old, nameOf).startsWith("결과에 맞지 않는 동작을 뺐습니다"), true);
});

test("noticeLines: 알림 차례대로 한 줄씩", () => {
  assert.deepEqual(noticeLines(["bookmarks-removed", "links-removed"], { ...D, removedBookmarks: 3, removedLinks: 2 }, nameOf), [
    "대상 쪽이 없어진 책갈피 3개를 지웠습니다.",
    "대상 쪽이 결과에 없거나 찾을 수 없는 링크 2개를 지웠습니다.",
  ]);
});

test("실패 문구: '내려받기에 실패했습니다. (이유)' — 엔진 원문은 보이지 않는다", () => {
  const secret = "스택·파일 내용이 섞인 원문";
  const internal = exportFailureText("download", new EngineError("internal", secret));
  assert.equal(internal, "내려받기에 실패했습니다. (결과 파일을 만드는 엔진에 문제가 생겼습니다)");
  const unknown = exportFailureText("download", new Error(secret));
  assert.equal(unknown, "내려받기에 실패했습니다. (알 수 없는 문제가 생겼습니다)");
  assert.match(exportFailureText("download", new EngineError("password-incorrect", "x")), /암호/);
  assert.match(exportFailureText("download", SAVE_FAILED), /저장/);
});

test("실패 문구: 추출은 「추출에 실패했습니다.」, 안전 실패는 「결과에 없는 쪽」", () => {
  assert.equal(exportFailureText("extract", new EngineError("internal", "x")), "추출에 실패했습니다. (결과 파일을 만드는 엔진에 문제가 생겼습니다)");
  assert.equal(
    exportFailureText("extract", new EngineError("unsafe-remnant", "x")),
    "추출에 실패했습니다. (결과에 없는 쪽의 내용이 정리하지 못한 다른 경로로 결과에 남을 수 있어 만들지 않았습니다)",
  );
});

test("실패 문구: 원본을 다시 읽지 못함 — 엔진이 알려 준 원본(sourceId)의 이름, 조사는 받침대로(과제 13 검토 Minor 4)", () => {
  const sources = { b: { name: "보고서.pdf" }, c: { name: "부록 1편.pdf" }, d: { name: "연말정산" } };
  const unreadable = (id?: string) => new EngineError("source-unreadable", "x", id === undefined ? undefined : { sourceId: id });
  const tail = "파일이 옮겨지거나 바뀌지 않았는지 확인한 뒤 다시 시도해 주세요";
  assert.equal(exportFailureText("download", unreadable("b"), sources), `내려받기에 실패했습니다. (원본 파일 보고서.pdf를 다시 읽지 못했습니다. ${tail})`);
  assert.equal(exportFailureText("download", unreadable("d"), sources), `내려받기에 실패했습니다. (원본 파일 연말정산을 다시 읽지 못했습니다. ${tail})`);
  // 번호를 모르면: 하나면 그 파일, 여럿이면 후보 전부
  assert.equal(exportFailureText("download", unreadable(), { b: sources.b }), `내려받기에 실패했습니다. (원본 파일 보고서.pdf를 다시 읽지 못했습니다. ${tail})`);
  assert.equal(
    exportFailureText("download", unreadable(), { b: sources.b, c: sources.c }),
    `내려받기에 실패했습니다. (원본 파일 보고서.pdf, 부록 1편.pdf 가운데 하나를 다시 읽지 못했습니다. ${tail})`,
  );
  assert.equal(exportFailureText("download", unreadable()), `내려받기에 실패했습니다. (원본 파일을 다시 읽지 못했습니다. ${tail})`);
  assert.ok(!exportFailureText("download", unreadable("b"), sources).includes("을(를)"));
});

test("실패 문구: 안전 실패·PDF/A 는 무엇 때문에 멈췄는지 사실대로", () => {
  const reason = (code: EngineErrorCode) => exportFailureText("download", new EngineError(code, "x"));
  assert.equal(reason("unsafe-unreadable"), "내려받기에 실패했습니다. (지운 쪽과 함께 쓰는 내용을 읽지 못해, 지운 쪽의 내용이 결과에 남지 않는다고 확인할 수 없었습니다)");
  assert.equal(reason("unsafe-limit"), "내려받기에 실패했습니다. (문서가 너무 크거나 복잡해, 지운 쪽의 내용이 결과에 남지 않는다고 끝까지 확인하지 못했습니다)");
  assert.equal(reason("unsafe-remnant"), "내려받기에 실패했습니다. (지운 쪽의 내용이 정리하지 못한 다른 경로로 결과에 남을 수 있어 만들지 않았습니다)");
  assert.equal(reason("pdfa-unencryptable"), "내려받기에 실패했습니다. (암호를 다시 걸려면 PDF/A 표시를 빼야 하는데 빼지 못했습니다)");
});

test("실패 문구: 넣은 개체를 쓰지 못함(3단계 과제 5)", () => {
  const reason = (code: EngineErrorCode) => exportFailureText("download", new EngineError(code, "x"));
  assert.equal(reason("content-unwrappable"), "내려받기에 실패했습니다. (이 쪽의 원래 내용을 읽지 못해, 넣은 내용을 그 쪽에 쓸 수 없습니다)");
  assert.equal(reason("object-unwritable"), "내려받기에 실패했습니다. (넣은 내용 가운데 파일에 쓰지 못한 것이 있습니다)");
  assert.equal(reason("font-unavailable"), "내려받기에 실패했습니다. (글꼴 파일이 준비되지 않아 글을 쓸 수 없습니다)"); // 과제 7
  assert.equal(reason("source-missing"), "내려받기에 실패했습니다. (편집 엔진이 이 결과에 필요한 원본 파일을 더는 들고 있지 않습니다. 문서를 다시 열어 주세요)"); // 과제 6 재검토 M-D
});

test("실패 문구: 모든 오류 종류에 이유가 있다", () => {
  const codes: EngineErrorCode[] = [
    "not-pdf", "damaged", "password-required", "password-incorrect", "undecryptable", "encryption-unverified", "content-undecodable",
    "structure-mismatch", "cancelled", "source-unreadable", "unsafe-unreadable", "unsafe-limit", "unsafe-remnant", "pdfa-unencryptable", "internal",
    "content-unwrappable", "object-unwritable", "font-unavailable", "source-missing",
  ];
  for (const c of codes) assert.match(exportFailureText("download", new EngineError(c, "x")), /^내려받기에 실패했습니다\. \(.+\)$/, c);
});

test("진행 문구", () => {
  assert.equal(DOWNLOAD_PROGRESS_TEXT, "결과 파일을 만드는 중…");
  assert.equal(EXTRACT_PROGRESS_TEXT, "추출할 파일을 만드는 중…");
});

test("과제 15 검토 B-2: 완료 알림 「이름을(를) 저장했습니다.」 — 조사는 끝소리로", async () => {
  const { savedFileText } = await import("./download-text.ts");
  assert.equal(savedFileText("계약서-편집.pdf"), "계약서-편집.pdf를 저장했습니다.");
  assert.equal(savedFileText("보고서-나누기.zip"), "보고서-나누기.zip을 저장했습니다.");
  assert.equal(savedFileText("자료-추출.pdf"), "자료-추출.pdf를 저장했습니다.");
});

// ── 4단계 A 과제 11: 글 편집의 안내·실패 문구(line-text.ts 의 상수) ──

test("글 편집 안내: 곳 수 요약(0 인 갈래는 빼고), 지운 흔적·구조 정보 문구", () => {
  assert.equal(text("line-edits", { lineEdits: { total: 3, erased: 1, shifted: 0, bold: 0 } }), "글 3곳을 고쳤습니다. 그 가운데 지움 1곳.");
  assert.equal(text("line-edits", { lineEdits: { total: 4, erased: 1, shifted: 2, bold: 0 } }), "글 4곳을 고쳤습니다. 그 가운데 자리 달라짐 2곳, 지움 1곳.");
  assert.equal(text("line-edits", { lineEdits: { total: 2, erased: 0, shifted: 0, bold: 0 } }), "글 2곳을 고쳤습니다.");
  assert.equal(text("line-edits"), "글 0곳을 고쳤습니다."); // lineEdits 가 없는 옛 detail 은 0 으로 읽는다
  assert.equal(text("line-erased-traces"), "지운 글자는 쪽에서 사라지지만, 문서 정보나 글꼴 자료에는 흔적이 남을 수 있습니다.");
  assert.equal(text("line-edits-untagged"), "화면 낭독기가 읽는 글(구조 정보)은 고쳐지지 않았습니다.");
});

test("저장에서 거절된 글 편집: 줄이 있으면 지금 차례의 쪽 번호로 가리키고, 모르면 일반 문구", () => {
  const refused = (page?: string) =>
    new EngineError("line-edit-refused", "x", page === undefined ? undefined : { line: { page, line: 2, reason: "verify" } });
  const order = ["a:0", "a:2", "a:1"];
  assert.equal(
    exportFailureText("download", refused("a:1"), {}, order),
    "내려받기에 실패했습니다. (3쪽의 고친 줄을 저장할 수 없습니다 — 그 줄을 원래대로 돌린 뒤 다시 시도하세요)",
  );
  const generic = "내려받기에 실패했습니다. (고친 글 가운데 다시 확인해 받아들일 수 없는 줄이 있습니다)";
  assert.equal(exportFailureText("download", refused("a:9"), {}, order), generic); // 지금 차례에 없는 쪽
  assert.equal(exportFailureText("download", refused(), {}, order), generic);
  assert.equal(exportFailureText("download", refused("a:1")), generic); // 차례를 모르면
});

test("저장에서 거절된 줄이 그 쪽 문단 편집에 들면(5단계 D 과제 15 고침 2 — 재검토 R-m2) 「고친 문단」과 문단 위의 [원래대로] 를 가리킨다", () => {
  const refused = (page: string, line: number) => new EngineError("line-edit-refused", "x", { line: { page, line, reason: "verify" } });
  const order = ["a:0", "a:2", "a:1"];
  const para = { lines: [4, 5, 6], prints: ["p", "p", "p"], text: "t", verdict: { lines: 3, grown: 0, overflow: false } };
  const docs = { paragraphEdits: { "a:1": [para] } } as unknown as Pick<DocState, "paragraphEdits">;
  const paraText = "내려받기에 실패했습니다. (3쪽의 고친 문단을 저장할 수 없습니다 — 문단 위의 [원래대로] 로 치운 뒤 다시 시도하세요)";
  assert.equal(exportFailureText("download", refused("a:1", 4), {}, order, docs), paraText);
  assert.equal(exportFailureText("download", refused("a:1", 6), {}, order, docs), paraText);
  const lineText = "내려받기에 실패했습니다. (3쪽의 고친 줄을 저장할 수 없습니다 — 그 줄을 원래대로 돌린 뒤 다시 시도하세요)";
  assert.equal(exportFailureText("download", refused("a:1", 2), {}, order, docs), lineText); // 문단에 들지 않은 줄
  assert.equal(exportFailureText("download", refused("a:2", 4), {}, order, docs), "내려받기에 실패했습니다. (2쪽의 고친 줄을 저장할 수 없습니다 — 그 줄을 원래대로 돌린 뒤 다시 시도하세요)"); // 다른 쪽
  assert.equal(exportFailureText("download", refused("a:1", 4), {}, order), lineText); // 상태를 넘기지 않으면 옛 문구
  assert.equal(splitFailureText(2, refused("a:1", 5), {}, order, docs), "나누기에 실패했습니다. 2번째 파일을 만들지 못했습니다. (3쪽의 고친 문단을 저장할 수 없습니다 — 문단 위의 [원래대로] 로 치운 뒤 다시 시도하세요)");
});

test("글 편집 안내: 글꼴 갈래 칸(sameName)은 갈래 이름으로 읽고, 칸이 없으면 0(4단계 C 과제 4 — D26)", () => {
  assert.equal(
    text("line-edits", { lineEdits: { total: 6, erased: 0, shifted: 1, bold: 0, imported: 2, sameName: 3, fallback: 1 } }),
    "글 6곳을 고쳤습니다. 그 가운데 대체 글꼴 1곳, 가져온 글자 2곳, 같은 이름 글꼴 3곳, 자리 달라짐 1곳.",
  );
  assert.equal(text("line-edits", { lineEdits: { total: 1, erased: 1, shifted: 0, bold: 0 } }), "글 1곳을 고쳤습니다. 그 가운데 지움 1곳.");
});

test("그림 편집 요약(5단계 A 과제 5 — D15): 0 인 갈래는 빼고, 그림 자료가 남은 수는 괄호로", () => {
  const images = (transformed: number, removed: number, replaced: number, dataKept: number) => ({ images: { transformed, removed, replaced, dataKept } });
  assert.equal(text("image-edits", images(2, 1, 3, 1)), "그림: 옮김·크기 2, 지움 1, 갈아 끼움 3(그림 자료가 다른 곳에 남은 것 1).");
  assert.equal(text("image-edits", images(1, 0, 0, 0)), "그림: 옮김·크기 1.");
  assert.equal(text("image-edits", images(0, 2, 0, 2)), "그림: 지움 2(그림 자료가 다른 곳에 남은 것 2).");
  assert.equal(text("image-edits", images(1200, 0, 0, 0)), "그림: 옮김·크기 1,200.");
});

test("imageSummaryLine: 그림 편집이 없으면 null", () => {
  assert.equal(imageSummaryLine({ transformed: 0, removed: 0, replaced: 0, dataKept: 0 }), null);
  assert.equal(imageSummaryLine({ transformed: 0, removed: 0, replaced: 1, dataKept: 0 }), "그림: 갈아 끼움 1");
});

// ── 5단계 B1 과제 9: 가리기의 내려받기 요약·실패 문구(D3·D15·D17, 개정 1 I9·I10) ──

/** 모두 0 인 가리기 합계(5단계 B2 과제 9 — 쪽 rewrite·whole·loaderFailed 칸 포함) */
const TOTALS0 = redactTotals({ pages: [], imageObjectsKept: 0, formObjectsKept: 0 });

test("가리기 알림: 지운 갈래(0 은 뺌)·걸쳐 남긴 도형·파일에 남은 그림을 사실대로", () => {
  assert.equal(
    text("redactions", { redactions: { ...TOTALS0, glyphs: 1234, images: 1, annots: 2, shapesCrossing: 3, imageObjectsKept: 1, formObjectsKept: 0 } }),
    "가린 영역의 내용을 파일에서 지웠습니다(글자 1,234자, 그림 그리기 1개, 주석 2개). 영역에 걸친 도형 3개는 남겼습니다. 그림 1개는 다른 곳에도 그려질 수 있거나 다른 곳이 가리켜 원래 내용이 파일에 남습니다.",
  );
  assert.equal(text("redactions", { redactions: { ...TOTALS0, imageObjectsKept: 0, formObjectsKept: 0 } }), "가린 영역의 내용을 파일에서 지웠습니다.");
  assert.equal(text("redactions"), "가린 영역의 내용을 파일에서 지웠습니다.");
});

test("가리기 때문에 뺀 구조 정보·XFA: 쪽을 지우지 않았으면(basePagesRemoved 거짓) 「쪽을 지워서」가 아니라 가리기 문구(과제 6c 이음매)", () => {
  const redacted = { redactions: { ...TOTALS0, glyphs: 1, imageObjectsKept: 0, formObjectsKept: 0 }, basePagesRemoved: false };
  assert.equal(
    text("tags-removed", { ...redacted, tagsRemovedWhole: true }),
    "가린 영역의 내용을 지우면서 접근성 태그(문서 구조 정보)를 모두 뺐습니다. 화면 낭독기가 문서 구조를 읽지 못할 수 있습니다.",
  );
  assert.equal(
    text("xfa-removed", redacted),
    "가린 영역의 양식 칸 내용이 들어 있을 수 있어 XFA 양식 정보를 뺐습니다. XFA 를 쓰는 뷰어에서는 양식이 원본과 다르게 보일 수 있습니다.",
  );
  // 쪽도 지웠으면 지금 문구 그대로, 가리기 칸이 없는 옛 detail 도 그대로
  assert.match(text("tags-removed", { ...redacted, basePagesRemoved: true, tagsRemovedWhole: true }), /^쪽을 지워서/);
  assert.match(text("xfa-removed"), /^지운 쪽의 내용이/);
});

test("redact-blocked 거절: 막힌 영역 수·쪽(지금 차례)·까닭·고칠 길(하나 — 그림 갈래는 D22 로 없어졌다)", () => {
  const blocked = (areas: { page: string; id: number; reason: "pattern" | "form" }[]) =>
    new EngineError("redact-blocked", "x", { redact: { pages: [...new Set(areas.map((a) => a.page))].map((page) => ({ page, areas: areas.filter((a) => a.page === page).map(({ id, reason }) => ({ id, reason })) })) } });
  const order = ["a:0", "a:2", "a:1"];
  assert.equal(
    exportFailureText("download", blocked([{ page: "a:1", id: 1, reason: "pattern" }]), {}, order),
    "내려받기에 실패했습니다. (가린 영역 1개를 다시 지울 수 없게 되었습니다 — 3쪽: 영역에 무늬(타일링 패턴)로 칠한 내용이 걸쳐 있습니다. 그 영역을 실행 취소하거나 막는 편집을 되돌리세요)",
  );
  assert.equal(
    exportFailureText("download", blocked([{ page: "a:0", id: 1, reason: "form" }, { page: "a:0", id: 2, reason: "form" }]), {}, order),
    "내려받기에 실패했습니다. (가린 영역 2개를 다시 지울 수 없게 되었습니다 — 1쪽: 영역에 읽을 수 없는 묶음 그림(폼)이 걸쳐 있습니다. 그 영역을 실행 취소하거나 막는 편집을 되돌리세요)",
  );
  assert.equal(
    exportFailureText("download", new EngineError("redact-blocked", "x")),
    "내려받기에 실패했습니다. (가린 영역을 다시 지울 수 없게 되었습니다. 그 영역을 실행 취소하거나 막는 편집을 되돌리세요)",
  );
});

// ── 5단계 B2 과제 10: 저장 알림의 사실 줄(T10-5)과 적용 뒤 달라진 쪽(I10·조정 판정 3) ──

test("가리기 저장 알림(T10-5): 그림 일부·통째로 지움과 사실 줄(확인 창과 같은 redactFactLines)을 문장으로", () => {
  const totals = { ...TOTALS0, glyphs: 1, imagesPartial: 2, imagesWhole: 1, formObjectsKept: 1, loaderFailed: true,
    rewrite: { ...emptyRewrite(), images: 2, depthChanged: 1 }, whole: { ...emptyWhole(), "too-large": 1 } };
  const said = text("redactions", { redactions: totals });
  assert.equal(said, "가린 영역의 내용을 파일에서 지웠습니다(글자 1자, 그림 일부 지움 2개, 그림 통째로 지움 1개). " + redactFactLines(totals).map((l) => `${l}.`).join(" "));
  assert.match(said, /파일 전체에서 통째로 지운 그리기의 까닭: 너무 큼 1개\. 그림 1개의 색 깊이가 8비트로 바뀝니다\. 묶음 그림 1개는/);
});

test("redactDownloadLines(I10 — 5단계 B2 과제 10): 쪽 사실이 기억과 다르면 — 풀개 불러오기 실패가 끼면 「편집으로」가 아닌 풀개 문구, 아니면 I10 문구", () => {
  let s = baseState("a", 3);
  for (const page of ["a:0", "a:2"]) s = addRedaction(s, page, [0, 0, 10, 10])!.state;
  s = markApplied(s, { "a:0": [1], "a:2": [1] });
  const counts = { ...emptyCounts(), imagesPartial: 1 };
  const rewrite = { ...emptyRewrite(), images: 1, bytesBefore: 5, bytesAfter: 7 };
  const report = (page: string, over: Partial<RedactPageReport>): RedactPageReport =>
    ({ page, pageBlocked: null, extrasRemoved: [], ...emptyPageFacts(), rewrite, areas: [redactAreaReport(1, null, counts)], ...over });
  const memory = {
    appliedCounts: { "a:0": { 1: counts }, "a:2": { 1: counts } },
    appliedPages: { "a:0": { ids: [1], rewrite, whole: emptyWhole(), loaderFailed: false }, "a:2": { ids: [1], rewrite, whole: emptyWhole(), loaderFailed: false } },
  };
  const detail = (reports: RedactPageReport[]) => ({ ...D, redactionReports: reports });
  assert.deepEqual(redactDownloadLines(s, detail([report("a:0", {}), report("a:2", {})]), memory), []);
  assert.deepEqual(redactDownloadLines(s, detail([report("a:0", { rewrite: { ...rewrite, bytesAfter: 9 } }), report("a:2", { whole: { ...emptyWhole(), "decode-failed": 1 }, loaderFailed: true })]), memory), [
    "적용 뒤 편집으로 지운 것이 달라졌습니다(쪽 1).",
    "그림을 여는 기능을 불러오는 결과가 달라져 지운 것이 달라졌을 수 있습니다(쪽 3). 적용 뒤 편집했다면 그것도 까닭일 수 있습니다.",
  ]);
});

test("paragraph-edits(5단계 D 과제 11 — D24): 문단 요약 한 줄, 0 인 항목은 뺀다", () => {
  const d = { ...D, paragraphEdits: { total: 2, fallback: 0, overlap: 1 } };
  assert.equal(noticeText("paragraph-edits", d, nameOf), "다시 흘린 문단 2개 · 겹침을 알고 적용한 문단 1개.");
  assert.equal(noticeText("paragraph-edits", { ...D, paragraphEdits: { total: 3, fallback: 1, overlap: 0 } }, nameOf), "다시 흘린 문단 3개 · 대체 글꼴로 찍은 문단 1개.");
  assert.equal(noticeText("paragraph-edits", D, nameOf), "", "paragraphEdits 가 없는 옛 detail 은 0 으로 읽어 빈 문구(noticeLines 가 거른다)");
});
