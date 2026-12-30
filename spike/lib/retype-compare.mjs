// Task 6 수정 3차 2: "다시 치기" 결과를 원본과 견주는 넓힌 지표. 글자 원점 말고도 글자 수·글자(유니코드)·글꼴·크기·
// 채움색·렌더 모드·Tz·글자 올림·잘라내기 경로가 같은지 본다(추출기 text-run.mjs 가 조각마다 기록한 연산자 상태로).
// 어느 엔진(r1·r2·r3)의 결과든 지금 추출기로 다시 읽어 같은 잣대로 센다.
//
// 이 비교가 보지 못하는 것(수정 4차 2, 코드와 retype-compare.test.mjs 옆 시험으로 확인):
//   - 글자 위치 자체: 원점·간격은 여기서 견주지 않는다(위치 오차는 엔진의 maxPt 가 따로 잰다). 그래서 이웃 글자와 겹치는지도 모른다.
//   - 선 색(G·RG·K·CS·SC·SCN): 추출기가 채움색만 기록한다. Tr 1·2(윤곽선 글자)의 색이 바뀌어도 모른다.
//   - 투명도·혼합 등 ExtGState(gs): 추출기는 gs 가 글꼴을 바꾸는지만 본다(CA·ca·BM·SMask 는 기록하지 않음).
//   - 다른 내용에 가려진 글자: 글자 아닌 그림·도형·칠하는 순서는 보지 않는다.
//   - 같은 유니코드로 읽히는 다른 글리프 코드: 글자는 text(유니코드)로만 견주고 코드·CID 는 견주지 않는다.
//   - Tc(자간)·Tw(낱말 간격): 상태 열쇠에 없다(위치를 거쳐서만 드러남).
//   - 크기를 Tf 가 아니라 글자 행렬(Tm)·CTM 으로 바꾼 것: size 는 Tf 값만 본다.
//   - 색 공간만 바꾸고 값이 같은 채움색(/CS1 cs 0 sc → /CS2 cs 0 sc): 채움색 기록이 마지막 연산자와 값만 남긴다.
//   - 폼 묶음(Do) 안 글자: extractRuns 는 폼 묶음을 따라가지 않는다.
import { parseContent, serializeContent } from './content-stream.mjs';
import { extractRuns } from './text-run.mjs';
import { flatGlyphs } from './edit-width.mjs';

// 글자 하나의 상태 열쇠(위치 제외). 잘라내기 경로는 W/W* 순번 열이라 편집 전후에 같은 뜻이다.
export const STATE_FIELDS = ['font', 'size', 'fill', 'renderMode', 'hScale', 'rise', 'clip'];
const stateOf = (g) => ({
  font: g.run.font, size: +(+g.run.size).toFixed(4), fill: g.run.fill ?? '', renderMode: g.run.renderMode ?? 0,
  hScale: +(+(g.run.hScale ?? 1)).toFixed(6), rise: +(+(g.run.rise ?? 0)).toFixed(4), clip: g.run.clip ?? '',
});

// G: 원본 글자(flatGlyphs), parsed: 편집 뒤 내용, fonts: 쪽 글꼴. wordKeys·folKeys: 'ri:gi' 집합(원본 기준).
// 반환 { sameCount, textChanged, changed: [{ text, where: word|follower|other, fields: [...] }], fields: {필드: 글자 수} }
export function compareRetype(G, parsed, fonts, wordKeys, folKeys) {
  const G2 = flatGlyphs(extractRuns(parseContent(serializeContent(parsed)).ops, fonts));
  if (G2.length !== G.length) return { sameCount: false, textChanged: true, changed: [], fields: {}, count: [G.length, G2.length] };
  const changed = [], fields = {};
  let textChanged = false;
  for (let k = 0; k < G.length; k++) {
    const a = G[k], b = G2[k];
    const key = `${a.ri}:${a.gi}`;
    const where = wordKeys.has(key) ? 'word' : folKeys.has(key) ? 'follower' : 'other';
    const diff = [];
    if (a.text !== b.text) { diff.push('text'); textChanged = true; }
    const sa = stateOf(a), sb = stateOf(b);
    for (const f of STATE_FIELDS) if (sa[f] !== sb[f]) diff.push(f);
    if (diff.length) { changed.push({ text: a.text, where, fields: diff, before: sa, after: sb }); for (const f of diff) fields[f] = (fields[f] ?? 0) + 1; }
  }
  return { sameCount: true, textChanged, changed, fields };
}
