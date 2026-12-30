// 개체 써넣기(3단계 과제 5): 화소(PDF.js 로 그림)·객체 구조·오류·결정성. 쪽 모양(회전·보이는 영역·userUnit·원래 내용)은
// draw-objects-pages.test.ts.
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import assert from "node:assert/strict";
import type { InkObject, MarkObject, NoteObject, PageObject, ShapeObject, TextObject } from "../core/objects.ts";
import { writePageObjects } from "./draw-objects.ts";
import type { AnnotWriter, ObjectTarget, TextWriter } from "./draw-objects.ts";
import type { ImagePayload } from "./draw-images.ts";
import { isEngineError } from "./errors.ts";
import { near, rasterPage } from "./test-support/pdfjs-raster.ts";
import {
  BLACK, BLUE, NOW, RED, WHITE, contentsOf, countObjects, image, isExtGState, isImage, jpegOf, line, noAssets, open, pagesBytes, pngOf, rect, save,
  targetOf, writeOne,
} from "./test-support/object-docs.ts";

const blank = () => pagesBytes([""]);
const code = (c: string) => (e: unknown) => isEngineError(e) && e.code === c;

test("빨강 채움 사각형 {cx:100,cy:100,w:40,h:20,angle:0} → (100,100) 빨강, (100,115) 흰색", async () => {
  const { bytes } = await writeOne(await blank(), [rect({})]);
  const r = await rasterPage(bytes);
  assert.ok(near(r.at(100, 100), RED), String(r.at(100, 100)));
  assert.ok(near(r.at(100, 115), WHITE), String(r.at(100, 115)));
});

test("angle 90 사각형 → (100,115) 빨강(세로로 섰다), (115,100) 흰색", async () => {
  const { bytes } = await writeOne(await blank(), [rect({ angle: 90 })]);
  const r = await rasterPage(bytes);
  assert.ok(near(r.at(100, 115), RED));
  assert.ok(near(r.at(115, 100), WHITE));
});

test("타원: 가운데는 채움, 상자 모서리 안쪽(타원 밖)은 흰색. 선만 있는 사각형은 안이 비었다", async () => {
  const ellipse: ShapeObject = { ...rect({ w: 80, h: 40 }), shape: "ellipse", fill: "#00ff00" };
  const outline = rect({ cx: 100, cy: 160, w: 60, h: 30 }, { fill: null, stroke: "#0000ff", strokeWidth: 4 });
  const r = await rasterPage((await writeOne(await blank(), [ellipse, outline])).bytes);
  assert.ok(near(r.at(100, 100), [0, 255, 0]));
  assert.ok(near(r.at(137, 117), WHITE));
  assert.ok(near(r.at(100, 160), WHITE)); // 안이 비었다
  assert.ok(near(r.at(100, 175), BLUE)); // 위 변(굵기 4)
});

test("선·화살표: 선은 끝까지, 화살촉은 선 색으로 채운 삼각형", async () => {
  const objs: PageObject[] = [line({ x: 20, y: 40 }, { x: 180, y: 40 }, { strokeWidth: 4 }), line({ x: 20, y: 100 }, { x: 180, y: 100 }, { arrow: true, stroke: "#0000ff" })];
  const r = await rasterPage((await writeOne(await blank(), objs)).bytes);
  assert.ok(near(r.at(100, 40), BLACK));
  assert.ok(near(r.at(100, 46), WHITE));
  assert.ok(near(r.at(100, 100), BLUE));
  assert.ok(near(r.at(175, 101.8), BLUE), "촉 안(선 굵기 밖)"); // 촉 길이 8·반각 25°: x=175 에서 반폭 2.33
  assert.ok(near(r.at(175, 104), WHITE), "촉 밖");
});

