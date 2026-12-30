// Task 6: 폭이 달라지는 바꾸기. 낱말 일부만 바꾸고, 같은 줄의 뒤 글자를 폭 차이만큼 민다.
// edit.mjs 의 replaceSpan 이 부른다. 규칙(실험 전에 정함):
//  1. 바뀌는 범위: 원래 구간과 새 글자열의 같은 앞부분·같은 뒷부분(글자 단위)은 그대로 두고 가운데만 바꾼다.
//  2. 글자 사이 조정값: 남은 글자 쌍(둘 다 손대지 않은 글자)의 값은 그대로 둔다. 사라진 쌍의 값은 버리고, 새로 생긴 쌍에는
//     커닝 정책 값(kern 함수, 없으면 0)을 쓴다. 단 빈칸 글자 옆의 간격(양쪽 정렬·낱말 간격)은 빈칸에 딸린 것으로 보고 유지한다.
//  3. 새 글자의 폰트: 바뀌는 낱말의 원래 폰트(구간 글자들의 폰트), 같은 원래 글꼴을 나눠 담은 폰트 사전(이름·종류가 같은 것,
//     Chrome 이 Type 3 를 쪼갠 경우), 호출한 쪽이 이 편집을 위해 더한 폰트(extraFonts)에서만 찾는다(1A 6절 R2).
//  4. 뒤 글자(follower): 같은 줄(기준선 거리 ≤ LINE_TOL_PT, 같은 진행 방향)에서 바뀐 범위 바로 뒤 글자부터, 틈이
//     SEGMENT_GAP_EM 이상 벌어지기 전까지(같은 구획). 그 뒤 구획(표 칸·탭 뒤)은 움직이지 않는다.
//  5. 밀기: 편집 뒤 내용 명령을 다시 읽어, 모든 글자가 기대 위치(뒤 글자는 +d, 나머지는 그대로, 새 글자는 계산한 자리)에
//     VERIFY_TOL_PT 안으로 오도록 위치 명령(Td·TD·Tm, BT/T*/' 앞에 Td 삽입) 또는 TJ 조정값을 고친다. 맞출 수 없으면 거절한다.
//  6. 거절: 뒤 글자가 폼 묶음 안(쪽 단위 조각으로 확인)·위치를 믿을 수 없는 글자·내용 스트림 밖에 있음, 넓어진 구획이
//     다음 구획과 겹침(0.25em 여유), 낱말의 원래 폰트에 없는 글자, 다루지 않는 글자 명령.
import { parseContent, serializeContent } from './content-stream.mjs';
import { extractRuns } from './text-run.mjs';
import { lineContext, BAND_TOP_EM, BAND_BOTTOM_EM } from './edit-context.mjs';

export const LINE_TOL_PT = 0.5;
// 수정 3차: 다시 놓은 자리의 타당성 한도(글꼴 크기 em 의 배수)와 섞인 상태 판별에 쓰는 상태 열쇠
export const PLAUSIBLE_EM = 0.5;
export const styleKeyOf = (g) => [+g.run.size.toFixed(4), g.run.fill ?? '', g.run.renderMode ?? 0, +(g.run.hScale ?? 1).toFixed(6), +(g.run.charSpacing ?? 0).toFixed(4), +(g.run.rise ?? 0).toFixed(4), g.run.clip ?? ''].join('|');
export const SEGMENT_GAP_EM = 1.0;
export const OVERLAP_MARGIN_EM = 0.25;
export const VERIFY_TOL_PT = 1e-3;

export class EditRefused extends Error {
  constructor(code, detail) {
    super(`편집 거절(${code}): ${detail}`);
    this.code = code;
    this.detail = detail;
  }
}
const refuse = (code, detail) => { throw new EditRefused(code, detail); };

const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
// 글자 공간 x 축(Td 의 tx 한 단위)이 사용자 좌표에서 가는 벡터
const xAxis = (run) => { const m = mul(run.textMatrix, run.ctm); return [m[0], m[1]]; };
export const scaleOf = (run) => Math.hypot(...xAxis(run));
export const isBlank = (t) => /^[\s\u0000-\u001f]*$/.test(t);
const normalizeFontName = (n) => (n ?? '').replace(/^[A-Z]{6}\+/, '').replace(/-\d+$/, '');

// 조각들 → 글자 목록(그리는 순서). k = 순번.
export function flatGlyphs(runs) {
  const out = [];
  runs.forEach((run, ri) => run.glyphTexts.forEach((text, gi) => {
    out.push({ k: out.length, ri, gi, run, text, o: run.glyphOrigins[gi], adv: run.glyphAdvances[gi], bad: run.glyphUnsupported?.[gi] ?? null });
  }));
  return out;
}

function frameOf(dir) {
  return { dir, along: (p) => dot(p, dir), perp: (p) => -p[0] * dir[1] + p[1] * dir[0] };
}
const emOf = (g) => g.run.size * scaleOf(g.run);

