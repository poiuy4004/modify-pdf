// 항목 4: PDF 안의 폰트 조각과 후보 폰트 파일이 같은 폰트인지 글자 폭·윤곽으로 판정한다.
// 비교 자료: 폭은 모든 폰트 종류에서 FontInfo.widthOf(code), 윤곽은 폰트 프로그램을 fontkit 이 열 수 있으면 그것,
// Type 3 이면 CharProcs 경로(FontMatrix 로 em 환산). 열 수 없는 종류는 윤곽 방법을 "불가"로 기록한다.
// 조사용 스위치 없음: 기본 설정 한 가지로만 돈다. 사용: node spike/exp/exp6-font-identity.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import * as fontkit from '@cantoo/fontkit';
import { PDFName, PDFDict, PDFArray } from '@cantoo/pdf-lib';
import { FIXTURES, FIXTURE_DIR, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf } from '../lib/pdf-io.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { fontkitPath, placePath, type3Path, compareOutlines, samplePath } from '../lib/outline.mjs';
import { EXP6_RULE, EXP6_WRONG } from '../lib/font-match.mjs';

const dir = join(OUT_DIR, 'exp6');
mkdirSync(dir, { recursive: true });

// ---------- 고정한 기준(결과를 보기 전에 정했고 바꾸지 않는다) ----------
// 값과 뜻(1A-2 Task 3 에서 exp12 와 함께 쓰려고 lib/font-match.mjs 로 옮김, 값은 그대로):
//   WIDTH_TOL 폭 허용 1/1000 em, OUTLINE_TOL 윤곽 허용 2‰ em, MIN_CHARS 5, SAME_MIN 0.99, DIFF_MAX 0.5,
//   OUTLINE_STEP 표본 간격 0.5‰, OUTLINE_CELL 탐색 칸 5‰, MIN_COVERAGE 0.8, MAX_UNREADABLE 0.2,
//   BBOX_MARGIN 대체 글자 조사의 상자 차이 2.5‰, DIST_CAP ">50" 으로만 기록하는 거리 50‰.
const { WIDTH_TOL, OUTLINE_TOL, MIN_CHARS, SAME_MIN, DIFF_MAX, OUTLINE_STEP, OUTLINE_CELL, MIN_COVERAGE, MAX_UNREADABLE, BBOX_MARGIN, DIST_CAP } = EXP6_RULE;

// ---------- 후보 폰트 ----------
// 맞는 후보는 fixture 자신의 ps. 틀린 후보(EXP6_WRONG): 같은 집안의 다른 굵기 / 같은 계열의 다른 글꼴 / 전혀 다른 글꼴.
const W = (ps, kind) => ({ ps, kind });
const WRONG = EXP6_WRONG;

// PostScript 이름으로 폰트 파일을 찾는다(fc-list 의 postscriptname 속성). 없으면 null.
const fileCache = new Map();
function findByPostscript(ps) {
  if (!fileCache.has(ps)) {
    const out = execFileSync('fc-list', [`:postscriptname=${ps}`, 'file'], { encoding: 'utf8' });
    const file = out.split('\n').filter(Boolean).map((l) => l.replace(/:\s*$/, '').trim())[0] ?? null;
    fileCache.set(ps, file);
  }
  return fileCache.get(ps);
}
const faceCache = new Map();
function openFace(ps) {
  if (faceCache.has(ps)) return faceCache.get(ps);
  const file = findByPostscript(ps);
  let face = null;
  if (file) {
    const f = fontkit.create(readFileSync(file));
    face = f.fonts ? f.fonts.find((x) => x.postscriptName === ps) ?? null : f.postscriptName === ps ? f : null;
  }
  const entry = { ps, file, face };
  faceCache.set(ps, entry);
  return entry;
}

