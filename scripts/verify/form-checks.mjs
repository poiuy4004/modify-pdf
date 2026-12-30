// 5단계 C 과제 17(스펙 9.1 C①~⑧ + 계획 판정 ⑨): verify:forms 의 판정 함수(순수). 사실은 자식(form-child.mjs)이 재서 넘기고, 여기서는 기준마다
// PASS / FAIL / N/A 로만 가른다. 보고에는 셈·칸 수·해시만 둔다 — 칸 값·이름은 이 함수들에 들어오지 않는다(GC21).
// c1 사전·PDF.js 값 · c2 모양 글·한글 칸마다 글꼴 · c3 DA 글꼴이 /DR 에 · c4 바꾸지 않은 칸 해시 · c5 위젯 밖 화소 · c6 굳힘 · c7 혼합 XFA · c8 /Opt 라디오·상속 칸 · c9 가린 값의 ToUnicode.

export const FORM_CRITERIA = Object.freeze(["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"]);
export const FORM_LABELS = Object.freeze({
  c1: "① 사전·PDF.js 값", c2: "② 모양 글", c3: "③ DA 글꼴이 DR 에", c4: "④ 바꾸지 않은 칸 그대로", c5: "⑤ 위젯 밖 화소 0",
  c6: "⑥ 굳힘(칸 없음·화소 ≤ 4)", c7: "⑦ 혼합 XFA", c8: "⑧ /Opt 라디오·상속 칸", c9: "⑨ 가린 값이 ToUnicode 에 없음",
});
/** 굳힌 결과와 채운 결과의 쪽마다 허용 화소 차(9.1 C⑥) */
export const FLATTEN_PIXEL_TOL = 4;
/** 채울 때 넣는 값(합성·표본 모두 같은 값 — 보고에 나오면 안 된다) */
export const FILL_LATIN = "KIM-7731";
export const FILL_KOREAN = "홍길동";
const NEEDLES = Object.freeze([
  FILL_LATIN, FILL_KOREAN, "kim7731", "KIM 7731",
  Buffer.from(FILL_LATIN, "latin1").toString("hex"), Buffer.from(FILL_LATIN, "utf16le").swap16().toString("hex"),
  Buffer.from(FILL_KOREAN, "utf16le").swap16().toString("hex"), Buffer.from(FILL_KOREAN, "utf8").toString("hex"),
]);

const verdictOf = (judged, bad) => (!judged ? "N/A" : bad ? "FAIL" : "PASS");

/** 기준마다 (판정할 대상이 있나, 어긋났나) */
function judge(r) {
  const kf = r.koreanFonts ?? { fields: 0, distinct: 0 };
  const shared = kf.fields >= 2 && kf.distinct < kf.fields;
  return {
    c1: [r.values.length > 0, r.values.some((v) => !v.lib || !v.pdfjs)],
    c2: [r.appearance.length > 0 || kf.fields >= 2, r.appearance.some((a) => !a.text || a.question) || shared],
    c3: [r.da.length > 0, r.da.some((d) => !d)],
    c4: [r.unchanged.fields > 0, r.unchanged.same < r.unchanged.fields],
    c5: [r.pixels.length > 0, r.pixels.some((p) => p.outside > 0)],
    // 서명 칸은 굳히지 않고 남긴다(D15) — 굳힌 결과의 서명 칸이 원래보다 적으면 FAIL
    c6: [r.flatten != null, r.flatten != null && (r.flatten.left > 0 || r.flatten.diff.some((d) => d > FLATTEN_PIXEL_TOL) || (r.flatten.signatures ?? 0) < (r.flatten.signaturesBefore ?? 0))],
    c7: [r.xfa != null, r.xfa != null && (r.xfa.filled === true || r.xfa.rotate !== true || r.xfa.flattenOnly !== false)],
    c8: [r.synthetic != null, r.synthetic != null && !(r.synthetic.optRadio && r.synthetic.inherited)],
    c9: [r.redacted != null, r.redacted != null && (!r.redacted.control || r.redacted.leaked > 0)],
  };
}

/** 문서 하나의 판정. 자식 오류(error)가 있으면 모든 기준이 FAIL — 조용히 N/A 가 되지 않게 */
export function checkForm(result) {
  if (result.error != null) return { criteria: Object.fromEntries(FORM_CRITERIA.map((k) => [k, "FAIL"])), counts: {} };
  const criteria = Object.fromEntries(Object.entries(judge(result)).map(([k, [judged, bad]]) => [k, verdictOf(judged, bad)]));
  const counts = {
    values: result.values.length, appearance: result.appearance.length, koreanFields: result.koreanFonts?.fields ?? 0,
    da: result.da.length, unchanged: result.unchanged.fields, pixelPages: result.pixels.length,
  };
  return { criteria, counts };
}

/** 보고 글에 나온 심은 값의 꼴(대소문자 무시) */
export function formLeaks(text) {
  const low = text.toLowerCase();
  return NEEDLES.filter((n) => low.includes(n.toLowerCase()));
}

/** 실행 전체에서 PASS 가 하나도 없는 기준(판정한 것이 없음 — 종료 코드 1). 판정한 표본이 없으면 "samples"(고침 M3 — 합성 문서만으로 통과하지 않게) */
export const vacuityForms = (docs) => [
  ...FORM_CRITERIA.filter((k) => !docs.some((d) => d.criteria?.[k] === "PASS")),
  ...(docs.some((d) => d.group === "sample") ? [] : ["samples"]),
];
/** 엔진이 열지 못한 문서 수(채울 칸 없음 SKIP 과 따로 센다 — 고침 M3) */
export const openFailedCount = (docs) => docs.filter((d) => d.openFailed === true).length;

/** 0: FAIL·보고의 값·공허 기준 없음, 1: 있음 */
export function formExitCode(docs, leaks) {
  const fail = docs.some((d) => Object.values(d.criteria ?? {}).includes("FAIL"));
  return fail || leaks.length > 0 || vacuityForms(docs).length > 0 ? 1 : 0;
}
