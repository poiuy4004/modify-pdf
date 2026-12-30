// 문서 하나를 자식 프로세스 하나로 돌린다(문서마다 메모리를 돌려준다). 부모는 RSS·시간을 감시한다.
// 자식 쪽: runChild(main) — argv[2] 의 JSON 을 받아 main(job) 의 결과를 마지막 줄 JSON 으로 낸다(자기 최대 RSS 포함).
import { fileURLToPath } from "node:url";
import { runWatched } from "../../../scripts/verify/proc.mjs";

export const RSS_LIMIT = 4 * 1024 ** 3; // 이 PC(24GiB) 보호용 상한

export async function inChild(script, job, { timeoutMs = 180_000, rssLimitBytes = RSS_LIMIT } = {}) {
  const r = await runWatched(process.execPath, [fileURLToPath(script), JSON.stringify(job)], { timeoutMs, rssLimitBytes });
  const last = r.stdout.trim().split("\n").pop() ?? "";
  let result;
  try { result = JSON.parse(last); } catch { result = { error: `자식 출력 없음(code ${r.code}): ${r.stderr.slice(-600)}` }; }
  return { ...result, timedOut: r.timedOut, rssExceeded: r.rssExceeded, watchedMaxRss: r.maxRss };
}

export function isChild() {
  return process.argv.length > 2 && process.argv[2].startsWith("{");
}

export function runChild(main) {
  const job = JSON.parse(process.argv[2]);
  const done = (v) => process.stdout.write(`\n${JSON.stringify({ ...v, selfMaxRss: process.resourceUsage().maxRSS * 1024 })}\n`);
  main(job).then(done, (e) => done({ error: e instanceof Error ? `${e.message}\n${e.stack?.split("\n").slice(1, 4).join("\n")}` : String(e) }));
}
