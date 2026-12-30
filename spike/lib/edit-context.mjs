// Task 6 수정 1차 B: 폭이 달라지는 바꾸기에서 줄 둘레를 본다. 규칙은 측정 전에 고정(이 주석이 규칙).
// 줄 띠(band): 편집 줄 기준선에서 진행 방향에 수직으로 [−BAND_BOTTOM_EM, +BAND_TOP_EM]·em(편집 구간 첫 글자의 글자 크기).
// 편집 지점(editStart): 바뀌는 첫 글자(없으면 끼워 넣는 자리)의 진행 방향 위치. 구획 끝(segEnd): 원래 뒤 글자의 끝(없으면 바뀐 범위 끝).
//  B1 기준선이 다른 글자: 같은 진행 방향, 기준선 거리가 LINE_TOL_PT 를 넘고 BAND_GLYPH_EM·em 이하인 글자 중
//     편집 지점 오른쪽·다음 구획 시작 앞에 있는 글자는 줄의 뒤 글자로 보고 함께 민다(bandFollowers).
//     그런 글자가 바뀌는 글자 위(편집 지점과 첫 뒤 글자 사이)에 있거나 위치를 믿을 수 없으면 거절(off-baseline).
//  B2 장식: 쪽 내용 스트림(맨 위 단계, 폼 XObject 안은 보지 않음)에서 칠하는 경로(S s f F f* B B* b b*)의 상자가
//     줄 띠와 세로로 겹치고, 높이 ≤ DECOR_MAX_EM·em 이고, 진행 방향으로 [editStart, segEnd + max(d,0)] 와 겹치면 거절(decoration).
//     주석(Popup 제외)의 Rect 가 같은 조건(높이 제한 없음)이면 거절(annotation). 편집 지점 왼쪽에만 있는 장식·주석은 거절하지 않는다.
//  B3 정렬 추정: 같은 쪽·같은 진행 방향의 줄들(줄 = 기준선 거리 ≤ LINE_TOL_PT 의 글자 묶음을 구획으로 자른 것) 사이에서
//     (1) 편집 줄의 빈칸 뒤 간격 중앙값이 JUSTIFY_EM·em 를 넘으면 'justify'
//     (2) 시작이 같은 다른 줄(ALIGN_TOL_PT 안)과 끝이 같은 다른 줄이 모두 있으면 'justify'
//     (3) 시작만 같은 줄이 있으면 'left', (4) 끝만 같으면 'right', (5) 가운데만 같으면 'center', 아니면 'unknown'.
//     엔진은 'left' 가 아닌 줄에 표시(alignment-uncertain)만 낸다(밀기는 그대로).
export const BAND_TOP_EM = 1.0, BAND_BOTTOM_EM = 0.35, BAND_GLYPH_EM = 0.6, DECOR_MAX_EM = 1.5;
export const ALIGN_TOL_PT = 0.5, JUSTIFY_EM = 0.03;
const LINE_TOL_PT = 0.5, SEG_GAP_EM = 1.0;
const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*']);
const isBlank = (t) => /^[\s\u0000-\u001f]*$/.test(t);

class ContextRefused extends Error { constructor(code, detail) { super(`편집 거절(${code}): ${detail}`); this.code = code; this.detail = detail; } }
const refuse = (code, detail) => { throw new ContextRefused(code, detail); };

const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

// 맨 위 단계 내용의 칠한 경로 상자(사용자 좌표의 점 목록).
export function paintedPaths(ops) {
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  let pts = [];
  let rect = false;
  const out = [];
  for (const o of ops) {
    const n = o.operands.map((x) => x.v);
    switch (o.op) {
      case 'q': stack.push(ctm); break;
      case 'Q': ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0]; break;
      case 'cm': ctm = mul(n, ctm); break;
      case 'm': case 'l': pts.push(apply(ctm, n[0], n[1])); break;
      case 'c': pts.push(apply(ctm, n[0], n[1]), apply(ctm, n[2], n[3]), apply(ctm, n[4], n[5])); break;
      case 'v': case 'y': pts.push(apply(ctm, n[0], n[1]), apply(ctm, n[2], n[3])); break;
      case 're': { const [x, y, w, h] = n; pts.push(apply(ctm, x, y), apply(ctm, x + w, y), apply(ctm, x, y + h), apply(ctm, x + w, y + h)); rect = true; break; }
      case 'n': pts = []; rect = false; break;
      default:
        if (PAINT.has(o.op)) { if (pts.length) out.push({ op: o.op, pts, isRect: rect }); pts = []; rect = false; }
    }
  }
  return out;
}

