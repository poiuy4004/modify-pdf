// 편집 열 검증에서 문서 하나를 맡는 자식 프로세스(문서마다 새로 띄워 끝날 때 메모리를 모두 돌려준다).
// 입력: argv[2] 의 JSON { path, password, seed, steps, insertables: [{ id, path, password }], workDir, maxPages }
//       또는 { mode: "split", path, name, workDir } — (사) ZIP 확인(edit-split.mjs)
// 하는 일: 씨앗으로 정한 편집 열(edit-sequence.mjs)을 바탕 문서에 적용 → 엔진 buildDocument 로 저장본을 만들고
//  (가) 쪽 수, (나) poppler 화소(edit-pixels.mjs)·/Rotate 값, (다) 빈 쪽 크기, (라)·(마)·(바)(edit-checks.mjs), 링크·책갈피 대상
//  (edit-targets.mjs)을 본다. 저장 거절(EngineError)은 FAIL 이다 — SAVE_REFUSALS 에 이유와 함께 적힌 문서만 SKIP(최종 검토 I1).
//  PDF.js 화소는 부모가 Chrome 에서 본다 — 그 재료(pairs·files·passwords)를 함께 돌려준다.
// 출력: 표준 출력 마지막 줄에 JSON 한 줄.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { degrees } from "@cantoo/pdf-lib";
import { createDocState } from "../../src/core/doc-state.ts";
import { buildDocument } from "../../src/engine/build.ts";
import { isEngineError } from "../../src/engine/errors.ts";
import { loadPdf } from "../../src/engine/load.ts";
import { openDocument } from "../../src/engine/open.ts";
import { checkCrypt, checkLeak, checkUndo, poppler } from "./edit-checks.mjs";
import { comparePlanPoppler } from "./edit-pixels.mjs";
import { checkTargets } from "./edit-targets.mjs";
import { checkSplit } from "./edit-split.mjs";
import { COPY_MARK, runEditSequence } from "./edit-sequence.mjs";
import { popplerPageCount } from "./poppler.mjs";

const job = JSON.parse(process.argv[2]);
const out = (result) => process.stdout.write(`${JSON.stringify({ ...result, selfRss: process.resourceUsage().maxRSS * 1024 })}\n`);
const message = (e) => (e instanceof Error ? e.message : String(e));
const norm = (deg) => ((deg % 360) + 360) % 360;
const BASE = "base";
/**
 * 저장 거절이 맞는 문서(이름 → 이유). 여기 없는 문서의 저장 거절은 FAIL 이다. 2026-12-13 전체 실행(66 문서)에서 거절 0 이라 비어 있다 —
 * 표본을 더해 거절이 맞는 문서가 생기면 왜 맞는지(어느 안전 검사가 무엇 때문에 멈추는지)를 적어 더한다
 */
const SAVE_REFUSALS = new Map();

async function openAll() {
  const bytes = new Uint8Array(readFileSync(job.path));
  const base = await openDocument(bytes, job.password ?? undefined);
  const inserts = new Map();
  for (const ins of job.insertables) inserts.set(ins.id, await openDocument(new Uint8Array(readFileSync(ins.path)), ins.password ?? undefined));
  return { bytes, base, inserts };
}

const infoOf = (id, path, doc) => ({ id, name: path.split("/").at(-1), byteLength: doc.original.length, pageCount: doc.pages.length });

/** 결과 쪽마다의 계획: 어느 원본 파일의 몇 쪽을 어떤 절대 회전으로 보여 주는가(화면의 ViewPage 와 같은 뜻) */
function planOf(state, docs) {
  return state.order.map((id, i) => {
    const p = state.pages[id];
    if (p.kind === "blank") return { page: i + 1, kind: "blank", width: p.width, height: p.height, rotation: norm(p.rotation) };
    const file = p.source === BASE ? BASE : p.source.split(COPY_MARK)[0];
    const original = norm(docs.get(p.source).pages[p.sourceIndex].rotation);
    return { page: i + 1, kind: "source", file, filePage: p.sourceIndex + 1, original, rotation: norm(original + p.rotation), rotated: p.rotation % 360 !== 0 };
  });
}