// 같은 줄 글자(진행 방향 순). ref: 기준 글자.
function lineGlyphs(G, fr, ref) {
  const base = fr.perp(ref.o);
  return G.filter((g) => dot(g.run.direction, fr.dir) > 0.999 && Math.abs(fr.perp(g.o) - base) <= LINE_TOL_PT)
    .sort((a, b) => fr.along(a.o) - fr.along(b.o) || a.k - b.k);
}
// 줄 안에서 g 다음 글자와의 틈이 구획을 가르는가
function breaksAfter(fr, g, next) {
  const gap = fr.along(next.o) - (fr.along(g.o) + g.adv);
  return Math.abs(gap) >= SEGMENT_GAP_EM * emOf(g);
}

// 같은 앞·뒤 부분을 뺀 가운데. 글자(글리프) 단위로 견준다.
function diffSpan(spanG, chars) {
  const textAt = (i, j) => chars.slice(i, j).join('');
  let p = 0, pc = 0;
  while (p < spanG.length) {
    const n = [...spanG[p].text].length;
    if (pc + n > chars.length || textAt(pc, pc + n) !== spanG[p].text) break;
    pc += n; p++;
  }
  let s = 0, sc = 0;
  while (s < spanG.length - p) {
    const g = spanG[spanG.length - 1 - s], n = [...g.text].length;
    if (chars.length - sc - n < pc || textAt(chars.length - sc - n, chars.length - sc) !== g.text) break;
    sc += n; s++;
  }
  return { p, s, oldMid: spanG.slice(p, spanG.length - s), newMid: chars.slice(pc, chars.length - sc) };
}

const fontIdentity = (f) => (f?.fontName ? `${f.subtype}|${normalizeFontName(f.fontName)}|${f.fontMatrix?.join(',') ?? ''}` : null);

// 규칙 3: 새 글자를 찾아도 되는 폰트(우선순위 순).
function candidateFonts(spanG, fonts, extraFonts) {
  const list = [], seen = new Set();
  const add = (name, size, why) => {
    const key = `${name}@${size}`;
    if (!seen.has(key) && fonts.has(name)) { seen.add(key); list.push({ name, size, why }); }
  };
  for (const g of spanG) add(g.run.font, g.run.size, 'word');
  const ids = new Set(spanG.map((g) => fontIdentity(fonts.get(g.run.font))).filter(Boolean));
  const extra = new Set(extraFonts.map((x) => x.name));
  for (const [name, f] of fonts) if (!extra.has(name) && ids.has(fontIdentity(f))) add(name, spanG[0].run.size, 'same-font');
  for (const x of extraFonts) add(x.name, x.size, 'extra');
  return list;
}

const reverseCache = new WeakMap();
function reverseOf(f) {
  if (!reverseCache.has(f)) {
    const m = new Map();
    for (const [code, str] of f.toUnicode ?? []) if (!m.has(str)) m.set(str, code);
    reverseCache.set(f, m);
  }
  return reverseCache.get(f);
}
const codeBytes = (code, twoByte) => Uint8Array.from(twoByte ? [(code >> 8) & 0xff, code & 0xff] : [code & 0xff]);

function pickGlyph(ch, cands, fonts) {
  for (const c of cands) {
    const f = fonts.get(c.name);
    let code = reverseOf(f).get(ch);
    if (code === undefined && !f.toUnicode && !f.twoByte && ch.charCodeAt(0) < 256) code = ch.charCodeAt(0);
    if (code === undefined) continue;
    const bytes = codeBytes(code, f.twoByte);
    let width;
    if (f.decode) {
      const d = f.decode(bytes);
      if (d.length !== 1 || d[0].code !== code || d[0].text !== ch || d[0].width == null || d[0].unsupported) continue;
      width = d[0].width;
    } else width = f.widthOf(code);
    return { text: ch, font: c.name, size: c.size, code, bytes, width, isSpace1: bytes.length === 1 && code === 32, why: c.why };
  }
  return null;
}

// 커닝 정책: kern 이 함수면 그대로(em/1000), { face, features } 이면 fontkit 배치의 xAdvance − advanceWidth.
export function makeKern(kern) {
  if (!kern) return null;
  if (typeof kern === 'function') return kern;
  const { face, features } = kern;
  const cache = new Map();
  return (a, b) => {
    if ([...a].length !== 1 || [...b].length !== 1) return 0;
    const key = a + b;
    if (!cache.has(key)) {
      const r = face.layout(key, features ?? []);
      cache.set(key, r.glyphs.length === 2 ? ((r.positions[0].xAdvance - r.glyphs[0].advanceWidth) * 1000) / face.unitsPerEm : 0);
    }
    return cache.get(key);
  };
}

// A·B(바뀐 범위 앞 글자·뒤 글자)와 뒤 글자들, 다음 구획 시작을 정한다.
function neighbours(line, fr, spanG, diff) {
  const at = (g) => line.indexOf(g);
  const { oldMid, p } = diff;
  let A, B;
  if (oldMid.length) {
    const i0 = at(oldMid[0]);
    oldMid.forEach((g, j) => { if (at(g) !== i0 + j) refuse('span-not-contiguous', '바뀌는 글자가 줄에서 이어져 있지 않음'); });
    A = line[i0 - 1] ?? null; B = line[i0 + oldMid.length] ?? null;
  } else if (p > 0) { A = spanG[p - 1]; B = line[at(A) + 1] ?? null; } else { B = spanG[0]; A = line[at(B) - 1] ?? null; }
  const left = oldMid[0] ?? B;
  if (A && left && breaksAfter(fr, A, left) && !spanG.includes(A)) A = null; // 다른 구획의 글자와는 쌍이 아니다
  const right = oldMid.at(-1) ?? A;
  let followers = [], nextSegStart = null;
  if (B && right && breaksAfter(fr, right, B) && !spanG.includes(B)) { nextSegStart = fr.along(B.o); B = null; }
  if (B) {
    for (let i = at(B); i < line.length; i++) {
      if (i > at(B) && breaksAfter(fr, line[i - 1], line[i])) { nextSegStart = fr.along(line[i].o); break; }
      followers.push(line[i]);
    }
  }
  return { A, B, followers, nextSegStart };
}

