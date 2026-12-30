// M2(4단계 선행 측정): 네 길(① 원래 코드 ② 새로 찍기 ③ 폰트째 ④ Type 3)을 한 진입점으로 합친 엔진.
// 기존 lib 은 고치지 않고 감싼다: edit-same-code.mjs(ⓐ), unified-keep.mjs(ⓑ), edit-width.mjs replaceWidth(ⓒ),
//   unified-font.mjs(글자 구하기), unified-spacing.mjs(ⓒ 의 새 쌍 간격), justify-detect.mjs(표시).
// 차례(측정 전 고정 — m2-report.md 0.1):
//   1. 거절 먼저(구간 글자 표시·다루지 않는 명령·해석 못 한 폰트)
//   2. ⓐ 원점 유지·원래 코드: 글자 수 같음 + 글자가 모두 그 자리의 원본 폰트에 있음 + 폭 검사 통과 → 코드만 바꿈(여러 명령도)
//   3. 글자 구하기: 원본 조각에 없는 글자가 있고 opts.fontSource 가 있으면 새 조각(이웃이 Type 3 이면 Type 3)
//   4. ⓑ 원점 유지·다른 조각: 글자 수 같음 + 바뀌는 글자마다 폭 같음 → 그 자리에서만 폰트를 바꿔 찍음
//   5. ⓒ 다시 놓기: 그 밖. 간격 = 격자 → 폰트 커닝 + 줄 잔차 → 이어받기 v2. 같은 줄 뒤 글자를 민다.
//   6. 편집 뒤 확인(ⓐⓑ: 글자열·모든 원점·상태), 실패하면 내용을 되돌리고 거절.
// 거절(EditRefused)이면 ctx.parsed 는 편집 전 내용으로 되돌아가 있다. 더한 폰트 사전 등록도 지운다(문서 안 객체는 남을 수 있음).
import { parseContent, serializeContent } from './content-stream.mjs';
import { pageFonts } from './font-info.mjs';
import { extractRuns } from './text-run.mjs';
import { EditRefused, replaceWidth, flatGlyphs, makeKern, scaleOf, VERIFY_TOL_PT } from './edit-width.mjs';
import { planSameCode, replaceSameCode, encodableChars } from './edit-same-code.mjs';
import { planKeep, applyKeep } from './unified-keep.mjs';
import { addNewFont, openFace, faceHas, checkFontFile, DEFAULT_FEATURES } from './unified-font.mjs';
import { unifiedSpacing } from './unified-spacing.mjs';
import { detectJustify } from './justify-detect.mjs';

const HARD = new Set(['span-unsupported', 'op-unsupported', 'font-unsupported', 'multi-char-glyph']);
const STATE = ['size', 'fill', 'renderMode', 'hScale', 'rise', 'clip', 'charSpacing', 'wordSpacing'];
const cps = (s) => [...s];
const frameOf = (dir) => ({ dir, along: (p) => p[0] * dir[0] + p[1] * dir[1], perp: (p) => -p[0] * dir[1] + p[1] * dir[0] });

// 원본 조각(그 글자 자리의 폰트 + 같은 원래 글꼴을 나눠 담은 폰트)에 없는 새 글자
function missingChars(runs, fonts, span, chars) {
  const names = new Set(span.map((s) => runs[s.runIndex].font));
  const norm = (f) => (f?.fontName ? `${f.subtype}|${f.fontName.replace(/^[A-Z]{6}\+/, '').replace(/-\d+$/, '')}|${f.fontMatrix?.join(',') ?? ''}` : null);
  const ids = new Set([...names].map((n) => norm(fonts.get(n))).filter(Boolean));
  const pool = [...fonts].filter(([n, f]) => f?.decode && (names.has(n) || ids.has(norm(f)))).map(([, f]) => encodableChars(f).ok);
  return [...new Set(chars)].filter((ch) => !pool.some((ok) => ok.has(ch)));
}

// ⓐⓑ 뒤 확인: 글자 수·글자열·모든 원점(허용 = 1e-3pt + 폭 한도 안에서 남은 차)·상태. 틀리면 EditRefused.
function verifyKeep(ctx, G0, span, chars, slackPt) {
  const G2 = flatGlyphs(extractRuns(parseContent(serializeContent(ctx.parsed)).ops, ctx.fonts));
  if (G2.length !== G0.length) throw new EditRefused('verify-sequence', `편집 뒤 글자 수 ${G2.length} ≠ ${G0.length}`);
  const want = new Map(span.map((s, k) => [`${s.runIndex}:${s.glyphIndex}`, chars[k]]));
  G0.forEach((g, k) => {
    const h = G2[k], exp = want.get(`${g.ri}:${g.gi}`) ?? g.text;
    if (h.text !== exp) throw new EditRefused('verify-sequence', `글자 ${k} 가 '${h.text}'(기대 '${exp}')`);
    if (Math.hypot(h.o[0] - g.o[0], h.o[1] - g.o[1]) > VERIFY_TOL_PT + slackPt) throw new EditRefused('verify-origin', `글자 ${k}('${g.text}') 원점이 움직임`);
    const bad = STATE.find((f) => (f === 'size' && want.has(`${g.ri}:${g.gi}`) ? false : String(h.run[f] ?? '') !== String(g.run[f] ?? '')));
    if (bad) throw new EditRefused('verify-state', `글자 ${k}('${g.text}') 의 ${bad} 가 달라짐`);
  });
}