// 쪽 주석의 Rect(사용자 좌표 네 꼭짓점), Popup 제외.
export function pageAnnotRects(page) {
  const arr = page.node.Annots?.();
  if (!arr) return [];
  const out = [];
  for (let i = 0; i < arr.size(); i++) {
    const a = arr.lookup(i);
    const sub = a?.get?.(a.context.obj('Subtype'))?.toString?.() ?? a?.lookup?.(a.context.obj('Subtype'))?.toString?.();
    if (sub === '/Popup') continue;
    const r = a?.lookup?.(a.context.obj('Rect'));
    if (!r?.asRectangle) continue;
    const { x, y, width, height } = r.asRectangle();
    out.push({ subtype: sub, pts: [[x, y], [x + width, y], [x, y + height], [x + width, y + height]] });
  }
  return out;
}

const range = (pts, f) => { const v = pts.map(f); return [Math.min(...v), Math.max(...v)]; };
const overlaps = (a, b) => a[0] <= b[1] && b[0] <= a[1];

// ---------- 수정 2차 3: 줄 둘레 규칙 v2 (측정 전 고정) ----------
// B1′ 첨자(함께 밀 글자) — 아래를 모두 만족하는 글자만:
//   (a) 같은 진행 방향, 기준선 거리 LINE_TOL_PT 초과 BAND_GLYPH_EM·em 이하,
//   (b) 줄 글자보다 작음(글자 크기 ≤ SUP_SIZE_RATIO × 줄 em) 또는 Ts ≠ 0,
//   (c) 가로로 이어짐: 줄 글자 중 하나와 진행 방향 틈이 SUP_GAP_EM·em 이하(앞이든 뒤든),
//   (d) 편집 지점 오른쪽이고 원래 구획 끝 + SUP_GAP_EM·em 이내(같은 칸).
//   (a)(c)(d) 를 만족하는데 (b) 를 못 하거나, 그 글자의 기준선에 이어진 글자 무리(같은 기준선 ±LINE_TOL_PT, 틈 < 1em)가
//   SUP_RUN_MAX 개를 넘으면(다른 줄일 수 있음) 판단이 갈리므로 거절(line-ambiguous).
//   (a)(d) 만 맞고 (c) 가 아니면 다른 줄로 보고 두되, 아래 overflow 확인 대상이 된다.
// overflow: 민 뒤 구획 끝(+OVERFLOW_MARGIN_EM)이 (i) 줄 띠와 세로로 겹치는 세로 괘선(칠한 경로 상자 폭 ≤ VRULE_MAX_W_PT, 높이 ≥ 0.6em)이나
//   사각형 경로(re)의 세로 변, (ii) 줄 띠 안의 다른 글자(줄 글자·함께 미는 글자 제외)를 원래 구획 끝 뒤에서 처음으로 넘어서면 거절.
// 장식 v2(decoration): 칠한 경로의 상자가 (1) 진행 방향으로 원래 구획 [시작 − DECOR_EDGE_EM, 끝 + DECOR_EDGE_EM] 안에 들어 있고(쪽·칸 전체 폭 괘선 제외),
//   (2) 모양이 밑줄(높이 ≤ THIN_EM·em, 기준선 아래 0~0.35em 또는 기준선 위 0~0.05em)·취소선(높이 ≤ THIN_EM·em, 기준선 위 0.15~0.5em)·
//   형광(높이 0.6~1.6em, 기준선을 품음) 중 하나이며, (3) 편집 범위 [editStart, segEnd + max(d,0)] 와 진행 방향으로 겹칠 때만 거절.
//   상자가 4점 닫힌 사각형(re) 이면서 높이가 1.6em 을 넘으면 테두리로 보고 제외.
// 주석 v2(annotation): Rect 가 줄 띠와 세로로 min(띠 높이, Rect 높이)의 ANNOT_OVERLAP 이상 겹치고 진행 방향으로 편집 범위와 겹칠 때만.
export const SUP_SIZE_RATIO = 0.85, SUP_GAP_EM = 0.3, SUP_RUN_MAX = 3, OVERFLOW_MARGIN_EM = 0.1, VRULE_MAX_W_PT = 2;
export const DECOR_EDGE_EM = 0.25, THIN_EM = 0.15, ANNOT_OVERLAP = 0.5;
const emOfG = (g) => g.run.size * Math.hypot(g.run.textMatrix[0] * g.run.ctm[0] + g.run.textMatrix[1] * g.run.ctm[2], g.run.textMatrix[0] * g.run.ctm[1] + g.run.textMatrix[1] * g.run.ctm[3]);
const sameDir = (g, fr) => Math.abs(g.run.direction[0] * fr.dir[0] + g.run.direction[1] * fr.dir[1] - 1) < 1e-3;