// 쪽 단위 조각(pageRuns, extractPageRuns 결과: 폼 묶음 포함)으로 뒤 글자 구획을 다시 본다(규칙 6).
function checkPageFollowers(pageRuns, fr, ref, nb, streamFollowers) {
  if (!nb.B) return;
  const line = lineGlyphs(flatGlyphs(pageRuns), fr, ref);
  const from = fr.along(nb.B.o) - VERIFY_TOL_PT;
  const lastF = streamFollowers.at(-1);
  const to = nb.nextSegStart ?? Infinity;
  const inSeg = line.filter((g) => fr.along(g.o) >= from && fr.along(g.o) < to - VERIFY_TOL_PT);
  const formG = inSeg.filter((g) => g.run.formPath?.length);
  if (formG.length) refuse('follower-in-form', `뒤 글자 ${formG.length}개가 폼 묶음(${formG[0].run.formPath.join('/')}) 안`);
  const bad = inSeg.filter((g) => g.bad);
  if (bad.length) refuse('follower-unsupported', `뒤 글자의 위치를 믿을 수 없음(${bad[0].bad})`);
  if (inSeg.length !== streamFollowers.length) {
    refuse('follower-mismatch', `쪽 단위 뒤 글자 ${inSeg.length}개 ≠ 내용 스트림 뒤 글자 ${streamFollowers.length}개(끝 ${lastF ? fr.along(lastF.o).toFixed(2) : '-'})`);
  }
}

// 새 글자 자리와 밀 거리 d 를 계산한다(규칙 2). 단위 pt(진행 방향).
// spacingFn(수정 1차 A, 있으면 커닝 정책 대신): (왼쪽, 오른쪽) → { v(1/1000 글자 크기, +면 벌어짐), how, uncertain }.
//   왼쪽·오른쪽은 원래 글자(g) 또는 새 글자(pick) — { text, font, size } 를 읽는다.
function placeNew(fr, nb, diff, picks, Re, kernFn, shift, spacingFn = null) {
  const th = Re.hScale, sc = scaleOf(Re), tc = Re.charSpacing ?? 0, tw = Re.wordSpacing ?? 0;
  const advOf = (pk) => ((pk.width / 1000) * pk.size + tc + (pk.isSpace1 ? tw : 0)) * th * sc;
  const sizeOf = (x) => x.size ?? x.run.size;
  const kernPairs = [];
  const spacingPairs = [];
  const kp = (l, r) => {
    if (!l || !r || isBlank(l.text) || isBlank(r.text)) return 0;
    if (spacingFn) {
      const q = spacingFn(l, r, { size: sizeOf(l), th, tc, unitPt: (sizeOf(l) * th * sc) / 1000 });
      spacingPairs.push({ pair: l.text + r.text, ...q });
      return (q.v / 1000) * sizeOf(l) * th * sc;
    }
    if (!kernFn) return 0;
    const v = kernFn(l.text, r.text);
    kernPairs.push({ pair: l.text + r.text, value: v });
    return (v / 1000) * sizeOf(l) * th * sc;
  };
  const { A, B } = nb, { oldMid } = diff;
  const penAfter = (g) => fr.along(g.o) + g.adv;
  let pen = A && !isBlank(A.text) ? penAfter(A) : oldMid.length ? fr.along(oldMid[0].o) : B ? fr.along(B.o) : penAfter(A);
  const pos = [];
  let left = A && !isBlank(A.text) ? A : null;
  // snap(수정 1차 A3 대안): 줄 글자들이 격자(글자 공간 한 단위) 위에 있으면 새 글자 자리를 가장 가까운 격자점에 놓는다(펜은 그대로 이어감).
  const snap = spacingFn?.snap ?? ((x) => x);
  for (const pk of picks) { pen += kp(left, pk); pos.push(snap(pen)); pk.adv = advOf(pk); pen += pk.adv; left = pk; }
  let E = pen;
  let tB = null;
  const naivePos = pos.slice(), naiveE = E; // 수정 3차: "글리프 폭 합 + 이어받은 자간" 자리(타당성 확인 기준)
  // 수정 3차: 이어받은 쌍 값 하나가 PLAUSIBLE_EM 을 넘으면 받아들이지 않는다(어느 경로든)
  const emRe = Re.size * th * sc;
  const wild = spacingPairs.find((x) => Math.abs((x.v / 1000) * emRe) > PLAUSIBLE_EM * emRe);
  if (wild) refuse('placement-implausible', `이어받은 쌍 값 '${wild.pair}' ${wild.v.toFixed(1)}/1000em 이 ${PLAUSIBLE_EM}em 을 넘음`);
  // 수정 2차 1: 'abs' 격자 줄이면 토막 위상 모형으로 새 글자 자리(와 토막 안 뒤 글자 B 의 자리)를 정한다(lib/grid-model.mjs).
  const gridRes = spacingFn?.grid && fr.dir[0] > 0.999 ? spacingFn.grid.place(A && !isBlank(A.text) ? A : null, picks.map((pk) => pk.adv), B && !isBlank(B.text) ? B : null) : null;
  if (gridRes && gridRes.fallback) {
    // 수정 3차 1: 위상 근거가 없거나(none) 서로 어긋나면(conflict) 격자 모형을 쓰지 않고 이어받기 자리 그대로. 어긋남은 표시.
    if (gridRes.uncertain) spacingPairs.push({ pair: 'grid', v: 0, how: gridRes.how, uncertain: true });
  } else if (gridRes) {
    gridRes.xs.forEach((x, k) => { pos[k] = x; });
    if (picks.length) E = pos.at(-1) + picks.at(-1).adv;
    spacingPairs.length = 0; // 격자 모형이 자리를 정했으므로 쌍 이어받기 값(과 그 표시)은 쓰지 않는다
    spacingPairs.push({ pair: 'grid', v: 0, how: gridRes.how, uncertain: gridRes.uncertain });
  }
  if (B) {
    if (isBlank(B.text)) {
      // 빈칸 앞 간격은 빈칸에 딸린 것(유지): 원래 '바뀐 범위 끝 → 빈칸' 간격
      const before = oldMid.length ? oldMid.at(-1) : A;
      tB = E + (before ? fr.along(B.o) - penAfter(before) : 0);
      if (gridRes) tB = fr.along(B.o) + Math.round((tB - fr.along(B.o)) / spacingFn.grid.u) * spacingFn.grid.u; // 민 양을 격자 정수배로
    } else tB = gridRes?.tB ?? E + kp(left, B);
    tB = snap(tB);
  }
  // 수정 3차 1(모든 경로): 새 글자 자리·구간 끝이 "글리프 폭 합 + 이어받은 자간" 자리에서 PLAUSIBLE_EM 넘게 벗어나면 적용하지 않는다.
  const dev = Math.max(0, ...pos.map((x, k) => Math.abs(x - naivePos[k])), picks.length ? Math.abs(E - naiveE) : 0);
  if (dev > PLAUSIBLE_EM * emRe) refuse('placement-implausible', `다시 놓은 자리가 폭 합 + 이어받은 자간 자리에서 ${dev.toFixed(2)}pt 벗어남(한도 ${(PLAUSIBLE_EM * emRe).toFixed(2)}pt)`);
  const d = B && shift ? tB - fr.along(B.o) : 0;
  return { pos, E, tB, d, kernPairs, spacingPairs, th, sc };
}

