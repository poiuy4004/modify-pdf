// 5단계 B3 최종 고침: verify:redact 보고 파일 이름(verify-redact.mjs 120줄 상한 — 분리). 기본 redact-<날짜>, --only 실행은 -only-<시각>,
// --name=<이름> 은 redact-<날짜>-<이름>. 그 이름의 보고가 이미 있으면 시각을 붙여 앞 보고를 덮지 않는다.
// 5단계 C 과제 17: verify:forms 도 같은 규칙을 쓴다(prefix "forms" — 기본값은 그대로 "redact").
import { join } from "node:path";

/** 보고 파일의 경로 앞부분(.json·.md 를 붙인다). exists 는 경로가 이미 있는지(시험에서 바꾼다) */
export function reportStem({ dir, date, only, name, time, exists, prefix = "redact" }) {
  if (name !== null && !/^[\w-]+$/.test(name)) throw new Error("--name 이름은 영문·숫자·-·_ 만 쓸 수 있습니다");
  const base = join(dir, `${prefix}-${date}${only ? `-only-${time}` : name !== null ? `-${name}` : ""}`);
  return exists(`${base}.json`) || exists(`${base}.md`) ? `${base}-${time}` : base;
}
