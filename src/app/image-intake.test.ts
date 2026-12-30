// 과제 14: 그림 받기 흐름(가짜 변환기). 성공·거절·취소·문서 바뀜·여럿(이력 한 칸·비켜 놓기)·자리 표시·돌린 쪽.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "../core/coords.ts";
import type { ImageObject } from "../core/objects.ts";
import { createAssetStore } from "./asset-store.ts";
import type { ConvertedImage, ImageConverter } from "./image-client.ts";
import { ImageOpenError } from "./image-client.ts";
import { intakeImages, type IntakeDeps } from "./image-intake.ts";
import { createImageProgress, type ImageProgressState } from "./image-progress.ts";
import { IMAGE_PAGE_GONE_TEXT, IMAGE_TOO_LARGE_TEXT, IMAGE_UNSUPPORTED_TEXT, downscaledText, imageReadingText } from "./image-text.ts";
import { createObjectClipboard } from "./object-clipboard.ts";
import { createObjectEdit } from "./object-edit.ts";
import { createObjectIds } from "./object-ids.ts";
import { A4_GEOMETRY, openedStore, presentOf } from "./test-support/object-fixtures.ts";

function fakeFile(name: string, size = 1000): File {
  return { name, size, type: "image/png" } as unknown as File;
}

function fakeBitmap(): ImageBitmap & { closed: number } {
  const b = { width: 1, height: 1, closed: 0, close() { b.closed++; } };
  return b as unknown as ImageBitmap & { closed: number };
}

type Plan = { width: number; height: number; downscaledFrom?: { width: number; height: number } } | Error;

function fakeConverter(plans: Record<string, Plan>, gate?: Promise<void>) {
  const calls: string[] = [];
  const made: ReturnType<typeof fakeBitmap>[] = [];
  const converter: ImageConverter = {
    async convert(file, _opts, signal) {
      calls.push((file as File).name);
      if (gate !== undefined) await gate;
      if (signal?.aborted) throw new DOMException("취소", "AbortError");
      const plan = plans[(file as File).name];
      if (plan === undefined || plan instanceof Error) throw plan ?? new Error("계획 없음");
      const bitmap = fakeBitmap();
      made.push(bitmap);
      const out: ConvertedImage = {
        payload: { format: "png", bytes: new Uint8Array([1]), width: plan.width, height: plan.height }, bitmap, downscaledFrom: plan.downscaledFrom ?? null,
      };
      return out;
    },
    dispose() {},
  };
  return { converter, calls, made };
}

function setup(geometry: PageGeometry = A4_GEOMETRY, viewOnly = false) {
  const store = openedStore();
  if (viewOnly) store.dispatch({ type: "insert-state", insert: { name: "b.pdf", index: 1, total: 1, afterId: null, phase: "reading", wrongPassword: false, attempt: 0, step: 1 } });
  const assets = createAssetStore();
  const objects = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: () => geometry, now: () => 0, assets });
  const reports: string[] = [];
  const statuses: string[] = [];
  const progress = createImageProgress();
  const seen: ImageProgressState[] = [];
  progress.subscribe(() => seen.push(progress.get()));
  const deps = (converter: ImageConverter, extra: Partial<IntakeDeps> = {}): IntakeDeps => ({
    converter, objects, geometryOf: () => geometry, readHead: async () => new Uint8Array(0), report: (t) => reports.push(t), status: (t) => statuses.push(t), progress,
    ...extra,
  });
  return { store, assets, objects, reports, statuses, progress, seen, deps };
}

const images = (store: ReturnType<typeof openedStore>): ImageObject[] =>
  Object.values(presentOf(store).objects).filter((o): o is ImageObject => o.kind === "image");

test("51MB 파일은 변환하지 않고 거절 문구", async () => {
  const s = setup();
  const { converter, calls } = fakeConverter({});
  await intakeImages([fakeFile("big.png", 51 * 1024 * 1024)], { page: "a:0", at: null }, s.deps(converter));
  assert.deepEqual(calls, []);
  assert.deepEqual(s.reports, [IMAGE_TOO_LARGE_TEXT]);
  assert.equal(images(s.store).length, 0);
  assert.equal(s.progress.get().busy, false);
});

