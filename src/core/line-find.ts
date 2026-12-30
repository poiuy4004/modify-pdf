// 줄 안 찾기(4단계 B — 계획 D13·D14, 스펙 5.5): 엔진이 줄의 지금 글에서 찾을 말의 곳을 찾고, 곳들을 바꿀 말로 갈아 끼운다. DOM 없는 순수 함수.
// 접는 규칙은 화면 찾기와 같은 모듈(find-text.ts 의 prepareText·find.ts 의 prepareQuery)을 쓴다 — 대소문자·NFC·공백 묶음·가운뎃점·끝 시그마.
// 곳의 [시작, 끝)은 줄 글의 UTF-16 자리다(접은 본문의 위치 대응표 from·to 로 되돌린다 — 결합 부호·서로게이트 쌍·NFD 자모를 쪼개지 않는다).
// 화면 찾기와 다른 점 하나: 접은 묶음(원래 글의 글자 묶음 하나가 접혀 여러 글자가 된 것 — 터키어 İ → "i̇")의 일부에만 맞는 일치는 버린다.
// 화면은 그 묶음 전체를 강조하지만, 바꾸면 찾을 말에 들지 않은 글자까지 갈아 끼우게 되어 바꿀 자리를 확신할 수 없다(잘못 고칠 바에는 거절).
// 버린 일치는 요약의 "그 밖"으로 셈된다(화면 일치 − 엔진 곳).
import { prepareQuery } from "./find.ts";
import { prepareText } from "./find-text.ts";

export type LinePlace = readonly [number, number];

/**
 * 줄 글 text 에서 찾을 말 query(날 글 — 여기서 prepareQuery 로 접는다)의 곳들. [시작, 끝)은 text 의 UTF-16 자리, 앞에서부터, 겹치지 않는다
 * (겹치는 일치는 화면 찾기처럼 건너뛴다). 접은 찾을 말이 빈 말이면 빈 배열. 줄을 넘는 일치는 없다(줄 하나만 본다)
 */
export function findInLine(text: string, query: string): LinePlace[] {
  const q = prepareQuery(query);
  const out: LinePlace[] = [];
  if (q === "" || text === "") return out;
  const p = prepareText([{ str: text, hasEOL: false }]);
  for (let k = p.text.indexOf(q); k >= 0; ) {
    const end = k + q.length; // 접은 본문의 끝(다음 글자 자리)
    // 묶음 경계: 앞 글자가 다른 묶음에서 왔고(from 이 다르다), 뒤 글자도 다른 묶음에서 온다
    const whole = (k === 0 || p.from[k - 1] !== p.from[k]) && (end === p.text.length || p.from[end] !== p.from[end - 1]);
    if (!whole) {
      k = p.text.indexOf(q, end); // 화면 찾기처럼 일치 끝 뒤부터(버린 일치와 겹친 자리는 화면도 찾지 않는다 — 수정 1 Minor 4)
      continue;
    }
    out.push([p.from[k]!, p.to[end - 1]!]);
    k = p.text.indexOf(q, end);
  }
  return out;
}

/**
 * 곳들을 바꿀 말로 갈아 끼운다. 오른쪽 곳부터 바꿔 앞 곳의 자리가 흔들리지 않는다(D14). 곳은 겹치지 않아야 한다(findInLine 의 결과).
 * replacement 가 함수면 곳마다 그 곳의 원래 글을 받아 넣을 글을 준다(엔진이 공백 묶음을 지키는 데 쓴다 — line-replace.ts)
 */
export function replaceInLine(text: string, places: readonly LinePlace[], replacement: string | ((segment: string) => string)): string {
  let out = text;
  for (const [start, end] of [...places].sort((a, b) => b[0] - a[0])) {
    const put = typeof replacement === "string" ? replacement : replacement(text.slice(start, end));
    out = out.slice(0, start) + put + out.slice(end);
  }
  return out;
}
