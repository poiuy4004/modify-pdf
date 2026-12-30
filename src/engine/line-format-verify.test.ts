// 서식 뒤 확인(4단계 B 과제 3 — 계획 D10 ①~⑥, 검사 F4): 잘못된 계획을 흉내 낸 C2 를 직접 넣어 그 줄을 알리는지 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { readGlyphs, type PageRead } from "./line-glyphs.ts";
import { groupLines } from "./line-group.ts";
import { formatOverflows, verifyFormats, type FormatTarget } from "./line-format-verify.ts";
import { scanSpan } from "./line-format-span.ts";
import { planFormat } from "./line-format-plan.ts";
import { applyPatches } from "./line-patch.ts";
import { textOf } from "./test-support/line-docs.ts";
import type { PageModel } from "./line-apply.ts";
import { BOLD_STROKE_EM } from "./line-limits.ts";
import { fmt } from "./content-ops.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, D: 600 }, 32, 126);
const fonts = (c: Parameters<Parameters<typeof lineDoc>[1]>[0]) => ({ F1: simpleFont(c, { widths: W }) });
const bytes = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
/** 위 줄 "AB"(서식 줄, line 0)와 아래 줄 "CD" */
const top = (body: string) => `BT /F1 10 Tf 100 700 Td ${body} ET`;
const BOTTOM = "BT /F1 10 Tf 100 600 Td (CD) Tj ET";
const RED_FILL = "DeviceRGB|rg 1 0 0";
const target = (over: Partial<FormatTarget> = {}): FormatTarget => ({ line: 0, first: 0, last: 1, format: { color: "#ff0000" }, expectFill: RED_FILL, ...over });

/** C1 = 원본 문서, C2 = 같은 자원으로 읽은 다른 내용 */
async function pair(c1: string, c2: string, gs?: Record<string, Record<string, unknown>>): Promise<{ m: PageModel; c1: PageRead; c2: PageRead }> {
  const doc = await lineDoc([c1], fonts);
  if (gs !== undefined) doc.getPage(0).node.Resources()!.set(PDFName.of("ExtGState"), doc.context.obj(gs as never));
  const m = await modelOf(doc);
  const c2read = readGlyphs(bytes(c2), m.deps.res);
  assert.ok(c2read !== null);
  return { m, c1: m.read, c2: c2read };
}
async function check(c1: string, c2: string, targets: readonly FormatTarget[] = [target()], gs?: Record<string, Record<string, unknown>>) {
  const p = await pair(c1, c2, gs);
  return verifyFormats(p.c1, p.c2, groupLines(p.c1), targets);
}

const C1 = `${top("(AB) Tj")} ${BOTTOM}`;

test("바른 색 계획은 통과한다", async () => {
  assert.deepEqual(await check(C1, `${top("1 0 0 rg (AB) Tj 0 g")} ${BOTTOM}`), { ok: true });
});

test("① 글자 하나를 지우는 패치는 걸린다(글자 수)", async () => {
  assert.deepEqual(await check(C1, `${top("1 0 0 rg (A) Tj 0 g")} ${BOTTOM}`), { ok: false, line: 0 });
});

test("① 글자가 늘어난 C2 도 걸린다(앞 글자가 모두 같아도)", async () => {
  assert.deepEqual(await check(C1, `${top("1 0 0 rg (AB) Tj 0 g")} ${BOTTOM} BT /F1 10 Tf 100 500 Td (A) Tj ET`), { ok: false, line: 0 });
});

test("② 줄 밖 원점을 옮기는 Td 는 걸린다", async () => {
  assert.deepEqual(await check(C1, `${top("1 0 0 rg (AB) Tj 0 g")} BT /F1 10 Tf 100.01 600 Td (CD) Tj ET`), { ok: false, line: 0 });
});

test("③ 색 줄 안 글자의 원점이 옮겨지면 걸린다", async () => {
  assert.deepEqual(await check(C1, `${top("1 0 0 rg (A) Tj 1 0 Td (B) Tj 0 g")} ${BOTTOM}`), { ok: false, line: 0 });
});

