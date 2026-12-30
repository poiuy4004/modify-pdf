// (Task 8 수정 1차) 브라우저 시도용 어댑터: 페이지가 일반 스크립트로 먼저 불러 둔 @cantoo/fontkit UMD(dist/fontkit.umd.js, 전역 fontkit)를
// ESM 이름으로 내준다. 설치본 패키지의 브라우저용 ESM(dist/browser-module.mjs)은 CJS 의존성(dfa, brotli) 때문에 번들러 없이 불러올 수 없다.
const fk = globalThis.fontkit;
if (!fk) throw new Error('전역 fontkit 이 없음(페이지가 fontkit.umd.js 를 먼저 불러야 함)');
export const create = (...a) => fk.create(...a);
export const open = (...a) => fk.open(...a);
export default fk;
