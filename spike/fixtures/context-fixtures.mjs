// Task 6 수정 1차 B·C: 맥락이 있는 줄의 정답 fixture(LibreOffice 26.8.1.1 이 다시 조판). 실행: node spike/fixtures/context-fixtures.mjs
// 결과: spike/fixtures/pdf2/c-*.pdf, 목록 spike/fixtures/pdf2/context-manifest.json. 원고(.fodt)는 spike/out/context-src/.
// 문단은 [조각] 배열로 적는다. 조각 = 문자열(보통 글) 또는 { t, s }(s = 아래 SPAN 스타일 이름) 또는 { t, href }(링크).
//  B1 sup   : 위첨자(text-position super 58%)가 낀 줄. 변형 base / narrow(contract→pact, 첨자가 편집 뒤) /
//             wide(three→thirteen, 첨자가 편집 앞). sub 는 아래첨자 같은 짜임.
//  B2 dec-* : 밑줄(u)·취소선(strike)·형광(hl)·링크(href). 거절 기대만 있고, 특이성 확인용(장식이 편집 앞) 변형만 정답이 있다.
//  B3 al-*  : 같은 두 줄 넘는 문단을 왼쪽(start)·오른쪽(end)·가운데(center)·양쪽(justify) 정렬로. 변형 base / wide / narrow.
//  C2 ls-* / sc-* : 자간(fo:letter-spacing 0.05cm)·글자 장평(style:text-scale 80%) 줄. 한국어(나눔고딕)·영어(Times). base / wide / narrow.
//             LibreOffice 가 이것을 내용 스트림에 어떻게 적는지(Tz·Tc 인지, Tm 배율·TJ 숫자인지)는 이 스크립트가 끝에 적어 둔다.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';

export const CTX_DIR = join(ROOT, 'spike/fixtures/pdf2');
const SPAN = {
  sup: '<style:text-properties style:text-position="super 58%"/>',
  sub: '<style:text-properties style:text-position="sub 58%"/>',
  u: '<style:text-properties style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"/>',
  strike: '<style:text-properties style:text-line-through-style="solid"/>',
  hl: '<style:text-properties fo:background-color="#ffff00"/>',
};
const LONG = (w) => `The contract term is ${w} days and both parties act in good faith while the agreement remains in force, and any notice under it must be given in writing to the other party at its registered address.`;
const LONGP = (w) => `The ${w} term is three days and both parties act in good faith while the agreement remains in force, and any notice under it must be given in writing to the other party at its registered address.`;
const EN2 = 'Both parties act in good faith.';
const KO = ['계약 기간은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.'];
const KOW = ['계약 기간은 30일 이내로 한다.', KO[1]], KON = ['계약 기간은 3일 내로 한다.', KO[1]];
const EN = ['The contract term is three days.', EN2], ENW = ['The contract term is thirteen days.', EN2], ENN = ['The pact term is three days.', EN2];