test("④ 서식 줄의 채움 지문이 기대와 다르면 걸린다", async () => {
  assert.deepEqual(await check(C1, `${top("0 1 0 rg (AB) Tj 0 g")} ${BOTTOM}`), { ok: false, line: 0 });
  assert.deepEqual(await check(C1, `${top("1 0 0 rg (A) Tj 0 g (B) Tj")} ${BOTTOM}`), { ok: false, line: 0 }); // 줄 끝 글자만 옛 색
});

test("④ 모드 2 줄은 획 색도 새 색이어야 한다", async () => {
  const c1 = `${top("2 Tr (AB) Tj 0 Tr")} ${BOTTOM}`;
  assert.deepEqual(await check(c1, `${top("2 Tr 1 0 0 rg 1 0 0 RG (AB) Tj 0 g 0 G 0 Tr")} ${BOTTOM}`), { ok: true });
  assert.deepEqual(await check(c1, `${top("2 Tr 1 0 0 rg (AB) Tj 0 g 0 Tr")} ${BOTTOM}`), { ok: false, line: 0 });
});

test("⑤ 줄 밖 글자의 색(채움·획)이 바뀌면 걸린다", async () => {
  assert.deepEqual(await check(C1, `${top("1 0 0 rg (AB) Tj")} ${BOTTOM}`), { ok: false, line: 0 }); // 되적기 없음
  assert.deepEqual(await check(C1, `${top("1 0 0 rg (AB) Tj 0 g 1 0 0 RG")} ${BOTTOM}`), { ok: false, line: 0 });
  // 장치 연산자 뒤의 sc 를 장치 연산자로 되적은 것은 같은 색으로 본다(printKey)
  const c1 = `0.5 g 0.25 sc ${C1}`;
  assert.deepEqual(await check(c1, `0.5 g 0.25 sc ${top("1 0 0 rg (AB) Tj 0.25 g")} ${BOTTOM}`), { ok: true });
});

test("⑥ 줄을 가르는 큰 TJ 는 걸린다", async () => {
  assert.deepEqual(await check(C1, `${top("1 0 0 rg [(A) -30000 (B)] TJ 0 g")} ${BOTTOM}`), { ok: false, line: 0 });
});

test("⑥ 서식 범위가 C1 의 한 줄과 꼭 맞지 않으면 걸린다(다시 묶은 줄 글 — 글자마다의 견주기로는 보이지 않는다)", async () => {
  const c1 = `${top("(AB) Tj")} BT /F1 10 Tf 100 600 Td (C) Tj ET`;
  const c2 = `${top("1 0 0 rg (AB) Tj")} BT /F1 10 Tf 100 600 Td (C) Tj 0 g ET`;
  assert.deepEqual(await check(c1, c2, [target({ last: 2 })]), { ok: false, line: 0 });
});

test("어긋난 줄 밖 글자는 그 앞에서 끝난 가장 가까운 서식 줄을 알린다", async () => {
  const c1 = `${top("(AB) Tj")} ${BOTTOM} BT /F1 10 Tf 100 500 Td (A) Tj ET`;
  const c2 = `${top("(AB) Tj")} 0 1 0 rg BT /F1 10 Tf 100 600 Td (CD) Tj 0 g ET BT /F1 10 Tf 100 500 Td (A) Tj ET`;
  const t = (line: number, first: number, last: number): FormatTarget => target({ line, first, last, format: { color: "#00ff00" }, expectFill: "DeviceRGB|rg 0 1 0" });
  assert.deepEqual(await check(c1, c2, [t(1, 2, 3)]), { ok: true });
  const wrong = `${top("(AB) Tj")} 0 1 0 rg BT /F1 10 Tf 100 600 Td (CD) Tj ET BT /F1 10 Tf 100 500 Td (A) Tj ET`;
  assert.deepEqual(await check(c1, wrong, [t(1, 2, 3)]), { ok: false, line: 1 });
  // 서식 줄이 여럿이면 어긋난 글자 앞에서 끝난 가장 가까운 줄(색 없는 서식 줄은 상태가 그대로여야 한다)
  assert.deepEqual(await check(c1, wrong, [target({ format: {}, expectFill: null }), t(1, 2, 3)]), { ok: false, line: 1 });
});

