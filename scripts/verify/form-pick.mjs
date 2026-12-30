// 5단계 C 과제 17: verify:forms 자식의 결정적 값 고르기·저장 요청·성능 재기. 앱과 같은 길: 값은 setFieldValue(원래 값과 같으면 넣지 않는다),
// 저장은 payloadForState 짐을 실은 build 요청(굳히기는 flattenForms — 내려받기 선택), 미리보기는 engineSession.preview.
import { performance } from "node:perf_hooks";
import { PDFDocument } from "@cantoo/pdf-lib";
import { payloadForState } from "../../src/app/engine-payload.ts";
import { fillableFields } from "../../src/core/form-fields.ts";
import { fitText } from "../../src/core/form-input.ts";
import { setFieldValue } from "../../src/core/form-values.ts";
import { createDeadline } from "../../src/engine/deadline.ts";
import { readForms } from "../../src/engine/form-read.ts";
import { FILL_KOREAN, FILL_LATIN } from "./form-checks.mjs";

/** 미리보기를 재는 칸 수 상한(문서마다) */
const PREVIEW_FIELDS = 5;

/** 칸 하나의 값: 글은 칸 차례 홀짝으로 KIM-7731·홍길동(MaxLen·comb 는 입력 규칙으로 자름), 체크 켬, 라디오 마지막 위젯, 고르기 마지막 선택지 */
function valueFor(field, textIndex, korean) {
  if (field.kind === "text") {
    const text = fitText(field, korean ?? (textIndex % 2 === 0 ? FILL_LATIN : FILL_KOREAN)).text;
    return text === "" ? null : { kind: "text", text };
  }
  if (field.kind === "check") return { kind: "check", on: true };
  if (field.kind === "radio") return field.widgets.length > 0 ? { kind: "radio", widget: field.widgets.length - 1 } : null;
  if (field.kind === "combo" || field.kind === "list") return field.options.length > 0 ? { kind: "choice", values: [field.options.at(-1).value] } : null;
  return null;
}

/**
 * 채울 칸마다 값을 넣은 상태와 실제로 바뀐 칸들([{ name, field, value }]). koreanOnly 가 칸 이름이면 그 칸만 한글, 다른 글 칸은 모두 영문(c9 — 가린 값의 글자가
 * 남의 칸 글꼴에 섞이지 않게)
 */
export function pickValues(state, forms, koreanOnly = null) {
  let values = state.fieldValues, t = 0;
  for (const field of fillableFields(forms)) {
    const korean = koreanOnly === null ? null : field.name === koreanOnly ? FILL_KOREAN : FILL_LATIN;
    const value = valueFor(field, field.kind === "text" ? t++ : 0, korean);
    if (value !== null) values = setFieldValue(values, field, value);
  }
  const picks = fillableFields(forms).filter((f) => Object.hasOwn(values, f.name)).map((f) => ({ name: f.name, field: f, value: values[f.name].value }));
  return { state: { ...state, fieldValues: values }, picks };
}

/** 저장(build). flatten = 칸 굳히기, force = 원본 그대로여도 다시 쓰기 */
export async function save(session, state, { flatten = false, force = false } = {}) {
  const assets = payloadForState(state, { get: () => undefined }, { bytes: (k) => session.ownedBytes(k) });
  const out = await session.ask({ type: "build", sourceId: state.base, state, assets, ...(flatten ? { flattenForms: true } : {}), ...(force ? { forceRewrite: true } : {}) });
  return new Uint8Array(out.bytes);
}

/** 열 때 읽기 ms: pdf-lib 로 따로 연 뒤 readForms 만 잰다(open 응답 시각 차이가 아니다 — 9.2) */
export async function openReadMs(bytes, password) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, ...(password ? { password } : {}) });
  const t0 = performance.now();
  const s = readForms(pdf, createDeadline({ timeLimitMs: 60_000 }));
  return { ms: performance.now() - t0, complete: s?.complete ?? null };
}

/** 칸 하나만 바꾼 상태에서 그 칸 첫 위젯 쪽의 미리보기 ms(앞 PREVIEW_FIELDS 칸) */
export async function previewMs(session, state0, picks) {
  const out = [];
  for (const p of picks.slice(0, PREVIEW_FIELDS)) {
    const st = { ...state0, fieldValues: setFieldValue(state0.fieldValues, p.field, p.value) };
    const id = st.order[p.field.widgets[0].page];
    const t0 = performance.now();
    await session.preview(st, id);
    out.push(performance.now() - t0);
  }
  return out;
}
