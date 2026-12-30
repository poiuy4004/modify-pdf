// 1A-2 Task 3 수정 1차의 fixture: 검증 글꼴 집안(B4)과 "실제로 다른 글자 넣기"(C)용 PDF 를 LibreOffice 로 만든다.
// 실행: node spike/fixtures/make-fixtures4.mjs [id …]  (id 를 주면 그 fixture 만 만든다 — 이미 커밋된 것을 다시 만들지 않도록. 먼저 spike/fixtures/fonts-ext.json 의 파일을 spike/out/fonts-ext/ 에 받아 둘 것)
// make-fixtures3.mjs 와 같은 방법: fixture 마다 그 폰트 파일 하나만 든 폴더를 전용 fontconfig 로 보이게 하고(이 PC 에 설치하지 않음),
// LibreOffice 사용자 프로필도 spike/out/fixture4-src 아래에 따로 둔다. 문서 틀은 make-fixtures3.mjs 와 같다(그 파일은 import 하면
// 이미 커밋된 fixture 를 다시 만들므로 틀을 옮겨 적음).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, renameSync, copyFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { ROOT, OUT_DIR } from '../lib/targets.mjs';
import { ext } from '../lib/exp12-candidates.mjs';

export const FIXTURE4_DIR = join(ROOT, 'spike/fixtures/pdf4');
const KO = {
  base: ['계약 기간은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'Contract No. 2026-001'],
  new: ['계약 해지은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'Contract No. 2026-001'],
};
// C: 원래 문서에 없는 라틴 글자(t, 2, C, c, r, a)를 새로 넣는다 — 바꿀 낱말 'Hello' 는 줄 끝(뒤에 글자 없음).
const LAT = {
  base: ['계약 기간은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'No. 1999 Hello'],
  new: ['계약 기간은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'No. 1999 Contract2'],
};
export const FIXTURES4 = [
  { id: 'ko-notoserifkr', font: 'noto-cjk-notoserifkr-regular', family: 'Noto Serif KR', text: KO },
  { id: 'ko-ibmplexsanskr', font: 'ibm-plex-sans-kr-1.1.0-otf-regular', family: 'IBM Plex Sans KR', text: KO },
  { id: 'ko-suit', font: 'suit-2.0.5-otf-regular', family: 'SUIT', text: KO },
  { id: 'lat-notosanskr', font: 'noto-cjk-notosanskr-regular', family: 'Noto Sans KR', text: LAT },
  { id: 'lat-pretendard', font: 'pretendard-1.3.9-otf-regular', family: 'Pretendard', text: LAT },
  // 수정 2차: 판을 맞춘 Noto Serif KR 2.003(Source Han Serif 2.003R 과 같은 판).
  { id: 'ko-notoserifkr2003', font: 'noto-serif-kr-2.003-regular', family: 'Noto Serif KR', text: KO },
];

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

if (process.argv[1] === new URL(import.meta.url).pathname) {
  mkdirSync(FIXTURE4_DIR, { recursive: true });
  const only = process.argv.slice(2);
  for (const f of FIXTURES4.filter((x) => !only.length || only.includes(x.id))) {
    const src = join(OUT_DIR, 'fixture4-src', f.id);
    rmSync(src, { recursive: true, force: true });
    mkdirSync(join(src, 'fonts'), { recursive: true });
    mkdirSync(join(src, 'fc-cache'), { recursive: true });
    const file = ext(f.font).file; // sha256 대조 포함
    copyFileSync(file, join(src, 'fonts', basename(file)));
    const conf = join(src, 'fonts.conf');
    writeFileSync(conf, `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">\n<fontconfig>\n  <dir>${join(src, 'fonts')}</dir>\n  <cachedir>${join(src, 'fc-cache')}</cachedir>\n</fontconfig>\n`);
    const env = { ...process.env, FONTCONFIG_FILE: conf, XDG_CACHE_HOME: join(src, 'xdg-cache') };
    console.log(`[${f.id}] ${execFileSync('fc-list', ['', 'family', 'file'], { encoding: 'utf8', env }).trim()}`);
    const files = Object.entries(f.text).map(([variant, lines]) => {
      const p = join(src, `${f.id}${variant === 'base' ? '' : `-${variant}`}.fodt`);
      writeFileSync(p, fodt(f.family, lines));
      return p;
    });
    execFileSync('soffice', [`-env:UserInstallation=file://${join(src, 'lo-profile')}`, '--headless', '--convert-to', 'pdf', '--outdir', src, ...files], { stdio: 'inherit', env });
    for (const p of files) {
      const name = basename(p).replace('.fodt', '.pdf');
      renameSync(join(src, name), join(FIXTURE4_DIR, name));
      console.log(execFileSync('pdffonts', [join(FIXTURE4_DIR, name)], { encoding: 'utf8' }));
    }
  }
}
