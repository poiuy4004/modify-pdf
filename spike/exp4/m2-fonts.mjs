// M2: PDF 폰트 이름(BaseFont 의 PostScript 이름)으로 폰트 파일을 찾는다. 찾는 곳(읽기만):
//   저장소 public/fonts, 앞선 실험이 받아 둔 spike/out/fonts-ext(새로 받지 않는다), 이 PC 의 글꼴(fc-list).
// 같은 이름이 여러 곳에 있으면 저장소 → fonts-ext → 시스템 순. 파일이 그 글꼴인지는 엔진의 폭 확인(unified-font.mjs)이 따로 본다.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import * as fontkit from '@cantoo/fontkit';
import { ROOT, OUT_DIR } from '../lib/targets.mjs';

const walk = (dir) => (existsSync(dir) ? readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; }) : []);
const isFont = (p) => /\.(otf|ttf|ttc)$/i.test(p);

function namesIn(file) {
  try { const f = fontkit.create(readFileSync(file)); return (f.fonts ?? [f]).map((x) => x.postscriptName).filter(Boolean); } catch { return []; }
}

let index = null;
export function fontIndex() {
  if (index) return index;
  index = new Map();
  const add = (ps, file, where) => { if (ps && !index.has(ps)) index.set(ps, { file, ps, where }); };
  for (const f of walk(join(ROOT, 'public/fonts')).filter(isFont)) for (const ps of namesIn(f)) add(ps, f, 'repo');
  for (const f of walk(join(OUT_DIR, 'fonts-ext')).filter(isFont)) for (const ps of namesIn(f)) add(ps, f, 'fonts-ext');
  let fc = '';
  try { fc = execFileSync('fc-list', ['--format', '%{file}\t%{postscriptname}\n'], { encoding: 'utf8', maxBuffer: 64 << 20 }); } catch { /* fc-list 없음 */ }
  for (const line of fc.split('\n')) { const [file, ps] = line.split('\t'); if (file && ps && isFont(file)) add(ps, file, 'system'); }
  return index;
}

export const psNameOf = (fontInfo) => (fontInfo?.fontName ?? fontInfo?.baseFont ?? '').replace(/^\//, '').replace(/^[A-Z]{6}\+/, '');

// 폰트 정보(font-info.mjs) → { bytes, ps, where } 또는 null. Type 3 은 이름으로 찾지 않는다.
const bytesCache = new Map();
export function fontSourceFor(fontInfo) {
  if (!fontInfo || fontInfo.subtype === 'Type3') return null;
  const hit = fontIndex().get(psNameOf(fontInfo));
  if (!hit) return null;
  if (!bytesCache.has(hit.file)) bytesCache.set(hit.file, readFileSync(hit.file));
  return { bytes: bytesCache.get(hit.file), ps: hit.ps, where: hit.where };
}
