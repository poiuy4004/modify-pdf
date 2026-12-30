// 문서 수준 출처 걸음의 자리(5단계 B3 과제 9 — 계획 D15): 계획 요청의 남은 곳 찾기(remnant-search.ts)와 저장의 지우기 걸이(build-scrub-hook.ts)가
// 같은 searchDocSources 를 이 자리로 부른다. 시험은 이 값을 감싸 출처 걸음이 요청마다 몇 번 도는지 센다("한 번 훑기" — 과제 9 시험 ⑦·⑧).
// 제품 코드는 이 값을 바꾸지 않는다.
import { searchDocSources } from "./remnant-sources.ts";

export const DOC_SOURCE_DEPS: { searchDocSources: typeof searchDocSources } = { searchDocSources };
