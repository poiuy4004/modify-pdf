// 단추 칸(/FT /Btn — 라디오·체크 상자 묶음)의 /Kids 를 거른 뒤 맞춘다(엔진 재검토 r4 I2, Ruling 라디오).
//  - /Opt(위젯마다 내보내기 값, 규격 ISO 32000-1 12.7.4.2.4)는 /Kids 와 위치로 대응한다(PDF.js _getOptInfo 도 kids[i] ↔ opt[i]).
//    길이가 같으면 같은 위치로 함께 거른다. 그러지 않으면 남긴 단추의 내보내기 값이 밀리고((가)) 지운 단추의 값이 남는다((나)).
//    길이가 다르면 대응을 알 수 없으므로 건드리지 않는다.
//  - /V 가 남은 위젯 어느 것과도 맞지 않으면 /V /Off(지운 쪽에서 고른 값은 지운 쪽 정보). /DV 도 맞지 않으면 지운다.
//    "맞음": 남은 위젯의 켜짐 상태 이름(/AP /N 의 Off 아닌 열쇠)과 같다. /Opt 를 함께 걸렀으면 PDF.js 처럼 정수 글을 /Opt 위치로도
//    읽는다(그 위치의 위젯이 남았으면 새 위치 번호로 다시 적는다 — 다시 적은 번호가 남은 상태 이름과 겹치면 뜻이 바뀌므로 /Off).
//    남긴 위젯의 /AS 는 이미 Off 였으므로(/V 가 자기 값이 아니었다) 캔버스 모습은 그대로다.
//  - 켜짐 상태를 알 수 없는 아이가 하나라도 있으면(/AP /N 상태 사전이 없는 위젯, 위젯이 아닌 하위 칸) /V·/DV 를 건드리지 않는다
//    (엔진 재검토 r5 Minor 1 — 남긴 쪽에서 고른 값을 /Off 로 바꾸지 않게. 지운 쪽에서 고른 값이 남을 수 있다: 한계, stage2-notes 4절).
//  - /V·/DV 가 이 칸에 없고 조상에서 물려받으면, 그 조상까지 /Kids 가 하나뿐인 사슬일 때(조상의 위젯 = 이 칸의 위젯)만 조상의 값을 맞춘다.
//    조상 아래 다른 칸이 있으면 그 값이 다른 칸의 위젯 상태일 수 있어 건드리지 않는다(한계).
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { FORM_MAX_DEPTH, isFieldKid } from "./build-forms.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** 물려받는 /FT 가 /Btn 인가(부모 사슬은 양식 한도 깊이까지) */
function isButtonField(c: PDFContext, node: PDFDict): boolean {
  let cur: PDFDict | undefined = node;
  for (let i = 0; cur !== undefined && i <= FORM_MAX_DEPTH; i++) {
    const ft = cur.get(N("FT"));
    if (ft !== undefined) return ft === N("Btn");
    cur = lookupAs(c, cur.get(N("Parent")), PDFDict);
  }
  return false;
}

/** 위젯의 켜짐 상태 이름(/AP /N 의 Off 아닌 첫 열쇠 — PDF.js 와 같은 판정). 위젯이 아니거나(하위 칸) 상태 사전이 없으면 undefined */
function onState(c: PDFContext, raw: PDFObject): string | undefined {
  const kid = lookupAs(c, raw, PDFDict);
  if (kid === undefined || isFieldKid(kid)) return undefined;
  const n = lookupAs(c, lookupAs(c, kid.get(N("AP")), PDFDict)?.get(N("N")), PDFDict);
  return n?.keys().map((k) => k.decodeText()).find((k) => k !== "Off");
}

const valueText = (v: PDFObject | undefined): string | undefined =>
  v instanceof PDFName ? v.decodeText() : v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : undefined;

/** key 를 실제로 가진 칸: node 자신, 아니면 /Kids 가 하나뿐인 조상 사슬로 물려주는 조상. 다른 칸과 나눠 물려받거나 없으면 undefined */
function valueHolder(c: PDFContext, node: PDFDict, key: string): PDFDict | undefined {
  let cur = node;
  for (let i = 0; i <= FORM_MAX_DEPTH; i++) {
    if (cur.has(N(key))) return cur;
    const parent = lookupAs(c, cur.get(N("Parent")), PDFDict);
    const kids = parent === undefined ? undefined : lookupAs(c, parent.get(N("Kids")), PDFArray);
    if (parent === undefined || kids === undefined || kids.size() !== 1 || lookupAs(c, kids.get(0), PDFDict) !== cur) return undefined;
    cur = parent;
  }
  return undefined;
}

interface Kept {
  /** 아이마다 켜짐 상태 이름(모두 안다) */
  readonly states: readonly string[];
  readonly keep: readonly boolean[];
  /** /Opt 를 같은 위치로 함께 걸렀는가 */
  readonly optFiltered: boolean;
}

/** 값 글 하나를 걸러진 /Kids 에 맞춘 값: 그대로("same"), 새 값, 맞는 것 없음(undefined) */
function remap(k: Kept, v: string): "same" | string | undefined {
  const kept = new Set(k.states.filter((_, i) => k.keep[i]));
  if (kept.has(v)) return "same";
  if (k.states.includes(v) || !k.optFiltered || !/^(0|[1-9]\d*)$/.test(v)) return undefined;
  const at = Number(v);
  if (at >= k.states.length || !k.keep[at]) return undefined;
  const moved = String(k.keep.slice(0, at).filter(Boolean).length);
  return moved === v ? "same" : kept.has(moved) ? undefined : moved;
}

/** node(칸)의 /Kids 를 keep 대로 거른 뒤 /Opt·/V·/DV 를 맞춘다. 단추 칸이 아니면 아무것도 하지 않는다 */
export function fixButtonKids(c: PDFContext, node: PDFDict, items: readonly PDFObject[], keep: readonly boolean[]): void {
  if (!isButtonField(c, node)) return;
  const opt = lookupAs(c, node.get(N("Opt")), PDFArray);
  const optFiltered = opt !== undefined && opt.size() === items.length;
  if (optFiltered) node.set(N("Opt"), c.obj(opt.asArray().filter((_, i) => keep[i])));
  const states = items.map((raw) => onState(c, raw));
  if (!states.every((s): s is string => s !== undefined)) return; // 켜짐 상태를 알 수 없는 아이가 있다
  const k: Kept = { states, keep, optFiltered };
  for (const key of ["V", "DV"]) {
    const holder = valueHolder(c, node, key);
    const v = holder === undefined ? undefined : valueText(c.lookup(holder.get(N(key))));
    if (holder === undefined || v === undefined || v === "Off") continue;
    const r = remap(k, v);
    if (r === "same") continue;
    if (r !== undefined) holder.set(N(key), N(r));
    else if (key === "V") holder.set(N("V"), N("Off"));
    else holder.delete(N("DV"));
  }
}
