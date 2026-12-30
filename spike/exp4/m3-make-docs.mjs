// M3: 이 PC 의 시스템 글꼴로 시험 문서를 새로 만든다(만든 글꼴 파일을 아는 "같은 파일" 양성 표본 + 새 글자 넣기의 정답).
// 사용: cd spike && node exp4/m3-make-docs.mjs
// 출력: spike/out/exp4/m3/docs/<id>.pdf, <id>-new.pdf(정답: 낱말을 바꿔 같은 프로그램으로 만든 것), docs.json(글꼴 파일·얼굴·sha256).
// 결과 PDF 에는 비자유 시스템 글꼴의 부분 집합이 들어간다 — spike/out/ 에만 두고 커밋하지 않는다.
// LibreOffice 는 spike/fixtures/make-fixtures.mjs 와 같은 방법(fodt → soffice --convert-to pdf, Homebrew fontconfig)으로 부른다.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { listSystemFaces, tildePath } from '../lib/sys-font-index.mjs';

const DOCS = join(OUT_DIR, 'exp4/m3/docs');
const SRC = join(OUT_DIR, 'exp4/m3/docs-src');
rmSync(DOCS, { recursive: true, force: true });
rmSync(SRC, { recursive: true, force: true });
mkdirSync(DOCS, { recursive: true });
mkdirSync(SRC, { recursive: true });

// spike/fixtures/make-fixtures.mjs 와 같은 문장(새 글자 '해지' 는 원본에 없다)
const KO = { base: ['계약 기간은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'Contract No. 2026-001'], new: ['계약 해지은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'Contract No. 2026-001'] };
const EN = { base: ['The contract term is three days.', 'Both parties act in good faith.', 'Contract No. 2026-001'], new: ['The contract JUMBO is three days.', 'Both parties act in good faith.', 'Contract No. 2026-001'] };

// 고정 목록(실행 전에 정함): 한글 시스템 글꼴 넷, 라틴 셋. ps = 기대하는 얼굴.
export const LO_DOCS = [
  { id: 'lo-applesdgothicneo', family: 'Apple SD Gothic Neo', ps: 'AppleSDGothicNeo-Regular', text: KO },
  { id: 'lo-applemyungjo', family: 'AppleMyungjo', ps: 'AppleMyungjo', text: KO },
  { id: 'lo-applegothic', family: 'AppleGothic', ps: 'AppleGothic', text: KO },
  { id: 'lo-arialunicode', family: 'Arial Unicode MS', ps: 'ArialUnicodeMS', text: KO },
  { id: 'lo-helvetica', family: 'Helvetica', ps: 'Helvetica', text: EN },
  { id: 'lo-arial', family: 'Arial', ps: 'ArialMT', text: EN },
  { id: 'lo-georgia', family: 'Georgia', ps: 'Georgia', text: EN },
];
export const QZ_DOCS = [
  { id: 'qz-applesdgothicneo', ps: 'AppleSDGothicNeo-Regular', text: KO },
  { id: 'qz-applemyungjo', ps: 'AppleMyungjo', text: KO },
  { id: 'qz-helvetica', ps: 'Helvetica', text: EN },
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fodt = (family, lines) => `<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
 xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
 xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
 xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
 xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"
 office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.text">
 <office:font-face-decls><style:font-face style:name="F" svg:font-family="'${family}'"/></office:font-face-decls>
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

const FONTCONFIG_FILE = process.env.FONTCONFIG_FILE ?? '/opt/homebrew/etc/fonts/fonts.conf';
const files = [];
for (const d of LO_DOCS) for (const [v, lines] of Object.entries(d.text)) {
  const p = join(SRC, `${v === 'base' ? d.id : `${d.id}-new`}.fodt`);
  writeFileSync(p, fodt(d.family, lines));
  files.push(p);
}
// 다른 측정이 같은 때 LibreOffice 를 띄워도 부딪치지 않게 사용자 설정 폴더를 따로 둔다.
execFileSync('soffice', [`-env:UserInstallation=file://${join(SRC, 'lo-profile')}`, '--headless', '--convert-to', 'pdf', '--outdir', DOCS, ...files], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, FONTCONFIG_FILE }, timeout: 300_000 });
for (const d of QZ_DOCS) for (const [v, lines] of Object.entries(d.text)) {
  execFileSync('swift', [join(ROOT, 'spike/exp4/m3-quartz-doc.swift'), join(DOCS, `${v === 'base' ? d.id : `${d.id}-new`}.pdf`), d.ps, ...lines], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 300_000 });
}

// 기록: 문서마다 기대 얼굴의 파일(fc-list)과 sha256. 같은 PS 이름이 여러 파일에 있으면 모두 적는다.
const faces = listSystemFaces();
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const rec = [...LO_DOCS.map((d) => ({ ...d, maker: 'LibreOffice' })), ...QZ_DOCS.map((d) => ({ ...d, maker: 'Quartz' }))].map((d) => ({
  id: d.id, maker: d.maker, ps: d.ps, lang: d.text === KO ? 'ko' : 'en',
  faces: faces.filter((f) => f.ps === d.ps).map((f) => ({ file: tildePath(f.file), index: f.index, sha256: sha(f.file) })),
}));
writeFileSync(join(DOCS, 'docs.json'), JSON.stringify(rec, null, 1));
console.log(execFileSync('sh', ['-c', `for f in "${DOCS}"/*.pdf; do echo "== $(basename "$f")"; pdffonts "$f" | tail -n +3; done`], { encoding: 'utf8' }));
