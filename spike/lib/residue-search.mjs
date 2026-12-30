// 저장된 PDF 파일에서 "지운 글자의 코드 바이트"가 남았는지 찾는 검색 모듈(실험 exp7 과 단위 테스트가 같이 쓴다).
// pdf-lib 에 의존하지 않고 파일 바이트에서 스트림을 직접 찾아 푼다.
import { inflateSync } from 'node:zlib';
import { deflateSync } from 'node:zlib';
import { parseContent } from './content-stream.mjs';

export const FORM_NAMES = ['raw', 'literalEscaped', 'octalEscaped', 'hexLower', 'hexUpper'];

// 바이트열이 내용 스트림에 적힐 수 있는 표기들.
export function makeForms(bytes) {
  const b = Buffer.from(bytes);
  const literal = [...b].map((c) => {
    if (c === 0x28 || c === 0x29 || c === 0x5c) return Buffer.from([0x5c, c]);
    if (c === 0x0a) return Buffer.from('\\n');
    if (c === 0x0d) return Buffer.from('\\r');
    return Buffer.from([c]);
  });
  const octal = [...b].map((c) => Buffer.from(`\\${c.toString(8).padStart(3, '0')}`));
  return {
    raw: b,
    literalEscaped: Buffer.concat(literal),
    octalEscaped: Buffer.concat(octal),
    hexLower: Buffer.from(b.toString('hex'), 'latin1'),
    hexUpper: Buffer.from(b.toString('hex').toUpperCase(), 'latin1'),
  };
}

export function makePattern(bytes) {
  const b = Buffer.from(bytes);
  return { bytes: b, hex: b.toString('hex'), forms: makeForms(b) };
}

// 유니코드 표현: UTF-8, UTF-16BE, UTF-16BE 의 16진 표기(대·소문자).
export function unicodeForms(word) {
  const be = Buffer.alloc(word.length * 2);
  for (let k = 0; k < word.length; k++) be.writeUInt16BE(word.charCodeAt(k), k * 2);
  return {
    utf8: Buffer.from(word, 'utf8'),
    utf16be: be,
    utf16beHexLower: Buffer.from(be.toString('hex'), 'latin1'),
    utf16beHexUpper: Buffer.from(be.toString('hex').toUpperCase(), 'latin1'),
  };
}

export const countSub = (buf, sub) => {
  if (!sub.length) return 0;
  let n = 0;
  for (let at = buf.indexOf(sub); at >= 0; at = buf.indexOf(sub, at + 1)) n++;
  return n;
};
export function countForms(buf, forms) {
  const out = {};
  for (const [name, pat] of Object.entries(forms)) out[name] = countSub(buf, pat);
  return out;
}
export const sumCounts = (c) => Object.values(c).reduce((a, b) => a + b, 0);

// 글자 블록(BT)이 있는 스트림을 내용 스트림으로 해석한다.
// 반환: { hasBT, ops } — hasBT 이면서 ops 가 null 이면 "BT 가 있는데 해석 실패".
export function contentOps(data) {
  const hasBT = /\bBT\b/.test(Buffer.from(data).toString('latin1'));
  if (!hasBT) return { hasBT: false, ops: null };
  try {
    const ops = parseContent(new Uint8Array(data)).ops;
    return { hasBT: true, ops: ops.some((o) => o.op === 'BT') ? ops : null };
  } catch { return { hasBT: true, ops: null }; }
}

// 글자 찍기 명령이 보여 주는 문자열의 바이트를 순서대로 이어 붙인다(TJ 조정값·위치·폰트 명령은 무시).
export function shownBytes(ops) {
  const parts = [];
  for (const o of ops) {
    if (o.op === 'Tj' || o.op === "'" || o.op === '"') {
      const last = o.operands[o.operands.length - 1];
      if (last?.t === 'str') parts.push(Buffer.from(last.bytes));
    } else if (o.op === 'TJ') {
      for (const it of o.operands[0]?.items ?? []) if (it.t === 'str') parts.push(Buffer.from(it.bytes));
    }
  }
  return Buffer.concat(parts);
}

