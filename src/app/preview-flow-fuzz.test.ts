// A12(과제 12 재검토) 무작위 시험: 미리보기 실패의 롤백이 되돌린 칸은 언제나 실패한 쪽을 처음 깨뜨린 칸이다 —
// 되돌린 상태(마지막 칸)의 그 쪽에는 깨진 개체가 있고, 돌아간 상태(앞 칸)의 그 쪽에는 없다. 정상 조작만 되돌리는 일이 없다.
// 깨진 개체 = 창고에 없는 그림(짐을 만들지 못해 늦게 실패). 엔진은 늘 성공하므로 실패의 원인은 깨진 개체뿐이다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { contentKey } from "../core/content-key.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { pageObjectsOf } from "../core/content-key.ts";
import type { EngineClient } from "../engine/client.ts";
import type { PreviewOutput } from "../engine/protocol.ts";
import { createPreviewStore } from "../viewer/preview-store.ts";
import { createAssetStore } from "./asset-store.ts";
import { NO_FONTS } from "./test-support/no-fonts.ts";
import { createInterimStore } from "./interim-store.ts";
import { createObjectClipboard } from "./object-clipboard.ts";
import { createObjectEdit } from "./object-edit.ts";
import { createObjectIds } from "./object-ids.ts";
import { createPreviewFlow } from "./preview-flow.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { allA4, image, openedStore, presentOf, rect } from "./test-support/object-fixtures.ts";

/** 마이크로태스크 몇 차례(늦게 오는 실패가 도착할 틈). setTimeout 보다 빨라 판을 많이 돌린다 */
const tick = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
const OUT: PreviewOutput = { bytes: new ArrayBuffer(4), fallbackChars: 0, missingChars: 0 };
const BROKEN = "img-missing";
const PAGES: PageId[] = ["a:0", "a:1"];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hasBroken = (s: DocState, page: PageId) => pageObjectsOf(s, page).some((o) => o.kind === "image" && o.asset === BROKEN);

async function runSeed(seed: number, steps: number): Promise<{ rollbacks: number; wrong: string[] }> {
  const r = mulberry32(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const pending: Array<() => void> = [];
  const engine = { preview: () => new Promise<PreviewOutput>((resolve) => pending.push(() => resolve(OUT))) } as unknown as EngineClient;
  const fakePdf = () => ({ loadingTask: { destroy: async () => {} } }) as unknown as PDFDocumentProxy;
  const previews = createPreviewStore(() => Promise.resolve(fakePdf()), async () => {});
  const flow = createPreviewFlow({ store, engine, previews, assets: createAssetStore(), fonts: NO_FONTS, interim: createInterimStore() });
  let clock = 0;
  const edit = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => clock });
  let last = presentOf(store);
  let seq = 0;
  let rollbacks = 0;
  // 구독 안에서 던지면 롤백을 부른 미리보기 실패 처리 속에서 삼켜진다 — 모아 두고 판 끝에 단언한다
  const wrong: string[] = [];
  store.subscribe(() => {
    const s = store.getState();
    const now = s.doc!.history.present;
    const errSeq = s.objectError?.seq ?? 0;
    // 롤백은 objectError 의 seq 를 올린다(object-reduce.ts). 비우기(seq 0)는 롤백이 아니다
    if (errSeq !== seq && errSeq !== 0) {
      seq = errSeq;
      rollbacks += 1;
      const culprit = PAGES.some((p) => hasBroken(last, p) && !hasBroken(now, p));
      if (!culprit) wrong.push(`seed ${seed}: 되돌린 칸이 깨진 개체를 처음 넣은 칸이 아니다(정상 조작을 되돌림)`);
    }
    last = now;
  });
  for (let step = 0; step < steps; step++) {
    clock += pick([0, 100, 600, 1500]);
    const page = pick(PAGES);
    const op = Math.floor(r() * 8);
    if (op === 0) edit.add(page, rect(80 + Math.floor(r() * 300), 80 + Math.floor(r() * 500)));
    else if (op === 1 && r() < 0.5) edit.add(page, image(BROKEN));
    else if (op === 2) {
      const objs = presentOf(store).layers[page] ?? [];
      const id = objs.length > 0 ? pick(objs) : undefined;
      const o = id === undefined ? undefined : presentOf(store).objects[id];
      if (o !== undefined && o.kind === "shape") edit.change({ [id!]: { ...o, frame: { ...o.frame, cx: 60 + Math.floor(r() * 400) } } }, r() < 0.5 ? { key: `drag:${id}` } : undefined);
    } else if (op === 3) store.dispatch({ type: "undo" });
    else if (op === 4) store.dispatch({ type: "redo" });
    else if (op === 5) {
      const s = presentOf(store);
      flow.request(page, s.pages[page]!.rotation, contentKey(s, page));
    } else if (op === 6 && pending.length > 0) pending.splice(Math.floor(r() * pending.length), 1)[0]!();
    else await tick();
  }
  return { rollbacks, wrong };
}

test("무작위: 롤백된 칸은 언제나 실패한 쪽을 처음 깨뜨린 칸이다(정상 조작을 되돌리지 않는다)", { timeout: 60_000 }, async (t) => {
  let rollbacks = 0;
  const wrong: string[] = [];
  for (let seed = 1; seed <= 3000; seed++) {
    const out = await runSeed(seed, 150);
    rollbacks += out.rollbacks;
    wrong.push(...out.wrong);
  }
  assert.deepEqual(wrong.slice(0, 3), [], `어긋난 롤백 ${wrong.length}회`);
  t.diagnostic(`롤백 ${rollbacks}회`);
  assert.ok(rollbacks > 50, `롤백이 실제로 일어났다(${rollbacks}회)`);
});
