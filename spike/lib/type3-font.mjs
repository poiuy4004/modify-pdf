// 글자 윤곽을 그리기 명령(CharProcs)으로 담은 Type 3 폰트를 만든다(1A-2 Task 2).
// Chrome(Skia)이 인쇄한 Type 3(spike/fixtures/pdf/ko-chrome-pretendard*.pdf)의 관례를 따른다. 그 fixture 에서 읽은 관례:
//   - FontMatrix [1/upem 0 0 -1/upem 0 0]: 글리프 공간은 폰트 단위 그대로이고 y 가 아래로 자란다(윤곽의 y 를 뒤집어 적음).
//   - CharProc: 첫 줄 "wx 0 llx lly urx ury d1"(글리프 bbox, 빈 글리프는 0 0 0 0), 이어서 한 줄에 명령 하나씩
//     m / l / c(3차 곡선만) / h, 끝에 f(0 이 아닌 감기 규칙). 윤곽 끝점이 시작점과 다르면 시작점으로 가는 l 을 적은 뒤 h.
//     q/Q·색·d0 은 쓰지 않는다. 숫자는 정수로 적혔다(CFF 좌표가 정수라서). 빈 글리프는 d1 줄만 있고 f 가 없다.
//   - 코드 0 = .notdef(/g0), 글리프 이름 /g<글리프 번호 16진 대문자>, 1바이트 코드, Encoding/Differences 는 0 부터 LastChar 까지
//     모든 코드를 나열(안 쓰는 코드는 /g0), Widths 는 안 쓰는 코드 0, FirstChar 0.
//   - FontBBox = [min llx, max ury, max urx, min lly] (d1 상자들을 y 아래 방향 좌표에서 left, bottom, right, top 순으로 적은 것,
//     그래서 둘째 값이 넷째 값보다 크다. poppler 가 600dpi 에서 "Bad bounding box in Type 3 glyph" 를 내는 원인으로 보임).
//   - 폰트 사전에 /CIDToGIDMap /Identity 가 있고 /Resources 는 없다. ToUnicode 는 bfchar 로 쓰는 코드만.
//   - FontDescriptor 는 FontFile 이 없고 Chrome 의 Type 3 조각들이 한 개를 함께 쓴다.
// 맞추지 못한 것: 코드 배정(Chrome 은 글리프 번호 255개 단위 묶음마다 폰트를 나누고 코드 = 번호 − 묶음 시작 + 1,
// 여기서는 폰트 하나에 넣은 순서대로 1, 2, …), FontDescriptor 의 StemV(Chrome 값 94 의 출처를 찾지 못함 — descriptorRef 로
// 기존 것을 함께 쓰면 같아짐).
import { PDFString } from '@cantoo/pdf-lib';
import { fontkitPath } from './outline.mjs';

// Chrome 관례의 FontMatrix(폰트 단위 그대로, y 뒤집음).
export const chromeFontMatrix = (font) => [1 / font.unitsPerEm, 0, 0, -1 / font.unitsPerEm, 0, 0];

// 숫자 적기: 정수는 그대로, 아니면 소수 6자리까지(뒤 0 제거). Skia 처럼 앞의 0 을 뗀다(".5", "-.5").
export function fmtNum(v) {
  if (Object.is(v, -0)) v = 0;
  if (Number.isInteger(v)) return String(v);
  let s = v.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  if (s === '-0') return '0';
  return s.replace(/^(-?)0\./, '$1.');
}

function scales(font, fm) {
  if (fm[1] !== 0 || fm[2] !== 0 || fm[0] === 0 || fm[3] === 0) throw new Error(`대각 행렬이 아닌 FontMatrix 는 다루지 않음: ${fm}`);
  return { kx: 1 / (font.unitsPerEm * fm[0]), ky: 1 / (font.unitsPerEm * fm[3]) };
}

