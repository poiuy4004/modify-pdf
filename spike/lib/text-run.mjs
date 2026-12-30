// 내용 명령을 따라가며 글자 조각의 글자와 위치를 계산한다.
// q/Q 는 좌표 변환과 글자 상태(폰트·크기·Tc·Tw·Tz·TL·Tr·Ts)를 함께 저장·복원한다. 글자 행렬은 저장 대상이 아니다.
// Task 5: 읽지 못한 것을 조용히 버리지 않는다. 조각(run)마다 `unsupported`(읽을 수 없는 이유)를 단다.
//   이유는 쪽의 내용만 보고 정한다(다른 추출기와 비교해서 정하지 않는다):
//   font-missing        Tf 의 폰트가 자원에 없음 / gs-font  ExtGState 로 폰트를 바꿈(따라가지 않음)
//   font-broken         폰트 사전을 해석하지 못함
//   cmap-unavailable:*  미리 정의된 CMap 을 설치본에서 찾지 못함 / cmap-unreadable·cmap-missing
//   codespace·cid-unmapped  코드가 CMap 범위 밖이거나 CID 대응이 없음
//   no-unicode          글자를 알 수 없음(ToUnicode·인코딩·UCS2 모두 없음)
//   width-unknown       폭을 알 수 없음(단순 폰트에 Widths 없음)
//   vertical-writing    세로쓰기(전진 방향이 다름, 지원 안 함) / type3-matrix  기울어진 Type 3 FontMatrix
//   position-after-unknown  앞 글자의 전진을 몰라 이 조각의 시작 위치를 모름(줄 시작 명령이 오면 풀린다)
// extractPageRuns(page) 는 폼 묶음(Form XObject)을 따라 들어가고(행렬 적용·순환 방지) 여러 내용 스트림을 이어 읽는다.
import { PDFName, PDFDict, PDFArray, PDFStream, PDFRef, PDFNumber } from '@cantoo/pdf-lib';
import { parseContent } from './content-stream.mjs';
import { decodeStream, readPageContent } from './pdf-io.mjs';
import { fontsFromResources } from './font-info.mjs';

// 행렬 곱: 점에 m을 먼저 적용하고 n을 적용한다.
const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const IDENTITY = [1, 0, 0, 1, 0, 0];
const translate = (tx, ty) => [1, 0, 0, 1, tx, ty];
const MAX_FORM_DEPTH = 12;

// decode 가 없는 폰트 객체(시험용 가짜 폰트, 옛 호출)는 예전 방식으로 글자를 자른다.
function legacyDecode(f, bytes) {
  const step = f.twoByte ? 2 : 1;
  const out = [];
  for (let k = 0; k + step <= bytes.length; k += step) {
    const code = step === 2 ? (bytes[k] << 8) | bytes[k + 1] : bytes[k];
    out.push({ code, len: step, cid: code, text: f.toUnicode?.get(code) ?? (f.twoByte ? '�' : String.fromCharCode(code)), width: f.widthOf(code) });
  }
  return out;
}

