// 글자 윤곽 읽기와 윤곽 사이 거리 재기. exp5b 와 exp6 이 함께 쓴다.
// 경로 형식: [['M',x,y],['L',x,y],['C',x1,y1,x2,y2,x,y],['Q',x1,y1,x,y],['Z']]
import { PDFName, PDFDict, PDFArray, PDFStream } from '@cantoo/pdf-lib';
import { decodeStream } from './pdf-io.mjs';
import { parseContent } from './content-stream.mjs';

// fontkit 글리프의 경로 → 위 형식(글리프 단위 그대로, y 위쪽).
export function fontkitPath(glyph) {
  return glyph.path.commands.map((c) => {
    if (c.command === 'moveTo') return ['M', ...c.args];
    if (c.command === 'lineTo') return ['L', ...c.args];
    if (c.command === 'bezierCurveTo') return ['C', ...c.args];
    if (c.command === 'quadraticCurveTo') return ['Q', ...c.args];
    return ['Z'];
  });
}

// 경로를 옮기고 키운다: x' = ox + x*kx, y' = oy - y*ky (y 가 뒤집힌다 — SVG 처럼 y 가 아래로 자라는 좌표계로 간다).
export function placePath(path, ox, oy, kx, ky) {
  const P = (x, y) => [ox + x * kx, oy - y * ky];
  return path.map((s) => {
    if (s[0] === 'M' || s[0] === 'L') return [s[0], ...P(s[1], s[2])];
    if (s[0] === 'C') return ['C', ...P(s[1], s[2]), ...P(s[3], s[4]), ...P(s[5], s[6])];
    if (s[0] === 'Q') return ['Q', ...P(s[1], s[2]), ...P(s[3], s[4])];
    return ['Z'];
  });
}

// Type 3 폰트 사전(ref)에서 글자 코드의 글자 이름: Encoding/Differences 는 [시작코드 /이름 /이름 … 시작코드 /이름 …] 형식이다.
export function type3GlyphName(doc, fontRef, code) {
  const dict = doc.context.lookup(fontRef, PDFDict);
  const diffs = dict.lookup(PDFName.of('Encoding'), PDFDict).lookup(PDFName.of('Differences'), PDFArray);
  let name = null;
  for (let i = 0, cur = 0; i < diffs.size(); i++) {
    const it = diffs.lookup(i);
    if (it instanceof PDFName) { if (cur === code) name = it.decodeText(); cur++; } else cur = it.asNumber();
  }
  if (name === null) throw new Error(`Differences 에 코드 ${code} 없음`);
  return name;
}

// Type 3 의 CharProcs 에서 글자 코드의 경로를 읽는다(글리프 공간 단위 그대로, y 위쪽).
// 경로를 그리는 명령(m l c h)과 채우기·상태 명령만 허용하고, 그 밖의 명령이 나오면 던진다.
export function type3Path(doc, fontRef, code) {
  const name = type3GlyphName(doc, fontRef, code);
  const dict = doc.context.lookup(fontRef, PDFDict);
  const proc = dict.lookup(PDFName.of('CharProcs'), PDFDict).lookup(PDFName.of(name), PDFStream);
  const ops = parseContent(new Uint8Array(decodeStream(proc))).ops.filter((o) => !o.removed);
  const path = [];
  const v = (o) => o.operands.map((a) => a.v);
  for (const o of ops) {
    if (o.op === 'm') path.push(['M', ...v(o)]);
    else if (o.op === 'l') path.push(['L', ...v(o)]);
    else if (o.op === 'c') path.push(['C', ...v(o)]);
    else if (o.op === 'h') path.push(['Z']);
    else if (!['d0', 'd1', 'f', 'f*', 'q', 'Q', 'n'].includes(o.op)) throw new Error(`CharProc 의 다루지 않는 명령 ${o.op}`);
  }
  return { name, path, nOps: ops.length };
}

