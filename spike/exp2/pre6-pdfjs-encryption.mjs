// 실험 ⑥ PDF.js(브라우저 빌드)가 암호 여부를 알려 주는가 — 엔진 판정과 맞대기.
// 브라우저: 저장소 node_modules/pdfjs-dist/build/pdf.mjs 를 127.0.0.1 빈 포트의 작은 서버로 내주고, 임시 프로필 헤드리스 Chrome
// (--disable-gpu, scripts/verify/chrome-stage.mjs 와 같은 띄우기·끄기)에서 문서마다 getDocument → getMetadata().info.EncryptFilterName,
// getPermissions() 를 적는다. 엔진: 문서마다 자식 프로세스에서 src/engine/open.ts 의 openDocument(bytes, 암호) → encryption === null 여부.
// 대상: 암호 없는 fixture 6개, ko-nanumgothic-open(test1234)·restricted, 과제 2 의 재현 입력 XS0·U-XSA·U-XSV·Upw-XSA(아래에서 만든다),
// ADVERSARIAL_NAMES 17개(src/engine/test-support/adversarial-encrypt.ts), samples/public 전체.
// 함께 잰다(대안 engine-plain-stream): 엔진이 암호 없다고 본 문서의 앞 CONTENT_PROBE_PAGES 쪽에서 필터 없는 내용 스트림을
// src/engine/content-tokens.ts 로 읽어 문법 오류이거나 PDF 연산자(ISO 32000-1 표 A.1)가 아닌 낱말이 나오면 "암호로 봄".
// PDF.js 근거(설치본): node_modules/pdfjs-dist/build/pdf.worker.mjs 의 documentInfo(EncryptFilterName: xref.encrypt?.filterName ?? null)
// 와 #readPermissions(트레일러 /Encrypt 가 사전이고 /P 가 숫자일 때만 Set) — 줄 번호는 보고서에.
// 사용(spike/ 에서): node exp2/pre6-pdfjs-encryption.mjs
import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { PDFDocument, PDFName, PDFRawStream } from "./lib/pdflib.mjs";
import { inChild, isChild, runChild } from "./lib/child.mjs";
import { ROOT, SPIKE, message, outDir, rel, writeJson } from "./lib/tools.mjs";
import { findChrome } from "../../scripts/verify/chrome-path.mjs";
import { openDocument, CONTENT_PROBE_PAGES } from "../../src/engine/open.ts";
import { isEngineError } from "../../src/engine/errors.ts";
import { iterateContentOps } from "../../src/engine/content-tokens.ts";
import { ADVERSARIAL_NAMES, OPEN_PASSWORD, adversarialDoc, bytesToText, textToBytes } from "../../src/engine/test-support/adversarial-encrypt.ts";

const N = (s) => PDFName.of(s);

/** 과제 2 글 "재현 입력 만드는 법" 그대로 */
export async function xrefStreamEncryptDoc(name) {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  for (let n = 1; n <= 2; n++) {
    const page = doc.addPage([300, 200]);
    const font = ctx.register(ctx.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" }));
    page.node.set(N("Resources"), ctx.obj({ Font: { F1: font } }));
    page.node.set(N("Contents"), ctx.register(ctx.stream(`BT /F1 18 Tf 20 100 Td (Secret plain text page ${n}) Tj ET`)));
  }
  doc.encrypt({ userPassword: name === "Upw-XSA" ? OPEN_PASSWORD : "", ownerPassword: "owner-5678" });
  const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false });
  if (name === "XS0") return bytes;
  const text = bytesToText(bytes);
  const at = Number(/startxref\s+(\d+)/.exec(text.slice(text.lastIndexOf("startxref")))?.[1]);
  const tail = text.slice(at);
  const m = /\/Encrypt (\d+) 0 R/.exec(tail);
  if (!m) throw new Error("교차 참조 스트림 사전에서 /Encrypt 를 찾지 못함");
  const N_ = m[1];
  const repl = name === "U-XSV" ? `/X >> stream\n/Encrypt ${N_} 0 R /Y endstream` : `/X [ >> stream\n ] /Encrypt ${N_} 0 R /Y [endstream]`;
  return textToBytes(text.slice(0, at) + tail.replace(m[0], repl));
}

// ISO 32000-1 표 A.1 의 연산자(BI 는 iterateContentOps 가 인라인 그림 하나로 준다)
const OPERATORS = new Set(("b B b* B* BDC BI BMC BT BX c cm CS cs d d0 d1 Do DP EI EMC ET EX f F f* G g gs h i ID j J K k l m M MP n q Q re RG rg ri s S SC sc SCN scn sh T* Tc Td TD Tf Tj TJ TL Tm Tr Ts Tw Tz v w W W* y ' \"").split(" "));

