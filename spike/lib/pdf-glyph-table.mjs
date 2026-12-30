// PDF 안 폰트마다 쓰인 글자의 표(코드·유니코드·폭·윤곽)를 뽑는다(4단계 선행 측정 M3 — "같은 파일" 판정의 PDF 쪽 입력).
// pdf-outline.mjs 와 같은 길(PDF.js 경로, Type 3 은 CharProcs)이지만, 유니코드가 없는 글자(Quartz 의 한글 CID 폰트처럼 ToUnicode 가
// 없는 것)도 글자 코드로 남기고 PDF 폭을 함께 낸다. pdf-outline.mjs 는 고치지 않고 pathFromDrawOps 만 가져다 쓴다.
// PDF.js 쪽(설치본 pdfjs-dist 6.5.438 legacy/build/pdf.worker.mjs 의 fonts_Glyph 에서 확인): fontExtraProperties 가 참이면 글자 객체에
// originalCharCode(내용의 글자 코드 — Identity CID 폰트면 CID)가 담긴다. 폭은 PDF 폭 표에서 따로 읽는다(아래 주석).
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { loadPdf } from './pdf-io.mjs';
import { pageFonts } from './font-info.mjs';
import { type3Path } from './outline.mjs';
import { pathFromDrawOps } from './pdf-outline.mjs';

const SELF = fileURLToPath(import.meta.url);
// Node 의 PDF.js 는 cMapUrl 이 없으면 미리 정의된 CMap(Adobe-Korea1-UCS2 등)이 필요한 폰트를 읽지 못하고 대체 글꼴로 간다
// (Quartz 한글 CID 폰트에서 "Ensure that the `cMapUrl` API parameter is provided" 로 확인). 옵션 이름은 lib/width-check.mjs 와 같다.
const PDFJS_DIR = fileURLToPath(new URL('../node_modules/pdfjs-dist/', import.meta.url));

async function childExtract(pdfPath, maxPages) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(pdfPath)), verbosity: 0, disableFontFace: true, fontExtraProperties: true, cMapUrl: `${PDFJS_DIR}cmaps/`, standardFontDataUrl: `${PDFJS_DIR}standard_fonts/` });
  const doc = await task.promise;
  const fonts = new Map(); // loadedName → { name, type3, missingFile, glyphs: { code: {...} } }
  const problems = [];
  for (let pn = 1; pn <= Math.min(maxPages, doc.numPages); pn++) {
    const page = await doc.getPage(pn);
    const ol = await page.getOperatorList();
    let cur = null;
    for (let i = 0; i < ol.fnArray.length; i++) {
      const fn = ol.fnArray[i], args = ol.argsArray[i];
      if (fn === pdfjs.OPS.setFont) {
        const ln = args[0];
        if (!fonts.has(ln)) { const fo = page.commonObjs.get(ln); fonts.set(ln, { ln, name: fo.name ?? null, type3: !!fo.isType3Font, missingFile: !!fo.missingFile, glyphs: {} }); }
        cur = fonts.get(ln);
      } else if (fn === pdfjs.OPS.showText && cur && !cur.type3 && !cur.missingFile) {
        for (const g of args[0]) {
          if (!g || typeof g !== 'object' || g.originalCharCode === undefined || g.originalCharCode in cur.glyphs) continue;
          const uni = typeof g.unicode === 'string' && [...g.unicode].length === 1 && g.unicode.trim() !== '' ? g.unicode : null;
          let path = [];
          if (g.isInFont) {
            const id = `${cur.ln}_path_${g.fontChar}`;
            if (page.commonObjs.has(id)) path = pathFromDrawOps(Array.from(page.commonObjs.get(id).path));
            else problems.push(`${cur.name}: 코드 ${g.originalCharCode} 경로 없음`);
          }
          cur.glyphs[g.originalCharCode] = { code: g.originalCharCode, unicode: uni, width: g.width, path, inFont: !!g.isInFont };
        }
      }
    }
  }
  await task.destroy();
  return { fonts: [...fonts.values()], problems, numPages: doc.numPages };
}

