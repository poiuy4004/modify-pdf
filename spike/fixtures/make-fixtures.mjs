// LibreOffice로 시험용 PDF를 만든다. 실행: node spike/fixtures/make-fixtures.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURES, FIXTURE_DIR, OUT_DIR } from '../lib/targets.mjs';

const KO = {
  base: ['계약 기간은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'Contract No. 2026-001'],
  swap: ['약계 기간은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'Contract No. 2026-001'],
  new: ['계약 해지은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'Contract No. 2026-001'],
};
const EN = {
  base: ['The contract term is three days.', 'Both parties act in good faith.', 'Contract No. 2026-001'],
  swap: ['The contract mert is three days.', 'Both parties act in good faith.', 'Contract No. 2026-001'],
  new: ['The contract JUMBO is three days.', 'Both parties act in good faith.', 'Contract No. 2026-001'],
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

const src = join(OUT_DIR, 'fixture-src');
rmSync(src, { recursive: true, force: true });
mkdirSync(src, { recursive: true });
mkdirSync(FIXTURE_DIR, { recursive: true });

// LibreOffice가 번들 폰트만 보고 시스템 폰트(Nanum·Pretendard·Times New Roman)를 못 찾는 문제가 있어
// 시스템 fontconfig 설정을 명시한다. (이 PC: Homebrew fontconfig)
const FONTCONFIG_FILE = process.env.FONTCONFIG_FILE ?? '/opt/homebrew/etc/fonts/fonts.conf';
const convert = (files, filter = 'pdf') =>
  execFileSync('soffice', ['--headless', '--convert-to', filter, '--outdir', FIXTURE_DIR, ...files], {
    stdio: 'inherit',
    env: { ...process.env, FONTCONFIG_FILE },
  });

const plain = [];
for (const f of FIXTURES.filter((x) => !x.source)) {
  const text = f.id.startsWith('en-') ? EN : KO;
  for (const [variant, lines] of Object.entries(text)) {
    const name = variant === 'base' ? f.id : `${f.id}-${variant}`;
    const p = join(src, `${name}.fodt`);
    writeFileSync(p, fodt(f.family, lines));
    plain.push(p);
  }
}
convert(plain);

// 암호 문서 두 종류. LibreOffice의 PDF 내보내기 옵션을 JSON으로 넘긴다.
const opt = (o) => `pdf:writer_pdf_Export:${JSON.stringify(o)}`;
const bool = (v) => ({ type: 'boolean', value: String(v) });
const str = (v) => ({ type: 'string', value: v });
const openSrc = join(src, 'ko-nanumgothic-open.fodt');
const restrictedSrc = join(src, 'ko-nanumgothic-restricted.fodt');
writeFileSync(openSrc, fodt('Nanum Gothic', KO.base));
writeFileSync(restrictedSrc, fodt('Nanum Gothic', KO.base));
convert([openSrc], opt({ EncryptFile: bool(true), DocumentOpenPassword: str('test1234') }));
convert([restrictedSrc], opt({ RestrictPermissions: bool(true), PermissionPassword: str('owner1234'), Changes: { type: 'long', value: '0' } }));

// Chrome(headless)로 만든 시험용 PDF: 2바이트 코드를 쓰는 합성 폰트(Type0) 경로를 실험 대상에 넣기 위함.
const CHROME = process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const html = (family, lines) => `<!doctype html>
<html><head><meta charset="utf-8"><style>
@page { size: A4; margin: 2cm; }
body { font-family: '${family}'; font-size: 12pt; }
</style></head><body>
${lines.map((l) => `<p>${esc(l)}</p>`).join('\n')}
</body></html>
`;
const profile = join(OUT_DIR, 'chrome-profile');
rmSync(profile, { recursive: true, force: true });
for (const f of FIXTURES.filter((x) => x.source === 'chrome')) {
  for (const [variant, lines] of Object.entries(KO)) {
    const name = variant === 'base' ? f.id : `${f.id}-${variant}`;
    const htmlPath = join(src, `${name}.html`);
    writeFileSync(htmlPath, html(f.family, lines));
    execFileSync(CHROME, [
      '--headless', '--disable-gpu', `--user-data-dir=${profile}`,
      '--no-pdf-header-footer', `--print-to-pdf=${join(FIXTURE_DIR, `${name}.pdf`)}`,
      `file://${htmlPath}`,
    ], { stdio: 'inherit' });
  }
}
