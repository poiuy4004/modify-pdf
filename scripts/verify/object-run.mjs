// 3단계 검증(과제 19)의 문서 하나 준비: 앱과 같은 요청을 엔진 세션에 — 열기 → 첫·가운데·끝 쪽에 개체 묶음(object-bundle.mjs) →
// 표지를 넣고 미리보기·저장(대조) → 표지 지우기 → 저장(개체 저장)·개체 없는 다시 쓰기. 검사(object-criteria*.mjs)가 받는 ctx 를 만든다.
// 감쌀 수 없는 쪽(content-unwrappable, 설계 결정 12)은 거절이 맞는 동작이라 그 쪽을 빼고(이유와 함께 기록) 다음 쪽으로 넘어간다.
// object-child.mjs(검사)·object-mutations.mjs(대조 변형)가 함께 쓴다.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeRotation, pageSpaceSize } from "../../src/core/coords.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { addObjects, removeObjects } from "../../src/core/object-ops.ts";
import { pageBundle } from "./object-bundle.mjs";
import { photoJpeg, strokePng, toPayload } from "./object-images.mjs";
import { markerItems, markerNeedles, markerSpec } from "./object-markers.mjs";
import { addJpegMetadata, addPngMetadata, metadataMarkers } from "./object-metadata.mjs";
import { engineSession } from "./object-session.mjs";
import { poppler } from "./edit-checks.mjs";

export const message = (e) => (e instanceof Error ? e.message : String(e));
const fnv = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** 첫·가운데·끝 쪽(겹치면 하나)과 묶음 차례 k */
function chosenPages(n) {
  const picks = [[0, 0], [Math.floor((n - 1) / 2), 1], [n - 1, 2]];
  const seen = new Set();
  return picks.filter(([i]) => !seen.has(i) && seen.add(i));
}

/** 쪽마다 묶음을 하나씩 더해 미리보기로 확인한다 — 감쌀 수 없는 쪽은 빼고 기록 */
async function placeBundles(session, state, info, measure) {
  const pages = [];
  const refused = [];
  for (const [index, k] of chosenPages(state.order.length)) {
    const id = state.order[index];
    const g = { ...info.pages[index], rotation: normalizeRotation(info.pages[index].rotation) };
    const b = await pageBundle({ page: index, k, size: pageSpaceSize(g), assets: { photo: "img-photo", signature: "img-sign" }, measure });
    const next = addObjects(state, id, b.items);
    try {
      await session.preview(next, id, true);
    } catch (e) {
      if (e.code !== "content-unwrappable") throw e;
      refused.push({ page: index + 1, code: e.code });
      continue;
    }
    state = next;
    pages.push({ id, index, k, g, items: b.items, texts: b.texts, note: b.note, probe: b.probe });
  }
  return { state, pages, refused };
}

/**
 * job: { path, password, name, workDir }. 돌려주는 것: { skip, refused?, allowed? } 또는 { ctx, base, placed, saved }.
 * ctx 는 object-criteria.mjs 머리말의 꼴(+ popplerText(bytes, page?) — 결과를 파일로 써 pdftotext 한 글. page 를 주면 그 쪽만)
 */
export async function prepareDoc(job) {
  const session = engineSession();
  const originalBytes = new Uint8Array(readFileSync(job.path));
  let info;
  try {
    info = await session.open("base", originalBytes, job.password);
  } catch (e) {
    return { skip: `엔진이 열지 못함(${message(e)})` };
  }
  const meta = metadataMarkers(fnv(job.name).toString(36));
  session.putImage("img-photo", await toPayload(addJpegMetadata(photoJpeg(), meta)));
  session.putImage("img-sign", await toPayload(addPngMetadata(strokePng(), meta)));
  const measure = (input) => session.layoutText(input);
  const base = createDocState({ id: "base", name: job.name, byteLength: originalBytes.length, pageCount: info.pages.length });
  const placed = await placeBundles(session, base, info, measure);
  if (placed.pages.length === 0) return { skip: "개체를 넣을 수 있는 쪽이 없음(모두 감쌀 수 없음)", refused: placed.refused, allowed: true };
  return finish(job, { session, base, placed, originalBytes, meta, measure });
}

/** 표지를 넣고(대조 저장) 지운 뒤 저장한다 */
async function finish(job, { session, base, placed, originalBytes, meta, measure }) {
  const spec = markerSpec(fnv(job.name));
  const first = placed.pages[0];
  const markers = await markerItems(spec, pageSpaceSize(first.g), session, measure);
  const marked = addObjects(placed.state, first.id, markers);
  await session.preview(marked, first.id);
  await session.preview(marked, first.id, true);
  const control = await session.build(marked);
  const needles = await markerNeedles(control.bytes, job.password, first.index, spec);
  const state = removeObjects(marked, markers.map((m) => m.id));
  const saved = await session.build(state);
  const bare = await session.build(base, true);
  const paths = { saved: join(job.workDir, "saved.pdf"), bare: join(job.workDir, "bare.pdf") };
  writeFileSync(paths.saved, saved.bytes);
  writeFileSync(paths.bare, bare.bytes);
  const ctx = {
    session, state, pages: placed.pages, workDir: job.workDir, password: job.password ?? null, originalBytes,
    saved: { bytes: saved.bytes, path: paths.saved }, bare: { bytes: bare.bytes, path: paths.bare }, original: { path: job.path, password: job.password ?? null },
    leftover: { needles, extra: Object.values(meta) },
  };
  ctx.popplerText = (bytes, page = null) => {
    const p = join(job.workDir, "stage2.pdf");
    writeFileSync(p, bytes);
    const range = page === null ? [] : ["-f", String(page), "-l", String(page)];
    return poppler("pdftotext", [...(ctx.password ? ["-upw", ctx.password] : []), ...range, p, "-"]).stdout;
  };
  return { ctx, base, placed, saved };
}