/** /Rotate 값·빈 쪽 크기 대조, 그리고 더한 회전을 되돌린 사본(unrotate-compare) */
async function rotationsAndUnrotated(resultBytes, resultPassword, plan) {
  const pdf = await loadPdf(resultBytes, resultPassword ?? undefined);
  const problems = [];
  plan.forEach((p, i) => {
    const page = pdf.getPage(i);
    const angle = norm(page.getRotation().angle);
    if (angle !== p.rotation) problems.push(`${p.page}쪽 /Rotate ${angle}(기대 ${p.rotation})`);
    if (p.kind === "blank") {
      const box = page.getMediaBox();
      if (Math.abs(box.width - p.width) > 0.01 || Math.abs(box.height - p.height) > 0.01) problems.push(`${p.page}쪽 빈 쪽 크기 ${box.width}×${box.height}`);
    } else if (p.rotated) {
      page.setRotation(degrees(p.original));
    }
  });
  const unrotated = plan.some((p) => p.rotated) ? await pdf.save({ updateFieldAppearances: false, addDefaultPage: false }) : null;
  return { problems, unrotated };
}

const fileOf = (sid) => (sid === BASE ? BASE : sid.split(COPY_MARK)[0]);

/** 결과에 쓰인 원본 파일마다(같은 파일의 사본은 하나로): { file, path, password, pdf(암호는 풀어 읽음), kept(결과에 남은 쪽 번호) } */
async function resultFiles(state, sources) {
  const where = new Map([[BASE, { path: job.path, password: job.password ?? null }], ...job.insertables.map((x) => [x.id, { path: x.path, password: x.password ?? null }])]);
  const files = new Map();
  for (const sid of new Set([BASE, ...Object.keys(state.sources)])) {
    const file = fileOf(sid);
    // 엔진과 같은 암호로 읽는다: 열기 암호 문서는 그 암호, 편집 제한만 걸린 문서는 빈 암호, 암호 없는 문서는 없음(rewrite-io.ts reopenForRewrite)
    const doc = sources.get(sid);
    const password = doc.encryption ? (doc.openPassword ?? "") : undefined;
    if (!files.has(file)) files.set(file, { file, ...where.get(file), pdf: await loadPdf(doc.original, password), kept: new Set() });
  }
  for (const id of state.order) {
    const p = state.pages[id];
    if (p.kind === "source") files.get(fileOf(p.source)).kept.add(p.sourceIndex);
  }
  return [...files.values()];
}

/** 저장 거절: 허용 목록에 있으면 SKIP(이유), 아니면 FAIL */
function refused(head, e) {
  const what = `${e.code}: ${e.message}`;
  const name = job.path.split("/").at(-1);
  if (SAVE_REFUSALS.has(name)) return { ...head, skip: `저장을 실패로 알림(${what})`, allowedSkip: SAVE_REFUSALS.get(name) };
  return { ...head, fail: `저장 거절(${what})` };
}

const summary = (log) => Object.fromEntries(["move", "delete", "rotate", "insert", "blank", "undo", "redo"].map((k) => [k, log.filter((e) => e.op === k).length]));

async function main() {
  if (job.mode === "split") return out(await checkSplit({ path: job.path, name: job.name, workDir: job.workDir }));
  let opened;
  try {
    opened = await openAll();
  } catch (e) {
    return out({ skip: isEngineError(e) ? `엔진이 열지 못함(${e.code})` : `엔진이 열지 못함(${message(e)})` });
  }
  const { bytes, base, inserts } = opened;
  const baseInfo = infoOf(BASE, job.path, base);
  const seq = runEditSequence({ seed: job.seed, base: baseInfo, insertables: job.insertables.map((x) => infoOf(x.id, x.path, inserts.get(x.id))), steps: job.steps });
  const { state } = seq;
  const sources = new Map([[BASE, base]]);
  for (const sid of Object.keys(state.sources)) if (sid !== BASE) sources.set(sid, inserts.get(sid.split(COPY_MARK)[0]));
  const head = { seed: job.seed, ops: summary(seq.log), log: seq.log, pageCount: state.order.length };
  const now = new Date();
  let result;
  try {
    result = await buildDocument(sources, state, { now });
  } catch (e) {
    return out(isEngineError(e) ? refused(head, e) : { ...head, fail: `저장 중 오류: ${message(e)}` });
  }
  const resultPath = join(job.workDir, "result.pdf");
  writeFileSync(resultPath, result.bytes);
  const resultPassword = base.openPassword; // 열기 암호 문서만 결과에 같은 암호가 걸린다
  await finish({ head, state, seq, sources, bytes, base, now, result, resultPath, resultPassword });
}

