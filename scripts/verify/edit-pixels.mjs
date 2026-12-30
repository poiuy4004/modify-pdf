// 편집 열 검증의 poppler 화소 비교(스펙 6.2 "보이는 것 = 저장되는 것", 결정 P3 rotate-check = unrotate-compare).
// 결과의 쪽마다 "화면이 그 자리에 보여 주는 쪽"(원본 파일의 그 쪽)과 화소를 비교한다:
//  - 더한 회전이 없는 쪽: 결과 파일 그대로 ↔ 원본 쪽
//  - 더한 회전이 있는 쪽: 결과의 /Rotate 를 원본 값으로 되돌린 사본(unrotated) ↔ 원본 쪽(/Rotate 값은 부르는 쪽이 따로 대조한다)
//  - 빈 쪽: 결과 그림에 잉크가 없어야 한다
// 큰 문서에서 쪽마다 pdftoppm 을 띄우면 문서를 매번 다시 읽으므로, 결과 쪽을 CHUNK 장씩 묶어 범위로 그리고 비교한 뒤 지운다.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { POPPLER_DPI } from "./poppler.mjs";
import { diffPixels, inkPixels, readPpm } from "./raster.mjs";

const CHUNK = 40;
const TOOL_TIMEOUT_MS = 300_000;
const message = (e) => (e instanceof Error ? e.message : String(e));

/** path 의 first~last 쪽을 그려 Map(쪽 번호 → PPM 파일 경로)을 돌려준다. 실패하면 던진다 */
function renderRange(path, first, last, prefix, password, extra = []) {
  const args = [...(password ? ["-upw", password] : []), ...extra, "-r", String(POPPLER_DPI), "-f", String(first), "-l", String(last), path, prefix];
  const r = spawnSync("pdftoppm", args, { encoding: "utf8", timeout: TOOL_TIMEOUT_MS });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`pdftoppm 실패(${r.status ?? r.signal}): ${(r.stderr ?? "").trim().slice(0, 300)}`);
  const stem = `${basename(prefix)}-`;
  const files = new Map();
  for (const f of readdirSync(dirname(prefix))) {
    const m = f.startsWith(stem) && /-(\d+)\.ppm$/.exec(f);
    if (m) files.set(Number(m[1]), join(dirname(prefix), f));
  }
  return files;
}

/** 쪽 번호 목록을 이어진 구간으로 묶는다([3,4,5,9] → [[3,5],[9,9]]) */
export function runsOf(pages) {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const runs = [];
  for (const p of sorted) {
    const last = runs.at(-1);
    if (last && p === last[1] + 1) last[1] = p;
    else runs.push([p, p]);
  }
  return runs;
}

/** 원본 파일마다 필요한 쪽을 구간으로 그린다 → Map(파일 이름 → Map(쪽 → 경로)) */
function renderOriginals(chunk, files, passwords, workDir) {
  const out = new Map();
  for (const key of new Set(chunk.filter((p) => p.kind === "source").map((p) => p.file))) {
    const want = chunk.filter((p) => p.file === key).map((p) => p.filePage);
    const pages = new Map();
    runsOf(want).forEach(([a, b], i) => {
      for (const [n, f] of renderRange(files[key], a, b, join(workDir, `o-${out.size}-${i}`), passwords[key])) pages.set(n, f);
    });
    out.set(key, pages);
  }
  return out;
}

function readImage(path) {
  if (!path) throw new Error("그림 파일이 없음");
  return readPpm(new Uint8Array(readFileSync(path)));
}

/** 쪽 하나의 판정. 빈 쪽은 잉크 0, 그 밖은 원본 그림과 화소 비교 */
function judgePage(p, originals, resultImgs, unrotImgs) {
  try {
    if (p.kind === "blank") {
      const ink = inkPixels(readImage(resultImgs.get(p.page)));
      return { same: ink === 0, blank: true, ink, ...(ink === 0 ? {} : { count: ink, bbox: [] }) };
    }
    const ia = readImage(originals.get(p.file)?.get(p.filePage));
    const ib = readImage((p.rotated ? unrotImgs : resultImgs).get(p.page));
    return { ...diffPixels(ia, ib), ink: inkPixels(ia), viaUnrotated: p.rotated };
  } catch (e) {
    return { same: false, error: message(e) };
  }
}

/**
 * plan: [{ page(결과 쪽, 1부터), kind: "source"|"blank", file, filePage, rotated }]
 * → [{ page, poppler }]. result·unrotated: 결과·되돌린 사본 경로, resultPassword: 결과의 열기 암호(되돌린 사본은 암호 없음)
 */
/**
 * 링크를 지운 저장(links-removed)에서 다른 쪽을 주석 없이(-hide-annotations) 다시 그려 본다. 같으면 차이는 지운 링크의 테두리뿐이다 —
 * 스펙 5.2 대로 링크 주석을 지우면 테두리가 있는 링크는 그림이 바뀐다(조정자 결정으로 받아들인 한계). 그 쪽은 같음으로 두되 linkBorderOnly 로 표시해
 * 보고서에 따로 센다. 주석을 숨긴 비교는 다른 주석의 차이도 가리므로 링크를 지운 저장에서, 처음 비교가 다른 쪽에만 쓴다.
 */
function recheckWithoutAnnots(p, poppler, files, passwords, result, unrotated, resultPassword, dir) {
  try {
    const hide = ["-hide-annotations"];
    const ia = readImage(renderRange(files[p.file], p.filePage, p.filePage, join(dir, "ha"), passwords[p.file], hide).get(p.filePage));
    const target = p.rotated ? unrotated : result;
    const ib = readImage(renderRange(target, p.page, p.page, join(dir, "hb"), p.rotated ? null : resultPassword, hide).get(p.page));
    const again = diffPixels(ia, ib);
    return again.same ? { ...poppler, same: true, linkBorderOnly: true, firstCount: poppler.count } : poppler;
  } catch {
    return poppler;
  }
}

export function comparePlanPoppler({ plan, files, passwords, result, unrotated, resultPassword, workDir, linksRemoved = false }) {
  const pages = [];
  for (let i = 0; i < plan.length; i += CHUNK) {
    const chunk = plan.slice(i, i + CHUNK);
    const dir = join(workDir, "px");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    try {
      const first = chunk[0].page;
      const last = chunk.at(-1).page;
      const resultImgs = renderRange(result, first, last, join(dir, "r"), resultPassword);
      const unrotImgs = chunk.some((p) => p.rotated) && unrotated ? renderRange(unrotated, first, last, join(dir, "u"), null) : new Map();
      const originals = renderOriginals(chunk, files, passwords, dir);
      for (const p of chunk) {
        let poppler = judgePage(p, originals, resultImgs, unrotImgs);
        if (linksRemoved && p.kind === "source" && poppler.same === false && !poppler.error && !poppler.sizeMismatch) {
          poppler = recheckWithoutAnnots(p, poppler, files, passwords, result, unrotated, resultPassword, dir);
        }
        pages.push({ page: p.page, poppler });
      }
    } catch (e) {
      for (const p of chunk) if (!pages.some((x) => x.page === p.page)) pages.push({ page: p.page, poppler: { same: false, error: message(e) } });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return pages;
}
