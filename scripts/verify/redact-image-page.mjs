// 5단계 B2 과제 11(스펙 9.1 B2 ③⑤⑥·④ 그림 줄의 값·공허 검사의 셈): 고른 쪽 하나에서 가리기 없는 저장(bare)과 결과(out)의 그림 그리기를 견준다.
// 그리기는 PDF.js 연산 목록(pdfjs-image-paints.mjs), 객체 번호·형식·SMask 는 같은 쪽의 pdfimages -list 를 그리기 차례로 짝지어(redact-decode.mjs alignRows) 얻는다
// — 엔진의 훑기·판정과 따로. 그리기와 열린 영역의 관계는 엔진 D10 과 같은 스펙(경계 상자가 영역 안이면 다 듦, 겹치면 걸침)을 core 기하로 셈한다.
// 판정 함수는 redact-image-checks.mjs, 폼은 redact-form-checks.mjs. redact-b2-judge.mjs 가 부른다.
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { MAX_IMAGE_PIXELS } from "../../src/core/limits.ts";
import { boxInside, boxesOverlap } from "../../src/core/redact-geometry.ts";
import { REDACT_DECODE_MAX_BYTES } from "../../src/core/redact-limits.ts";
import { REWRITE_COMPS, REWRITE_SUPPORT } from "../../src/engine/image-decode.ts";
import { paintData } from "./pdfjs-image-paints.mjs";
import { MAX_EXTRACT_ROWS, alignRows, cellStats, pdfjsPixels, popplerImageFiles, popplerImageList, readImageFile } from "./redact-decode.mjs";
import { areaCell, cellBox, checkCells, checkLimitedCells, checkReducedCells, imageCells, pairPaints, paintBox } from "./redact-image-checks.mjs";
import { toPage } from "./redact-checks.mjs";

const ENC = { image: "flate", jpeg: "dct", jpx: "jpx", ccitt: "ccitt", jbig2: "jbig2" };

/** pdfimages 줄 → 엔진 형식 이름(모르면 null) */
export function formatOf(row) {
  const f = ENC[row?.enc];
  if (f === undefined) return null;
  return f === "dct" && row.color === "cmyk" ? "dct-cmyk" : f;
}

/**
 * 그리기 하나의 분류(공허 검사의 길): inline, format, lossy, supported(REWRITE_SUPPORT·REWRITE_COMPS — 꺼 둔 형식은 whole.unsupported 로 밟혀야 한다),
 * tooLarge(엔진 image-facts.ts 와 같은 상한), paths(rewrite.* 길 이름들 — 지원하고 너무 크지 않은 인라인 아닌 그리기만)
 */
export function classify(paint) {
  const row = paint.row, inline = paint.kind === "inline" || (row !== null && row.ref === null);
  const format = formatOf(row);
  const comp = row?.comp ?? 0, bpc = row?.bpc ?? 0;
  const supported = format !== null && REWRITE_SUPPORT[format] && (format === "flate" || (REWRITE_COMPS[format] ?? []).includes(comp));
  const tooLarge = paint.width * paint.height > MAX_IMAGE_PIXELS || Math.ceil((paint.width * comp * bpc) / 8) * paint.height > REDACT_DECODE_MAX_BYTES;
  const paths = [];
  if (!inline && supported && !tooLarge) {
    paths.push(`rewrite.${format === "dct-cmyk" ? "dct" : format}`);
    if (row.color === "index") paths.push("rewrite.indexed");
    if (bpc === 1) paths.push("rewrite.bpc1");
    if (row.smask !== null) paths.push("rewrite.smask");
    if (paint.inForm) paths.push("rewrite.inForm");
  }
  return { inline, format, lossy: format === "dct" || format === "dct-cmyk" || format === "jpx", supported, tooLarge, paths };
}

/**
 * 그리기와 열린 영역(사용자 공간)들의 관계: 하나라도 다 들면 inside, 경계 상자가 겹치고 그림 평행사변형과도 만나면(칸 셈이 비지 않음 — 과제 12 앞 고침, 엔진과 같은 스펙)
 * partial, 아니면 null. 돌린 그림의 경계 상자 모서리에만 걸친 영역은 바꿀 표본이 없어 다시 쓰기가 아니다
 */
