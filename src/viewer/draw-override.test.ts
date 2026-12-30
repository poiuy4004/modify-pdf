import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { previewKey, type ViewPage } from "../core/view-pages.ts";
import type { PreviewEntry, PreviewStore } from "./preview-store.ts";
import { createDrawResolvers, drawOverrides } from "./draw-override.ts";

const pdf = (label: string) => ({ label }) as unknown as PDFDocumentProxy;
const ORIGINAL = pdf("원본");
const ready = (label: string): PreviewEntry => ({ status: "ready", pdf: pdf(label), error: null });
const LOADING: PreviewEntry = { status: "loading", pdf: null, error: null };
const FAILED: PreviewEntry = { status: "failed", pdf: null, error: new Error("못 씀") };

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

const page = (content: string, id = "p"): ViewPage => ({
  id,
  kind: "source",
  source: "a",
  sourceIndex: 0,
  drawRotation: 0,
  rotation: 0,
  geometry: { box: [0, 0, 1, 1], userUnit: 1, rotation: 0 },
  content,
});
const sourcePdf = (s: string) => (s === "a" ? ORIGINAL : null);
const label = (src: { pdf: PDFDocumentProxy } | null) => (src === null ? null : (src.pdf as unknown as { label: string }).label);

test("썸네일 찾기는 중간 판을 쓰지 않는다 — 끄는 동안에도 마지막 확정 그림(지금 판)", () => {
  const s = fakeStore([
    [previewKey("p", 0, "1.2"), ready("확정")],
    [previewKey("p", 0, "2"), ready("중간")],
  ]);
  const pages = new Map([["p", page("1.2")]]);
  const r = createDrawResolvers(() => ({ pages, override: new Map([["p", "2"]]), sketchable: () => true }), s, sourcePdf);
  assert.equal(label(r.resolve("p")), "중간");
  assert.equal(label(r.resolveConfirmed("p")), "확정");
  assert.equal(r.resolveConfirmed("p")?.content, "1.2");
  assert.equal(r.resolve("없음"), null);
  assert.equal(r.resolveConfirmed("없음"), null);
});

test("밑그림(resolveBase): 개체 있는 쪽이고 덧그리기가 모두 그릴 수 있으면 원래 쪽, 아니면 null", () => {
  const s = fakeStore([]);
  const pages = new Map([["p", page("1.2")], ["q", page("", "q")], ["t", page("5", "t")]]);
  const r = createDrawResolvers(() => ({ pages, override: new Map(), sketchable: (id) => id !== "t" }), s, sourcePdf);
  assert.deepEqual([label(r.resolveBase("p")), r.resolveBase("p")?.content], ["원본", ""]);
  assert.equal(r.resolveBase("q"), null, "개체 없는 쪽은 캔버스가 이미 원래 쪽");
  assert.equal(r.resolveBase("t"), null, "덧그리기가 못 그리는 개체가 있는 쪽");
});

const sk = () => true;
const over = (out: ReadonlyMap<string, string>) => [...out];

test("끌기 아닌 바꿈(화살표·패널·실행 취소…): 새 판이 아직이고 캔버스가 옛 판이면 원래 쪽(\"\") — 옛 자리와 새 자리가 함께 보이지 않게(검토 I2)", () => {
  for (const entry of [undefined, LOADING]) {
    const entries: [string, PreviewEntry][] = [[previewKey("p", 0, "1.2"), ready("옛 판")]];
    if (entry !== undefined) entries.push([previewKey("p", 0, "1.3"), entry]);
    const out = drawOverrides(new Map(), new Map([["p", page("1.3")]]), fakeStore(entries), sk);
    assert.deepEqual(over(out), [["p", ""]], String(entry?.status));
  }
});

test("새 판이 준비됐거나 실패했으면(실패 안내를 보인다) 바꾸지 않는다", () => {
  for (const entry of [ready("새 판"), FAILED]) {
    const s = fakeStore([[previewKey("p", 0, "1.2"), ready("옛 판")], [previewKey("p", 0, "1.3"), entry]]);
    assert.deepEqual(over(drawOverrides(new Map(), new Map([["p", page("1.3")]]), s, sk)), [], entry.status);
  }
});

test("옛 판이 없으면(처음 넣기 — 캔버스는 원래 쪽) 바꾸지 않는다", () => {
  assert.deepEqual(over(drawOverrides(new Map(), new Map([["p", page("1")]]), fakeStore([]), sk)), []);
});