// 경로 명령을 점들로 표본화. step: 직선 위 점 간격, curveSteps: 곡선 한 마디당 점 수.
// curveSteps 가 null 이면 곡선도 조절점 다각형 길이 / step 개로 적응한다(큰 좌표계에서 쓴다).
export function samplePath(path, step = 0.01, curveSteps = 400) {
  const pts = [];
  let cx = 0, cy = 0, sx = 0, sy = 0;
  const line = (x, y) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x - cx, y - cy) / step));
    for (let k = 1; k <= n; k++) pts.push([cx + ((x - cx) * k) / n, cy + ((y - cy) * k) / n]);
    cx = x; cy = y;
  };
  for (const s of path) {
    if (s[0] === 'M') { cx = sx = s[1]; cy = sy = s[2]; pts.push([cx, cy]); }
    else if (s[0] === 'L') line(s[1], s[2]);
    else if (s[0] === 'Z') line(sx, sy);
    else if (s[0] === 'C' || s[0] === 'Q') {
      const cubic = s[0] === 'C';
      const [x0, y0] = [cx, cy];
      const [x1, y1] = [s[1], s[2]];
      const [x2, y2] = cubic ? [s[3], s[4]] : [s[1], s[2]];
      const [x3, y3] = cubic ? [s[5], s[6]] : [s[3], s[4]];
      const q = cubic ? null : { x1: x0 + (2 / 3) * (x1 - x0), y1: y0 + (2 / 3) * (y1 - y0), x2: x3 + (2 / 3) * (x1 - x3), y2: y3 + (2 / 3) * (y1 - y3) };
      const [a1, b1, a2, b2] = cubic ? [x1, y1, x2, y2] : [q.x1, q.y1, q.x2, q.y2];
      const n = curveSteps ?? Math.max(4, Math.ceil((Math.hypot(a1 - x0, b1 - y0) + Math.hypot(a2 - a1, b2 - b1) + Math.hypot(x3 - a2, y3 - b2)) / step));
      for (let k = 1; k <= n; k++) {
        const t = k / n, u = 1 - t;
        pts.push([u * u * u * x0 + 3 * u * u * t * a1 + 3 * u * t * t * a2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * b1 + 3 * u * t * t * b2 + t * t * t * y3]);
      }
      cx = x3; cy = y3;
    }
  }
  return pts;
}

// 두 점 집합의 가장 가까운 거리: 최대(하우스도르프 방향 거리), 평균. 점이 많아 격자(칸 크기 cell)로 가속한다.
// stopAbove: 어떤 점의 최근접 거리가 이 값을 넘으면 거기서 멈추고 { max: stopAbove 보다 큰 값 이상, exceeded: true } 를 돌려준다
// (이 값을 넘는 정확한 거리가 필요 없을 때 먼 윤곽끼리의 탐색 비용을 줄인다). 넘지 않으면 exceeded 는 false 이고 값은 정확하다.
export function nearestDistances(a, b, cell = 0.05, stopAbove = Infinity) {
  // 빈 점 집합은 "완전 일치"가 아니라 비교할 수 없는 것이므로 무한대를 돌려준다.
  if (a.length === 0 || b.length === 0) return { max: Infinity, mean: Infinity, exceeded: true };
  const grid = new Map();
  const key = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  for (const p of b) { const k = key(p[0], p[1]); (grid.get(k) ?? grid.set(k, []).get(k)).push(p); }
  const maxRing = Number.isFinite(stopAbove) ? Math.ceil(stopAbove / cell) + 1 : 400;
  let max = 0, sum = 0;
  for (const [x, y] of a) {
    let best = Infinity;
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
    for (let r = 0; r < maxRing; r++) {
      for (let i = gx - r; i <= gx + r; i++) for (let j = gy - r; j <= gy + r; j++) {
        if (Math.max(Math.abs(i - gx), Math.abs(j - gy)) !== r) continue; // r 번째 고리만
        for (const p of grid.get(`${i},${j}`) ?? []) best = Math.min(best, Math.hypot(p[0] - x, p[1] - y));
      }
      if (best <= r * cell) break; // 고리 r 까지는 점에서 적어도 r*cell 떨어진 곳까지 덮는다
    }
    if (best > stopAbove) return { max: best, mean: NaN, exceeded: true };
    max = Math.max(max, best);
    sum += best;
  }
  return { max, mean: sum / a.length, exceeded: false };
}

// 두 윤곽 사이 거리(양방향 중 큰 값). 좌표는 em 한 칸이 emPt 인 단위. 기본 표본·칸 크기는 exp5b 가 쓰던 값이다.
// stopAbove(좌표 단위)를 주면 그 거리를 넘는 순간 멈추고 exceeded: true 를 돌려준다(평균은 NaN).
export function compareOutlines(pa, pb, emPt, { step = 0.01, cell = 0.05, curveSteps = 400, stopAbove = Infinity } = {}) {
  const a = samplePath(pa, step, curveSteps), b = samplePath(pb, step, curveSteps);
  const ab = nearestDistances(a, b, cell, stopAbove);
  const ba = ab.exceeded ? ab : nearestDistances(b, a, cell, stopAbove);
  const exceeded = ab.exceeded || ba.exceeded;
  const maxPt = Math.max(ab.max, ba.max);
  const meanPt = (ab.mean + ba.mean) / 2;
  return { maxPt, maxPermille: (maxPt / emPt) * 1000, meanPt, meanPermille: ((meanPt) / emPt) * 1000, exceeded };
}