// 풀린 스트림 하나를 검색한다. content: 내용 스트림으로 해석됐는가, logical: 보이는 문자열 이은 열에서의 횟수,
// formHits: 각 표기를 스트림 바이트에서 찾은 횟수, raw: 그 합.
export function analyzeData(data, pat) {
  const { hasBT, ops } = contentOps(data);
  const formHits = countForms(Buffer.from(data), pat.forms);
  return { hasBT, content: !!ops, logical: ops ? countSub(shownBytes(ops), pat.bytes) : 0, formHits, raw: sumCounts(formHits) };
}

const filtersOf = (dict) => {
  const m = /\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/.exec(dict);
  return m ? [...m[1].matchAll(/\/([A-Za-z0-9]+)/g)].map((x) => x[1]) : [];
};

// 파일 바이트를 훑어 스트림 목록을 만든다. 각 스트림: { objNum, kind, filters, decodable, data, ... }
// kind: content | fontProgram | ObjStm | XRef | other. Flate 외 필터가 있으면 decodable=false(풀지 못함).
// 한계: 스트림 끝을 첫 "endstream" 으로 잡는다(/Length 를 쓰지 않음).
export function scanPdfBytes(file) {
  const text = file.toString('latin1');
  const outside = Buffer.from(file);
  const streams = [];
  const re = />>\s*stream\r?\n/g;
  let m;
  while ((m = re.exec(text))) {
    const start = m.index + m[0].length;
    const end = text.indexOf('endstream', start);
    if (end < 0) continue;
    const dictStart = text.lastIndexOf('obj', m.index);
    const dict = text.slice(dictStart, m.index + 2);
    const num = /(\d+)\s+\d+\s+obj\s*$/.exec(text.slice(Math.max(0, dictStart - 24), dictStart + 3));
    const filters = filtersOf(dict);
    let data = null;
    let decodable = true;
    let flateFailed = false;
    const body = file.subarray(start, end);
    if (filters.length === 0) data = body;
    else if (filters.every((f) => f === 'FlateDecode' || f === 'Fl')) {
      try { data = body; for (let k = 0; k < filters.length; k++) data = inflateSync(data); } catch { decodable = false; flateFailed = true; }
    } else decodable = false;
    streams.push({
      objNum: num ? Number(num[1]) : null, filters, decodable, flateFailed, data,
      isObjStm: /\/Type\s*\/ObjStm/.test(dict), isXRef: /\/Type\s*\/XRef/.test(dict),
    });
    outside.fill(0, start, end);
    re.lastIndex = end;
  }
  // 폰트 프로그램: FontDescriptor 의 FontFile/FontFile2/FontFile3 가 가리키는 객체(객체 스트림 안의 설명자도 본다)
  const fontNums = new Set();
  const grab = (t) => { for (const x of t.matchAll(/\/FontFile[23]?\s+(\d+)\s+\d+\s+R/g)) fontNums.add(Number(x[1])); };
  grab(text);
  for (const s of streams) if (s.isObjStm && s.data) grab(Buffer.from(s.data).toString('latin1'));
  const kinds = {};
  for (const s of streams) {
    const info = s.data ? contentOps(s.data) : { hasBT: false, ops: null };
    s.hasBT = info.hasBT;
    s.ops = info.ops;
    s.shown = info.ops ? shownBytes(info.ops) : null;
    s.fontProgram = fontNums.has(s.objNum);
    s.kind = s.fontProgram ? 'fontProgram' : s.isObjStm ? 'ObjStm' : s.isXRef ? 'XRef' : s.ops ? 'content' : 'other';
    kinds[s.kind] = (kinds[s.kind] ?? 0) + 1;
  }
  return { streams, outside, kinds, fontNums: [...fontNums] };
}

