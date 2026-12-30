// M2: 합친 엔진의 길 ⓑ "원점 유지·다른 조각". 글자 수가 같고 바뀌는 글자마다 새 글리프의 진행폭(pt)이 원래 글자와 같으면,
// 그 글자 자리에서만 폰트를 바꿔 찍는다(… Tf 새 폰트 → 글자 → Tf 원래 폰트 …). TJ 조정값·위치 명령은 그대로라 원래 원점이 유지된다.
// 새 글리프는 (1) 그 글자 자리의 원본 폰트 (2) 같은 원래 글꼴을 나눠 담은 폰트 사전 (3) 호출자가 더한 폰트(extraFonts) 순으로 찾는다.
// 폭 한도는 M1 과 같다(WIDTH_TOL_UNITS, 1/1000 원래 글자 크기). 남는 폭 차는 새 글자 뒤 조정값으로 지운다(뒤 글자가 움직이지 않게).
// 하지 않는 것: 빈칸을 바꾸거나 빈칸으로 바꾸기(Tw 가 걸림), ' " 명령.
import { WIDTH_TOL_UNITS, encodableChars } from './edit-same-code.mjs';
import { isBlank } from './edit-width.mjs';

const cps = (s) => [...(s ?? '')];
const normalizeFontName = (n) => (n ?? '').replace(/^[A-Z]{6}\+/, '').replace(/-\d+$/, '');
const identity = (f) => (f?.fontName ? `${f.subtype}|${normalizeFontName(f.fontName)}|${f.fontMatrix?.join(',') ?? ''}` : null);

// 글자 명령 → 토큰 [{ adj } | { bytes }](글자 하나 = 토큰 하나)
function tokensOf(op, font) {
  const items = op.op === 'TJ' ? op.operands[0].items : [op.operands[0]];
  const out = [];
  for (const it of items) {
    if (it.t === 'num') { out.push({ adj: it.v }); continue; }
    if (it.t !== 'str') continue;
    let k = 0;
    for (const g of font.decode(it.bytes)) { const len = g.len ?? (font.twoByte ? 2 : 1); out.push({ bytes: it.bytes.slice(k, k + len) }); k += len; }
  }
  return out;
}
function showOp(toks) {
  const items = [];
  for (const t of toks) {
    if (t.adj !== undefined) { if (Math.abs(t.adj) > 1e-12) items.push({ t: 'num', v: t.adj }); continue; }
    const last = items.at(-1);
    if (last?.t === 'str') last.bytes = Uint8Array.from([...last.bytes, ...t.bytes]);
    else items.push({ t: 'str', bytes: t.bytes });
  }
  if (!items.length) return null;
  if (items.length === 1 && items[0].t === 'str') return { op: 'Tj', operands: [items[0]] };
  return { op: 'TJ', operands: [{ t: 'arr', items }] };
}
const tf = (font, size) => ({ op: 'Tf', operands: [{ t: 'name', v: font }, { t: 'num', v: size }] });

function candidates(run, fonts, extraFonts) {
  const list = [{ name: run.font, size: run.size, why: 'word' }];
  const id = identity(fonts.get(run.font));
  const extra = new Set(extraFonts.map((x) => x.name));
  if (id) for (const [name, f] of fonts) if (name !== run.font && !extra.has(name) && identity(f) === id) list.push({ name, size: run.size, why: 'same-font' });
  for (const x of extraFonts) if (fonts.has(x.name)) list.push({ name: x.name, size: x.size, why: 'extra' });
  return list;
}

// 글자 하나를 폭이 맞는 조각에서 고른다. 없으면 { miss: 'glyph-missing' | 'width-mismatch' }.
function pickEqual(ch, run, oldPt, fonts, extraFonts) {
  let seen = false;
  for (const c of candidates(run, fonts, extraFonts)) {
    const f = fonts.get(c.name);
    if (!f?.decode) continue;
    for (const e of encodableChars(f).ok.get(ch) ?? []) {
      seen = true;
      if (e.bytes.length === 1 && e.code === 32 && (run.wordSpacing ?? 0) !== 0) continue;
      const dPt = (e.width / 1000) * c.size - oldPt;
      if (Math.abs(dPt) <= (WIDTH_TOL_UNITS / 1000) * run.size) return { font: c.name, size: c.size, bytes: e.bytes, dPt, why: c.why };
    }
  }
  return { miss: seen ? 'width-mismatch' : 'glyph-missing' };
}

