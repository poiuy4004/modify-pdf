// 공개 문서 조사(Task 4): PDF 한 개의 폰트·글자 명령·쪽·암호·구조를 센다.
// 판정은 하지 않고 사실만 모은다. 집계와 조건 분류는 survey-aggregate.mjs 가 한다.
import { PDFName, PDFDict, PDFArray, PDFStream, PDFRef, PDFNumber, PDFBool, PDFString, PDFHexString } from '@cantoo/pdf-lib';
import { decodeStream } from './pdf-io.mjs';
import { parseContent } from './content-stream.mjs';

const N = (s) => PDFName.of(s);
const SHOW = new Set(['Tj', 'TJ', "'", '"']);
const SUBSET_RE = /^[A-Z]{6}\+/;
const STANDARD14 = new Set(['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic', 'Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique', 'Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique', 'Symbol', 'ZapfDingbats']);
const MAX_FORM_DEPTH = 12;
// 쪽 넓이의 이 비율 이상을 덮는 그림을 "쪽 전체 그림"으로 본다(스캔+OCR 에서 글자를 그림이 덮는 경우를 찾기 위해).
const FULL_PAGE_IMAGE_RATIO = 0.9;
const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];

// 참조를 따라가 실제 객체를 돌려준다. 형식 검사는 부르는 쪽에서 instanceof 로 한다.
const look = (ctx, o) => (o instanceof PDFRef ? ctx.lookup(o) : o);
const get = (ctx, dict, key) => (dict instanceof PDFDict || dict instanceof PDFStream ? look(ctx, (dict instanceof PDFStream ? dict.dict : dict).get(N(key))) : undefined);
const nameOf = (o) => (o instanceof PDFName ? o.decodeText() : null);
const numOf = (o) => (o instanceof PDFNumber ? o.asNumber() : null);
const dictOf = (o) => (o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null);
const nums = (ctx, arr) => (arr instanceof PDFArray ? Array.from({ length: arr.size() }, (_, k) => numOf(look(ctx, arr.get(k)))) : null);

// 폰트 사전 하나를 설명한다(던지지 않음: 이상한 사전도 자료로 남긴다).
export function describeFont(ctx, dict) {
  const subtype = nameOf(get(ctx, dict, 'Subtype'));
  const baseFont = nameOf(get(ctx, dict, 'BaseFont'));
  const out = { subtype, baseFont, subset: !!baseFont && SUBSET_RE.test(baseFont), standard14: !!baseFont && STANDARD14.has(baseFont.replace(SUBSET_RE, '')) };
  const tu = get(ctx, dict, 'ToUnicode');
  out.toUnicode = tu instanceof PDFStream ? 'stream' : tu instanceof PDFName ? `name:${tu.decodeText()}` : null;
  let descriptor;
  const enc = get(ctx, dict, 'Encoding');
  if (subtype === 'Type0') {
    const descs = get(ctx, dict, 'DescendantFonts');
    const desc = descs instanceof PDFArray ? look(ctx, descs.get(0)) : undefined;
    out.descendantSubtype = nameOf(get(ctx, desc, 'Subtype'));
    const csi = get(ctx, desc, 'CIDSystemInfo');
    const ord = get(ctx, csi, 'Ordering');
    out.ordering = ord instanceof PDFString || ord instanceof PDFHexString ? ord.decodeText() : null;
    descriptor = get(ctx, desc, 'FontDescriptor');
    if (enc instanceof PDFName) {
      const e = enc.decodeText();
      out.encodingKind = e === 'Identity-H' || e === 'Identity-V' ? e : 'predefined';
      out.encoding = e;
      out.vertical = e.endsWith('-V');
    } else if (enc instanceof PDFStream) {
      out.encodingKind = 'embedded';
      out.encoding = nameOf(get(ctx, enc, 'CMapName')) ?? '(내장 CMap)';
      out.vertical = numOf(get(ctx, enc, 'WMode')) === 1;
    } else {
      out.encodingKind = 'missing';
      out.encoding = null;
      out.vertical = false;
    }
  } else {
    descriptor = get(ctx, dict, 'FontDescriptor');
    out.vertical = false;
    if (enc instanceof PDFName) { out.encodingKind = 'name'; out.encoding = enc.decodeText(); }
    else if (enc instanceof PDFDict) {
      out.encodingKind = 'dict';
      out.encoding = nameOf(get(ctx, enc, 'BaseEncoding'));
      out.differences = get(ctx, enc, 'Differences') instanceof PDFArray;
    } else { out.encodingKind = 'none'; out.encoding = null; }
  }
  const fileKey = ['FontFile', 'FontFile2', 'FontFile3'].find((k) => get(ctx, descriptor, k) !== undefined) ?? null;
  out.fontFile = fileKey;
  out.fontFile3Subtype = fileKey === 'FontFile3' ? nameOf(get(ctx, get(ctx, descriptor, 'FontFile3'), 'Subtype')) : null;
  out.embedded = fileKey !== null || subtype === 'Type3'; // Type 3 은 글리프가 사전 안(CharProcs)에 있다
  // 원래 글꼴 이름: BaseFont, 없으면 FontDescriptor 의 FontName(Type 3 은 둘 다 없을 수 있다 — 그때 null).
  out.realFontName = baseFont ?? nameOf(get(ctx, descriptor, 'FontName'));
  // (수정 1차) 부분집합 여부는 BaseFont 가 없을 때 FontDescriptor 의 FontName 으로도 본다(pdffonts 와 같은 기준). Chrome 의 Type 3 은
  // BaseFont 없이 FontName 'AAAAAA+Pretendard-Regular' 만 있다 — 정답 대조에서 BaseFont 만 보던 것이 드러나 고쳤다.
  out.subset = !!out.realFontName && SUBSET_RE.test(out.realFontName);
  return out;
}