// ---------- 글자 명령 토큰 ----------
// Tj/TJ → [{ adj } | { bytes }] (글자 하나 = 토큰 하나, 폰트의 decode 로 자른다)
function showTokens(op, f) {
  if (op.op !== 'Tj' && op.op !== 'TJ') refuse('unsupported-op', `글자 명령 ${op.op} 은 고치지 않음`);
  const items = op.op === 'TJ' ? op.operands[0].items : [op.operands[0]];
  const out = [];
  for (const it of items) {
    if (it.t === 'num') { out.push({ adj: it.v }); continue; }
    if (it.t !== 'str') continue;
    if (f?.decode) {
      let k = 0;
      for (const g of f.decode(it.bytes)) { out.push({ bytes: it.bytes.slice(k, k + g.len) }); k += g.len; }
    } else {
      const step = f?.twoByte ? 2 : 1;
      for (let k = 0; k + step <= it.bytes.length; k += step) out.push({ bytes: it.bytes.slice(k, k + step) });
    }
  }
  return out;
}
const glyphPositions = (toks) => toks.map((t, i) => (t.bytes ? i : -1)).filter((i) => i >= 0);
// 토큰 → 글자 명령(글자·조정값이 없으면 null). 조정값이 없으면 Tj.
function showOp(toks) {
  const t2 = toks.filter((t) => t.bytes || t.adj);
  if (!t2.length) return null;
  const items = [];
  for (const t of t2) {
    if (t.adj !== undefined) { items.push({ t: 'num', v: t.adj }); continue; }
    const last = items.at(-1);
    if (last?.t === 'str') last.bytes = Uint8Array.from([...last.bytes, ...t.bytes]);
    else items.push({ t: 'str', bytes: t.bytes });
  }
  if (items.every((i) => i.t === 'str') && items.length === 1) return { op: 'Tj', operands: [items[0]] };
  return { op: 'TJ', operands: [{ t: 'arr', items }] };
}
const setOp = (op, next) => {
  if (!next) { op.removed = true; return; }
  op.op = next.op; op.operands = next.operands; op.dirty = true;
};
const tf = (font, size) => ({ op: 'Tf', operands: [{ t: 'name', v: font }, { t: 'num', v: size }] });
// 사용자 좌표 이동 Δ(pt) → 글자 크기 size 에서의 TJ 조정값
const adjOf = (delta, size, th, sc) => (-delta / (size * th * sc)) * 1000;