function restore(ctx, bytes0) { const p = parseContent(bytes0); ctx.parsed.ops = p.ops; ctx.parsed.source = p.source; }

// ⓒ: replaceWidth 를 감싼다. 표시(정렬·넘침)는 원래 글자 배치로 잰다.
function replacePath(ctx, span, newText, opts, extraFonts, kernFn) {
  const { parsed, runs, fonts } = ctx;
  const G = flatGlyphs(runs);
  const ref = G.find((g) => g.ri === span[0].runIndex && g.gi === span[0].glyphIndex);
  const spacing = opts.spacing === 'none' ? null : unifiedSpacing(runs, { kern: opts.spacing === 'v2' ? null : kernFn });
  const rep = replaceWidth(parsed, runs, fonts, span, newText, { shift: opts.shift !== false, extraFonts, pageRuns: opts.pageRuns ?? null, annots: opts.annots ?? null, retype: !!opts.retype, spacing, extraD: opts.extraD ?? 0, ...(opts.widthOpts ?? {}) });
  const flags = [];
  if (rep.spacingUncertain) flags.push('spacing-uncertain');
  const j = detectJustify(G, frameOf(ref.run.direction), ref);
  if (Math.abs(rep.shiftPt ?? 0) > VERIFY_TOL_PT) {
    if (j.kind === 'justify') flags.push('justified-line');
    if (j.R !== null && rep.segmentEndAfter !== null && rep.segmentEndAfter > j.R + VERIFY_TOL_PT && j.kind !== 'unknown') flags.push('overflow-right');
  }
  return { path: 'replace', flags, report: rep, justify: j };
}

// ctx: { doc, page, parsed, runs, fonts }(fonts 는 새 조각을 더하면 다시 읽어 바꿔 넣는다). span: [{ runIndex, glyphIndex }].
// opts: fontSource({ bytes, ps?, features? }), forceReplace(ⓐⓑ 를 건너뜀), retype, pageRuns, annots, shift, extraD, spacing('v2'|'none').
// 반환 { path: 'keep-code' | 'keep-code-multi' | 'keep-font' | 'replace', flags, newFont, report, justify? }
export async function unifiedEdit(ctx, span, newText, opts = {}) {
  const chars = cps(newText);
  const bytes0 = serializeContent(ctx.parsed);
  const G0 = flatGlyphs(ctx.runs);
  const plan = planSameCode(ctx.parsed, ctx.runs, ctx.fonts, span, chars, { multiRun: true });
  const hard = plan.reasons.find((r) => HARD.has(r.code));
  if (hard) throw new EditRefused(hard.code, hard.detail);
  let added = null;
  try {
    if (!plan.reasons.length && !opts.forceReplace) {
      const r = replaceSameCode(ctx.parsed, ctx.runs, ctx.fonts, span, chars, { multiRun: true });
      const em = ctx.runs[span[0].runIndex].size * scaleOf(ctx.runs[span[0].runIndex]);
      verifyKeep(ctx, G0, span, chars, (r.changed.reduce((a, c) => a + Math.abs(c.dUnits), 0) / 1000) * em);
      return { path: r.path === 'same-code-multi' ? 'keep-code-multi' : 'keep-code', flags: [], newFont: null, report: r };
    }
    const spanG = span.map((s) => G0.find((g) => g.ri === s.runIndex && g.gi === s.glyphIndex));
    const lack = missingChars(ctx.runs, ctx.fonts, span, chars);
    if (lack.length) {
      if (!opts.fontSource) throw new EditRefused('glyph-missing', `원본 조각에 없는 글자(폰트 파일 없음): ${lack.join('')}`);
      added = await addNewFont(ctx.doc, ctx.page, ctx.fonts, spanG, lack, opts.fontSource);
      ctx.fonts = pageFonts(ctx.page);
    }
    const extraFonts = added ? [{ name: added.name, size: added.size }] : [];
    // 커닝에 쓰는 폰트 파일도 폭으로 확인한다. 맞지 않으면 쓰지 않는다(간격 규칙 (iii) 으로 내려감).
    const face0 = opts.fontSource ? openFace(opts.fontSource) : null;
    const fontFile = !face0 ? 'none' : checkFontFile(face0, spanG, ctx.fonts).ok ? 'ok' : 'mismatch';
    const face = fontFile === 'ok' ? face0 : null;
    const kern0 = face ? makeKern({ face, features: opts.fontSource.features ?? DEFAULT_FEATURES }) : null;
    const kernFn = kern0 ? (a, b) => (faceHas(face, a) && faceHas(face, b) ? kern0(a, b) : 0) : null;
    if (!opts.forceReplace) {
      const kp = planKeep(ctx.parsed, ctx.runs, ctx.fonts, span, chars, { extraFonts });
      if (!kp.reasons.length && kp.changes.length) {
        const r = applyKeep(ctx.parsed, ctx.runs, ctx.fonts, kp);
        verifyKeep(ctx, G0, span, chars, 0);
        const flags = r.changed.some((c) => c.why !== 'word') && !face ? ['kerning-unknown'] : [];
        return { path: 'keep-font', flags, fontFile, newFont: added && r.changed.some((c) => c.font === added.name) ? added : null, report: r };
      }
    }
    const out = replacePath(ctx, span, newText, opts, extraFonts, kernFn);
    return { ...out, fontFile, newFont: added };
  } catch (e) {
    restore(ctx, bytes0);
    if (added) { added.undo(); ctx.fonts = pageFonts(ctx.page); }
    throw e;
  }
}
