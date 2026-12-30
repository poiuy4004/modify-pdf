// 쪽의 폰트 사전을 해석한다: 종류, 글자 대응표, 글자 폭, 폰트 프로그램.
import { PDFName, PDFArray, PDFDict, PDFNumber, PDFStream, PDFRef, PDFString, PDFHexString } from '@cantoo/pdf-lib';
import { decodeStream } from './pdf-io.mjs';
import { parseEmbeddedCMap, loadPredefinedCMap, decodeWithCMap, lookupCid, ucs2Text } from './cmap.mjs';
import { getEncoding, unicodeForGlyphName } from './pdfjs-data.mjs';

const N = (s) => PDFName.of(s);

export function parseToUnicode(bytes) {
  const s = Buffer.from(bytes).toString('latin1');
  const map = new Map();
  const hexToStr = (h) => {
    const buf = Buffer.from(h, 'hex');
    let out = '';
    for (let k = 0; k + 1 < buf.length; k += 2) out += String.fromCharCode((buf[k] << 8) | buf[k + 1]);
    return out;
  };
  // usecmap: 미리 정의된 UCS2 CMap(예: Adobe-Korea1-UCS2)을 먼저 깔고, 이 스트림의 항목이 덮어쓴다(수정: run1 뒤, archives 문서).
  const use = s.match(/\/([^\s/]+)\s+usecmap/);
  if (use) {
    const base = loadPredefinedCMap(use[1]);
    if (base) for (const cid of base.bf.keys()) map.set(cid, ucs2Text(base, cid));
  }
  for (const m of s.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const p of m[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g)) map.set(parseInt(p[1], 16), hexToStr(p[2]));
  }
  for (const m of s.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const p of m[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([^\]]*)\])/g)) {
      const lo = parseInt(p[1], 16);
      const hi = parseInt(p[2], 16);
      if (p[3] !== undefined) {
        const base = hexToStr(p[3]);
        const head = base.slice(0, -1);
        const last = base.charCodeAt(base.length - 1);
        for (let c = lo; c <= hi; c++) map.set(c, head + String.fromCharCode(last + (c - lo)));
      } else {
        const items = [...p[4].matchAll(/<([0-9A-Fa-f]*)>/g)];
        for (let c = lo; c <= hi && c - lo < items.length; c++) map.set(c, hexToStr(items[c - lo][1]));
      }
    }
  }
  return map;
}

// 합성 폰트(Type0)의 폭 배열 W: "c [w1 w2 …]" 또는 "c처음 c끝 w" 형식이 섞여 있다.
export function parseCidWidths(W) {
  const m = new Map();
  let k = 0;
  while (k < W.size()) {
    const first = W.lookup(k, PDFNumber).asNumber();
    const second = W.lookup(k + 1);
    if (second instanceof PDFArray) {
      for (let j = 0; j < second.size(); j++) m.set(first + j, second.lookup(j, PDFNumber).asNumber());
      k += 2;
    } else {
      const w = W.lookup(k + 2, PDFNumber).asNumber();
      for (let c = first; c <= second.asNumber(); c++) m.set(c, w);
      k += 3;
    }
  }
  return m;
}

function nameOf(obj) {
  return obj instanceof PDFName ? obj.decodeText() : obj instanceof PDFDict ? '(사전)' : obj ? '(스트림)' : null;
}

// 형식을 강제하지 않는 조회(맞지 않는 형식이면 undefined). pdf-lib 의 lookupMaybe(형식) 는 형식이 다르면 던진다.
const get = (dict, key) => {
  if (!dict) return undefined;
  const d = dict instanceof PDFStream ? dict.dict : dict;
  const v = d.get(N(key));
  return v instanceof PDFRef ? d.context.lookup(v) : v;
};
const num = (o) => (o instanceof PDFNumber ? o.asNumber() : undefined);
const strOf = (o) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : null);