// 편집 줄 둘레 확인. ctx = { G, fr, base, em, line, spanFirst, editStart, firstFollower, segEnd, nextSegStart, d }
// ctx.newEnd: 새 글자들의 끝(진행 방향). 반환 { bandFollowers, alignment, alignmentUncertain }. 거절하면 throw(code).
export function lineContext(ctx, { ops = null, annots = null, band = true, decorations = true } = {}) {
  const { G, fr, base, em, line, editStart, firstFollower, segEnd, nextSegStart, d } = ctx;
  const newEnd0 = ctx.newEnd ?? null; // 새 글자 끝(편집 지점 뒤 괘선을 새 글자가 넘는지)
  const out = { bandFollowers: [], alignment: null, alignmentUncertain: false };
  const lineK = new Set(line.map((g) => g.k));
  // 원래 구획 시작
  let i0 = line.indexOf(ctx.spanFirst ?? line[0]);
  while (i0 > 0 && Math.abs(fr.along(line[i0].o) - (fr.along(line[i0 - 1].o) + line[i0 - 1].adv)) < SEG_GAP_EM * em) i0--;
  const segStart = fr.along(line[Math.max(0, i0)].o);
  const lineNb = line.filter((g) => !isBlank(g.text));
  const others = []; // 줄 띠 안, 줄 밖 글자
  for (const g of G) {
    if (lineK.has(g.k) || !sameDir(g, fr) || isBlank(g.text)) continue;
    const off = fr.perp(g.o) - base;
    if (off < -BAND_BOTTOM_EM * em || off > BAND_TOP_EM * em) continue;
    others.push(g);
  }
  if (band) {
    const along0 = editStart - 1e-3, alongEnd = Math.min(nextSegStart ?? Infinity, segEnd + SUP_GAP_EM * em);
    for (const g of others) {
      const off = Math.abs(fr.perp(g.o) - base);
      if (off <= LINE_TOL_PT || off > BAND_GLYPH_EM * em) continue;
      const a = fr.along(g.o);
      if (a < along0 || a >= alongEnd) continue;
      const touches = lineNb.some((h) => { const ha = fr.along(h.o); return Math.abs(a - (ha + h.adv)) <= SUP_GAP_EM * em || Math.abs(ha - (a + g.adv)) <= SUP_GAP_EM * em; });
      if (!touches) continue; // 다른 줄로 봄(아래 overflow 대상)
      const small = emOfG(g) <= SUP_SIZE_RATIO * em || (g.run.rise ?? 0) !== 0;
      const runN = G.filter((h) => sameDir(h, fr) && !isBlank(h.text) && Math.abs(fr.perp(h.o) - fr.perp(g.o)) <= LINE_TOL_PT && Math.abs(fr.along(h.o) - a) < 6 * em).length;
      if (!small || runN > SUP_RUN_MAX) refuse('line-ambiguous', `기준선이 다른 글자 '${g.text}'(${a.toFixed(2)}) 가 첨자인지 다른 줄인지 가를 수 없음(작음 ${small}, 같은 기준선 글자 ${runN})`);
      if (g.bad) refuse('off-baseline', `기준선이 다른 글자 '${g.text}' 의 위치를 믿을 수 없음(${g.bad})`);
      if (firstFollower === null || a < firstFollower - 1e-3) refuse('off-baseline', `기준선이 다른 글자 '${g.text}'(${a.toFixed(2)}) 가 바뀌는 글자 위에 있음`);
      out.bandFollowers.push(g);
    }
  }
  const bandPerp = [base - BAND_BOTTOM_EM * em, base + BAND_TOP_EM * em];
  const paths = ops ? paintedPaths(ops) : [];
  // overflow
  if (d > 0) {
    const bk = new Set(out.bandFollowers.map((g) => g.k));
    const newEnd = segEnd + d + OVERFLOW_MARGIN_EM * em;
    const hitX = (x) => x > segEnd + 1e-3 && x <= newEnd;
    for (const p of paths) {
      const pp = range(p.pts, fr.perp), aa = range(p.pts, fr.along);
      if (!overlaps(pp, bandPerp) || pp[1] - pp[0] < 0.6 * em) continue;
      if (aa[1] - aa[0] <= VRULE_MAX_W_PT && hitX(aa[0])) refuse('overflow', `민 구획이 세로 괘선(${aa[0].toFixed(2)})을 넘음`);
      if (p.isRect && (hitX(aa[0]) || hitX(aa[1]))) refuse('overflow', `민 구획이 사각형 테두리(${(hitX(aa[0]) ? aa[0] : aa[1]).toFixed(2)})를 넘음`);
    }
    const o = others.find((g) => !bk.has(g.k) && hitX(fr.along(g.o)));
    if (o) refuse('overflow', `민 구획이 줄 띠 안의 다른 글자 '${o.text}'(${fr.along(o.o).toFixed(2)})를 덮음`);
    if (nextSegStart != null && newEnd > nextSegStart) refuse('overflow', `민 구획 끝(${newEnd.toFixed(2)})이 다음 구획 시작(${nextSegStart.toFixed(2)})을 넘음`);
  }
  // 구획 안 세로 괘선(표 칸이 1em 미만 틈으로 붙어 한 구획이 된 경우): 편집 지점 뒤 괘선을 움직이는 글자가 넘어가면 거절(넓히기·좁히기 모두)
  for (const p of paths) {
    const pp = range(p.pts, fr.perp), aa = range(p.pts, fr.along);
    if (!overlaps(pp, bandPerp) || pp[1] - pp[0] < 0.6 * em || aa[1] - aa[0] > VRULE_MAX_W_PT) continue;
    const x = aa[0];
    if (x <= editStart || x >= segEnd) continue;
    const cross = (newEnd0 != null && newEnd0 > x + 0.01) || line.some((g) => { const a = fr.along(g.o); if (a < editStart - 1e-3 || isBlank(g.text)) return false; return a < x ? a + g.adv + d > x + 0.01 : a + d < x - 0.01; });
    if (cross) refuse('overflow', `움직이는 글자가 구획 안 세로 괘선(${x.toFixed(2)})을 넘음`);
  }
  if (decorations) {
    const alongR = [editStart, segEnd + Math.max(d, 0)];
    const isDecor = (p) => {
      const pp = range(p.pts, fr.perp), aa = range(p.pts, fr.along);
      if (aa[0] < segStart - DECOR_EDGE_EM * em || aa[1] > segEnd + DECOR_EDGE_EM * em) return false;
      if (!overlaps(aa, alongR)) return false;
      const h = pp[1] - pp[0], lo = pp[0] - base, hi = pp[1] - base;
      if (p.isRect && h > 1.6 * em) return false;
      if (aa[1] - aa[0] < 0.5 * em) return false; // 세로 괘선·점 등(장식은 가로로 반 em 이상) — 표 칸 fixture 첫 측정 뒤 추가
      const filled = p.op !== 'S' && p.op !== 's';
      const thin = h <= THIN_EM * em;
      const under = thin && lo >= -0.35 * em && hi <= 0.05 * em;
      const strike = thin && lo >= 0.15 * em && hi <= 0.5 * em;
      const hl = filled && h >= 0.6 * em && h <= 1.6 * em && lo <= 0 && hi >= 0;
      return under || strike || hl;
    };
    const p = paths.find(isDecor);
    if (p) refuse('decoration', `밑줄·취소선·형광으로 보이는 경로(${p.op})가 편집 범위와 겹침`);
    if (annots) {
      const a = annots.find((x) => {
        const pp = range(x.pts, fr.perp), aa = range(x.pts, fr.along);
        const ov = Math.min(pp[1], bandPerp[1]) - Math.max(pp[0], bandPerp[0]);
        return ov >= ANNOT_OVERLAP * Math.min(pp[1] - pp[0], bandPerp[1] - bandPerp[0]) && overlaps(aa, alongR);
      });
      if (a) refuse('annotation', `줄 띠와 겹치는 주석(${a.subtype})이 편집 범위와 겹침`);
    }
  }
  out.alignment = inferAlignment(G, fr, line, em);
  out.alignmentUncertain = out.alignment !== 'left';
  return out;
}