test("쪽을 돌린 뒤 새 방향 판이 아직이면(다른 방향의 준비된 판만 있다) 원래 쪽 — 그리지 않음(스켈레톤)·개체 안 보임 대신 덧그리기(과제 13 브라우저 확인)", () => {
  // 개체를 넣었다 지운 쪽을 돌리고 다시 넣으면: 같은 방향 미리보기는 없고 옛 방향(0°) 것만 있다. 바꾸지 않으면 resolveDrawSource ③ 이
  // null(그리지 않음) → 넣은 개체가 엔진이 끝날 때까지 보이지 않았다(엔진 지연 300ms 에서 37프레임)
  const s = fakeStore([[previewKey("p", 0, "1"), ready("0° 판")]]);
  const turned: ViewPage = { ...page("2"), rotation: 90, drawRotation: 90 };
  assert.deepEqual(over(drawOverrides(new Map(), new Map([["p", turned]]), s, sk)), [["p", ""]]);
  // 덧그리기가 못 그리는 개체가 있으면 그대로(스켈레톤 — 원래 쪽은 그 개체가 빠진 그림)
  assert.deepEqual(over(drawOverrides(new Map(), new Map([["p", turned]]), s, () => false)), []);
  // 새 방향 판이 실패했으면 그대로(실패 안내)
  const failed = fakeStore([[previewKey("p", 0, "1"), ready("0° 판")], [previewKey("p", 90, "2"), FAILED]]);
  assert.deepEqual(over(drawOverrides(new Map(), new Map([["p", turned]]), failed, sk)), []);
});

test("덧그리기가 못 그리는 개체가 있는 쪽(글 개체·비트맵 없는 그림)은 바꾸지 않는다 — 원래 쪽으로 바꾸면 그 개체가 사라진다", () => {
  const s = fakeStore([[previewKey("p", 0, "1.2"), ready("옛 판")]]);
  assert.deepEqual(over(drawOverrides(new Map([["q", "7"]]), new Map([["p", page("1.3")]]), s, (id) => id !== "p")), [["q", "7"]]);
});

test("중간 판(끄는 중): 준비됐으면 그대로, 아직이고 캔버스가 옛 판이면 원래 쪽", () => {
  const readyMid = fakeStore([[previewKey("p", 0, "1.2"), ready("확정")], [previewKey("p", 0, "2"), ready("중간")]]);
  assert.deepEqual(over(drawOverrides(new Map([["p", "2"]]), new Map([["p", page("1.2")]]), readyMid, sk)), [["p", "2"]]);
  const waiting = fakeStore([[previewKey("p", 0, "1.2"), ready("확정")]]);
  assert.deepEqual(over(drawOverrides(new Map([["p", "2"]]), new Map([["p", page("1.2")]]), waiting, sk)), [["p", ""]]);
});

test("중간 판이 \"\"(남은 개체 없음)·지금 문서에 없는 쪽은 그대로", () => {
  const out = drawOverrides(new Map([["p", ""], ["q", "3"]]), new Map([["p", page("1")]]), fakeStore([]), sk);
  assert.deepEqual(over(out), [["p", ""], ["q", "3"]]);
});

test("결과가 앞과 같으면 같은 Map 을 돌려준다(그리기 관리자를 괜히 새로 고치지 않게)", () => {
  const s = fakeStore([[previewKey("p", 0, "1.2"), ready("옛 판")]]);
  const pages = new Map([["p", page("1.3")]]);
  const a = drawOverrides(new Map(), pages, s, sk);
  assert.equal(drawOverrides(new Map(), pages, s, sk, a), a);
});

// 5단계 B1 과제 10(M14·⑩): 가린 쪽은 원래 쪽("")으로 판을 바꾸지 않는다 — 덧그릴 수 있다고 해도(pageSketchable 과 따로 지킨다)
test("가린 쪽(⑩): 옛 판을 보이는 동안에도 원래 쪽으로 바꾸지 않는다(끄는 중간 판·지금 판 모두)", () => {
  const RA = "__i_r1.2.3.4.5";
  const RB = "7__i_r1.2.3.4.5";
  const s = fakeStore([[previewKey("p", 0, RA), ready("같은 영역")]]);
  const pages = new Map([["p", page(RB)]]);
  assert.equal(drawOverrides(new Map(), pages, s, () => true).size, 0, "지금 판");
  assert.deepEqual([...drawOverrides(new Map([["p", RB]]), pages, s, () => true)], [["p", RB]], "중간 판 그대로");
});

test("가린 쪽(⑩): 밑그림(resolveBase)은 원래 쪽을 주지 않는다", () => {
  const RA = "__i_r1.2.3.4.5";
  const s = fakeStore([[previewKey("p", 0, RA), ready("가림")]]);
  const r = createDrawResolvers(() => ({ pages: new Map([["p", page(RA)]]), override: new Map(), sketchable: () => true }), s, sourcePdf);
  assert.equal(r.resolveBase("p"), null);
  assert.equal(label(r.resolve("p")), "가림");
  assert.equal(label(r.resolveConfirmed("p")), "가림");
});
