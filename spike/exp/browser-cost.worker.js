// 1A-2 Task 8 — 측정용 Web Worker(일반 워커, classic). 번들러 없이 설치본 배포 파일을 importScripts 로 불러온다.
// 측정 동작은 spike/lib/browser-cost-ops.js(Node 와 같은 코드)에 있고, 여기는 메시지를 받아 부르고 시간·메모리를 돌려준다.
/* global PDFLib, fontkit, BrowserCostOps */
importScripts(
  '/node_modules/@cantoo/pdf-lib/dist/pdf-lib.js',
  '/node_modules/@cantoo/fontkit/dist/fontkit.umd.js',
  '/spike/lib/browser-cost-ops.js',
);

const inputs = new Map(); // 이름 → Uint8Array(서버에서 받은 문서·폰트)
const outputs = new Map(); // keepAs → { saved, pageBytes }(마지막 반복의 결과)
let held = null; // 메모리 측정용으로 붙잡아 두는 것
let prepared = null; // 보낼 준비를 마친 바이트(복사는 시간 재기 전에 끝낸다)

// performance.memory 는 Chrome 전용·거친 값. 워커에 없으면 null.
const heap = () => (self.performance && performance.memory ? performance.memory.usedJSHeapSize : null);

async function runGroup(g) {
  const a = g.args;
  if (g.op === 'fontOpen') return BrowserCostOps.fontOpen(fontkit, inputs.get(a.font));
  if (g.op === 'allGlyphPaths') return BrowserCostOps.allGlyphPaths(fontkit, inputs.get(a.font));
  if (g.op === 'editCycle') {
    const r = await BrowserCostOps.editCycle(PDFLib, fontkit, { ...a, docBytes: inputs.get(a.doc), fontBytes: a.font ? inputs.get(a.font) : null });
    if (g.keepAs) outputs.set(g.keepAs, { saved: r.saved, pageBytes: r.pageBytes });
    return { ms: r.ms, info: r.info };
  }
  if (g.op === 'realCycle') {
    // (수정 1차) 실제 문서: 열기·쪽 PDF·저장. 결과 문서 객체는 붙잡지 않는다(메모리 측정은 hold 로 따로).
    const r = await BrowserCostOps.realCycle(PDFLib, { docBytes: inputs.get(a.doc), fast: a.fast });
    if (g.keepAs) outputs.set(g.keepAs, { saved: r.saved, pageBytes: r.pageBytes });
    return { ms: r.ms, info: r.info };
  }
  throw new Error('모르는 동작 ' + g.op);
}

const handlers = {
  async loadInput({ name, url }) {
    const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
    inputs.set(name, buf);
    return { bytes: buf.length };
  },
  async run({ group }) {
    const h0 = heap();
    const r = await runGroup(group);
    return { ...r, heapBefore: h0, heapAfter: heap() };
  },
  // 보낼 바이트를 미리 복사해 둔다(전달 측정에서 복사 시간을 빼려고).
  prepare({ key, field }) {
    const src = outputs.get(key)[field];
    prepared = src.slice();
    return { bytes: prepared.length };
  },
  // 붙잡아 두기: 문서를 열어 고친 상태로 쥐고 있거나, 폰트를 열어 두거나, 양성 대조로 메모리를 잡는다.
  async hold({ kind, args }) {
    if (kind === 'alloc') { const b = new Uint8Array(args.mib * 1048576); b.fill(1); held = b; return { bytes: b.length }; }
    if (kind === 'font') { held = fontkit.create(inputs.get(args.font)); return { numGlyphs: held.numGlyphs }; }
    // (수정 1차) 실제 문서를 열기만 해서 붙잡는다(엔진이 파싱한 문서를 들고 있는 상태).
    if (kind === 'parsed') { const doc = await PDFLib.PDFDocument.load(inputs.get(args.doc), { ignoreEncryption: true }); held = { doc }; return { pages: doc.getPageCount() }; }
    const doc = await PDFLib.PDFDocument.load(inputs.get(args.doc));
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(inputs.get(args.font), { subset: true });
    const page = doc.getPage(args.pageIndex);
    page.drawText(BrowserCostOps.hangulText(2), { x: 40, y: page.getHeight() - 60, size: 10, font });
    await doc.flush();
    held = { doc, font };
    return { pages: doc.getPageCount() };
  },
  release() { held = null; return {}; },
  heap() { return { heap: heap(), hasPerformanceMemory: !!(self.performance && performance.memory) }; },
};

self.onmessage = async (e) => {
  const { id, op, args } = e.data;
  try {
    if (op === 'send') {
      // 전달 측정: 미리 복사한 바이트를 그대로 보낸다. transfer 면 소유권을 넘기고(복사 없음), clone 이면 구조화 복제.
      const b = prepared; prepared = null;
      self.postMessage({ id, ok: true, bytes: b }, args.mode === 'transfer' ? [b.buffer] : []);
      return;
    }
    const result = await handlers[op](args ?? {});
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String((err && err.stack) || err) });
  }
};
self.postMessage({ ready: true });
