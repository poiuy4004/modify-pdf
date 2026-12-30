// 문단 후보 선행 측정의 자식(5단계 D 과제 2 — 스펙 8.3·8.4): 문서 하나를 열어(파싱만 — GC18) 쪽마다 문단 후보·양쪽 맞춤·지우기 계획 거절을 센다.
// 마지막 줄에 JSON 한 줄. 후보 = 편집 가능한 줄마다 chainAt 을 돌려 줄 번호 묶음이 같은 것을 하나로 친 것(두 줄 이상).
// 후보의 줄 글은 부모가 pdftotext 와 견주는 데만 쓰고 보고서에는 싣지 않는다(GC20).
import { readFileSync } from "node:fs";
import { hangulMajority } from "./paragraph-match.mjs";

const job = JSON.parse(process.argv[2]);
const { openDocument } = await import("../../src/engine/open.ts");
const { LineShelf } = await import("../../src/engine/line-shelf.ts");
const { nodeCMapLoader } = await import("./object-session.mjs");
const { chainAt } = await import("../../src/engine/paragraph-chain.ts");
const { geomOf, shapeOf } = await import("../../src/engine/paragraph-shape.ts");
const { planLineEdit } = await import("../../src/engine/line-plan.ts");
const { relayoutLine } = await import("../../src/engine/line-apply.ts");
const { PARAGRAPH_JUSTIFY_TOL_PT } = await import("../../src/core/paragraph-limits.ts");
const out = (r) => process.stdout.write(`${JSON.stringify(r)}\n`);

/**
 * 조정자 판정 1: 양쪽 맞춤으로 막힌 까닭의 갈래. by = "tctw"(줄마다 Tc·Tw 가 다름) | "ends"(오른쪽 끝이 모임 — looksJustified),
 * edge = 마지막 줄을 뺀 줄 가운데 가장 먼 오른쪽 끝에서 PARAGRAPH_JUSTIFY_TOL_PT 안에 든 줄 수, inner = 마지막 줄을 뺀 줄 수, tc·tw = 첫 줄 첫 글자의 값
 */
function justifiedDetail(m, chain) {
  const geoms = chain.map((n) => geomOf(m, m.lines[n]));
  const { tc, tw } = geoms[0].head.state;
  const by = geoms.some((g) => g.head.state.tc !== tc || g.head.state.tw !== tw) ? "tctw" : "ends";
  const inner = geoms.slice(0, -1).map((g) => g.end), max = Math.max(...inner);
  return { by, tc, tw, edge: inner.filter((e) => max - e <= PARAGRAPH_JUSTIFY_TOL_PT).length, inner: inner.length };
}

let doc;
try {
  doc = await openDocument(new Uint8Array(readFileSync(job.path)), undefined);
} catch (e) {
  out({ skip: `열지 못함(${e instanceof Error ? e.message : e})` });
  process.exit(0);
}
const lines = await new LineShelf(nodeCMapLoader).of("measure", doc);
await lines.builder.finish(); // 함정(개정 1 I6): 찍힌 글자 집합을 끝까지 만들지 않으면 모든 글자가 glyph-missing 이 된다(line-requests.ts 의 finishSet 이 하는 일)
const total = { pages: 0, unreadablePages: 0, editable: 0, eraseRefused: 0, eraseWhy: {}, candidates: 0, justified: 0, multiLines: 0, overlapping: 0, distinctLines: 0 };
const candidates = [];
for (let i = 0; i < doc.pages.length; i++) {
  const m = (await lines.page(i)).model;
  total.pages++;
  if (m === null) { total.unreadablePages++; continue; }
  const seen = new Set(), pageFrom = candidates.length;
  for (const l of m.lines) {
    if (l.block !== null) continue;
    total.editable++;
    const erase = planLineEdit(m, { line: l.n, print: l.print, text: "" }, relayoutLine);
    if (!erase.ok) { total.eraseRefused++; total.eraseWhy[erase.reason] = (total.eraseWhy[erase.reason] ?? 0) + 1; }
    const chain = chainAt(m, l.n);
    if (chain.length < 2 || seen.has(chain.join(","))) continue;
    seen.add(chain.join(","));
    const shape = shapeOf(m, chain);
    total.candidates++;
    total.multiLines += chain.length;
    const justified = !shape.ok && shape.reason === "justified";
    if (justified) total.justified++;
    const texts = chain.map((n) => m.lines[n].text), boxes = chain.map((n) => m.lines[n].box);
    candidates.push({
      page: i, lines: chain, texts, hangul: hangulMajority(texts), justify: justified ? justifiedDetail(m, chain) : null,
      box: [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))],
      refusal: shape.ok ? null : shape.reason,
    });
  }
  // 검토 M6: 시작 줄이 달라 [0,1]·[1,2] 처럼 줄을 나눈 후보도 따로 센다 — 다른 후보와 줄을 나눈 후보 수와, 후보에 든 서로 다른 줄 수
  const uses = new Map();
  for (const c of candidates.slice(pageFrom)) for (const n of c.lines) uses.set(n, (uses.get(n) ?? 0) + 1);
  total.distinctLines += uses.size;
  total.overlapping += candidates.slice(pageFrom).filter((c) => c.lines.some((n) => uses.get(n) > 1)).length;
}
out({ total, candidates });
