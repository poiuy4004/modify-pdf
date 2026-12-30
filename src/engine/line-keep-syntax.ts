// 원점 유지 패치(line-keep.ts)·다시 놓기 패치(line-relayout-*.ts)의 문법 조각: 폰트 자원 이름 적기, 조각을 가를 때 짝을 잃는 괄호의 이스케이프,
// 낱말 경계를 지키는 끼우기(tokenPatch).
import type { Patch } from "./line-patch.ts";
import type { ShowPiece, ShowString } from "./text-show.ts";
import { LEFT_PAREN, RIGHT_PAREN, isDelimiter, isWhite } from "./content-lexer.ts";

const HASH = 0x23;
const BACKSLASH = 0x5c;

/** 정규 글자(공백·구분 글자가 아님) — 둘이 맞닿으면 한 낱말로 읽힌다(`-600` + `-3000` → pdf.js 는 −6003000) */
const regular = (c: number | undefined): boolean => c !== undefined && !isWhite(c) && !isDelimiter(c);

/**
 * 낱말(숫자·이름·연산자·괄호/꺾쇠로 시작·끝나는 조각 글)을 content[start, end) 자리에 적는 패치(과제 8 수정 1). 글의 첫 글자가 앞 바이트와,
 * 끝 글자가 뒤 바이트와 한 낱말로 붙을 수 있으면 그 쪽에 공백을 하나 더한다. 글이 비면(지우기) 남는 앞·뒤가 붙을 때 공백 하나를 남긴다.
 * 문자열 데이터 안을 고치는 패치(splicePiece·괄호 이스케이프)에는 쓰지 않는다 — 데이터에 공백을 넣으면 글이 바뀐다.
 * 같은 자리에 둘을 끼우는 경우: 다시 놓기·원점 유지는 한 자리에 정규 글자로 끝나는 끼우기를 둘 놓지 않는다(조각 앞·뒤 숫자는 조각마다 하나,
 * 나머지 끼우기는 구분 글자로 시작·끝난다)
 */
export function tokenPatch(content: Uint8Array, start: number, end: number, text: string): Patch {
  let t = text;
  if (t === "") t = regular(content[start - 1]) && regular(content[end]) ? " " : "";
  else {
    if (regular(t.charCodeAt(0)) && regular(content[start - 1])) t = ` ${t}`;
    if (regular(t.charCodeAt(t.length - 1)) && regular(content[end])) t = `${t} `;
  }
  return { start, end, bytes: Uint8Array.from(t, (c) => c.charCodeAt(0)) };
}

/** 글을 content 의 at 자리에 끼우는 패치(글은 한 바이트 글자들 — latin1). 낱말 경계는 부르는 쪽이 글로 지킨다(4단계 B 과제 3) */
export const insertText = (at: number, text: string): Patch => ({ start: at, end: at, bytes: Uint8Array.from(text, (c) => c.charCodeAt(0)) });

/** 이름 객체 표기(`/이름`): 0x21~0x7e 가운데 구분 글자·`#` 가 아닌 것은 그대로, 나머지 바이트는 `#xx`. 0xff 를 넘는 글자가 있으면 null */
export function pdfName(name: string): string | null {
  let out = "/";
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    if (c > 0xff) return null;
    out += c >= 0x21 && c <= 0x7e && c !== HASH && !isDelimiter(c) ? name[i] : `#${c.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

/** 리터럴 조각 안에서 이스케이프 없이 짝을 이룬 괄호(데이터 색인 쌍). 원문이 한 바이트 `(`·`)` 인 데이터 바이트만 짝을 이룬다(parseShow 와 같은 규칙) */
function bareParenPairs(content: Uint8Array, piece: ShowString): [number, number][] {
  const open: number[] = [];
  const pairs: [number, number][] = [];
  for (let k = 0; k < piece.data.length; k++) {
    const s = piece.at[2 * k]!;
    if (piece.at[2 * k + 1]! - s !== 1) continue;
    if (content[s] === LEFT_PAREN) open.push(k);
    else if (content[s] === RIGHT_PAREN && open.length > 0) pairs.push([open.pop()!, k]);
  }
  return pairs;
}

/**
 * 조각을 가르는 자리(cuts — 데이터 색인, 그 앞에서 가른다)와 지우는 구간(runs — 다른 사전으로 바꿔 적는 글자) 때문에 짝이 갈리는 괄호를
 * 남는 쪽마다 `\(`·`\)` 로 이스케이프한다(데이터는 같다). 가른 뒤에도 같은 덩어리 안의 짝은 그대로 둔다
 */
export function escapeSplitPairs(
  content: Uint8Array,
  pieces: readonly ShowPiece[],
  cuts: ReadonlyMap<number, readonly number[]>,
  runs: readonly { readonly piece: number; readonly from: number; readonly to: number }[],
): Patch[] {
  const out: Patch[] = [];
  for (const [index, at] of cuts) {
    const piece = pieces[index];
    if (piece === undefined || piece.kind !== "string" || piece.hex) continue;
    const removed = runs.filter((r) => r.piece === index);
    const zone = (x: number): number => (removed.some((r) => x >= r.from && x < r.to) ? -1 : at.filter((c) => c <= x).length);
    for (const [a, b] of bareParenPairs(content, piece)) {
      if (zone(a) === zone(b)) continue;
      for (const x of [a, b]) {
        if (zone(x) < 0) continue;
        const s = piece.at[2 * x]!;
        out.push({ start: s, end: s + 1, bytes: Uint8Array.of(BACKSLASH, content[s]!) });
      }
    }
  }
  return out;
}
