// 그림 이름 둘째 걸음 묶기(5단계 B2 정책 개정 — 성능): dropGoneImages 가 지운 그림마다 문서를 훑던 것을 한 번 훑기로 묶어도
// 결과(뺀 이름 수·남은 /XObject 사전)가 그림마다 따로 훑던 옛 걸음과 같아야 한다. 옛 걸음은 이 시험 안에 참조로 둔다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFRef, PDFStream, type PDFContext, type PDFDocument } from "@cantoo/pdf-lib";
import { ResourceWalk } from "./build-resource-walk.ts";
import { replacePruned } from "./build-resources.ts";
import type { WatchSpec } from "./build-name-use.ts";
import { dropGoneImages, uniqueGone } from "./image-edit-cleanup.ts";
import { drawnElsewhereSet, isDrawnElsewhere } from "./image-draw-uses.ts";
import type { GoneImage } from "./image-edit-write.ts";
import { buildSynthetic, type SyntheticSpec } from "./test-support/synthetic-pdf.ts";

const IMG = { kind: "image" } as const;

/** 옛 걸음(묶기 전 dropGoneImages 그대로): 지운 그림마다 isDrawnElsewhere 로 문서를 훑고, 남은 그리기가 없는 것의 이름을 한 번의 자원 걷기로 뺀다 */
function dropGoneOld(ctx: PDFContext, leaves: readonly PDFDict[], gone: readonly GoneImage[]): number {
  const pages = leaves.map((leaf) => ({ leaf, skip: new Set<number>() }));
  const values = new Set<PDFRef>();
  for (const g of uniqueGone(gone)) if (g.ref !== null && !isDrawnElsewhere(ctx, g.stream, pages)) values.add(g.ref);
  if (values.size === 0) return 0;
  const spec: WatchSpec = { subdicts: new Set(), values };
  const walk = new ResourceWalk(ctx, spec);
  for (const leaf of leaves) walk.page(leaf);
  return replacePruned(ctx, walk.names.usage, spec, new Set());
}

/** Type3 글꼴(글리프 a 가 그림 이름 name 을 그림, 자기 자원 없음 — 부른 자리의 자원)을 쪽 i 의 자원 /Font /T3 로 */
function addType3(doc: PDFDocument, i: number, name: string): void {
  const ctx = doc.context;
  const proc = ctx.register(ctx.stream(`0 0 d0 /${name} Do`));
  const font = ctx.register(ctx.obj({
    Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1, 1], FontMatrix: [1, 0, 0, 1, 0, 0],
    CharProcs: { a: proc }, Encoding: { Type: "Encoding", Differences: [97, "a"] }, FirstChar: 97, LastChar: 97, Widths: [1],
  }));
  doc.getPage(i).node.Resources()!.set(PDFName.of("Font"), ctx.obj({ T3: font }));
}

/** 쪽 i 에 주석 하나: 모양 스트림이 자기 자원으로 그림 이름 name 을 그린다 */
function addAnnotAp(doc: PDFDocument, i: number, name: string, image: PDFRef): void {
  const ctx = doc.context;
  const ap = ctx.register(ctx.stream(`/${name} Do`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10], Resources: { XObject: { [name]: image } } }));
  const annot = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Square", Rect: [0, 0, 10, 10], AP: { N: ap } }));
  doc.getPage(i).node.set(PDFName.of("Annots"), ctx.obj([annot]));
}

/** 결과 비교용: 정보 사전을 뺀 모든 간접 객체의 글(스트림은 사전만) */
function snapshot(doc: PDFDocument): string[] {
  const out: string[] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    const text = obj instanceof PDFStream ? obj.dict.toString() : obj.toString();
    if (text.includes("/CreationDate") || text.includes("/ModDate")) continue;
    out.push(`${ref.toString()} ${text}`);
  }
  return out.sort();
}

interface Scenario {
  readonly name: string;
  readonly spec: SyntheticSpec;
  readonly gone: readonly string[];
  readonly tweak?: (doc: PDFDocument, refOf: (n: string) => PDFRef) => void;
  /** ref 없는 지운 그림(직접 스트림)도 섞는다 */
  readonly withNullRef?: boolean;
}