test("그리기: 상자 안 비율 점 → 쪽 공간, 점 하나인 획은 둥근 점", async () => {
  const ink: InkObject = {
    kind: "ink", frame: { cx: 100, cy: 100, w: 100, h: 100, angle: 0 }, opacity: 1, color: "#000000", width: 6,
    strokes: [[0, 0.5, 0.5, 0.5, 1, 0.5], [0.5, 0.9]],
  };
  const r = await rasterPage((await writeOne(await blank(), [ink])).bytes);
  assert.ok(near(r.at(60, 100), BLACK));
  assert.ok(near(r.at(100, 110), WHITE));
  assert.ok(near(r.at(100, 140), BLACK), "점 하나 획");
  assert.ok(near(r.at(100, 145), WHITE));
});

test("이미지: 상자에 맞춰 늘린다(JPEG·PNG)", async () => {
  const images = new Map([["img-1", jpegOf("#ff0000")], ["img-2", pngOf("#0000ff")]]);
  const objs = [image("img-1", { cx: 60, cy: 60, w: 40, h: 40 }), image("img-2", { cx: 150, cy: 150, w: 30, h: 60, angle: 90 })];
  const r = await rasterPage((await writeOne(await blank(), objs, { ...noAssets, images })).bytes);
  assert.ok(near(r.at(60, 60), RED, 24));
  assert.ok(near(r.at(45, 45), RED, 24));
  assert.ok(near(r.at(85, 60), WHITE));
  assert.ok(near(r.at(175, 150), BLUE), "돌린 상자(60×30 이 가로로)");
  assert.ok(near(r.at(150, 175), WHITE));
});

test("불투명도: 0.5 빨강 → 분홍, 0.5 둘·0.3 하나 → ExtGState 객체 2개(값별로 하나)", async () => {
  const objs = [rect({ cx: 40, cy: 40 }, { opacity: 0.5 }), rect({ cx: 100, cy: 100 }, { opacity: 0.5 }), rect({ cx: 160, cy: 160 }, { opacity: 0.3 })];
  const { bytes } = await writeOne(await blank(), objs);
  assert.equal(countObjects(await open(bytes), isExtGState), 2);
  const r = await rasterPage(bytes);
  assert.ok(near(r.at(100, 100), [255, 128, 128], 4), String(r.at(100, 100)));
  assert.ok(near(r.at(160, 160), [255, 178, 178], 4), String(r.at(160, 160)));
});

test("같은 자산 이미지 둘 → /Subtype /Image 객체 1개, 이름도 하나", async () => {
  const images = new Map([["img-1", jpegOf("#ff0000")]]);
  const { bytes } = await writeOne(await blank(), [image("img-1", { cx: 50 }), image("img-1", { cx: 150 })], { ...noAssets, images });
  const doc = await open(bytes);
  assert.equal(countObjects(doc, isImage), 1);
  const r = await rasterPage(bytes);
  assert.ok(near(r.at(50, 100), RED, 24) && near(r.at(150, 100), RED, 24));
});

test("겹친 개체: 그리는 순서(아래 → 위)대로 위에 있는 것이 보인다", async () => {
  const red = rect({ cx: 100, cy: 100 }), blue = rect({ cx: 110, cy: 100 }, { fill: "#0000ff" });
  const a = await rasterPage((await writeOne(await blank(), [red, blue])).bytes);
  const b = await rasterPage((await writeOne(await blank(), [blue, red])).bytes);
  assert.ok(near(a.at(105, 100), BLUE));
  assert.ok(near(b.at(105, 100), RED));
});

test("같은 입력 두 번 → 같은 바이트", async () => {
  const src = await blank();
  const images = new Map([["img-1", jpegOf("#ff0000")], ["img-2", pngOf("#00ff00")]]);
  const objs: PageObject[] = [rect({}, { opacity: 0.4 }), image("img-2"), image("img-1", { cx: 30 }, 0.6), line({ x: 1, y: 1 }, { x: 50, y: 9 }, { arrow: true })];
  const one = await writeOne(src, objs, { ...noAssets, images });
  const two = await writeOne(src, objs, { ...noAssets, images });
  assert.deepEqual(one.bytes, two.bytes);
  assert.deepEqual(one.report, { pages: 1, objects: 4, fallbackChars: 0, missingChars: 0 });
});

