// ① 원래 글자 코드만 바꾸는 길 — 4단계 선행 측정 M1 에서 새로 짠 판(edit.mjs 의 ① 은 앞선 실험 재현을 위해 그대로 둔다).
// 1A 규칙(edit.mjs 90~103행)과 같은 것: 구간 글자의 코드만 바꾸고 글자 사이 조정값(TJ 숫자)·위치 명령은 순번대로 그대로 둔다.
// 이 판에서 더한 것(1A-2 보고서 §3.1 끝 "①에서 남는 위험", §5.2 14번):
//   - 폭 검사: 바뀌는 글자마다 진행폭(글리프 폭 + 1바이트 코드 32 의 Tw)이 원래 글자와 WIDTH_TOL_UNITS(1/1000em) 안이어야 한다.
//     구간 전체의 누적 차이도 같은 한도 안이어야 한다(뒤 글자는 누적 차이만큼 밀리므로). 아니면 width-mismatch 로 거절.
//   - 추출기 표시 존중: 구간 글자에 "믿을 수 없음" 표시(glyphUnsupported)가 있으면 span-unsupported 로 거절.
//   - 글자→코드 되읽기: 대응표(ToUnicode·인코딩)에서 찾은 코드를 그 폰트의 decode 로 다시 읽어 같은 글자·코드·길이이고
//     폭을 알며 표시가 없을 때만 쓴다. 대응표에는 있는데 되읽기가 안 맞으면 readback-failed, 아예 없으면 glyph-missing.
//   - 같은 글자는 원래 코드를 그대로 둔다(같은 글자로 되쓰면 명령을 건드리지 않아 바이트가 같다). 같은 글자에 코드가 여럿이면
//     원래 글자 폭과 같은 코드를 먼저 고른다(ambiguous 로 표시).
//   - 확장(multiRun): 구간이 여러 글자 명령에 걸쳐도 명령마다 코드만 바꾼다(원래 원점을 순번대로 유지). 기본은 거절(multi-run).
//   - 글자 명령 Tj·TJ·'·" 를 다룬다(1A 판은 Tj·TJ 만).
// 폭 허용 오차의 근거: PDF 의 폭(Widths·W)은 1/1000em 단위로 적히고 조판기는 보통 정수로 반올림해 적는다. 반 단위(0.5) 안이면
//   "반올림하면 같은 폭" 이고, 그때 뒤 글자가 움직이는 양은 0.0005em × 글자 크기(12pt 에서 0.006pt)로 위치 측정 잡음 0.048pt 보다 작다.
//   한 단위 이상 다르면 거절한다(두 폭이 조판기 반올림 뒤에도 다르다는 뜻).
// 하지 않는 것: 원래 쌍에 붙은 TJ 조정값(쌍 커닝)이 새 쌍에 맞는지는 모른다(그대로 둠). 대응표에 있으나 폰트 조각에 윤곽이 없는
//   글자(대응표가 조각보다 넓은 경우)는 가려내지 못한다. 폼 묶음 안 글자는 다루지 않는다(호출자가 쪽 내용 흐름의 조각만 넘김).
import { EditRefused } from './edit-width.mjs';

export const WIDTH_TOL_UNITS = 0.5;
export const SHOW_OPS = new Set(['Tj', 'TJ', "'", '"']);
const cps = (s) => [...(s ?? '')];

export function charClass(ch) {
  const c = ch.codePointAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) return 'hangul';
  if (c >= 0x30 && c <= 0x39) return 'digit';
  if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) return 'latin';
  return 'other';
}

const codeBytesOf = (code, n) => Uint8Array.from({ length: n }, (_, k) => (code >> (8 * (n - 1 - k))) & 0xff);

// 코드 하나를 폰트로 되읽는다. 2바이트(합성) 폰트는 codespace 에 맞는 길이를 2·1·3·4 순으로 찾는다.
function readBack(font, code) {
  const lens = font.twoByte ? [2, 1, 3, 4] : [1];
  for (const n of lens) {
    if (code >= 256 ** n) continue;
    const bytes = codeBytesOf(code, n);
    const d = font.decode(bytes);
    if (d.length !== 1 || d[0].code !== code || (d[0].len ?? n) !== n) continue;
    const g = d[0];
    if (g.unsupported) return { ok: false, why: g.unsupported };
    if (g.width === null || g.width === undefined) return { ok: false, why: 'width-unknown' };
    if (cps(g.text).length !== 1) return { ok: false, why: g.text ? 'multi-char' : 'no-unicode' };
    return { ok: true, text: g.text, bytes, width: g.width };
  }
  return { ok: false, why: 'codespace' };
}

