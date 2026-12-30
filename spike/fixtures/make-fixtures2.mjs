// 1A-2 Task 1 보정용 fixture 를 만든다. 실행: node spike/fixtures/make-fixtures2.mjs
// 같은 문장의 낱말을 한 줄에 하나씩(왼쪽 정렬, 고정 줄 높이 = 글자 크기 × 2) 둔다. 낱말마다 줄을 나눈 이유: 크기·글꼴이
// 바뀐 변형에서도 낱말 시작점(왼쪽 여백·기준선)이 기준 문서와 같아야 "위치는 같고 속성만 다른" 비교가 되기 때문이다.
//
// 계열(기준 글꼴): P = Pretendard Regular, N = Nanum Gothic Regular — 12pt 전체 한 벌, 9·16pt 줄인 한 벌.
// (수정 3차) M = Nanum Myeongjo Regular, T = Times New Roman Regular(영문 문장) — 12pt 한 벌만(chrome·g2 없음).
//   M: c = 나눔명조 Bold, e = 나눔고딕(명조→고딕), g1 = AppleMyungjo(같은 명조 계열 다른 글꼴, 범주 serif), 1g = AppleMyungjo 한 글자.
//   T: c = Times New Roman Bold, e = Arial(serif→sans), g1 = Times(같은 serif 계열 다른 글꼴, 범주 serif), 1g = Times 한 글자.
//   범주 'myeongjo' 는 "글꼴 부류가 바뀜(명조·serif ↔ 고딕·sans)" 을 뜻한다. 'serif' 는 gothic 과 같은 방식의 "같은 부류 다른 글꼴".
// 실행 인자로 계열을 주면(예: node … M T) 그 계열만 새로 만들고 다른 계열의 PDF·manifest 행은 그대로 둔다.
// 변형(이름 = <계열><크기>-<종류>, 예: P12-c):
//   neg(구별되지 않아야 함): a(같은 글꼴로 다시 만듦), bx25 bx50 by25 by50(0.25·0.5화소@150dpi 이동),
//        pdflib(같은 폰트 파일을 pdf-lib embedFont(subset)로 base 의 글자 원점에 한 글자씩 그림),
//        chrome(같은 폰트를 Chrome 인쇄로 — Pretendard 는 Type 3 가 됨. 12pt 만)
//   pos(구별되어야 함): c(이웃 굵기: P→Pretendard Medium, N→Nanum Gothic Bold), d5(크기 5%), e(Nanum Myeongjo),
//        g1(다른 고딕: P→Nanum Gothic, N→Pretendard), g2(Apple SD Gothic Neo, 12pt 만),
//        1c(낱말마다 둘째 글자만 이웃 굵기), 1g(낱말마다 둘째 글자만 다른 고딕, 12pt 만). 한 글자 낱말은 그 글자.
//   record: d2(크기 2% — LibreOffice 가 12.24 를 12.3 으로 만든다)
// Task 6(추가): `node spike/fixtures/make-fixtures2.mjs --width` 는 width-fixtures.mjs 로 폭이 달라지는 수정의 정답 fixture
//   (pdf2/w-*.pdf, pdf2/width-manifest.json)만 만든다. 인자 없이 돌리면 pdf2 를 통째로 지우므로 w-* 도 다시 만들어야 한다.
// b 는 LibreOffice 로 0.12pt 를 옮길 수 없어(twip = 0.05pt) base PDF 의 내용을 "q 1 0 0 1 dx dy cm … Q" 로 감싸 옮긴다.
// 다른 변형은 첫 글자 원점이 base 와 다르면 같은 방법으로 맞추고, 맞춘 뒤 원점을 확인한다(아래 checkAlign).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, renameSync, readFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fontkit from '@cantoo/fontkit';
import { PDFDocument } from '@cantoo/pdf-lib';
import { ROOT, OUT_DIR, findFontFile } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf } from '../lib/pdf-io.mjs';
import { pageGeometry } from '../lib/word-box.mjs';