// 파일 하나에서 패턴을 모두 찾아 한 보고로 돌려준다.
// word 가 주어지면 그 낱말의 유니코드 표현도 (푼 스트림 + 스트림 밖) 찾는다.
export function searchFile(file, pat, word) {
  const scan = scanPdfBytes(file);
  const rep = {
    kinds: scan.kinds,
    content: { objNums: [], logical: 0, raw: 0 },
    nonContent: { fontPrograms: [], byKind: {}, matches: [] }, // 폰트 프로그램은 제외하고 종류별 일치 수를 센다
    outsideForms: countForms(scan.outside, pat.forms),
    undecodable: [], btUnparsed: [],
    unicode: null,
  };
  rep.outside = sumCounts(rep.outsideForms);
  for (const s of scan.streams) {
    if (!s.decodable) { rep.undecodable.push({ objNum: s.objNum, filters: s.filters, flateFailed: s.flateFailed }); continue; }
    const a = analyzeData(s.data, pat);
    if (s.kind === 'content') {
      rep.content.objNums.push(s.objNum);
      rep.content.logical += a.logical;
      rep.content.raw += a.raw;
      continue;
    }
    if (s.kind === 'fontProgram') { rep.nonContent.fontPrograms.push({ objNum: s.objNum, rawHits: a.raw }); continue; }
    if (s.hasBT) rep.btUnparsed.push({ objNum: s.objNum, kind: s.kind });
    rep.nonContent.byKind[s.kind] = (rep.nonContent.byKind[s.kind] ?? 0) + a.raw;
    if (a.raw > 0) rep.nonContent.matches.push({ objNum: s.objNum, kind: s.kind, forms: a.formHits });
  }
  if (word) {
    const uf = unicodeForms(word);
    const u = { utf8: 0, utf16be: 0, utf16beHexLower: 0, utf16beHexUpper: 0 };
    const add = (buf) => { for (const [k, p] of Object.entries(uf)) u[k] += countSub(buf, p); };
    add(scan.outside);
    for (const s of scan.streams) if (s.decodable && s.data) add(Buffer.from(s.data));
    rep.unicode = u;
    rep.unicodeTotal = sumCounts(u);
  }
  return rep;
}