/** 대안: 필터 없는 내용 스트림이 연산자로 풀리는가. 결과: { probed, flagged, reason } */
function plainStreamProbe(pdf) {
  let probed = 0;
  const pages = Math.min(pdf.getPageCount(), CONTENT_PROBE_PAGES);
  for (let i = 0; i < pages; i++) {
    const c = pdf.getPage(i).node.Contents();
    const list = c?.asArray ? c.asArray().map((r) => pdf.context.lookup(r)) : [c];
    for (const s of list) {
      if (!(s instanceof PDFRawStream) || s.dict.get(N("Filter")) !== undefined) continue;
      probed++;
      try {
        for (const op of iterateContentOps(s.contents)) if (!OPERATORS.has(op.op)) return { probed, flagged: true, reason: `${i + 1}쪽 연산자 아님: ${op.op.slice(0, 20)}` };
      } catch (e) {
        return { probed, flagged: true, reason: `${i + 1}쪽 문법 오류: ${message(e).slice(0, 80)}` };
      }
    }
  }
  return { probed, flagged: false };
}

async function child(job) {
  const bytes = new Uint8Array(readFileSync(job.path));
  try {
    const doc = await openDocument(bytes, job.password);
    return { encryption: doc.encryption ? { method: doc.encryption.method ?? null, hasOpenPassword: doc.encryption.hasOpenPassword } : null, plain: doc.encryption === null ? plainStreamProbe(doc.pdf) : null };
  } catch (e) {
    return { engineError: isEngineError(e) ? e.code : message(e) };
  }
}

const PAGE = `<!doctype html><meta charset="utf-8"><script type="module">
import * as pdfjs from "/pdfjs-dist/build/pdf.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs-dist/build/pdf.worker.min.mjs";
const jobs = await (await fetch("/jobs")).json();
const worker = pdfjs.PDFWorker.create({ name: "pre6" });
for (const job of jobs) {
  const out = { i: job.i };
  let task;
  try {
    const data = new Uint8Array(await (await fetch("/file/" + job.i)).arrayBuffer());
    const options = { data, worker, cMapUrl: "/pdfjs-dist/cmaps/", cMapPacked: true, standardFontDataUrl: "/pdfjs-dist/standard_fonts/",
      wasmUrl: "/pdfjs-dist/wasm/", iccUrl: "/pdfjs-dist/iccs/", verbosity: pdfjs.VerbosityLevel.ERRORS, disableWorkerRendering: true };
    if (job.password !== null) options.password = job.password;
    task = pdfjs.getDocument(options);
    const pdf = await task.promise;
    out.numPages = pdf.numPages;
    try { out.EncryptFilterName = (await pdf.getMetadata()).info.EncryptFilterName ?? null; } catch (e) { out.metadataError = String(e?.message ?? e); }
    try { const p = await pdf.getPermissions(); out.permissions = p === null ? null : [...p]; } catch (e) { out.permissionsError = String(e?.message ?? e); }
  } catch (e) { out.openError = String(e?.name ?? "") + ": " + String(e?.message ?? e); }
  try { await task?.destroy(); } catch {}
  await fetch("/result", { method: "POST", body: JSON.stringify(out) });
}
worker.destroy();
await fetch("/done", { method: "POST", body: "" });
</script>`;

