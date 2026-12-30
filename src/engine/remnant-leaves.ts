// /Info 값 아래 글 잎 걷기(5단계 B3 과제 8 고침 1 M2 — remnant-meta.ts 에서 옮김, 최종 고침 T17 m5 에서 자리를 더함):
// 배열·사전으로 내려가며(깊이 TREE_MAX_DEPTH, 본 것은 다시 보지 않음) 잎마다 그 자리(담은 배열·사전과 칸)와, 간접 객체를 거쳐 닿았는지(shared — 다른
// 주인도 가리킬 수 있다)를 낸다. 문서 정보 지우기는 shared 인 직접 글 잎을 그 자리에서 비운다(열쇠만 지워서는 다른 주인 쪽에 남는다).
import { PDFArray, PDFDict, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFName, PDFObject } from "@cantoo/pdf-lib";
import { TREE_MAX_DEPTH } from "./build-trees.ts";

/** 글 잎 하나: raw(원래 값 — 간접이면 PDFRef), holder·key(담은 배열 칸·사전 열쇠 — 맨 위 값이면 null), shared(간접 객체를 거쳐 닿음) */
export interface LeafSlot {
  readonly raw: PDFObject;
  readonly holder: PDFArray | PDFDict | null;
  readonly key: number | PDFName | null;
  readonly shared: boolean;
}

type Frame = { raw: PDFObject; depth: number; holder: PDFArray | PDFDict | null; key: number | PDFName | null; shared: boolean };

/** 값 하나 아래의 글 잎과 그 자리. 깊이를 넘으면 onLimit */
export function leafSlots(c: PDFContext, value: PDFObject, onLimit: () => void): LeafSlot[] {
  const out: LeafSlot[] = [];
  const seen = new Set<PDFObject>();
  const stack: Frame[] = [{ raw: value, depth: 0, holder: null, key: null, shared: false }];
  while (stack.length > 0) {
    const f = stack.pop() as Frame;
    const v = c.lookup(f.raw);
    if (!(v instanceof PDFArray || (v instanceof PDFDict && !(v instanceof PDFStream)))) {
      out.push({ raw: f.raw, holder: f.holder, key: f.key, shared: f.shared });
      continue;
    }
    if (seen.has(v)) continue;
    if (f.depth >= TREE_MAX_DEPTH) {
      onLimit();
      continue;
    }
    seen.add(v);
    const shared = f.shared || f.raw instanceof PDFRef;
    if (v instanceof PDFArray) v.asArray().forEach((x, i) => stack.push({ raw: x, depth: f.depth + 1, holder: v, key: i, shared }));
    else for (const [k, x] of v.entries()) stack.push({ raw: x, depth: f.depth + 1, holder: v, key: k, shared });
  }
  return out;
}