// env: { fonts: Map, xobject?(name) → { ops, matrix, env } | { skip: reason } | null, extGStateFont?(name) → bool, formPath: [] }
// state: 그래픽 상태(폼 묶음에 들어갈 때 이어받음). runs·dropped 는 공유.
function interpret(ops, env, init, out) {
  let { ctm, font, size, tc, tw, th, tl, tr, ts } = init;
  let clip = init.clip ?? ''; // 수정 3차: 잘라내기 경로 식별(W/W* 의 순번 열 — 편집이 W 를 더하지 않으므로 편집 전후에 같음), q/Q 로 저장·복원
  let clipOrd = 0;
  let fill = init.fill ?? 'g:0'; // 수정 3차: 채움색 기록(비교용, 위치 계산에는 쓰지 않음). '연산자:값' 문자열
  const stack = [];
  let tm = IDENTITY;
  let tlm = IDENTITY;
  let posUnknown = false; // 앞 글자의 전진을 몰라 현재 글자 행렬을 믿을 수 없음
  let fontOverride = null; // gs 로 폰트를 바꿈
  const num = (op, k) => op.operands[k]?.v;
  const nextLine = (tx, ty) => { tlm = mul(translate(tx, ty), tlm); tm = tlm; posUnknown = false; };
  const drop = (reason, count) => out.dropped.set(reason, (out.dropped.get(reason) ?? 0) + count);

  function show(idx, items) {
    const f = fontOverride ? null : env.fonts.get(font);
    const place = () => mul(mul(translate(0, ts), tm), ctm); // 글자 올림 반영
    const start = place();
    const run = {
      opIndex: idx, font, size, codes: [], cids: [], text: '', origin: [start[4], start[5]], glyphOrigins: [], glyphTexts: [],
      glyphAdvances: [], // 사용자 좌표 pt, Tc·Tw 포함, TJ 숫자 조정 제외
      glyphWidths: [], // 사용자 좌표 pt, 글리프 폭만(Tc·Tw 제외)
      glyphUnsupported: [], advance: 0, renderMode: tr, formPath: env.formPath,
      hScale: th, fontSubtype: f?.subtype ?? null,
      // Task 6(편집 밀기용): 조각 시작 때의 글자 상태. charSpacing·wordSpacing 은 글자 공간 단위(Tc·Tw 그대로),
      // textMatrix 는 글자 행렬(Ts 반영 전), ctm 은 그때의 좌표 변환. 위치 계산에는 쓰지 않는 기록용이다.
      charSpacing: tc, wordSpacing: tw, textMatrix: tm, ctm, rise: ts, fill, clip,
      // 글자 진행 방향(사용자 좌표의 단위 벡터): 글자 행렬 × CTM 의 x 축
      direction: (() => { const m = mul(tm, ctm); const l = Math.hypot(m[0], m[1]) || 1; return [m[0] / l, m[1] / l]; })(),
    };
    let runReason = posUnknown ? 'position-after-unknown' : null;
    if (!f) {
      // 폰트를 모르면 글자 길이도 모른다: 바이트를 코드로 남기고 이유를 단다.
      const reason = fontOverride ?? 'font-missing';
      for (const it of items) if (it.t === 'str') for (const b of it.bytes) {
        run.codes.push(b); run.cids.push(null); run.glyphOrigins.push([start[4], start[5]]); run.glyphTexts.push('�');
        run.glyphAdvances.push(0); run.glyphWidths.push(0); run.glyphUnsupported.push(reason);
      }
      run.text = run.glyphTexts.join('');
      run.unsupported = reason;
      drop(reason, run.codes.length);
      posUnknown = true;
      out.runs.push(run);
      return;
    }
    for (const it of items) {
      if (it.t === 'num') {
        const tx = (-it.v / 1000) * size * th;
        tm = mul(translate(tx, 0), tm);
        run.advance += tx;
        continue;
      }
      if (it.t !== 'str') continue;
      const glyphs = f.decode ? f.decode(it.bytes) : legacyDecode(f, it.bytes);
      for (const g of glyphs) {
        const at = place();
        run.glyphOrigins.push([at[4], at[5]]);
        run.codes.push(g.code);
        run.cids.push(g.cid);
        const text = g.text ?? '�';
        run.glyphTexts.push(text);
        run.text += text;
        let reason = g.unsupported ?? null;
        if (!reason && posUnknown) reason = 'position-after-unknown';
        run.glyphUnsupported.push(reason);
        if (reason) runReason ??= reason;
        const wUnits = g.width ?? 0;
        if (g.width === null || g.width === undefined) posUnknown = true;
        const w = ((wUnits / 1000) * size) * th;
        // Tw 는 1바이트 코드 32 에만 더한다(PDF 32000-1 9.3.3).
        const tx = ((wUnits / 1000) * size + tc + (g.len === 1 && g.code === 32 ? tw : 0)) * th;
        const sc = Math.hypot(at[0], at[1]);
        run.glyphWidths.push(w * sc);
        run.glyphAdvances.push(tx * sc);
        tm = mul(translate(tx, 0), tm);
        run.advance += tx;
      }
    }
    if (runReason) run.unsupported = runReason;
    for (const r of run.glyphUnsupported) if (r) drop(r, 1);
    out.runs.push(run);
  }

  ops.forEach((op, idx) => {
    switch (op.op) {
      case 'q': stack.push({ ctm, font, size, tc, tw, th, tl, tr, ts, fontOverride, fill, clip }); break;
      case 'Q': {
        const st = stack.pop();
        if (st) ({ ctm, font, size, tc, tw, th, tl, tr, ts, fontOverride, fill, clip } = st);
        break;
      }
      case 'cm': ctm = mul(op.operands.map((o) => o.v), ctm); break;
      case 'g': case 'rg': case 'k': case 'sc': case 'scn': fill = `${op.op}:${op.operands.map((o) => (typeof o.v === 'number' ? +o.v.toFixed(4) : o.v)).join(',')}`; break;
      case 'cs': fill = `cs:${op.operands[0]?.v}`; break;
      case 'W': case 'W*': clip = `${clip}>${(env.formPath ?? []).join('.')}:${clipOrd++}`; break;
      case 'BT': tm = IDENTITY; tlm = IDENTITY; posUnknown = false; break;
      case 'Tf': font = op.operands[0]?.v; size = num(op, 1); fontOverride = null; break;
      case 'Tc': tc = num(op, 0); break;
      case 'Tw': tw = num(op, 0); break;
      case 'Tz': th = num(op, 0) / 100; break;
      case 'TL': tl = num(op, 0); break;
      case 'Tr': tr = num(op, 0); break;
      case 'Ts': ts = num(op, 0); break;
      case 'Td': nextLine(num(op, 0), num(op, 1)); break;
      case 'TD': tl = -num(op, 1); nextLine(num(op, 0), num(op, 1)); break;
      case 'Tm': tlm = op.operands.map((o) => o.v); tm = tlm; posUnknown = false; break;
      case 'T*': nextLine(0, -tl); break;
      case 'Tj': show(idx, [op.operands[0]]); break;
      case 'TJ': show(idx, op.operands[0]?.items ?? []); break;
      case "'": nextLine(0, -tl); show(idx, [op.operands[0]]); break;
      case '"': tw = num(op, 0); tc = num(op, 1); nextLine(0, -tl); show(idx, [op.operands[2]]); break;
      case 'gs':
        if (env.extGStateFont?.(op.operands[0]?.v)) fontOverride = 'gs-font';
        break;
      case 'Do': {
        const x = env.xobject?.(op.operands[0]?.v);
        if (!x) break;
        if (x.skip) { drop(x.skip, 1); break; }
        // 폼 묶음은 그래픽 상태(글자 상태 포함)를 이어받아 그리고, 끝나면 되돌린다(q … Q 와 같음).
        interpret(x.ops, x.env, { ctm: mul(x.matrix, ctm), font, size, tc, tw, th, tl, tr, ts, fill, clip }, out);
        break;
      }
      default: break;
    }
  });
}