// 반환: { fonts: [{ key, name, subtype, encoding, identity, type3, embedded, glyphs: [{ code, unicode, width, path }] }], problems, numPages }
// embedded: 폰트 사전에 FontFile* 가 있는가. PDF.js 의 missingFile 은 내장되지 않은 TrueType 에서도 거짓으로 나와(표본 재실행에서 확인)
// 대체 글꼴의 모양이 글자 경로로 나오므로, 내장 여부는 이 값으로 가른다.
// key = PDF.js 폰트 이름(BaseFont), Type 3 은 `${자원 이름}(${참조})`. maxPages: 앞에서부터 몇 쪽(폼 묶음 안 글자는 pageFonts 가 보지 않는다).
export async function pdfGlyphTable(pdfPath, { maxPages = 5 } = {}) {
  const { stdout } = await promisify(execFile)(process.execPath, ['--no-js-float16array', SELF, '--child', resolve(pdfPath), String(maxPages)], { maxBuffer: 1 << 29 });
  const child = JSON.parse(stdout);
  const doc = await loadPdf(pdfPath, { ignoreEncryption: true });
  const infos = [];
  const seenRef = new Set();
  for (let i = 0; i < Math.min(maxPages, doc.getPageCount()); i++) {
    for (const info of pageFonts(doc.getPage(i)).values()) {
      const r = info.ref?.toString?.() ?? `${i}:${info.resName}`;
      if (!seenRef.has(r)) { seenRef.add(r); infos.push(info); }
    }
  }
  const out = [], problems = [...child.problems];
  for (const f of child.fonts.filter((x) => !x.type3)) {
    // 같은 BaseFont 의 폰트 사전이 여럿일 수 있다(인코딩만 다른 부분집합 둘 등 — 표본 재실행에서 찾음). PDF.js 폰트와 사전을 직접 잇는
    // 열쇠가 없으므로, 폭 표가 PDF.js 폭과 가장 많이 맞는 사전을 고른다(FontMatrix 로 PDF.js 폭이 바뀐 폰트는 사전이 하나뿐이면 그대로).
    const all = infos.filter((x) => x.subtype !== 'Type3' && x.baseFont === f.name);
    const agree = (x) => Object.values(f.glyphs).filter((g) => Math.abs((x.widthOf(g.code) ?? NaN) - g.width) <= 1).length;
    const cand = all.length > 1 ? [...all].sort((a, b) => agree(b) - agree(a)) : all;
    if (all.length > 1) problems.push(`${f.name}: 같은 이름 폰트 사전 ${all.length}개 — 폭 표가 맞는 것 ${agree(cand[0])}/${Object.keys(f.glyphs).length} 를 씀`);
    const identity = cand.length > 0 && cand.every((x) => x.subtype === 'Type0' && /^Identity-[HV]$/.test(x.encoding ?? ''));
    // 폭은 PDF 폰트 사전의 폭 표(font-info widthOf)에서 읽는다. PDF.js 의 width 는 Type 1(CFF) 에서 FontMatrix 가 1/1000 이 아니면
    // 그만큼 바뀐 값을 준다(ko-pretendard: 폭 표 864 ↔ PDF.js 1769.48 — 본 실행 중 찾음). 폭 표가 없을 때만 PDF.js 값을 쓴다.
    const glyphs = Object.values(f.glyphs).map((g) => { const w = cand[0]?.widthOf(g.code); return { ...g, width: Number.isFinite(w) ? w : g.width, widthFrom: Number.isFinite(w) ? 'pdf' : 'pdfjs' }; });
    out.push({ key: f.name, name: f.name, subtype: cand[0]?.subtype ?? null, encoding: cand[0]?.encoding ?? null, fontFileKey: cand[0]?.fontFileKey ?? null, identity, type3: false, missingFile: f.missingFile, embedded: !!cand[0]?.fontFileKey, glyphs });
  }
  for (const info of infos.filter((x) => x.subtype === 'Type3')) {
    const fm = info.fontMatrix;
    if (!fm || fm[1] !== 0 || fm[2] !== 0) { problems.push(`${info.resName}: 다루지 않는 FontMatrix`); continue; }
    const glyphs = [];
    for (const [code, str] of info.toUnicode ?? []) {
      try {
        const p = type3Path(doc, info.ref, code).path;
        const path = p.map((s) => (s[0] === 'Z' ? ['Z'] : [s[0], ...s.slice(1).map((v, k) => v * (k % 2 === 0 ? fm[0] : fm[3]))]));
        glyphs.push({ code, unicode: [...str].length === 1 && str.trim() !== '' ? str : null, width: info.widthOf(code), path });
      } catch (e) { problems.push(`${info.resName}:${code} ${e.message}`); }
    }
    out.push({ key: `${info.resName}(${info.ref.toString()})`, name: info.fontName, subtype: 'Type3', encoding: null, identity: false, type3: true, glyphs });
  }
  return { fonts: out, problems, numPages: child.numPages };
}

if (process.argv[1] === SELF && process.argv[2] === '--child') {
  const r = await childExtract(process.argv[3], Number(process.argv[4]));
  process.stdout.write(JSON.stringify(r));
}