// 쪽의 줄(구획 단위) 목록: { start, end, glyphs }
export function pageSegments(G, fr) {
  const H = G.filter((g) => Math.abs(g.run.direction[0] * fr.dir[0] + g.run.direction[1] * fr.dir[1] - 1) < 1e-3);
  const rows = [];
  for (const g of [...H].sort((a, b) => fr.perp(b.o) - fr.perp(a.o))) {
    const r = rows.find((x) => Math.abs(x.p - fr.perp(g.o)) <= LINE_TOL_PT);
    if (r) r.g.push(g); else rows.push({ p: fr.perp(g.o), g: [g] });
  }
  const segs = [];
  for (const r of rows) {
    const L = r.g.sort((a, b) => fr.along(a.o) - fr.along(b.o));
    let cur = [];
    L.forEach((g, i) => {
      if (i > 0) { const p = L[i - 1]; const em = p.run.size * Math.hypot(p.run.textMatrix[0] * p.run.ctm[0] + p.run.textMatrix[1] * p.run.ctm[2], p.run.textMatrix[0] * p.run.ctm[1] + p.run.textMatrix[1] * p.run.ctm[3]); if (Math.abs(fr.along(g.o) - (fr.along(p.o) + p.adv)) >= SEG_GAP_EM * em) { segs.push(cur); cur = []; } }
      cur.push(g);
    });
    segs.push(cur);
  }
  return segs.map((s) => s.filter((g) => !isBlank(g.text))).filter((s) => s.length).map((s) => ({ start: fr.along(s[0].o), end: Math.max(...s.map((g) => fr.along(g.o) + g.adv)), glyphs: s }));
}

