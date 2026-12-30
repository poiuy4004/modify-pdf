// 자원 정리의 이름 찾기 사슬(과제 6 재검토 r3 6g-I1). 내용 스트림(쪽·양식·무늬·Type3 글리프·소프트 마스크·주석 모양)이 쓰는 이름을
// 뷰어는 자기 자원에서 못 찾으면 부른 쪽 자원으로 되짚는다 — PDF.js 는 무늬 자원을 부른 쪽 자원과 합치고(Dict.merge), poppler 는
// 양식·주석 모양·Type3 에서 자원 더미(부모)로 내려간다. 어느 뷰어 기준으로도 남긴 쪽이 달라지지 않게, 이름은 자기 자원 → 부른 쪽 자원 →
// … → 쪽 자원 사슬 전부에서 찾는다(build-name-use.ts use). 사슬은 마디마다 하나만 만들어(같은 부모·같은 사전이면 같은 마디) 방문
// 열쇠로 쓴다(VisitLog).
import type { PDFDict, PDFObject, PDFStream } from "@cantoo/pdf-lib";

/** 사슬 마디: 이 자리의 자원 사전과 부른 쪽 사슬 */
export interface ResourceChain {
  readonly r: PDFDict;
  readonly parent: ResourceChain | undefined;
  readonly id: number;
}

/** 사슬의 자원 사전들(자기 것부터) */
export function chainDicts(chain: ResourceChain | undefined): PDFDict[] {
  const out: PDFDict[] = [];
  for (let c = chain; c !== undefined; c = c.parent) out.push(c.r);
  return out;
}

/**
 * 사슬 마디를 한 번만 만든다(부모 마디 → 자원 사전 → 마디). 사슬에는 같은 사전을 한 번만 둔다: 이미 든 사전을 얹으면 그 사전을 맨 앞으로
 * 옮긴 사슬이 된다(찾는 차례가 같다 — 뒤의 같은 사전은 앞에서 이미 찾았다). 그래서 양식이 서로를 그리는 순환(A → B → A …)에서도 사슬의
 * 가짓수가 유한해 방문 기록이 순환을 끊는다(과제 6 재검토 r3 고침 — 사슬을 그대로 늘리면 깊이 상한까지 돌아 저장이 실패했다).
 */
export class ChainPool {
  private readonly nodes = new Map<number, Map<PDFDict, ResourceChain>>();
  private count = 0;

  /** parent 위에 r 을 얹은 사슬. r 이 없거나 parent 의 맨 앞과 같으면 parent 그대로 */
  push(parent: ResourceChain | undefined, r: PDFDict | undefined): ResourceChain | undefined {
    if (r === undefined || r === parent?.r) return parent;
    const rest = chainDicts(parent);
    if (!rest.includes(r)) return this.node(parent, r);
    let base: ResourceChain | undefined;
    for (const d of rest.filter((x) => x !== r).reverse()) base = this.node(base, d);
    return this.node(base, r);
  }

  private node(parent: ResourceChain | undefined, r: PDFDict): ResourceChain {
    const key = parent?.id ?? 0;
    let byDict = this.nodes.get(key);
    if (byDict === undefined) this.nodes.set(key, (byDict = new Map()));
    let node = byDict.get(r);
    if (node === undefined) byDict.set(r, (node = { r, parent, id: ++this.count }));
    return node;
  }
}

/** 같은 스트림을 같은 (사슬, 물려받은 Type3 글꼴)로 두 번 읽지 않게 하는 방문 기록 */
export class VisitLog {
  private readonly seen = new Map<PDFStream, Set<string>>();
  private readonly ids = new Map<PDFObject, number>();

  private idOf(o: PDFObject | undefined): number {
    if (o === undefined) return 0;
    let id = this.ids.get(o);
    if (id === undefined) this.ids.set(o, (id = this.ids.size + 1));
    return id;
  }

  /** (s, chain, font) 를 처음 읽는가. 처음이면 기록한다 */
  first(s: PDFStream, chain: ResourceChain | undefined, font: PDFDict | undefined): boolean {
    const key = `${chain?.id ?? 0}:${this.idOf(font)}`;
    let visits = this.seen.get(s);
    if (visits === undefined) this.seen.set(s, (visits = new Set()));
    if (visits.has(key)) return false;
    visits.add(key);
    return true;
  }
}
