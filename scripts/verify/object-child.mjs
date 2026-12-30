// 3단계 검증(과제 19)에서 문서 하나를 맡는 자식 프로세스(문서마다 새로 띄워 끝날 때 메모리를 모두 돌려준다 — 2단계 edit-child.mjs 와 같다).
// 입력: argv[2] 의 JSON { path, password, name, workDir }. 출력: 표준 출력 마지막 줄에 JSON 한 줄.
// 준비(개체 묶음·표지 넣고 지우기·저장)는 object-run.mjs, 검사 1~5 는 object-criteria*.mjs, 글 편집을 더한 상태(4단계 A 기준 10)는 object-lines.mjs.
import { checkOriginal, checkScreen, checkViewers } from "./object-criteria.mjs";
import { checkEncryptedNotes, checkLeftovers, checkStage2 } from "./object-criteria2.mjs";
import { checkLines } from "./object-lines.mjs";
import { message, prepareDoc } from "./object-run.mjs";

const job = JSON.parse(process.argv[2]);
const out = (result) => process.stdout.write(`${JSON.stringify({ ...result, selfRss: process.resourceUsage().maxRSS * 1024 })}\n`);

async function main() {
  const prepared = await prepareDoc(job);
  if (prepared.skip) return out(prepared);
  const { ctx, base, placed, saved } = prepared;
  const criteria = {};
  const run = async (key, fn) => { try { criteria[key] = await fn(); } catch (e) { criteria[key] = { status: "FAIL", reason: `검사 오류: ${message(e)}` }; } };
  await run("screen", () => checkScreen(ctx));
  await run("original", () => checkOriginal(ctx));
  await run("viewers", () => checkViewers(ctx));
  await run("leftovers", () => checkLeftovers(ctx));
  await run("stage2", () => checkStage2(ctx, ctx.popplerText));
  if (ctx.password) await run("encrypted", () => checkEncryptedNotes(ctx));
  await run("lines", () => checkLines(ctx, base, ctx.popplerText));
  await run("linesGlyph", () => checkLines(ctx, base, ctx.popplerText, "glyph")); // 4단계 C 과제 14 기준 10
  out({ pageCount: base.order.length, pages: placed.pages.map((p) => ({ page: p.index + 1, k: p.k, rotation: p.g.rotation, objects: p.items.length })), refused: placed.refused, notices: saved.notices, criteria });
}

main().catch((e) => out({ fail: `검증 자식 프로세스 오류: ${e instanceof Error ? e.stack : e}` }));
