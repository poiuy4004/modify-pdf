// 5단계 C 과제 17(계획 개정 1 M13·개정 2): 양식 채우기 엔진 소스의 한 곳을 바꾸면 양식 시험이 실패해야 한다(약속이 시험으로 지켜지는가).
// 실행은 form-mutations.mjs(소스를 잠깐 바꾸고 시험을 돌린 뒤 되돌린다 — redact-mutations.mjs 꼴). 여기는 표와 시험 파일 목록만.
// F-a~F-r 은 과제 17 본문 (a)~(r). 바꿀 글(old)은 과제 17 시작 때(f001d31) 실제 소스에서 골랐다. (f) 의 저장 선택 updateFieldAppearances 는
// 엔진이 getForm 을 부르지 않아 pdf-lib 의 양식 캐시가 비어 있으므로 켜도 아무것도 하지 않는다(같은 뜻 변이) — 그래서 채우기 끝에서 getForm 으로 모든 칸을 다시 그린다.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./common.mjs";

/** 돌릴 양식 시험: src/{engine,app,core,ui} 의 form-*.test.ts 와 앱 양식 흐름 시험(저장소 기준 경로, 정렬) */
export function formTests(root = ROOT) {
  const dirs = ["src/engine", "src/app", "src/core", "src/ui"];
  const own = dirs.flatMap((d) => readdirSync(join(root, d)).filter((f) => /^form-.*\.test\.ts$/u.test(f)).map((f) => `${d}/${f}`));
  return [...own, "src/app/test-support/form-app.test.ts"].sort();
}

const FILL_TEXT = "src/engine/form-fill-text.ts", FONTS = "src/engine/form-fonts.ts", FILL = "src/engine/form-fill.ts", FLAT = "src/engine/form-flatten.ts", FINISH = "src/engine/form-finish.ts";
const SANS_LINE = "      if (f.kind === \"sans-400\") font = await sansFont(text);";

/** 변이: { name, what, file(저장소 기준), old(정확히 한 번 있어야 한다), new } */
export const FORM_MUTATIONS = Object.freeze([
  { name: "F-a", what: "위젯 DA 되돌리기 생략(③·크기 0)", file: FILL_TEXT, old: "      p.w.dict.set(N(\"DA\"), daString(das[i]!));\n", new: "" },
  { name: "F-b", what: "표준 글꼴로 한글 그리기(②)", file: FONTS, old: SANS_LINE, new: "      if (f.kind === \"sans-400\") font = standard.get(\"Helvetica\") ?? pdf.embedStandardFont(StandardFonts.Helvetica);" },
  {
    name: "F-c", what: "라디오 /AS 를 /Opt 차례로 쓰기(⑧·I14)", file: "src/engine/form-fill-buttons.ts", old: "  return field.widgets[value.widget]?.onState ?? undefined;",
    new: "  const opt = field.options[value.widget]?.value;\n  const k = opt === undefined ? value.widget : field.options.findIndex((o) => o.value === opt);\n  return field.widgets[k]?.onState ?? undefined;",
  },
  { name: "F-d", what: "채우기 XFA 빼기 생략(⑦)", file: FILL, old: "  const xfaRemoved = any && dropXfa(pdf); // D14", new: "  const xfaRemoved = false; // D14" },
  { name: "F-e", what: "굳히기에서 서명 칸도 굳히기(⑥)", file: FLAT, old: "if (f !== undefined) keptFields.add(f); return f !== undefined; };", new: "if (f !== undefined) keptFields.add(f); return false; };" },
  {
    name: "F-f", what: "모든 위젯 다시 그리기(④)", file: FILL, old: "  const any = acc.fields.length > 0;\n",
    new: "  const any = acc.fields.length > 0;\n  if (any) { const form = pdf.getForm(); const font = form.getDefaultFont(); for (const f of form.getFields()) { try { (f as any).defaultUpdateAppearances(font); } catch { /* 변이 */ } } }\n",
  },
  {
    name: "F-g", what: "채우기 걸이를 objectsThenRedact 뒤로(가린 값 새기)", file: "src/engine/build.ts",
    old: "  const forms = await fillForms(pdf, rebuilt, state, assets); // 5단계 C D8: 가리기·남은 곳 찾기·저장이 채운 뒤의 같은 문서를 본다\n  const early = lines !== null && hasApplied(state) ? await objectsThenRedact(pdf, rebuilt, state, now, assets, pngs, lines, redact, redactImages) : null;\n",
    new: "  const early = lines !== null && hasApplied(state) ? await objectsThenRedact(pdf, rebuilt, state, now, assets, pngs, lines, redact, redactImages) : null;\n  const forms = await fillForms(pdf, rebuilt, state, assets);\n",
  },
  { name: "F-h", what: "registerDrFont 생략(③·M3)", file: FONTS, old: "    const key = registerDrFont(pdf.context, acroForm, font, owned);", new: "    const key = font.name;" },
  { name: "F-i", what: "remainingFields 대신 모든 이름으로 글꼴 정하기(C1)", file: FILL, old: "    if (remaining.length > 0) targets.push({ name, walked: list[0]!, remaining });", new: "    if (list.length === 1) targets.push({ name, walked: list[0]!, remaining });" },
  { name: "F-j", what: "chainIntact 검사 생략(C2)", file: "src/engine/form-read-field.ts", old: "  if (!chainIntact(ctx, f.chain)) return \"broken-tree\";\n", new: "" },
  { name: "F-k", what: "flattenLost 셈 생략(I6)", file: FLAT, old: "touched += r.touched; gone.push(...r.gone); lostWidgets.push(...r.lostWidgets);", new: "touched += r.touched; gone.push(...r.gone);" },
  { name: "F-l", what: "굳히기 XFA 빼기 생략(I7)", file: FLAT, old: "annots: new Set(gone), widgetGone: true });", new: "annots: new Set(gone), widgetGone: false });" },
  { name: "F-m", what: "pruneFillFonts 생략(D29)", file: FINISH, old: "const fontsPruned = fill.acroForm === null ? 0 : pruneFillFonts(pdf, fill.acroForm, fill.registered, rebuilt.kept);", new: "const fontsPruned = 0;" },
  {
    name: "F-n", what: "한글 칸끼리 부분 글꼴 하나를 나눠 쓰기(D10·D29)", file: FONTS, old: SANS_LINE,
    new: "      if (f.kind === \"sans-400\") { font = standard.get(\"sans-shared\") ?? await sansFont(text); if (font !== null) standard.set(\"sans-shared\", font); }",
  },
  { name: "F-o", what: "finishForms 의 DA 되돌림 생략(D31)", file: "src/engine/form-finish-judge.ts", old: "    restoreDa(pdf, f, left);\n", new: "" },
  { name: "F-p", what: "fitText 제어 문자 거르기 생략(I18)", file: "src/core/form-input.ts", old: "const clean = unified.replace(field.multiline ? CONTROLS_KEEP_LF : CONTROLS, \"\");", new: "const clean = unified;" },
  { name: "F-q", what: "finishForms 의 await pdf.flush() 생략(N1)", file: FINISH, old: "  await pdf.flush();\n", new: "" },
  { name: "F-r", what: "fillOne 의 font-unavailable 다시 던지기 생략(N3)", file: "src/engine/form-fill-one.ts", old: "    if (e instanceof EngineError && e.code === \"font-unavailable\") throw e;\n", new: "" },
]);
