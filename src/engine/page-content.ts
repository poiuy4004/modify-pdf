// 쪽 내용 읽기·쓰기(4단계 A 부품 1, 스펙 6.1-1·6.3): /Contents 의 스트림들을 풀어 "\n" 으로 이은 한 내용으로 읽고(joinedBalance 와 같은
// 바이트 — PDF.js 도 스트림 사이에 "\n" 을 넣어 잇는다), 바이트 패치가 닿은 스트림만 새 스트림으로 갈아 끼운다. 원본 스트림·원본 배열 객체는
// 고치지 않는다(다른 쪽이 함께 쓸 수 있다) — 쪽에는 새 배열을 건다. 다시 읽으면 applyPatches(before.bytes, patches) 와 같은 바이트다.
import { PDFArray, PDFName, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDict, PDFObject } from "@cantoo/pdf-lib";
import { decodeContentStream } from "./content-balance.ts";
import { PRUNE_STREAM_BYTE_LIMIT } from "./build-walk-budget.ts";
import { applyPatches } from "./line-patch.ts";
import type { Patch } from "./line-patch.ts";

/** 이은 내용 안의 한 스트림: /Contents 에 적힌 그대로의 값(참조)과 그 풀린 바이트의 자리 [start, end). 바로 뒤 end 자리가 이음 0x0a */
export interface ContentPart {
  readonly raw: PDFObject;
  readonly start: number;
  readonly end: number;
}
export interface PageContent {
  readonly bytes: Uint8Array;
  readonly parts: readonly ContentPart[];
}

const CONTENTS = PDFName.of("Contents");
const JOIN = 0x0a;

/** /Contents 에 적힌 원소들(스트림 하나면 그것 하나, 배열이면 원소들 — 참조는 풀지 않은 그대로) */
function listOf(ctx: PDFContext, leaf: PDFDict): PDFObject[] {
  const contents = leaf.get(CONTENTS);
  if (contents === undefined) return [];
  const looked = ctx.lookup(contents);
  return looked instanceof PDFArray ? looked.asArray() : [contents];
}

/**
 * 쪽의 /Contents 를 풀어 "\n" 으로 이은 것(부분마다 뒤에 0x0a — 마지막 뒤에도). 읽지 못하면 null(그 쪽은 고칠 수 없다).
 * decode 는 스트림 하나를 푸는 함수(넘거나 풀지 못하면 던진다) — 기본은 decodeContentStream(2·3단계와 같은 동작). 찍힌 글자 집합(과제 6 수정 1)이
 * 푼 양을 세고 같은 스트림을 한 번만 풀려고 넘긴다
 */
export function readPageContent(ctx: PDFContext, leaf: PDFDict, decode: (s: PDFStream) => Uint8Array = decodeContentStream): PageContent | null {
  try {
    const decoded: { raw: PDFObject; bytes: Uint8Array }[] = [];
    let total = 0;
    for (const raw of listOf(ctx, leaf)) {
      const s = ctx.lookup(raw);
      if (!(s instanceof PDFStream)) continue; // 스트림이 아닌 원소는 건너뛴다(joinedBalance 와 같다)
      const bytes = decode(s);
      decoded.push({ raw, bytes });
      total += bytes.length + 1;
      if (total > PRUNE_STREAM_BYTE_LIMIT) throw new RangeError("내용 스트림이 너무 큼");
    }
    const joined = new Uint8Array(total);
    const parts: ContentPart[] = [];
    let at = 0;
    for (const d of decoded) {
      joined.set(d.bytes, at);
      parts.push({ raw: d.raw, start: at, end: at + d.bytes.length });
      at += d.bytes.length;
      joined[at++] = JOIN;
    }
    return { bytes: joined, parts };
  } catch {
    return null;
  }
}

/** 이어진 부분 [first..last] 와 그 안의 패치 */
interface Group {
  readonly first: number;
  last: number;
  readonly patches: Patch[];
}

