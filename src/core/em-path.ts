// em 단위(1em = 1, y 위쪽) 글리프 윤곽 경로. 엔진 워커·화면·판정 워커가 주고받는다.

export type EmCmd =
  | readonly ["M", number, number]
  | readonly ["L", number, number]
  | readonly ["C", number, number, number, number, number, number]
  | readonly ["Q", number, number, number, number]
  | readonly ["Z"];
export type EmPath = readonly EmCmd[];

// 모든 점이 시작점과 같은 부분 경로(칠할 것이 없는 홀로 선 점)를 뺀다.
export function dropDegenerate(p: EmPath): EmPath {
  const subs: EmCmd[][] = [];
  for (const c of p) {
    if (c[0] === "M" || subs.length === 0) subs.push([]);
    subs[subs.length - 1]!.push(c);
  }
  const keep = subs.filter((sp) => {
    const first = sp[0]!;
    if (first[0] !== "M") return false;
    return sp.some((c) => {
      const v = c as readonly (string | number)[];
      for (let k = 1; k < v.length; k++) if (v[k] !== first[1 + ((k - 1) % 2)]) return true;
      return false;
    });
  });
  return keep.length === subs.length ? p : keep.flat();
}

// 그릴 것이 있는가(이동 명령이 하나라도 있는가).
export function hasInk(p: EmPath): boolean {
  return p.some((c) => c[0] === "M");
}