const INITIAL = { ctm: IDENTITY, font: null, size: 0, tc: 0, tw: 0, th: 1, tl: 0, tr: 0, ts: 0 };

// 옛 인터페이스: 한 내용 스트림의 명령과 폰트 표 → 조각들(폼 묶음은 따라가지 않음).
export function extractRuns(ops, fonts) {
  const out = { runs: [], dropped: new Map() };
  interpret(ops, { fonts, formPath: [] }, INITIAL, out);
  return out.runs;
}

const look = (ctx, o) => (o instanceof PDFRef ? ctx.lookup(o) : o);

// 자원 사전에서 폼 묶음·ExtGState 를 찾는 환경을 만든다. visiting: 지금 들어와 있는 폼 묶음 참조(순환 방지).
function makeEnv(ctx, resources, formPath, visiting, cache, opts) {
  const res = look(ctx, resources);
  const xobjects = res instanceof PDFDict ? look(ctx, res.get(PDFName.of('XObject'))) : undefined;
  const gstates = res instanceof PDFDict ? look(ctx, res.get(PDFName.of('ExtGState'))) : undefined;
  const fonts = fontsFromResources(ctx, res);
  return {
    fonts,
    formPath,
    extGStateFont(name) {
      const gs = gstates instanceof PDFDict ? look(ctx, gstates.get(PDFName.of(name))) : undefined;
      return gs instanceof PDFDict && gs.has(PDFName.of('Font'));
    },
    xobject(name) {
      const raw = xobjects instanceof PDFDict ? xobjects.get(PDFName.of(name)) : undefined;
      const stream = look(ctx, raw);
      if (!(stream instanceof PDFStream)) return { skip: 'xobject-missing' };
      const sub = stream.dict.get(PDFName.of('Subtype'));
      if (!(sub instanceof PDFName) || sub.decodeText() !== 'Form') return null; // 그림 등: 글자 없음
      const key = raw instanceof PDFRef ? raw.toString() : stream;
      if (visiting.has(key)) return { skip: 'form-cycle' };
      if (formPath.length >= MAX_FORM_DEPTH) return { skip: 'form-depth' };
      let parsed = cache.get(key);
      if (!parsed) {
        try { parsed = parseContent(decodeStream(stream)).ops; } catch { return { skip: 'form-unreadable' }; }
        if (opts.transformOps) parsed = opts.transformOps(parsed);
        cache.set(key, parsed);
      }
      const m = look(ctx, stream.dict.get(PDFName.of('Matrix')));
      const matrix = m instanceof PDFArray && m.size() === 6 ? Array.from({ length: 6 }, (_, k) => { const v = look(ctx, m.get(k)); return v instanceof PDFNumber ? v.asNumber() : 0; }) : IDENTITY;
      // 자원이 없는 폼 묶음은 부르는 쪽의 자원을 쓴다(PDF 1.1 관례, pdfjs 도 같다).
      const ownRes = stream.dict.get(PDFName.of('Resources'));
      const nextVisiting = new Set(visiting).add(key);
      const env = makeEnv(ctx, ownRes ?? resources, [...formPath, name], nextVisiting, cache, opts);
      return { ops: parsed, matrix, env };
    },
  };
}