// 내용 스트림(쪽 또는 폼 묶음)을 따라가며 센다. state 는 쪽 단위 누적값, gs 는 물려받는 글자 상태.
function walk(ctx, bytes, resources, page, fonts, gs, where, depth, visiting) {
  const ops = parseContent(bytes).ops;
  const fontDict = dictOf(get(ctx, resources, 'Font'));
  const xobjects = dictOf(get(ctx, resources, 'XObject'));
  const props = dictOf(get(ctx, resources, 'Properties'));
  const fontKey = (name) => {
    const raw = fontDict?.get(N(name));
    if (raw === undefined) return null;
    return fonts.keyOf(raw, look(ctx, raw));
  };
  // 이 자원 사전의 폰트는 쓰이지 않아도 "선언된 폰트"로 센다(1A inventory 와 같은 기준 + 폼 묶음 안).
  for (const [, v] of fontDict?.entries() ?? []) {
    (where === 'page' ? page.declaredFontsPage : page.declaredFontsForm).add(fonts.keyOf(v, look(ctx, v)));
  }
  const stack = [];
  let { tr, font, ctm } = gs;
  for (const op of ops) {
    const o = op.operands;
    switch (op.op) {
      case 'q': stack.push({ tr, font, ctm }); break;
      case 'Q': ({ tr, font, ctm } = stack.pop() ?? { tr, font, ctm }); break;
      case 'cm': if (o.length === 6 && o.every((x) => x.t === 'num')) ctm = mul(o.map((x) => x.v), ctm); break;
      case 'Tf': font = o[0]?.t === 'name' ? fontKey(o[0].v) : null; if (o[0]?.t === 'name' && font === null) page.missingFontRefs++; break;
      case 'Tr': tr = o[0]?.v ?? tr; page.tr[tr] = (page.tr[tr] ?? 0) + 1; break;
      case 'Tc': if (o[0]?.v) page.tcNonZero++; break;
      case 'Tw': if (o[0]?.v) page.twNonZero++; break;
      case 'Tz': if (o[0]?.v !== 100) page.tzNot100++; break;
      case 'Ts': if (o[0]?.v) page.tsNonZero++; break;
      case 'BI': page.inlineImages++; break;
      case 'BMC': case 'BDC': {
        const tag = o[0]?.v;
        if (tag === 'ReversedChars') page.reversedChars++;
        if (op.op === 'BDC') {
          const p = o[1];
          if (p?.t === 'dict' && p.raw.includes('/ActualText')) page.actualText++;
          if (p?.t === 'name') {
            const pd = dictOf(get(ctx, props, p.v));
            if (pd?.has(N('ActualText'))) page.actualText++;
          }
        }
        break;
      }
      case 'Do': {
        const raw = xobjects?.get(N(o[0]?.v));
        const xo = raw === undefined ? undefined : look(ctx, raw);
        if (!(xo instanceof PDFStream)) break;
        const st = nameOf(get(ctx, xo, 'Subtype'));
        if (st === 'Image') {
          page.imagesDrawn++;
          // 그림은 단위 정사각형을 ctm 으로 옮긴 것이다. 넓이 = |a·d − b·c|.
          if (page.pageArea > 0 && Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]) >= FULL_PAGE_IMAGE_RATIO * page.pageArea) {
            page.fullPageImages++;
            if (page.visibleShows > 0) page.fullImageAfterText = true;
            page.visibleShowsAfterFullImage = 0;
          }
          break;
        }
        if (st !== 'Form') break;
        page.formsDrawn++;
        const id = raw instanceof PDFRef ? raw.toString() : null;
        if (depth >= MAX_FORM_DEPTH || (id && visiting.has(id))) { page.formCycles++; break; }
        try {
          const inner = dictOf(get(ctx, xo, 'Resources')) ?? resources; // 자원이 없으면 부모 것을 쓴다
          if (id) visiting.add(id);
          const fm = nums(ctx, get(ctx, xo, 'Matrix'));
          const formCtm = fm && fm.length === 6 && fm.every((v) => v !== null) ? mul(fm, ctm) : ctm;
          walk(ctx, decodeStream(xo), inner, page, fonts, { tr, font, ctm: formCtm }, 'form', depth + 1, visiting);
          if (id) visiting.delete(id);
        } catch (e) { page.errors.push(`폼 묶음 ${o[0]?.v}: ${e.message ?? e}`); }
        break;
      }
      default: break;
    }
    if (op.op === '"') { if (o[0]?.v) page.twNonZero++; if (o[1]?.v) page.tcNonZero++; }
    if (SHOW.has(op.op)) {
      const invisible = tr === 3 || tr === 7;
      if (where === 'page') page.showOpsPage++; else page.showOpsForm++;
      if (invisible) page.showOpsInvisible++;
      else {
        page.visibleShows++;
        page.visibleShowsAfterFullImage++;
        if (font !== null) { page.fontsUsedVisible.add(font); page.visibleShowsByFont[font] = (page.visibleShowsByFont[font] ?? 0) + 1; }
        else page.showOpsNoFont++;
      }
      if (op.op === 'TJ' && o[0]?.t === 'arr') {
        page.tjOps++;
        if (o[0].items.some((it) => it.t === 'num' && it.v !== 0)) page.tjKerned++;
      }
    }
  }
}

