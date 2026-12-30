// 4단계 A 검증(과제 15)의 판정 함수 — 기준마다 함수 하나(입력은 바이트·읽기 결과, 출력은 { pass, detail }). 길어서 넷으로 나눴다:
// 1·2 는 line-checks-keep.mjs, 3 은 line-checks-erase.mjs, 4·5·6 은 line-checks-flow.mjs, 7·12(재는 것)는 line-measure.mjs.
export { checkKeepOrigins, checkOutsidePixels, checkRetypeBytes, ORIGIN_TOL } from "./line-checks-keep.mjs";
export { checkErased, checkNoOrphanContent, countCodeRuns, shownStrings, traceCount, withOrphan } from "./line-checks-erase.mjs";
export { bare, checkOtherPages, checkReadable, checkScreenEqualsSave, pdfjsTexts, sharedContentPages } from "./line-checks-flow.mjs";
export { forceRelayout, measureGrouping, measurePush, measureRelayout, penIndex, PUSH_TOL_PT, SHIFT_LIMITS } from "./line-measure.mjs";
