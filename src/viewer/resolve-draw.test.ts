import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { previewKey, type ViewPage } from "../core/view-pages.ts";
import type { PreviewEntry, PreviewStore } from "./preview-store.ts";
import { hadReadyPreview, drawPending, resolveDrawSource } from "./resolve-draw.ts";

const pdf = (label: string) => ({ label }) as unknown as PDFDocumentProxy;
const ORIGINAL = pdf("원본");

/** 열쇠 → 항목. latestReady 는 넣은 차례가 늦은 것이 마지막(저장소의 seq 와 같은 뜻) */
function fakeStore(entries: [string, PreviewEntry][]): Pick<PreviewStore, "get" | "latestReady"> {
  const map = new Map(entries);
  return {
    get: (key) => map.get(key),
    latestReady(page, rotation) {
      let best: { key: string; pdf: PDFDocumentProxy } | null = null;
      for (const [key, e] of map) {
        const [p, r] = key.split("#");
        if (p === page && e.status === "ready" && e.pdf !== null && (rotation === undefined || Number(r) === rotation)) best = { key, pdf: e.pdf };
      }
      return best;
    },
  };
}
const ready = (label: string): PreviewEntry => ({ status: "ready", pdf: pdf(label), error: null });
const LOADING: PreviewEntry = { status: "loading", pdf: null, error: null };
const FAILED: PreviewEntry = { status: "failed", pdf: null, error: new Error("못 씀") };

const page = (rotation: 0 | 90 | 180 | 270, content: string, drawRotation = rotation): ViewPage => ({
  id: "p",
  kind: "source",
  source: "a",
  sourceIndex: 3,
  drawRotation,
  rotation,
  geometry: { box: [0, 0, 1, 1], userUnit: 1, rotation: drawRotation },
  content,
});
const sourcePdf = (s: string) => (s === "a" ? ORIGINAL : null);

test("개체 없는 쪽은 원본(내용 판 \"\", 그리는 회전)", () => {
  assert.deepEqual(resolveDrawSource(page(90, "", 180), "", fakeStore([]), sourcePdf), { pdf: ORIGINAL, pageIndex: 3, rotation: 180, content: "" });
});

test("지금 판·지금 회전의 미리보기가 준비됐으면 그것(쪽 0)", () => {
  const s = fakeStore([[previewKey("p", 90, "1"), ready("90")]]);
  const src = resolveDrawSource(page(90, "1"), "1", s, sourcePdf);
  assert.equal((src?.pdf as unknown as { label: string }).label, "90");
  assert.deepEqual({ ...src, pdf: null }, { pdf: null, pageIndex: 0, rotation: 90, content: "1" });
});

test("C1: 개체 있는 쪽을 돌리면(새 회전 미리보기 만드는 중) 옛 회전의 미리보기를 주지 않고 원본도 주지 않는다(기다림 — 스켈레톤)", () => {
  const s = fakeStore([
    [previewKey("p", 0, "1"), ready("0")],
    [previewKey("p", 90, "1"), LOADING],
  ]);
  assert.equal(resolveDrawSource(page(90, "1"), "1", s, sourcePdf), null);
});

test("같은 회전의 직전 판 미리보기는 새 판을 기다리는 동안 그대로 쓴다(내용 판은 그 판)", () => {
  const s = fakeStore([
    [previewKey("p", 90, "1"), ready("옛 판")],
    [previewKey("p", 90, "1.2"), LOADING],
  ]);
  const src = resolveDrawSource(page(90, "1.2"), "1.2", s, sourcePdf);
  assert.equal((src?.pdf as unknown as { label: string }).label, "옛 판");
  assert.equal(src?.content, "1");
});

test("미리보기가 한 번도 없으면 원본(처음 개체를 넣을 때 보이던 그림을 지우지 않는다)", () => {
  const s = fakeStore([[previewKey("p", 0, "1"), LOADING]]);
  assert.deepEqual(resolveDrawSource(page(0, "1"), "1", s, sourcePdf), { pdf: ORIGINAL, pageIndex: 3, rotation: 0, content: "" });
});

