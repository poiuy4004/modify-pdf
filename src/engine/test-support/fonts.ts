// 시험 전용(3단계 과제 7): 보유 글꼴 파일(public/fonts/, docs/fonts.md)을 읽는다. 앱의 글꼴 목록(font-manifest.ts)은 과제 15 가 만든다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FontKey } from "../../core/objects.ts";
import type { AssetPayload } from "../protocol.ts";

const DIR = join(import.meta.dirname, "../../../public/fonts");

/** docs/fonts.md 의 목록 그대로 */
export const FONT_FILES: Readonly<Record<FontKey, string>> = {
  "sans-400": "noto-sans-kr-400.69975a0a.otf",
  "sans-700": "noto-sans-kr-700.5a6ceb28.otf",
  "serif-400": "noto-serif-kr-400.5ea012e1.otf",
  "serif-700": "noto-serif-kr-700.26340860.otf",
  "pen-400": "nanum-pen-script-400.6f0d1ab2.ttf",
};

const cache = new Map<FontKey, Uint8Array>();

/** 글꼴 파일 바이트(시험 안에서 한 번 읽어 같은 배열을 돌려준다 — 고치지 않는다) */
export function fontBytes(key: FontKey): Uint8Array {
  let b = cache.get(key);
  if (b === undefined) {
    b = new Uint8Array(readFileSync(join(DIR, FONT_FILES[key])));
    cache.set(key, b);
  }
  return b;
}

/** 요청에 싣는 글꼴 짐. 워커 경계처럼 복사본을 싣는다(구조화 복제와 같게 — 같은 바이트, 다른 배열) */
export function fontPayload(...keys: FontKey[]): AssetPayload["fonts"] {
  const out: Partial<Record<FontKey, Uint8Array>> = {};
  for (const k of keys) out[k] = fontBytes(k).slice();
  return out;
}