const SHARED_USES = ["Im0", "Im1", "Im2", "Im3", "Im4", "Fm0"];
const SCENARIOS: readonly Scenario[] = [
  {
    // Im0: 어디서도 안 그림 → 뺀다. Im1: 셋째 쪽이 그림 → 남김. Im2: 폼 안에서만. Im3: Type3 글리프에서만. Im4: 주석 모양에서만(isDrawnElsewhere 는 보지 않음)
    name: "공유 자원 + 폼 + Type3 + 주석 모양 + 겹친 지운 목록",
    spec: {
      pages: [
        { content: "BT /T3 10 Tf (a) Tj ET", uses: SHARED_USES },
        { content: "/Fm0 Do", uses: SHARED_USES },
        { content: "/Im1 Do", uses: SHARED_USES },
      ],
      xobjects: { Im0: IMG, Im1: IMG, Im2: IMG, Im3: IMG, Im4: IMG, Fm0: { kind: "form", content: "/Im2 Do", uses: ["Im2"] } },
      sharedResources: true,
    },
    gone: ["Im0", "Im1", "Im2", "Im3", "Im4", "Im0", "Im1"],
    tweak: (doc, refOf) => {
      addType3(doc, 0, "Im3");
      addAnnotAp(doc, 1, "Im4", refOf("Im4"));
    },
    withNullRef: true,
  },
  {
    name: "쪽마다 자원 + 폼 안 폼(자기 자원 없음) + 아무도 안 그리는 둘",
    spec: {
      pages: [
        { content: "/Fm0 Do", uses: ["Fm0", "Im0", "Im1"] },
        { content: "q Q", uses: ["Im1", "Im2"] },
      ],
      xobjects: {
        Im0: IMG, Im1: IMG, Im2: IMG,
        Fm0: { kind: "form", content: "/Fm1 Do", uses: ["Fm1", "Im0"] }, Fm1: { kind: "form", content: "/Im0 Do", noResources: true },
      },
    },
    gone: ["Im0", "Im1", "Im2"],
  },
  {
    name: "읽지 못한 쪽이 있으면 모두 남았다고 본다(아무 이름도 빼지 않음)",
    spec: {
      pages: [{ content: "q Q", uses: ["Im0", "Im1"] }, { content: "(unclosed", uses: ["Im0", "Im1"] }],
      xobjects: { Im0: IMG, Im1: IMG },
      sharedResources: true,
    },
    gone: ["Im0", "Im1"],
  },
  {
    name: "모두 다른 곳에서 그림(일찍 멈춤 — 어느 것도 빼지 않음)",
    spec: { pages: [{ content: "/Im0 Do /Im1 Do", uses: ["Im0", "Im1"] }], xobjects: { Im0: IMG, Im1: IMG } },
    gone: ["Im1", "Im0"],
  },
];

async function run(s: Scenario, drop: typeof dropGoneOld) {
  const doc = await buildSynthetic(s.spec);
  const ctx = doc.context;
  const refOf = (n: string): PDFRef => {
    for (let i = 0; i < doc.getPageCount(); i++) {
      const xo = doc.getPage(i).node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict);
      const v = xo?.get(PDFName.of(n));
      if (v instanceof PDFRef) return v;
    }
    throw new Error(`이름 ${n} 을 찾지 못함`);
  };
  s.tweak?.(doc, refOf);
  const gone: GoneImage[] = s.gone.map((n) => ({ ref: refOf(n), stream: ctx.lookup(refOf(n), PDFStream) }));
  if (s.withNullRef) gone.push({ ref: null, stream: ctx.lookup(refOf(s.gone[0]!), PDFStream) });
  const leaves = doc.getPages().map((p) => p.node);
  const removed = drop(ctx, leaves, gone);
  return { removed, snap: snapshot(doc) };
}

test("묶은 dropGoneImages 는 그림마다 훑던 옛 걸음과 뺀 이름 수·결과 객체가 같다", async () => {
  for (const s of SCENARIOS) {
    const old = await run(s, dropGoneOld);
    const now = await run(s, dropGoneImages);
    assert.equal(now.removed, old.removed, `${s.name}: 뺀 이름 수`);
    assert.deepEqual(now.snap, old.snap, s.name);
  }
});

test("시나리오가 실제로 갈린다: 첫 시나리오는 이름을 빼고, 읽지 못한 쪽이 있으면 하나도 빼지 않는다", async () => {
  assert.ok((await run(SCENARIOS[0]!, dropGoneImages)).removed > 0);
  assert.equal((await run(SCENARIOS[2]!, dropGoneImages)).removed, 0);
});

test("drawnElsewhereSet: 여러 그림을 한 번에 훑은 결과가 그림마다 isDrawnElsewhere 와 같다", async () => {
  for (const s of SCENARIOS) {
    const doc = await buildSynthetic(s.spec);
    const ctx = doc.context;
    const streams = new Map<string, PDFStream>();
    for (let i = 0; i < doc.getPageCount(); i++) {
      const xo = doc.getPage(i).node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict);
      for (const n of s.gone) {
        const v = xo?.get(PDFName.of(n));
        if (v instanceof PDFRef) streams.set(n, ctx.lookup(v, PDFStream));
      }
    }
    if (s.tweak) s.tweak(doc, (n) => {
      for (let i = 0; i < doc.getPageCount(); i++) {
        const v = doc.getPage(i).node.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict)?.get(PDFName.of(n));
        if (v instanceof PDFRef) return v;
      }
      throw new Error(n);
    });
    const pages = doc.getPages().map((p) => ({ leaf: p.node, skip: new Set<number>() }));
    const all = drawnElsewhereSet(ctx, new Set(streams.values()), pages);
    for (const [n, st] of streams) assert.equal(all.has(st), isDrawnElsewhere(ctx, st, pages), `${s.name}: ${n}`);
  }
});