test("지금 판이 실패했으면 원본으로 내려간다(실패 안내와 함께) — 다른 회전 미리보기가 있어도", () => {
  const s = fakeStore([
    [previewKey("p", 0, "1"), ready("0")],
    [previewKey("p", 90, "1"), FAILED],
  ]);
  assert.deepEqual(resolveDrawSource(page(90, "1"), "1", s, sourcePdf), { pdf: ORIGINAL, pageIndex: 3, rotation: 90, content: "" });
});

test("빈 쪽: 미리보기가 없으면 null, 놓인 원본도 null", () => {
  const blank: ViewPage = { ...page(0, "1"), kind: "blank", source: null, sourceIndex: -1 };
  assert.equal(resolveDrawSource(blank, "1", fakeStore([]), sourcePdf), null);
  assert.equal(resolveDrawSource({ ...page(0, ""), source: "없음" }, "", fakeStore([]), sourcePdf), null);
});

test("override 판(끄는 동안의 중간 판)을 쓴다", () => {
  const s = fakeStore([[previewKey("p", 0, "9"), ready("중간")]]);
  assert.equal(resolveDrawSource(page(0, "1"), "9", s, sourcePdf)?.content, "9");
});

// 과제 9 수정 2회차(m1): 빈 쪽도 돌린 뒤 새 방향 미리보기를 기다리는 동안은 스켈레톤(PageView·ThumbnailItem 의 pending)
test("hadReadyPreview: 그 쪽에 준비된 미리보기가 한 번이라도 있고 지금 판이 실패가 아니면 참 — 빈 쪽도 같다", () => {
  const s = fakeStore([
    [previewKey("p", 0, "1"), ready("0")],
    [previewKey("p", 90, "1"), LOADING],
  ]);
  assert.equal(hadReadyPreview(s, "p", 90, "1"), true);
  assert.equal(hadReadyPreview(s, "p", 0, "1"), true, "지금 회전 미리보기가 준비됐어도 그림이 아직 없으면 스켈레톤(흰 바탕 한 프레임 방지)");
  assert.equal(hadReadyPreview(s, "p", 90, ""), false, "개체 없음");
  assert.equal(hadReadyPreview(fakeStore([[previewKey("p", 0, "1"), LOADING]]), "p", 0, "1"), false, "처음 넣을 때(미리보기가 한 번도 없음)는 보이던 모습 유지");
  const failed = fakeStore([[previewKey("p", 0, "1"), ready("0")], [previewKey("p", 90, "1"), FAILED]]);
  assert.equal(hadReadyPreview(failed, "p", 90, "1"), false, "실패면 실패 안내");
  const blank: ViewPage = { ...page(90, "1"), kind: "blank", source: null, sourceIndex: -1 };
  assert.equal(resolveDrawSource(blank, "1", s, sourcePdf), null);
});

test("drawPending: 그림이 없고 실패도 아니면 원래 쪽은 스켈레톤, 빈 쪽은 돌린 뒤 새 방향을 기다릴 때만(m1)", () => {
  assert.equal(drawPending({ drawn: false, failed: false, blank: false, awaitingRotation: false }), true);
  assert.equal(drawPending({ drawn: false, failed: false, blank: true, awaitingRotation: false }), false, "빈 쪽 흰 바탕(처음 넣을 때 포함)");
  assert.equal(drawPending({ drawn: false, failed: false, blank: true, awaitingRotation: true }), true, "개체 있는 빈 쪽을 돌림");
  assert.equal(drawPending({ drawn: true, failed: false, blank: true, awaitingRotation: true }), false);
  assert.equal(drawPending({ drawn: false, failed: true, blank: false, awaitingRotation: true }), false);
});

// 5단계 B1 과제 10(약속 ⑩·D24): 적용된 가리기 영역이 있는 쪽(판에 "_r")은 원본 쪽·가리기 없는 앞 판으로 돌아가지 않는다
const RA = "__i_r1.2.3.4.5";
const RB = "7__i_r1.2.3.4.5";
const RC = "__i_r1.2.3.4.5.2.6.7.8.9";

