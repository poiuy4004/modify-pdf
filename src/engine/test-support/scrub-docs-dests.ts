// 엔진 시험 전용(5단계 B3 과제 12): 목적지 이름 바꾸기(계획 D19) 시험의 문서와 목적지 풀기 도우미. 제품 코드가 import 하지 않는다.
// 쪽 둘(remnantDoc 길 — /Widths 를 준 글꼴, 1쪽 첫 글자만 덮는 SCRUB_AREA). 걸린 이름 PLANT 는 2쪽을 가리키고, 걸리지 않는 이름 aaa 는 1쪽을 가리킨다.
// 가리키는 곳(1쪽): 링크 /Dest (PLANT) 문자열, 링크 /A GoTo /D /PLANT 이름, 책갈피 /A 의 /Next 사슬 둘째 GoTo, /OpenAction, 위젯 /AA /U,
// gotoR 이면 다른 파일을 가리키는 GoToR /D (PLANT) 도.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { destTarget, gotoDestIn, makeBuildCtx } from "../build-context.ts";
import type { PageRebuild } from "../build-pages.ts";
import { remnantDoc } from "./remnant-docs.ts";
import { hexText } from "./remnant-plant.ts";
import { PLANT } from "./scrub-docs.ts";

const N = (s: string): PDFName => PDFName.of(s);
const str = (s: string): PDFString => PDFString.of(s);

export interface DestDocOpts {
  /** 걸린 이름을 이름 트리에 두나(참), 카탈로그 /Dests 에만 두고 트리 /Limits 에 낡은 값으로 남기나(거짓) */
  readonly inTree?: boolean;
  readonly gotoR?: boolean;
  /** 이름 트리에 더할 UTF-16BE 열쇠(겹침 시험 — 1쪽을 가리킨다) */
  readonly utf16Key?: string;
}

/** 목적지 이름 시험 문서(저장·다시 연 것) */
export async function destDoc(o: DestDocOpts = {}): Promise<PDFDocument> {
  const doc = await remnantDoc([["plain"], ["plain"]]);
  const c = doc.context;
  const [p1, p2] = [doc.getPage(0).ref, doc.getPage(1).ref];
  const inTree = o.inTree ?? true;
  const pairs: PDFObject[] = [str("aaa"), c.obj([p1, "Fit"])];
  if (o.utf16Key !== undefined) pairs.unshift(hexText(o.utf16Key, "utf16be"), c.obj([p1, "XYZ", 0, 700, 0]));
  if (inTree) pairs.push(str(PLANT), c.obj([p2, "Fit"]));
  const leaf = c.register(c.obj({ Names: pairs, Limits: [str("aaa"), str(PLANT)] }));
  doc.catalog.set(N("Names"), c.obj({ Dests: c.register(c.obj({ Kids: [leaf] })) }));
  const dests = c.obj({ other: c.obj([p1, "Fit"]) });
  if (!inTree) dests.set(N(PLANT), c.obj([p2, "FitH", 500]));
  doc.catalog.set(N("Dests"), c.register(dests));
  const goto = (d: PDFObject): PDFDict => c.obj({ S: "GoTo", D: d });
  const link = (extra: Record<string, PDFObject>): PDFRef => c.register(c.obj({ Type: "Annot", Subtype: "Link", Rect: [300, 300, 320, 320], ...extra }));
  const widget = c.register(c.obj({ Type: "Annot", Subtype: "Widget", FT: "Btn", Ff: 65536, T: str("b"), Rect: [400, 300, 420, 320], AA: { U: goto(N(PLANT)) } }));
  const annots = [link({ Dest: str(PLANT) }), link({ A: goto(N(PLANT)) }), widget];
  if (o.gotoR === true) annots.push(link({ A: c.obj({ S: "GoToR", F: str("other.pdf"), D: str(PLANT) }) }));
  doc.getPage(0).node.set(N("Annots"), c.obj(annots));
  doc.catalog.set(N("AcroForm"), c.obj({ Fields: [widget] }));
  const root = c.register(c.obj({ Type: "Outlines", Count: 1 }));
  const item = c.register(c.obj({ Title: str("chapter"), Parent: root, A: c.obj({ S: "GoTo", D: [p1, "Fit"], Next: goto(str(PLANT)) }) }));
  for (const k of ["First", "Last"]) c.lookup(root, PDFDict).set(N(k), item);
  doc.catalog.set(N("Outlines"), root);
  doc.catalog.set(N("OpenAction"), goto(str(PLANT)));
  return PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
}

/** 문서의 가리키는 곳들(링크 /Dest, 링크 /A, 위젯 /AA /U, 책갈피 /Next 사슬 둘째, /OpenAction)의 날 값 */
export function destRefs(doc: PDFDocument): PDFObject[] {
  const c = doc.context;
  const d = (v: PDFObject | undefined): PDFDict => c.lookup(v) as PDFDict;
  const annots = (c.lookup(doc.getPage(0).node.get(N("Annots"))) as PDFArray).asArray().map(d);
  const item = d(d(doc.catalog.get(N("Outlines"))).get(N("First")));
  const next = d(d(item.get(N("A"))).get(N("Next")));
  const u = d(d(annots[2]!.get(N("AA"))).get(N("U")));
  return [gotoDestIn(c, annots[0]!)!, gotoDestIn(c, annots[1]!)!, u.get(N("D"))!, next.get(N("D"))!, d(doc.catalog.get(N("OpenAction"))).get(N("D"))!];
}

/** 목적지 값들이 풀린 쪽 번호(0부터, 못 풀면 -1) — 이름은 nameLookup + destTarget 으로 */
export function pagesOf(doc: PDFDocument, values: readonly PDFObject[]): number[] {
  const kept = doc.getPages().map((p) => p.ref);
  const ctx = makeBuildCtx(doc, { kept, inserted: [] } as unknown as PageRebuild);
  return values.map((v) => {
    const t = destTarget(ctx, v);
    return t.kind === "page" ? kept.indexOf(t.ref) : -1;
  });
}

/** 가리키는 곳마다(destRefs) 풀린 쪽 번호 */
export const destPages = (doc: PDFDocument): number[] => pagesOf(doc, destRefs(doc));

/** 쪽 둘 문서: build 가 이름 표를 달고 링크 /Dest 값들을 돌려준다(링크마다 1쪽에 둔다 — 검토 탐침의 꼴) */
export async function linkDoc(build: (c: PDFContext, catalog: PDFDict, p1: PDFRef, p2: PDFRef) => PDFObject[]): Promise<PDFDocument> {
  const doc = await remnantDoc([["plain"], ["plain"]]);
  const c = doc.context;
  const values = build(c, doc.catalog, doc.getPage(0).ref, doc.getPage(1).ref);
  const links = values.map((v, i) => c.register(c.obj({ Type: "Annot", Subtype: "Link", Rect: [300, 300 + i * 25, 320, 320 + i * 25], Dest: v })));
  doc.getPage(0).node.set(N("Annots"), c.obj(links));
  return PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
}

/** 1쪽 링크들의 /Dest 값 */
export const linkDests = (doc: PDFDocument): PDFObject[] =>
  (doc.context.lookup(doc.getPage(0).node.get(N("Annots"))) as PDFArray).asArray().map((a) => (doc.context.lookup(a) as PDFDict).get(N("Dest"))!);
