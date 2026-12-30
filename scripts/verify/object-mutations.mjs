// 3단계 검증(과제 19 Step 4)의 대조 변형: 검사가 실제로 잡는지 결과를 일부러 망가뜨려 본다. 자식 프로세스로 돈다(표준 출력 마지막 줄 JSON).
// 입력: argv[2] 의 JSON { path, name, workDir }(암호 없는 문서 — 변형을 pdf-lib 로 다시 저장한다). 변형마다 원래 검사가 PASS 인 것을 먼저 본다.
//  ① 미리보기 바이트에서 색 표본 사각형의 채움 색을 바꾼다 → 검사 1(화면 = 저장) FAIL
//  ② 개체 저장의 원래 내용 스트림 하나에 공백 한 바이트를 붙인다 → 검사 2(원래 내용 불변) FAIL
//  ③ 지운 표지 글(글리프 16진 Tj)을 아무도 가리키지 않는 스트림 객체로 남긴다 → 검사 4(지운 것은 없다) FAIL
//  ④ 저장된 사각형을 1 단위 옮긴다(object-coords.mjs {"shift":1}) → 검사 6(좌표) FAIL
//  ⑤ 글 편집을 더한 상태(4단계 A 기준 10)에서 저장만 글 편집 없이 한다 → 그 상태의 검사 1(화면 = 저장) FAIL
//  ⑥ 글 편집을 더한 저장의 원래 내용 스트림 끝에 고친 줄 상자 밖(쪽 왼쪽 아래 5pt)을 칠하는 연산을 붙인다 → 그 상태의 검사 2(원래 내용 불변) FAIL
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "@cantoo/pdf-lib";
import { colorOps } from "../../src/engine/content-ops.ts";
import { PROBE_RGB, hexColor } from "./object-bundle.mjs";
import { checkOriginal, checkScreen } from "./object-criteria.mjs";
import { checkLeftovers } from "./object-criteria2.mjs";
import { editContents, fromLatin1, latin1 } from "./object-pdf.mjs";
import { lineContext } from "./object-lines.mjs";
import { message, prepareDoc } from "./object-run.mjs";

const job = JSON.parse(process.argv[2]);

/** ① 미리보기(쪽 하나짜리 PDF)의 스트림에서 색 표본의 채움 색 연산을 다른 색으로 */
async function recolor(bytes) {
  const [from, to] = [colorOps(hexColor(PROBE_RGB), false), colorOps("#ff0000", false)];
  let hits = 0;
  const out = await editContents(bytes, 0, (list) => list.map((b) => {
    const t = latin1(b);
    if (!t.includes(from)) return b;
    hits++;
    return fromLatin1(t.replaceAll(from, to));
  }));
  if (hits === 0) throw new Error("미리보기에서 색 표본의 채움 색 연산을 찾지 못함(변형이 헛돎)");
  return out;
}

/** 개체 저장을 바꾼 바이트로 갈아 끼운 ctx(파일도 다시 쓴다) */
function withSaved(ctx, bytes) {
  const path = join(ctx.workDir, "mutated.pdf");
  writeFileSync(path, bytes);
  return { ...ctx, saved: { bytes, path } };
}

/** ⑤ 글 편집을 더한 상태의 화면=저장이 글 편집을 빠뜨린 저장을 잡는가 */
async function lineMutation(ctx, base) {
  const name = "⑤ 글 편집을 뺀 저장 → 글 편집을 더한 상태의 검사 1";
  const made = await lineContext(ctx, base);
  if (made === null) return { name, before: "NONE", after: "NONE", reason: "고칠 수 있는 줄 없음", caught: false };
  const before = (await checkScreen(made.lctx)).status;
  let after;
  try { after = await checkScreen(withSaved(made.lctx, (await ctx.session.build(ctx.state)).bytes)); } catch (e) { after = { status: "ERROR", reason: message(e) }; }
  return { name, before, after: after.status, reason: after.reason?.slice(0, 200) ?? null, caught: before === "PASS" && after.status === "FAIL" };
}