// ---------- PDF 쪽 자료: 글자(문자)마다 폭과 윤곽(em ‰, 같은 좌표계) ----------
// 윤곽 좌표계: 글자 원점 기준, em 한 칸 = 1000, y 가 뒤집힌(아래로 자라는) 방향. 후보 쪽도 같은 변환을 쓴다.
const pathPermille = (path, kx, ky) => placePath(path, 0, 0, kx * 1000, ky * 1000);

function cidToGidIsIdentity(doc, info) {
  const desc = doc.context.lookup(info.ref, PDFDict).lookup(PDFName.of('DescendantFonts'), PDFArray).lookup(0, PDFDict);
  const raw = desc.get(PDFName.of('CIDToGIDMap'));
  const m = raw === undefined ? undefined : doc.context.lookup(raw);
  return m === undefined || (m instanceof PDFName && m.decodeText() === 'Identity');
}

// 쪽의 모든 폰트 사전에서 (문자 → {폭, 윤곽}) 를 모은다. 같은 문자는 처음 나온 것만 쓴다.
// 주의(동작): 한 쪽에 읽을 수 없는 폰트 사전이 하나라도 있으면(outlineReason 이 채워짐) 다른 사전이 읽혀도
// 그 fixture 의 윤곽 방법 전체를 "불가"로 본다. 일부 글자만으로 윤곽 점수를 내지 않기 위해서다.
function pdfSide(doc, fonts) {
  const entries = new Map();
  const unreadable = [];
  const kinds = new Set();
  let outlineReason = null; // 윤곽 방법이 불가한 이유(하나라도 있으면 기록)
  for (const info of fonts) {
    let program = null; // fontkit 으로 연 폰트 프로그램
    let how;
    if (info.subtype === 'Type3') {
      how = 'Type3 CharProcs';
      if (!info.fontMatrix) outlineReason = 'Type 3 에 FontMatrix 가 없음';
    } else {
      const bytes = info.fontProgram();
      if (!bytes) { how = '폰트 프로그램 없음'; outlineReason = '폰트 프로그램이 PDF 안에 없음'; } else {
        try {
          program = fontkit.create(Buffer.from(bytes));
          how = `${info.subtype}/${info.fontFileKey} fontkit`;
        } catch (e) {
          how = `${info.subtype}/${info.fontFileKey} fontkit 못 엶`;
          outlineReason = `${info.subtype}/${info.fontFileKey} 폰트 프로그램을 fontkit 이 열지 못함(${e.message})`;
        }
        if (program && info.twoByte && !cidToGidIsIdentity(doc, info)) { program = null; how = 'CIDToGIDMap 이 Identity 가 아님'; outlineReason = how; }
      }
    }
    kinds.add(how);
    for (const [code, str] of info.toUnicode ?? []) {
      if ([...str].length !== 1 || !str.trim() || entries.has(str)) continue;
      let path = null;
      let empty = false; // 글자는 읽었지만 윤곽(획)이 없음(공백류)
      try {
        if (info.subtype === 'Type3' && info.fontMatrix) {
          const g = type3Path(doc, info.ref, code);
          if (g.path.length) path = pathPermille(g.path, info.fontMatrix[0], info.fontMatrix[3]); else empty = true;
        } else if (program) {
          // 합성 폰트(Identity): 코드 = 글자 번호. 단순 TrueType: 폰트 안의 cmap(1,0)이 코드 → 글자 번호.
          const glyph = info.twoByte ? program.getGlyph(code) : program.glyphForCodePoint(code);
          if (glyph && glyph.id !== 0) {
            const raw = fontkitPath(glyph);
            if (raw.length) path = pathPermille(raw, 1 / program.unitsPerEm, 1 / program.unitsPerEm); else empty = true;
          }
        }
      } catch (e) {
        unreadable.push(`${info.resName}:${code}(${e.message})`);
      }
      entries.set(str, { width: info.widthOf(code), path, empty });
    }
  }
  return { entries, kinds: [...kinds], outlineReason, unreadable };
}