// 바뀐 범위가 걸친 다른 조각의 글자를 지운다(그 글자에 붙은 조정값도: 사라진 쌍).
function dropFromOp(ops, run, gis, fonts) {
  const op = ops[run.opIndex];
  const toks = showTokens(op, fonts.get(run.font));
  const gpos = glyphPositions(toks);
  const gone = new Set(gis.map((gi) => gpos[gi]));
  const near = (i, step) => { for (let j = i + step; j >= 0 && j < toks.length; j += step) if (toks[j].bytes) return j; return -1; };
  const keep = toks.filter((t, i) => (t.bytes ? !gone.has(i) : !gone.has(near(i, -1)) && !gone.has(near(i, 1))));
  setOp(op, keep.some((t) => t.bytes) ? showOp(keep) : null);
}

// 새 글자를 찍을 자리: 조각 Re 의 토큰 [a, b) 를 새 토큰으로 바꾼다. penStart = a 자리의 펜 위치(진행 방향 pt).
// followsInOp: 뒤 글자 B 가 같은 명령에서 바로 이어지는가(그러면 끝 조정값으로 B 를 제자리에 놓는다).
function emitSlice(plan, toks) {
  const { fr, Re, reIdx, diff, nb, emitKind } = plan;
  const gpos = glyphPositions(toks);
  const g = (gi) => ({ o: Re.glyphOrigins[gi], adv: Re.glyphAdvances[gi] });
  const penAfter = (gi) => fr.along(g(gi).o) + g(gi).adv;
  const startOf = (gi) => (gi > 0 ? { a: gpos[gi - 1] + 1, penStart: penAfter(gi - 1) } : { a: 0, penStart: fr.along(Re.origin) });
  const nextIsB = (gi) => nb.B && nb.B.ri === reIdx && nb.B.gi === gi + 1;
  if (emitKind === 'replace') {
    const mine = diff.oldMid.filter((x) => x.ri === reIdx).map((x) => x.gi);
    const gi0 = mine[0], giL = mine.at(-1);
    if (mine.some((v, j) => v !== gi0 + j)) refuse('span-not-contiguous', '한 명령 안에서 바뀌는 글자가 떨어져 있음');
    const { a, penStart } = startOf(gi0);
    return { a, penStart, b: nextIsB(giL) ? gpos[giL + 1] : gpos[giL] + 1, followsInOp: nextIsB(giL) };
  }
  if (emitKind === 'after') {
    const gi = nb.A.gi;
    return { a: gpos[gi] + 1, penStart: penAfter(gi), b: nextIsB(gi) ? gpos[gi + 1] : gpos[gi] + 1, followsInOp: nextIsB(gi) };
  }
  const { a, penStart } = startOf(nb.B.gi);
  return { a, penStart, b: gpos[nb.B.gi], followsInOp: true };
}

// 새 글자 토큰을 폰트별 묶음으로. 조정값은 그 묶음 폰트 크기로 환산한다.
function newGroups(plan, sl) {
  const { picks, place, nb } = plan;
  const { pos, E, th, sc } = place;
  const target = nb.B ? plan.fr.along(nb.B.o) + place.d : null;
  const groups = [];
  let pen = sl.penStart;
  picks.forEach((pk, k) => {
    let gr = groups.at(-1);
    if (!gr || gr.font !== pk.font || gr.size !== pk.size) { gr = { font: pk.font, size: pk.size, toks: [] }; groups.push(gr); }
    if (Math.abs(pos[k] - pen) > 1e-9) gr.toks.push({ adj: adjOf(pos[k] - pen, pk.size, th, sc) });
    gr.toks.push({ bytes: pk.bytes });
    pen = pos[k] + pk.adv;
  });
  const trail = sl.followsInOp ? target - (picks.length ? E : sl.penStart) : 0;
  return { groups, trail };
}

function emitEdit(ops, fonts, plan) {
  const { Re, diff, picks } = plan;
  for (const run of new Set(diff.oldMid.map((x) => x.run))) {
    if (run === Re) continue;
    dropFromOp(ops, run, diff.oldMid.filter((x) => x.run === run).map((x) => x.gi), fonts);
  }
  const op = ops[Re.opIndex];
  const toks = showTokens(op, fonts.get(Re.font));
  const sl = emitSlice(plan, toks);
  const { groups, trail } = newGroups(plan, sl);
  const inline = picks.every((pk) => pk.font === Re.font && pk.size === Re.size);
  if (inline) {
    const mid = groups.flatMap((gr) => gr.toks);
    if (Math.abs(trail) > 1e-9) mid.push({ adj: adjOf(trail, Re.size, plan.place.th, plan.place.sc) });
    setOp(op, showOp([...toks.slice(0, sl.a), ...mid, ...toks.slice(sl.b)]));
    return { inline: true };
  }
  const last = groups.at(-1);
  if (Math.abs(trail) > 1e-9) last.toks.push({ adj: adjOf(trail, last.size, plan.place.th, plan.place.sc) });
  const seq = [showOp(toks.slice(0, sl.a))];
  for (const gr of groups) seq.push(tf(gr.font, gr.size), showOp(gr.toks));
  seq.push(tf(Re.font, Re.size), showOp(toks.slice(sl.b)));
  op.removed = true;
  ops.splice(Re.opIndex + 1, 0, ...seq.filter(Boolean));
  return { inline: false, groups: groups.map((gr) => gr.font) };
}

