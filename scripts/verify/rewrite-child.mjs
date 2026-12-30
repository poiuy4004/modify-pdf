// 문서 하나를 맡는 자식 프로세스(문서마다 새로 띄워 끝날 때 메모리를 모두 돌려준다).
// 입력: argv[2] 의 JSON { mode: "rewrite"|"pair", a, b?, password, maxPages, workDir }
//   rewrite: a 를 엔진의 openDocument → buildDocument(forceRewrite) 로 다시 써서 workDir/rewritten.pdf 로 둔다.
//            화면이 그리는 정규화본(normalizeDocument, 과제 2b)도 같은 시각(now)으로 만든다. 정규화본은 저장과 같은 다시 짜기를
//            지나므로(과제 6 검토 I1·I2) 열기 암호가 없는 문서는 다시 쓴 결과와 바이트까지 같아야 한다 — 다르면 fail.
//            열기 암호 문서는 저장만 암호를 다시 걸어 바이트가 다르므로, 정규화본을 원본과 poppler 화소로 따로 비교한다.
//   pair:    a 와 b 를 그대로 비교한다(양성·음성 대조).
// 그다음 두 파일의 앞 maxPages 쪽을 poppler 로 그려 화소를 비교한다.
// 출력: 표준 출력 마지막 줄에 JSON 한 줄.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDocState } from "../../src/core/doc-state.ts";
import { buildDocument } from "../../src/engine/build.ts";
import { isEngineError } from "../../src/engine/errors.ts";
import { openDocument } from "../../src/engine/open.ts";
import { normalizeDocument } from "../../src/engine/rewrite.ts";
import { diffPixels, inkPixels } from "./raster.mjs";
import { popplerPageCount, popplerRender } from "./poppler.mjs";

const job = JSON.parse(process.argv[2]);
// selfRss: 이 프로세스의 최대 RSS(process.resourceUsage().maxRSS 는 KiB). 부모의 250ms 표본이 짧은 자식을 놓치므로 함께 싣는다.
const out = (result) => process.stdout.write(`${JSON.stringify({ ...result, selfRss: process.resourceUsage().maxRSS * 1024 })}\n`);
const message = (e) => (e instanceof Error ? e.message : String(e));

/** 엔진의 전체 다시 쓰기. 열지 못하면 skip, 연 뒤 다시 쓰기가 실패하면 fail. */
async function rewrite(path, password) {
  const bytes = new Uint8Array(readFileSync(path));
  let doc;
  try {
    doc = await openDocument(bytes, password ?? undefined);
  } catch (e) {
    return { skip: isEngineError(e) ? `엔진이 열지 못함(${e.code})` : `엔진이 열지 못함(${message(e)})` };
  }
  const now = new Date();
  const state = createDocState({ id: "verify", name: "verify.pdf", byteLength: bytes.length, pageCount: doc.pages.length });
  let result;
  try {
    result = await buildDocument(new Map([["verify", doc]]), state, { forceRewrite: true, now });
  } catch (e) {
    return { fail: `다시 쓰기 실패: ${message(e)}` };
  }
  const target = join(job.workDir, "rewritten.pdf");
  writeFileSync(target, result.bytes);
  let normalized;
  try {
    normalized = await normalizeDocument(doc, { now });
  } catch (e) {
    return { fail: `정규화본 만들기 실패: ${message(e)}` };
  }
  if (doc.openPassword === null) {
    if (!sameBytes(normalized, result.bytes)) return { fail: "정규화본이 같은 시각의 다시 쓰기 결과와 바이트가 다름" };
    return { path: target, notices: result.notices, enginePages: doc.pages.length, normalized: "same-bytes" };
  }
  const normalizedPath = join(job.workDir, "normalized.pdf");
  writeFileSync(normalizedPath, normalized);
  return { path: target, notices: result.notices, enginePages: doc.pages.length, normalized: "compared", normalizedPath };
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** 정규화본(암호 없음)을 원본과 poppler 로 비교한다. 다른 쪽 번호들(그리기 오류 포함) */
function normalizedDiffers(a, normalizedPath, pageCount, password) {
  const bad = [];
  for (let p = 1; p <= Math.min(pageCount, job.maxPages); p++) {
    try {
      const ia = popplerRender(a, p, join(job.workDir, "na"), password);
      const ib = popplerRender(normalizedPath, p, join(job.workDir, "nb"), null);
      if (!diffPixels(ia, ib).same) bad.push(p);
    } catch {
      bad.push(p);
    }
  }
  return bad;
}

function comparePoppler(a, b, pageCount, password) {
  const pages = [];
  for (let p = 1; p <= Math.min(pageCount, job.maxPages); p++) {
    let poppler;
    try {
      const ia = popplerRender(a, p, join(job.workDir, "a"), password);
      const ib = popplerRender(b, p, join(job.workDir, "b"), password);
      poppler = { ...diffPixels(ia, ib), ink: inkPixels(ia) };
    } catch (e) {
      poppler = { same: false, error: message(e) };
    }
    pages.push({ page: p, poppler });
  }
  return pages;
}

async function main() {
  let b = job.b;
  let extra = {};
  if (job.mode === "rewrite") {
    const r = await rewrite(job.a, job.password);
    if (r.skip || r.fail) return out(r);
    b = r.path;
    extra = { rewritten: r.path, notices: r.notices, enginePages: r.enginePages, normalized: r.normalized, normalizedPath: r.normalizedPath };
  }
  let pageCount;
  try {
    pageCount = popplerPageCount(job.a, job.password);
  } catch (e) {
    return out({ ...extra, popplerOriginalError: message(e) });
  }
  let pageCountB;
  try {
    pageCountB = popplerPageCount(b, job.password);
  } catch (e) {
    return out({ ...extra, pageCount, fail: `poppler 가 결과 파일을 열지 못함: ${message(e)}` });
  }
  if (pageCountB !== pageCount) return out({ ...extra, pageCount, fail: `쪽 수 다름: 원본 ${pageCount}, 결과 ${pageCountB}` });
  if (extra.normalizedPath) {
    const bad = normalizedDiffers(job.a, extra.normalizedPath, pageCount, job.password);
    if (bad.length > 0) return out({ ...extra, pageCount, fail: `정규화본 그림이 원본과 다름(poppler ${bad.join("·")}쪽)` });
  }
  out({ ...extra, pageCount, pages: comparePoppler(job.a, b, pageCount, job.password) });
}

main().catch((e) => {
  out({ fail: `검증 자식 프로세스 오류: ${message(e)}` });
});