// ---------- 후보와 비교 ----------
const glyphCache = new Map();
function candGlyph(entry, ch) {
  const key = `${entry.ps}|${ch}`;
  if (!glyphCache.has(key)) {
    const g = entry.face.glyphForCodePoint(ch.codePointAt(0));
    const raw = g && g.id !== 0 ? fontkitPath(g) : null;
    glyphCache.set(key, !g || g.id === 0 ? null : { width: (g.advanceWidth / entry.face.unitsPerEm) * 1000, empty: raw.length === 0, path: raw.length ? pathPermille(raw, 1 / entry.face.unitsPerEm, 1 / entry.face.unitsPerEm) : null });
  }
  return glyphCache.get(key);
}

function score(side, entry, withOutline) {
  const r = { chars: 0, widthMatch: 0, outlineChars: 0, outlineMatch: 0, maxWidthDiff: 0, outlineDists: [], outlineMisses: [], matchedChars: [], maxMatchedDist: null, missed: [], emptySkipped: 0 };
  for (const [ch, own] of side.entries) {
    const c = candGlyph(entry, ch);
    if (!c) continue;
    r.chars++;
    const wd = Math.abs(own.width - c.width);
    r.maxWidthDiff = Math.max(r.maxWidthDiff, wd);
    if (wd <= WIDTH_TOL) r.widthMatch++;
    // 윤곽이 양쪽 모두 비어 있으면(공백류) 비교할 것이 없으므로 윤곽 점수에서 뺀다. 한쪽만 비어 있으면 어긋난 것으로 센다.
    // (빈 윤곽 둘을 "거리 0 = 일치"로 세던 것을 수정 1차에서 바로잡았다: 점수 분모에서 빼는 것이 맞다.)
    if (withOutline && own.empty && c.empty) r.emptySkipped++;
    else if (withOutline && (own.empty !== c.empty) && (own.path || c.path)) {
      r.outlineChars++;
      r.outlineDists.push(Infinity);
      r.outlineMisses.push(`${ch}(한쪽 윤곽 없음)`);
    } else if (withOutline && own.path && c.path) {
      r.outlineChars++;
      const d = compareOutlines(own.path, c.path, 1000, { step: OUTLINE_STEP, cell: OUTLINE_CELL, curveSteps: null, stopAbove: DIST_CAP }).maxPt; // emPt=1000 이면 maxPt 가 곧 ‰
      r.outlineDists.push(d);
      if (d <= OUTLINE_TOL) { r.outlineMatch++; r.matchedChars.push(ch); r.maxMatchedDist = Math.max(r.maxMatchedDist ?? 0, d); }
      else { r.outlineMisses.push(`${ch}(${d > DIST_CAP ? '>' + DIST_CAP : d.toFixed(1)}‰)`); r.missed.push({ ch, own }); }
    }
  }
  return r;
}