export function relationTo(paint, users) {
  const b = paintBox(paint.transform);
  if (users.some((u) => boxInside(b, u))) return "inside";
  return users.some((u) => boxesOverlap(b, u) && areaCell(paint.transform, 1, 1, u) !== null) ? "partial" : null;
}

/** 쪽(1부터)의 PDF.js 그리기에 pdfimages 줄을 단다(소프트 마스크 재료는 짝지은 뒤 뺀다 — pdfjs-image-paints.mjs inSoftMask) */
function withRows(paints, path, n, password) {
  const rows = popplerImageList(path, n, password);
  return { listed: rows !== null, rows: rows ?? [], paints: alignRows(paints, rows).map((row, i) => ({ ...paints[i], row })).filter((p) => !p.inSoftMask) };
}

/** pdfimages 로 쪽의 표본을 뽑는다(줄이 MAX_EXTRACT_ROWS 를 넘으면 null — 상한 갈래 checkLimitedCells, 과제 12 앞 고침. 뽑기 실패는 files null — 칸 단언이 FAIL 로 드러낸다) */
function extract(path, n, password, rows, workDir, tag) {
  if (rows.length > MAX_EXTRACT_ROWS) return null;
  const dir = mkdtempSync(join(workDir, `pi-${tag}-`));
  return { dir, files: popplerImageFiles(path, n, password, dir) };
}

/**
 * 다시 쓴 그리기의 마스크 하나(SMask·/Mask 명시 마스크 — pdfimages 줄 sm·rm)의 칸 단언: 무손실 마스크는 poppler 표본으로 판정, 손실(DCT·JPX) 마스크는 기록만
 * (마스크는 PDF.js 그리기 길에서 따로 얻을 수 없다). 원본 마스크 크기로 칸을 따로 셈한다(엔진 D6 — 마스크 칸은 마스크 크기로, 변이 R36)
 */
function maskVerdict(io, o, sm, rm, users, pop) {
  if (!sm || !rm) return null;
  const s = cellStats(pop(sm, io.exB), pop(rm, io.exO), imageCells(o.transform, sm.width, sm.height, users));
  return formatOf(sm) === "dct" || formatOf(sm) === "jpx" ? { record: s } : checkCells({ poppler: s, pdfjs: null, isLossy: false });
}

/**
 * 다시 쓴 그리기 하나(원본 o·결과 r)의 칸 단언(③⑥) — 손실 원본은 PDF.js 그리기 길 + poppler 평균(조정자 결정). JPX 를 PDF.js 가 줄여 풀었으면
 * PDF.js 0 조건을 볼 수 없어 checkReducedCells(기록 — 사람 확인, 고침 1 I3). SMask 와 /Mask 명시 마스크는 maskVerdict(고침 1 M4)
 */
async function cellVerdict(io, o, r, users) {
  const cells = imageCells(o.transform, o.width, o.height, users);
  const cls = classify(o);
  if (io.limited !== null) return limitedVerdict(io, o, r, cells, cls);
  const pop = (row, ex) => (row === null || ex?.files == null ? null : readImageFile(ex.files.get(row.num)));
  const poppler = cellStats(pop(o.row, io.exB), pop(r.row, io.exO), cells);
  let pdfjs = null, reduced = false;
  if (cls.lossy) pdfjs = cellStats(pdfjsPixels(await paintData(io.pageB, o), o.kind === "mask"), pdfjsPixels(await paintData(io.pageO, r), r.kind === "mask"), cells);
  if (cls.lossy && pdfjs?.sizeMismatch && cls.format === "jpx" && poppler !== null && !poppler.sizeMismatch) reduced = true;
  const v = reduced ? checkReducedCells({ poppler }) : checkCells({ poppler, pdfjs, isLossy: cls.lossy });
  const smask = maskVerdict(io, o, o.row?.smask, r.row?.smask, users, pop), mask = maskVerdict(io, o, o.row?.mask, r.row?.mask, users, pop);
  const bad = [["SMask", smask], ["Mask", mask]].filter(([, m]) => m?.status === "FAIL");
  const status = v.status === "FAIL" || bad.length > 0 ? "FAIL" : v.status;
  const reason = [v.reason, ...bad.map(([t, m]) => `${t} ${m.reason}`)].filter(Boolean).join(", ") || null;
  return { status, reason, cells, cls, values: v, smask, mask, reduced, humanCheck: status === "SKIP" && v.humanCheck === true, format: cls.format, inline: cls.inline };
}

