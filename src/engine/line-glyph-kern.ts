// 새 글자 사이 커닝(4단계 C D24): 다시 놓기에서 같은 새 조각(같은 글꼴 열쇠 — 쪽 하나·열쇠 하나마다 조각 하나)의 새 글자 둘이 맞닿을 때만,
// 그리고 보유 글꼴(저장소에 든 믿는 파일 — RegisteredFont.trusted)일 때만 그 글꼴의 GPOS/kern 값을 틈에 더한다. 사용자 글꼴은 0 — 신뢰하지
// 않는 GPOS 조회를 끝낼 수 없는 엔진 워커에서 하지 않는다(Global Constraints 18, 사전 검토 I11).
// 값 = fontkit layout(두 글자) 의 positions[0].xAdvance − glyphs[0].advanceWidth 를 1/1000em 으로(× 1000 / unitsPerEm). 설치본 @cantoo/fontkit 2.0.12
// types/index.d.ts(layout → GlyphRun.glyphs·positions, GlyphPosition.xAdvance)와 src/layout/LayoutEngine.js(GPOS 가 kern 을 하지 않으면 kern 표 —
// KernProcessor 가 xAdvance 에 더한다)로 확인, context7(/foliojs/fontkit)의 GlyphPosition 설명도 같다. 글자는 canon 의 대표 글자로 찍고, 나온
// 글리프가 두 번호와 다르면(GSUB 가 바꿈 — 합자 등) 0.
// 한계 둘(과제 7 수정 1 — m5): ① 첫 글자의 xAdvance 만 읽는다 — 쌍 조정을 둘째 글자의 xPlacement(xOffset)에 거는 글꼴이면 그 몫을 놓친다(보유 다섯
// 글꼴의 시험값 sans-400 AV −15 는 맞다). ② 양의 커닝이 가상의 공백 문턱(0.2em — line-group.ts virtualSpace)을 넘으면 다시 묶을 때 공백이 생겨
// 편집 글과 달라지므로 그 편집은 bad-layout 으로 거절된다(안전 쪽 — 커닝을 줄이지 않는다).
import type { NewGlyphId } from "./line-encode.ts";
import { registeredFont, type RegisteredFont } from "./font-registry.ts";
import { fontkitCall } from "./fontkit-call.ts";

/** 글꼴마다: "왼 번호,오른 번호" → 커닝(1/1000em) */
const memo = new WeakMap<RegisteredFont, Map<string, number>>();

function pairKern(font: RegisteredFont, l: number, r: number): number {
  const lc = font.canon.get(l), rc = font.canon.get(r);
  if (lc === undefined || rc === undefined) return 0;
  return fontkitCall(() => {
    const run = font.face.layout(String.fromCodePoint(...lc, ...rc));
    const [a, b] = run.glyphs, pos = run.positions?.[0];
    if (run.glyphs.length !== 2 || a!.id !== l || b!.id !== r || pos === undefined) return 0;
    const v = ((pos.xAdvance - a!.advanceWidth) * 1000) / font.face.unitsPerEm;
    return Number.isFinite(v) ? v : 0;
  });
}

/** 왼·오른 새 글자 사이에 더할 커닝(1/1000em). 둘 다 새 글자이고 같은 열쇠의 보유 글꼴일 때만, 아니면 0 */
export function glyphKern(left: NewGlyphId | undefined, right: NewGlyphId | undefined): number {
  if (left === undefined || right === undefined || left.key !== right.key) return 0;
  const font = registeredFont(left.key);
  if (!font.trusted) return 0;
  let m = memo.get(font);
  if (m === undefined) memo.set(font, (m = new Map()));
  const k = `${left.id},${right.id}`;
  let v = m.get(k);
  if (v === undefined) m.set(k, (v = pairKern(font, left.id, right.id)));
  return v;
}