// 폰트에서 되읽기가 통과한 글자 → [{ code, bytes, width }](코드 순), 대응표에는 있으나 통과하지 못한 글자 → 이유.
const encCache = new WeakMap();
export function encodableChars(font) {
  if (encCache.has(font)) return encCache.get(font);
  const ok = new Map();
  const failed = new Map();
  const codes = new Set(font.toUnicode ? font.toUnicode.keys() : []);
  if (!font.twoByte) for (let c = 0; c < 256; c++) codes.add(c);
  for (const code of [...codes].sort((a, b) => a - b)) {
    const r = readBack(font, code);
    if (r.ok) {
      if (!ok.has(r.text)) ok.set(r.text, []);
      ok.get(r.text).push({ code, bytes: r.bytes, width: r.width });
    } else {
      const claimed = font.toUnicode?.get(code);
      if (claimed && !failed.has(claimed)) failed.set(claimed, r.why);
    }
  }
  for (const ch of ok.keys()) failed.delete(ch);
  const res = { ok, failed };
  encCache.set(font, res);
  return res;
}

// 글자 명령의 글자열 토큰들(TJ 는 배열의 문자열들, Tj·' 는 하나, " 는 셋째 피연산자)
function showStrings(op) {
  if (op.op === 'TJ') return (op.operands[0]?.items ?? []).filter((it) => it.t === 'str');
  const tok = op.op === '"' ? op.operands[2] : op.operands[0];
  return tok?.t === 'str' ? [tok] : [];
}

// 조각의 글자마다 { str(토큰), from, to(토큰 안 바이트 범위), g(decode 결과) }
function glyphSlots(op, font) {
  const slots = [];
  for (const str of showStrings(op)) {
    let at = 0;
    for (const g of font.decode(str.bytes)) {
      const len = g.len ?? (font.twoByte ? 2 : 1);
      slots.push({ str, from: at, to: at + len, g });
      at += len;
    }
  }
  return slots;
}

// 조각의 글자마다 원래 코드 바이트(잔여물 검색 패턴용)
export const runGlyphBytes = (op, font) => glyphSlots(op, font).map((s) => s.str.bytes.slice(s.from, s.to));

const advanceUnits = (g, run, bytesLen) => (g.width ?? 0) + (bytesLen === 1 && g.code === 32 && run.size ? ((run.wordSpacing ?? 0) * 1000) / run.size : 0);

