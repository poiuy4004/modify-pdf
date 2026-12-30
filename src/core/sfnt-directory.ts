// sfnt 표 디렉터리 읽기(4단계 C D17) — 믿을 수 없는 바이트이므로 모든 읽기를 길이로 막는다.
// fontkit 은 OS/2 의 fsType 을 객체로 내므로 두 바이트를 여기서 직접 읽는다.
import { FONT_FILE_MAX_FACES, FONT_FILE_MAX_TABLES } from "./glyph-font-limits.ts";

export interface SfntTable { readonly offset: number; readonly length: number }
export interface SfntDirectory { readonly version: number; readonly tables: ReadonlyMap<string, SfntTable> }

const DIR_HEAD = 12;
const RECORD = 16;
const FS_TYPE_AT = 8; // OS/2: version·xAvgCharWidth·usWeightClass·usWidthClass 각 2바이트 뒤

const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);
const tagAt = (b: Uint8Array, at: number): string => String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);

/** at 에서 시작하는 sfnt 표 디렉터리. 머리·기록이 바이트 밖이거나 꼬리표가 겹치면 null(명세상 꼬리표는 하나씩 — fontkit 은 겹치면 마지막 기록을 쓰므로 첫 기록만 보면 검사가 우회된다) */
export function readDirectory(b: Uint8Array, at: number): SfntDirectory | null {
  if (!Number.isInteger(at) || at < 0 || at + DIR_HEAD > b.length) return null;
  const v = view(b);
  const count = v.getUint16(at + 4);
  if (count > FONT_FILE_MAX_TABLES || at + DIR_HEAD + count * RECORD > b.length) return null;
  const tables = new Map<string, SfntTable>();
  for (let i = 0; i < count; i++) {
    const r = at + DIR_HEAD + i * RECORD;
    if (tables.has(tagAt(b, r))) return null;
    tables.set(tagAt(b, r), { offset: v.getUint32(r + 8), length: v.getUint32(r + 12) });
  }
  return { version: v.getUint32(at), tables };
}

/** 모음(ttcf) 머리의 얼굴 디렉터리 오프셋들. 머리가 깨졌거나 얼굴이 너무 많으면 null */
export function readCollectionOffsets(b: Uint8Array): number[] | null {
  if (b.length < DIR_HEAD) return null;
  const v = view(b);
  const n = v.getUint32(8);
  if (n === 0 || n > FONT_FILE_MAX_FACES || DIR_HEAD + n * 4 > b.length) return null;
  return Array.from({ length: n }, (_, i) => v.getUint32(DIR_HEAD + i * 4));
}

/** OS/2 표의 버전과 fsType. 표가 없거나 바이트 밖이면 null */
export function readOs2(b: Uint8Array, dir: SfntDirectory): { readonly version: number; readonly fsType: number } | null {
  const t = dir.tables.get("OS/2");
  if (t === undefined || t.length < FS_TYPE_AT + 2 || t.offset + FS_TYPE_AT + 2 > b.length) return null;
  const v = view(b);
  return { version: v.getUint16(t.offset), fsType: v.getUint16(t.offset + FS_TYPE_AT) };
}

/** 모든 표가 바이트 안에 들어 있는가(잘린 파일을 가린다 — fontkit 은 표를 늦게 읽어 잘린 파일도 열리기 때문) */
export function tablesInBounds(b: Uint8Array, dir: SfntDirectory): boolean {
  for (const t of dir.tables.values()) if (t.offset + t.length > b.length) return false;
  return true;
}
