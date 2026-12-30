// 편집 열 검증(verify-edits)의 기준 가운데 화소 밖의 것: (라) 지운 내용 없음(글 줄 + 객체 단위), (마) 실행 취소, (바) 암호·문자열.
// 모두 edit-child.mjs(문서 하나를 맡는 자식 프로세스)가 부른다. poppler 오류 줄도 자식이 여기의 poppler() 로 센다.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { isPristine } from "../../src/core/doc-state.ts";
import { undo } from "../../src/core/history.ts";
import { buildDocument } from "../../src/engine/build.ts";
import { docLevelOf } from "./doc-level.mjs";
import { leakedLines, removedLines } from "./leak-check.mjs";
import { keptContents, objectLeaks } from "./leak-objects.mjs";
import { pdfjsInfo } from "./pdfjs-info.mjs";

const TOOL_TIMEOUT_MS = 300_000;
const pw = (password) => (password ? ["-upw", password] : []);

/** poppler 도구 실행: { ok, stdout, errors(stderr 의 Error 줄) } */
export function poppler(tool, args) {
  const r = spawnSync(tool, args, { encoding: "utf8", timeout: TOOL_TIMEOUT_MS, maxBuffer: 1 << 30 });
  const errors = (r.stderr ?? "").split("\n").filter((l) => /Error/.test(l));
  return { ok: !r.error && r.status === 0, stdout: r.stdout ?? "", errors };
}

/** 쪽마다의 글자 줄(pdftotext 의 쪽 나눔 \f) */
export function pageLines(path, password) {
  const r = poppler("pdftotext", [...pw(password), path, "-"]);
  if (!r.ok) throw new Error(`pdftotext 실패: ${r.errors.join(" / ").slice(0, 300)}`);
  return r.stdout.split("\f").map((page) => page.split("\n"));
}

/** 견주는 문서 정보 칸(ModDate 는 엔진이 저장 시각으로 바꾼다) */
const INFO_FIELDS = ["Title", "Subject", "Keywords", "Author", "Creator", "Producer", "CreationDate"];

/** pdfinfo 가 읽은 문서 정보 칸들(없는 칸은 빠진다) — 암호 문서는 poppler 가 문자열을 풀어 읽은 값 */
export function popplerInfo(path, password) {
  const out = poppler("pdfinfo", [...pw(password), path]).stdout;
  return Object.fromEntries(INFO_FIELDS.map((k) => [k, new RegExp(`^${k}:\\s*(.*)$`, "m").exec(out)?.[1].trim()]).filter(([, v]) => v !== undefined));
}

/** 책갈피 제목 목록(pdftohtml -xml 의 <outline> 항목, 차례대로) */
export function popplerOutline(path, password) {
  const r = poppler("pdftohtml", [...pw(password), "-xml", "-stdout", "-i", "-q", "-l", "1", path]);
  return [...r.stdout.matchAll(/<item[^>]*>([^<]*)<\/item>/g)].map((m) => m[1]);
}

/** 결과에 쓰인 원본 파일 하나: { file, path, password, pdf(pdf-lib — 암호는 풀어 읽은 것), kept(결과에 남은 쪽 번호) } 의 목록을 받는다 */
function removedText(files) {
  const texts = new Map(files.map((f) => [f.file, pageLines(f.path, f.password)]));
  const keptPages = files.flatMap((f) => [...f.kept].map((i) => (texts.get(f.file)[i] ?? []).join(" ")));
  let deleted = 0;
  let uncheckable = 0;
  const lines = new Set();
  for (const f of files) {
    const per = removedLines(texts.get(f.file), f.kept, keptPages);
    for (let i = 0; i < f.pdf.getPageCount(); i++) {
      if (f.kept.has(i)) continue;
      deleted++;
      if ((per[i] ?? []).length === 0) uncheckable++;
      for (const l of per[i] ?? []) lines.add(l);
    }
  }
  return { deleted, uncheckable, lines: [...lines] };
}

/**
 * (라) 지운 내용 없음(바탕·끼워 넣은 원본 모두). ① 지운 쪽의 줄 가운데 남는 쪽 어디에도 없는 것이 결과 글자·파일 안에 없고(문서 수준 객체
 * 안에만 있는 것은 면제 — doc-level.mjs), ② 지운 쪽에서만 닿는 스트림의 내용 해시·문자열이 결과의 어느 간접 객체에도 없으며, 쪽 나무 밖
 * 쪽 객체가 빈 껍데기다(leak-objects.mjs — 최종 검토 I2, 예전의 객체 수 비교를 대신한다)
 */
