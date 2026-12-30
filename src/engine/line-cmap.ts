// 합성 폰트의 인코딩 CMap: 데이터 바이트 → 코드(codespace) → CID, 그리고 CID → 코드(역방향).
// 내장 CMap 스트림(글)은 line-cmap-text.ts, 미리 정의된 CMap(bcmap 이진)은 line-bcmap.ts 가 표로 읽고, 여기서 usecmap 을 잇는다.
// usecmap 잇기는 PDF.js(6.5.438 extendCMap)와 같다: 자기 항목이 이기고 받은 CMap 은 자기에게 없는 코드만 채운다. codespace 는
// 자기 것이 하나도 없을 때만 받은 것을 쓴다. 미리 정의된 CMap 의 바이트는 주입식 로더가 준다(워커는 같은 출처 fetch, 시험은 파일).
import { byCode, codeKey, splitCodes, unitBytes, unitOfKey, type Budget, type CodeTable } from "./line-cmap-table.ts";
import { parseCMapText } from "./line-cmap-text.ts";
import { readBinaryCMap } from "./line-bcmap.ts";
import { MAX_USE_DEPTH } from "./line-font-limits.ts";

/** 미리 정의된 CMap 의 bcmap 바이트를 준다. 없으면 null */
export type CMapLoader = (name: string) => Promise<Uint8Array | null>;
export interface CodeUnit { readonly code: number; readonly bytes: number }
export interface CMap {
  readonly vertical: boolean;
  /** 데이터 바이트를 코드로 나눈다(codespace — 가장 짧게 맞는 범위). 맞는 범위가 없으면 null */
  split(data: Uint8Array): CodeUnit[] | null;
  /** 코드 → CID(없으면 null) */
  cid(code: number, bytes: number): number | null;
  /** CID → 이 CMap 이 그 CID 로 보내는 코드들(역방향) */
  codesOf(cid: number): readonly CodeUnit[];
}

/**
 * 문서가 준 CMap 이름이 로더의 주소(워커는 같은 출처 pdfjs/cmaps/<이름>.bcmap)가 되므로 경로·URL 글자를 막는다: 영숫자로 시작, 영숫자·"."·"_"·"-"
 * 만, 64자까지, ".." 없음(설치본 이름 168개는 모두 이 꼴이다 — 2026-12-21 확인). "/"·"\\"·"%"·"?"·"#"·공백은 글자 집합에서 빠진다.
 */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const isCMapName = (name: string): boolean => NAME.test(name) && !name.includes("..");

class TableCMap implements CMap {
  private reverse: Map<number, CodeUnit[]> | null = null;
  private readonly table: CodeTable;
  private readonly use: CMap | null;
  readonly codespace: CodeTable["codespace"];
  readonly vertical: boolean;
  constructor(table: CodeTable, use: CMap | null) {
    this.table = table;
    this.use = use;
    this.vertical = table.vertical;
    const own = table.codespace.some((r) => r.length > 0);
    this.codespace = own || use === null ? table.codespace : codespaceOf(use);
  }
  split(data: Uint8Array): CodeUnit[] | null { return splitCodes(this.codespace, data); }
  /** 이 CMap 의 codespace 로 읽었을 때 바로 그 코드 하나인가 */
  private valid(u: CodeUnit): boolean {
    const back = this.split(unitBytes(u));
    return back !== null && back.length === 1 && back[0]!.bytes === u.bytes;
  }
  cid(code: number, bytes: number): number | null {
    const v = this.table.entries.get(codeKey(code, bytes));
    if (typeof v === "number") return v;
    return v === undefined && this.use !== null ? this.use.cid(code, bytes) : null;
  }
  codesOf(cid: number): readonly CodeUnit[] {
    if (this.reverse === null) {
      this.reverse = new Map();
      for (const [key, v] of this.table.entries) {
        if (typeof v !== "number") continue;
        const list = this.reverse.get(v) ?? [];
        list.push(unitOfKey(key));
        this.reverse.set(v, list);
      }
    }
    const own = this.reverse.get(cid) ?? [];
    const inherited = (this.use?.codesOf(cid) ?? []).filter((u) => !this.table.entries.has(codeKey(u.code, u.bytes)));
    return [...own, ...inherited].filter((u) => this.valid(u)).sort(byCode);
  }
}