function contentStreams(ctx, pageNode) {
  const c = look(ctx, pageNode.get(N('Contents')));
  if (c instanceof PDFStream) return [c];
  if (c instanceof PDFArray) return Array.from({ length: c.size() }, (_, k) => look(ctx, c.get(k)));
  return [];
}

function newPage(index) {
  return {
    index, contentStreams: 0, rotate: 0, mediaBox: null, cropBox: null,
    showOpsPage: 0, showOpsForm: 0, showOpsInvisible: 0, showOpsNoFont: 0, missingFontRefs: 0,
    tjOps: 0, tjKerned: 0, tcNonZero: 0, twNonZero: 0, tzNot100: 0, tsNonZero: 0, tr: {},
    imagesDrawn: 0, inlineImages: 0, formsDrawn: 0, formCycles: 0, actualText: 0, reversedChars: 0,
    annotAppearanceShowOps: 0, visibleShowsByFont: {}, pageArea: 0, visibleShows: 0, fullPageImages: 0, fullImageAfterText: false, visibleShowsAfterFullImage: 0, textCoveredByImage: false,
    declaredFontsPage: new Set(), declaredFontsForm: new Set(), fontsUsedVisible: new Set(), errors: [],
  };
}

// 폰트 사전에 문서 안에서 하나뿐인 열쇠를 준다: 참조면 "n 0 R", 직접 사전이면 객체 자체 기준 번호.
function fontRegistry(ctx) {
  const byKey = new Map();
  const direct = new WeakMap();
  let n = 0;
  return {
    byKey,
    keyOf(raw, dict) {
      let key;
      if (raw instanceof PDFRef) key = raw.toString();
      else {
        if (!direct.has(dict)) direct.set(dict, `직접#${++n}`);
        key = direct.get(dict);
      }
      if (!byKey.has(key)) {
        try { byKey.set(key, describeFont(ctx, dict)); } catch (e) { byKey.set(key, { error: String(e.message ?? e) }); }
      }
      return key;
    },
  };
}

const PERM_BITS = { print: 3, modify: 4, copy: 5, annotate: 6, fillForms: 9, extractAccessibility: 10, assemble: 11, printHigh: 12 };

// 주의: pdf-lib 2.11.1 은 복호화한 문서에서 trailerInfo.Encrypt 를 지운다(PDFDocument.js 161–163행).
// 그래서 암호 문서는 { ignoreEncryption: true } 로 따로 연 문서의 ctx 를 넘겨야 한다.
export function encryptionInfo(ctx) {
  const enc = look(ctx, ctx.trailerInfo.Encrypt);
  if (!(enc instanceof PDFDict)) return null;
  const P = numOf(get(ctx, enc, 'P'));
  const cf = dictOf(get(ctx, enc, 'CF'));
  const stmf = nameOf(get(ctx, enc, 'StmF'));
  const cfm = stmf ? nameOf(get(ctx, dictOf(get(ctx, cf, stmf)), 'CFM')) : null;
  const perms = {};
  if (P !== null) for (const [k, bit] of Object.entries(PERM_BITS)) perms[k] = ((P >>> 0) & (1 << (bit - 1))) !== 0;
  return { filter: nameOf(get(ctx, enc, 'Filter')), V: numOf(get(ctx, enc, 'V')), R: numOf(get(ctx, enc, 'R')), length: numOf(get(ctx, enc, 'Length')), cfm, P, perms };
}

