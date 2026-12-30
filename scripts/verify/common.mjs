// 다시 쓰기 검증(verify-roundtrip.mjs)과 편집 열 검증(verify-edits.mjs)이 함께 쓰는 것: 대상 목록, 한도, 자식 출력 읽기, 날짜,
// PDF.js 단계의 다시 그리기(규칙은 retry.mjs).
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { comparePdfjs } from "./chrome-stage.mjs";
import { applyRetry, applySelfCheck, pagesToRetry, pagesToSelfCheck, PDFJS_RETRIES, SELF_CHECK_DRAWS } from "./retry.mjs";

export const ROOT = resolve(import.meta.dirname, "../..");
export const OUT = join(ROOT, "verification-out");
export const MANUAL = join(OUT, "manual");
export const FIXTURES = join(ROOT, "spike/fixtures/pdf");
export const SAMPLES = join(ROOT, "samples/public");
export const PLAIN = ["en-times", "ko-nanumgothic", "ko-nanummyeongjo", "ko-pretendard", "ko-chrome-nanumgothic", "ko-chrome-pretendard"];
// 암호 fixture: 열기 암호 문서는 그 암호로, 편집 제한 문서는 암호 없이 연다(엔진 시험 open.test.ts 와 같은 값)
export const ENCRYPTED = [{ name: "ko-nanumgothic-open", password: "test1234" }, { name: "ko-nanumgothic-restricted", password: null }];

/** 문서 하나를 맡는 자식 프로세스의 한도(3단계 verify:objects 와 4단계 A verify:lines 가 같이 쓴다): 크기, 시간(기본 + 쪽마다), 자식 RSS */
export const CHILD_LIMITS = Object.freeze({ maxBytes: 50 * 1024 * 1024, baseTimeoutMs: 180_000, perPageMs: 1_000, engineRss: 4 * 2 ** 30 });

/** fixture(암호 없는 것·암호 있는 것) + samples/public/*.pdf(fixturesOnly 면 빼고) */
export function listTargets(fixturesOnly) {
  const fixture = (name, group, password = null) => ({ name: `${name}.pdf`, group, path: join(FIXTURES, `${name}.pdf`), password });
  const targets = [...PLAIN.map((n) => fixture(n, "fixture")), ...ENCRYPTED.map((e) => fixture(e.name, "encrypted", e.password))];
  if (fixturesOnly || !existsSync(SAMPLES)) return targets;
  const samples = readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith(".pdf")).sort();
  return [...targets, ...samples.map((f) => ({ name: f, group: "sample", path: join(SAMPLES, f), password: null }))];
}

export const lastJsonLine = (text) => {
  const line = text.trim().split("\n").at(-1);
  try { return JSON.parse(line); } catch { return null; }
};

export const localDate = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

let jobSeq = 0;
export const nextJobId = () => `${Date.now()}-${++jobSeq}`;

/**
 * PDF.js 단계: 비교한 뒤 화소가 다른 쪽은 새 Chrome 에서 원본·결과를 다시 그려 최대 PDFJS_RETRIES 번 더 비교한다
 * (판정 규칙과 근거는 verify/retry.mjs). 다시 그리기 단계가 끝나지 못하면 그 쪽은 다른 채로 남는다(FAIL 쪽으로).
 * 그래도 다른 쪽은 자체 대조를 한 번 더 해 flaky 를 단다(retry.mjs applySelfCheck — 판정은 judge.mjs·edit-report.mjs).
 */
export async function pdfjsStageWithRetry(server, chromePath, job) {
  const first = await comparePdfjs(server, { ...job, chrome: chromePath, id: nextJobId() });
  let maxRss = first.maxRss;
  let pages = first.result?.pages;
  for (let k = 0; pages && k < PDFJS_RETRIES; k++) {
    const todo = pagesToRetry(pages);
    if (todo.length === 0) break;
    const again = await comparePdfjs(server, { ...job, chrome: chromePath, id: nextJobId(), pages: todo });
    maxRss = Math.max(maxRss, again.maxRss);
    if (!again.result?.pages) break;
    pages = applyRetry(pages, again.result.pages);
  }
  // 다 써도 다른 쪽은 자체 대조로 그리기 흔들림인지 가린다(FLAKY — retry.mjs). 단계가 끝나지 못하면 그 쪽은 다른 채로 남는다
  const suspects = pages ? pagesToSelfCheck(pages) : [];
  if (suspects.length > 0) {
    const self = await comparePdfjs(server, { ...job, chrome: chromePath, id: nextJobId(), pages: suspects, selfCheck: SELF_CHECK_DRAWS });
    maxRss = Math.max(maxRss, self.maxRss);
    if (Array.isArray(self.result?.pages)) pages = applySelfCheck(pages, self.result.pages);
  }
  return { ...first, maxRss, result: pages ? { ...first.result, pages } : first.result };
}