/** ⑥ 글 편집을 더한 상태의 검사 2 가 고친 줄 상자 밖 변화를 여전히 잡는가(넓힌 checkOriginal — 줄 상자만 뺀다) */
async function lineOutsideMutation(ctx, base) {
  const name = "⑥ 글 편집 저장의 줄 상자 밖을 칠하기 → 글 편집을 더한 상태의 검사 2";
  const made = await lineContext(ctx, base);
  if (made === null) return { name, before: "NONE", after: "NONE", reason: "고칠 수 있는 줄 없음", caught: false };
  const before = (await checkOriginal(made.lctx)).status;
  const paint = new TextEncoder().encode("\nq 0 g 0 0 5 5 re f Q\n");
  let after;
  try {
    after = await checkOriginal(withSaved(made.lctx, await editContents(made.lctx.saved.bytes, made.page.index, (list) => list.map((b, j) => (j === Math.min(1, list.length - 1) ? new Uint8Array([...b, ...paint]) : b)))));
  } catch (e) { after = { status: "ERROR", reason: message(e) }; }
  return { name, before, after: after.status, reason: after.reason?.slice(0, 200) ?? null, caught: before === "PASS" && after.status === "FAIL" };
}

async function mutations(ctx) {
  const out = [];
  const record = async (name, check, mutated) => {
    const before = (await check(ctx)).status;
    let after;
    try { after = await check(await mutated()); } catch (e) { after = { status: "ERROR", reason: message(e) }; }
    out.push({ name, before, after: after.status, reason: after.reason, caught: before === "PASS" && after.status === "FAIL" });
  };
  await record("① 미리보기의 개체 색 바꾸기 → 검사 1", checkScreen, async () => ({
    ...ctx, session: { ...ctx.session, preview: async (...a) => { const r = await ctx.session.preview(...a); return { ...r, bytes: await recolor(r.bytes) }; } },
  }));
  const first = ctx.pages[0].index;
  await record("② 원래 내용 스트림에 공백 한 바이트 → 검사 2", checkOriginal, async () =>
    withSaved(ctx, await editContents(ctx.saved.bytes, first, (list) => list.map((b, j) => (j === 1 ? new Uint8Array([...b, 0x20]) : b)))));
  await record("③ 지운 표지 글을 쓰지 않는 스트림으로 남기기 → 검사 4", checkLeftovers, async () => {
    const doc = await PDFDocument.load(ctx.saved.bytes, { updateMetadata: false });
    doc.context.register(doc.context.flateStream(`BT /F1 12 Tf <${ctx.leftover.needles.hexes[0]}> Tj ET`));
    return withSaved(ctx, await doc.save({ useObjectStreams: false }));
  });
  return out;
}

/** ④ 좌표: object-coords.mjs 를 변형 없이·1 단위 옮겨 두 번 돌린다 */
function coordsMutation() {
  const run = (arg) => {
    const r = spawnSync(process.execPath, [join(import.meta.dirname, "object-coords.mjs"), arg], { encoding: "utf8", maxBuffer: 1 << 26 });
    try { return JSON.parse(r.stdout.trim().split("\n").at(-1)); } catch { return { status: "ERROR", reason: (r.stderr ?? "").slice(0, 300) }; }
  };
  const [before, after] = [run("{}"), run('{"shift":1}')];
  return { name: "④ 저장된 사각형을 1 단위 옮기기 → 검사 6", before: before.status, after: after.status, reason: after.reason?.slice(0, 200) ?? null, caught: before.status === "PASS" && after.status === "FAIL" };
}

async function main() {
  const prepared = await prepareDoc({ ...job, password: null });
  if (prepared.skip) throw new Error(`변형할 문서를 준비하지 못함: ${prepared.skip}`);
  const list = [...(await mutations(prepared.ctx)), coordsMutation(), await lineMutation(prepared.ctx, prepared.base), await lineOutsideMutation(prepared.ctx, prepared.base)];
  process.stdout.write(`${JSON.stringify({ doc: job.name, mutations: list, allCaught: list.every((m) => m.caught) })}\n`);
}

main().catch((e) => process.stdout.write(`${JSON.stringify({ fail: `대조 변형 오류: ${e instanceof Error ? e.stack : e}` })}\n`));
