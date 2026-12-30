// Task 6: 폭이 달라지는 수정의 정답 fixture. 실행: node spike/fixtures/make-fixtures2.mjs --width
// 원문과 정답(한 낱말만 다름)을 같은 프로그램으로 한 번에 만든다. 모두 spike/fixtures/pdf2/w-*.pdf, 목록은 width-manifest.json.
//  (1) 1A 6종(make-fixtures.mjs 와 같은 문서 틀): LibreOffice 4종 + Chrome 인쇄 2종. 변형 base·wide·narrow(+Chrome 은 mixed).
//      한국어 wide '3일'→'30일', narrow '이내로'→'내로', mixed(Step 4) '기간'→'기준일'('준' 은 문서에 없는 글자).
//      영어 wide 'three'→'thirteen', narrow 'contract'→'pact'(브리프의 'deal' 은 'l' 이 문서에 없어 바꿈 — 브리프 Step 1 허용).
//  (2) kern: LibreOffice Times New Roman 대문자 줄. 'DAY'→'DAVAY' 는 양쪽 경계 쌍(A|V, A|Y)과 안쪽 쌍(V|A)이 모두 커닝 쌍.
//  (3) just: LibreOffice Times New Roman 양쪽 정렬 문단(여러 줄). 첫 줄 'three'→'thirteen'(정답은 LibreOffice 가 다시 배치).
//  (4) 합성(이 스크립트가 쓴 내용 스트림, 폰트는 w-ko-nanumgothic-base 의 LibreOffice 내장 폰트를 그대로 씀):
//      tz: 한컴 PDF 식 조각(q · 뒤집힌 cm · BT · Tf · Tz 90 · Tc −2 · Tm 절대 위치 · TJ · ET · Q, 띄어쓰기 단위 조각)
//      tc: 줄마다 BT 하나, Tc 0.6(글자 공간 단위), 줄 전체 TJ 하나.
//      LibreOffice 는 글자 장평(text-scale)을 Tm 가로 배율로, 자간(letter-spacing)·양쪽 정렬을 TJ 조정값으로 내서
//      Tz·Tc·Tw 가 나오지 않는다(2026-12-04 이 PC 의 LibreOffice 26.8.1.1 로 확인). 그래서 Tz·Tc 줄은 합성으로 만든다.
//      Tw 는 1바이트 코드 32 에만 붙는데 이 폰트의 빈칸 코드는 32 가 아니라 효과가 없어 넣지 않는다.
//  (5) 거절용 합성(w-en-times-base 의 폰트): refuse-form(뒤 글자가 폼 묶음 안), refuse-unknown(뒤 글자 앞에 없는 폰트),
//      refuse-cols(같은 기준선의 다른 칸: 큰 틈 뒤 'three days.').
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PDFName, PDFDict } from '@cantoo/pdf-lib';
import { ROOT, OUT_DIR, FIXTURES } from '../lib/targets.mjs';
import { loadPdf, savePdf, writePageContent } from '../lib/pdf-io.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractPageRuns } from '../lib/text-run.mjs';