// ── 흉내 굵게(4단계 B 과제 4 — D10 ④⑤) ──

const BOLD = target({ format: { bold: true }, expectFill: null });
const bw = (size: number): string => fmt(BOLD_STROKE_EM * size);
const BOLD_C2 = `${top(`0 G ${bw(10)} w 1 j [] 0 d 2 Tr (AB) Tj 0 G 1 w 0 j [] 0 d 0 Tr`)} ${BOTTOM}`;

test("굵게: 바른 계획은 통과한다(굵게+색도)", async () => {
  assert.deepEqual(await check(C1, BOLD_C2, [BOLD]), { ok: true });
  const both = target({ format: { color: "#ff0000", bold: true } });
  const c2 = `${top(`1 0 0 rg 1 0 0 RG ${bw(10)} w 1 j [] 0 d 2 Tr (AB) Tj 0 g 0 G 1 w 0 j [] 0 d 0 Tr`)} ${BOTTOM}`;
  assert.deepEqual(await check(C1, c2, [both]), { ok: true });
});

test("굵게 줄 밖 글자의 w 가 바뀌면 실패(⑤)", async () => {
  const c2 = `${top(`0 G ${bw(10)} w 1 j [] 0 d 2 Tr (AB) Tj 0 G 0 j [] 0 d 0 Tr`)} ${BOTTOM}`; // w 되적기 없음
  assert.deepEqual(await check(C1, c2, [BOLD]), { ok: false, line: 0 });
});

test("굵게 줄의 mode 가 2 가 아니면 실패(④)", async () => {
  const c2 = `${top(`0 G ${bw(10)} w 1 j [] 0 d (AB) Tj 0 G 1 w 0 j [] 0 d`)} ${BOTTOM}`;
  assert.deepEqual(await check(C1, c2, [BOLD]), { ok: false, line: 0 });
});

test("굵게 줄의 획 굵기·이음·점선·획 색이 기대와 다르면 실패(④)", async () => {
  for (const head of [`0 G ${bw(12)} w 1 j [] 0 d 2 Tr`, `0 G ${bw(10)} w 0 j [] 0 d 2 Tr`, `0 G ${bw(10)} w 1 j [2] 0 d 2 Tr`, `1 0 0 RG ${bw(10)} w 1 j [] 0 d 2 Tr`]) {
    const c2 = `${top(`${head} (AB) Tj 0 G 1 w 0 j [] 0 d 0 Tr`)} ${BOTTOM}`;
    assert.deepEqual(await check(C1, c2, [BOLD]), { ok: false, line: 0 }, head);
  }
});

test("굵게 줄의 기대 획 굵기는 글자마다 C1 의 크기·글자 행렬로 셈한다(줄 안 Tf)", async () => {
  const c1 = `${top("(A) Tj /F1 12 Tf (B) Tj")} ${BOTTOM}`;
  const good = `${top(`0 G ${bw(10)} w 1 j [] 0 d 2 Tr (A) Tj /F1 12 Tf ${bw(12)} w (B) Tj 0 G 1 w 0 j [] 0 d 0 Tr`)} ${BOTTOM}`;
  assert.deepEqual(await check(c1, good, [BOLD]), { ok: true });
  const stale = `${top(`0 G ${bw(10)} w 1 j [] 0 d 2 Tr (A) Tj /F1 12 Tf (B) Tj 0 G 1 w 0 j [] 0 d 0 Tr`)} ${BOTTOM}`;
  assert.deepEqual(await check(c1, stale, [BOLD]), { ok: false, line: 0 });
});