test("개체 0개 → 아무것도 건드리지 않는다(저장 바이트가 같다)", async () => {
  const src = await blank();
  const plain = await save(await open(src));
  const empty = await writeOne(src, []);
  assert.deepEqual(empty.bytes, plain);
  assert.deepEqual(empty.report, { pages: 0, objects: 0, fallbackChars: 0, missingChars: 0 });
  const doc = await open(src);
  await writePageObjects(doc, [], noAssets, NOW);
  assert.deepEqual(await save(doc), plain);
});

test("오류: 자산 없음·받지 못하는 그림 → object-unwritable", async () => {
  await assert.rejects(writeOne(await blank(), [image("none")]), code("object-unwritable"));
  const bad = new Map([["img-1", { format: "jpeg" as const, bytes: new Uint8Array([1, 2, 3]), width: 1, height: 1 }]]);
  await assert.rejects(writeOne(await blank(), [image("img-1")], { ...noAssets, images: bad }), code("object-unwritable"));
  const badPng = new Map([["img-1", { format: "png" as const, bytes: jpegOf("#000").bytes, width: 4, height: 4 }]]);
  await assert.rejects(writeOne(await blank(), [image("img-1")], { ...noAssets, images: badPng }), code("object-unwritable"));
});

const textObj: TextObject = {
  kind: "text", frame: { cx: 100, cy: 100, w: 80, h: 20, angle: 0 }, opacity: 1, text: "가", font: "sans-400", size: 12, color: "#000000", align: "left", lineHeight: 1.4,
};
const mark: MarkObject = { kind: "mark", style: "highlight", quads: [10, 20, 50, 20, 10, 10, 50, 10], color: "#ffeb3b" };
const note: NoteObject = { kind: "note", at: { x: 20, y: 180 }, text: "메모", color: "#ffd54f" };

test("텍스트 개체 + text: null, 글자 표시·메모 + annots: null → object-unwritable(쪽은 그대로)", async () => {
  const src = await blank();
  await assert.rejects(writeOne(src, [rect({}), textObj]), code("object-unwritable"));
  await assert.rejects(writeOne(src, [mark]), code("object-unwritable"));
  await assert.rejects(writeOne(src, [note]), code("object-unwritable"));
  const doc = await open(src);
  const before = contentsOf(doc, 0);
  await assert.rejects(writePageObjects(doc, [targetOf(doc, 0, [rect({}), textObj])], noAssets, NOW), code("object-unwritable"));
  assert.deepEqual(contentsOf(doc, 0), before);
});

test("끼울 자리: TextWriter 의 연산은 차례대로 본문에 들어가고(불투명도는 이 모듈이 건다) 글자 수를 더한다. 주석은 AnnotWriter 로", async () => {
  const seen: string[] = [];
  const text: TextWriter = {
    draw: (o, names) => {
      seen.push(`text:${o.text}:${typeof names.add}`);
      return { ops: "q 0 0 1 rg 90 90 20 20 re f Q", fallbackChars: 2, missingChars: 1 };
    },
  };
  const added: { target: ObjectTarget; id: string; kind: string; now: Date }[] = [];
  const annots: AnnotWriter = { add: (target, id, o, now) => (added.push({ target, id, kind: o.kind, now }), true) };
  const doc = await open(await blank());
  const target = targetOf(doc, 0, [rect({ cx: 100, cy: 100 }), { ...textObj, opacity: 0.5 }, mark, note]);
  const report = await writePageObjects(doc, [target], { images: new Map(), text, annots }, NOW);
  assert.deepEqual(report, { pages: 1, objects: 4, fallbackChars: 2, missingChars: 1 });
  assert.deepEqual(seen, ["text:가:function"]);
  assert.deepEqual(added.map((a) => [a.target, a.id, a.kind, a.now]), [[target, "obj-0-2", "mark", NOW], [target, "obj-0-3", "note", NOW]]);
  const r = await rasterPage(await save(doc));
  assert.ok(near(r.at(100, 100), [128, 0, 128], 4), String(r.at(100, 100))); // 빨강 위 파랑 0.5
});

