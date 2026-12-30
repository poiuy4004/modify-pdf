// Type 3 글꼴의 글리프 프로그램(CharProcs)을 읽어 성질과 윤곽을 낸다(1A-2 Task 4 수정 1차 A6·D).
// outline.mjs 의 type3Path 는 채우기(f)만 받고 B(채우기+선) 등에서 던지므로, 조사용으로 연산자를 모두 세고 경로도 함께 만드는
// 별도 함수를 둔다(1A 코드는 건드리지 않음). 경로 형식은 outline.mjs 와 같다: [['M',x,y],['L',x,y],['C',…],['Z']], y 위쪽.
import { createHash } from 'node:crypto';
import { PDFName, PDFDict, PDFArray, PDFStream, PDFRef, PDFNumber } from '@cantoo/pdf-lib';
import { decodeStream } from './pdf-io.mjs';
import { parseContent } from './content-stream.mjs';
import { parseToUnicode } from './font-info.mjs';

const N = (s) => PDFName.of(s);
const look = (ctx, o) => (o instanceof PDFRef ? ctx.lookup(o) : o);
const dictOf = (o) => (o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null);
export const PAINT_OPS = ['f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'S', 's', 'n'];

// 처음 maxPages 쪽의 자원(폼 XObject 안 자원 포함, 순환 방지)에서 Type 3 글꼴을 모은다.
// 반환: Map<참조 문자열, { ref, dict, pages: 쪽 번호 배열(1부터) }>. 직접 객체 글꼴은 '직접#n' 열쇠.
export function collectType3Fonts(doc, { maxPages = 20 } = {}) {
  const ctx = doc.context, out = new Map();
  let direct = 0;
  const visitRes = (res, pageNo, seen) => {
    res = dictOf(look(ctx, res));
    if (!res) return;
    const fonts = dictOf(look(ctx, res.get(N('Font'))));
    for (const [, v] of fonts?.entries() ?? []) {
      const d = dictOf(look(ctx, v));
      if (!d || d.get(N('Subtype'))?.toString() !== '/Type3') continue;
      const key = v instanceof PDFRef ? v.toString() : `직접#${++direct}`;
      const e = out.get(key) ?? out.set(key, { ref: v, dict: d, pages: [] }).get(key);
      if (!e.pages.includes(pageNo)) e.pages.push(pageNo);
    }
    const xo = dictOf(look(ctx, res.get(N('XObject'))));
    for (const [, v] of xo?.entries() ?? []) {
      const s = look(ctx, v);
      if (!(s instanceof PDFStream) || s.dict.get(N('Subtype'))?.toString() !== '/Form') continue;
      const id = v instanceof PDFRef ? v.toString() : null;
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      visitRes(s.dict.get(N('Resources')), pageNo, seen);
    }
  };
  doc.getPages().slice(0, maxPages).forEach((p, i) => visitRes(p.node.Resources(), i + 1, new Set()));
  return out;
}

// 부호 → 글리프 이름(Encoding 사전의 Differences).
export function type3CodeNames(ctx, dict) {
  const enc = dictOf(look(ctx, dict.get(N('Encoding'))));
  const diffs = look(ctx, enc?.get(N('Differences')));
  const m = new Map();
  if (!(diffs instanceof PDFArray)) return m;
  for (let i = 0, cur = 0; i < diffs.size(); i++) {
    const it = look(ctx, diffs.get(i));
    if (it instanceof PDFName) m.set(cur++, it.decodeText()); else if (it instanceof PDFNumber) cur = it.asNumber();
  }
  return m;
}

// 글리프 프로그램 하나: 연산자 개수, d0/d1, 그림(BI/Do) 수, 글리프 공간 경로(m l c v y re h), 내용 해시.
export function readCharProc(stream) {
  const bytes = new Uint8Array(decodeStream(stream));
  const ops = parseContent(bytes).ops.filter((o) => !o.removed);
  const count = {}, path = [];
  let cur = [0, 0], start = [0, 0];
  const v = (o) => o.operands.map((a) => a.v);
  for (const o of ops) {
    count[o.op] = (count[o.op] ?? 0) + 1;
    const a = v(o);
    if (o.op === 'm') { path.push(['M', a[0], a[1]]); cur = start = [a[0], a[1]]; }
    else if (o.op === 'l') { path.push(['L', a[0], a[1]]); cur = [a[0], a[1]]; }
    else if (o.op === 'c') { path.push(['C', ...a]); cur = [a[4], a[5]]; }
    else if (o.op === 'v') { path.push(['C', cur[0], cur[1], ...a]); cur = [a[2], a[3]]; }
    else if (o.op === 'y') { path.push(['C', a[0], a[1], a[2], a[3], a[2], a[3]]); cur = [a[2], a[3]]; }
    else if (o.op === 're') { const [x, y, w, h] = a; path.push(['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']); cur = start = [x, y]; }
    else if (o.op === 'h') { path.push(['Z']); cur = start; }
  }
  return { count, path, images: (count.BI ?? 0) + (count.Do ?? 0), sha256: createHash('sha256').update(bytes).digest('hex') };
}

// 글꼴 하나의 성질과 글자별 em 경로. chars: Map<글자, em 경로>(ToUnicode 부호 순서, 공백·여러 글자 대응 제외, 처음 나온 부호).
export function readType3Font(ctx, dict) {
  const fm = look(ctx, dict.get(N('FontMatrix')));
  const fontMatrix = fm instanceof PDFArray ? Array.from({ length: fm.size() }, (_, k) => look(ctx, fm.get(k)).asNumber()) : null;
  const procs = dictOf(look(ctx, dict.get(N('CharProcs'))));
  const tuS = look(ctx, dict.get(N('ToUnicode')));
  const toUnicode = tuS instanceof PDFStream ? parseToUnicode(decodeStream(tuS)) : null;
  const names = type3CodeNames(ctx, dict);
  const glyphs = new Map(); // 이름 → readCharProc 결과
  for (const [k, s] of procs?.entries() ?? []) {
    const st = look(ctx, s);
    if (st instanceof PDFStream) glyphs.set(k.decodeText(), readCharProc(st));
  }
  const ops = {};
  for (const g of glyphs.values()) for (const [op, n] of Object.entries(g.count)) ops[op] = (ops[op] ?? 0) + n;
  const diagonal = fontMatrix && fontMatrix[1] === 0 && fontMatrix[2] === 0 && fontMatrix[4] === 0 && fontMatrix[5] === 0;
  const chars = new Map();
  for (const [code, str] of [...(toUnicode ?? new Map())].sort((a, b) => a[0] - b[0])) {
    if ([...str].length !== 1 || str.trim() === '' || chars.has(str) || !diagonal) continue;
    const g = glyphs.get(names.get(code));
    if (!g) continue;
    chars.set(str, g.path.map((s) => (s[0] === 'Z' ? ['Z'] : [s[0], ...s.slice(1).map((x, i) => x * (i % 2 === 0 ? fontMatrix[0] : fontMatrix[3]))])));
  }
  return {
    fontMatrix, diagonal, toUnicode: !!toUnicode, glyphCount: glyphs.size, ops,
    baseFont: dict.has(N('BaseFont')), fontDescriptor: dict.has(N('FontDescriptor')),
    images: [...glyphs.values()].reduce((n, g) => n + g.images, 0),
    // 잉크가 있는(경로에 M 이 있는) 글리프 프로그램의 해시만 — 빈 글리프는 어느 문서에나 같을 수 있다.
    inkHashes: [...glyphs.values()].filter((g) => g.path.some((s) => s[0] === 'M')).map((g) => g.sha256), chars,
    unicode: [...(toUnicode?.values() ?? [])],
  };
}

// 글자 종류(한글 음절 / 한글 자모 / 라틴·숫자 / 한자 / 그 밖).
export function charKind(ch) {
  const c = ch.codePointAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) return '한글음절';
  if ((c >= 0x1100 && c <= 0x11ff) || (c >= 0x3130 && c <= 0x318f)) return '한글자모';
  if (/[A-Za-z0-9]/.test(ch)) return '라틴숫자';
  if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0xf900 && c <= 0xfaff)) return '한자';
  return '기호기타';
}
