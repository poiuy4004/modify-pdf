// 사용자 글꼴(4단계 C D17·D19·D21·D22): 글꼴 파일·이 PC 의 글꼴 바이트를 판정 워커로 살피고(거절은 까닭별 문구), 얼굴을 고르고, 열쇠를 바이트의
// sha-256(crypto.subtle)으로 지어 사용자 글꼴 창고에 넣은 뒤 조각마다 판정한다. 갈래는 판정 기억으로 정한다(line-font-decide.ts — accept 면
// imported, 내장되지 않은 조각 + 같은 이름이면 same-name, 그 밖은 사용자 파일로 넣되 fallback). 엔진 등록은 하지 않는다(엔진 클라이언트의 다시 등록 — D5).
import { foldName, sameFontName } from "../core/font-name-fold.ts";
import { userKey, type LineFontChoice } from "../core/glyph-font-key.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import type { FaceInfo } from "../judge/font-inspect.ts";
import { decideTag, faceName, faceNames, remember } from "./line-font-decide.ts";
import { judgeSlots, ONE_UNIT, type Run } from "./line-font-judge.ts";
import { FONT_FLOW_TEXT, FONT_REFUSAL_TEXT } from "./line-font-text.ts";
import { untilPicked } from "./until-aborted.ts";

const usable = (f: FaceInfo): boolean => f.embed === "editable" || f.embed === "installable";

/** 바이트의 sha-256 소문자 16진 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** 얼굴 고르기: preferred(이 PC 의 글꼴의 PS 이름) → 하나뿐 → 조각 이름과 접기로 같은 얼굴(하나일 때) → 사용자가 목록에서(pick-face) */
function pickFace(run: Run, faces: readonly FaceInfo[], needs: readonly GlyphNeed[], preferred: string | null): Promise<FaceInfo | null> {
  const byPs = preferred === null ? undefined : faces.find((f) => f.postscriptName === preferred);
  if (byPs !== undefined) return Promise.resolve(byPs);
  if (faces.length === 1) return Promise.resolve(faces[0]!);
  const base = needs[0]?.slot.baseName ?? "";
  const exact = faces.filter((f) => foldName(f.postscriptName) === foldName(base) || foldName(f.fullName) === foldName(base));
  const named = exact.length > 0 ? exact : faces.filter((f) => sameFontName(base, [f.postscriptName, f.fullName]));
  if (named.length === 1) return Promise.resolve(named[0]!);
  return untilPicked(run.signal, (resolve) => run.onState({ step: "pick-face", faces, pick: (index) => resolve(faces.find((f) => f.index === index) ?? null) }));
}

/** 살피기 → 얼굴 → 창고 → 판정 → 선택. 거절이면 failed(다시 시도 = 다른 길 고르기) 후 null. 얼굴을 고르지 않고 끊기면 null */
export async function fromBytes(run: Run, needs: readonly GlyphNeed[], bytes: Uint8Array, preferred: string | null, back: () => void): Promise<LineFontChoice | null> {
  const { deps } = run;
  run.onState({ step: "judging", at: 1, done: 0, total: 0, name: preferred ?? FONT_FLOW_TEXT.localName, unit: ONE_UNIT });
  const r = await deps.judge().inspect(bytes, run.signal);
  const refusal = "refused" in r ? r.refused : r.faces.some(usable) ? null : (r.faces[0]!.embed as Exclude<FaceInfo["embed"], "editable" | "installable">);
  if (refusal !== null || "refused" in r) {
    run.onState({ step: "failed", text: FONT_REFUSAL_TEXT[refusal ?? "broken"], retry: back });
    return null;
  }
  const face = await pickFace(run, r.faces.filter(usable), needs, preferred);
  if (face === null || run.signal.aborted) return null;
  const key = userKey(await sha256Hex(bytes), face.index);
  const name = faceName(face);
  deps.userFonts.put(key, bytes, { face, name });
  run.hold(key);
  await judgeSlots(run, needs.map((n) => n.slot), key, { bytes, face: face.index }, name);
  const choice: LineFontChoice = { key, tag: decideTag(needs, key, faceNames(face), deps.memory), name };
  remember(deps.memory, needs, choice);
  return choice;
}
