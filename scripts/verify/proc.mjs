// 자식 프로세스(와 그 자손)의 RSS 를 주기적으로 재고, 상한이나 시간 제한을 넘으면 끈다.
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const SAMPLE_MS = 250;

/** rootPid 와 그 자손의 RSS 합(바이트). ps 의 rss 는 KiB 단위다(macOS·Linux). */
export async function treeRss(rootPid) {
  const { stdout } = await execFileAsync("ps", ["-A", "-o", "pid=,ppid=,rss="]);
  const rows = stdout.split("\n").map((l) => l.trim().split(/\s+/).map(Number)).filter((r) => r.length === 3 && !r.some(Number.isNaN));
  const keep = new Set([rootPid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, ppid] of rows) if (!keep.has(pid) && keep.has(ppid)) { keep.add(pid); grew = true; }
  }
  return rows.filter(([pid]) => keep.has(pid)).reduce((sum, [, , rss]) => sum + rss * 1024, 0);
}

/**
 * 감시를 시작한다. 상한을 넘으면 onExceed 를 한 번 부른다. stop() 은 최대 RSS 를 돌려준다.
 * 표본 사이(250ms)에 잠깐 넘는 값은 놓칠 수 있다 — 상한은 이 PC 를 지키는 안전망이지 정밀 측정이 아니다.
 */
export function watchRss(rootPid, limitBytes, onExceed) {
  let max = 0;
  let stopped = false;
  let fired = false;
  const loop = (async () => {
    while (!stopped) {
      try {
        const rss = await treeRss(rootPid);
        if (rss > max) max = rss;
        if (rss > limitBytes && !fired) { fired = true; onExceed(rss); }
      } catch { /* ps 실패는 다음 표본에서 다시 */ }
      await new Promise((r) => setTimeout(r, SAMPLE_MS));
    }
  })();
  return { stop: async () => { stopped = true; await loop; return max; } };
}

/** node 자식을 띄워 끝날 때까지 기다린다. 결과: { code, stdout, stderr, timedOut, rssExceeded, maxRss } */
export function runWatched(command, args, { timeoutMs, rssLimitBytes }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "", timedOut = false, rssExceeded = false;
    child.stdout.on("data", (c) => { stdout += c; });
    child.stderr.on("data", (c) => { stderr += c; });
    const watch = watchRss(child.pid, rssLimitBytes, () => { rssExceeded = true; child.kill("SIGKILL"); });
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, timeoutMs);
    child.on("close", async (code) => {
      clearTimeout(timer);
      const maxRss = await watch.stop();
      resolve({ code, stdout, stderr, timedOut, rssExceeded, maxRss });
    });
  });
}