// 단순 폰트의 코드 → 글리프 이름 표(256). Encoding 이름·사전(BaseEncoding+Differences)을 반영한다.
// 기본 인코딩을 정할 수 없으면(내장 Type1 의 자체 인코딩, 기호 TrueType) base 는 null 이고 Differences 만 쓴다.
function simpleGlyphNames(dict, subtype, descriptor) {
  const enc = get(dict, 'Encoding');
  const flags = num(get(descriptor, 'Flags')) ?? 0;
  const symbolic = (flags & 4) !== 0;
  const embedded = !!descriptor && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => descriptor.has(N(k)));
  let baseName = null;
  if (enc instanceof PDFName) baseName = enc.decodeText();
  else if (enc instanceof PDFDict) baseName = get(enc, 'BaseEncoding') instanceof PDFName ? get(enc, 'BaseEncoding').decodeText() : null;
  // 이름이 없을 때의 기본: 내장하지 않은 비기호 폰트는 StandardEncoding. 내장 Type1·기호 폰트·Type3 은 정할 수 없음.
  if (!baseName && subtype !== 'Type3' && !symbolic && !(embedded && subtype !== 'TrueType')) baseName = 'StandardEncoding';
  const base = baseName ? getEncoding(baseName) : null;
  const names = base ? [...base] : new Array(256).fill('');
  let baseKnown = !!base;
  if (enc instanceof PDFDict) {
    const diff = get(enc, 'Differences');
    if (diff instanceof PDFArray) {
      let code = 0;
      for (let k = 0; k < diff.size(); k++) {
        const o = diff.lookup(k);
        if (o instanceof PDFNumber) code = o.asNumber();
        else if (o instanceof PDFName) { if (code >= 0 && code < 256) names[code] = o.decodeText(); code++; }
      }
    }
  }
  const dingbats = /ZapfDingbats/.test(nameOf(get(dict, 'BaseFont')) ?? '');
  return { names, baseKnown, baseName, dingbats, symbolic };
}

// 폰트 전체를 지원하지 못하는 이유(있으면 이 폰트의 모든 글자에 붙는다).
const VERTICAL = 'vertical-writing';

