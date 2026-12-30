// 판정 워커의 후보 얼굴(4단계 C 과제 10): 사용자·보유 글꼴 바이트를 fontkit 으로 열어 판정의 JudgeFace 로 감싼다.
// 바이트는 믿지 않는다 — 살피기와 같은 길(fontDirectories → healCollection → fontkit)로 열고, 윤곽을 묻기 전에 B 최종 수정의 문
// (engine/line-font-ttf-gate.ts·line-font-cff-gate.ts)을 글리프마다 지난다. 문이 닫힌 글리프는 path·advance 모두 모름(null·NaN —
// 판정이 비교에서 빼거나 어긋남으로 센다). fontkit 의 advanceWidth 도 cbox 를 구하느라 윤곽을 푼다(설치본 src/glyph/Glyph.js _getMetrics)
// 그래서 폭도 문을 지난다.
// 예산: 글리프 하나의 상한(깊이·부품·점·일 — GLYPH_*_LIMIT)은 엔진과 같다. 폰트 전체 예산(FONT_GLYPH_WORK_LIMIT)은 두지 않는다 — 구제(전체 견주기)가
// 후보의 모든 글리프를 보아야 하고, 이 워커는 취소 = terminate 라 막혀도 화면이 멈추지 않는다(D18). 상한은 글리프마다(GLYPH_WORK_LIMIT)이고
// 폰트 전체는 무한(얼굴마다 FontWork(Infinity) 하나) — 일의 끝은 글리프 수 × 글리프 상한이며 terminate 가 받친다.
// em 은 v × (1 / unitsPerEm) 으로 만든다(선행 측정 glyphEm 과 같은 식 — 경계 판정이 갈리지 않게, 과제 1 검토 m6).
import type { Font as FontkitFont } from "@cantoo/fontkit";
import type { EmCmd, EmPath } from "../core/em-path.ts";
import { fontDirectories, healCollection } from "../core/font-file-check.ts";
import { cffGate } from "../engine/line-font-cff-gate.ts";
import { FontWork, type GlyphGate } from "../engine/line-font-gate.ts";
import { trueTypeGate } from "../engine/line-font-ttf-gate.ts";
import type { JudgeFace } from "./same-font.ts";

type FontkitModule = typeof import("@cantoo/fontkit");
interface Command { readonly command: string; readonly args: readonly number[] }
const LETTER: Readonly<Record<string, EmCmd[0]>> = { moveTo: "M", lineTo: "L", quadraticCurveTo: "Q", bezierCurveTo: "C", closePath: "Z" };

/** 바이트에서 얼굴 하나를 연다(모음이면 face 번째). 열지 못하면 null */
export function openFace(fk: FontkitModule, bytes: Uint8Array, face: number): FontkitFont | null {
  const dirs = fontDirectories(bytes);
  if (typeof dirs === "string" || !(face >= 0 && face < dirs.length) || typeof dirs[face] === "string") return null;
  try {
    const top = fk.create(healCollection(bytes, dirs));
    const f = "fonts" in top ? top.fonts[face] : face === 0 ? top : undefined;
    return f ?? null;
  } catch {
    return null;
  }
}

/** fontkit 경로 명령 → EmPath(모르는 명령이면 null) */
function emPath(commands: readonly Command[], k: number): EmPath | null {
  const out: EmCmd[] = [];
  for (const c of commands) {
    const letter = LETTER[c.command];
    if (letter === undefined) return null;
    out.push((letter === "Z" ? ["Z"] : [letter, ...c.args.map((v) => v * k)]) as unknown as EmCmd);
  }
  return out;
}

/** 문(글리프마다 한 번 — 결과를 기억한다) */
function memoGate(font: FontkitFont): GlyphGate {
  const tables = (font as unknown as { directory?: { tables?: Record<string, unknown> } }).directory?.tables;
  const work = new FontWork(Infinity);
  const gate = tables !== undefined && "CFF " in tables ? cffGate(font, work) : trueTypeGate(font, work);
  const memo = new Map<number, boolean>();
  return (gid) => {
    let open = memo.get(gid);
    if (open === undefined) {
      open = gate !== null && gate(gid);
      memo.set(gid, open);
    }
    return open;
  };
}

/** fontkit 얼굴을 판정의 JudgeFace 로 */
export function judgeFaceOf(font: FontkitFont): JudgeFace {
  const k = 1 / font.unitsPerEm;
  const gate = memoGate(font);
  const n = font.numGlyphs;
  const ok = (id: number): boolean => Number.isInteger(id) && id >= 0 && id < n && gate(id);
  return {
    unitsPerEm: font.unitsPerEm,
    numGlyphs: n,
    glyphForCodePoint(cp) {
      try {
        const g = font.glyphForCodePoint(cp);
        return g ? { id: g.id } : null;
      } catch {
        return null;
      }
    },
    advance: (id) => {
      try {
        return ok(id) ? (font.getGlyph(id)?.advanceWidth ?? NaN) : NaN;
      } catch {
        return NaN;
      }
    },
    path: (id) => {
      try {
        const g = ok(id) ? font.getGlyph(id) : null;
        return g ? emPath(g.path.commands as readonly Command[], k) : null;
      } catch {
        return null;
      }
    },
  };
}