// 원문 바이트에서 증분 저장 흔적을 센다. 선형화 문서는 %%EOF 가 원래 2개다(근사: 주석 안의 문자열도 센다).
export function saveHistory(bytes) {
  const s = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).toString('latin1');
  const count = (re) => (s.match(re) ?? []).length;
  const eof = count(/%%EOF/g);
  const linearized = /\/Linearized\b/.test(s.slice(0, 2048));
  return { eofMarkers: eof, startxref: count(/startxref/g), linearized, incremental: eof > (linearized ? 2 : 1) };
}

// doc: pdf-lib 문서, bytes: 원본 파일 바이트. 앞 maxPages 쪽만 본다. encryptionCtx: 암호 문서면 복호화하지 않고 연 문서의 ctx.
export function surveyDocument(doc, bytes, { maxPages = 20, encryptionCtx = null } = {}) {
  const ctx = doc.context;
  const fonts = fontRegistry(ctx);
  const allPages = doc.getPages();
  const pages = [];
  for (const [i, pg] of allPages.slice(0, maxPages).entries()) {
    const page = newPage(i);
    try {
      const node = pg.node;
      const streams = contentStreams(ctx, node);
      page.contentStreams = streams.length;
      page.rotate = numOf(node.Rotate()) ?? 0;
      page.mediaBox = nums(ctx, node.MediaBox());
      page.cropBox = nums(ctx, node.CropBox() ?? null);
      const box = page.cropBox ?? page.mediaBox;
      page.pageArea = box && box.every((v) => v !== null) ? Math.abs((box[2] - box[0]) * (box[3] - box[1])) : 0;
      const bytesOf = Buffer.concat(streams.map((s) => Buffer.concat([Buffer.from(decodeStream(s)), Buffer.from('\n')])));
      walk(ctx, new Uint8Array(bytesOf), node.Resources(), page, fonts, { tr: 0, font: null, ctm: [1, 0, 0, 1, 0, 0] }, 'page', 0, new Set());
      // 보이게 쓴 글자 뒤에 쪽 전체 그림이 그려지고 그 뒤로 보이는 글자가 없으면, 글자는 그림에 덮여 보이지 않는다.
      page.textCoveredByImage = page.fullImageAfterText && page.visibleShowsAfterFullImage === 0;
      // 주석(입력 칸 등)의 겉모습 스트림 안 글자: 따로 센다.
      const annots = look(ctx, node.get(N('Annots')));
      for (let k = 0; annots instanceof PDFArray && k < annots.size(); k++) {
        const ap = dictOf(get(ctx, look(ctx, annots.get(k)), 'AP'));
        const n = get(ctx, ap, 'N');
        if (!(n instanceof PDFStream)) continue;
        try {
          const sub = newPage(-1);
          walk(ctx, decodeStream(n), dictOf(get(ctx, n, 'Resources')), sub, fonts, { tr: 0, font: null, ctm: [1, 0, 0, 1, 0, 0] }, 'form', 1, new Set());
          page.annotAppearanceShowOps += sub.showOpsForm;
        } catch (e) { page.errors.push(`주석 겉모습: ${e.message ?? e}`); }
      }
    } catch (e) {
      page.errors.push(String(e.message ?? e));
    }
    pages.push(page);
  }
  const catalog = doc.catalog;
  const markInfo = dictOf(get(ctx, catalog, 'MarkInfo'));
  const acro = dictOf(get(ctx, catalog, 'AcroForm'));
  const fields = get(ctx, acro, 'Fields');
  const serial = (p) => ({ ...p, declaredFontsPage: [...p.declaredFontsPage], declaredFontsForm: [...p.declaredFontsForm], fontsUsedVisible: [...p.fontsUsedVisible] });
  return {
    pageCount: allPages.length,
    pagesExamined: pages.length,
    pages: pages.map(serial),
    fonts: Object.fromEntries(fonts.byKey),
    encryption: encryptionInfo(encryptionCtx ?? ctx),
    tagged: { marked: get(ctx, markInfo, 'Marked') instanceof PDFBool ? get(ctx, markInfo, 'Marked').asBoolean() : false, structTree: get(ctx, catalog, 'StructTreeRoot') !== undefined },
    acroForm: acro ? { fields: fields instanceof PDFArray ? fields.size() : 0, xfa: get(ctx, acro, 'XFA') !== undefined } : null,
    history: saveHistory(bytes),
  };
}
