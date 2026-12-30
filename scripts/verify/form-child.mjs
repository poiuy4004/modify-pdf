// 5단계 C 과제 17: verify:forms 에서 문서 하나를 맡는 자식 프로세스(문서마다 새로 띄운다 — redact-child.mjs 와 같다). 표본은 믿지 않는 데이터라 파싱만 한다.
// 입력: argv[2] 의 JSON { path, password, name, synthetic }. 출력: 표준 출력 마지막 줄에 JSON 한 줄(셈·불리언·해시 비교 결과만 — 값·칸 이름 없음, GC21).
// 흐름: 열기(앱과 같은 open → normalize) → 채울 칸이 없으면 skip → 결정적 값(form-pick.mjs) → 저장 다섯(채움·채움+굳힘·회전만·채우지 않은 다시 쓰기·
// 혼합 XFA 면 굳히기만) → c1~c8 사실(form-facts.mjs·form-pixels.mjs·form-ap-text.mjs) → 합성 plain 이면 c9(한 칸을 가린 저장의 ToUnicode).
import { readFileSync } from "node:fs";
import { createDocState } from "../../src/core/doc-state.ts";
import { needsSans } from "../../src/core/form-font.ts";
import { fillableFields } from "../../src/core/form-fields.ts";
import { setFieldValue } from "../../src/core/form-values.ts";
import { rotatePages } from "../../src/core/page-ops.ts";
import { FIELD } from "../../src/engine/test-support/form-docs-spec.ts";
import { fontToUnicodeText } from "../../src/engine/test-support/form-session-b3.ts";
import { withArea } from "../../src/engine/test-support/redact-docs.ts";
import { apTexts } from "./form-ap-text.mjs";
import { FILL_KOREAN } from "./form-checks.mjs";
import { apTarget, asStates, daFacts, hasXfa, locate, pdfjsObjects, valueFacts } from "./form-facts.mjs";
import { fieldHash } from "./form-hash.mjs";
import { openReadMs, pickValues, previewMs, save } from "./form-pick.mjs";
import { flattenDiffs, outsideDiffs } from "./form-pixels.mjs";
import { engineSession } from "./object-session.mjs";

const job = JSON.parse(process.argv[2]);
const out = (r) => process.stdout.write(`${JSON.stringify({ ...r, selfRss: process.resourceUsage().maxRSS * 1024 })}\n`);
const strip = (s) => s.replace(/\s/g, "");
const kind = (e) => String(e?.code ?? e?.name ?? "error").replace(/[^\w-]/g, "_").slice(0, 40);
const sigs = (summary) => (summary?.fields ?? []).filter((f) => f.block === "signature").length;

/** 모양 글이 기대한 글과 같은가(공백·줄바꿈만 무시 — comb·여러 줄은 조각이 나뉜다. 남는 글자가 있으면 다르다 — 과제 17 고침 M4). 목록은 모든 라벨을 차례로, 콤보는 고른 라벨 */
function expectedText(p) {
  if (p.value.kind === "text") return [p.value.text];
  return p.field.kind === "list" ? p.field.options.map((o) => o.label) : p.value.values.map((v) => p.field.options.find((o) => o.value === v)?.label ?? v);
}

/** c2: 바꾼 글·고르기 칸의 모양 글과 한글 칸마다 글꼴 */
async function appearanceFacts(bytes, at, drawn) {
  const targets = drawn.map((p) => apTarget(at, p.name));
  const texts = await apTexts(bytes, targets.filter((t) => t !== null));
  let k = 0;
  const appearance = drawn.map((p, i) => {
    const got = targets[i] === null ? null : texts[k++];
    const want = expectedText(p);
    return { text: got !== null && strip(got) === strip(want.join("")), question: got !== null && got.includes("?") && !want.some((w) => w.includes("?")) };
  });
  const korean = drawn.map((p, i) => (needsSans(p.field, p.value) ? targets[i]?.fonts ?? "none" : null)).filter((f) => f !== null);
  return { appearance, koreanFonts: { fields: korean.length, distinct: new Set(korean).size } };
}

/** c9(합성 plain): 한글 칸 하나만 한글로 채우고 그 칸을 덮는 가리기 영역으로 저장 — 가리지 않은 저장(양성 대조)에는 있고 가린 저장의 모든 ToUnicode 에는 그 글자가 없어야 한다 */
async function redactFacts(session, state0, forms) {
  const { state } = pickValues(state0, forms, FIELD.korean);
  const w = forms.fields.find((f) => f.name === FIELD.korean).widgets[0];
  const covered = withArea(state, state.order[w.page], [w.rect[0] - 1, w.rect[1] - 1, w.rect[2] + 1, w.rect[3] + 1]);
  const has = (text) => [...FILL_KOREAN].filter((c) => text.includes(c)).length;
  const control = has(await fontToUnicodeText(await save(session, state))) === FILL_KOREAN.length;
  return { control, leaked: has(await fontToUnicodeText(await save(session, covered))) };
}