function describe(resName, ref, dict) {
  const subtype = get(dict, 'Subtype') instanceof PDFName ? get(dict, 'Subtype').decodeText() : null;
  const baseFont = nameOf(get(dict, 'BaseFont'));
  const encoding = nameOf(get(dict, 'Encoding'));
  const tu = get(dict, 'ToUnicode');
  const toUnicode = tu instanceof PDFStream ? parseToUnicode(decodeStream(tu)) : null;
  const twoByte = subtype === 'Type0';

  let descriptor;
  let widths = new Map();
  let defaultWidth = 0;
  let widthsKnown = false;
  let fontMatrix = null;
  let scale = 1; // 폭을 1000분율로 환산하는 배율 (Type3 만 1 이 아니다)
  let fontUnsupported = null;
  let cmap = null; // Type0: 코드 → CID (null 이면 Identity)
  let ucs2 = null; // Type0: ToUnicode 가 없을 때 CID → 유니코드(Adobe 문자 모음)
  let vertical = false;
  let glyphNames = null;
  if (twoByte) {
    const descs = get(dict, 'DescendantFonts');
    const desc = descs instanceof PDFArray ? descs.lookup(0) : undefined;
    if (!(desc instanceof PDFDict)) throw new Error('DescendantFonts 가 없음');
    descriptor = get(desc, 'FontDescriptor');
    defaultWidth = num(get(desc, 'DW')) ?? 1000;
    const W = get(desc, 'W');
    if (W instanceof PDFArray) {
      widths = parseCidWidths(W);
      widthsKnown = true; // 실제 폭 표(W)가 있을 때만. DW 만 있으면 기본값이므로 false.
    }
    const enc = get(dict, 'Encoding');
    if (enc instanceof PDFName) {
      const e = enc.decodeText();
      if (e === 'Identity-H' || e === 'Identity-V') vertical = e === 'Identity-V';
      else {
        cmap = loadPredefinedCMap(e);
        if (!cmap) fontUnsupported = `cmap-unavailable:${e}`;
        else vertical = cmap.vertical;
      }
    } else if (enc instanceof PDFStream) {
      try {
        cmap = parseEmbeddedCMap(Buffer.from(decodeStream(enc)).toString('latin1'));
        vertical = cmap.vertical || num(get(enc, 'WMode')) === 1;
      } catch (e) { fontUnsupported = `cmap-unreadable:${String(e.message ?? e).slice(0, 60)}`; }
    } else fontUnsupported = 'cmap-missing';
    if (vertical) fontUnsupported = VERTICAL;
    const csi = get(desc, 'CIDSystemInfo');
    const registry = strOf(get(csi, 'Registry'));
    const ordering = strOf(get(csi, 'Ordering'));
    // pdfjs buildToUnicode 와 같은 조건: 미리 정의된 CMap 이거나 Adobe 의 CJK 문자 모음이면 UCS2 CMap 으로 CID → 유니코드.
    if (!toUnicode && registry === 'Adobe' && ['GB1', 'CNS1', 'Japan1', 'Korea1'].includes(ordering)) ucs2 = loadPredefinedCMap(`Adobe-${ordering}-UCS2`);
  } else {
    descriptor = get(dict, 'FontDescriptor');
    const first = num(get(dict, 'FirstChar'));
    const arr = get(dict, 'Widths');
    defaultWidth = num(get(descriptor, 'MissingWidth')) ?? 0;
    if (subtype === 'Type3') {
      // Type3 의 폭은 글리프 공간 단위다. FontMatrix[0] 으로 1000분율로 환산한다.
      const fm = get(dict, 'FontMatrix');
      if (fm instanceof PDFArray && fm.size() === 6) {
        fontMatrix = Array.from({ length: 6 }, (_, j) => num(fm.lookup(j)) ?? 0);
        scale = fontMatrix[0] * 1000;
        // 전진은 가로 성분(FontMatrix[0])만 쓴다. 기울임·회전이 섞인 행렬은 전진 방향이 달라지므로 지원하지 않는다.
        if (fontMatrix[1] !== 0 || fontMatrix[2] !== 0 || !(fontMatrix[0] > 0)) fontUnsupported = 'type3-matrix';
      } else fontUnsupported = 'type3-matrix';
    }
    const scalable = subtype !== 'Type3' || fontMatrix !== null; // FontMatrix 없는 Type3 은 폭을 모른다
    if (arr instanceof PDFArray && first !== undefined && scalable) {
      for (let j = 0; j < arr.size(); j++) widths.set(first + j, num(arr.lookup(j)) ?? 0);
      widthsKnown = true;
    }
    glyphNames = simpleGlyphNames(dict, subtype, descriptor);
  }
  if (descriptor !== undefined && !(descriptor instanceof PDFDict)) descriptor = undefined;

  const fontFileKey = descriptor ? ['FontFile', 'FontFile2', 'FontFile3'].find((k) => descriptor.has(N(k))) ?? null : null;
  // 글꼴 이름(수정 3차): BaseFont, 없으면(Type3) FontDescriptor 의 FontName, 그것도 없으면 /Name.
  const fontName = baseFont ?? nameOf(get(descriptor, 'FontName')) ?? nameOf(get(dict, 'Name'));
  const cidOf = (code) => (cmap ? lookupCidOr(cmap, code) : code);
  const widthByCid = (cid) => (widths.has(cid) ? widths.get(cid) * scale : defaultWidth);

  // 단순 폰트: ToUnicode → 인코딩(글리프 이름) 순서. 둘 다 안 되면 null.
  const simpleText = (code) => {
    const t = toUnicode?.get(code);
    if (t !== undefined) return t;
    const name = glyphNames?.names[code];
    return name ? unicodeForGlyphName(name, { dingbats: glyphNames.dingbats }) : null;
  };

  // 바이트열 → 글자들. 각 글자: { code, len, cid, text(null=모름), width(1000분율, null=모름), unsupported? }
  function decode(bytes) {
    const out = [];
    if (!twoByte) {
      for (const code of bytes) {
        const g = { code, len: 1, cid: code, text: simpleText(code), width: widthsKnown ? widthByCid(code) : null };
        g.unsupported = fontUnsupported ?? (g.width === null ? 'width-unknown' : g.text === null ? 'no-unicode' : undefined);
        out.push(g);
      }
      return out;
    }
    const pieces = cmap ? decodeWithCMap(cmap, bytes) : (() => {
      const p = [];
      for (let k = 0; k < bytes.length; k += 2) {
        if (k + 1 >= bytes.length) p.push({ code: bytes[k], len: 1, cid: null, inCodespace: false });
        else { const c = (bytes[k] << 8) | bytes[k + 1]; p.push({ code: c, len: 2, cid: c, inCodespace: true }); }
      }
      return p;
    })();
    for (const p of pieces) {
      const text = toUnicode?.get(p.code) ?? (p.cid !== null ? ucs2Text(ucs2, p.cid) : null);
      const g = { code: p.code, len: p.len, cid: p.cid, text, width: p.cid !== null ? widthByCid(p.cid) : null };
      // notdef-unicode(Task 5 수정 2차, 결과를 본 뒤의 공학 수정): CID 0 은 .notdef 라 칠해지는 것은 빈 상자인데 유니코드가 붙어 있으면
      // 그 글자는 칠해진 것과도, 뜻한 글자(ActualText 등)와도 맞는다고 할 수 없다(nyc-hipaa-ko: 한글 전부가 CID 0, ToUnicode 0 → 뉴).
      g.unsupported = fontUnsupported ?? (!p.inCodespace ? 'codespace' : p.cid === null ? 'cid-unmapped' : text === null ? 'no-unicode' : p.cid === 0 ? 'notdef-unicode' : undefined);
      out.push(g);
    }
    return out;
  }

  return {
    resName, ref, subtype, baseFont, fontName, encoding, twoByte, toUnicode, widthsKnown, fontFileKey, fontMatrix,
    vertical, fontUnsupported, decode,
    // 코드 → 폭(1000분율). Type0 은 CMap 으로 CID 를 구해 W 에서 찾는다(Identity 면 코드 = CID).
    widthOf: (code) => widthByCid(twoByte ? cidOf(code) ?? code : code),
    fontProgram: () => (fontFileKey ? decodeStream(descriptor.lookup(N(fontFileKey), PDFStream)) : null),
  };
}

