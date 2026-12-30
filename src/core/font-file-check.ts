// 글꼴 파일 바이트의 순수 검사(4단계 C D17) — 판정 워커의 살피기(judge/font-inspect.ts)와 엔진 등록소(engine/font-registry-open.ts)가
// 같은 규칙을 쓰도록 여기 한 곳에 둔다. fontkit 을 부르지 않는다(바이트 길이로 막은 표 디렉터리만 읽는다).
import { readCollectionOffsets, readDirectory, tablesInBounds, type SfntDirectory } from "./sfnt-directory.ts";

export type FontFileRefusal = "too-large" | "format" | "broken" | "no-usable-face";

const OTTO = 0x4f54544f;
const TRUE = 0x74727565;
const TTCF = 0x74746366;
const TRUETYPE = 0x00010000;

const magicOf = (b: Uint8Array): number => new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(0);
const cff2Only = (d: SfntDirectory): boolean => d.version === OTTO && d.tables.has("CFF2") && !d.tables.has("CFF ");

/** 얼굴 하나의 표 디렉터리를 미리 가린다: 읽을 수 있으면 디렉터리, 아니면 사유(단일·모음 모두 같은 사유를 쓴다) */
function precheck(b: Uint8Array, at: number): SfntDirectory | FontFileRefusal {
  const d = readDirectory(b, at);
  if (d === null || !tablesInBounds(b, d)) return "broken";
  return cff2Only(d) ? "format" : d;
}

/** 머리 꼬리표로 단일·모음을 가르고 얼굴마다(얼굴 번호 차례) 미리 가린다. 머리 자체가 거절이면 사유 */
export function fontDirectories(b: Uint8Array): readonly (SfntDirectory | FontFileRefusal)[] | FontFileRefusal {
  if (b.length < 4) return "broken";
  const magic = magicOf(b);
  if (magic === TTCF) {
    const offs = readCollectionOffsets(b);
    return offs === null ? "broken" : offs.map((o) => precheck(b, o));
  }
  if (magic !== OTTO && magic !== TRUE && magic !== TRUETYPE) return "format";
  return [precheck(b, 0)];
}

/**
 * 모음에서 미리 거른 얼굴이 있으면 fontkit 이 그 오프셋에서 던져 모음 전체가 못 열린다 — 머리의 복사본에서 그 오프셋을 읽을 수 있는 얼굴의
 * 것으로 바꿔 둔다(원본은 그대로). 읽을 수 있는 얼굴의 오프셋은 바꾸지 않으므로 얼굴 번호 N 은 고치기 전과 같은 얼굴(같은 표 바이트)이다 —
 * 살피기와 등록소가 둘 다 이 복사본으로 열어 "살핀 얼굴 = 넣는 얼굴"을 지킨다
 */
export function healCollection(b: Uint8Array, dirs: readonly (SfntDirectory | FontFileRefusal)[]): Uint8Array {
  if (dirs.length < 2 || !dirs.some((d) => typeof d === "string") || magicOf(b) !== TTCF) return b;
  const offs = readCollectionOffsets(b)!;
  const good = offs.find((_, i) => typeof dirs[i] !== "string");
  if (good === undefined) return b;
  const copy = b.slice();
  const v = new DataView(copy.buffer);
  dirs.forEach((d, i) => { if (typeof d === "string") v.setUint32(12 + i * 4, good); });
  return copy;
}