/** c8 덧: /Opt 라디오의 겹친 내보내기 값 위젯(1 — 위젯 0 과 내보내기 값이 같다, 개정 1 I14)을 고른 저장에서 그 위젯만 켜지고 값이 맞는가 */
async function overlapRadio(session, state0, forms) {
  const field = forms.fields.find((f) => f.name === FIELD.radioOpt), value = { kind: "radio", widget: 1 };
  const at = await locate(await save(session, { ...state0, fieldValues: setFieldValue(state0.fieldValues, field, value) }));
  const [v] = valueFacts(at, await pdfjsObjects(at.bytes), [{ name: field.name, field, value }]);
  return v.lib && v.pdfjs && asStates(at, field.name).every((s, i) => (s !== "Off") === (i === 1));
}

/** c1~c8 의 사실 */
async function facts(session, state0, forms, info) {
  const { state, picks } = pickValues(state0, forms);
  const filled = await save(session, state), flat = await save(session, state, { flatten: true });
  const rotated = await save(session, rotatePages(state0, [state0.order[0]], 90)), base = await save(session, state0, { force: true });
  const [at0, at, atFlat, atRot] = [await locate(base), await locate(filled), await locate(flat), await locate(rotated)];
  const drawn = picks.filter((p) => p.value.kind === "text" || p.value.kind === "choice");
  const changed = new Set(picks.map((p) => p.name));
  const unchanged = forms.fields.filter((f) => !changed.has(f.name) && at0.fields.has(f.name));
  const rects = picks.flatMap((p) => p.field.widgets.map((w) => ({ page: w.page, rect: w.rect })));
  const widgetPages = forms.fields.flatMap((f) => f.widgets.map((w) => w.page));
  const syntheticForm = ["plain", "xfa", "signature"].includes(job.synthetic);
  const row = (name, v) => v[picks.findIndex((p) => p.name === name)];
  const values = valueFacts(at, await pdfjsObjects(filled), picks);
  const plan = picks.find((p) => p.name === FIELD.radioOpt);
  return {
    filled: picks.length, values, ...(await appearanceFacts(filled, at, drawn)), da: daFacts(at, drawn.map((p) => p.name)),
    unchanged: { fields: unchanged.length, same: unchanged.filter((f) => fieldHash(at0, f.name) === fieldHash(at, f.name)).length },
    pixels: await outsideDiffs(base, filled, rects),
    flatten: { left: (atFlat.summary?.fields ?? []).filter((f) => f.block !== "signature").length, diff: await flattenDiffs(filled, flat, widgetPages), signatures: sigs(atFlat.summary), signaturesBefore: sigs(forms) },
    xfa: forms.xfa !== "hybrid" ? null : { filled: picks.length > 0 ? hasXfa(at) : null, rotate: hasXfa(atRot), flattenOnly: hasXfa(await locate(await save(session, state0, { flatten: true }))) },
    synthetic: !syntheticForm ? null : {
      optRadio: plan !== undefined && row(FIELD.radioOpt, values).lib && row(FIELD.radioOpt, values).pdfjs && asStates(at, FIELD.radioOpt).every((s, i) => (s !== "Off") === (i === plan.value.widget))
        && await overlapRadio(session, state0, forms),
      inherited: picks.some((p) => p.name === FIELD.single) && row(FIELD.single, values).lib && row(FIELD.single, values).pdfjs,
    },
    redacted: job.synthetic === "plain" ? await redactFacts(session, state0, forms) : null,
    pages: info.pages.length, previewMs: await previewMs(session, state0, picks),
  };
}

async function main() {
  const bytes = new Uint8Array(readFileSync(job.path));
  const session = engineSession();
  let info;
  // 과제 17 고침 M6: 오류는 종류(엔진 오류 코드·이름)만 싣는다 — 문구에 칸 이름·값이 섞일 수 있다(GC21)
  try { info = await session.open("base", bytes, job.password); } catch (e) { return out({ skip: `엔진이 열지 못함(${kind(e)})`, openFailed: true }); }
  const forms = info.forms ?? null;
  const counts = { fields: forms?.fields.length ?? 0, fillable: forms === null ? 0 : fillableFields(forms).length, complete: forms?.complete ?? null, xfaKind: forms?.xfa ?? null };
  if (counts.fillable === 0) return out({ skip: "열 때 읽기가 채울 칸을 내지 않음", ...counts });
  const open = await openReadMs(bytes, job.password);
  try { await session.normalize("base"); } catch { /* 앱도 정규화 실패를 열기 실패로 보지 않는다 — 저장은 원본에서 다시 연다 */ }
  const state0 = createDocState({ id: "base", name: job.name, byteLength: bytes.length, pageCount: info.pages.length });
  try {
    out({ ...counts, openMs: open.ms, ...(await facts(session, state0, forms, info)) });
  } catch (e) {
    out({ ...counts, openMs: open.ms, error: kind(e) });
  }
}

main().catch((e) => out({ error: kind(e) }));