// 글리프 하나의 d1 값(글리프 공간): [wx, llx, lly, urx, ury]. 빈 글리프는 상자 0.
function glyphBox(glyph, kx, ky) {
  const wx = glyph.advanceWidth * kx;
  if (!glyph.path.commands.length) return [wx, 0, 0, 0, 0];
  // 상자는 조절점까지 넣은 상자(control box)다. 곡선에 꼭 맞는 상자(fontkit glyph.bbox)가 아니다: Chrome fixture 의
  // g1F7D 에서 Chrome 값 104 = 조절점 최솟값, 꼭 맞는 상자는 105.98 이었다(시험으로 확인). 바깥쪽 정수로 반올림하는 것은
  // Skia 가 정수 상자를 쓴다는 가정이다(fixture 의 CFF 좌표는 모두 정수라 이 가정은 시험되지 않음).
  const xs = [], ys = [];
  for (const s of fontkitPath(glyph)) for (let i = 1; i < s.length; i += 2) { xs.push(s[i] * kx); ys.push(s[i + 1] * ky); }
  return [wx, Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys)), Math.ceil(Math.max(...xs)), Math.ceil(Math.max(...ys))];
}

// 글리프 하나의 CharProc 내용(글자 그대로). 2차 곡선은 같은 모양의 3차 곡선으로 바꾼다.
export function charProcSource(font, glyph, fontMatrix = chromeFontMatrix(font)) {
  const { kx, ky } = scales(font, fontMatrix);
  const P = (x, y) => `${fmtNum(x * kx)} ${fmtNum(y * ky)}`;
  const [wx, llx, lly, urx, ury] = glyphBox(glyph, kx, ky);
  const lines = [`${fmtNum(wx)} 0 ${fmtNum(llx)} ${fmtNum(lly)} ${fmtNum(urx)} ${fmtNum(ury)} d1`];
  const path = fontkitPath(glyph);
  let cx = 0, cy = 0, sx = 0, sy = 0, open = false;
  const close = () => {
    if (!open) return;
    if (cx !== sx || cy !== sy) lines.push(`${P(sx, sy)} l`);
    lines.push('h');
    cx = sx; cy = sy; open = false;
  };
  for (const s of path) {
    if (s[0] === 'M') { close(); [cx, cy] = [sx, sy] = [s[1], s[2]]; lines.push(`${P(sx, sy)} m`); open = true; }
    else if (s[0] === 'L') { lines.push(`${P(s[1], s[2])} l`); [cx, cy] = [s[1], s[2]]; }
    else if (s[0] === 'C') { lines.push(`${P(s[1], s[2])} ${P(s[3], s[4])} ${P(s[5], s[6])} c`); [cx, cy] = [s[5], s[6]]; }
    else if (s[0] === 'Q') {
      const c1 = [cx + (2 / 3) * (s[1] - cx), cy + (2 / 3) * (s[2] - cy)];
      const c2 = [s[3] + (2 / 3) * (s[1] - s[3]), s[4] + (2 / 3) * (s[2] - s[4])];
      lines.push(`${P(...c1)} ${P(...c2)} ${P(s[3], s[4])} c`);
      [cx, cy] = [s[3], s[4]];
    } else close();
  }
  close();
  if (path.length) lines.push('f');
  return lines.join('\n') + '\n';
}

const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');
const utf16Hex = (s) => [...s].map((c) => { const cp = c.codePointAt(0); return cp > 0xffff ? hex(0xd800 + ((cp - 0x10000) >> 10), 4) + hex(0xdc00 + ((cp - 0x10000) & 0x3ff), 4) : hex(cp, 4); }).join('');

// Chrome 과 같은 모양의 ToUnicode CMap.
function toUnicodeCMap(entries) {
  return ['/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap', '/CIDSystemInfo', '<<  /Registry (Adobe)', '/Ordering (UCS)', '/Supplement 0', '>> def',
    '/CMapName /Adobe-Identity-UCS def', '/CMapType 2 def', '1 begincodespacerange', '<00> <FF>', 'endcodespacerange',
    `${entries.length} beginbfchar`, ...entries.map(([code, ch]) => `<${hex(code, 2)}> <${utf16Hex(ch)}>`), 'endbfchar',
    'endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end'].join('\n') + '\n';
}

