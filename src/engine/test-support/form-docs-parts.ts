// 시험 전용(5단계 C 과제 1): 양식 시험 문서의 칸 짓기 부품 — 저수준 사전으로 칸·위젯을 만든다(getForm 을 거치지 않는다).
import { PDFHexString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDict, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { addAnnots, S, nm, pg, type Parts } from "./fix7-docs.ts";

/** 사전 글자 그대로의 값(이름·문자열·숫자·사전·배열·ref 를 섞어 쓴다) */
export type Lit = PDFObject | string | number | boolean | null | undefined | readonly Lit[] | { readonly [key: string]: Lit };
export type Dict = Record<string, Lit>;

/** 글자 그대로의 사전을 PDFDict 로(pdf-lib 의 오버로드가 섞인 값 꼴을 받지 못해 한 곳에서만 형을 맞춘다) */
export const dictOf = (ctx: PDFContext, d: Dict): PDFDict => ctx.obj(d as unknown as { [k: string]: string });

/** 짓는 중인 문서: 최상위 칸 목록·쪽별 자리 수·모양 없는 글 칸이 함께 쓰는 빈 모양 */
export interface FormBuild {
  readonly p: Parts;
  readonly fields: PDFRef[];
  readonly used: number[];
}

export function newBuild(p: Parts): FormBuild {
  return { p, fields: [], used: p.pages.map(() => 0) };
}

/** 위젯마다 따로 두는 빈 모양 스트림(공유하지 않는다) */
export const plainAp = (b: FormBuild): PDFRef => b.p.ctx.register(b.p.ctx.stream("", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 160, 11] }));

/** 쪽 안 다음 자리(왼쪽 위에서 아래로 13pt 씩, 넘치면 오른쪽 열로 — 쪽 200×200 안) */
function nextRect(b: FormBuild, page: number): number[] {
  const k = b.used[page]!++;
  const col = Math.floor(k / 14) % 2;
  return [10 + col * 95, 185 - (k % 14) * 13, 100 + col * 90, 196 - (k % 14) * 13];
}

const stamp = (b: FormBuild, text: string): PDFRef =>
  b.p.ctx.register(b.p.ctx.stream(text, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10] }));

/** 위젯 사전을 등록한다. place 가 거짓이면 쪽 /Annots 에 달지 않는다(떠돌이 위젯) */
export function widget(b: FormBuild, page: number, extra: Dict, place = true): PDFRef {
  const base: Dict = { Type: "Annot", Subtype: "Widget", Rect: place ? nextRect(b, page) : [0, 0, 10, 10], F: 4, ...(place ? { P: pg(b.p, page) } : {}), ...extra };
  const ref = b.p.ctx.register(dictOf(b.p.ctx, base));
  if (place) addAnnots(b.p.ctx, pg(b.p, page), [ref]);
  return ref;
}

/** 칸과 위젯이 한 사전인 최상위 칸 */
export function leaf(b: FormBuild, page: number, name: string, extra: Dict, top = true): PDFRef {
  const ref = widget(b, page, { T: S(name), ...extra });
  if (top) b.fields.push(ref);
  return ref;
}

/** 글 칸(/FT /Tx). 모양 없는 칸은 ap=false */
export function text(b: FormBuild, page: number, name: string, extra: Dict = {}, ap = true): PDFRef {
  return leaf(b, page, name, { FT: nm("Tx"), ...(ap ? { AP: { N: plainAp(b) } } : {}), ...extra });
}

/** 체크 상자: 켬 이름 Yes */
export function checkbox(b: FormBuild, page: number, name: string): PDFRef {
  return leaf(b, page, name, { FT: nm("Btn"), AP: { N: { Yes: stamp(b, "0 0 10 10 re f"), Off: stamp(b, "") } }, AS: nm("Off") });
}

/** 라디오 묶음: 켬 이름마다 위젯 하나. stray 면 맨 앞에 쪽에 달지 않은 위젯(켬 이름 F)을 더한다 */
export function radio(b: FormBuild, page: number, name: string, ff: number, ons: readonly string[], extra: Dict = {}, stray = false): PDFRef {
  const parent = b.p.ctx.nextRef();
  const one = (on: string, place: boolean): PDFRef =>
    widget(b, page, { Parent: parent, AP: { N: { [on]: stamp(b, "0 0 10 10 re f"), Off: stamp(b, "") } }, AS: nm("Off") }, place);
  const kids = ons.map((on) => one(on, true));
  if (stray) kids.unshift(one("F", false));
  b.p.ctx.assign(parent, dictOf(b.p.ctx, { FT: nm("Btn"), Ff: ff, T: S(name), Kids: kids, ...extra }));
  b.fields.push(parent);
  return parent;
}

/** 선택지 값: 영문은 평문, 그 밖은 UTF-16BE 문자열 */
export const label = (s: string): PDFObject => (/^[\x20-\x7e]*$/.test(s) ? S(s) : PDFHexString.fromText(s));

/** 고르기 칸(/FT /Ch). 선택지가 [내보내기 값, 라벨] 쌍이면 쌍 배열로 */
export function choice(b: FormBuild, page: number, name: string, ff: number, opt: readonly (string | readonly [string, string])[]): PDFRef {
  const Opt: Lit[] = opt.map((o) => (typeof o === "string" ? label(o) : [label(o[0]), label(o[1])]));
  return leaf(b, page, name, { FT: nm("Ch"), Ff: ff, Opt });
}