test("글자 표시·메모만 있는 쪽 → 쪽 내용·자원을 건드리지 않는다", async () => {
  const src = await blank();
  const doc = await open(src);
  const annots: AnnotWriter = { add: () => true };
  const report = await writePageObjects(doc, [targetOf(doc, 0, [mark, note])], { images: new Map(), text: null, annots }, NOW);
  assert.deepEqual(report, { pages: 1, objects: 2, fallbackChars: 0, missingChars: 0 });
  assert.deepEqual(await save(doc), await save(await open(src)));
});

test("주석을 쓰지 않은 개체(add 가 false — 그릴 것이 없는 글자 표시)는 보고의 쪽·개체 수에 넣지 않는다(과제 8 수정 1회차 M2)", async () => {
  const doc = await open(await blank());
  const annots: AnnotWriter = { add: (_t, _id, o) => o.kind === "note" };
  const one = await writePageObjects(doc, [targetOf(doc, 0, [mark, note])], { images: new Map(), text: null, annots }, NOW);
  assert.deepEqual(one, { pages: 1, objects: 1, fallbackChars: 0, missingChars: 0 });
  const none = await writePageObjects(doc, [targetOf(doc, 0, [mark])], { images: new Map(), text: null, annots }, NOW);
  assert.deepEqual(none, { pages: 0, objects: 0, fallbackChars: 0, missingChars: 0 });
});

// ── 수정 1회차 I1: 방향·회전·선 불투명도·선+채움을 화소로 단정(기대 자리는 core 함수를 쓰지 않고 여기서 따로 계산) ──

/** 상자 로컬 점 → 쪽 공간: 시계 방향 각(계획 결정 3) — x' = cx + cos·x + sin·y, y' = cy − sin·x + cos·y */
function local(cx: number, cy: number, deg: number, x: number, y: number): [number, number] {
  const t = (deg * Math.PI) / 180;
  return [cx + Math.cos(t) * x + Math.sin(t) * y, cy - Math.sin(t) * x + Math.cos(t) * y];
}

/** 4×4 PNG: 위왼쪽 빨강·위오른쪽 초록·아래왼쪽 파랑·아래오른쪽 검정(2×2 씩) */
function quadrantPng(): ImagePayload {
  const canvas = createCanvas(4, 4);
  const g = canvas.getContext("2d");
  for (const [x, y, color] of [[0, 0, "#ff0000"], [2, 0, "#00ff00"], [0, 2, "#0000ff"], [2, 2, "#000000"]] as const) {
    g.fillStyle = color;
    g.fillRect(x, y, 2, 2);
  }
  return { format: "png", bytes: new Uint8Array(canvas.encodeSync("png")), width: 4, height: 4 };
}

for (const angle of [0, 30]) {
  test(`비대칭 그림(사분면 색이 다름) angle ${angle} → 위아래·좌우가 뒤집히지 않고 시계 방향으로 돈다`, async () => {
    const images = new Map([["q", quadrantPng()]]);
    const r = await rasterPage((await writeOne(await blank(), [image("q", { cx: 100, cy: 100, w: 60, h: 40, angle })], { ...noAssets, images })).bytes);
    const want: [number, number, [number, number, number]][] = [[-15, 10, RED], [15, 10, [0, 255, 0]], [-15, -10, BLUE], [15, -10, BLACK]];
    for (const [x, y, color] of want) {
      const [px, py] = local(100, 100, angle, x, y);
      assert.ok(near(r.at(px, py), color, 12), `로컬 (${x},${y}) → (${px.toFixed(1)},${py.toFixed(1)}) ${r.at(px, py)}`);
    }
  });
}