/**
 * 패치가 닿는 부분의 색인 [first, last]. 부분 k 의 몫은 [start, end] — 끝의 이음 바이트까지(끝 자리의 끼워 넣기는 그 부분 끝에 붙는다).
 * 이음 바이트를 고치면 다음 부분과 합친다. 마지막 이음 바이트를 고치거나 범위를 벗어나면 RangeError
 */
function partsTouched(parts: readonly ContentPart[], p: Patch, from: number): [number, number] {
  if (!(p.start >= 0 && p.end >= p.start)) throw new RangeError("패치가 범위를 벗어납니다");
  let first = from;
  while (first < parts.length && p.start > (parts[first] as ContentPart).end) first++;
  let last = first;
  if (p.end > p.start) {
    while (last < parts.length && p.end - 1 > (parts[last] as ContentPart).end) last++;
    if (last < parts.length && p.end - 1 === (parts[last] as ContentPart).end) last++; // 이음 바이트를 고침 → 다음 부분과 하나로
  }
  if (last >= parts.length) throw new RangeError("패치가 내용 범위를 벗어납니다");
  return [first, last];
}

/** 패치를 닿는 부분끼리 묶는다(겹치거나 이어지는 묶음은 하나로) */
function groupPatches(parts: readonly ContentPart[], patches: readonly Patch[]): Group[] {
  const sorted = [...patches].sort((a, b) => a.start - b.start || a.end - b.end);
  const groups: Group[] = [];
  let from = 0;
  for (const p of sorted) {
    const [first, last] = partsTouched(parts, p, from);
    from = first;
    const prev = groups[groups.length - 1];
    if (prev !== undefined && first <= prev.last) {
      prev.last = Math.max(prev.last, last);
      prev.patches.push(p);
    } else groups.push({ first, last, patches: [p] });
  }
  return groups;
}

/**
 * 패치가 닿은 스트림만 새 스트림으로 갈아 끼운 /Contents 를 쪽에 건다(새 배열). 한 패치가 부분 경계를 넘으면 닿은 부분들을 새 스트림
 * 하나로 합친다. 돌려주는 값 = 쪽이 더는 가리키지 않게 된 옛 내용(참조). 패치가 비면 아무것도 하지 않고 []. 잘못된 패치는 RangeError(쪽은 그대로)
 * 돌려주는 값은 "갈아 끼운 자리의 옛 원소"다: 같은 참조가 /Contents 에 두 번 있으면 한 자리만 갈아 끼워도 목록에 들지만 새 배열에도 남는다.
 * 또 /Contents 가 간접 배열이었으면 그 배열 객체는 이 쪽이 더 가리키지 않지만 목록에 넣지 않는다(다른 쪽이 안 쓰면 고아로 남는다).
 * 둘 다 저장(과제 10)이 모든 쪽의 /Contents 를 다시 훑어 닿지 않는 객체를 판단하므로 여기서 가리지 않는다.
 */
export function writePageContent(ctx: PDFContext, leaf: PDFDict, before: PageContent, patches: readonly Patch[]): PDFObject[] {
  if (patches.length === 0) return [];
  const parts = before.parts;
  const groups = groupPatches(parts, patches);
  // 먼저 새 바이트를 모두 만든다(던지면 문서에 아무것도 등록하지 않는다)
  const rebuilt = groups.map((g) => {
    const lo = (parts[g.first] as ContentPart).start;
    const hi = (parts[g.last] as ContentPart).end;
    const local = g.patches.map((p) => ({ start: p.start - lo, end: p.end - lo, bytes: p.bytes }));
    return { group: g, bytes: applyPatches(before.bytes.subarray(lo, hi), local) };
  });
  const list: PDFObject[] = [];
  const dropped: PDFObject[] = [];
  let k = 0;
  for (const { group, bytes } of rebuilt) {
    for (; k < group.first; k++) list.push((parts[k] as ContentPart).raw);
    list.push(ctx.register(ctx.flateStream(bytes)));
    for (; k <= group.last; k++) dropped.push((parts[k] as ContentPart).raw);
  }
  for (; k < parts.length; k++) list.push((parts[k] as ContentPart).raw);
  leaf.set(CONTENTS, ctx.obj(list));
  return dropped;
}
