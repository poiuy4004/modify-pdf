// 다시 놓기가 적는 숫자(과제 8): 기본은 content-ops 의 fmt(1e-4 반올림 — 같은 입력에 같은 바이트, 읽기 좋다). 반올림이 남기는 자리 차가
// 1e-6pt 를 넘으면(큰 글자·큰 행렬 배율) 반올림하지 않은 exact 로 적는다 — 편집 뒤 확인의 허용(1e-3pt)을 반올림이 갉아먹지 않게.
import { exact, fmt } from "./content-ops.ts";
import { RELAYOUT_EPS_PT } from "./line-limits.ts";

/** 값 x(피연산자 단위)를 적는다. scalePt = 피연산자 1 단위의 길이(pt) */
export function opNumber(x: number, scalePt: number): string {
  const f = fmt(x);
  return Math.abs(Number(f) - x) * Math.abs(scalePt) <= RELAYOUT_EPS_PT ? f : exact(x);
}

/** 진행 방향으로 pt 만큼 옮기는 TJ 숫자: 효과 = −n × unitPt 이므로 n = −pt / unitPt */
export const tjNumber = (pt: number, unitPt: number): string => opNumber(-pt / unitPt, unitPt);