test("굵게 줄에서 굵게가 바꾸지 않는 것(채움·불투명도·모드 밖 글자 상태)이 바뀌면 실패(④ — 과제 4 수정 1, 검토 I1)", async () => {
  const back = "0 G 1 w 0 j [] 0 d 0 Tr";
  const head = `0 G ${bw(10)} w 1 j [] 0 d 2 Tr`;
  // 채움이 바뀜(색 서식이 없는 굵게) — 줄 뒤에 되적어 줄 밖은 그대로
  assert.deepEqual(await check(C1, `${top(`1 0 0 rg ${head} (AB) Tj 0 g ${back}`)} ${BOTTOM}`, [BOLD]), { ok: false, line: 0 });
  // 불투명도가 바뀜(gs CA·ca 0.5 — 줄 뒤에 1 로 되돌려 줄 밖은 그대로)
  const gs = { H: { CA: 0.5, ca: 0.5 }, O: { CA: 1, ca: 1 } };
  assert.deepEqual(await check(C1, `${top(`/H gs ${head} (AB) Tj /O gs ${back}`)} ${BOTTOM}`, [BOLD], gs), { ok: false, line: 0 });
  // 모드 밖 글자 상태 하나(낱말 간격 — 공백 없는 줄이라 원점은 그대로)
  assert.deepEqual(await check(C1, `${top(`3 Tw ${head} (AB) Tj 0 Tw ${back}`)} ${BOTTOM}`, [BOLD]), { ok: false, line: 0 });
});

// ── 크기(4단계 B 과제 5 — D10 ②③④, F7, D11) ──

const SIZE = target({ format: { scale: 1.5 }, expectFill: null });
/** 같은 BT 안에서 큰 TJ 숫자로 떨어진 두 줄 "AB"·"CD"(뒤 줄 원점은 펜에 달렸다) */
const SAME_BT = top("[(AB) -30000 (CD)] TJ");
/** 계획기가 실제로 만든 크기 계획을 적용한 C2 원문 */
async function plannedSize(c1: string, format = SIZE.format): Promise<string> {
  const m = await modelOf(await lineDoc([c1], fonts));
  const sp = scanSpan(m.content, m.read, 0, 1, { color: false, bold: format.bold === true, size: true });
  assert.ok(sp.ok);
  const p = planFormat({ content: m.content, read: m.read, span: sp.span, format, kindOf: () => "other" });
  assert.ok(p.ok);
  return textOf(applyPatches(m.content, p.patches)).replace(/\n$/, "");
}

test("크기: 바른 계획은 통과한다(첫 글자 원점만 같고 뒤 글자는 밀린다 — ③)", async () => {
  const c2 = await plannedSize(SAME_BT);
  assert.equal(c2, `${top("/F1 15 Tf [(AB)] TJ /F1 10 Tf [600] TJ [ -30000 (CD)] TJ")}`);
  assert.deepEqual(await check(SAME_BT, c2, [SIZE]), { ok: true });
});

test("펜 보정을 빼면 ② 가 잡는다(F7 — 같은 BT 의 다음 줄 원점이 어긋난다)", async () => {
  const c2 = (await plannedSize(SAME_BT)).replace(" [600] TJ", "");
  assert.deepEqual(await check(SAME_BT, c2, [SIZE]), { ok: false, line: 0 });
});

test("③ 크기 줄도 첫 글자 원점은 같아야 한다", async () => {
  // 첫 글자를 1.5pt 민 C2(−100 이 15pt 로 실행) — 펜 보정은 그만큼 더해 줄 밖은 그대로(② 는 통과)
  const c2 = top("/F1 15 Tf [-100 (AB)] TJ /F1 10 Tf [750] TJ [ -30000 (CD)] TJ");
  assert.deepEqual(await check(SAME_BT, c2, [SIZE]), { ok: false, line: 0 });
});