// ---------- 확인과 밀기 ----------
// 편집 뒤 기대 글자 목록(그리는 순서): 원래 글자 − 바뀐 글자 + 새 글자(닻 자리), 뒤 글자는 +d.
function expectedGlyphs(plan) {
  const { G, fr, diff, picks, place, anchor } = plan;
  const gone = new Set(diff.oldMid), fol = new Set([...plan.nb.followers, ...(plan.band ?? [])]);
  const out = [];
  const base = fr.perp(plan.spanG[0].o);
  const pushNew = () => picks.forEach((pk, k) => out.push({ text: pk.text, along: place.pos[k], perp: base, isNew: true }));
  for (const g of G) {
    if (anchor.where === 'before' && g === anchor.g) pushNew();
    if (!gone.has(g)) out.push({ text: g.text, along: fr.along(g.o) + (fol.has(g) ? place.d : 0), perp: fr.perp(g.o), follower: fol.has(g) });
    if (anchor.where === 'after' && g === anchor.g) pushNew();
  }
  return out;
}

// 위치를 정하는 명령 찾기: 조각 명령 앞으로 거슬러 BT·Td·TD·Tm·T* 를 찾는다. 사이에 다른 글자 명령이 있으면(펜이 이어짐) null.
function controllingOp(ops, idx) {
  if (ops[idx].op === "'" || ops[idx].op === '"') return { j: idx, kind: 'quote' };
  for (let j = idx - 1; j >= 0; j--) {
    const o = ops[j].op;
    if (['Tj', 'TJ', "'", '"'].includes(o)) return null;
    if (['Td', 'TD', 'Tm', 'T*', 'BT'].includes(o)) return { j, kind: o };
  }
  return null;
}
const num = (v) => ({ t: 'num', v });
function setNum(op, k, v) { op.operands[k] = num(v); op.dirty = true; }

// 글자 g 를 진행 방향으로 e(pt) 옮긴다. 조각 첫 글자면 위치 명령을, 아니면 TJ 조정값을 고친다.
function correct(ops, fonts, g, e, dir) {
  const run = g.run;
  const c = g.gi === 0 ? controllingOp(ops, run.opIndex) : null;
  const ax = xAxis(run);
  const dtx = (e * dot(dir, ax)) / dot(ax, ax); // Td 의 tx 변화(글자 공간 단위)
  if (c && (c.kind === 'Td' || c.kind === 'TD')) { const op = ops[c.j]; setNum(op, 0, op.operands[0].v + dtx); return `${c.kind}@${c.j}`; }
  if (c && c.kind === 'Tm') {
    const m = run.ctm, det = m[0] * m[3] - m[1] * m[2];
    const [ux, uy] = [e * dir[0], e * dir[1]];
    const de = (ux * m[3] - uy * m[2]) / det, df = (uy * m[0] - ux * m[1]) / det;
    const op = ops[c.j];
    setNum(op, 4, op.operands[4].v + de); setNum(op, 5, op.operands[5].v + df);
    return `Tm@${c.j}`;
  }
  if (c) { // BT 바로 뒤, T*·'·" 앞에 Td 를 넣는다
    const at = c.kind === 'BT' ? c.j + 1 : c.j;
    ops.splice(at, 0, { op: 'Td', operands: [num(dtx), num(0)] });
    return `+Td@${at}`;
  }
  const op = ops[run.opIndex];
  const toks = showTokens(op, fonts.get(run.font));
  const gp = glyphPositions(toks)[g.gi];
  toks.splice(gp, 0, { adj: adjOf(e, run.size, run.hScale, scaleOf(run)) });
  setOp(op, showOp(toks));
  return `TJ@${run.opIndex}:${g.gi}`;
}

const reparse = (parsed) => parseContent(serializeContent(parsed));

// 모든 글자가 기대 자리에 올 때까지 고친다(규칙 5). 결과 parsed 와 고친 목록.
function settle(parsed, fonts, plan, maxIter) {
  const exp = expectedGlyphs(plan);
  const { fr } = plan;
  let cur = reparse(parsed);
  const corrections = [];
  let last = null;
  for (let it = 0; it <= maxIter; it++) {
    const G = flatGlyphs(extractRuns(cur.ops, fonts));
    if (G.length !== exp.length || G.some((g, k) => g.text !== exp[k].text)) {
      refuse('verify-sequence', `편집 뒤 글자열이 기대와 다름(${G.length}/${exp.length}): '${G.map((g) => g.text).join('')}'`);
    }
    const k = G.findIndex((g, i) => Math.abs(fr.along(g.o) - exp[i].along) > VERIFY_TOL_PT || Math.abs(fr.perp(g.o) - exp[i].perp) > VERIFY_TOL_PT);
    if (k < 0) return { parsed: cur, corrections, expected: exp };
    const e = exp[k].along - fr.along(G[k].o);
    if (Math.abs(fr.perp(G[k].o) - exp[k].perp) > VERIFY_TOL_PT) refuse('verify-perpendicular', `글자 ${k}('${G[k].text}') 가 기준선에서 벗어남`);
    if (last && last.k === k && Math.abs(last.e - e) < VERIFY_TOL_PT) refuse('correction-failed', `글자 ${k}('${G[k].text}') 를 옮기지 못함`);
    last = { k, e };
    corrections.push({ glyph: k, text: G[k].text, movePt: e, how: correct(cur.ops, fonts, G[k], e, fr.dir) });
    cur = reparse(cur);
  }
  refuse('iterations', `${maxIter}번 고쳐도 맞지 않음`);
}

