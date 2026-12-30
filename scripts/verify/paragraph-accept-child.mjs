// scripts/verify/paragraph-accept-child.mjs
// 문서 하나의 문단 후보마다 고친 글 둘(늘림·줄임)을 저장과 같은 함수(computeLines — GC19)로 판정해 받아짐·거절 까닭을 센다(5단계 D 과제 9 — 계획 D39).
// 파싱만(GC18). 마지막 줄에 JSON 한 줄. 글은 싣지 않는다(GC20) — 쪽·줄 번호·까닭만.
// 분모 둘(조정자 판정 7): 후보 수와 서로 다른 줄 수 — 여러 줄에서 찾은 사슬이 줄을 함께 쓰므로 후보 수만으로는 같은 줄을 여러 번 센다.
import { readFileSync } from "node:fs";

const job = JSON.parse(process.argv[2]);
const { openDocument } = await import("../../src/engine/open.ts");
const { LineShelf } = await import("../../src/engine/line-shelf.ts");
const { nodeCMapLoader } = await import("./object-session.mjs");
const { chainAt } = await import("../../src/engine/paragraph-chain.ts");
const { shapeOf } = await import("../../src/engine/paragraph-shape.ts");
const { computeLines } = await import("../../src/engine/line-requests.ts");
const { cleanParagraphText, joinLines } = await import("../../src/core/paragraph-join.ts");
const out = (r) => process.stdout.write(`${JSON.stringify(r)}\n`);

let doc;
try {
  doc = await openDocument(new Uint8Array(readFileSync(job.path)), undefined);
} catch (e) {
  out({ skip: `열지 못함(${e instanceof Error ? e.message : e})` });
  process.exit(0);
}
const lines = await new LineShelf(nodeCMapLoader).of("accept", doc);
await lines.builder.finish(); // 함정: 이 줄이 없으면 찍힌 글자 집합이 비어 모든 글자가 glyph-missing 이 된다(line-requests.ts 의 finishSet 과 같은 일)
/** 고친 글 둘: 첫 낱말을 한 번 더(늘림 — 줄이 밀린다) / 마지막 낱말을 뺀다(줄임). 낱말이 하나뿐이면 null */
const variants = (text) => {
  const words = text.split(" ");
  return words.length < 2 ? null : { longer: [words[0], ...words].join(" "), shorter: words.slice(0, -1).join(" ") };
};
const tally = () => ({ tried: 0, accepted: 0, grown: 0, overlap: 0, unchanged: 0, why: {}, errors: 0, unpaintableUnknownPaint: 0, lines: new Set(), acceptedLines: new Set() });
const total = { candidates: 0, candidateLines: new Set(), shapeRefused: {}, shapeRefusedLines: new Set(), longer: tally(), shorter: tally() };
const verifyAt = [], errorAt = [];
const pageLimit = Math.min(doc.pages.length, job.pages);
for (let i = 0; i < pageLimit; i++) {
  const m = (await lines.page(i)).model;
  if (m === null) continue;
  const seen = new Set();
  for (const l of m.lines) {
    if (l.block !== null) continue;
    const chain = chainAt(m, l.n);
    if (chain.length < 2 || seen.has(chain.join(","))) continue;
    seen.add(chain.join(","));
    total.candidates++;
    const keys = chain.map((n) => `${i}:${n}`);
    for (const k of keys) total.candidateLines.add(k);
    const shape = shapeOf(m, chain);
    if (!shape.ok) {
      total.shapeRefused[shape.reason] = (total.shapeRefused[shape.reason] ?? 0) + 1;
      for (const k of keys) total.shapeRefusedLines.add(k);
      continue;
    }
    const v = variants(cleanParagraphText(joinLines(chain.map((n) => m.lines[n].text))).text);
    if (v === null) continue;
    for (const kind of ["longer", "shorter"]) {
      const t = total[kind];
      t.tried++;
      for (const k of keys) t.lines.add(k);
      try { // 후보 하나의 오류가 문서 전체를 죽이지 않는다
        const r = await computeLines(lines, i, [], undefined, [{ lines: chain, prints: chain.map((n) => m.lines[n].print), text: v[kind] }]);
        const o = r.paragraphs[0];
        if (o.ok && o.unchanged) t.unchanged++;
        else if (o.ok) {
          t.accepted++;
          for (const k of keys) t.acceptedLines.add(k);
          if (o.verdict.grown > 0) t.grown++;
          if (o.verdict.overlap) t.overlap++;
        } else {
          const key = o.lineReason === undefined ? o.reason : `${o.reason}:${o.lineReason}`;
          t.why[key] = (t.why[key] ?? 0) + 1;
          // 과제 6 판정 N1: 본뜰 글자(마지막 줄 첫 글자)의 칠 상태를 모르면(읽지 못한 gs) unpaintable — 그 몫을 따로 센다
          if (o.reason === "unpaintable" && shape.shape.base.paint.unknown) t.unpaintableUnknownPaint++;
          if ((key === "verify" || key === "erase-refused:verify") && verifyAt.length < 50) verifyAt.push({ page: i, line: o.line ?? null, kind, key });
        }
      } catch (e) {
        t.errors++;
        if (errorAt.length < 10) errorAt.push({ page: i, kind, error: e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 160) : "?" });
      }
    }
  }
}
/** 집합은 크기로(JSON) */
const sized = (t) => ({ ...t, lines: t.lines.size, acceptedLines: t.acceptedLines.size });
out({
  total: { ...total, candidateLines: total.candidateLines.size, shapeRefusedLines: total.shapeRefusedLines.size, longer: sized(total.longer), shorter: sized(total.shorter) },
  pages: pageLimit, verifyAt, errorAt,
});