/** Identity-H·Identity-V: 2바이트 코드 = CID */
class IdentityCMap implements CMap {
  readonly vertical: boolean;
  constructor(vertical: boolean) { this.vertical = vertical; }
  split(data: Uint8Array): CodeUnit[] | null { return splitCodes(IDENTITY_SPACE, data); }
  cid(code: number, bytes: number): number | null { return bytes === 2 && code >= 0 && code <= 0xffff ? code : null; }
  codesOf(cid: number): readonly CodeUnit[] { return Number.isInteger(cid) && cid >= 0 && cid <= 0xffff ? [{ code: cid, bytes: 2 }] : []; }
}
const IDENTITY_SPACE: [number, number][][] = [[], [[0, 0xffff]], [], []];

/** 받은 CMap 의 codespace(이 파일의 두 구현만 있다) */
function codespaceOf(cm: CMap): CodeTable["codespace"] {
  return cm instanceof TableCMap ? cm.codespace : IDENTITY_SPACE;
}

/** 내장 CMap 스트림(풀어 둔 바이트). use 는 그 스트림의 /UseCMap(또는 글 안의 usecmap)이 가리키는 CMap. 깨진 꼴·상한 초과면 던진다 */
export function parseEmbeddedCMap(stream: Uint8Array, use: CMap | null): CMap {
  return new TableCMap(parseCMapText(stream), use);
}

/** 이미 읽은 CMap 글의 표(parseCMapText)로 — 부르는 쪽이 표의 useName 을 보고 받을 CMap 을 찾은 뒤 같은 표를 다시 읽지 않게 */
export function cmapFromTable(table: CodeTable, use: CMap | null): CMap {
  return new TableCMap(table, use);
}


/** bcmap 이진. use 는 머리의 usecmap 이 가리키는 CMap(부르는 쪽이 usedCMapName 으로 읽어 준다). 깨졌으면 던진다 */
export function parseBinaryCMap(bcmap: Uint8Array, use: CMap | null): CMap {
  return new TableCMap(readBinaryCMap(bcmap), use);
}

/** bcmap 머리의 usecmap 이름(없으면 null). 깨졌으면 null */
export function usedCMapName(bcmap: Uint8Array): string | null {
  try {
    return readBinaryCMap(bcmap).useName;
  } catch {
    return null;
  }
}

/**
 * 이름으로 읽는다(usecmap 을 따라간다). Identity-H·Identity-V 는 로더 없이 만든다. 읽지 못하면 null(던지지 않는다).
 * budget 이 있으면 사슬의 표마다 넣는 대로 센다(받는 바탕 CMap 도 — 넘으면 null).
 */
export async function loadNamedCMap(name: string, load: CMapLoader, budget?: Budget): Promise<CMap | null> {
  return loadDepth(name, load, [], budget);
}

async function loadDepth(name: string, load: CMapLoader, seen: readonly string[], budget: Budget | undefined): Promise<CMap | null> {
  if (name === "Identity-H" || name === "Identity-V") return new IdentityCMap(name === "Identity-V");
  if (!isCMapName(name) || seen.includes(name) || seen.length >= MAX_USE_DEPTH) return null;
  try {
    const bytes = await load(name);
    if (bytes === null) return null;
    const table = readBinaryCMap(bytes, budget);
    const use = table.useName === null ? null : await loadDepth(table.useName, load, [...seen, name], budget);
    if (table.useName !== null && use === null) return null;
    return new TableCMap(table, use);
  } catch {
    return null;
  }
}
