// 목적지 이름을 가리키는 곳 모으기와 고치기(5단계 B3 과제 12 — 계획 D19): 모든 간접 객체와 그 안의 직접 사전·배열을 걸어, /Dest 값과
// /S /GoTo 동작의 /D 값이 이름·문자열인 자리를 모은다(링크·책갈피·/OpenAction·/AA·위젯 동작, 동작 사슬 /Next 도 — /Next 는 같은 걷기가 닿는 사전이다).
// 다른 파일을 가리키는 GoToR·GoToE 의 /D 는 모으지 않는다. 걷기는 간접 참조를 따라가지 않고(간접 객체는 따로 한 번씩 돈다), 본 사전·배열은 다시 보지 않는다.
// 한도(GC17·GC18): 깊이 STRUCT_MAX_DEPTH·사전과 배열 수 max(기본 STRUCT_MAX_NODES) — 넘으면 자리를 하나도 돌려주지 않고 limited(부르는 쪽이 하나도 바꾸지 않는다).
// 고치기는 계획(scrub-dest-plan.ts)이 정한 날 열쇠를 같은 꼴로 단다(이름은 이름, 문자열은 문자열 — 간접 문자열이었으면 직접 값으로. 옛 객체는 두 번째 쓸기가 치운다).
// pdf-lib 설치본(2.11.1) 확인: PDFContext.enumerateIndirectObjects(src/core/PDFContext.ts:214 — [참조, 객체] 쌍), PDFStream.dict, PDFDict.entries·set.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { nameKey } from "./build-dest-names.ts";
import { STRUCT_MAX_DEPTH, STRUCT_MAX_NODES } from "./build-structure-walk.ts";
import { N } from "./pdf-name.ts";
import { hasName } from "./pdf-lookup.ts";

/** 이름으로 가리키는 자리 하나: 그 값을 가진 사전, 열쇠, 값의 날 열쇠(nameKey) */
export interface DestRefSlot { readonly holder: PDFDict; readonly key: "Dest" | "D"; readonly raw: string }
export interface DestRefSlots { readonly slots: readonly DestRefSlot[]; readonly limited: boolean }

const container = (o: PDFObject | undefined): o is PDFDict | PDFArray | PDFStream => o instanceof PDFDict || o instanceof PDFArray || o instanceof PDFStream;

function slotOf(c: PDFContext, holder: PDFDict, key: "Dest" | "D"): DestRefSlot | undefined {
  const v = c.lookup(holder.get(N(key)));
  const raw = v === undefined ? undefined : nameKey(v);
  return raw === undefined ? undefined : { holder, key, raw };
}

/**
 * 모든 간접 객체에서 이름으로 가리키는 자리. max 는 시험용. 카탈로그 /Dests 사전도 거르지 않는다 — 그 사전에 열쇠 /Dest 가 있고 값이 옛 이름이면
 * (목적지가 아닌 값이라 풀리지는 않는다) 그 값도 고쳐야 옛 이름이 파일에 남지 않는다(고침 1 m3)
 */
export function destRefSlots(c: PDFContext, max: number = STRUCT_MAX_NODES): DestRefSlots {
  const slots: DestRefSlot[] = [];
  const seen = new Set<PDFObject>();
  const stack: [PDFObject, number][] = c.enumerateIndirectObjects().flatMap(([, o]) => (container(o) ? [[o, 0] as [PDFObject, number]] : []));
  while (stack.length > 0) {
    const [o, depth] = stack.pop() as [PDFObject, number];
    if (seen.has(o)) continue;
    if (depth > STRUCT_MAX_DEPTH || seen.size >= max) return { slots: [], limited: true };
    seen.add(o);
    if (o instanceof PDFArray) {
      for (const x of o.asArray()) if (container(x)) stack.push([x, depth + 1]);
      continue;
    }
    const d = o instanceof PDFStream ? o.dict : (o as PDFDict);
    const found = [slotOf(c, d, "Dest"), hasName(d, "S", "GoTo") ? slotOf(c, d, "D") : undefined]; // GoToR·GoToE 는 바꾸지 않는다
    for (const s of found) if (s !== undefined) slots.push(s);
    for (const [, v] of d.entries()) if (container(v)) stack.push([v, depth + 1]);
  }
  return { slots, limited: false };
}

/**
 * 날 열쇠를 값으로 — 이름 꼴이면 이름(# 은 #23 으로 — PDFName.of 가 #xx 를 다시 풀지 않게), 문자열 꼴이면 안전한 ASCII 는 리터럴, 그 밖은 16진.
 * 이름에는 NUL 을 쓸 수 없으므로(ISO 32000 7.3.5) NUL 을 품은 날 열쇠(UTF-16 으로 감싼 exactRaw)는 이름 자리라도 문자열로 단다 — 꼴보다 같은 쪽이 앞선다(판정 2)
 */
function rawValue(raw: string, asName: boolean): PDFObject {
  if (asName && !raw.includes("\x00")) return PDFName.of(raw.replaceAll("#", "#23"));
  if (/^[A-Za-z0-9 ._-]*$/.test(raw)) return PDFString.of(raw);
  return PDFHexString.of(Array.from(raw, (ch) => ch.charCodeAt(0).toString(16).padStart(2, "0")).join(""));
}

/** 자리마다 새 날 열쇠를 같은 꼴(이름·문자열)로 단다(간접 문자열이었으면 직접 값으로 — 옛 객체는 두 번째 쓸기가 치운다). 고친 자리 수 */
export function rewriteDestRefs(c: PDFContext, writes: readonly { readonly slot: DestRefSlot; readonly raw: string }[]): number {
  for (const { slot, raw } of writes) slot.holder.set(N(slot.key), rawValue(raw, c.lookup(slot.holder.get(N(slot.key))) instanceof PDFName));
  return writes.length;
}