// { id, family, align, para: (style) 문단 목록, variants: { 이름: 문단 목록 } }
export function contextDocs() {
  const T = 'Times New Roman';
  const docs = [];
  const d = (id, family, variants, extra = {}) => docs.push({ id, family, variants, ...extra });
  d('sup', T, {
    base: [['The contract', { t: '2', s: 'sup' }, ' term is three days.'], [EN2]],
    narrow: [['The pact', { t: '2', s: 'sup' }, ' term is three days.'], [EN2]],
    wide: [['The contract', { t: '2', s: 'sup' }, ' term is thirteen days.'], [EN2]],
  });
  d('sub', T, {
    base: [['The contract', { t: '2', s: 'sub' }, ' term is three days.'], [EN2]],
    narrow: [['The pact', { t: '2', s: 'sub' }, ' term is three days.'], [EN2]],
  });
  d('dec-u-in', T, { base: [['The ', { t: 'contract', s: 'u' }, ' term is three days.'], [EN2]], wide: [['The ', { t: 'contract', s: 'u' }, ' term is thirteen days.'], [EN2]] });
  d('dec-u-after', T, { base: [['The contract term is ', { t: 'three', s: 'u' }, ' days.'], [EN2]] });
  d('dec-strike-after', T, { base: [['The contract ', { t: 'term', s: 'strike' }, ' is three days.'], [EN2]] });
  d('dec-hl-after', T, { base: [['The contract term is three ', { t: 'days', s: 'hl' }, '.'], [EN2]] });
  d('dec-link-after', T, { base: [['The contract term is ', { t: 'three', href: 'https://example.invalid/' }, ' days.'], [EN2]] });
  for (const align of ['start', 'end', 'center', 'justify']) {
    d(`al-${align}`, T, { base: [[LONG('three')]], wide: [[LONG('thirteen')]], narrow: [[LONGP('pact')]] }, { align });
  }
  for (const [kind, prop] of [['ls', 'fo:letter-spacing="0.05cm"'], ['sc', 'style:text-scale="80%"']]) {
    d(`${kind}-ko`, 'Nanum Gothic', { base: KO.map((l) => [l]), wide: KOW.map((l) => [l]), narrow: KON.map((l) => [l]) }, { paraProps: prop });
    d(`${kind}-en`, T, { base: EN.map((l) => [l]), wide: ENW.map((l) => [l]), narrow: ENN.map((l) => [l]) }, { paraProps: prop });
  }
  return docs;
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const piece = (p) => (typeof p === 'string' ? esc(p) : p.href ? `<text:a xlink:type="simple" xlink:href="${p.href}">${esc(p.t)}</text:a>` : `<text:span text:style-name="${p.s}">${esc(p.t)}</text:span>`);
export const fodt = (doc, paras) => `<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
 xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
 xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
 xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
 xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"
 xmlns:xlink="http://www.w3.org/1999/xlink"
 office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.text">
 <office:font-face-decls><style:font-face style:name="F" svg:font-family="'${doc.family}'"/></office:font-face-decls>
 <office:automatic-styles>
  <style:style style:name="P1" style:family="paragraph">
   <style:paragraph-properties fo:text-align="${doc.align ?? 'start'}" fo:margin-bottom="0.3cm"/>
   <style:text-properties style:font-name="F" style:font-name-asian="F" style:font-name-complex="F"
    fo:font-size="12pt" style:font-size-asian="12pt" fo:language="ko" fo:country="KR" ${doc.paraProps ?? ''}/>
  </style:style>
${Object.entries(SPAN).map(([k, v]) => `  <style:style style:name="${k}" style:family="text">${v}</style:style>`).join('\n')}
 </office:automatic-styles>
 <office:body><office:text>
${paras.map((p) => `  <text:p text:style-name="P1">${p.map(piece).join('')}</text:p>`).join('\n')}
 </office:text></office:body>
</office:document>
`;

// 내용 스트림이 쓰는 글자 명령 종류(C2 확인용)
async function opKinds(pdf) {
  const doc = await loadPdf(pdf);
  const ops = parseContent(readPageContent(doc.getPage(0))).ops;
  const c = {};
  for (const o of ops) if (['Tz', 'Tc', 'Tw', 'Ts', 'Tm', 'TJ', 'Tj', 're', 'f', 'S', 'cm'].includes(o.op)) c[o.op] = (c[o.op] ?? 0) + 1;
  const tm = ops.filter((o) => o.op === 'Tm').map((o) => o.operands.slice(0, 4).map((x) => +x.v.toFixed(4)).join(' '));
  const tjNums = ops.filter((o) => o.op === 'TJ').flatMap((o) => o.operands[0].items.filter((i) => i.t === 'num').map((i) => i.v));
  return { ops: c, tmLinear: [...new Set(tm)], tjNums: tjNums.length, tjNumSample: tjNums.slice(0, 12) };
}

export async function makeContextFixtures() {
  const src = join(OUT_DIR, 'context-src');
  rmSync(src, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  const files = [];
  const rows = [];
  for (const doc of contextDocs()) for (const [v, paras] of Object.entries(doc.variants)) {
    const name = `c-${doc.id}-${v}`;
    const p = join(src, `${name}.fodt`);
    writeFileSync(p, fodt(doc, paras));
    files.push(p);
    rows.push({ name, id: doc.id, variant: v, family: doc.family, align: doc.align ?? 'start', paraProps: doc.paraProps ?? null, text: paras.map((x) => x.map((y) => (typeof y === 'string' ? y : y.t)).join('')) });
  }
  const FONTCONFIG_FILE = process.env.FONTCONFIG_FILE ?? '/opt/homebrew/etc/fonts/fonts.conf';
  execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', CTX_DIR, ...files], { stdio: 'ignore', env: { ...process.env, FONTCONFIG_FILE } });
  let bad = 0;
  for (const r of rows) {
    const pdf = join(CTX_DIR, `${r.name}.pdf`);
    if (!existsSync(pdf)) { bad++; r.error = '파일 없음'; console.log(`BAD ${r.name}`); continue; }
    r.producer = execFileSync('pdfinfo', [pdf], { encoding: 'utf8' }).match(/^Producer:\s*(.*)$/m)?.[1] ?? null;
    r.content = await opKinds(pdf);
    console.log(`ok  ${r.name.padEnd(26)} ${r.producer} | ${JSON.stringify(r.content.ops)} Tm 선형부 ${JSON.stringify(r.content.tmLinear)} TJ 숫자 ${r.content.tjNums}`);
  }
  writeFileSync(join(CTX_DIR, 'context-manifest.json'), JSON.stringify(rows, null, 1) + '\n');
  return bad ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = await makeContextFixtures();
