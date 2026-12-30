// 5단계 A 과제 12: verify:images 에서 문서 하나를 맡는 자식 프로세스(문서마다 새로 띄워 끝날 때 메모리를 모두 돌려준다 — object-child.mjs 와 같다).
// 입력: argv[2] 의 JSON { path, password, name, workDir }. 출력: 표준 출력 마지막 줄에 JSON 한 줄.
// 흐름: 열기 → 정규화(앱과 같다) → 쪽마다 image-draws(시간 기록 — 스펙 9.2) → 고르기(image-pick.mjs, 그림 객체별 그리기 수는 image-usage.mjs) → 그림 편집 없는 다시 쓰기(bare)
// → 고른 그리기마다 편집(image-run.mjs — 앱과 같은 판정 길)·미리보기(시간 기록)·저장 → 기준 ①~⑥(image-checks.mjs). ⑦ 은 부모가 기록만 한다.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeRotation } from "../../src/core/coords.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { imageEditOf } from "../../src/core/image-edits.ts";
import { checkGone, checkOtherPages, checkOutside, checkReplaceFit, checkReread, checkScreenSave } from "./image-checks.mjs";
import { CRITERIA, combine, stats, verdict } from "./image-criteria.mjs";
import { pickDraws } from "./image-pick.mjs";
import { buildPickState } from "./image-run.mjs";
import { normalizeOrSkip } from "./image-open.mjs";
import { imageUsage } from "./image-usage.mjs";
import { photoJpeg, toPayload } from "./object-images.mjs";
import { openLib } from "./object-pdf.mjs";
import { engineSession } from "./object-session.mjs";

/** image-draws 를 재는 쪽 수 상한(앞에서부터 — 큰 문서에서 자식 시간 제한 안에 들게. 고르기도 이 쪽들에서만) */
const TIMED_PAGES = 100;

const job = JSON.parse(process.argv[2]);
const message = (e) => (e instanceof Error ? e.message : String(e));
const out = (result) => process.stdout.write(`${JSON.stringify({ ...result, selfRss: process.resourceUsage().maxRSS * 1024 })}\n`);

/** 쪽마다 image-draws(앞 TIMED_PAGES 쪽). 첫 요청은 선반을 여는 값이 들어 따로 적는다 */
async function listPages(session, count) {
  const pages = [], times = [], blocks = {};
  for (let i = 0; i < Math.min(count, TIMED_PAGES); i++) {
    const t0 = performance.now();
    const list = await session.imageDraws("base", i);
    times.push(performance.now() - t0);
    if (list.block) blocks[list.block] = (blocks[list.block] ?? 0) + 1;
    else pages.push({ index: i, draws: list.draws });
  }
  return { pages, blocks, perf: { first: times[0] ?? null, all: stats(times), rest: stats(times.slice(1)), times: times.map((t) => Math.round(t * 10) / 10) } };
}

/** 읽지 못한 쪽이 있으면 "그 그리기뿐"을 믿을 수 없다 — 그리기 수 1 을 모름으로 바꾼다(remove-only 를 고르지 않게) */
function trustedUsage(doc) {
  const { usage, unread } = imageUsage(doc);
  if (unread > 0) for (const [ref, n] of usage) if (n === 1) usage.delete(ref);
  return { usage, unread };
}

/** 고를 그리기가 없을 때의 까닭 — 앞 TIMED_PAGES 쪽만 보았으면 그렇게 적는다(과제 12 수정 1) */
function skipReason(draws, pageCount) {
  if (draws > 0) return "고를 수 있는 그리기 없음(모두 퇴화)";
  return pageCount > TIMED_PAGES ? `앞 ${TIMED_PAGES}쪽(전체 ${pageCount}쪽)에 그림 그리기 없음 — 그 뒤 쪽은 보지 않음` : "그림 그리기 없음";
}

/** 고른 그리기 하나: 편집 상태 → 미리보기(시간) → 저장 → 결과 열기 */
async function runPick(ctx, pick) {
  const { session, base, info } = ctx;
  const id = base.order[pick.index];
  const p = base.pages[id];
  const list = ctx.pages.find((x) => x.index === pick.index).draws;
  const rotation = normalizeRotation(info.pages[pick.index].rotation + p.rotation);
  const g = { ...info.pages[pick.index], rotation };
  const t = { session, id, p, index: pick.index, info: list.find((d) => d.draw === pick.draw), rotation, box: g.box, g, list, photo: ctx.photo };
  const made = await buildPickState(t, base, pick.kind);
  const edit = imageEditOf(made.state, id, pick.draw);
  if (edit === undefined) return { kind: pick.kind, t, edit, ...made };
  const t0 = performance.now();
  const preview = (await session.preview(made.state, id)).bytes;
  const previewMs = performance.now() - t0;
  const built = await session.build(made.state);
  const path = join(job.workDir, `edited-${pick.kind}.pdf`);
  writeFileSync(path, built.bytes);
  return { kind: pick.kind, t, edit, ...made, preview, previewMs, built: { bytes: built.bytes, path, detail: built.detail }, doc: await openLib(built.bytes, ctx.password) };
}