export function inferAlignment(G, fr, line, em) {
  const segs = pageSegments(G, fr);
  const ks = new Set(line.map((g) => g.k));
  const me = segs.find((s) => s.glyphs.some((g) => ks.has(g.k)));
  if (!me) return 'unknown';
  // (1) 빈칸 뒤 간격
  const gaps = [];
  for (let i = 0; i + 1 < line.length; i++) if (isBlank(line[i].text) && !isBlank(line[i + 1].text)) gaps.push(fr.along(line[i + 1].o) - (fr.along(line[i].o) + line[i].adv));
  if (gaps.length) { const s = [...gaps].sort((a, b) => a - b); if (s[s.length >> 1] > JUSTIFY_EM * em) return 'justify'; }
  const others = segs.filter((s) => s !== me);
  const sameStart = others.some((s) => Math.abs(s.start - me.start) <= ALIGN_TOL_PT);
  const sameEnd = others.some((s) => Math.abs(s.end - me.end) <= ALIGN_TOL_PT);
  const sameMid = others.some((s) => Math.abs((s.start + s.end) / 2 - (me.start + me.end) / 2) <= ALIGN_TOL_PT);
  if (sameStart && sameEnd) return 'justify';
  if (sameStart) return 'left';
  if (sameEnd) return 'right';
  if (sameMid) return 'center';
  return 'unknown';
}