export async function checkLeak({ files, resultPath, resultBytes, resultPassword, resultPdf }) {
  const text = removedText(files);
  if (text.deleted === 0) return { status: "SKIP", reason: "지운 쪽 없음", deleted: 0 };
  const resultText = pageLines(resultPath, resultPassword).map((lines) => lines.join("\n")).join("\f");
  const leaked = await leakedLines({ resultBytes, resultText, deletedLines: text.lines, password: resultPassword, docLevel: await docLevelOf(resultBytes, resultPassword), keptContents: () => keptContents(files) });
  const objects = objectLeaks(files, resultPdf, resultPdf.getPages().map((p) => p.ref));
  const info = { deleted: text.deleted, lines: text.lines.length, uncheckable: text.uncheckable, removedStreams: objects.removedStreams, removedStrings: objects.removedStrings, leaked: leaked.slice(0, 5), leakedObjects: [...objects.streams, ...objects.strings, ...objects.stray].slice(0, 5) };
  const problems = [
    leaked.length && `지운 쪽 글자 ${leaked.length}줄`,
    objects.streams.length && `지운 쪽에서만 닿던 스트림 ${objects.streams.length}개`,
    objects.strings.length && `지운 쪽에서만 닿던 문자열 ${objects.strings.length}개`,
    objects.stray.length && `떨어진 쪽 객체·/Pg ${objects.stray.length}곳`,
  ].filter(Boolean);
  if (problems.length > 0) return { status: "FAIL", reason: `${problems.join(", ")}이 결과에 남음: ${info.leakedObjects.concat(info.leaked).slice(0, 3).join(" | ")}`, ...info };
  const nothing = text.lines.length === 0 && objects.removedStreams === 0 && objects.removedStrings === 0;
  return { status: nothing ? "SKIP" : "PASS", reason: nothing ? "확인할 것 없음(지운 쪽에 고유 줄도 전용 스트림·문자열도 없음)" : null, ...info };
}

/** (마) 편집 열을 끝까지 되돌리면 원본 그대로이고, 내려받기가 원본 바이트와 같다 */
export async function checkUndo({ history, sources, original }) {
  let h = history;
  while (h.past.length > 0) h = undo(h);
  if (!isPristine(h.present)) return { status: "FAIL", reason: "끝까지 되돌려도 원본 그대로가 아님" };
  const r = await buildDocument(sources, h.present);
  const same = r.identity && r.bytes.length === original.length && r.bytes.every((b, i) => b === original[i]);
  return same ? { status: "PASS", reason: null } : { status: "FAIL", reason: "되돌린 내려받기가 원본 바이트와 다름" };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * (바) 암호. 열기 암호 문서: 결과는 암호 없이 열리지 않고 같은 암호로 열리며 poppler 오류 0, 문서 정보 칸(제목·만든 프로그램·만든 날 등 —
 * poppler 가 풀어 읽은 문자열)과 PDF.js 가 읽은 카탈로그 /Lang·문서 정보가 원본과 같고, 결과의 책갈피 제목이 모두 원본의 책갈피 제목
 * 가운데 있다(최종 검토 I3 — 문자열을 다시 암호화하지 않으면 뷰어가 엉뚱한 글로 읽는다). 아무것도 고치지 않고 다시 쓴 것(forceRewrite)은 문서 정보·책갈피가 원본과 같고 poppler 오류 0.
 * 편집 제한만 있는 문서: 결과는 암호 없이 열리고 오류 0, "제한을 풀었다" 알림이 있다.
 */
export async function checkCrypt({ job, base, pristineState, now, resultPath, notices, workDir }) {
  if (base.encryption === null) return { status: "SKIP", reason: "암호 없는 문서" };
  const problems = [];
  const withPw = poppler("pdftotext", [...pw(job.password), resultPath, "-"]);
  if (!withPw.ok) problems.push("결과를 암호로 열지 못함");
  if (withPw.errors.length > 0) problems.push(`결과 poppler 오류 ${withPw.errors.length}줄`);
  if (base.openPassword !== null) {
    const info = popplerInfo(job.path, job.password);
    const titles = new Set(popplerOutline(job.path, job.password));
    if (poppler("pdftotext", [resultPath, "-"]).ok) problems.push("결과가 암호 없이 열림");
    if (!same(popplerInfo(resultPath, job.password), info)) problems.push(`결과 문서 정보가 원본과 다름(${JSON.stringify(popplerInfo(resultPath, job.password)).slice(0, 120)})`);
    if (!popplerOutline(resultPath, job.password).every((t) => titles.has(t))) problems.push("결과 책갈피 제목이 원본에 없는 글");
    const viewed = await pdfjsInfo(job.path, job.password);
    const got = await pdfjsInfo(resultPath, job.password);
    if (!same(got, viewed)) problems.push(`PDF.js 가 읽은 /Lang·문서 정보가 원본과 다름(${JSON.stringify(got).slice(0, 120)})`);
    const pristine = await buildDocument(new Map([[pristineState.base, base]]), pristineState, { forceRewrite: true, now });
    const p = join(workDir, "pristine.pdf");
    writeFileSync(p, pristine.bytes);
    if (poppler("pdftotext", [...pw(job.password), p, "-"]).errors.length > 0) problems.push("다시 쓴 원본 poppler 오류");
    if (!same(popplerInfo(p, job.password), info)) problems.push("다시 쓴 원본 문서 정보가 다름");
    if (!same(await pdfjsInfo(p, job.password), viewed)) problems.push("다시 쓴 원본의 PDF.js /Lang·문서 정보가 다름");
    if (!same(popplerOutline(p, job.password), popplerOutline(job.path, job.password))) problems.push("다시 쓴 원본 책갈피가 다름");
  } else if (!notices.includes("restrictions-removed")) {
    problems.push("제한을 풀었다는 알림이 없음");
  }
  return problems.length ? { status: "FAIL", reason: problems.join("; ") } : { status: "PASS", reason: null };
}