// 폭이 달라질 수 있는 바꾸기. parsed 를 결과 내용으로 바꿔 놓는다(parsed.ops·source 교체).
// opts: shift(기본 true; false 면 뒤 글자를 제자리에 둠 — 양성 대조용), kern(커닝 정책, makeKern 참고; 없으면 새 쌍 0),
//   extraFonts([{ name, size }]: 이 편집을 위해 더한 폰트), pageRuns(쪽 단위 조각: 폼 묶음·스트림 밖 뒤 글자 확인), maxIter.
export function replaceWidth(parsed, runs, fonts, span, newText, opts = {}) {
  const { shift = true, kern = null, extraFonts = [], pageRuns = null, maxIter = 400, retype = false, spacing = null } = opts;
  // 수정 1차 B(edit-context.mjs 규칙): band(기준선 다른 글자 함께 밀기, 기본 켬)·decorations(장식·주석 거절, 기본 켬)·annots(쪽 주석 Rect)
  const { band = true, decorations = true, annots = null } = opts;
  const ops0 = parsed.ops.slice();
  const G = flatGlyphs(runs);
  const byKey = new Map(G.map((g) => [`${g.ri}:${g.gi}`, g]));
  const spanG = span.map((s) => byKey.get(`${s.runIndex}:${s.glyphIndex}`));
  const fr = frameOf(spanG[0].run.direction);
  const bad = spanG.find((g) => g.bad);
  if (bad) refuse('span-unsupported', `구간 글자를 믿을 수 없음(${bad.bad})`);
  // 수정 3차 2: 구간이 그래픽 상태(크기·채움색·렌더 모드·Tz·Tc·Ts·잘라내기 경로)가 다른 조각에 걸치면 새 글자를 한 상태로 쓸 수밖에 없어 거절.
  // 글꼴만 다른 것은 글자마다 글꼴을 골라 쓰는 기존 길(Task 6)로 보존한다 — 같은 글자가 구간에 있으면 그 글자의 글꼴을 먼저 쓴다.
  const styles = new Set(spanG.map(styleKeyOf));
  if (styles.size > 1) refuse('mixed-style', `구간이 상태가 다른 조각 ${styles.size}개에 걸침: ${[...styles].join(' / ')}`);
  // retype(수정 1차 A3 검증용): 같은 글자라도 구간 전체를 새로 계산하는 길로 다시 찍는다.
  const diff = retype ? { p: 0, s: 0, oldMid: spanG, newMid: [...newText] } : diffSpan(spanG, [...newText]);
  if (!diff.oldMid.length && !diff.newMid.length) return { path: 'none', shiftPt: 0, followers: 0, corrections: [], kernPairs: [] };
  const line = lineGlyphs(G, fr, spanG[0]);
  const nb = neighbours(line, fr, spanG, diff);
  const fbad = nb.followers.find((g) => g.bad);
  if (fbad) refuse('follower-unsupported', `뒤 글자의 위치를 믿을 수 없음(${fbad.bad})`);
  if (pageRuns) checkPageFollowers(pageRuns, fr, spanG[0], nb, nb.followers);
  const cands = candidateFonts(spanG, fonts, extraFonts);
  const prefer = (ch) => { const g = spanG.find((x) => x.text === ch); if (!g) return cands; const i = cands.findIndex((c) => c.name === g.run.font && c.size === g.run.size); return i > 0 ? [cands[i], ...cands.slice(0, i), ...cands.slice(i + 1)] : cands; };
  const picks = diff.newMid.map((ch) => pickGlyph(ch, prefer(ch), fonts));
  const missing = diff.newMid.filter((_, k) => !picks[k]);
  if (missing.length) refuse('glyph-missing', `낱말의 원래 폰트(${cands.map((c) => c.name).join(',')})에 없는 글자: ${missing.join('')}`);
  const emitKind = diff.oldMid.length ? 'replace' : diff.p > 0 ? 'after' : 'before';
  const anchorG = emitKind === 'replace' ? diff.oldMid[0] : emitKind === 'after' ? nb.A : nb.B;
  const Re = anchorG.run;
  const spacingFn = spacing ? spacing({ G, spanG, fr }) : null;
  const place = placeNew(fr, nb, diff, picks, Re, makeKern(kern), shift, spacingFn);
  if (opts.extraD) place.d += opts.extraD; // 수정 1차 D: 대조 전용(뒤 글자를 일부러 더 민다)
  const alongOf = (g) => fr.along(g.o);
  const segEnd0 = nb.followers.length ? Math.max(...nb.followers.map((g) => alongOf(g) + g.adv)) : place.E;
  const editStart = diff.oldMid.length ? alongOf(diff.oldMid[0]) : (place.pos[0] ?? (nb.B ? alongOf(nb.B) : place.E));
  const lc = lineContext({ G, fr, base: fr.perp(spanG[0].o), em: emOf(spanG[0]), line, spanFirst: spanG[0], editStart, firstFollower: nb.B ? alongOf(nb.B) : null, segEnd: segEnd0, nextSegStart: nb.nextSegStart, d: place.d, newEnd: picks.length ? place.E : null },
    { ops: ops0, annots, band, decorations });
  if (opts.controlBand) lc.bandFollowers.push(...G.filter(opts.controlBand)); // 수정 2차 대조 전용: 다른 줄 글자를 일부러 함께 민다(쪽 전체 확인이 잡는지)
  const plan = { G, fr, spanG, diff, nb, picks, place, Re, reIdx: anchorG.ri, emitKind, anchor: { g: anchorG, where: emitKind === 'after' ? 'after' : 'before' }, band: lc.bandFollowers };
  checkOverlap(plan, shift);
  const emitted = emitEdit(parsed.ops, fonts, plan);
  const done = settle(parsed, fonts, plan, maxIter);
  // 수정 2차 3(늘 켜는 쪽 전체 확인): 편집 뒤 실제 글자와 원래 글자를 견줘, 편집 줄 띠(기준선 −0.35em ~ +1em) 밖에서 움직인 글자가 있으면 거절.
  // 띠 안이지만 기준선(±0.5pt) 밖에서 움직인 글자(함께 민 첨자) 수는 movedOffBaseline 으로 낸다.
  const moved = pageMoved(G, flatGlyphs(extractRuns(done.parsed.ops, fonts)), done.expected, plan);
  if (moved.outsideBand.length) refuse('moved-outside-line', `편집 줄 밖 글자 ${moved.outsideBand.length}개가 움직임: '${moved.outsideBand.map((g) => g.text).join('').slice(0, 30)}'`);
  parsed.ops = done.parsed.ops;
  parsed.source = done.parsed.source;
  const segEnd = nb.followers.length ? Math.max(...nb.followers.map((g) => fr.along(g.o) + g.adv)) : null;
  return {
    path: new Set(span.map((s) => s.runIndex)).size > 1 ? 'multi' : 'single', emit: emitKind, inline: emitted.inline,
    oldMid: diff.oldMid.map((g) => g.text).join(''), newMid: diff.newMid.join(''), shiftPt: place.d, followers: nb.followers.length,
    segmentEndBefore: segEnd, segmentEndAfter: segEnd === null ? null : segEnd + place.d, nextSegmentStart: nb.nextSegStart,
    kernPairs: place.kernPairs, spacingPairs: place.spacingPairs, spacingUncertain: place.spacingPairs.some((x) => x.uncertain), newGlyphs: picks.map((pk, k) => ({ text: pk.text, font: pk.font, size: pk.size, why: pk.why, at: place.pos[k] })),
    corrections: done.corrections,
    bandFollowers: lc.bandFollowers.map((g) => g.text).join(''), alignment: lc.alignment, alignmentUncertain: lc.alignmentUncertain,
    movedOffBaseline: moved.offBaseline.length,
  };
}

