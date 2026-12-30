// Task 6 수정 2차 3: 표 칸 경계(overflow) 확인용 fixture. 실행: node spike/fixtures/table-fixture.mjs
// 두 칸짜리 표. 왼쪽 칸 글이 칸 폭을 거의 채우게 해서, 넓히는 편집이 오른쪽 세로 괘선을 넘게 한다.
//  - t-border: 칸 테두리 있음(세로 괘선) → 'three'→'thirteen' 은 overflow 로 거절되어야 함.
//  - t-gap: 테두리 없음, 왼쪽 칸 3.7cm 로 오른쪽 칸 글자와 틈이 1em 남짓(다른 구획) → 같은 편집이 overflow(다음 구획)로 거절되어야 함.
//  - t-noborder: 테두리 없음, 왼쪽 칸 3.6cm 로 틈이 1em 미만 → 내용만으로는 한 구획이라 가를 수 없음(알려진 한계, 첫 측정 뒤 추가한 설명).
//  - 좁히는 편집('three'→'tree')은 거절되지 않아야 함(대조). ('two' 는 글꼴 부분집합에 w 가 없어 glyph-missing — 첫 측정 뒤 바꿈)
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/targets.mjs';
import { CTX_DIR } from './context-fixtures.mjs';

const LEFT = 'Term is three days.', RIGHT = 'Signed by both parties.';
const doc = (border, col1) => `<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
 xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
 xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
 xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
 xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
 xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"
 office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.text">
 <office:font-face-decls><style:font-face style:name="F" svg:font-family="'Times New Roman'"/></office:font-face-decls>
 <office:automatic-styles>
  <style:style style:name="Tb" style:family="table"><style:table-properties style:width="9cm" table:align="left"/></style:style>
  <style:style style:name="C1" style:family="table-column"><style:table-column-properties style:column-width="${col1}cm"/></style:style>
  <style:style style:name="C2" style:family="table-column"><style:table-column-properties style:column-width="${(9 - col1).toFixed(1)}cm"/></style:style>
  <style:style style:name="Cell" style:family="table-cell"><style:table-cell-properties fo:padding="0.02cm" fo:border="${border ? '0.5pt solid #000000' : 'none'}"/></style:style>
  <style:style style:name="P1" style:family="paragraph"><style:text-properties style:font-name="F" fo:font-size="12pt"/></style:style>
 </office:automatic-styles>
 <office:body><office:text>
  <table:table table:name="T" table:style-name="Tb">
   <table:table-column table:style-name="C1"/><table:table-column table:style-name="C2"/>
   <table:table-row>
    <table:table-cell table:style-name="Cell"><text:p text:style-name="P1">${LEFT}</text:p></table:table-cell>
    <table:table-cell table:style-name="Cell"><text:p text:style-name="P1">${RIGHT}</text:p></table:table-cell>
   </table:table-row>
  </table:table>
 </office:text></office:body>
</office:document>
`;

export const TABLE_FIXTURES = ['t-border', 't-gap', 't-noborder'];
export function makeTableFixtures() {
  const src = join(OUT_DIR, 'table-src');
  rmSync(src, { recursive: true, force: true });
  mkdirSync(src, { recursive: true });
  const files = [];
  for (const [name, border, col1] of [['t-border', true, 3.6], ['t-gap', false, 3.7], ['t-noborder', false, 3.6]]) { const p = join(src, `c-${name}.fodt`); writeFileSync(p, doc(border, col1)); files.push(p); }
  const FONTCONFIG_FILE = process.env.FONTCONFIG_FILE ?? '/opt/homebrew/etc/fonts/fonts.conf';
  execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', CTX_DIR, ...files], { stdio: 'ignore', env: { ...process.env, FONTCONFIG_FILE } });
  let bad = 0;
  for (const n of TABLE_FIXTURES) { const ok = existsSync(join(CTX_DIR, `c-${n}.pdf`)); if (!ok) bad++; console.log(`${ok ? 'ok ' : 'BAD'} c-${n}.pdf`); }
  return bad;
}
if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = makeTableFixtures();
