// M1 집계(폰트 쪽): M1.4 한글 음절 진행폭이 폰트 안에서 모두 같은가, M1.3 "쓸 법한" 한글 음절이 조각에 없는 비율.
import { FAMILIES } from '../exp/exp18-spacing.mjs';

const TOP = 1000, DRAWS = 10;
const pct = (a, n) => (n ? `${((100 * a) / n).toFixed(1)}%` : '-');
const pc = (a, n) => `${a}/${n} (${pct(a, n)})`;
const table = (head, lines) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...lines.map((l) => `| ${l.join(' | ')} |`)].join('\n');

// 씨앗 고정 난수(mulberry32)와 문자열 해시
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; };
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function widthTable(P) {
  const fonts = P.flatMap((d) => Object.entries(d.fonts).map(([key, f]) => ({ ...f, key, family: d.family, file: d.file }))).filter((f) => f.listed.length >= 2);
  const stat = (f) => { const c = Object.values(f.widths); const n = c.reduce((a, b) => a + b, 0); return { distinct: c.length, mode: Math.max(...c) / n, n }; };
  const lines = [...FAMILIES, '전체'].map((fam) => {
    const F = fonts.filter((f) => fam === '전체' || f.family === fam).map((f) => ({ ...f, ...stat(f) }));
    return [fam, F.length, pc(F.filter((f) => f.distinct === 1).length, F.length), F.length ? Math.min(...F.map((f) => f.mode)).toFixed(3) : '-'];
  });
  const odd = fonts.map((f) => ({ ...f, ...stat(f) })).filter((f) => f.distinct > 1)
    .map((f) => `${f.family} · ${f.file} · ${f.name}(${f.subtype}) 음절 ${f.n}개, 폭 ${f.distinct}가지, 최빈값 몫 ${f.mode.toFixed(3)}, 폭 ${Object.entries(f.widths).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w, c]) => `${w}×${c}`).join(' ')}`);
  return { text: `### P-6 한글 음절 진행폭이 폰트 안에서 모두 같은가(엔진이 받는 한글 음절 2개 이상인 폰트)\n${table(['계열', '폰트', '폭이 한 가지', '최빈값 몫 최솟값'], lines)}\n폭이 여러 가지인 폰트:\n${odd.length ? odd.map((s) => `- ${s}`).join('\n') : '- 없음'}`, data: { fonts: fonts.length, odd: odd.length } };
}

function syllableTable(P) {
  const tally = {};
  for (const d of P) {
    const corpus = {};
    for (const o of P) if (o !== d) for (const [ch, c] of Object.entries(o.freq)) corpus[ch] = (corpus[ch] ?? 0) + c;
    const top = Object.entries(corpus).sort((a, b) => b[1] - a[1]).slice(0, TOP);
    const total = top.reduce((a, [, c]) => a + c, 0);
    const cum = []; let acc = 0; for (const [, c] of top) { acc += c; cum.push(acc / total); }
    const pickW = (r) => top[Math.min(top.length - 1, cum.findIndex((v) => v >= r))][0];
    const docObs = new Set(Object.values(d.fonts).flatMap((f) => [...f.obs]));
    const t = (tally[d.family] ??= { words: 0, draws: 0, notListed: 0, notObs: 0, notDoc: 0, uDraws: 0, uNotListed: 0 });
    d.rows.forEach((r, i) => {
      if (!r.hk || !d.fonts[r.hk]) return;
      const f = d.fonts[r.hk], listed = new Set(f.listed), obs = new Set(f.obs);
      const R = rng(hash(`${d.file}|${i}`));
      t.words++;
      for (let k = 0; k < DRAWS; k++) {
        const ch = pickW(R());
        t.draws++; if (!listed.has(ch)) t.notListed++; if (!obs.has(ch)) t.notObs++; if (!docObs.has(ch)) t.notDoc++;
        const u = top[Math.floor(R() * top.length)][0];
        t.uDraws++; if (!listed.has(u)) t.uNotListed++;
      }
    });
  }
  const sum = (k) => Object.values(tally).reduce((a, t) => a + t[k], 0);
  const all = { words: sum('words'), draws: sum('draws'), notListed: sum('notListed'), notObs: sum('notObs'), notDoc: sum('notDoc'), uDraws: sum('uDraws'), uNotListed: sum('uNotListed') };
  const line = (fam, t) => [fam, t?.words ?? 0, t ? pc(t.notListed, t.draws) : '-', t ? pc(t.notObs, t.draws) : '-', t ? pc(t.notDoc, t.draws) : '-', t ? pc(t.uNotListed, t.uDraws) : '-'];
  const lines = [...FAMILIES.map((f) => line(f, tally[f])), line('전체', all)];
  return { text: `### P-7 "쓸 법한" 한글 음절(다른 문서들의 빈도 상위 ${TOP}개에서 빈도 가중, 낱말마다 ${DRAWS}개)을 그 낱말의 폰트에 넣으려 할 때 없는 비율 — 폰트 구하기가 필요한 비율의 근사\n${table(['계열', '한글 낱말', '엔진이 받는 집합(대응표+되읽기)에 없음', '관찰 집합에 없음(상한 쪽)', '문서의 어느 폰트에도 관찰 안 됨', '(보조) 상위 1000 균등 추출 — 엔진 집합에 없음'], lines)}`, data: { tally, all } };
}

export function commonSyllables(P) {
  const w = widthTable(P), s = syllableTable(P);
  return { text: `${w.text}\n\n${s.text}`, data: { widths: w.data, syllables: s.data } };
}