async function browserProbe(list) {
  const pdfjsRoot = join(ROOT, "node_modules/pdfjs-dist");
  const results = new Map();
  let finish;
  const done = new Promise((r) => { finish = r; });
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const path = new URL(req.url, "http://x").pathname;
      const send = (type, body) => { res.writeHead(200, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
      if (path === "/") return send("text/html; charset=utf-8", PAGE);
      if (path === "/jobs") return send("application/json", JSON.stringify(list.map((t, i) => ({ i, password: t.password ?? null }))));
      if (path.startsWith("/file/")) return send("application/pdf", readFileSync(list[Number(path.slice(6))].path));
      if (path === "/result") { const r = JSON.parse(Buffer.concat(chunks).toString("utf8")); results.set(r.i, r); res.writeHead(204); return res.end(); }
      if (path === "/done") { res.writeHead(204); res.end(); return finish(); }
      if (path.startsWith("/pdfjs-dist/")) {
        const p = normalize(join(pdfjsRoot, decodeURIComponent(path.slice(12))));
        if (["build", "cmaps", "standard_fonts", "wasm", "iccs"].some((f) => p.startsWith(join(pdfjsRoot, f) + "/")) && existsSync(p)) {
          return send({ ".mjs": "text/javascript", ".wasm": "application/wasm" }[extname(p)] ?? "application/octet-stream", readFileSync(p));
        }
      }
      res.writeHead(404); res.end();
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  if (port === 8081 || port === 8082) throw new Error("쓰지 않기로 한 포트");
  const chromePath = findChrome({ env: process.env, platform: process.platform, exists: existsSync });
  if (chromePath.error) throw new Error(chromePath.error);
  const profile = mkdtempSync(join(tmpdir(), "modifypdf-pre6-chrome-"));
  const chrome = spawn(chromePath.path, ["--headless", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-gpu", `http://127.0.0.1:${port}/`], { stdio: "ignore" });
  const timer = setTimeout(() => finish(), 15 * 60_000);
  await done;
  clearTimeout(timer);
  chrome.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  try { execFileSync("pkill", ["-9", "-f", profile]); } catch { /* 남은 것 없음 */ }
  rmSync(profile, { recursive: true, force: true });
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  const ua = execFileSync(chromePath.path, ["--version"], { encoding: "utf8" }).trim();
  return { results, chromeVersion: ua };
}

async function main() {
  const dir = outDir("pre6");
  const list = [];
  for (const f of ["en-times", "ko-chrome-nanumgothic", "ko-chrome-pretendard", "ko-nanumgothic", "ko-nanummyeongjo", "ko-pretendard"]) {
    list.push({ group: "plain-fixture", name: f, path: join(SPIKE, "fixtures/pdf", `${f}.pdf`) });
  }
  list.push({ group: "enc-fixture", name: "ko-nanumgothic-open", path: join(SPIKE, "fixtures/pdf/ko-nanumgothic-open.pdf"), password: "test1234" });
  list.push({ group: "enc-fixture", name: "ko-nanumgothic-restricted", path: join(SPIKE, "fixtures/pdf/ko-nanumgothic-restricted.pdf") });
  for (const n of ["XS0", "U-XSA", "U-XSV", "Upw-XSA"]) {
    const p = join(dir, `${n}.pdf`);
    writeFileSync(p, await xrefStreamEncryptDoc(n));
    list.push({ group: n === "XS0" ? "repro-baseline" : "repro", name: n, path: p, password: n === "Upw-XSA" ? OPEN_PASSWORD : undefined });
  }
  for (const n of ADVERSARIAL_NAMES) {
    const p = join(dir, `adv-${n}.pdf`);
    writeFileSync(p, await adversarialDoc(n));
    list.push({ group: "adversarial", name: n, path: p, password: n.startsWith("W") ? OPEN_PASSWORD : undefined });
  }
  for (const f of (await import("node:fs")).readdirSync(join(ROOT, "samples/public")).filter((x) => x.endsWith(".pdf")).sort()) {
    list.push({ group: "public", name: f, path: join(ROOT, "samples/public", f) });
  }
  // 엔진(문서마다 자식)
  for (const t of list) {
    const r = await inChild(import.meta.url, { path: t.path, password: t.password }, { timeoutMs: 300_000 });
    t.engine = r;
  }
  // 브라우저 PDF.js(Chrome 하나, 문서마다 열고 destroy)
  const { results, chromeVersion } = await browserProbe(list);
  const rows = list.map((t, i) => {
    const b = results.get(i) ?? { missing: true };
    const pdfjsEncrypted = b.openError || b.missing ? null : b.EncryptFilterName != null || (b.permissions ?? null) !== null || !!b.metadataError || !!b.permissionsError;
    const e = t.engine;
    const engineEncrypted = e.engineError ? null : e.encryption !== null;
    const mismatch = pdfjsEncrypted !== null && engineEncrypted !== null && pdfjsEncrypted !== engineEncrypted;
    return { group: t.group, name: t.name, file: rel(t.path), password: t.password ?? null, pdfjs: b, engine: e, pdfjsEncrypted, engineEncrypted, mismatch,
      plainFlag: e.plain?.flagged ?? null, plainReason: e.plain?.reason ?? null, plainProbed: e.plain?.probed ?? null, rss: e.selfMaxRss };
  });
  writeJson(join(dir, "results.json"), { chromeVersion, rows });
  for (const r of rows) {
    console.log(`${r.group}\t${r.name}\tpdfjs:${r.pdfjs.openError ? "열기오류 " + r.pdfjs.openError : `EFN=${r.pdfjs.EncryptFilterName} perm=${r.pdfjs.permissions ? "Set(" + r.pdfjs.permissions.length + ")" : r.pdfjs.permissions}${r.pdfjs.metadataError ? " metaErr" : ""}`}\t엔진:${r.engine.engineError ?? (r.engineEncrypted ? "암호" : "없음")}\t어긋남:${r.mismatch}\t대안:${r.plainFlag === null ? "-" : r.plainFlag ? "막음(" + r.plainReason + ")" : "통과(" + r.plainProbed + "개)"}`);
  }
  const by = (g) => rows.filter((r) => (Array.isArray(g) ? g.includes(r.group) : r.group === g));
  console.log(`Chrome: ${chromeVersion}`);
  console.log(`재현 입력 어긋남: ${by("repro").filter((r) => r.mismatch).length}/${by("repro").length}`);
  console.log(`그 밖 어긋남: ${rows.filter((r) => r.group !== "repro" && r.mismatch).length}/${rows.filter((r) => r.group !== "repro").length}`);
  console.log(`대안이 막은 재현 입력: ${by("repro").filter((r) => r.plainFlag).length}/${by("repro").length}, 그 밖에서 막은 것(오탐): ${rows.filter((r) => r.group !== "repro" && r.plainFlag).map((r) => r.name).join(", ") || "없음"}`);
}

if (isChild()) runChild(child);
else main();