/**
 * 표본 뽑기 상한 갈래(과제 12 앞 고침 — clik-nia-gdx-2024 3쪽): poppler 표본이 없으니 무손실·손실 모두 PDF.js 그리기 길로 보고 checkLimitedCells 가
 * PASS·FAIL·SKIP(사람 확인)을 정한다 — 검증기의 한계로 FAIL 하지 않고 조용히 PASS 하지도 않는다
 */
async function limitedVerdict(io, o, r, cells, cls) {
  const pdfjs = cellStats(pdfjsPixels(await paintData(io.pageB, o), o.kind === "mask"), pdfjsPixels(await paintData(io.pageO, r), r.kind === "mask"), cells);
  const masks = [o.row?.smask, o.row?.mask].filter(Boolean).length;
  const v = checkLimitedCells({ pdfjs, isLossy: cls.lossy, rows: io.limited, masks });
  return { status: v.status, reason: v.reason, cells, cls, values: v, smask: null, mask: null, reduced: false, humanCheck: v.humanCheck === true, format: cls.format, inline: cls.inline };
}

/** 원본 그리기마다 열린 영역과의 관계·짝으로 갈래를 나눈다 */
function sortPaints(bare, out, users) {
  const { pairs, removed } = pairPaints(bare, out);
  const pairOf = new Map(pairs.map(([o, r]) => [o, r]));
  const rows = bare.map((o) => ({ o, r: pairOf.get(o) ?? null, rel: relationTo(o, users), cls: classify(o) }));
  return { rows, removed: new Set(removed) };
}

/**
 * 고른 쪽 하나의 그림 값: io = { bareBook, outBook(PDF.js), bare·out({ path }), password, workDir }, p = 고른 쪽, users = 열린 영역(사용자 공간),
 * kinds = 열린 영역의 종류(사용자 공간 상자와 짝 — inline-full 확인). 돌려주는 것: { rewrites(칸 단언), problems(③), inlineFull(⑥), wholeCounted(⑤),
 * affected(④ — 다시 쓰거나 지운 원본 그리기의 ref·SMask ref), skipBoxes·lossyBoxes(④ 화소 — 쪽 공간), paints(공허 검사의 대상 셈), listed }
 */
export async function imagePageValues(io, n, g, users, open) {
  const [b, o] = [await io.bareBook.paints(n - 1), await io.outBook.paints(n - 1)];
  const bare = withRows(b.paints, io.bare.path, n, io.password), out = withRows(o.paints, io.out.path, n, io.password);
  const { rows, removed } = sortPaints(bare.paints, out.paints, users);
  const rewritten = rows.filter((x) => x.rel === "partial" && x.r !== null);
  const ex = rewritten.length === 0 ? {} : { exB: extract(io.bare.path, n, io.password, bare.rows, io.workDir, "b"), exO: extract(io.out.path, n, io.password, out.rows, io.workDir, "o") };
  const limited = ex.exB === null || ex.exO === null ? Math.max(bare.rows.length, out.rows.length) : null;
  const cio = { ...ex, limited, pageB: b.page, pageO: o.page };
  try {
    const rewrites = [];
    for (const x of rewritten) {
      const v = await cellVerdict(cio, x.o, x.r, users);
      rewrites.push({ ...v, origin: x.o, out: x.r, unchanged: unchangedRewrite(io.sameImage?.(x.o, x.r) === true, v, x.r.row) });
    }
    return { ...summarize(rows, removed, rewrites, users, open, g), rewrittenOut: rewrittenOutOf(rewrites), listed: bare.listed && out.listed };
  } finally {
    for (const e of [ex.exB, ex.exO]) if (e?.dir) rmSync(e.dir, { recursive: true, force: true });
    b.page.cleanup();
    o.page.cleanup();
  }
}

/** 결과 그리기 줄(outRow)의 마스크마다 [그 줄, ③ 마스크 판정] — 있는 마스크만 */
const maskVerdicts = (v, outRow) => [[outRow?.smask, v.smask], [outRow?.mask, v.mask]].filter(([row]) => row?.ref);

