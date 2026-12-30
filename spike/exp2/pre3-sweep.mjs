// 실험 ③ 닿지 않는 객체 버리기 + 나눠 쓰는 자원 사전 정리 + 회전 그림 비교.
// 문서마다 자식 프로세스 하나가 세 파일을 만든다(모두 ①의 (A) 한 층 다시 쓰기 뒤):
//   X = 다시 쓰기만, S = X + 빈 껍데기 + 닿는 것만 남기기, P = X + 자원 사전 정리 + 빈 껍데기 + 닿는 것만 남기기.
// 지울 쪽: 원본에서 자원 사전을 나눠 쓰는 쪽이 있으면 그 무리의 첫 쪽, 없으면 쪽0(1쪽 문서는 지우지 않고 다시 쓰기만).
// 비교(앞 PAGES 쪽): poppler·macOS·PDF.js 로 X↔S, poppler·PDF.js 로 S↔P(정리로 뺀 이름이 있을 때만). 지운 쪽의 내용 스트림
// (남은 쪽과 겹치지 않고 32바이트 이상일 때)이 S·P 에 남는지(날바이트·풀어 본 스트림).
// rich: ①의 순서 [7,0,3,9] 와 "쪽3 하나 지우기" 두 가지 — MARK·Im 바이트가 남는지. 객체 스트림 원본: ko-nanumgothic·rich 를
// useObjectStreams: true 로 저장한 것. 회전: fixture 5개 × 90·180·270 을 poppler 로(원본 그림을 돌린 것 ↔ /Rotate 를 더한 결과).
// 사용(spike/ 에서): node exp2/pre3-sweep.mjs [--only 이름조각]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFName, PDFNumber, PDFDocument, PDFRef } from "./lib/pdflib.mjs";
import { buildRich } from "./lib/rich-pdf.mjs";
import { inChild, isChild, runChild } from "./lib/child.mjs";
import { flatRewrite } from "./lib/page-tree.mjs";
import { shellOrphanPages, sweepUnreachable } from "./lib/sweep.mjs";
import { drawnXObjects, pageContentBytes, pruneSharedResources, sharedResourceDicts, sharedSubdicts } from "./lib/prune.mjs";
import { anyFound, findResidue } from "./lib/residue.mjs";
import { pdfjsClose, pdfjsCompare, pdfjsOpen } from "./lib/pdfjs-stage.mjs";
import { allTargets, compareMac, comparePoppler, diffPixels, message, outDir, pdfinfoPages, pdftotext, popplerRender, rel, writeJson } from "./lib/tools.mjs";
import { loadPdf } from "../../src/engine/load.ts";

const SAVE = { rewrite: true, objectsPerTick: Infinity, updateFieldAppearances: false, addDefaultPage: false };
const PAGES = 3; // 비교할 앞쪽 수(문서당 시간 제한 안에 들게)
const N = (s) => PDFName.of(s);

async function variant(job, bytes, order, { sweep, prune }) {
  const t0 = performance.now();
  const doc = await loadPdf(bytes, job.password);
  const shared = prune ? sharedResourceDicts(doc) : null;
  flatRewrite(doc, order);
  const info = {};
  if (prune) info.prune = pruneSharedResources(doc, shared);
  if (sweep) {
    info.shelled = shellOrphanPages(doc);
    info.sweep = sweepUnreachable(doc);
  } else info.objects = doc.context.enumerateIndirectObjects().length;
  const out = await doc.save(SAVE);
  info.ms = Math.round(performance.now() - t0);
  return { out, info };
}