test("④ 크기 줄 글자의 크기는 쓴 문자열을 다시 읽은 값과 같아야 한다", async () => {
  // 15.0001 로 쓰고 펜 보정도 그 값으로 맞춘 C2 — 원점은 모두 맞고 크기만 다르다
  const c2 = top("/F1 15.0001 Tf [(AB)] TJ /F1 10 Tf [600.012] TJ [ -30000 (CD)] TJ");
  assert.deepEqual(await check(SAME_BT, c2, [SIZE]), { ok: false, line: 0 });
});

test("굵게 + 크기: 기대 획 굵기는 배율을 건 크기로(④)", async () => {
  const format = { bold: true, scale: 1.5 } as const;
  const t = target({ format, expectFill: null });
  const c2 = await plannedSize(SAME_BT, format);
  assert.match(c2, new RegExp(` ${bw(15).replace(".", "\\.")} w `));
  assert.deepEqual(await check(SAME_BT, c2, [t]), { ok: true });
  assert.deepEqual(await check(SAME_BT, c2.replace(` ${bw(15)} w `, ` ${bw(10)} w `), [t]), { ok: false, line: 0 });
});

test("formatOverflows: C2 의 끝 글자가 같은 기준선 다음 줄 첫 글자(원본 자리)나 쪽을 넘으면 참(D11 — A 의 넘침과 같은 규칙)", async () => {
  // "AB"(100~112)와 같은 기준선의 "CD"(130 — 틈 18pt 라 다른 줄)
  const c1 = `${top("(AB) Tj")} BT /F1 10 Tf 130 700 Td (CD) Tj ET`;
  const m = await modelOf(await lineDoc([c1], fonts));
  assert.equal(m.lines.length, 2);
  const at = (c2: string) => formatOverflows(m, readGlyphs(bytes(c2), m.deps.res)!, 0, 1);
  assert.equal(at(c1), false);
  assert.equal(at(`${top("/F1 20 Tf (AB) Tj /F1 10 Tf [1200] TJ")} BT /F1 10 Tf 130 700 Td (CD) Tj ET`), false); // 끝 124
  assert.equal(at(`${top("/F1 30 Tf (AB) Tj /F1 10 Tf [2400] TJ")} BT /F1 10 Tf 130 700 Td (CD) Tj ET`), true); // 끝 136
  // 쪽 경계(612): 다음 줄이 없는 쪽에서
  const edge = top("(AB) Tj").replace("100 700 Td", "590 700 Td");
  const e = await modelOf(await lineDoc([edge], fonts));
  const reach = (c2: string) => formatOverflows(e, readGlyphs(bytes(c2), e.deps.res)!, 0, 1);
  assert.equal(reach(edge), false);
  assert.equal(reach(edge.replace("(AB) Tj", "/F1 20 Tf (AB) Tj")), true); // 590 + 24 = 614
});

test("⑥ 의 이어짐(joined)은 크기 서식 줄에만 — 색 줄이 다시 묶기에서 이웃과 붙어 보여도 joined 를 싣지 않는다(format-check 그대로, 과제 5 재검토 m1)", async () => {
  // C1 의 줄 나눔은 AB·CD 가 따로인 내용에서, C2 는 AB 만 색을 바꾼 붙은 내용 — 원점·상태는 같고 다시 묶은 C2 줄(ABCD)이 서식 줄을 품는다
  const apart = await pair(top("(AB) Tj 300 0 Td (CD) Tj"), top("(AB) Tj 300 0 Td (CD) Tj"));
  const p = await pair(top("(AB) Tj (CD) Tj"), top("1 0 0 rg (AB) Tj 0 g (CD) Tj"));
  const c1Lines = groupLines(apart.c1);
  assert.deepEqual(c1Lines.map((l) => l.text), ["AB", "CD"]);
  assert.deepEqual(verifyFormats(p.c1, p.c2, c1Lines, [target()]), { ok: false, line: 0 });
});
