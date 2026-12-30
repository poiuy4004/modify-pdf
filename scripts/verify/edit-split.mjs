// 편집 열 검증의 (사) ZIP(스펙 6.2): 문서를 splitRanges(쪽 수, every 2)로 나눠(화면의 나누기와 같은 subsetState → buildDocument)
// zipStored 로 묶고, unzip -t 를 통과하는지, 풀어 낸 PDF 마다 쪽 수와 쪽별 글자(pdftotext)가 원본의 그 구간과 같은지, 그리고
// 다른 조각의 쪽에서만 닿는 내용(글 줄·스트림 해시·문자열)이 조각에 남지 않았는지(최종 검토 m6 — (라)와 같은 검사) 본다.
// 추출(과제 13)도 같은 subsetState → buildDocument 길이므로 함께 확인된다.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDocState } from "../../src/core/doc-state.ts";
import { subsetState } from "../../src/core/page-ops.ts";
import { splitRanges } from "../../src/core/split-plan.ts";
import { zipStored } from "../../src/core/zip-store.ts";
import { splitEntryName } from "../../src/core/download-name.ts";
import { buildDocument } from "../../src/engine/build.ts";
import { loadPdf } from "../../src/engine/load.ts";
import { openDocument } from "../../src/engine/open.ts";
import { docLevelOf } from "./doc-level.mjs";
import { pageLines } from "./edit-checks.mjs";
import { leakedLines, removedLines } from "./leak-check.mjs";
import { keptContents, objectLeaks } from "./leak-objects.mjs";
import { popplerPageCount } from "./poppler.mjs";

/** 조각(file, 원본 쪽 from~to)에 다른 조각의 내용이 남았으면 그 설명들 */
async function pieceLeaks(original, originalPages, r, file) {
  const kept = new Set(Array.from({ length: r.to - r.from + 1 }, (_, k) => r.from + k));
  const bytes = new Uint8Array(readFileSync(file));
  const piece = await loadPdf(bytes);
  const resultText = pageLines(file, null).map((lines) => lines.join("\n")).join("\f");
  const deletedLines = [...new Set(removedLines(originalPages, kept).flat())];
  const files = [{ file: "base", pdf: original, kept }];
  const lines = await leakedLines({ resultBytes: bytes, resultText, deletedLines, docLevel: await docLevelOf(bytes), keptContents: () => keptContents(files) });
  const o = objectLeaks(files, piece, piece.getPages().map((p) => p.ref));
  return [...lines.map((l) => `글 ${l}`), ...o.streams, ...o.strings, ...o.stray];
}

const flat = (pages) => pages.map((lines) => lines.map((l) => l.trim()).filter(Boolean).join("\n"));

/** path 를 2쪽씩 나눈 ZIP 을 만들고 확인한다 → { status, reason, files, zipBytes } */
export async function checkSplit({ path, name, workDir }) {
  const bytes = new Uint8Array(readFileSync(path));
  const doc = await openDocument(bytes);
  const state = createDocState({ id: "base", name, byteLength: bytes.length, pageCount: doc.pages.length });
  const ranges = splitRanges(state.order.length, { kind: "every", n: 2 });
  const entries = [];
  for (const [i, r] of ranges.entries()) {
    const part = subsetState(state, state.order.slice(r.from, r.to + 1));
    const built = await buildDocument(new Map([["base", doc]]), part);
    entries.push({ name: splitEntryName(name, i, ranges.length), bytes: built.bytes });
  }
  const zipPath = join(workDir, "split.zip");
  writeFileSync(zipPath, zipStored(entries));
  const test = spawnSync("unzip", ["-t", zipPath], { encoding: "utf8" });
  if (test.status !== 0) return { status: "FAIL", reason: `unzip -t 실패: ${(test.stdout + test.stderr).slice(-300)}`, files: entries.length };
  const outDir = join(workDir, "unzipped");
  mkdirSync(outDir, { recursive: true });
  const x = spawnSync("unzip", ["-o", "-q", zipPath, "-d", outDir], { encoding: "utf8" });
  if (x.status !== 0) return { status: "FAIL", reason: `unzip 풀기 실패: ${x.stderr.slice(-300)}`, files: entries.length };
  const originalPages = pageLines(path, null);
  const original = flat(originalPages);
  const originalPdf = await loadPdf(bytes);
  const problems = [];
  for (const [i, r] of ranges.entries()) {
    const file = join(outDir, entries[i].name);
    const want = r.to - r.from + 1;
    const got = popplerPageCount(file, null);
    if (got !== want) problems.push(`${entries[i].name}: 쪽 수 ${got}(기대 ${want})`);
    const text = flat(pageLines(file, null)).slice(0, want);
    if (JSON.stringify(text) !== JSON.stringify(original.slice(r.from, r.to + 1))) problems.push(`${entries[i].name}: 글자가 원본 ${r.from + 1}~${r.to + 1}쪽과 다름`);
    const leaks = await pieceLeaks(originalPdf, originalPages, r, file);
    if (leaks.length > 0) problems.push(`${entries[i].name}: 다른 조각의 내용 ${leaks.length}건 — ${leaks.slice(0, 2).join(" | ")}`);
  }
  return { status: problems.length ? "FAIL" : "PASS", reason: problems.slice(0, 5).join("; ") || null, files: entries.length, zipPath };
}
