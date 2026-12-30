// 자원 덮개(4단계 C D9): 계획용 쪽 모형의 ResourceView 에 새 글자 조각(옆 문서의 Type0 폰트)을 새 이름으로 얹는다.
// 새 이름은 옆 문서 전용 리더(createFontReader(옆 문서 context, …) — 리더는 문서에 묶여 있다)로 읽은 LineFont 를 감싼 객체, 그 밖의 이름과
// 폰트가 아닌 자원은 원래 뷰 그대로다. 감싼 객체의 id 는 "glyph:<GlyphFontKey>:<꼬리표>"(glyphFontId) — 옆 문서마다 참조 번호가 같은 차례로
// 나므로("3 0 R" 꼴, 원본 폰트와도 겹친다) 참조 번호 id 를 그대로 두면 검사 3·상태 같음·간격 이어받기의 state.font 비교가 다른 폰트를 같다고 본다(사전 검토 C1).
// 감싸기는 원래 객체를 원형으로 둔 객체(Object.create) — 모든 값·메서드는 원래 객체의 것이고 id 만 제 것이다. 감싼 객체는 리더가 낸 것이 아니라
// fontContext 가 null 이다(원본 문서 출처가 아니므로 GlyphSet.owns 가 거짓). 감싼 객체의 자기 속성은 id 하나뿐이라 펼치기({...font})·structuredClone·
// postMessage 로 옮기면 값과 메서드가 사라진다 — 옮기지 말고 그대로 쓴다(과제 6 수정 1 — m7).
// 리더가 비동기라(CMap 받기) 덮개를 만들 때 새 폰트를 모두 읽어 둔다 — ResourceView.font 는 동기 함수다. 감싼 객체는 조각마다 하나(m5): 조각은
// 캐시로 쪽·호출 사이에 나눠 쓰이므로, 덮개마다 새로 감싸면 id 가 같은 다른 객체가 생겨 한 GlyphSet 에 섞일 때 신원이 겹친다. 조각마다 리더 하나로
// 한 번 읽는다(작은 조각 하나라 예산이 쌓일 걱정이 없다 — 처음 부른 쪽의 loadCMap 을 쓴다, Identity-H 라 받을 CMap 도 없다).
// 덮개는 쪽 자원에만 얹는다(폼 안의 자원은 원래 뷰 — 새 글자는 쪽 내용에만 쓴다).
import type { CMapLoader } from "./line-cmap.ts";
import { createFontReader, type LineFont } from "./line-font.ts";
import { glyphFontId, type GlyphSubset } from "./line-glyph-subset.ts";
import type { ResourceView } from "./line-resources.ts";

/** id 만 바꾼, 나머지는 font 에 맡기는 객체 */
function relabel(font: LineFont, id: string): LineFont {
  return Object.freeze(Object.create(font, { id: { value: id, enumerable: true } }) as LineFont);
}

/** 조각 → 감싼 LineFont(m5) */
const wrapped = new WeakMap<GlyphSubset, Promise<LineFont>>();

/** 조각의 감싼 LineFont(조각마다 하나) */
function subsetFont(subset: GlyphSubset, loadCMap: CMapLoader): Promise<LineFont> {
  let p = wrapped.get(subset);
  if (p === undefined) {
    p = createFontReader(subset.doc.context, loadCMap).read(subset.fontRef).then((f) => relabel(f, glyphFontId(subset)));
    p.catch(() => wrapped.delete(subset));
    wrapped.set(subset, p);
  }
  return p;
}

/**
 * base 에 added(자원 이름 → 옆 문서)를 얹은 뷰. 같은 조각은 어느 덮개·이름으로 얹어도 같은 LineFont 객체다.
 * added 의 이름이 base 의 폰트 이름과 겹치면 던진다(이름은 newFontNames 가 겹치지 않게 고른다 — 프로그래밍 오류)
 */
export async function overlayResources(base: ResourceView, added: ReadonlyMap<string, GlyphSubset>, loadCMap: CMapLoader): Promise<ResourceView> {
  const fonts = new Map<string, LineFont>();
  for (const [name, subset] of added) {
    if (base.font(name) !== null) throw new Error(`덮개 이름이 원래 폰트 자원과 겹친다: ${name}`);
    fonts.set(name, await subsetFont(subset, loadCMap));
  }
  return {
    font: (name) => fonts.get(name) ?? base.font(name),
    gsSetsFont: (name) => base.gsSetsFont(name),
    form: (name) => base.form(name),
    propsMarked: (name) => base.propsMarked(name),
    gsPaint: (name) => base.gsPaint(name),
    colorSpaceKind: (name) => base.colorSpaceKind(name),
  };
}
