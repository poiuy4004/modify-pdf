// verify:paragraphs 의 자식(5단계 D — 계획 D26): 문서 하나에서 문단 후보를 씨앗 고정으로 골라 세 가지 편집(줄 수 그대로 / 줄임 / 늘림)을 판정·저장하고,
// 저장한 문서를 엔진과 독립인 읽기로 다시 읽어 사실을 모은다(paragraph-facts.mjs). 표본은 파싱만 한다(GC18). 글은 내지 않는다(GC20).
// 독립성(개정 1 I5): ① 은 엔진이 나눈 줄(flow)이 아니라 **입력 글**과 펜이 읽은 글을 견준다. ⑤ 의 장애물은 엔진의 훑기(scanPage)가 아니라 **원본 렌더의 화소**다.
// ⑦ 은 찍은 줄 상자마다 저장본 렌더에 잉크가 있는지 본다(펜은 클립에 잘린 글도 읽으므로 ① 만으로는 잘림을 못 잡는다 — D34).
// 처음 글은 엔진에 묻지 않고 joinLines·cleanParagraphText 로 만든다. 세션(engineSession)을 거치는 판정은 linesOf(held, req, true) 가 찍힌 글자 집합을
// 끝까지 만든 뒤 답하므로 builder.finish() 가 필요 없다(D39). 후보 하나가 던져도 문서 전체를 죽이지 않는다 — errors 로 세고(종료 코드 1) 다음 후보로 간다.
// 입력: argv[2] 의 JSON { path, password, name, synthetic }. 출력: 표준 출력 마지막 줄에 JSON 한 줄.
import { readFileSync } from "node:fs";
import { cleanParagraphText, joinLines } from "../../src/core/paragraph-join.ts";
import { PARAGRAPH_MEASURE_SEED, PARAGRAPH_VERIFY_PAGES, PARAGRAPH_VERIFY_PER_DOC } from "../../src/core/paragraph-limits.ts";
import { engineSession } from "./object-session.mjs";
import { factsOf } from "./paragraph-facts.mjs";
import { pickSeeded } from "./paragraph-match.mjs";

const job = JSON.parse(process.argv[2]);
const bytes = new Uint8Array(readFileSync(job.path));
const password = job.password ?? null;
const clean = (t) => cleanParagraphText(t).text;
const code = (e) => String(e?.code ?? e?.name ?? "error").replace(/[^\w-]/g, "_").slice(0, 40);

/** 세 가지 글: 그대로 길이(가운데 낱말 하나를 뒤집기) / 줄임(뒤 절반을 버림) / 늘림(글을 두 번 이어 붙임) — 문단의 글자만 쓴다. 모두 정리한 글, 처음 글과 같거나 빈 것은 뺀다 */
function variants(text) {
  const words = text.split(" ");
  const flip = words.map((w, i) => (i === Math.floor(words.length / 2) ? [...w].reverse().join("") : w)).join(" ");
  return [["same", flip], ["shrink", words.slice(0, Math.max(1, Math.ceil(words.length / 2))).join(" ")], ["grow", `${text} ${text}`]]
    .map(([kind, t]) => [kind, clean(t)]).filter(([, t]) => t !== text && t !== "");
}

/** 앞 PARAGRAPH_VERIFY_PAGES 쪽의 문단 후보(엔진 후보 요청 — 앱과 같은 길). 후보 = { index, chain, own(원본 줄 정보) } */
async function candidatesOf(s, pageCount) {
  const out = [];
  for (let index = 0; index < pageCount; index++) {
    const info = await s.lineInfo("a", index);
    const by = new Map(info.lines.map((l) => [l.line, l]));
    const seen = new Set();
    for (const l of info.lines) {
      if (seen.has(l.line)) continue;
      const c = await s.paragraphCandidate("a", index, l.line);
      for (const n of c.chain) seen.add(n);
      if (c.refusal === null && c.chain.length >= 2) out.push({ index, chain: c.chain, own: c.chain.map((n) => by.get(n)) });
    }
  }
  return out;
}

/** 후보 하나의 세 편집: 판정 → 받아지면 저장해 사실 모으기. out 에 셈을 더한다 */
async function tryCandidate(s, ctx, c, out) {
  const base = { lines: c.chain, prints: c.own.map((l) => l.print) };
  const text0 = clean(joinLines(c.own.map((l) => l.text)));
  for (const [kind, text] of variants(text0)) {
    out.tried++;
    try {
      const t0 = performance.now();
      const j = await s.paragraphJudge("a", c.index, { ...base, text }, [], []);
      out.judgeMs.push(performance.now() - t0);
      if (!j.ok) { const key = j.lineReason === undefined ? j.reason : `${j.reason}:${j.lineReason}`; out.refused[key] = (out.refused[key] ?? 0) + 1; continue; }
      if (j.unchanged) { out.unchanged++; continue; }
      if ((j.verdict.added ?? 0) > 0) { out.needsFont++; continue; } // 새 글자(글꼴 선택이 필요) — 문단의 글자만 쓰므로 나오지 않아야 한다. 따로 센다
      out.edits.push({ kind, page: c.index, ...(await factsOf(ctx, c, base, text, j)) });
    } catch (e) {
      out.errors++;
      out.errorAt.push({ page: c.index, line: c.chain[0], kind, code: code(e) });
    }
  }
}

async function main() {
  const s = engineSession();
  let opened;
  try {
    opened = await s.open("a", bytes, password ?? undefined);
  } catch (e) {
    console.log(JSON.stringify({ skip: `열지 못함(${code(e)})` }));
    return;
  }
  const pageCount = opened.pages.length;
  const candidates = await candidatesOf(s, Math.min(pageCount, PARAGRAPH_VERIFY_PAGES));
  const out = { candidates: candidates.length, picked: 0, tried: 0, unchanged: 0, needsFont: 0, refused: {}, errors: 0, errorAt: [], judgeMs: [], edits: [] };
  const ctx = { s, bytes, password, name: job.name, pageCount };
  const picked = pickSeeded(candidates, PARAGRAPH_VERIFY_PER_DOC, PARAGRAPH_MEASURE_SEED);
  out.picked = picked.length;
  for (const c of picked) await tryCandidate(s, ctx, c, out);
  await s.close();
  console.log(JSON.stringify({ ...out, selfRss: process.resourceUsage().maxRSS * 1024 }));
}

main().catch((e) => { console.log(JSON.stringify({ error: code(e) })); process.exitCode = 1; });
