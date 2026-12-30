// 5단계 B3 과제 17 고침 1 I3: r2 코퍼스의 "다른 곳에도 있는 값" 빼기에서 뺄 주인을 주인 사전에서 닿는 딸린 객체(위젯 /AP 의 N·D·R 스트림,
// /RC 스트림, /MK, 칸의 /Kids 위젯 등)까지 넓힌다 — 칸 값이 제 모양 스트림에도 그려져 있으면 그것은 "다른 곳"이 아니라 지우기가 함께 지워야 할 자리다.
// 위로·옆으로 가는 열쇠(/P·/Parent·/Dest·/Pg·/Next·/Prev·/First·/Last·/D·/A·/AA·/OC)와 구조의 /K·/Obj·/SE(아래 요소·연결 주석 — 고침 2 N7), 쪽·쪽 나무·카탈로그 사전은 따라가지 않는다(주인이 카탈로그면
// 그 객체만). 걷기 상한 OWNER_WALK_MAX.
import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream } from "@cantoo/pdf-lib";

const STOP_KEYS = new Set(["P", "Parent", "Dest", "Pg", "Next", "Prev", "First", "Last", "D", "A", "AA", "StructParent", "OC", "K", "Obj", "SE"]);
const STOP_TYPES = new Set(["/Page", "/Pages", "/Catalog"]);
/** 주인 하나에서 걷는 객체 수 상한(신뢰하지 않는 표본 — GC18) */
export const OWNER_WALK_MAX = 2000;

/** 주인 참조들에서 닿는 간접 객체 참조(문자열 "n g R")의 닫힘 */
export function ownerClosure(c, owners) {
  const out = new Set();
  const stack = owners.filter((r) => r instanceof PDFRef).map((r) => [r, true]);
  let steps = 0;
  while (stack.length > 0 && steps++ < OWNER_WALK_MAX * Math.max(1, owners.length)) {
    const [ref, root] = stack.pop();
    if (out.has(ref.toString())) continue;
    const o = c.lookup(ref);
    const dict = o instanceof PDFStream ? o.dict : o;
    const stop = dict instanceof PDFDict && STOP_TYPES.has(dict.get(PDFName.of("Type"))?.toString());
    if (stop && !root) continue;
    out.add(ref.toString());
    if (stop) continue; // 주인이 카탈로그(쪽 레이블이 카탈로그에 바로 든 경우)면 카탈로그 객체만 — 문서 전체로 퍼지지 않게
    const visit = (v, key) => {
      if (STOP_KEYS.has(key)) return;
      if (v instanceof PDFRef) stack.push([v, false]);
      else if (v instanceof PDFArray) for (const x of v.asArray()) visit(x, null);
      else if (v instanceof PDFDict) for (const [k, x] of v.entries()) visit(x, k.decodeText());
    };
    if (dict instanceof PDFDict) for (const [k, x] of dict.entries()) visit(x, k.decodeText());
    else if (o instanceof PDFArray) visit(o, null);
  }
  return out;
}