// ---------- 조사(판정에 쓰지 않음): 어긋난 글자를 후보 폰트의 모든 글리프와 견준다 ----------
// 얼굴마다 글리프 경계 상자(‰ em, y 위쪽)를 한 번 계산해 둔다.
const bboxCache = new Map();
function faceBoxes(entry) {
  if (!bboxCache.has(entry.ps)) {
    const upm = entry.face.unitsPerEm;
    const list = [];
    for (let id = 1; id < entry.face.numGlyphs; id++) {
      const bb = entry.face.getGlyph(id).bbox;
      if (bb && bb.maxX > bb.minX) list.push({ id, box: [bb.minX, bb.minY, bb.maxX, bb.maxY].map((v) => (v / upm) * 1000) });
    }
    bboxCache.set(entry.ps, list);
  }
  return bboxCache.get(entry.ps);
}
function ownBox(path) { // 윤곽 좌표계는 y 가 뒤집혀 있으므로 y 위쪽으로 되돌려 상자를 구한다
  const pts = samplePath(path, 5, null);
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => -q[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
// 반환: 어긋난 글자마다 { ch, hit: {id, name, dist} | null, tested }
function searchAllGlyphs(entry, missed) {
  const boxes = faceBoxes(entry);
  return missed.map(({ ch, own }) => {
    const ob = ownBox(own.path);
    let best = null, tested = 0;
    for (const { id, box } of boxes) {
      if (box.some((v, i) => Math.abs(v - ob[i]) > BBOX_MARGIN)) continue;
      tested++;
      const g = entry.face.getGlyph(id);
      const d = compareOutlines(own.path, pathPermille(fontkitPath(g), 1 / entry.face.unitsPerEm, 1 / entry.face.unitsPerEm), 1000, { step: OUTLINE_STEP, cell: OUTLINE_CELL, curveSteps: null, stopAbove: DIST_CAP }).maxPt;
      if (d <= OUTLINE_TOL && (!best || d < best.dist)) best = { id, name: g.name ?? `gid${id}`, dist: d };
    }
    return { ch, hit: best, tested };
  });
}

const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
const fx = (v, n = 2) => (v === null || v === undefined ? '-' : v.toFixed(n));
const fdist = (v) => (v === null ? '-' : v > DIST_CAP ? `>${DIST_CAP}` : v.toFixed(1));

console.log('점수 정의(결과를 보기 전에 고정, 바꾸지 않음):');
console.log(`  폭 점수   = (|PDF 폭 - 후보 폭| ≤ ${WIDTH_TOL}/1000 em 인 글자 수) / 비교한 글자 수. PDF 폭은 FontInfo.widthOf(1000분율), 후보 폭은 advanceWidth/unitsPerEm*1000`);
console.log(`  윤곽 점수 = (두 윤곽의 양방향 최근접 거리 최댓값 ≤ ${OUTLINE_TOL}‰ em 인 글자 수) / 윤곽을 비교한 글자 수. 표본 간격 ${OUTLINE_STEP}‰, 글자 원점 기준 절대 좌표. 양쪽 윤곽이 모두 비면(공백류) 분모에서 뺀다`);
console.log(`  글자 수가 ${MIN_CHARS} 미만이면 판정 불가. 갈림 = 맞는 후보 ≥ ${SAME_MIN} 이고 모든 틀린 후보 < ${DIFF_MAX}`);

const results = [];
const failures = [];
for (const f of FIXTURES) {
  try {
    const doc = await loadPdf(join(FIXTURE_DIR, `${f.id}.pdf`));
    const fonts = [...pageFonts(doc.getPage(0)).values()];
    const side = pdfSide(doc, fonts);
    const outlineUsable = !side.outlineReason;
    const cands = [{ ...W(f.ps, '맞음'), right: true }, ...WRONG[f.id].map((w) => ({ ...w, right: false }))];
    const rows = [];
    for (const c of cands) {
      const entry = openFace(c.ps);
      if (!entry.face) { rows.push({ ...c, found: false }); continue; }
      const s = score(side, entry, outlineUsable);
      const t0 = Date.now();
      const alt = outlineUsable && s.missed.length ? searchAllGlyphs(entry, s.missed) : [];
      const altMs = Date.now() - t0;
      rows.push({
        ...c, found: true, file: entry.file, chars: s.chars,
        emptySkipped: s.emptySkipped, matchedChars: s.matchedChars, maxMatchedDist: s.maxMatchedDist,
        altRecovered: alt.filter((a) => a.hit), altMs, altTested: alt.reduce((n, a) => n + a.tested, 0),
        altScore: s.outlineChars ? (s.outlineMatch + alt.filter((a) => a.hit).length) / s.outlineChars : null,
        width: s.chars ? s.widthMatch / s.chars : null, maxWidthDiff: s.maxWidthDiff,
        outlineChars: s.outlineChars, outline: s.outlineChars ? s.outlineMatch / s.outlineChars : null, outlineMedianDist: median(s.outlineDists), outlineMisses: s.outlineMisses,
      });
    }
    const total = side.entries.size;
    const unreadableShare = total ? side.unreadable.length / total : 0;
    const missing = rows.filter((r) => !r.found);
    const verdictOf = (key, charsKey, available, reason) => {
      if (!available) return { verdict: '불가', reason };
      // 목록의 후보 중 파일을 못 찾은 것이 하나라도 있으면 불가(조용히 빠지지 않게)
      if (missing.length) return { verdict: '불가', reason: `후보 폰트 파일을 찾지 못함: ${missing.map((r) => r.ps).join(', ')}` };
      if (charsKey === 'outlineChars' && unreadableShare > MAX_UNREADABLE) return { verdict: '불가', reason: `읽지 못한 글자 ${side.unreadable.length}/${total} 가 ${MAX_UNREADABLE * 100}% 초과` };
      const right = rows.find((r) => r.right);
      if (right[charsKey] / total < MIN_COVERAGE) return { verdict: '불가', reason: `맞는 후보의 비교 범위 ${right[charsKey]}/${total} 가 ${MIN_COVERAGE * 100}% 미만` };
      const few = rows.filter((r) => r[charsKey] < MIN_CHARS);
      if (few.length) return { verdict: '불가', reason: `비교한 글자가 ${MIN_CHARS} 미만: ${few.map((r) => `${r.ps}(${r[charsKey]})`).join(', ')}` };
      const wrong = rows.filter((r) => !r.right);
      const okRight = right[key] >= SAME_MIN;
      const bad = wrong.filter((r) => r[key] >= DIFF_MAX);
      if (okRight && bad.length === 0) return { verdict: '갈림', reason: '' };
      const why = [];
      if (!okRight) why.push(`맞는 후보 ${fx(right[key])} < ${SAME_MIN}`);
      if (bad.length) why.push(`틀린 후보 중 ${DIFF_MAX} 이상: ${bad.map((r) => `${r.ps}(${fx(r[key])})`).join(', ')}`);
      return { verdict: '못 가름', reason: why.join('; ') };
    };
    results.push({
      id: f.id, kinds: side.kinds, uniqueChars: side.entries.size, unreadableCount: side.unreadable.length, unreadable: side.unreadable, rows,
      width: verdictOf('width', 'chars', true, ''),
      outline: verdictOf('outline', 'outlineChars', outlineUsable, side.outlineReason),
      outlineReason: side.outlineReason,
    });
  } catch (e) {
    failures.push({ id: f.id, error: e.stack });
    console.log(`ERROR ${f.id}: ${e.stack}`);
  }
}

for (const r of results) {
  console.log(`\n===== ${r.id} — PDF 쪽 폰트: ${r.kinds.join(' + ')}; 문자 ${r.uniqueChars}개 (읽지 못한 글자 ${r.unreadable.length}개${r.unreadable.length ? ': ' + r.unreadable.slice(0, 3).join(' | ') : ''})`);
  console.table(r.rows.map((x) => (x.found
    ? { 후보: x.ps, 구분: x.kind, 폭점수: fx(x.width), 최대폭차: fx(x.maxWidthDiff, 3), 폭비교글자: `${x.chars}/${r.uniqueChars}`, 윤곽점수: fx(x.outline), 윤곽비교글자: `${x.outlineChars}/${r.uniqueChars}`, 윤곽중앙거리_permille: fdist(x.outlineMedianDist), 윤곽대체포함_참고: fx(x.altScore) }
    : { 후보: x.ps, 구분: x.kind, 폭점수: '파일 없음' })));
  const rr = r.rows.find((x) => x.right && x.found);
  if (rr) console.log(`  윤곽 없는 글자(공백류)로 윤곽 비교에서 뺀 수: ${rr.emptySkipped}`);
  if (rr) console.log(`  맞는 후보의 윤곽 거리 최댓값(허용 오차 안에 든 ${rr.matchedChars.length}글자 중): ${rr.maxMatchedDist === null ? '-' : rr.maxMatchedDist.toFixed(3) + '‰'} (허용 ${OUTLINE_TOL}‰)`);
  if (rr?.outlineMisses?.length) console.log(`  맞는 후보에서 윤곽 허용 오차(${OUTLINE_TOL}‰)를 넘은 글자: ${rr.outlineMisses.join(' ')}`);
  for (const x of r.rows.filter((y) => y.found && !y.right && y.outline > 0)) console.log(`  틀린 후보 ${x.ps} 가 윤곽에서 일치한 글자(${x.matchedChars.length}개): ${x.matchedChars.join(' ')}`);
  console.log(`  [조사, 판정에 안 씀] 어긋난 글자를 후보 폰트의 모든 글리프와 견줌(경계 상자 거르기 후 2‰ 일치):`);
  for (const x of r.rows.filter((y) => y.found && y.altRecovered.length)) console.log(`    ${x.right ? '맞는' : '틀린'} 후보 ${x.ps}: ${x.altRecovered.map((a) => `${a.ch}→글리프 ${a.hit.id}(${a.hit.name}, ${a.hit.dist.toFixed(2)}‰)`).join(' ')}`);
  const altTotal = r.rows.reduce((n, x) => n + (x.altMs ?? 0), 0);
  console.log(`    참고 점수가 기본 점수보다 오른 후보: ${r.rows.filter((x) => x.found && x.altScore > x.outline).map((x) => `${x.ps} ${fx(x.outline)}→${fx(x.altScore)}`).join(', ') || '없음'}; 조사에 걸린 시간 ${altTotal}ms`);
  console.log(`  폭 방법: ${r.width.verdict}${r.width.reason ? ' — ' + r.width.reason : ''}`);
  console.log(`  윤곽 방법: ${r.outline.verdict}${r.outline.reason ? ' — ' + r.outline.reason : ''}`);
}

console.log('\n찾은 후보 폰트 파일 / 못 찾은 것:');
for (const [ps, file] of fileCache) console.log(`  ${file ? '있음' : '없음'}  ${ps}${file ? '  ' + file : ''}`);

console.log('\n최종 판정표 (fixture × 방법):');
console.table(results.map((r) => ({ fixture: r.id, 폭: r.width.verdict, 윤곽: r.outline.verdict })));

const perFixture = results.map((r) => ({ id: r.id, separable: r.width.verdict === '갈림' || r.outline.verdict === '갈림' }));
const allWidth = results.length === FIXTURES.length && results.every((r) => r.width.verdict === '갈림');
const allOutline = results.length === FIXTURES.length && results.every((r) => r.outline.verdict === '갈림');
const pass = failures.length === 0 && (allWidth || allOutline);
const cnt = (k) => results.filter((r) => r[k].verdict === '갈림').length;
console.log(`방법별로 갈린 fixture 수: 폭 ${cnt('width')}/${FIXTURES.length}, 윤곽 ${cnt('outline')}/${FIXTURES.length}; 어느 방법으로든 갈린 fixture 수: ${perFixture.filter((p) => p.separable).length}/${FIXTURES.length}`);
console.log(`폭만으로 모든 fixture 에서 갈림: ${allWidth} / 윤곽만으로 모든 fixture 에서 갈림: ${allOutline}`);
console.log(`fixture 별로 폭·윤곽 중 하나 이상으로 갈림(참고, 판정 아님): ${perFixture.map((p) => `${p.id}=${p.separable ? 'O' : 'X'}`).join(' ')}`);
console.log('판정 규칙: 엄격 — 한 가지 방법(폭 또는 윤곽)이 여섯 fixture 모두에서 갈려야 PASS. fixture 마다 다른 방법으로 갈린 것은 PASS 가 아니다.');
console.log(failures.length ? `ERROR (${failures.length}건)` : pass ? 'PASS' : 'FAIL');
writeFileSync(join(dir, 'results.json'), JSON.stringify({ results, failures, pass }, null, 2));
process.exit(failures.length || !pass ? 1 : 0);