test("두 파일 → 차례로 변환하고 이력 한 칸(addImages 한 번), 두 번째가 (+10pt, −10pt) 비켜남. 가운데는 쪽 가운데", async () => {
  const s = setup();
  const { converter, calls } = fakeConverter({ "a.png": { width: 200, height: 100 }, "b.png": { width: 200, height: 100 } });
  const before = s.store.getState().doc!.history.past.length;
  await intakeImages([fakeFile("a.png"), fakeFile("b.png")], { page: "a:0", at: null }, s.deps(converter));
  assert.deepEqual(calls, ["a.png", "b.png"]);
  assert.equal(s.store.getState().doc!.history.past.length, before + 1);
  const [a, b] = images(s.store);
  assert.deepEqual(a!.frame, { cx: 297.5, cy: 421, w: 200, h: 100, angle: 0 });
  assert.deepEqual(b!.frame, { cx: 307.5, cy: 411, w: 200, h: 100, angle: 0 });
  assert.equal(s.store.getState().objectSel.ids.length, 2);
  assert.deepEqual(s.reports, []);
});

test("끌어 놓은 점이 가운데. 쪽의 60% 를 넘는 그림은 줄여 놓는다", async () => {
  const s = setup();
  const { converter } = fakeConverter({ "a.png": { width: 2000, height: 1000 } });
  await intakeImages([fakeFile("a.png")], { page: "a:0", at: { x: 100, y: 700 } }, s.deps(converter));
  const [a] = images(s.store);
  assert.deepEqual(a!.frame, { cx: 100, cy: 700, w: 357, h: 178.5, angle: 0 });
});

test("돌린 쪽(90°): 화면에서 똑바로(angle 270), 너비·높이는 보이는 방향, 비켜 놓기도 보이는 방향", async () => {
  const s = setup({ ...A4_GEOMETRY, rotation: 90 });
  const { converter } = fakeConverter({ "a.png": { width: 200, height: 100 }, "b.png": { width: 200, height: 100 } });
  await intakeImages([fakeFile("a.png"), fakeFile("b.png")], { page: "a:0", at: null }, s.deps(converter));
  const [a, b] = images(s.store);
  assert.deepEqual(a!.frame, { cx: 297.5, cy: 421, w: 200, h: 100, angle: 270 });
  // 90° 쪽: 보이는 오른쪽 = 쪽 공간 +y, 보이는 아래 = 쪽 공간 +x
  assert.deepEqual(b!.frame, { cx: 307.5, cy: 431, w: 200, h: 100, angle: 270 });
});

test("줄인 그림은 상태 알림과 창고의 downscaledFrom", async () => {
  const s = setup();
  const { converter } = fakeConverter({ "a.png": { width: 3577, height: 4472, downscaledFrom: { width: 4000, height: 5000 } } });
  await intakeImages([fakeFile("a.png")], { page: "a:0", at: null }, s.deps(converter));
  const [a] = images(s.store);
  assert.deepEqual(s.assets.get(a!.asset)?.downscaledFrom, { width: 4000, height: 5000 });
  assert.ok(s.statuses.includes(downscaledText(3577, 4472)));
});

test("하나가 거절되면 나머지는 넣고, 오류는 파일 이름과 함께", async () => {
  const s = setup();
  const { converter } = fakeConverter({ "a.png": { width: 10, height: 10 }, "x.png": new ImageOpenError("unsupported") });
  await intakeImages([fakeFile("a.png"), fakeFile("x.png")], { page: "a:0", at: null }, s.deps(converter));
  assert.equal(images(s.store).length, 1);
  assert.deepEqual(s.reports, [`x.png: ${IMAGE_UNSUPPORTED_TEXT}`]);
});