async function child(job) {
  const bytes = new Uint8Array(readFileSync(job.path));
  const orig = await loadPdf(bytes, job.password);
  const n = orig.getPageCount();
  const shared = sharedResourceDicts(orig);
  const sharedGroups = [...shared.values()].map((l) => l.length);
  const subdicts = sharedSubdicts(orig);
  let order = job.order;
  let deleted = job.deleted;
  if (!order) {
    deleted = n < 2 ? null : (shared.size ? [...shared.values()][0][0] : 0);
    order = [...Array(n).keys()].filter((i) => i !== deleted);
  }
  const deletedList = [...Array(n).keys()].filter((i) => !order.includes(i));
  // 지운 쪽의 흔적(바늘): ① 내용 스트림에서 남은 쪽 어느 내용에도 없는 200바이트 조각 ② 지운 쪽만 그리던 XObject 의 날바이트 256바이트
  // (남은 쪽이 그리는 XObject 는 빼고 — 남아야 맞다). 큰 문서는 남은 쪽을 앞 KEPT_SCAN 쪽만 본다(그 사실을 기록).
  const needles = [];
  let unreadableDeleted = null;
  const KEPT_SCAN = 2000;
  let twinSkipped = 0;
  try {
    const keptContents = order.slice(0, KEPT_SCAN).map((i) => Buffer.from(pageContentBytes(orig.context, orig.getPage(i).node)).toString("latin1"));
    const keptDrawn = new Set();
    for (const i of order.slice(0, KEPT_SCAN)) drawnXObjects(orig.context, orig.getPage(i).node, keptDrawn);
    for (const d of deletedList.slice(0, 5)) {
      const node = orig.getPage(d).node;
      const c = Buffer.from(pageContentBytes(orig.context, node)).toString("latin1");
      for (let at = 0; at + 200 <= c.length; at += Math.max(200, Math.floor(c.length / 20))) {
        const w = c.slice(at, at + 200);
        if (w.trim().length >= 32 && !keptContents.some((k) => k.includes(w))) { needles.push({ label: `content-of-${d}@${at}`, text: w }); break; }
      }
      for (const ref of drawnXObjects(orig.context, node)) {
        if (keptDrawn.has(ref)) continue;
        const xo = orig.context.lookup(PDFRef.of(Number(ref.split(" ")[0]), Number(ref.split(" ")[1])));
        const raw = xo?.contents;
        // 남은 쪽이 그리는 객체 가운데 바이트가 똑같은 것이 있으면(같은 그림을 객체 둘로 둔 문서 — canonical-libreoffice) 바늘로 쓰지 않는다
        const twin = raw && [...keptDrawn].some((k) => { const o = orig.context.lookup(PDFRef.of(Number(k.split(" ")[0]), Number(k.split(" ")[1]))); return o?.contents?.length === raw.length && Buffer.compare(Buffer.from(o.contents), Buffer.from(raw)) === 0; });
        if (twin) { twinSkipped++; continue; }
        if (raw && raw.length >= 64) {
          const mid = Math.floor(raw.length / 2) - 128;
          needles.push({ label: `xobject-of-${d}:${ref}`, bytes: raw.subarray(Math.max(0, mid), Math.max(0, mid) + 256) });
        }
        if (needles.length > 20) break;
      }
    }
  } catch (e) { unreadableDeleted = message(e); }
  for (const nd of job.extraNeedles ?? []) needles.push(nd.bytesHex ? { label: nd.label, bytes: Buffer.from(nd.bytesHex, "hex") } : nd);

  const files = {}, info = {};
  for (const [key, opt] of [["X", { sweep: false, prune: false }], ["S", { sweep: true, prune: false }], ["P", { sweep: true, prune: true }]]) {
    try {
      const v = await variant(job, bytes, order, opt);
      const file = join(job.dir, `${key}.pdf`);
      writeFileSync(file, v.out);
      files[key] = file;
      info[key] = v.info;
      if (key !== "X" && needles.length) {
        const re = await loadPdf(v.out, undefined);
        info[key].residue = findResidue(v.out, re, needles);
        info[key].residueFound = anyFound(info[key].residue);
      }
      if (job.textNeedles) {
        const t = pdftotext(file);
        info[key].pdftotextHits = job.textNeedles.filter((s) => t.includes(s));
      }
    } catch (e) {
      info[key] = { error: message(e) };
    }
  }
  const k = Math.min(PAGES, order.length);
  const pairs = Array.from({ length: k }, (_, i) => [i + 1, i + 1]);
  const cmp = {};
  if (files.X && files.S) {
    cmp.pagesS = pdfinfoPages(files.S);
    cmp.popplerXS = comparePoppler(files.X, files.S, pairs, job.dir);
    cmp.macXS = compareMac(files.X, files.S, k, job.dir);
  }
  if (files.S && files.P && info.P?.prune?.pruned > 0) {
    cmp.pagesP = pdfinfoPages(files.P);
    cmp.popplerSP = comparePoppler(files.S, files.P, pairs, job.dir);
    cmp.macSP = compareMac(files.S, files.P, k, job.dir);
  }
  return { name: job.name, pages: n, sharedGroups, sharedSubdicts: subdicts.slice(0, 10), sharedSubdictCount: subdicts.length, deleted: deletedList.length > 10 ? `${deletedList.length}쪽` : deletedList, needles: needles.map((x) => x.label), twinSkipped, unreadableDeleted, files: Object.fromEntries(Object.entries(files).map(([a, b]) => [a, rel(b)])), info, cmp };
}

