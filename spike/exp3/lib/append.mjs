// 실험용 써넣기(앱 모듈 page-append 가 아직 없으므로 같은 규칙으로 여기서 짠다 — 계획 설계 결정 11·13, build-flatten.ts appendDraws):
//  - 원래 내용 스트림 객체는 그대로 두고 /Contents 를 [q 스트림, …원래(짝 없는 Q 가 있는 스트림만 그 Q 를 공백으로 바꾼 사본), 덧붙인 스트림] 으로.
//  - 덧붙인 스트림 = (열린 BT 면 ET) + Q × suffixQ + 그리는 내용.
//  - 쪽 /Resources 는 얕게 복사한 사본에, 범주 하위 사전도 복사해 겹치지 않는 이름(MPGs0…)을 넣는다.
//  - 내용을 읽지 못하면(contentBalance null) 아무것도 바꾸지 않고 { ok: false }.
// contentBalance·withoutExcessQ·num 은 앱 코드(build-flatten-geom.ts)를 그대로 쓴다.
import { PDFArray, PDFDict } from "../../exp2/lib/pdflib.mjs";
import { contentBalance, num, withoutExcessQ } from "../../../src/engine/build-flatten-geom.ts";
import { pageResources } from "../../../src/engine/build-resource-graph.ts";
import { N } from "../../../src/engine/pdf-name.ts";
import { lookupAs } from "../../../src/engine/pdf-lookup.ts";

export { num };

/** 쪽 자원 사본에 겹치지 않는 이름으로 값을 넣는다 */
class Names {
  constructor(c, leaf) {
    this.c = c;
    this.res = pageResources(c, leaf)?.clone(c) ?? c.obj({});
    leaf.set(N("Resources"), this.res);
    this.subs = new Map();
  }

  add(cat, prefix, value) {
    let sub = this.subs.get(cat);
    if (sub === undefined) {
      sub = lookupAs(this.c, this.res.get(N(cat)), PDFDict)?.clone(this.c) ?? this.c.obj({});
      this.res.set(N(cat), sub);
      this.subs.set(cat, sub);
    }
    let k = 0;
    while (sub.has(N(`${prefix}${k}`))) k++;
    sub.set(N(`${prefix}${k}`), value);
    return `${prefix}${k}`;
  }
}

/**
 * pdf 의 쪽 leaf(쪽 사전)를 감싸고 draw(names) 가 돌려준 내용을 덧붙인다. names.add(범주, 접두사, 값) 으로 자원 이름을 받는다.
 * rewritePipeline 뒤에는 pdf.getPages() 가 옛 목록을 주므로(build-pages.ts 머리 주석) 부르는 쪽이 report.rebuilt.kept 로 쪽을 찾는다.
 * 결과: { ok, excessStreams(짝 없는 Q 사본을 만든 스트림 수), streams(원래 내용 스트림 수) }
 */
export function appendWrapped(pdf, leaf, draw) {
  const c = pdf.context;
  const contents = leaf.get(N("Contents"));
  const looked = contents === undefined ? undefined : c.lookup(contents);
  const list = contents === undefined ? [] : looked instanceof PDFArray ? looked.asArray() : [contents];
  const bal = contentBalance(list.map((x) => c.lookup(x)));
  if (bal === null) return { ok: false, excessStreams: 0, streams: list.length };
  const names = new Names(c, leaf);
  const body = draw(names);
  const head = c.register(c.stream("q\n"));
  // 꼬리는 앱(page-append.ts wrapAndAppend)과 같다: 열린 것을 열린 역순으로 닫고(bal.closing — 과제 5 수정 1회차에서 Balance 가
  // suffixQ·openText 대신 이것을 준다) 앞에 붙인 우리 q 를 닫는 Q 뒤에 본문
  if (!Array.isArray(bal.closing)) throw new Error("contentBalance 결과에 closing 이 없음 — Balance 모양이 바뀌었다");
  const tail = c.register(c.stream(`\n${bal.closing.map((op) => `${op}\n`).join("")}Q\n${body}\n`));
  leaf.set(N("Contents"), c.obj([head, ...withoutExcessQ(c, list, bal), tail]));
  return { ok: true, excessStreams: bal.excess.size, streams: list.length };
}

/** 불투명도 그래픽 상태(/ca·/CA) 사전 */
export const alphaState = (c, alpha) => c.obj({ Type: "ExtGState", ca: alpha, CA: alpha });

/** 쪽 공간(보이는 영역 왼쪽 아래 원점) 사각형 하나를 감싸 그리는 내용. box: [x0,y0,x1,y1] */
export function rectBody(names, c, box, rect, { fill = [0, 0.6, 1], stroke = [1, 0, 0], alpha = 0.5 } = {}) {
  const gs = names.add("ExtGState", "MPGs", alphaState(c, alpha));
  const [x, y, w, h] = rect;
  return `q /${gs} gs ${stroke.map(num).join(" ")} RG ${fill.map(num).join(" ")} rg 2 w 1 0 0 1 ${num(box[0])} ${num(box[1])} cm ${num(x)} ${num(y)} ${num(w)} ${num(h)} re B Q`;
}