export const FIXTURE2_DIR = join(ROOT, 'spike/fixtures/pdf2');
export const WORDS = ['계약', '기간은', '3일', '이내로', '한다.', '갑과', '을은', '본', '계약을', '성실히', '이행한다.', 'Contract', 'No.', '2026-001'];
export const WORDS_EN = ['This', 'Agreement', 'shall', 'be', 'performed', 'within', 'three', 'days', 'by', 'both', 'parties.', 'Contract', 'No.', '2026-001'];
export const wordsOf = (fam) => (FAMILIES[fam].words ?? WORDS);
export const changedIndexOf = (word) => ([...word].length > 1 ? 1 : 0);
const PX150 = 72 / 150;
const FAMILIES = {
  P: { base: { family: 'Pretendard' }, c: { family: 'Pretendard Medium' }, e: { family: 'Nanum Myeongjo' }, g1: { family: 'Nanum Gothic' }, g2: { family: 'Apple SD Gothic Neo' },
    file: ['Pretendard', 'Regular', undefined] },
  N: { base: { family: 'Nanum Gothic' }, c: { family: 'Nanum Gothic', bold: true }, e: { family: 'Nanum Myeongjo' }, g1: { family: 'Pretendard' }, g2: { family: 'Apple SD Gothic Neo' },
    file: ['Nanum Gothic', 'Regular', 'NanumGothic'] },
  M: { base: { family: 'Nanum Myeongjo' }, c: { family: 'Nanum Myeongjo', bold: true }, e: { family: 'Nanum Gothic' }, g1: { family: 'AppleMyungjo' },
    file: ['Nanum Myeongjo', 'Regular', 'NanumMyeongjo'], sizes: [12], chrome: false, sameCat: 'serif' },
  T: { base: { family: 'Times New Roman' }, c: { family: 'Times New Roman', bold: true }, e: { family: 'Arial' }, g1: { family: 'Times' },
    file: ['Times New Roman', 'Regular', undefined], sizes: [12], chrome: false, sameCat: 'serif', words: WORDS_EN },
};
const SHIFTS = { bx25: [0.25 * PX150, 0], bx50: [0.5 * PX150, 0], by25: [0, 0.25 * PX150], by50: [0, 0.5 * PX150] };
export const CLASS = {
  a: ['neg'], bx25: ['neg'], bx50: ['neg'], by25: ['neg'], by50: ['neg'], pdflib: ['neg'], chrome: ['neg'],
  c: ['pos', 'weight'], d5: ['pos', 'size5'], e: ['pos', 'myeongjo'], g1: ['pos', 'gothic'], g2: ['pos', 'gothic'],
  '1c': ['pos', 'oneglyph'], '1g': ['pos', 'oneglyph'], d2: ['record'],
};
export const FAMILY_KEYS = Object.keys(FAMILIES);

