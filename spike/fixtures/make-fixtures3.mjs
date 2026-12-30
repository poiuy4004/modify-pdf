// 1A-2 Task 3 Step 4 의 fixture 1종: Noto Sans KR(noto-cjk SubsetOTF, 내려받은 파일)로 LibreOffice 가 만든 PDF.
// 실행: node spike/fixtures/make-fixtures3.mjs  (먼저 spike/fixtures/fonts-ext.json 의 파일을 spike/out/fonts-ext/ 에 받아 둘 것)
// 문장과 문서 형식은 make-fixtures.mjs 의 한글 base/new 와 같다(그 파일은 import 하면 기존 fixture 를 다시 만들므로 틀을 옮겨 적음).
// 시스템을 건드리지 않으려고 fontconfig 설정·캐시와 LibreOffice 사용자 프로필을 spike/out/fixture3-src 아래에 따로 둔다.
// 폰트 폴더는 Noto Sans KR 정적판 폴더 하나만 넣는다(같은 이름의 Google Fonts 가변판이 섞이지 않게).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, OUT_DIR } from '../lib/targets.mjs';

export const FIXTURE3_DIR = join(ROOT, 'spike/fixtures/pdf3');
const FONT_DIR = join(OUT_DIR, 'fonts-ext/dl-noto-cjk');
const KO = {
  base: ['계약 기간은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'Contract No. 2026-001'],
  new: ['계약 해지은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'Contract No. 2026-001'],
};
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fodt = (family, lines) => `<?xml version="1.0" encoding="UTF-8"?>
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
   <style:paragraph-properties fo:text-align="start" fo:margin-bottom="0.3cm"/>
   <style:text-properties style:font-name="F" style:font-name-asian="F" style:font-name-complex="F"
    fo:font-size="12pt" style:font-size-asian="12pt" fo:language="ko" fo:country="KR"/>
  </style:style>
 </office:automatic-styles>
 <office:body><office:text>
${lines.map((l) => `  <text:p text:style-name="P1">${esc(l)}</text:p>`).join('\n')}
 </office:text></office:body>
</office:document>
`;

const src = join(OUT_DIR, 'fixture3-src');
rmSync(src, { recursive: true, force: true });
mkdirSync(join(src, 'fc-cache'), { recursive: true });
mkdirSync(FIXTURE3_DIR, { recursive: true });
const conf = join(src, 'fonts.conf');
writeFileSync(conf, `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">\n<fontconfig>\n  <dir>${FONT_DIR}</dir>\n  <cachedir>${join(src, 'fc-cache')}</cachedir>\n</fontconfig>\n`);
const env = { ...process.env, FONTCONFIG_FILE: conf, XDG_CACHE_HOME: join(src, 'xdg-cache') };
console.log(execFileSync('fc-list', [':family=Noto Sans KR', 'file', 'style'], { encoding: 'utf8', env }));
const files = Object.entries(KO).map(([variant, lines]) => {
  const p = join(src, `ko-notosanskr${variant === 'base' ? '' : `-${variant}`}.fodt`);
  writeFileSync(p, fodt('Noto Sans KR', lines));
  return p;
});
execFileSync('soffice', [`-env:UserInstallation=file://${join(src, 'lo-profile')}`, '--headless', '--convert-to', 'pdf', '--outdir', src, ...files], { stdio: 'inherit', env });
for (const f of files) {
  const name = f.split('/').pop().replace('.fodt', '.pdf');
  renameSync(join(src, name), join(FIXTURE3_DIR, name));
  console.log(execFileSync('pdffonts', [join(FIXTURE3_DIR, name)], { encoding: 'utf8' }));
}