// 원래 글자(G)와 편집 뒤 글자(G2)를 기대 순서(exp, settle 이 글자열 일치를 확인함)로 맞춰 0.01pt 넘게 움직인 원래 글자를 편집 줄 기준으로 나눈다.
function pageMoved(G, G2, exp, plan) {
  const { fr, diff } = plan;
  const gone = new Set(diff.oldMid);
  const base = fr.perp(plan.spanG[0].o), em = emOf(plan.spanG[0]);
  const keep = G.filter((g) => !gone.has(g));
  const out = { outsideBand: [], offBaseline: [] };
  let j = 0;
  for (let k = 0; k < exp.length; k++) {
    if (exp[k].isNew) continue;
    const g = keep[j++], h = G2[k];
    if (!g || !h || Math.hypot(h.o[0] - g.o[0], h.o[1] - g.o[1]) <= 0.01) continue;
    const off = fr.perp(g.o) - base;
    if (off < -BAND_BOTTOM_EM * em || off > BAND_TOP_EM * em) out.outsideBand.push(g);
    else if (Math.abs(off) > LINE_TOL_PT) out.offBaseline.push(g);
  }
  return out;
}

// 규칙 6: 넓어진 구획이 다음 구획(0.25em 여유)과 겹치면 거절한다. 밀기를 끈 대조에서는 보지 않는다.
function checkOverlap(plan, shift) {
  const { nb, fr, place } = plan;
  if (!shift || nb.nextSegStart === null) return;
  const em = emOf(plan.spanG[0]);
  const end = nb.followers.length ? Math.max(...nb.followers.map((g) => fr.along(g.o) + g.adv)) + place.d : place.E;
  if (end + OVERLAP_MARGIN_EM * em > nb.nextSegStart) {
    refuse('overlap-next-segment', `구획 끝 ${end.toFixed(2)} + ${OVERLAP_MARGIN_EM}em 이 다음 구획 시작 ${nb.nextSegStart.toFixed(2)} 을 넘음`);
  }
}