test("하나뿐인 파일이 거절되면 이름 없이 그 문구, 아무것도 넣지 않는다", async () => {
  const s = setup();
  const { converter } = fakeConverter({ "x.png": new ImageOpenError("damaged") });
  await intakeImages([fakeFile("x.png")], { page: "a:0", at: null }, s.deps(converter));
  assert.equal(images(s.store).length, 0);
  assert.deepEqual(s.reports, [new ImageOpenError("damaged").message]);
  assert.equal(s.progress.get().busy, false);
});

test("취소하면 아무것도 넣지 않고, 이미 만든 bitmap 을 닫고, 오류 알림 없이 끝난다(취소 알림은 부르는 쪽)", async () => {
  const s = setup();
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const { converter, made } = fakeConverter({ "a.png": { width: 10, height: 10 }, "b.png": { width: 10, height: 10 } });
  const ac = new AbortController();
  let n = 0;
  const gated: ImageConverter = { ...converter, convert: async (f, o, sig) => (n++ === 1 ? (await gate, converter.convert(f, o, sig)) : converter.convert(f, o, sig)) };
  const run = intakeImages([fakeFile("a.png"), fakeFile("b.png")], { page: "a:0", at: null }, s.deps(gated, { signal: ac.signal }));
  await new Promise((r) => setTimeout(r, 0));
  ac.abort();
  open();
  await run;
  assert.equal(images(s.store).length, 0);
  assert.ok(made.length >= 1);
  assert.ok(made.every((b) => b.closed === 1), "만든 bitmap 은 모두 닫는다");
  assert.deepEqual(s.reports, []);
  assert.equal(s.progress.get().busy, false);
  assert.deepEqual(s.progress.get().items, []);
});

test("변환 도중 문서가 바뀌면(isCurrent 거짓) 넣지 않고 bitmap 을 닫는다", async () => {
  const s = setup();
  const { converter, made } = fakeConverter({ "a.png": { width: 10, height: 10 } });
  await intakeImages([fakeFile("a.png")], { page: "a:0", at: null }, s.deps(converter, { isCurrent: () => false }));
  assert.equal(images(s.store).length, 0);
  assert.equal(made[0]!.closed, 1);
});

test("막힌 편집(끼워 넣는 중)이면 변환하지 않고 그 까닭", async () => {
  const s = setup(A4_GEOMETRY, true);
  const { converter, calls } = fakeConverter({ "a.png": { width: 10, height: 10 } });
  await intakeImages([fakeFile("a.png")], { page: "a:0", at: null }, s.deps(converter));
  assert.deepEqual(calls, []);
  assert.equal(s.reports.length, 1);
  assert.match(s.reports[0]!, /끼워 넣는 동안/);
});

test("넣기가 거절되면(그 사이 막힘) bitmap 은 창고 놓기로 닫히고 까닭을 알린다", async () => {
  const s = setup();
  const { converter, made } = fakeConverter({ "a.png": { width: 10, height: 10 } });
  const deps = s.deps(converter, {
    isCurrent: () => {
      s.store.dispatch({ type: "insert-state", insert: { name: "b.pdf", index: 1, total: 1, afterId: null, phase: "reading", wrongPassword: false, attempt: 0, step: 1 } });
      return true;
    },
  });
  await intakeImages([fakeFile("a.png")], { page: "a:0", at: null }, deps);
  assert.equal(images(s.store).length, 0);
  assert.equal(made[0]!.closed, 1);
  assert.match(s.reports[0]!, /끼워 넣는 동안/);
});

