// 글꼴의 GSUB 합자 표(lookup 4, 확장 lookup 7 안의 것 포함)에서 합자 글리프 → 입력 글리프 차례들(3단계 과제 7, 재검토 m1).
// glyph-canon.ts 가 cmap 글리프의 되읽기 글자열을 고를 때 후보로 쓴다(—— → ⸺ 글리프, ff·fi → ﬀ·ﬁ 글리프 등). 어느 기능의 lookup 인지는
// 보지 않는다 — 후보마다 기본 기능으로 찍어 그 글리프 하나가 나오는지 다시 확인하므로. 표 자리는 설치본 fontkit 이 푼 GSUB 객체
// (lookupList·subTables·coverage·ligatureSets — 설치본 dist/module.mjs 의 GSUBLookup 정의)를 그대로 읽는다.
import type { Font as FontkitFont } from "@cantoo/fontkit";

// 표 객체는 fontkit 이 타입을 내보내지 않아 any 로 읽는다
const list = (x: any): any[] => (x == null ? [] : Array.isArray(x) ? x : typeof x.toArray === "function" ? x.toArray() : Array.from(x));

/** coverage 의 글리프들(차례 = coverage 번호) */
function coverageGlyphs(cov: any): number[] {
  if (cov?.version === 1) return list(cov.glyphs);
  const out: number[] = [];
  for (const r of list(cov?.rangeRecords)) for (let g = r.start; g <= r.end; g++) out.push(g);
  return out;
}

/** 합자 글리프 번호 → 그 글리프를 내는 입력 글리프 번호 차례들 */
export function ligatureInputs(font: FontkitFont): Map<number, number[][]> {
  const out = new Map<number, number[][]>();
  const gsub = (font as any).GSUB;
  for (const lookup of list(gsub?.lookupList)) {
    for (let sub of list(lookup.subTables)) {
      let type = lookup.lookupType;
      if (type === 7) (type = sub.lookupType), (sub = sub.extension);
      if (type !== 4 || sub == null) continue;
      const firsts = coverageGlyphs(sub.coverage);
      list(sub.ligatureSets).forEach((set: any, i: number) => {
        const first = firsts[i];
        if (first === undefined) return;
        for (const lig of list(set)) {
          const seq = [first, ...list(lig.components)];
          const known = out.get(lig.glyph);
          if (known === undefined) out.set(lig.glyph, [seq]);
          else known.push(seq);
        }
      });
    }
  }
  return out;
}