// 쪽 하나의 모든 글자 조각. 여러 내용 스트림은 이어 붙여 한 흐름으로 읽는다(상태가 다음 스트림으로 이어짐).
// dropped: 읽지 못한(또는 믿을 수 없는) 것의 이유별 개수 — 글자는 글자 수, 폼 묶음은 Do 수.
// opts.transformOps(ops) → ops: 양성 대조용(일부러 명령을 빼서 틀리게 만들기). 제품 경로에서는 쓰지 않는다.
export function extractPageRuns(page, opts = {}) {
  const ctx = page.doc.context;
  const out = { runs: [], dropped: new Map() };
  let ops;
  try { ops = parseContent(readPageContent(page)).ops; if (opts.transformOps) ops = opts.transformOps(ops); }
  catch { return { runs: [], dropped: [{ reason: 'content-unreadable', count: 1 }], view: pageView(page) }; }
  const env = makeEnv(ctx, page.node.Resources(), [], new Set(), new Map(), opts);
  interpret(ops, env, INITIAL, out);
  const dropped = [...out.dropped].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
  return { runs: out.runs, dropped, view: pageView(page) };
}

// 쪽 회전·CropBox 를 반영해 사용자 좌표(pt)를 "보이는 쪽" 좌표(왼쪽 위 원점, 아래로 +y, pt)로 바꾼다.
// /Rotate 는 시계 방향. 보이는 쪽 크기는 90·270 도에서 가로세로가 바뀐다.
export function pageView(page) {
  const c = page.getCropBox();
  const [x0, y0, x1, y1] = [c.x, c.y, c.x + c.width, c.y + c.height];
  const rotate = ((page.getRotation().angle % 360) + 360) % 360;
  const toView = ([x, y]) => {
    switch (rotate) {
      case 90: return [y - y0, x - x0];
      case 180: return [x1 - x, y - y0];
      case 270: return [y1 - y, x1 - x];
      default: return [x - x0, y1 - y];
    }
  };
  const swap = rotate === 90 || rotate === 270;
  return { rotate, cropBox: [x0, y0, x1, y1], width: swap ? c.height : c.width, height: swap ? c.width : c.height, toView };
}