test("자리 표시: 머리에서 크기를 알면 놓일 자리 그대로의 스켈레톤, 모르면 스피너. 끝나면 걷는다", async () => {
  const s = setup();
  // PNG 머리(640×320) — 머리로 크기를 안다
  const head = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 2, 128, 0, 0, 1, 64, 8, 6, 0, 0, 0]);
  const { converter } = fakeConverter({ "a.png": { width: 640, height: 320 }, "b.avif": { width: 10, height: 10 } });
  await intakeImages([fakeFile("a.png"), fakeFile("b.avif")], { page: "a:0", at: null }, s.deps(converter, {
    readHead: async (f) => (f.name === "a.png" ? head : new Uint8Array(0)),
  }));
  const first = s.seen.find((p) => p.items.length > 0)!;
  assert.equal(first.busy, true);
  assert.equal(first.total, 2);
  assert.equal(first.spinner, false, "머리로 크기를 알면 스피너 없이 스켈레톤만(한 자리에 표시 하나)");
  assert.deepEqual(first.items[0], { page: "a:0", frame: { cx: 297.5, cy: 421, w: 357, h: 178.5, angle: 0 }, ready: false });
  const second = s.seen.find((p) => p.index === 1)!;
  assert.equal(second.spinner, true, "AVIF 는 머리로 크기를 모른다 → 단추 스피너");
  assert.equal(second.items[0]!.ready, true, "앞 그림은 변환이 끝나 넣기를 기다린다");
  const [a] = images(s.store);
  assert.deepEqual(a!.frame, first.items[0]!.frame, "자리 표시와 넣은 그림의 자리·크기가 같다");
  assert.equal(s.progress.get().busy, false);
});

test("여럿: 읽는 중 알림이 n/N 으로 하나씩 오르고, 거절 둘은 「 / 」로 이어 한 번에 알린다(판정 5 변이 I3·I4)", async () => {
  const s = setup();
  const { converter } = fakeConverter({ "a.png": { width: 10, height: 10 }, "x.png": new ImageOpenError("unsupported"), "y.png": new ImageOpenError("damaged") });
  await intakeImages([fakeFile("a.png"), fakeFile("x.png"), fakeFile("y.png")], { page: "a:0", at: null }, s.deps(converter));
  assert.deepEqual(s.statuses.filter((t) => t.startsWith("그림을 읽는 중")), [imageReadingText(0, 3), imageReadingText(1, 3), imageReadingText(2, 3)]);
  assert.deepEqual(s.statuses.slice(0, 3), ["그림을 읽는 중 (1/3)", "그림을 읽는 중 (2/3)", "그림을 읽는 중 (3/3)"]);
  assert.deepEqual(s.reports, [`x.png: ${IMAGE_UNSUPPORTED_TEXT} / y.png: ${new ImageOpenError("damaged").message}`]);
});

test("변환기가 AbortError 로 끝나면(신호와 무관 — 변환기 폐기 등) 취소로 보고 오류를 알리지 않으며 남은 파일을 변환하지 않는다(판정 5 변이 I7)", async () => {
  const s = setup();
  const calls: string[] = [];
  const converter: ImageConverter = {
    async convert(f) {
      calls.push((f as File).name);
      throw new DOMException("취소", "AbortError");
    },
    dispose() {},
  };
  await intakeImages([fakeFile("a.png"), fakeFile("b.png")], { page: "a:0", at: null }, s.deps(converter));
  assert.deepEqual(s.reports, []);
  assert.deepEqual(calls, ["a.png"]);
  assert.equal(images(s.store).length, 0);
});

test("넣는 중 그 쪽이 지워지면 \"넣으려던 쪽이 없어져…\" 문구로 알리고 아무것도 넣지 않으며 bitmap 을 닫는다(검토 Minor 2)", async () => {
  const s = setup();
  const { converter, made } = fakeConverter({ "a.png": { width: 10, height: 10 } });
  let gone = false;
  const gated: ImageConverter = { ...converter, convert: async (f, o, sig) => { const r = await converter.convert(f, o, sig); gone = true; return r; } };
  await intakeImages([fakeFile("a.png")], { page: "a:0", at: null }, s.deps(gated, { geometryOf: () => (gone ? undefined : A4_GEOMETRY) }));
  assert.equal(images(s.store).length, 0);
  assert.deepEqual(s.reports, [IMAGE_PAGE_GONE_TEXT]);
  assert.ok(made.every((b) => b.closed === 1));
});
