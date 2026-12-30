// 5단계 C 과제 17: verify:forms 의 합성 문서. 시험 도우미 formDoc·manyFieldsDoc(src/engine/test-support/form-docs.ts)을 그대로 불러 임시 폴더에 쓴다 —
// xfa 없음(c8 /Opt 라디오·상속 칸, c9 가린 값 — 가리기가 쪽을 막지 않게 /Widths 를 단 redactableFormDoc 사본)·혼합 XFA(c7)·서명(c6 서명 칸 남김)·500칸(9.2 성능).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { formDoc, manyFieldsDoc } from "../../src/engine/test-support/form-docs.ts";
import { redactableFormDoc } from "../../src/engine/test-support/form-session-state.ts";

/** 합성 문서 이름 → { 만들기, 종류 } (종류는 자식이 어느 합성 판정을 더할지 고른다) */
const SYNTHETIC = Object.freeze([
  { name: "synthetic-form-plain.pdf", kind: "plain", make: async () => redactableFormDoc(await formDoc({})) },
  { name: "synthetic-form-xfa.pdf", kind: "xfa", make: () => formDoc({ xfa: true }) },
  { name: "synthetic-form-signature.pdf", kind: "signature", make: () => formDoc({ signature: true }) },
  { name: "synthetic-form-500.pdf", kind: "many", make: () => manyFieldsDoc(500, 10) },
]);

/** dir 에 합성 문서를 지어 대상으로(group "synthetic", synthetic = 종류) */
export async function formSyntheticTargets(dir) {
  const out = [];
  for (const s of SYNTHETIC) {
    const path = join(dir, s.name);
    writeFileSync(path, await s.make());
    out.push({ name: s.name, group: "synthetic", path, password: null, synthetic: s.kind });
  }
  return out;
}