// CMap 에서 코드 길이를 모를 때(widthOf 호환용): 코드 값이 들어가는 가장 짧은 codespace 길이로 찾는다.
function lookupCidOr(cmap, code) {
  for (let n = 1; n <= 4; n++) {
    if (code >= 256 ** n) continue;
    if (cmap.codespace[n - 1].some(([lo, hi]) => code >= lo && code <= hi)) return lookupCid(cmap, code, n);
  }
  return null;
}

// 읽지 못한 폰트 사전: 모든 글자를 이유와 함께 돌려준다(조용히 버리지 않는다).
function brokenFont(resName, ref, reason) {
  return {
    resName, ref, subtype: null, broken: reason, twoByte: false, toUnicode: null, widthsKnown: false, fontMatrix: null,
    vertical: false, fontUnsupported: 'font-broken',
    decode: (bytes) => [...bytes].map((code) => ({ code, len: 1, cid: null, text: null, width: null, unsupported: 'font-broken' })),
    widthOf: () => 0, fontProgram: () => null,
  };
}

// 자원 사전(쪽 또는 폼 묶음)의 Font 항목을 해석한다.
export function fontsFromResources(context, resources) {
  const out = new Map();
  const fontDict = resources instanceof PDFDict ? resources.lookup(N('Font')) : undefined;
  if (!(fontDict instanceof PDFDict)) return out;
  for (const [key, value] of fontDict.entries()) {
    const name = key.decodeText();
    const dict = context.lookup(value);
    if (!(dict instanceof PDFDict)) { out.set(name, brokenFont(name, value, '폰트 사전이 아님')); continue; }
    try { out.set(name, describe(name, value, dict)); }
    catch (e) { out.set(name, brokenFont(name, value, String(e.message ?? e))); }
  }
  return out;
}

export function pageFonts(page) {
  return fontsFromResources(page.doc.context, page.node.Resources());
}