test("w≠h 사각형을 30° → 로컬 +x 끝이 시계 방향 자리에, 반시계 자리는 흰색", async () => {
  const r = await rasterPage((await writeOne(await blank(), [rect({ cx: 100, cy: 100, w: 60, h: 10, angle: 30 })])).bytes);
  const [x, y] = local(100, 100, 30, 25, 0);
  assert.ok(near(r.at(x, y), RED), `${r.at(x, y)}`);
  const [mx, my] = local(100, 100, -30, 25, 0);
  assert.ok(near(r.at(mx, my), WHITE), `${r.at(mx, my)}`);
});

test("반투명 선(/CA): 선만 있는 0.5 사각형의 선 화소가 분홍, 안은 흰색", async () => {
  const outline = rect({ cx: 100, cy: 100, w: 80, h: 60 }, { fill: null, stroke: "#ff0000", strokeWidth: 6, opacity: 0.5 });
  const r = await rasterPage((await writeOne(await blank(), [outline])).bytes);
  assert.ok(near(r.at(100, 130), [255, 128, 128], 4), String(r.at(100, 130)));
  assert.ok(near(r.at(100, 100), WHITE));
});

test("선+채움(B): 선 화소는 선 색, 안은 채움 색", async () => {
  const both = rect({ cx: 100, cy: 100, w: 80, h: 60 }, { fill: "#0000ff", stroke: "#ff0000", strokeWidth: 6 });
  const r = await rasterPage((await writeOne(await blank(), [both])).bytes);
  assert.ok(near(r.at(100, 130), RED), String(r.at(100, 130)));
  assert.ok(near(r.at(140, 100), RED), String(r.at(140, 100)));
  assert.ok(near(r.at(100, 100), BLUE));
});

test("값 검사: 불투명도 NaN·잘못된 색·각 범위 밖 → object-unwritable(쪽 불변)", async () => {
  const src = await blank();
  for (const bad of [rect({}, { opacity: Number.NaN }), rect({}, { fill: "red" }), rect({ angle: 400 }), line({ x: 1, y: 1 }, { x: 1, y: 1 })]) {
    await assert.rejects(writeOne(src, [bad as PageObject]), code("object-unwritable"));
  }
});

test("불투명도는 1e-4 로 반올림한 값별로 하나: 0.3 과 0.30000000000000004 → ExtGState 1개, /ca 0.3", async () => {
  const { bytes } = await writeOne(await blank(), [rect({ cx: 40 }, { opacity: 0.3 }), rect({ cx: 160 }, { opacity: 0.1 + 0.2 })]);
  const doc = await open(bytes);
  assert.equal(countObjects(doc, isExtGState), 1);
  assert.match(Buffer.from(bytes).toString("latin1"), /\/ca 0\.3\b/);
});

test("잘린 그림: IDAT 가 잘린 PNG·EOI 없는 JPEG·IEND 없는 PNG → object-unwritable", async () => {
  const png = pngOf("#ff0000", 16, 16).bytes, jpg = jpegOf("#ff0000", 16, 16).bytes;
  const cases: ImagePayload[] = [
    { format: "png", bytes: png.slice(0, 50), width: 16, height: 16 },
    { format: "png", bytes: png.slice(0, png.length - 12), width: 16, height: 16 },
    { format: "jpeg", bytes: jpg.slice(0, jpg.length - 2), width: 16, height: 16 },
    { format: "jpeg", bytes: jpg.slice(0, 40), width: 16, height: 16 },
  ];
  for (const p of cases) {
    await assert.rejects(writeOne(await blank(), [image("x")], { ...noAssets, images: new Map([["x", p]]) }), code("object-unwritable"));
  }
});
