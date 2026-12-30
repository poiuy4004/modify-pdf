// PDF 안에 든 폰트의 글자 윤곽을 폰트 형식(Type 1·CFF·TrueType·Type 3)에 상관없이 얻는다(1A-2 Task 3 Step 1).
// - Type 3 이 아닌 폰트: 설치된 pdfjs-dist 가 낸 글자 경로를 쓴다. 설치본 소스(legacy/build/pdf.worker.mjs)에서 확인한 동작:
//   getDocument({ disableFontFace: true }) 이면 연산 목록을 만들 때(PartialEvaluator.handleText → buildFontPaths) 쓰인 글자마다
//   경로를 commonObjs 의 `${loadedName}_path_${fontChar}` 로 보낸다. 경로는 DrawOPS 부호(0 moveTo, 1 lineTo, 2 curveTo,
//   3 quadraticCurveTo, 4 closePath)와 좌표가 이어진 배열이고, 좌표에는 폰트 행렬이 이미 곱해져 em 단위(y 위쪽)다
//   (CompiledFont.compileGlyph: cmds.transform(fontMatrix)). Type 1 은 PDF.js 가 CFF 로 바꿔 같은 길로 그린다.
//   fontExtraProperties: true 이면 그린 뒤에도 경로를 지우지 않고, 글자 객체에 unicode 가 담긴다.
// - Type 3: PDF.js 는 경로를 내지 않으므로(그리기 명령을 그대로 실행) CharProcs 를 직접 읽는다(outline.mjs type3Path) × FontMatrix.
// 정밀도: PDF.js 는 Float16Array 가 있으면 경로를 Float16 으로 담는다(Commands.getPath). em 1 근처에서 반올림이 약 0.5‰ 라
// 기본은 Float16Array 를 끈 별도 node 프로세스(--no-js-float16array)에서 뽑는다(precision 'f32'). 'f16' 은 비교용.
// 반환 경로 형식: outline.mjs 와 같은 [['M',x,y],['L',x,y],['C',…],['Q',…],['Z']], em 단위(1 em = 1), y 위쪽, 글자 원점 기준.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { loadPdf } from './pdf-io.mjs';
import { pageFonts } from './font-info.mjs';
import { type3Path } from './outline.mjs';

const SELF = fileURLToPath(import.meta.url);
const usable = (s) => typeof s === 'string' && [...s].length === 1 && s.trim() !== '';

// DrawOPS 배열 → 경로. 닫기만 있는 빈 글리프(공백)는 [] 로 둔다.
// 모든 점이 시작점과 같은 부분 경로(길이 0, 칠해지는 것이 없음)는 뺀다: PDF.js 가 Type 1 을 바꾼 경로는 글자마다
// 원점에 "M 0 0, L 0 0" 부분 경로가 앞에 붙어 온다(ko-pretendard 에서 확인). 남겨 두면 원점 한 점이 거리를 망가뜨린다.
export function pathFromDrawOps(data) {
  const out = [];
  for (let i = 0; i < data.length;) {
    const op = data[i++];
    if (op === 0) out.push(['M', data[i++], data[i++]]);
    else if (op === 1) out.push(['L', data[i++], data[i++]]);
    else if (op === 2) out.push(['C', data[i++], data[i++], data[i++], data[i++], data[i++], data[i++]]);
    else if (op === 3) out.push(['Q', data[i++], data[i++], data[i++], data[i++]]);
    else if (op === 4) out.push(['Z']);
    else throw new Error(`모르는 DrawOPS ${op}`);
  }
  const subs = [];
  for (const s of out) { if (s[0] === 'M' || !subs.length) subs.push([]); subs.at(-1).push(s); }
  const kept = subs.filter((sp) => sp[0][0] === 'M' && sp.some((s) => s.slice(1).some((v, k) => v !== sp[0][1 + (k % 2)])));
  return kept.flat();
}

// 자식 프로세스 쪽: PDF.js 로 쪽의 글자 경로를 뽑아 JSON 으로 낸다. Type 3 폰트는 건너뛴다(부모가 CharProcs 로 읽음).
async function childExtract(pdfPath, pageNo) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // getDocument 의 disableFontFace·fontExtraProperties·verbosity, getOperatorList, commonObjs.has/get, OPS.setFont/showText 는
  // pdfjs-dist 6.5.438 의 legacy/build/pdf.mjs 와 types/src/display/api.d.ts 에서 확인.
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(pdfPath)), verbosity: 0, disableFontFace: true, fontExtraProperties: true });
  const doc = await task.promise;
  const page = await doc.getPage(pageNo);
  const ol = await page.getOperatorList();
  const fonts = new Map(); // loadedName → { name, type3, glyphs: {unicode: path} }
  const problems = [];
  let cur = null, arrayType = null;
  for (let i = 0; i < ol.fnArray.length; i++) {
    const fn = ol.fnArray[i], args = ol.argsArray[i];
    if (fn === pdfjs.OPS.setFont) {
      const loadedName = args[0];
      if (!fonts.has(loadedName)) {
        const fo = page.commonObjs.get(loadedName);
        fonts.set(loadedName, { loadedName, name: fo.name ?? null, type3: !!fo.isType3Font, missingFile: !!fo.missingFile, glyphs: {} });
      }
      cur = fonts.get(loadedName);
    } else if (fn === pdfjs.OPS.showText && cur && !cur.type3) {
      for (const g of args[0]) {
        if (!g || typeof g !== 'object' || !usable(g.unicode) || g.unicode in cur.glyphs) continue;
        if (g.accent) { problems.push(`${cur.name}: '${g.unicode}' 는 악센트 합성 글자(다루지 않음)`); continue; }
        const id = `${cur.loadedName}_path_${g.fontChar}`;
        if (cur.missingFile) { problems.push(`${cur.name}: 폰트 프로그램 없음`); break; }
        // PDF.js 는 isInFont 가 거짓인 글자를 그리지 않는다(canvas showText: `glyph.isInFont || font.missingFile` 일 때만 칠함).
        // 그런 글자는 빈 윤곽으로 둔다(예: Chrome 나눔고딕의 빈칸 글리프, ToUnicode U+0001 — 경로로는 .notdef 상자가 온다).
        if (!g.isInFont) { cur.glyphs[g.unicode] = []; continue; }
        if (!page.commonObjs.has(id)) { problems.push(`${cur.name}: '${g.unicode}' 의 경로가 없음(${id})`); continue; }
        const arr = page.commonObjs.get(id).path;
        arrayType ??= arr.constructor.name.replace('Array', ''); // 'Float16' | 'Float32'
        cur.glyphs[g.unicode] = pathFromDrawOps(Array.from(arr));
      }
    }
  }
  await task.destroy();
  return { fonts: [...fonts.values()], problems, arrayType };
}