export const WIDTH_DIR = join(ROOT, 'spike/fixtures/pdf2');
const KO = ['계약 기간은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'Contract No. 2026-001'];
const EN = ['The contract term is three days.', 'Both parties act in good faith.', 'Contract No. 2026-001'];
const first = (lines, l0) => [l0, ...lines.slice(1)];
export const TEXTS = {
  ko: { base: KO, wide: first(KO, '계약 기간은 30일 이내로 한다.'), narrow: first(KO, '계약 기간은 3일 내로 한다.'), mixed: first(KO, '계약 기준일은 3일 이내로 한다.') },
  en: { base: EN, wide: first(EN, 'The contract term is thirteen days.'), narrow: first(EN, 'The pact term is three days.') },
  kern: { base: ['VALID DAY PASS AT THE DESK', 'Contract No. 2026-001'], wide: ['VALID DAVAY PASS AT THE DESK', 'Contract No. 2026-001'] },
  just: {
    base: ['The contract term is three days and both parties act in good faith while the agreement remains in force, and any notice under it must be given in writing to the other party at its registered address.'],
    wide: ['The contract term is thirteen days and both parties act in good faith while the agreement remains in force, and any notice under it must be given in writing to the other party at its registered address.'],
  },
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
// make-fixtures.mjs 와 같은 틀(왼쪽 정렬, 아래 여백 0.3cm, 12pt). align 만 바꿀 수 있다.
const fodt = (family, lines, align = 'start') => `<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
 xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
 xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
 xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
 xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"
 office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.text">
 <office:font-face-decls>
  <style:font-face style:name="F" svg:font-family="'${family}'"/>
 </office:font-face-decls>
 <office:automatic-styles>
  <style:style style:name="P1" style:family="paragraph">
   <style:paragraph-properties fo:text-align="${align}" fo:margin-bottom="0.3cm"/>
   <style:text-properties style:font-name="F" style:font-name-asian="F" style:font-name-complex="F"
    fo:font-size="12pt" style:font-size-asian="12pt" fo:language="ko" fo:country="KR"/>
  </style:style>
 </office:automatic-styles>
 <office:body><office:text>
${lines.map((l) => `  <text:p text:style-name="P1">${esc(l)}</text:p>`).join('\n')}
 </office:text></office:body>
</office:document>
`;
const html = (family, lines) => `<!doctype html>
<html><head><meta charset="utf-8"><style>
@page { size: A4; margin: 2cm; }
body { font-family: '${family}'; font-size: 12pt; }
</style></head><body>
${lines.map((l) => `<p>${esc(l)}</p>`).join('\n')}
</body></html>
`;

// 만들 문서 목록: { name, route: 'lo'|'chrome', family, lines, align }
export function widthDocs() {
  const out = [];
  for (const f of FIXTURES) {
    const T = f.id.startsWith('en-') ? TEXTS.en : TEXTS.ko;
    for (const v of Object.keys(T)) {
      if (v === 'mixed' && f.source !== 'chrome') continue;
      out.push({ name: `w-${f.id}-${v}`, route: f.source === 'chrome' ? 'chrome' : 'lo', family: f.family, lines: T[v], fixture: f.id, variant: v });
    }
  }
  for (const v of ['base', 'wide']) out.push({ name: `w-kern-${v}`, route: 'lo', family: 'Times New Roman', lines: TEXTS.kern[v], fixture: 'kern', variant: v });
  for (const v of ['base', 'wide']) out.push({ name: `w-just-${v}`, route: 'lo', family: 'Times New Roman', lines: TEXTS.just[v], align: 'justify', fixture: 'just', variant: v });
  return out;
}

// ---------- 합성 fixture ----------
const hex = (codes) => `<${codes.map((c) => c.toString(16).padStart(2, '0')).join('')}>`;
const f6 = (v) => String(Number(v.toFixed(6)));
function encode(font, text) {
  const rev = new Map();
  for (const [code, str] of font.toUnicode ?? []) if (!rev.has(str)) rev.set(str, code);
  return [...text].map((ch) => { if (!rev.has(ch)) throw new Error(`합성: 폰트에 없는 글자 '${ch}'`); return rev.get(ch); });
}
const widthOfText = (font, codes) => codes.reduce((s, c) => s + font.widthOf(c), 0);

// 한컴 PDF 식: 띄어쓰기 단위 조각마다 q cm BT Tf Tz Tc Tm TJ ET Q (Tm 은 조각마다 절대 위치).
export const SYNTH = { X0: 56.8, Y0: 774.139, LEAD: 22.3, tz: { CM: [0.12, 0, 0, -0.12, 0, 841.89], SIZE: 100, TZ: 90, TC: -2 }, tc: { SIZE: 12, TC: 0.6 } };
function tzContent(font, lines) {
  const { CM, SIZE, TZ, TC } = SYNTH.tz;
  let out = '';
  lines.forEach((line, li) => {
    const y = SYNTH.Y0 - li * SYNTH.LEAD, Ycm = (CM[5] - y) / -CM[3];
    let X = SYNTH.X0 / CM[0];
    for (const frag of line.split(/(?<= )/)) {
      const codes = encode(font, frag);
      out += `q ${CM.join(' ')} cm BT /F1 ${SIZE} Tf ${TZ} Tz ${TC} Tc 1 0 0 -1 ${f6(X)} ${f6(Ycm)} Tm [${hex(codes)}]TJ ET Q\n`;
      X += codes.reduce((s, c) => s + ((font.widthOf(c) / 1000) * SIZE + TC) * (TZ / 100), 0);
    }
  });
  return out;
}
function tcContent(font, lines) {
  const { SIZE, TC } = SYNTH.tc;
  return lines.map((line, li) => `BT /F1 ${SIZE} Tf ${TC} Tc ${SYNTH.X0} ${f6(SYNTH.Y0 - li * SYNTH.LEAD)} Td [${hex(encode(font, line))}]TJ ET\n`).join('');
}

async function synth(srcPdf, outPdf, build) {
  const doc = await loadPdf(srcPdf);
  const page = doc.getPage(0);
  const font = pageFonts(page).get('F1');
  const content = build(font, doc, page);
  writePageContent(page, Buffer.from(content, 'latin1'));
  await savePdf(doc, outPdf);
}

// 거절용(영어 Times 폰트). y 700 한 줄.
const REFUSE = {
  // 뒤 글자 'is three days.' 가 폼 묶음 안(같은 기준선, 앞 글자 바로 뒤)
  form: (font, doc, page) => {
    const a = encode(font, 'The contract term ');
    const x = 56.8 + (widthOfText(font, a) / 1000) * 12;
    const form = doc.context.stream(`BT /F1 12 Tf ${f6(x)} 700 Td ${hex(encode(font, 'is three days.'))} Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 595.276, 841.861] });
    page.node.setXObject(PDFName.of('Fm0'), doc.context.register(form));
    return `BT /F1 12 Tf 56.8 700 Td ${hex(a)} Tj ET\n/Fm0 Do\n`;
  },
  // 'term' 을 자원에 없는 폰트 /F9 로 찍어, 그 뒤 글자의 위치를 알 수 없게 한다
  unknown: (font) => `BT /F1 12 Tf 56.8 700 Td ${hex(encode(font, 'The contract '))} Tj /F9 12 Tf <7465726d> Tj /F1 12 Tf ${hex(encode(font, ' is three days.'))} Tj ET\n`,
  // 같은 기준선의 두 칸: 'The contract term' | (틈) | 'three days.' (x 170)
  cols: (font) => `BT /F1 12 Tf 56.8 700 Td ${hex(encode(font, 'The contract term'))} Tj ET\nBT /F1 12 Tf 170 700 Td ${hex(encode(font, 'three days.'))} Tj ET\n`,
};

const fontCount = (p) => execFileSync('pdffonts', [p], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean).length;
const producerOf = (p) => (execFileSync('pdfinfo', [p], { encoding: 'utf8' }).match(/^Producer:\s*(.*)$/m)?.[1] ?? null);

export async function makeWidthFixtures() {
  const src = join(OUT_DIR, 'width-src');
  rmSync(src, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  mkdirSync(WIDTH_DIR, { recursive: true });
  const docs = widthDocs();
  const FONTCONFIG_FILE = process.env.FONTCONFIG_FILE ?? '/opt/homebrew/etc/fonts/fonts.conf';
  const lo = docs.filter((d) => d.route === 'lo').map((d) => { const p = join(src, `${d.name}.fodt`); writeFileSync(p, fodt(d.family, d.lines, d.align)); return p; });
  execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', WIDTH_DIR, ...lo], { stdio: 'ignore', env: { ...process.env, FONTCONFIG_FILE } });
  const CHROME = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const profile = join(OUT_DIR, `chrome-profile-width-${process.pid}`);
  for (const d of docs.filter((x) => x.route === 'chrome')) {
    const h = join(src, `${d.name}.html`);
    writeFileSync(h, html(d.family, d.lines));
    rmSync(profile, { recursive: true, force: true });
    execFileSync(CHROME, ['--headless', '--disable-gpu', `--user-data-dir=${profile}`, '--no-first-run', '--no-pdf-header-footer', `--print-to-pdf=${join(WIDTH_DIR, `${d.name}.pdf`)}`, `file://${h}`], { stdio: 'ignore' });
  }
  rmSync(profile, { recursive: true, force: true });
  const koFont = join(WIDTH_DIR, 'w-ko-nanumgothic-base.pdf'), enFont = join(WIDTH_DIR, 'w-en-times-base.pdf');
  const synthDocs = [];
  for (const v of ['base', 'wide', 'narrow']) {
    await synth(koFont, join(WIDTH_DIR, `w-tz-${v}.pdf`), (font) => tzContent(font, TEXTS.ko[v]));
    await synth(koFont, join(WIDTH_DIR, `w-tc-${v}.pdf`), (font) => tcContent(font, TEXTS.ko[v]));
    synthDocs.push({ name: `w-tz-${v}`, route: 'synth', fixture: 'tz', variant: v, lines: TEXTS.ko[v] }, { name: `w-tc-${v}`, route: 'synth', fixture: 'tc', variant: v, lines: TEXTS.ko[v] });
  }
  for (const [k, build] of Object.entries(REFUSE)) {
    await synth(enFont, join(WIDTH_DIR, `w-refuse-${k}.pdf`), build);
    synthDocs.push({ name: `w-refuse-${k}`, route: 'synth', fixture: `refuse-${k}`, variant: 'base' });
  }
  // 확인: 파일이 있고, 1A base 와 새 base 의 글자 원점이 같은가(같은 프로그램·판인지)
  let bad = 0;
  const rows = [];
  for (const d of [...docs, ...synthDocs]) {
    const p = join(WIDTH_DIR, `${d.name}.pdf`);
    if (!existsSync(p)) { bad++; rows.push({ ...d, error: '파일 없음' }); console.log(`BAD ${d.name} 파일 없음`); continue; }
    const row = { name: d.name, route: d.route, fixture: d.fixture, variant: d.variant, lines: d.lines, producer: producerOf(p), fonts: fontCount(p) };
    if (d.variant === 'base' && FIXTURES.some((f) => f.id === d.fixture)) row.vs1A = await compare1A(p, join(ROOT, 'spike/fixtures/pdf', `${d.fixture}.pdf`));
    rows.push(row);
    console.log(`ok  ${d.name.padEnd(34)} ${String(row.producer).padEnd(28)} 폰트 ${row.fonts}${row.vs1A ? ` | 1A base 대비 글자 ${row.vs1A.n}/${row.vs1A.n1A}, 최대 원점 차 ${row.vs1A.maxPt.toFixed(4)}pt` : ''}`);
  }
  writeFileSync(join(WIDTH_DIR, 'width-manifest.json'), JSON.stringify({ texts: TEXTS, synth: SYNTH, docs: rows }, null, 1) + '\n');
  return bad ? 1 : 0;
}

async function compare1A(p, p1A) {
  const glyphs = async (q) => extractPageRuns((await loadPdf(q)).getPage(0)).runs.flatMap((r) => r.glyphOrigins.map((o, k) => ({ o, t: r.glyphTexts[k] })));
  const a = await glyphs(p), b = await glyphs(p1A);
  let maxPt = a.length === b.length ? 0 : Infinity;
  if (a.length === b.length) a.forEach((g, k) => { maxPt = Math.max(maxPt, g.t === b[k].t ? Math.hypot(g.o[0] - b[k].o[0], g.o[1] - b[k].o[1]) : Infinity); });
  return { n: a.length, n1A: b.length, maxPt };
}