export function variantList() {
  const out = [];
  for (const fam of Object.keys(FAMILIES)) {
    const F = FAMILIES[fam];
    for (const size of F.sizes ?? [12, 9, 16]) {
      const full = size === 12;
      const cat = (kind) => ((kind === 'g1' || kind === 'g2') && F.sameCat ? F.sameCat : CLASS[kind]?.[1] ?? null);
      const v = (kind, extra = {}) => out.push({ name: `${fam}${size}-${kind}`, fam, size, kind, cls: CLASS[kind]?.[0] ?? 'base', cat: cat(kind), ...extra });
      v('base', { route: 'lo', font: F.base });
      if (full) v('a', { route: 'lo', font: F.base });
      for (const k of full ? Object.keys(SHIFTS) : ['bx50', 'by50']) v(k, { route: 'shift', shift: SHIFTS[k] });
      v('pdflib', { route: 'pdflib' });
      if (full && F.chrome !== false) v('chrome', { route: 'chrome', font: F.base });
      v('c', { route: 'lo', font: F.c });
      if (full) v('d2', { route: 'lo', font: F.base, fontSize: +(size * 1.02).toFixed(2) });
      v('d5', { route: 'lo', font: F.base, fontSize: +(size * 1.05).toFixed(2) });
      v('e', { route: 'lo', font: F.e });
      v('g1', { route: 'lo', font: F.g1 });
      if (full && F.g2) v('g2', { route: 'lo', font: F.g2 });
      v('1c', { route: 'lo', font: F.base, one: F.c });
      if (full) v('1g', { route: 'lo', font: F.base, one: F.g1 });
    }
  }
  return out;
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const textProps = ({ family, bold = false }, size, name) => `style:font-name="${name}" style:font-name-asian="${name}" style:font-name-complex="${name}"
    fo:font-size="${size}pt" style:font-size-asian="${size}pt"${bold ? ' fo:font-weight="bold" style:font-weight-asian="bold"' : ' fo:font-weight="normal" style:font-weight-asian="normal"'} fo:language="ko" fo:country="KR"`;
function fodt(v) {
  const size = v.fontSize ?? v.size;
  const fonts = [v.font, v.one].filter(Boolean);
  const para = (w) => {
    if (!v.one) return esc(w);
    const cs = [...w], k = changedIndexOf(w);
    return esc(cs.slice(0, k).join('')) + `<text:span text:style-name="T1">${esc(cs[k])}</text:span>` + esc(cs.slice(k + 1).join(''));
  };
  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
 xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
 xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
 xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
 xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"
 office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.text">
 <office:font-face-decls>
${fonts.map((f, i) => `  <style:font-face style:name="F${i}" svg:font-family="'${f.family}'"/>`).join('\n')}
 </office:font-face-decls>
 <office:automatic-styles>
  <style:style style:name="P1" style:family="paragraph">
   <style:paragraph-properties fo:text-align="start" fo:margin-top="0pt" fo:margin-bottom="0pt" fo:line-height="${v.size * 2}pt"/>
   <style:text-properties ${textProps(v.font, size, 'F0')}/>
  </style:style>
${v.one ? `  <style:style style:name="T1" style:family="text"><style:text-properties ${textProps(v.one, size, 'F1')}/></style:style>` : ''}
 </office:automatic-styles>
 <office:body><office:text>
${wordsOf(v.fam).map((w) => `  <text:p text:style-name="P1">${para(w)}</text:p>`).join('\n')}
 </office:text></office:body>
</office:document>
`;
}

async function rewritePdf(src, dst, { dx = 0, dy = 0, mediaBox = null } = {}) {
  const doc = await loadPdf(src);
  const page = doc.getPage(0);
  if (mediaBox) { page.setMediaBox(0, 0, mediaBox.width, mediaBox.height); page.setCropBox(0, 0, mediaBox.width, mediaBox.height); }
  if (dx || dy) {
    const body = Buffer.from(readPageContent(page));
    writePageContent(page, Buffer.concat([Buffer.from(`q 1 0 0 1 ${dx.toFixed(6)} ${dy.toFixed(6)} cm\n`), body, Buffer.from('\nQ\n')]));
  }
  await savePdf(doc, dst);
}

// pdf-lib 경로: base 의 글자마다 같은 원점·크기로 같은 폰트 파일의 글자를 그린다.
async function makePdflib(v, baseGeom, dst) {
  const [family, style, ps] = FAMILIES[v.fam].file;
  const bytes = readFileSync(findFontFile(family, style));
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(bytes, { subset: true, postscriptName: ps });
  const page = doc.addPage([baseGeom.pageWidthPt, baseGeom.pageHeightPt]);
  for (const w of baseGeom.words) for (const g of w.glyphs) page.drawText(g.text, { x: g.x, y: g.y, size: g.em, font });
  writeFileSync(dst, await doc.save());
  return findFontFile(family, style);
}

// Chrome 경로: 낱말마다 절대 위치 div(같은 글꼴·크기·줄 높이). 기준선 위치는 나중에 cm 으로 맞춘다.
function chromeHtml(v, baseGeom) {
  const H = baseGeom.pageHeightPt;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page { size: ${baseGeom.pageWidthPt}pt ${H}pt; margin: 0; }
body { margin: 0; }
div { position: absolute; white-space: pre; font-family: '${v.font.family}'; font-size: ${v.size}pt; line-height: ${v.size * 2}pt; }
</style></head><body>
${baseGeom.words.map((w) => `<div style="left:${w.x0}pt; top:${(H - w.baseline - v.size * 1.4).toFixed(3)}pt">${esc(w.text)}</div>`).join('\n')}
</body></html>`;
}

// 정렬 확인: 같은 글자열 변형은 모든 글자 원점이, 글꼴·크기 변형은 낱말 원점이, 한 글자 변형은 바뀐 글자 원점까지 맞아야 한다.
function checkAlign(v, geom, baseGeom, want) {
  const errs = [];
  const texts = geom.words.map((w) => w.text);
  if (texts.join(' ') !== wordsOf(v.fam).join(' ')) errs.push(`낱말 다름: ${texts.join(' ')}`);
  let maxErr = 0;
  const glyphLevel = ['a', 'pdflib', 'chrome', ...Object.keys(SHIFTS)].includes(v.kind);
  geom.words.forEach((w, k) => {
    const bw = baseGeom.words[k];
    if (!bw) return;
    const n = glyphLevel ? w.glyphs.length : v.one ? changedIndexOf(wordsOf(v.fam)[k]) + 1 : 1;
    for (let j = 0; j < Math.min(n, w.glyphs.length, bw.glyphs.length); j++) {
      maxErr = Math.max(maxErr, Math.hypot(w.glyphs[j].x - bw.glyphs[j].x - want[0], w.glyphs[j].y - bw.glyphs[j].y - want[1]));
    }
  });
  // 허용: Chrome 은 글자 전진폭을 자체 계산하므로 0.1pt(POSITION_TOLERANCE_PT 와 같은 값), 나머지는 0.01pt.
  const tol = v.kind === 'chrome' ? 0.1 : 0.01;
  if (maxErr > tol) errs.push(`원점 오차 ${maxErr.toFixed(4)}pt > ${tol}`);
  return { maxErr, errs };
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === '--width') {
  // Task 6(추가): 폭이 달라지는 수정의 정답 fixture 만 만든다(다른 fixture·manifest 는 건드리지 않는다).
  const { makeWidthFixtures } = await import('./width-fixtures.mjs');
  process.exitCode = await makeWidthFixtures();
} else if (import.meta.url === `file://${process.argv[1]}`) {
  const src = join(OUT_DIR, 'fixture2-src');
  const raw = join(src, 'raw');
  rmSync(src, { recursive: true, force: true });
  mkdirSync(raw, { recursive: true });
  const only = process.argv.slice(2);
  for (const f of only) if (!FAMILY_KEYS.includes(f)) throw new Error(`모르는 계열: ${f}`);
  const manifestPath = join(FIXTURE2_DIR, 'manifest.json');
  let kept = [];
  if (only.length) {
    // 고른 계열만 다시 만든다: 다른 계열의 PDF 와 manifest 행은 그대로.
    kept = JSON.parse(readFileSync(manifestPath, 'utf8')).variants.filter((r) => !only.includes(r.fam));
    for (const v of variantList().filter((x) => only.includes(x.fam))) rmSync(join(FIXTURE2_DIR, `${v.name}.pdf`), { force: true });
  } else {
    rmSync(FIXTURE2_DIR, { recursive: true, force: true });
  }
  mkdirSync(FIXTURE2_DIR, { recursive: true });
  const FONTCONFIG_FILE = process.env.FONTCONFIG_FILE ?? '/opt/homebrew/etc/fonts/fonts.conf';
  const VARIANTS = variantList().filter((v) => !only.length || only.includes(v.fam));
  const lo = VARIANTS.filter((v) => v.route === 'lo');
  const files = lo.map((v) => { const p = join(src, `${v.name}.fodt`); writeFileSync(p, fodt(v)); return p; });
  execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', raw, ...files], { stdio: 'ignore', env: { ...process.env, FONTCONFIG_FILE } });

  const fontsOf = (p) => execFileSync('pdffonts', [p], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean).map((l) => l.split(/\s+/).slice(0, 2).join(' '));
  const manifest = [...kept];
  let bad = 0;
  const CHROME = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const profile = join(OUT_DIR, `chrome-profile-fixtures2-${process.pid}`);
  for (const v of VARIANTS.filter((x) => x.kind === 'base')) {
    copyFileSync(join(raw, `${v.name}.pdf`), join(FIXTURE2_DIR, `${v.name}.pdf`));
  }
  for (const v of VARIANTS) {
    const out = join(FIXTURE2_DIR, `${v.name}.pdf`);
    const baseName = `${v.fam}${v.size}-base`;
    const baseGeom = await pageGeometry(join(FIXTURE2_DIR, `${baseName}.pdf`));
    const row = { name: v.name, fam: v.fam, size: v.size, kind: v.kind, cls: v.cls, cat: v.cat, route: v.route };
    let want = [0, 0];
    if (v.kind === 'base') {
      // 그대로
    } else if (v.route === 'shift') {
      want = v.shift;
      await rewritePdf(join(FIXTURE2_DIR, `${baseName}.pdf`), out, { dx: v.shift[0], dy: v.shift[1] });
    } else {
      let made;
      if (v.route === 'lo') made = join(raw, `${v.name}.pdf`);
      else if (v.route === 'pdflib') { made = join(raw, `${v.name}.pdf`); row.fontFile = await makePdflib(v, baseGeom, made); }
      else {
        const html = join(src, `${v.name}.html`);
        writeFileSync(html, chromeHtml(v, baseGeom));
        made = join(raw, `${v.name}.pdf`);
        rmSync(profile, { recursive: true, force: true });
        execFileSync(CHROME, ['--headless', `--user-data-dir=${profile}`, '--no-first-run', '--no-pdf-header-footer', `--print-to-pdf=${made}`, `file://${html}`], { stdio: 'ignore' });
        rmSync(profile, { recursive: true, force: true });
        // 쪽 크기를 base 와 같게(그림 크기가 같아야 비교가 유효) 한 뒤 원점을 맞춘다.
        await rewritePdf(made, made, { mediaBox: { width: baseGeom.pageWidthPt, height: baseGeom.pageHeightPt } });
      }
      const g0 = (await pageGeometry(made)).words[0].glyphs[0];
      const b0 = baseGeom.words[0].glyphs[0];
      const shift = [b0.x - g0.x, b0.y - g0.y];
      row.alignShiftPt = shift.map((s) => +s.toFixed(4));
      if (Math.abs(shift[0]) > 1e-6 || Math.abs(shift[1]) > 1e-6) await rewritePdf(made, out, { dx: shift[0], dy: shift[1] });
      else renameSync(made, out);
    }
    const geom = await pageGeometry(out);
    const { maxErr, errs } = v.kind === 'base' ? { maxErr: 0, errs: [] } : checkAlign(v, geom, baseGeom, want);
    row.emPt = +geom.words[0].emPt.toFixed(4);
    row.maxOriginErrPt = +maxErr.toFixed(4);
    row.fonts = fontsOf(out);
    row.errs = errs;
    if (errs.length) bad++;
    manifest.push(row);
    console.log(`${errs.length ? 'BAD ' : 'ok  '}${v.name.padEnd(11)} em ${row.emPt} 원점오차 ${row.maxOriginErrPt} 맞춤 ${JSON.stringify(row.alignShiftPt ?? want)} 글꼴 ${row.fonts.join(', ')} ${errs.join(' / ')}`);
  }
  writeFileSync(join(FIXTURE2_DIR, 'manifest.json'), JSON.stringify({ words: WORDS, wordsEn: WORDS_EN, variants: manifest }, null, 1) + '\n');
  if (bad) { console.log(`FAIL: 확인에 걸린 fixture ${bad}개`); process.exitCode = 1; }
}
