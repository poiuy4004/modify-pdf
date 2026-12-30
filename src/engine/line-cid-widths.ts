// 합성 폰트의 /W(CID → 폭). 두 꼴 "c [w1 w2 …]" 과 "c1 c2 w" 를 펼치지 않고 구간으로 들고 찾는다 — "0 65535 500" 을 수천 번
// 되풀이한 /W 가 CID 마다 펼쳐져 엔진 워커를 십수 초 잡던 것을 막는다(과제 3 검토 I3). 구간 수·배열 꼴의 폭 수는 상한으로 묶는다.
// 뒤에 적힌 구간이 앞의 것을 덮는다(PDF.js 의 /W 읽기도 차례대로 덮어쓴다). CID 는 65535 에서 자른다.
import { PDFArray, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { MAX_W_SEGMENTS, MAX_W_VALUES } from "./line-font-limits.ts";

/** CID 의 최댓값(PDF.js buildToUnicode 의 "Max size of CID is 65,535") */
const MAX_CID = 0xffff;

interface Segment { readonly lo: number; readonly hi: number; readonly w: number | readonly number[] }

export interface CidWidths { get(cid: number): number | undefined }

const num = (o: PDFObject | undefined): number | undefined => (o instanceof PDFNumber && Number.isFinite(o.asNumber()) ? o.asNumber() : undefined);

class SegmentWidths implements CidWidths {
  private readonly segs: readonly Segment[];
  /** 구간이 lo 차례이고 겹치지 않으면 이분 탐색, 아니면 뒤에서부터 훑는다(뒤 구간이 이긴다) */
  private readonly sorted: boolean;
  constructor(segs: readonly Segment[]) {
    this.segs = segs;
    this.sorted = segs.every((s, i) => i === 0 || s.lo > segs[i - 1]!.hi);
  }
  private find(cid: number): Segment | undefined {
    if (!this.sorted) {
      for (let i = this.segs.length - 1; i >= 0; i--) if (cid >= this.segs[i]!.lo && cid <= this.segs[i]!.hi) return this.segs[i];
      return undefined;
    }
    let a = 0, b = this.segs.length - 1;
    while (a <= b) {
      const m = (a + b) >> 1;
      const s = this.segs[m]!;
      if (cid < s.lo) b = m - 1;
      else if (cid > s.hi) a = m + 1;
      else return s;
    }
    return undefined;
  }
  get(cid: number): number | undefined {
    const s = this.find(cid);
    if (s === undefined) return undefined;
    return typeof s.w === "number" ? s.w : s.w[cid - s.lo];
  }
}

/** /W 를 읽는다. 꼴이 깨졌거나 상한(MAX_W_SEGMENTS·MAX_W_VALUES)을 넘으면 null(폭의 근거가 없다 — 그 폰트의 폭은 모두 모름) */
export function readCidWidths(ctx: PDFContext, w: PDFArray): CidWidths | null {
  const segs: Segment[] = [];
  const at = (i: number) => ctx.lookup(w.get(i));
  let values = 0;
  for (let i = 0; i < w.size();) {
    if (segs.length >= MAX_W_SEGMENTS) return null;
    const first = num(at(i));
    const second = at(i + 1);
    if (first === undefined || !Number.isInteger(first) || first < 0) return null;
    if (second instanceof PDFArray) {
      values += second.size();
      if (values > MAX_W_VALUES) return null;
      const ws: number[] = [];
      for (let k = 0; k < second.size(); k++) {
        const v = num(ctx.lookup(second.get(k)));
        if (v === undefined) return null;
        ws.push(v);
      }
      const hi = Math.min(first + ws.length - 1, MAX_CID);
      if (ws.length > 0 && first <= MAX_CID) segs.push({ lo: first, hi, w: ws });
      i += 2;
      continue;
    }
    const last = num(second);
    const v = i + 2 < w.size() ? num(at(i + 2)) : undefined;
    if (last === undefined || v === undefined || !Number.isInteger(last)) return null;
    if (first <= last && first <= MAX_CID) segs.push({ lo: first, hi: Math.min(last, MAX_CID), w: v });
    i += 3;
  }
  return new SegmentWidths(segs);
}

/** /W 가 없을 때(모든 CID 가 /DW) */
export const NO_CID_WIDTHS: CidWidths = { get: () => undefined };