/** (라) 지운 내용(글 줄·객체)과 링크·책갈피 대상(targets 는 criteria 에 직접 적는다). 원본·결과를 한 번씩만 읽는다 */
async function objectChecks({ state, sources, resultPath, resultBytes, resultPassword }, criteria) {
  const files = await resultFiles(state, sources);
  const resultPdf = await loadPdf(resultBytes, resultPassword ?? undefined);
  const originals = new Map(files.map((f) => [f.file, f.pdf]));
  try {
    criteria.targets = checkTargets({ state, base: BASE, originals, fileOf, resultPdf });
  } catch (e) {
    criteria.targets = { status: "FAIL", reason: `검사 오류: ${message(e)}` };
  }
  return checkLeak({ files, resultPath, resultBytes, resultPassword, resultPdf });
}

async function finish({ head, state, seq, sources, bytes, base, now, result, resultPath, resultPassword }) {
  const docs = new Map([...sources]);
  const plan = planOf(state, docs);
  const criteria = {};
  let popplerCount = null;
  try { popplerCount = popplerPageCount(resultPath, resultPassword); } catch (e) { criteria.count = { status: "FAIL", reason: `poppler 가 결과를 열지 못함: ${message(e)}` }; }
  if (popplerCount !== null) criteria.count = popplerCount === plan.length ? { status: "PASS", reason: null } : { status: "FAIL", reason: `poppler 쪽 수 ${popplerCount}, 기대 ${plan.length}` };
  const rot = await rotationsAndUnrotated(result.bytes, resultPassword, plan);
  criteria.rotate = rot.problems.length ? { status: "FAIL", reason: rot.problems.slice(0, 5).join("; ") } : { status: "PASS", reason: null };
  const unrotatedPath = rot.unrotated ? join(job.workDir, "unrotated.pdf") : null;
  if (unrotatedPath) writeFileSync(unrotatedPath, rot.unrotated);
  const files = { [BASE]: job.path, ...Object.fromEntries(job.insertables.map((x) => [x.id, x.path])) };
  const passwords = { [BASE]: job.password ?? null, ...Object.fromEntries(job.insertables.map((x) => [x.id, x.password ?? null])) };
  const compared = plan.slice(0, job.maxPages);
  const pages = comparePlanPoppler({ plan: compared, files, passwords, result: resultPath, unrotated: unrotatedPath, resultPassword, workDir: job.workDir, linksRemoved: result.notices.includes("links-removed") });
  criteria.leak = await objectChecks({ state, sources, resultPath, resultBytes: result.bytes, resultPassword }, criteria).catch((e) => ({ status: "FAIL", reason: `검사 오류: ${message(e)}` }));
  criteria.undo = await checkUndo({ history: seq.history, sources, original: bytes }).catch((e) => ({ status: "FAIL", reason: `검사 오류: ${message(e)}` }));
  const pristineState = createDocState(infoOf(BASE, job.path, base));
  criteria.crypt = await checkCrypt({ job, base, pristineState, now, resultPath, notices: result.notices, workDir: job.workDir }).catch((e) => ({ status: "FAIL", reason: `검사 오류: ${message(e)}` }));
  const errs = { original: poppler("pdftotext", [...(job.password ? ["-upw", job.password] : []), job.path, "-"]).errors.length, result: poppler("pdftotext", [...(resultPassword ? ["-upw", resultPassword] : []), resultPath, "-"]).errors.length };
  criteria.popplerErrors = errs.result > errs.original ? { status: "FAIL", reason: `결과 poppler 오류 ${errs.result}줄(원본 ${errs.original})` } : { status: "PASS", reason: null, ...errs };
  const pairs = compared.filter((p) => p.kind === "source").map((p) => ({ page: p.page, file: p.file, filePage: p.filePage, rotation: p.rotation, original: p.original, rotated: p.rotated }));
  out({ ...head, resultPath, unrotatedPath, notices: result.notices, criteria, pages, pairs, files, passwords, resultPassword, blanks: plan.filter((p) => p.kind === "blank").length, rotatedPages: plan.filter((p) => p.rotated).length });
}

main().catch((e) => out({ fail: `검증 자식 프로세스 오류: ${message(e)}` }));