/** 회전: 원본 쪽 그림(poppler)을 시계 방향으로 deg 만큼 돌린 그림 */
function rotateRaster(img, deg) {
  const { width: w, height: h, channels: c, data } = img;
  const nw = deg % 180 === 0 ? w : h, nh = deg % 180 === 0 ? h : w;
  const out = new Uint8Array(nw * nh * c);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [nx, ny] = deg === 90 ? [h - 1 - y, x] : deg === 180 ? [w - 1 - x, h - 1 - y] : [y, w - 1 - x];
    for (let k = 0; k < c; k++) out[(ny * nw + nx) * c + k] = data[(y * w + x) * c + k];
  }
  return { width: nw, height: nh, channels: c, data: out };
}

async function rotateCheck(dir) {
  const names = ["en-times.pdf", "ko-chrome-nanumgothic.pdf", "ko-chrome-pretendard.pdf", "ko-nanumgothic.pdf", "ko-nanummyeongjo.pdf"];
  const out = [];
  for (const name of names) {
    const path = join(import.meta.dirname, "../fixtures/pdf", name);
    const base = popplerRender(path, 1, join(dir, "rot-base"));
    for (const deg of [90, 180, 270]) {
      const doc = await loadPdf(new Uint8Array(readFileSync(path)), undefined);
      flatRewrite(doc, [0]);
      const node = doc.getPage(0).node;
      const was = node.lookup(N("Rotate"))?.asNumber?.() ?? 0;
      node.set(N("Rotate"), PDFNumber.of((was + deg) % 360));
      const file = join(dir, `rot-${name}-${deg}.pdf`);
      writeFileSync(file, await doc.save(SAVE));
      const got = popplerRender(file, 1, join(dir, "rot-got"));
      const raster = diffPixels(rotateRaster(base, deg), got);
      // 대안: 결과의 /Rotate 를 원본 값으로 되돌린 사본을 그려 원본과 비교
      const back = await PDFDocument.load(readFileSync(file), { updateMetadata: false });
      back.getPage(0).node.set(N("Rotate"), PDFNumber.of(was));
      const backFile = join(dir, `rot-${name}-${deg}-back.pdf`);
      writeFileSync(backFile, await back.save(SAVE));
      const unrot = diffPixels(base, popplerRender(backFile, 1, join(dir, "rot-back")));
      out.push({ name, deg, base: [base.width, base.height], got: [got.width, got.height], rasterRotate: { same: raster.same, count: raster.count, sizeMismatch: raster.sizeMismatch }, unrotate: { same: unrot.same, count: unrot.count } });
    }
  }
  return out;
}

