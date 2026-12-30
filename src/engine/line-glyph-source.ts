// 등록소 글꼴의 글리프 찾기(4단계 C 과제 7 — 셋째 걸음의 GlyphSource). 과제 5 보류 N4: 등록소 얼굴의 글자 → 글리프는 canonicalize 가 정한
// 글자열(canon)의 역으로만 정한다 — fontkit hasGlyphForCodePoint·glyphForCodePoint 는 번호가 범위 밖인 코드도 있는 것으로 보아 쓰지 않는다.
// 그래서 한 글리프를 나눠 쓰는 글자 가운데 대표가 아닌 글자는 찾지 못한다(null → font-lacks): 그 글자를 넣으면 대표 글자로 되읽히기 때문이다
// (과제 6 보류 m6 — 되읽기도 같은 것을 거절한다). 합자 글자열(여러 글자)은 한 글자 찾기에 나오지 않는다.
// inked(윤곽이 비지 않음 — G1): 보유 글꼴(믿는 파일)은 fontkit 글리프 경로로 본다. 사용자 글꼴은 B 의 윤곽 문을 지나기 전에는 fontkit 에 윤곽을
// 묻지 않는다(Global Constraints 18) — 여기서는 문을 두 번 돌리지 않고 inked 를 참으로 두며, 윤곽 확인은 저장될 새 조각의 덮개 ink(문을 지나
// 읽는다 — D10 넣은 뒤 확인)가 한다. 조각을 만들 때 glyphSubset 이 같은 글리프에 문을 돌린다.
// 열쇠만 쥐고 부를 때 등록소에서 찾는다 — 잊힌 열쇠면 font-unknown(화면이 다시 등록한다).
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import { registeredFont, type RegisteredFont } from "./font-registry.ts";
import { fontkitCall } from "./fontkit-call.ts";
import type { GlyphSource } from "./line-encode.ts";

const SPACE = /^\p{White_Space}$/u;

/** 글꼴마다 한 번: 대표 글자 하나 → 글리프 번호 */
const byChar = new WeakMap<RegisteredFont, ReadonlyMap<string, number>>();
/** 보유 글꼴: 글리프 번호 → 윤곽이 있는가 */
const inkMemo = new WeakMap<RegisteredFont, Map<number, boolean>>();

function charMap(font: RegisteredFont): ReadonlyMap<string, number> {
  let m = byChar.get(font);
  if (m === undefined) {
    const out = new Map<string, number>();
    for (const [id, cps] of font.canon) if (id > 0 && cps.length === 1) out.set(String.fromCodePoint(cps[0]!), id);
    byChar.set(font, (m = out));
  }
  return m;
}

function inked(font: RegisteredFont, id: number): boolean {
  if (!font.trusted) return true; // 사용자 글꼴은 덮개 ink 가 확인한다(머리 주석)
  let memo = inkMemo.get(font);
  if (memo === undefined) inkMemo.set(font, (memo = new Map()));
  let v = memo.get(id);
  if (v === undefined) {
    v = fontkitCall(() => (font.face.getGlyph(id)?.path.commands.length ?? 0) > 0);
    memo.set(id, v);
  }
  return v;
}

/** 등록소 열쇠의 글리프 찾기 */
export function registrySource(key: GlyphFontKey): GlyphSource {
  return {
    key,
    glyphFor(char) {
      const font = registeredFont(key);
      const id = charMap(font).get(char);
      return id === undefined ? null : { id, inked: inked(font, id), space: SPACE.test(char) };
    },
  };
}