// 바꿀 계획과 거절 사유 전부. 던지지 않는다. 반환 { reasons: [{ code, detail }], changes: [...], multi }.
export function planSameCode(parsed, runs, fonts, span, newText, { multiRun = false, skipWidthCheck = false } = {}) {
  const chars = Array.isArray(newText) ? newText : cps(newText);
  const reasons = [];
  const add = (code, detail) => { if (!reasons.some((r) => r.code === code)) reasons.push({ code, detail }); };
  if (chars.length !== span.length) add('count-mismatch', `구간 글자 ${span.length}개, 새 글자 ${chars.length}개`);
  const runIdxs = [...new Set(span.map((s) => s.runIndex))];
  if (runIdxs.length > 1 && !multiRun) add('multi-run', `구간이 글자 명령 ${runIdxs.length}개에 걸침`);
  const slotsOf = new Map();
  for (const ri of runIdxs) {
    const run = runs[ri];
    const op = parsed.ops[run.opIndex];
    if (!SHOW_OPS.has(op?.op)) { add('op-unsupported', `다루지 않는 글자 명령 ${op?.op}`); continue; }
    const font = fonts.get(run.font);
    if (!font?.decode) { add('font-unsupported', `폰트를 해석하지 못함(${run.font})`); continue; }
    const slots = glyphSlots(op, font);
    if (slots.length !== run.codes.length) { add('op-unsupported', `글자 수가 추출과 다름(${slots.length}≠${run.codes.length})`); continue; }
    slotsOf.set(ri, { run, op, font, slots });
  }
  const changes = [];
  let sumD = 0;
  span.forEach((s, k) => {
    const run = runs[s.runIndex];
    const oldText = run.glyphTexts[s.glyphIndex];
    if (run.glyphUnsupported?.[s.glyphIndex]) add('span-unsupported', `구간 글자를 믿을 수 없음(${run.glyphUnsupported[s.glyphIndex]})`);
    if (cps(oldText).length !== 1) add('multi-char-glyph', `글자 하나가 '${oldText}' 로 읽힘`);
    const ch = chars[k];
    if (ch === undefined || ch === oldText) return;
    const ctx = slotsOf.get(s.runIndex);
    if (!ctx) return;
    const slot = ctx.slots[s.glyphIndex];
    const enc = encodableChars(ctx.font);
    const cands = enc.ok.get(ch);
    if (!cands) { add(enc.failed.has(ch) ? 'readback-failed' : 'glyph-missing', `'${ch}'(${enc.failed.get(ch) ?? '대응표에 없음'})`); return; }
    const oldAdv = advanceUnits(slot.g, run, slot.to - slot.from);
    const advOf = (c) => advanceUnits({ width: c.width, code: c.code }, run, c.bytes.length);
    const pick = cands.find((c) => Math.abs(advOf(c) - oldAdv) <= WIDTH_TOL_UNITS) ?? cands[0];
    const dUnits = advOf(pick) - oldAdv;
    sumD += dUnits;
    if (!skipWidthCheck && Math.abs(dUnits) > WIDTH_TOL_UNITS) add('width-mismatch', `'${oldText}'→'${ch}' 진행폭 ${oldAdv}→${advOf(pick)}(1/1000em)`);
    changes.push({ runIndex: s.runIndex, glyphIndex: s.glyphIndex, from: oldText, to: ch, oldCode: slot.g.code, newCode: pick.code, newBytes: pick.bytes, dUnits, ambiguous: cands.length > 1, slot });
  });
  if (!skipWidthCheck && Math.abs(sumD) > WIDTH_TOL_UNITS) add('width-mismatch', `구간 누적 진행폭 차이 ${sumD.toFixed(3)}(1/1000em)`);
  return { reasons, changes, multi: runIdxs.length > 1, runIdxs };
}

// 계획대로 토큰 바이트를 바꾼다(바뀐 글자 자리만, 나머지 바이트는 그대로).
function applyChanges(parsed, runs, changes) {
  const byStr = new Map();
  for (const c of changes) {
    if (!byStr.has(c.slot.str)) byStr.set(c.slot.str, []);
    byStr.get(c.slot.str).push(c);
  }
  for (const [str, cs] of byStr) {
    const parts = [];
    let at = 0;
    for (const c of cs.sort((a, b) => a.slot.from - b.slot.from)) {
      parts.push(str.bytes.subarray(at, c.slot.from), c.newBytes);
      at = c.slot.to;
    }
    parts.push(str.bytes.subarray(at));
    str.bytes = Uint8Array.from(Buffer.concat(parts.map((p) => Buffer.from(p))));
  }
  for (const ri of new Set(changes.map((c) => c.runIndex))) parsed.ops[runs[ri].opIndex].dirty = true;
}

// 구간의 글자를 newText(같은 글자 수)로 바꾼다. 거절이면 EditRefused(첫 사유)를 던진다.
// 반환 { path: 'same-code' | 'same-code-multi', unchanged, changed: [{ runIndex, glyphIndex, from, to, oldCode, newCode, dUnits, ambiguous }] }
export function replaceSameCode(parsed, runs, fonts, span, newText, opts = {}) {
  const plan = planSameCode(parsed, runs, fonts, span, newText, opts);
  if (plan.reasons.length) throw new EditRefused(plan.reasons[0].code, plan.reasons[0].detail);
  applyChanges(parsed, runs, plan.changes);
  return {
    path: plan.multi ? 'same-code-multi' : 'same-code', unchanged: plan.changes.length === 0,
    changed: plan.changes.map(({ slot, newBytes, ...rest }) => rest),
  };
}