test("가린 쪽(⑩): 지금 판을 기다리는 동안 원본도, 가리기 없는 앞 판도 고르지 않는다(기다림 — 스켈레톤)", () => {
  assert.equal(resolveDrawSource(page(0, RA), RA, fakeStore([]), sourcePdf), null, "미리보기가 한 번도 없음 — 원본 아님");
  const s = fakeStore([
    [previewKey("p", 0, "7"), ready("가리기 없음")],
    [previewKey("p", 0, RA), LOADING],
  ]);
  assert.equal(resolveDrawSource(page(0, RA), RA, s, sourcePdf), null, "가리기 없는 앞 판 아님");
  const fewer = fakeStore([
    [previewKey("p", 0, RA), ready("영역 하나")],
    [previewKey("p", 0, RC), LOADING],
  ]);
  assert.equal(resolveDrawSource(page(0, RC), RC, fewer, sourcePdf), null, "영역이 하나 적은 앞 판도 아님");
});

test("가린 쪽(⑩): 같은 적용 영역을 담은 앞 판(가리기 구간이 같다)은 기다리는 동안 써도 된다", () => {
  const s = fakeStore([
    [previewKey("p", 0, RA), ready("같은 영역")],
    [previewKey("p", 0, RB), LOADING],
  ]);
  const src = resolveDrawSource(page(0, RB), RB, s, sourcePdf);
  assert.equal((src?.pdf as unknown as { label: string }).label, "같은 영역");
  assert.equal(src?.content, RA);
});

test("가린 쪽(⑩): 지금 판의 미리보기가 준비되면 그것", () => {
  const s = fakeStore([[previewKey("p", 0, RA), ready("가림")]]);
  assert.equal((resolveDrawSource(page(0, RA), RA, s, sourcePdf)?.pdf as unknown as { label: string }).label, "가림");
});

test("가린 쪽(⑩): 지금 판이 실패해도 원본으로 내려가지 않는다(오류 — 화면이 실패 안내)", () => {
  assert.equal(resolveDrawSource(page(0, RA), RA, fakeStore([[previewKey("p", 0, RA), FAILED]]), sourcePdf), null);
  const withOld = fakeStore([
    [previewKey("p", 0, "7"), ready("가리기 없음")],
    [previewKey("p", 0, RA), FAILED],
  ]);
  assert.equal(resolveDrawSource(page(0, RA), RA, withOld, sourcePdf), null);
});

test("가린 쪽(⑩): 판 바꿈이 원래 쪽(\"\")을 달라거나 밑그림이 원래 쪽을 찾아도 원본을 주지 않는다", () => {
  assert.equal(resolveDrawSource(page(0, RA), "", fakeStore([]), sourcePdf), null);
});

test("drawPending(가린 쪽): 그림이 없으면 빈 쪽이라도 스켈레톤, 미리보기가 실패했거나 쪽 그리기가 실패했으면 스켈레톤 아님(오류 안내)", () => {
  assert.equal(drawPending({ drawn: false, failed: false, blank: true, awaitingRotation: false, redacted: true, previewFailed: false }), true);
  assert.equal(drawPending({ drawn: false, failed: false, blank: false, awaitingRotation: false, redacted: true, previewFailed: false }), true);
  assert.equal(drawPending({ drawn: false, failed: false, blank: false, awaitingRotation: false, redacted: true, previewFailed: true }), false);
  assert.equal(drawPending({ drawn: false, failed: true, blank: false, awaitingRotation: false, redacted: true, previewFailed: false }), false);
  assert.equal(drawPending({ drawn: true, failed: false, blank: false, awaitingRotation: false, redacted: true, previewFailed: false }), false);
  // 가리지 않은 쪽은 지금 규칙 그대로
  assert.equal(drawPending({ drawn: false, failed: false, blank: true, awaitingRotation: false, redacted: false, previewFailed: true }), false);
  assert.equal(drawPending({ drawn: false, failed: false, blank: false, awaitingRotation: false, redacted: false, previewFailed: true }), true);
});