/** 그 그리기에 맞는 기준만 잰다(③ 지우기, ④ 갈기). 받아진 편집이 없으면 ② FAIL 하나 */
async function judgePick(ctx, run) {
  if (run.edit === undefined) return { c2: verdict("FAIL", `편집이 하나도 받아지지 않음: ${run.steps.map((s) => s.why).join(", ")}`) };
  const c = {};
  const check = async (key, fn) => { try { c[key] = await fn(); } catch (e) { c[key] = verdict("FAIL", `검사 오류: ${message(e)}`); } };
  await check("c1", () => checkOutside(ctx, run));
  await check("c2", () => checkReread(ctx, run));
  if (run.kind.startsWith("remove")) await check("c3", () => checkGone(ctx, run));
  if (run.kind === "replace") await check("c4", () => checkReplaceFit(ctx, run));
  await check("c5", () => checkScreenSave(ctx, run));
  await check("c6", () => checkOtherPages(ctx, run));
  return c;
}

/** 그림 편집 없는 다시 쓰기(①·③·⑥ 의 기준)와 갈기용 그림을 준비한 ctx */
async function prepare(session, base, info, original, listed) {
  const password = job.password ?? null;
  const bare = await session.build(base, true);
  const barePath = join(job.workDir, "bare.pdf");
  writeFileSync(barePath, bare.bytes);
  const payload = await toPayload(photoJpeg());
  session.putImage("img-replace", payload);
  return {
    session, base, info, password, workDir: job.workDir, pages: listed.pages,
    photo: { asset: "img-replace", width: payload.width, height: payload.height },
    original: { doc: original },
    bare: { bytes: bare.bytes, path: barePath, doc: await openLib(bare.bytes, password), glyphs: new Map() },
  };
}

async function main() {
  const session = engineSession();
  const bytes = new Uint8Array(readFileSync(job.path));
  let info;
  try { info = await session.open("base", bytes, job.password); } catch (e) { return out({ skip: `엔진이 열지 못함(${message(e)})` }); }
  // 앱처럼 연 직후 정규화본을 받는다(editable-source.ts) — 안 하면 첫 미리보기가 문서 전체 정규화를 떠안아 앱에 없는 시간을 잰다(스펙 9.2 성능 후속).
  // 정규화가 실패하면 앱은 보기 전용으로 연다 — 자식이 죽지 않고 SKIP(최종 검토 앱 M6)
  const unnormalized = await normalizeOrSkip(session, "base");
  if (unnormalized !== null) return out(unnormalized);
  const base = createDocState({ id: "base", name: job.name, byteLength: bytes.length, pageCount: info.pages.length });
  const listed = await listPages(session, info.pages.length);
  const draws = listed.pages.reduce((s, p) => s + p.draws.length, 0);
  const original = await openLib(bytes, job.password ?? null);
  const { usage, unread } = trustedUsage(original);
  const picks = pickDraws(listed.pages, usage);
  const head = { pageCount: info.pages.length, timedPages: Math.min(info.pages.length, TIMED_PAGES), draws, blocks: listed.blocks, unreadForUsage: unread, perf: { imageDraws: listed.perf } };
  if (picks.length === 0) return out({ ...head, skip: skipReason(draws, info.pages.length), picks: [] });
  const ctx = await prepare(session, base, info, original, listed);
  const rows = [], previewMs = [], judgeMs = [];
  for (const pick of picks) {
    const run = await runPick(ctx, pick);
    if (run.previewMs !== undefined) previewMs.push(run.previewMs);
    judgeMs.push(...run.judgeMs);
    const ref = run.t.info.ref;
    rows.push({ ...pick, page: pick.index + 1, name: run.t.info.name, ref, uses: usage.get(ref) ?? null, abilities: run.t.info.abilities, clip: run.t.info.clip.kind, steps: run.steps.map(({ step, ok, why, expect }) => ({ step, ok, why, expect })), shared: run.shared, criteria: await judgePick(ctx, run) });
  }
  const criteria = Object.fromEntries(CRITERIA.map((k) => [k, combine(rows.map((r) => r.criteria[k]).filter(Boolean))]));
  out({ ...head, picks: rows, criteria, perf: { ...head.perf, preview: { ...stats(previewMs), times: previewMs.map((t) => Math.round(t * 10) / 10) }, judge: stats(judgeMs) } });
}

main().catch((e) => out({ fail: `검증 자식 프로세스 오류: ${e instanceof Error ? e.stack : e}` }));