// ---- 양성 대조용 시험 PDF 만들기 ----
// variant: 'uncompressed' | 'flate' | 'objstm' | 'outside'. form: FORM_NAMES 중 하나. 바이트열 bytes 를 그 표기로 담는다.
// 시험 PDF 는 헤더·객체·classic xref 표를 갖추지만 열람기에서 열리는지는 확인 대상이 아니다(검색 함수 시험용).
const asForm = (bytes, form) => makeForms(bytes)[form];
export function buildControlPdf({ variant, form, bytes }) {
  const body = asForm(bytes, form);
  const pre = Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1');
  const parts = [pre];
  const offsets = [];
  const obj = (n, buf) => { offsets[n] = Buffer.concat(parts).length; parts.push(Buffer.from(`${n} 0 obj\n`), buf, Buffer.from('\nendobj\n')); };
  const stream = (dictExtra, data) => Buffer.concat([Buffer.from(`<< ${dictExtra} /Length ${data.length} >>\nstream\n`), data, Buffer.from('\nendstream')]);
  obj(1, Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
  obj(3, Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 4 0 R >>'));
  const isStringForm = form === 'literalEscaped' || form === 'octalEscaped' || form === 'raw';
  const wrapped = form === 'hexLower' || form === 'hexUpper' ? Buffer.concat([Buffer.from('<'), body, Buffer.from('>')]) : isStringForm ? Buffer.concat([Buffer.from('('), body, Buffer.from(')')]) : body;
  if (variant === 'uncompressed' || variant === 'flate') {
    const content = Buffer.concat([Buffer.from('BT /F1 12 Tf 10 10 Td '), wrapped, Buffer.from(' Tj ET\n')]);
    obj(4, variant === 'flate' ? stream('/Filter /FlateDecode', deflateSync(content)) : stream('', content));
  } else {
    obj(4, stream('', Buffer.from('BT /F1 12 Tf 10 10 Td (clean) Tj ET\n')));
  }
  if (variant === 'objstm') {
    const inner = Buffer.concat([Buffer.from('<< /Secret '), wrapped, Buffer.from(' >>')]);
    const head = Buffer.from(`5 0 `);
    const data = Buffer.concat([head, inner]);
    obj(6, stream(`/Type /ObjStm /N 1 /First ${head.length} /Filter /FlateDecode`, deflateSync(data)));
  }
  if (variant === 'outside') obj(7, Buffer.concat([Buffer.from('<< /Secret '), wrapped, Buffer.from(' >>')]));
  const xrefAt = Buffer.concat(parts).length;
  parts.push(Buffer.from(`trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`));
  return Buffer.concat(parts);
}

// ---- 양성 대조: 검색 함수가 각 (갈래 x 표기)에서 실제로 찾는지 확인한다 ----
// 패턴 A: 괄호·역슬래시가 없는 바이트열(원바이트 표기를 문자열에 그대로 넣을 수 있음). 패턴 B: 이스케이프가 필요한 바이트열.
const CONTROL_PATTERNS = {
  plain: Buffer.from([0x41, 0x80, 0xff, 0x0a, 0x30, 0x13]),
  escapes: Buffer.from([0x28, 0x29, 0x5c, 0x0d, 0x42]),
};
// 반환: 행 목록 { variant, form, pattern, where, hits, ok }. where 는 어디서 찾아야 하는지.
export function runPositiveControls() {
  const rows = [];
  for (const [pname, bytes] of Object.entries(CONTROL_PATTERNS)) {
    const pat = makePattern(bytes);
    for (const variant of ['uncompressed', 'flate', 'objstm', 'outside']) {
      for (const form of FORM_NAMES) {
        // 이스케이프가 필요한 패턴의 원바이트 표기는 문자열 구문을 깨므로 괄호 없는 패턴으로만 시험한다.
        if (pname === 'escapes' && form === 'raw' && (variant === 'uncompressed' || variant === 'flate')) continue;
        const rep = searchFile(buildControlPdf({ variant, form, bytes }), pat);
        let hits;
        let where;
        if (variant === 'uncompressed' || variant === 'flate') {
          where = `내용 스트림(${variant})`;
          hits = rep.content.raw; // 표기별 바이트 검색
          // 내용 스트림을 해석해 보이는 문자열을 이은 논리 검색도 찾아야 한다(원바이트 표기는 위 제외 조건과 같음).
          if (!(rep.content.logical >= 1)) hits = 0;
        } else if (variant === 'objstm') { where = '객체 스트림 안'; hits = rep.nonContent.byKind.ObjStm ?? 0; }
        else { where = '스트림 밖'; hits = rep.outside; }
        rows.push({ variant, form, pattern: pname, where, hits, ok: hits >= 1 });
      }
    }
  }
  // 음성 대조: 패턴이 없는 파일에서는 아무 데서도 찾지 않는다.
  for (const [pname, bytes] of Object.entries(CONTROL_PATTERNS)) {
    const pat = makePattern(bytes);
    const clean = buildControlPdf({ variant: 'uncompressed', form: 'hexLower', bytes: Buffer.from([0x01, 0x02, 0x03]) });
    const rep = searchFile(clean, pat);
    const hits = rep.content.raw + rep.content.logical + rep.outside + sumCounts(rep.nonContent.byKind);
    rows.push({ variant: 'clean', form: '-', pattern: pname, where: '패턴 없는 파일(0 이어야 함)', hits, ok: hits === 0 });
  }
  return rows;
}