// Chrome 과 같은 키의 FontDescriptor(FontFile 없음). StemV 는 CFF 의 StdVW(없으면 0)로 채운다(Chrome 값과 다를 수 있음).
function makeDescriptor(doc, font, kx, ky, subsetTag) {
  const os2 = font['OS/2'];
  const stretch = ['UltraCondensed', 'ExtraCondensed', 'Condensed', 'SemiCondensed', 'Normal', 'SemiExpanded', 'Expanded', 'ExtraExpanded', 'UltraExpanded'][(os2?.usWidthClass ?? 5) - 1] ?? 'Normal';
  const stdVW = font['CFF ']?.topDict?.Private?.StdVW ?? 0;
  return doc.context.register(doc.context.obj({
    Type: 'FontDescriptor',
    FontFamily: PDFString.of(font.familyName ?? ''),
    FontStretch: stretch,
    FontWeight: os2?.usWeightClass ?? 400,
    FontName: `${subsetTag}+${font.postscriptName}`,
    ItalicAngle: font.italicAngle,
    CapHeight: Math.round(font.capHeight * ky),
    StemV: Math.round(stdVW * Math.abs(kx)),
    XHeight: Math.round(font.xHeight * Math.abs(ky)),
    Flags: 4,
  }));
}

// fontkitFont 의 chars(문자열 또는 배열; 겹치면 한 번) 글리프를 담은 Type 3 폰트 사전을 doc 에 넣는다.
// 옵션: fontMatrix(기본 Chrome 관례), descriptorRef(기존 FontDescriptor 를 함께 쓸 때), subsetTag(기본 Chrome 과 같은 'AAAAAA').
// 반환: { ref, codeOf(char) → 1바이트 코드, fontMatrix }. 글자가 폰트에 없거나 254개를 넘으면 던진다.
// 한 글자 = cmap 의 글리프 하나(합자·문맥 대체 같은 글자 모양 바꾸기는 하지 않는다).
export function buildType3Font(doc, font, chars, { fontMatrix = chromeFontMatrix(font), descriptorRef = null, subsetTag = 'AAAAAA' } = {}) {
  const { kx, ky } = scales(font, fontMatrix);
  const list = [...new Set([...chars])];
  if (list.length > 254) throw new Error(`한 Type 3 폰트에 글자 ${list.length}개는 넣지 않음(1바이트 코드)`);
  const glyphs = [font.getGlyph(0), ...list.map((ch) => {
    const g = font.glyphForCodePoint(ch.codePointAt(0));
    if (!g || g.id === 0) throw new Error(`폰트에 없는 글자: ${ch} (${font.postscriptName})`);
    return g;
  })];
  const name = (g) => `g${hex(g.id, 1)}`;
  const procs = {};
  const boxes = glyphs.map((g) => glyphBox(g, kx, ky));
  for (const g of glyphs) procs[name(g)] ??= doc.context.register(doc.context.flateStream(charProcSource(font, g, fontMatrix)));
  // 빈 글리프(빈칸)의 0 상자는 합치지 않는다(Chrome fixture F6: 빈칸이 있어도 llx 104).
  const inked = boxes.filter((_, k) => glyphs[k].path.commands.length);
  const bbox = [Math.min(...inked.map((b) => b[1])), Math.max(...inked.map((b) => b[4])), Math.max(...inked.map((b) => b[3])), Math.min(...inked.map((b) => b[2]))];
  const toUnicode = doc.context.register(doc.context.flateStream(toUnicodeCMap(list.map((ch, k) => [k + 1, ch]))));
  const round = (v) => Number(fmtNum(v).replace(/^(-?)\./, '$10.'));
  const dict = doc.context.obj({
    Type: 'Font',
    Subtype: 'Type3',
    FontMatrix: fontMatrix,
    FirstChar: 0,
    LastChar: list.length,
    FontBBox: bbox.map(round),
    CIDToGIDMap: 'Identity',
    ToUnicode: toUnicode,
    FontDescriptor: descriptorRef ?? makeDescriptor(doc, font, kx, ky, subsetTag),
    Widths: boxes.map((b) => round(b[0])),
    Encoding: { Type: 'Encoding', Differences: [0, ...glyphs.map(name)] },
    CharProcs: Object.fromEntries(Object.entries(procs)),
  });
  // obj() 는 문자열을 이름으로 바꾸므로 Differences 의 이름은 그대로 PDFName 이 된다.
  const ref = doc.context.register(dict);
  const codes = new Map(list.map((ch, k) => [ch, k + 1]));
  return {
    ref,
    fontMatrix,
    codeOf: (ch) => { if (!codes.has(ch)) throw new Error(`이 Type 3 폰트에 없는 글자: ${ch}`); return codes.get(ch); },
  };
}