/**
 * 바뀐 것 없는 그리기로 ④ 에서 뺄지(과제 12 앞 고침 1 검토 I5, 고침 2 재검토 N4로 좁힘): 결과가 원래와 같은 스트림을 그리고(sameStream — unchangedDraw)
 * ③ 이 본체와 있는 마스크 모두를 실제로 견주어 PASS 했을 때만 뺀다(rewriteCopies 와 같은 조건). 아니면 ④ 의 손댄 그리기·사본에 남겨 ④ 가 판정한다 —
 * 사본이 원래 손실 마스크를 그대로 가리키는 잘못(마스크 판정 = 기록)이나 칸이 바뀌어야 할 그리기를 그대로 둔 잘못(③ SKIP)을 가리지 않게
 */
export function unchangedRewrite(sameStream, v, outRow) {
  return sameStream && v.status === "PASS" && maskVerdicts(v, outRow).every(([, m]) => m?.status === "PASS");
}

/**
 * 결과의 다시 쓴 자리 그리기와 그 ③ 판정(④ 가 ③ 이 견주어 PASS 한 부분의 표본이 같은 사본만 빼게 — 과제 12 앞 고침, 그 고침 1 검토 I3).
 * 바뀐 것 없는 그리기로 본 자리(unchanged)도 넣는다(고침 2): 해시가 같다는 것만으로는 엔진이 원래 그림을 둔 것인지, 원래와 바이트까지 같은 사본을 만든 것인지
 * 가를 수 없다(clik-nia-gdx-2024 3쪽 — 사본이 버릴 /Name 이 있어 엔진이 건너뛰지 않고 다시 씀, 재검토 N2). 사본이면 다시 쓴 자리에서만 그리므로 빠지면
 * 그 사본을 사본으로 세지 못한다. 원래 그림이면 보통 다른 자리에서도 그려 rewriteCopies 가 세지 않는다
 */
export function rewrittenOutOf(rewrites) {
  return rewrites.filter((w) => w.out.row).map((w) => ({
    ref: w.out.row.ref, pass: w.status === "PASS",
    masks: maskVerdicts(w, w.out.row).map(([row, m]) => ({ ref: row.ref, pass: m?.status === "PASS" })),
  }));
}

/** 갈래별로 모은 값(imagePageValues 의 나머지) */
function summarize(rows, removed, rewrites, users, open, g) {
  const problems = [], inlineFull = [], affected = [], skipBoxes = [], lossyBoxes = [];
  const page = (t) => toPage(paintBox(t), g.box);
  for (const x of rows) {
    if (x.rel === "inside" && x.r !== null) problems.push(`영역 안에 다 든 그리기가 결과에 남음(${x.o.width}×${x.o.height})`);
    if (x.rel === null && x.r === null && removed.has(x.o)) problems.push(`영역과 만나지 않는 그리기가 결과에서 사라짐(${x.o.width}×${x.o.height})`);
    if (x.rel !== null && x.r === null) { affected.push(x.o.row); if (x.rel === "partial") skipBoxes.push(page(x.o.transform)); }
  }
  for (const w of rewrites) {
    const o = w.origin;
    if (!w.unchanged) affected.push(o.row); // 그대로 둔 그리기는 원래 그림을 계속 그린다(검토 I5)
    for (const c of w.cells) skipBoxes.push(toPage(cellBox(o.transform, o.width, o.height, c), g.box));
    if (w.cls.lossy) lossyBoxes.push(page(o.transform));
  }
  for (const a of open.filter((x) => x.kind === "inline-full")) {
    const hit = rows.filter((x) => x.cls.inline && boxInside(paintBox(x.o.transform), a.user));
    inlineFull.push({ inlines: hit.length, kept: hit.filter((x) => x.r !== null).length });
  }
  const wholeCounted = rows.filter((x) => x.rel === "partial" && x.r === null).length;
  return { rows: rows.map(({ o, rel, cls, r }) => ({ inForm: o.inForm, formDepth: o.formDepth, formRun: o.formRun, rel, cls, paired: r !== null, row: o.row })), rewrites, problems, inlineFull, wholeCounted, affected: affected.filter(Boolean), skipBoxes, lossyBoxes };
}