// 같은 이름이 둘 이상이면 뒤에 #2, #3 을 붙여 열쇠를 가른다.
function uniqueKey(used, base) {
  let k = base, n = 1;
  while (used.has(k)) k = `${base}#${++n}`;
  used.add(k);
  return k;
}

// 반환: { fonts: Map<열쇠, Map<글자, 경로>>, meta: [{ key, name, format, source, chars }], problems: [문자열], arrayType }
//   열쇠 = PDF.js 폰트 이름(BaseFont), Type 3 은 `${자원 이름}(${참조})`. format = 폰트 Subtype(Type0 은 `Type0/FontFile2` 처럼).
export async function pdfGlyphOutlinesDetailed(pdfPath, { page = 1, precision = 'f32' } = {}) {
  if (!['f32', 'f16'].includes(precision)) throw new Error(`precision 은 f32 | f16: ${precision}`);
  const flags = precision === 'f32' ? ['--no-js-float16array'] : [];
  const { stdout } = await promisify(execFile)(process.execPath, [...flags, SELF, '--child', resolve(pdfPath), String(page)], { maxBuffer: 1 << 28 });
  const child = JSON.parse(stdout);
  const want = precision === 'f32' ? 'Float32' : 'Float16';
  if (child.arrayType !== null && child.arrayType !== want) throw new Error(`PDF.js 경로 배열이 ${child.arrayType} (기대 ${want})`);
  const doc = await loadPdf(pdfPath);
  const infos = [...pageFonts(doc.getPage(page - 1)).values()];
  const fonts = new Map(), meta = [], problems = [...child.problems], used = new Set();
  const formatOf = (info) => (info.subtype === 'Type0' ? `Type0/${info.fontFileKey}` : info.subtype);
  for (const f of child.fonts.filter((x) => !x.type3)) {
    const info = infos.find((x) => x.subtype !== 'Type3' && x.baseFont === f.name);
    const key = uniqueKey(used, f.name ?? f.loadedName);
    fonts.set(key, new Map(Object.entries(f.glyphs)));
    meta.push({ key, name: f.name, format: info ? formatOf(info) : '알 수 없음', source: 'pdfjs', chars: Object.keys(f.glyphs).length });
  }
  for (const info of infos.filter((x) => x.subtype === 'Type3')) {
    const fm = info.fontMatrix;
    if (!fm) { problems.push(`${info.resName}: Type 3 에 FontMatrix 없음`); continue; }
    if (fm[1] !== 0 || fm[2] !== 0) { problems.push(`${info.resName}: 대각이 아닌 FontMatrix`); continue; }
    const glyphs = new Map();
    for (const [code, str] of info.toUnicode ?? []) {
      if (!usable(str) || glyphs.has(str)) continue;
      try {
        const p = type3Path(doc, info.ref, code).path;
        glyphs.set(str, p.length ? p.map((s) => (s[0] === 'Z' ? ['Z'] : [s[0], ...s.slice(1).map((v, i) => v * (i % 2 === 0 ? fm[0] : fm[3]))])) : []);
      } catch (e) {
        problems.push(`${info.resName}:${code} ${e.message}`);
      }
    }
    const key = uniqueKey(used, `${info.resName}(${info.ref.toString()})`);
    fonts.set(key, glyphs);
    meta.push({ key, name: info.fontName, format: 'Type3', source: 'CharProcs', chars: glyphs.size });
  }
  return { fonts, meta, problems, arrayType: child.arrayType };
}

export async function pdfGlyphOutlines(pdfPath, opts) {
  return (await pdfGlyphOutlinesDetailed(pdfPath, opts)).fonts;
}

// 폰트별 지도를 글자 하나의 지도로 합친다(같은 글자는 먼저 나온 폰트 것 — exp6 과 같은 규칙).
export function mergeOutlines(fonts) {
  const out = new Map();
  for (const m of fonts.values()) for (const [ch, p] of m) if (!out.has(ch)) out.set(ch, p);
  return out;
}

if (process.argv[1] === SELF && process.argv[2] === '--child') {
  const r = await childExtract(process.argv[3], Number(process.argv[4]));
  process.stdout.write(JSON.stringify(r));
}