async function main() {
  const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;
  const dir = outDir("pre3");
  const jobs = [];
  // rich 두 가지 + 객체 스트림 원본
  const rich = await buildRich();
  const richPath = join(dir, "rich.pdf");
  writeFileSync(richPath, rich.bytes);
  const richOs = await buildRich({ useObjectStreams: true });
  const richOsPath = join(dir, "rich-objstm.pdf");
  writeFileSync(richOsPath, richOs.bytes);
  const richNeedles = (meta, del) => del.flatMap((d) => [{ label: `MARK-${d}`, text: meta.marks[d] }, { label: `Im${d}`, bytesHex: Buffer.from(meta.images[d]).toString("hex") }]);
  const del4 = [1, 2, 4, 5, 6, 8];
  jobs.push({ name: "rich[7,0,3,9]", path: richPath, order: [7, 0, 3, 9], extraNeedles: richNeedles(rich.meta, del4), textNeedles: del4.map((d) => rich.meta.marks[d]) });
  jobs.push({ name: "rich-del3", path: richPath, order: [0, 1, 2, 4, 5, 6, 7, 8, 9], extraNeedles: richNeedles(rich.meta, [3]), textNeedles: [rich.meta.marks[3]] });
  jobs.push({ name: "rich-objstm-del3", path: richOsPath, order: [0, 1, 2, 4, 5, 6, 7, 8, 9], extraNeedles: richNeedles(richOs.meta, [3]), textNeedles: [richOs.meta.marks[3]] });
  const ko = await loadPdf(new Uint8Array(readFileSync(join(import.meta.dirname, "../fixtures/pdf/ko-nanumgothic.pdf"))), undefined);
  const koOsPath = join(dir, "ko-nanumgothic-objstm.pdf");
  writeFileSync(koOsPath, await ko.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false }));
  jobs.push({ name: "ko-nanumgothic-objstm", path: koOsPath });
  for (const t of allTargets()) jobs.push(t);

  await pdfjsOpen();
  const all = [];
  try {
    for (const j of jobs) {
      if (only && !j.name.includes(only)) continue;
      const d = outDir("pre3", j.name.replace(/[/\[\],]/g, "_"));
      const r = await inChild(import.meta.url, { ...j, dir: d }, { timeoutMs: 600_000 });
      if (r.files) {
        const abs = (p) => join(import.meta.dirname, "../..", p);
        const k = Math.min(PAGES, r.cmp?.pagesS ?? 0);
        try { if (r.files.X && r.files.S && k) r.cmp.pdfjsXS = await pdfjsCompare(abs(r.files.X), abs(r.files.S), k); } catch (e) { r.cmp.pdfjsXS = { error: message(e) }; }
        try { if (r.cmp.popplerSP) r.cmp.pdfjsSP = await pdfjsCompare(abs(r.files.S), abs(r.files.P), k); } catch (e) { r.cmp.pdfjsSP = { error: message(e) }; }
      }
      all.push(r);
      console.log(`${j.name}: ${summary(r)} rss=${Math.round((r.selfMaxRss ?? r.watchedMaxRss ?? 0) / 2 ** 20)}MiB`);
    }
  } finally {
    await pdfjsClose();
  }
  const result = { docs: all };
  if (!only) result.rotate = await rotateCheck(outDir("pre3", "rotate"));
  writeJson(join(dir, only ? `results-${only.replace(/\W/g, "_")}.json` : "results.json"), result);
  if (result.rotate) for (const r of result.rotate) console.log(`회전 ${r.name} ${r.deg}: raster ${JSON.stringify(r.rasterRotate)} unrotate ${JSON.stringify(r.unrotate)}`);
}

const allSame = (list) => Array.isArray(list) && list.length > 0 && list.every((p) => p.same || p.sameOnRetry);
export function summary(r) {
  if (r.error || !r.info) return `오류 ${r.error ?? "?"}${r.timedOut ? " (시간 초과)" : ""}`;
  const c = r.cmp ?? {};
  const parts = [
    `쪽${r.pages} 지움${JSON.stringify(r.deleted)} 공유${r.sharedGroups.length} 하위공유${r.sharedSubdictCount} 바늘${r.needles?.length ?? 0}`,
    r.info.S?.error ? `S오류:${r.info.S.error}` : `객체 ${r.info.S?.sweep?.before}→${r.info.S?.sweep?.after}`,
    `XS poppler:${allSame(c.popplerXS)} mac:${allSame(c.macXS?.pages)}${c.macXS?.error ? "(" + c.macXS.error + ")" : ""} pdfjs:${allSame(c.pdfjsXS?.pages)}`,
    r.info.P?.prune ? `정리 ${r.info.P.prune.pruned}개 읽지못함${r.info.P.prune.unreadable.length}` : `P:${r.info.P?.error ?? "-"}`,
    c.popplerSP ? `SP poppler:${allSame(c.popplerSP)} mac:${allSame(c.macSP?.pages)} pdfjs:${allSame(c.pdfjsSP?.pages)}` : "",
    r.needles?.length ? `잔여 S:${r.info.S?.residueFound} P:${r.info.P?.residueFound}` : "",
    r.info.S?.pdftotextHits ? `글자 S:${r.info.S.pdftotextHits.length} P:${r.info.P?.pdftotextHits?.length}` : "",
  ];
  return parts.filter(Boolean).join(" | ");
}

if (isChild()) runChild(child);
else main();