// 계획. 던지지 않는다. 반환 { reasons: [{ code, detail }], changes: [{ ri, gi, from, to, font, size, bytes, dPt, why }] }
export function planKeep(parsed, runs, fonts, span, newText, { extraFonts = [] } = {}) {
  const chars = Array.isArray(newText) ? newText : cps(newText);
  const reasons = [], changes = [];
  const add = (code, detail) => { if (!reasons.some((r) => r.code === code)) reasons.push({ code, detail }); };
  if (chars.length !== span.length) add('count-mismatch', `구간 글자 ${span.length}개, 새 글자 ${chars.length}개`);
  span.forEach((s, k) => {
    const run = runs[s.runIndex], old = run.glyphTexts[s.glyphIndex], ch = chars[k];
    if (run.glyphUnsupported?.[s.glyphIndex]) add('span-unsupported', `구간 글자를 믿을 수 없음(${run.glyphUnsupported[s.glyphIndex]})`);
    if (ch === undefined || ch === old) return;
    const op = parsed.ops[run.opIndex], f = fonts.get(run.font);
    if (op?.op !== 'Tj' && op?.op !== 'TJ') { add('op-unsupported', `다루지 않는 글자 명령 ${op?.op}`); return; }
    if (!f?.decode) { add('font-unsupported', `폰트를 해석하지 못함(${run.font})`); return; }
    if (isBlank(old) || isBlank(ch)) { add('blank-change', '빈칸이 바뀜'); return; }
    const w = f.widthOf(run.codes[s.glyphIndex]);
    if (w === null || w === undefined) { add('width-unknown', `'${old}' 의 폭을 모름`); return; }
    const pk = pickEqual(ch, run, (w / 1000) * run.size, fonts, extraFonts);
    if (pk.miss) { add(pk.miss, `'${old}'→'${ch}'`); return; }
    changes.push({ ri: s.runIndex, gi: s.glyphIndex, from: old, to: ch, ...pk });
  });
  return { reasons, changes };
}

// 한 명령의 토큰을 폰트가 같은 묶음으로 나눠 명령 열로 만든다. 조정값은 그 묶음의 글자 크기로 환산한다.
function opsFor(run, toks) {
  const seq = [];
  let cur = { font: run.font, size: run.size, toks: [] };
  const flush = () => { const o = showOp(cur.toks); if (o) seq.push(o); };
  for (const t of toks) {
    const font = t.font ?? (t.bytes ? run.font : cur.font), size = t.size ?? (t.bytes ? run.size : cur.size);
    if (font !== cur.font || size !== cur.size) { flush(); seq.push(tf(font, size)); cur = { font, size, toks: [] }; }
    cur.toks.push(t.bytes ? { bytes: t.bytes } : { adj: (t.adj * run.size) / cur.size });
  }
  flush();
  if (cur.font !== run.font || cur.size !== run.size) seq.push(tf(run.font, run.size));
  return seq;
}

// 계획을 적용한다(parsed.ops 를 고친다). 뒤 명령의 순번이 밀리지 않게 뒤쪽 명령부터 고친다.
export function applyKeep(parsed, runs, fonts, plan) {
  const byRun = new Map();
  for (const c of plan.changes) { if (!byRun.has(c.ri)) byRun.set(c.ri, []); byRun.get(c.ri).push(c); }
  for (const [ri, cs] of [...byRun].sort((a, b) => runs[b[0]].opIndex - runs[a[0]].opIndex)) {
    const run = runs[ri], op = parsed.ops[run.opIndex];
    const toks = tokensOf(op, fonts.get(run.font));
    const gpos = toks.map((t, i) => (t.bytes ? i : -1)).filter((i) => i >= 0);
    const next = toks.slice();
    for (const c of cs.sort((a, b) => b.gi - a.gi)) {
      const fix = Math.abs(c.dPt) > 1e-9 ? [{ adj: (c.dPt / (run.size)) * 1000 }] : []; // 남는 폭 차를 지운다(+조정값 = 왼쪽으로)
      next.splice(gpos[c.gi], 1, { bytes: c.bytes, font: c.font, size: c.size }, ...fix);
    }
    const seq = opsFor(run, next);
    if (seq.length === 1) { op.op = seq[0].op; op.operands = seq[0].operands; op.dirty = true; continue; }
    op.removed = true;
    parsed.ops.splice(run.opIndex + 1, 0, ...seq);
  }
  return { changed: plan.changes.map(({ bytes, ...rest }) => rest) };
}
