# 1A단계: 텍스트 수정 사전 검증 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `@cantoo/pdf-lib` + `@cantoo/fontkit` + 직접 만든 내용 명령 편집기 조합으로 "기존 글자를 같은 폰트로 바꿔 저장"이 실제 한국어·영문 PDF에서 되는지, 본 개발 전에 실험으로 판정한다.

**Architecture:** `spike/` 폴더에 Node 실험 스크립트를 둔다. 공용 모듈(`spike/lib/`)이 내용 명령 읽기·쓰기, 폰트 정보 해석, 글자 위치 계산, 그림 비교를 맡고, 실험 스크립트(`spike/exp/`)가 스펙 4.1의 7개 항목을 하나씩 판정한다. 판정은 독립된 도구(poppler, PDF.js, macOS 표시 엔진)와 LibreOffice가 만든 정답 PDF로 한다.

**Tech Stack:** Node 26 (ESM, `node:test`), `@cantoo/pdf-lib` 2.11.1, `@cantoo/fontkit` 2.0.12, `pdfjs-dist` 6.5.438, poppler(`pdftoppm`·`pdftotext`·`pdffonts`·`pdfinfo`), LibreOffice(`soffice`), `fc-list`, `qlmanage`.

**Spec:** `docs/superpowers/specs/2026-12-03-pdf-editor-design.md` (4.1 사전 검증)

## Global Constraints

- 이 계획의 코드는 **버리는 코드**다. 제품(`src/`)에 넣지 않는다. 결과 보고서만 남긴다.
- 라이브러리는 위 세 개를 정확히 그 버전으로만 설치한다. 다른 패키지를 추가하지 않는다. 필요해 보이면 멈추고 사용자에게 묻는다.
- **통과 기준은 바꾸지 않는다.** 실험 코드는 PDF의 실제 모습에 맞춰 고쳐도 되지만, 기준을 낮춰 통과시키지 않는다. 기준을 못 넘으면 실패로 기록한다.
- 실행 결과만 근거로 판정한다. 실행하지 않은 항목은 "확인하지 못함"으로 적는다.
- `samples/`의 실제 PDF와 `spike/out/`의 산출물은 커밋하지 않는다. `samples/`가 비어 있으면 그 사실을 보고서에 적고 fixture만으로 진행한다.
- 실제 샘플과 그 내용은 외부로 보내지 않는다.
- 코드 주석·문서·커밋 메시지는 한국어, 식별자는 영어.
- 모든 명령은 저장소 루트에서 실행한다.
- 라이브러리 API가 이 계획과 다르게 동작하면 추측으로 고치지 말고 `spike/node_modules/<패키지>`의 타입 정의(`.d.ts`)와 소스를 읽어 맞춘다.

이 계획을 쓰며 설치본의 타입 정의로 확인한 API (2026-12-03):
- `PDFDocument.load(bytes, { password?, ignoreEncryption? })`, `doc.save({ rewrite: true })`(변경분 덧붙이기를 끄고 전체를 다시 쓴다), `doc.encrypt({ userPassword?, ownerPassword?, permissions? })`, `doc.registerFontkit(fontkit)`, `doc.embedFont(bytes, { subset, postscriptName })`, `font.encodeText(text): PDFHexString`, `font.ref`
- `page.node.Contents(): PDFStream | PDFArray | undefined`, `page.node.Resources(): PDFDict | undefined`, `page.node.get(PDFName)`, `page.node.set(PDFName, obj)`
- `context.lookup(ref, Type)`, `context.register(obj): PDFRef`, `context.delete(ref)`, `context.flateStream(bytes): PDFRawStream`, `context.enumerateIndirectObjects()`
- `decodePDFRawStream(rawStream).decode(): Uint8Array`
- `PDFName.of('X')`, `name.decodeText()`는 `"X"`, `name.asString()`은 `"/X"`
- fontkit: `create(buffer): Font | FontCollection`, `collection.fonts`, `font.postscriptName`, `font.unitsPerEm`, `font.glyphForCodePoint(cp)`, `font.getGlyph(gid)`, `glyph.advanceWidth`, `glyph.path.commands`
- pdfjs-dist: `getDocument({ data, password, cMapUrl, standardFontDataUrl, wasmUrl })`, `page.getTextContent()`의 항목은 `{ str, transform, width, height, fontName }`, `page.render({ canvas, viewport })`
- `pdftoppm -r <dpi> -f N -l N -singlefile in.pdf prefix`는 `prefix.ppm`을 만든다

## 파일 구조

```
spike/
  package.json                 실험 전용 의존성
  fixtures/
    make-fixtures.mjs          LibreOffice로 시험용 PDF를 만든다
    pdf/                       만들어진 PDF (커밋한다. 재현 기준이므로)
  lib/
    content-stream.mjs         내용 명령을 읽고(parse) 쓴다(serialize). 손대지 않은 부분은 원문 바이트를 그대로 낸다
    content-stream.test.mjs
    pdf-io.mjs                 pdf-lib로 쪽 내용을 꺼내고 바꿔 넣는다
    font-info.mjs              쪽의 폰트 사전을 해석한다: 종류, 글자 대응표, 글자 폭, 폰트 프로그램
    font-info.test.mjs
    text-run.mjs               내용 명령을 따라가며 글자 조각의 글자·위치를 계산한다
    text-run.test.mjs
    edit.mjs                   글자 조각의 글자를 바꾼다(기존 폰트 / 추가 폰트)
    render.mjs                 pdftoppm으로 그림을 만들고 화소를 비교한다
    targets.mjs                실험 대상 PDF 목록과 시스템 폰트 파일 찾기
  exp/
    exp1-inventory.mjs         항목 2: 폰트 종류·대응표 유무 조사
    exp2-roundtrip.mjs         읽고 그대로 다시 써도 그림이 같은가
    exp3-positions.mjs         항목 2: 위치 계산이 PDF.js와 일치하는가
    exp4-replace-existing.mjs  항목 1
    exp5-add-font.mjs          항목 3
    exp6-font-identity.mjs     항목 4
    exp7-deleted-content.mjs   항목 5
    exp8-encryption.mjs        항목 6
    exp9-viewers.mjs           항목 7 (macOS 표시 엔진)
    pdfjs-view.html            항목 7 (PDF.js 화면 표시)
  out/                         산출물 (커밋하지 않는다)
docs/superpowers/spike/2026-12-03-stage1a-results.md   결과 보고서
```

---

### Task 1: 실험 환경과 시험용 PDF

**Files:**
- Create: `spike/package.json`, `spike/fixtures/make-fixtures.mjs`, `spike/lib/targets.mjs`
- Modify: `.gitignore`
- Create(생성물): `spike/fixtures/pdf/*.pdf`

**Interfaces:**
- Produces:
  - `FIXTURES`: `{ id, family, style, ps }[]` — 시험용 폰트 목록
  - `findFontFile(family: string, style: string): string` — 시스템 폰트 파일 경로
  - `listTargets(): { name: string, path: string, kind: 'fixture' | 'sample' }[]`
  - fixture 파일 이름: `<id>.pdf`(원문), `<id>-swap.pdf`(정답: 기존 글자만으로 바꾼 것), `<id>-new.pdf`(정답: 새 글자가 들어간 것), `ko-nanumgothic-open.pdf`(열기 암호 `test1234`), `ko-nanumgothic-restricted.pdf`(권한 암호 `owner1234`, 편집 제한)

- [ ] **Step 1: 의존성 설치**

`spike/package.json`:

```json
{
  "name": "modifypdf-spike",
  "private": true,
  "type": "module",
  "dependencies": {
    "@cantoo/fontkit": "2.0.12",
    "@cantoo/pdf-lib": "2.11.1",
    "pdfjs-dist": "6.5.438"
  }
}
```

`.gitignore`에 두 줄을 더한다:

```
spike/out/
spike/node_modules/
```

Run: `npm install --prefix spike --ignore-scripts`
Expected: 오류 없이 끝나고 `spike/node_modules/@cantoo/pdf-lib/package.json`의 `version`이 `2.11.1`.

- [ ] **Step 2: 대상 목록과 폰트 찾기 모듈**

`spike/lib/targets.mjs`:

```js
// 실험 대상 PDF 목록과 시스템 폰트 파일 찾기.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = new URL('../..', import.meta.url).pathname;
export const FIXTURE_DIR = join(ROOT, 'spike/fixtures/pdf');
export const SAMPLE_DIR = join(ROOT, 'samples');
export const OUT_DIR = join(ROOT, 'spike/out');

// ps는 폰트 묶음(.ttc) 안에서 고를 PostScript 이름. Step 4에서 실제 값으로 확정한다.
export const FIXTURES = [
  { id: 'ko-nanumgothic', family: 'Nanum Gothic', style: 'Regular', ps: 'NanumGothic' },
  { id: 'ko-nanummyeongjo', family: 'Nanum Myeongjo', style: 'Regular', ps: 'NanumMyeongjo' },
  { id: 'ko-pretendard', family: 'Pretendard', style: 'Regular', ps: 'Pretendard-Regular' },
  { id: 'en-times', family: 'Times New Roman', style: 'Regular', ps: 'TimesNewRomanPSMT' },
];

export function findFontFile(family, style) {
  const out = execFileSync('fc-list', [`:family=${family}:style=${style}`, 'file'], { encoding: 'utf8' });
  const first = out.split('\n').map((l) => l.replace(/:\s*$/, '').trim()).find(Boolean);
  if (!first) throw new Error(`폰트 파일을 찾지 못함: ${family} ${style}`);
  return first;
}

export function listTargets() {
  const pick = (dir, kind) =>
    existsSync(dir)
      ? readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.pdf')).sort()
          .map((f) => ({ name: f, path: join(dir, f), kind }))
      : [];
  return [...pick(FIXTURE_DIR, 'fixture'), ...pick(SAMPLE_DIR, 'sample')];
}
```

- [ ] **Step 3: 시험용 PDF 생성 스크립트**

원문 세 줄과, 같은 문서를 "처음부터 고친 내용으로" 만든 정답 두 벌을 LibreOffice로 만든다. 정답 PDF는 뒤 실험에서 우리 결과와 화소 단위로 비교한다.

`spike/fixtures/make-fixtures.mjs`:

```js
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

const convert = (files, filter = 'pdf') =>
  execFileSync('soffice', ['--headless', '--convert-to', filter, '--outdir', FIXTURE_DIR, ...files], { stdio: 'inherit' });

const plain = [];
for (const f of FIXTURES) {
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
```

Run: `node spike/fixtures/make-fixtures.mjs && ls spike/fixtures/pdf`
Expected: `ko-nanumgothic.pdf`, `ko-nanumgothic-swap.pdf`, `ko-nanumgothic-new.pdf` 등 12개와 `ko-nanumgothic-open.pdf`, `ko-nanumgothic-restricted.pdf`, 모두 14개.

- [ ] **Step 4: 만들어진 PDF가 의도대로인지 확인**

Run:

```bash
for f in spike/fixtures/pdf/*.pdf; do echo "== $f"; pdffonts "$f" 2>&1 | tail -n +3; done
pdftotext spike/fixtures/pdf/ko-nanumgothic.pdf - | head -3
pdfinfo spike/fixtures/pdf/ko-nanumgothic-open.pdf 2>&1 | head -3
pdfinfo spike/fixtures/pdf/ko-nanumgothic-restricted.pdf | grep Encrypted
fc-list ':family=Nanum Gothic:style=Regular' file
```

Expected:
- 각 PDF의 폰트 이름이 의도한 폰트이고(`ABCDEF+NanumGothic` 꼴), `emb` 열이 `yes`, `sub` 열이 `yes`.
- `pdftotext`가 원문 세 줄을 낸다.
- `-open.pdf`는 암호 없이 `pdfinfo`가 `Incorrect password` 오류를 낸다.
- `-restricted.pdf`는 `Encrypted: yes (print:... change:no ...)`.

의도와 다르면:
- 폰트가 다른 것으로 바뀌어 들어갔으면(LibreOffice가 폰트를 못 찾은 경우) `fc-list`로 실제 family 이름을 확인해 `FIXTURES`의 `family`를 고치고 다시 만든다.
- 암호 PDF가 암호화되지 않았으면(LibreOffice가 JSON 옵션을 받지 않은 경우) 아래 대체 스크립트로 두 파일을 다시 만든다. 이 경우 "다른 프로그램이 암호화한 문서"는 확인하지 못한 것으로 보고서에 기록한다.

`spike/fixtures/make-encrypted-fallback.mjs` (LibreOffice가 암호화하지 못했을 때만 만든다):

```js
// pdf-lib로 암호 문서 두 종류를 만든다. LibreOffice 암호화가 되지 않았을 때의 대체 수단.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { FIXTURE_DIR } from '../lib/targets.mjs';

const base = readFileSync(join(FIXTURE_DIR, 'ko-nanumgothic.pdf'));
const make = async (name, security) => {
  const doc = await PDFDocument.load(base);
  doc.encrypt(security);
  writeFileSync(join(FIXTURE_DIR, name), await doc.save({ rewrite: true }));
};
await make('ko-nanumgothic-open.pdf', { userPassword: 'test1234', ownerPassword: 'test1234' });
await make('ko-nanumgothic-restricted.pdf', { ownerPassword: 'owner1234', permissions: { modifying: false } });
```

Run: `node spike/fixtures/make-encrypted-fallback.mjs` 뒤 위의 `pdfinfo` 두 줄을 다시 실행해 암호화 여부를 확인한다.

그리고 `FIXTURES`의 `ps` 값을 실제 PostScript 이름으로 확정한다:

`spike/fixtures/print-ps-names.mjs`:

```js
// 시험용 폰트 파일의 경로와 PostScript 이름을 출력한다.
import { readFileSync } from 'node:fs';
import * as fontkit from '@cantoo/fontkit';
import { FIXTURES, findFontFile } from '../lib/targets.mjs';

for (const f of FIXTURES) {
  const file = findFontFile(f.family, f.style);
  const font = fontkit.create(readFileSync(file));
  console.log(f.id, file, (font.fonts ?? [font]).map((x) => x.postscriptName));
}
```

Run: `node spike/fixtures/print-ps-names.mjs`
Expected: fixture마다 폰트 파일 경로와 PostScript 이름 목록이 나온다. `FIXTURES`의 `ps`가 그 목록에 없으면 목록의 Regular 이름으로 고친다.

- [ ] **Step 5: 커밋**

```bash
git add .gitignore spike/package.json spike/package-lock.json spike/fixtures spike/lib/targets.mjs
git commit -m "사전 검증 환경과 시험용 PDF 추가"
```

---

### Task 2: 내용 명령 읽기·쓰기 모듈

PDF 쪽의 내용은 `피연산자… 연산자` 형태의 명령이 이어진 바이트열이다(예: `/F1 12 Tf`, `<0001> Tj`). 이 모듈은 그것을 명령 목록으로 읽고, 다시 바이트로 쓴다. **손대지 않은 명령은 원문 바이트를 그대로 내보내는 것**이 핵심이다. 그래야 수정하지 않은 부분이 변하지 않는다.

**Files:**
- Create: `spike/lib/content-stream.mjs`
- Test: `spike/lib/content-stream.test.mjs`

**Interfaces:**
- Produces:
  - `parseContent(bytes: Uint8Array): { ops: Op[], source: Uint8Array }`
  - `serializeContent(parsed): Buffer`
  - `Op = { op: string, operands: Tok[], start?: number, end?: number, dirty?: boolean, removed?: boolean }`
  - `Tok = { t: 'num', v: number, src?: string } | { t: 'name', v: string } | { t: 'str', bytes: Uint8Array } | { t: 'arr', items: Tok[] } | { t: 'dict', raw: string }`
  - 새 명령은 `start` 없이 `ops`에 끼워 넣는다. 기존 명령을 고치면 `dirty = true`, 지우면 `removed = true`.

- [ ] **Step 1: 실패하는 테스트 작성**

`spike/lib/content-stream.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContent, serializeContent } from './content-stream.mjs';

const bytes = (s) => new Uint8Array(Buffer.from(s, 'latin1'));
const text = (b) => Buffer.from(b).toString('latin1');

test('손대지 않으면 원문 바이트가 그대로 나온다', () => {
  // 주석 부분은 1바이트 문자만 쓴다(이 테스트는 바이트를 latin1 문자열로 비교한다).
  const src = 'q 1 0 0 1 56.8 700 cm\nBT /F1 12 Tf % comment (Tj)\n[<0001> -20 (a\\(b\\)c)] TJ\nET Q\n';
  assert.equal(text(serializeContent(parseContent(bytes(src)))), src);
});

test('명령과 피연산자를 읽는다', () => {
  const { ops } = parseContent(bytes('/F1 12 Tf <00410042> Tj [(A) -5.5 (B)] TJ'));
  assert.deepEqual(ops.map((o) => o.op), ['Tf', 'Tj', 'TJ']);
  assert.deepEqual(ops[0].operands, [{ t: 'name', v: 'F1' }, { t: 'num', v: 12, src: '12' }]);
  assert.deepEqual([...ops[1].operands[0].bytes], [0x00, 0x41, 0x00, 0x42]);
  assert.equal(ops[2].operands[0].items[1].v, -5.5);
});

test('문자열의 이스케이프와 중첩 괄호를 푼다', () => {
  const { ops } = parseContent(bytes('(a\\(b\\)\\\\ \\101 (x)) Tj'));
  assert.equal(text(ops[0].operands[0].bytes), 'a(b)\\ A (x)');
});

test('인라인 이미지는 원문 그대로 한 명령으로 둔다', () => {
  const src = 'q BI /W 1 /H 1 /BPC 8 /CS /G ID \x00Tj\xff EI Q';
  const parsed = parseContent(bytes(src));
  assert.deepEqual(parsed.ops.map((o) => o.op), ['q', 'BI', 'Q']);
  assert.equal(text(serializeContent(parsed)), src);
});

test('고친 명령만 다시 쓰고 나머지는 원문을 유지한다', () => {
  const parsed = parseContent(bytes('BT /F1 12 Tf\n(AB) Tj\nET'));
  const tj = parsed.ops[2];
  tj.operands = [{ t: 'str', bytes: Uint8Array.from([0x43, 0x44]) }];
  tj.dirty = true;
  assert.equal(text(serializeContent(parsed)), 'BT /F1 12 Tf\n<4344> Tj\n\nET');
});

test('지운 명령은 빠지고, 새 명령은 끼워 넣은 자리에 나온다', () => {
  const parsed = parseContent(bytes('BT (A) Tj (B) Tj ET'));
  parsed.ops[1].removed = true;
  parsed.ops.splice(2, 0, { op: 'Tf', operands: [{ t: 'name', v: 'F2' }, { t: 'num', v: 9.5 }] });
  assert.equal(text(serializeContent(parsed)), 'BT /F2 9.5 Tf\n (B) Tj ET');
});
```

- [ ] **Step 2: 테스트가 실패하는지 확인**

Run: `node --test spike/lib/content-stream.test.mjs`
Expected: FAIL, `Cannot find module ... content-stream.mjs`

- [ ] **Step 3: 구현**

`spike/lib/content-stream.mjs`:

```js
// 페이지 내용 명령을 읽고 쓰는 실험용 모듈.
// 손대지 않은 명령은 원문 바이트를 그대로 내보낸다.

const isWs = (c) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0c || c === 0x00;
const DELIMS = new Set([...'()<>[]{}/%'].map((ch) => ch.charCodeAt(0)));
const isOctal = (c) => c >= 0x30 && c <= 0x37;

export function parseContent(bytes) {
  const b = bytes;
  const n = b.length;
  let i = 0;
  const latin1 = (s, e) => Buffer.from(b.subarray(s, e)).toString('latin1');

  function skipWs() {
    for (;;) {
      while (i < n && isWs(b[i])) i++;
      if (i < n && b[i] === 0x25) {
        while (i < n && b[i] !== 0x0a && b[i] !== 0x0d) i++;
      } else return;
    }
  }

  function readLiteral() {
    i++; // '('
    let depth = 1;
    const out = [];
    while (i < n) {
      const c = b[i++];
      if (c === 0x5c) {
        const d = b[i++];
        if (d === 0x6e) out.push(10);
        else if (d === 0x72) out.push(13);
        else if (d === 0x74) out.push(9);
        else if (d === 0x62) out.push(8);
        else if (d === 0x66) out.push(12);
        else if (isOctal(d)) {
          let v = d - 0x30;
          for (let k = 0; k < 2 && i < n && isOctal(b[i]); k++) v = v * 8 + (b[i++] - 0x30);
          out.push(v & 0xff);
        } else if (d === 0x0d) {
          if (b[i] === 0x0a) i++; // 줄 이어 쓰기
        } else if (d !== 0x0a) out.push(d);
      } else if (c === 0x28) {
        depth++;
        out.push(c);
      } else if (c === 0x29) {
        depth--;
        if (depth === 0) break;
        out.push(c);
      } else out.push(c);
    }
    return { t: 'str', bytes: Uint8Array.from(out) };
  }

  function readHex() {
    i++; // '<'
    let hex = '';
    while (i < n && b[i] !== 0x3e) {
      if (!isWs(b[i])) hex += String.fromCharCode(b[i]);
      i++;
    }
    i++; // '>'
    if (hex.length % 2) hex += '0';
    return { t: 'str', bytes: Uint8Array.from(Buffer.from(hex, 'hex')) };
  }

  function readDict() {
    const s = i;
    i += 2;
    let depth = 1;
    while (i < n && depth > 0) {
      if (b[i] === 0x3c && b[i + 1] === 0x3c) { depth++; i += 2; }
      else if (b[i] === 0x3e && b[i + 1] === 0x3e) { depth--; i += 2; }
      else if (b[i] === 0x28) readLiteral();
      else i++;
    }
    return { t: 'dict', raw: latin1(s, i) };
  }

  function readValue() {
    const c = b[i];
    if (c === 0x28) return readLiteral();
    if (c === 0x3c && b[i + 1] === 0x3c) return readDict();
    if (c === 0x3c) return readHex();
    if (c === 0x5b) {
      i++;
      const items = [];
      for (;;) {
        skipWs();
        if (i >= n) break;
        if (b[i] === 0x5d) { i++; break; }
        items.push(readValue());
      }
      return { t: 'arr', items };
    }
    if (c === 0x2f) {
      const s = ++i;
      while (i < n && !isWs(b[i]) && !DELIMS.has(b[i])) i++;
      return { t: 'name', v: latin1(s, i) };
    }
    const s = i;
    while (i < n && !isWs(b[i]) && !DELIMS.has(b[i])) i++;
    if (i === s) { i++; return { t: 'op', v: latin1(s, i) }; } // 짝 없는 구분 문자
    const word = latin1(s, i);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return { t: 'num', v: Number(word), src: word };
    return { t: 'op', v: word };
  }

  // 인라인 이미지: BI 뒤에서 "공백 EI 공백(또는 끝)"을 찾아 거기까지를 원문 그대로 둔다.
  function skipInlineImage() {
    const buf = Buffer.from(b.buffer, b.byteOffset, b.length);
    let j = i;
    for (;;) {
      const k = buf.indexOf('EI', j, 'latin1');
      if (k < 0) { i = n; return; }
      if (isWs(b[k - 1]) && (k + 2 >= n || isWs(b[k + 2]))) { i = k + 2; return; }
      j = k + 2;
    }
  }

  const ops = [];
  let operands = [];
  let opStart = -1;
  for (;;) {
    skipWs();
    if (i >= n) break;
    if (opStart < 0) opStart = i;
    const tok = readValue();
    if (tok.t !== 'op') { operands.push(tok); continue; }
    if (tok.v === 'BI') skipInlineImage();
    ops.push({ op: tok.v, operands, start: opStart, end: i });
    operands = [];
    opStart = -1;
  }
  return { ops, source: b };
}

const fmtNum = (v) => String(Number(v.toFixed(5)));

function writeTok(tok) {
  switch (tok.t) {
    case 'num': return tok.src ?? fmtNum(tok.v);
    case 'name': return `/${tok.v}`;
    case 'str': return `<${Buffer.from(tok.bytes).toString('hex')}>`;
    case 'arr': return `[${tok.items.map(writeTok).join(' ')}]`;
    case 'dict': return tok.raw;
    default: throw new Error(`쓸 수 없는 토큰: ${tok.t}`);
  }
}

export function serializeContent({ ops, source }) {
  const parts = [];
  let prevEnd = 0;
  for (const op of ops) {
    const original = op.start !== undefined;
    if (original && !op.dirty && !op.removed) {
      parts.push(source.subarray(prevEnd, op.end));
      prevEnd = op.end;
      continue;
    }
    if (original) {
      parts.push(source.subarray(prevEnd, op.start));
      prevEnd = op.end;
    }
    if (!op.removed) {
      parts.push(Buffer.from(`${[...op.operands.map(writeTok), op.op].join(' ')}\n`, 'latin1'));
    }
  }
  parts.push(source.subarray(prevEnd));
  return Buffer.concat(parts);
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `node --test spike/lib/content-stream.test.mjs`
Expected: 6개 모두 PASS

- [ ] **Step 5: 커밋**

```bash
git add spike/lib/content-stream.mjs spike/lib/content-stream.test.mjs
git commit -m "내용 명령 읽기·쓰기 실험 모듈 추가"
```

---

### Task 3: 쪽 내용 입출력, 그림 비교, 왕복 실험

읽어서 한 글자도 바꾸지 않고 다시 저장한 PDF가 원본과 화소까지 같은지 확인한다. 이것이 안 되면 뒤 실험의 "수정하지 않은 부분은 그대로"를 믿을 수 없다.

**Files:**
- Create: `spike/lib/pdf-io.mjs`, `spike/lib/render.mjs`, `spike/exp/exp2-roundtrip.mjs`

**Interfaces:**
- Consumes: `parseContent`, `serializeContent`, `listTargets`, `OUT_DIR`
- Produces:
  - `loadPdf(path, options?): Promise<PDFDocument>`
  - `readPageContent(page): Uint8Array` — 쪽의 내용 스트림들을 풀어 줄바꿈으로 이어 붙인 것
  - `writePageContent(page, bytes, { deleteOld = true }): void` — 쪽 내용을 새 스트림 하나로 바꾼다
  - `savePdf(doc, path): Promise<void>` — `rewrite: true`로 저장
  - `renderPage(pdfPath, pageNo, outPrefix, { dpi = 100, password }): string` — PPM 경로
  - `readPpm(path): { w, h, data }`
  - `diffImages(a, b): { same: boolean, sizeMismatch: boolean, diffPixels: number, bbox: [x0, y0, x1, y1] | null }`
  - `pageCount(pdfPath, password?): number`

- [ ] **Step 1: 쪽 내용 입출력 모듈**

`spike/lib/pdf-io.mjs`:

```js
// pdf-lib로 쪽의 내용 스트림을 꺼내고 바꿔 넣는다.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { PDFDocument, PDFName, PDFArray, PDFRef, PDFRawStream, PDFStream, decodePDFRawStream } from '@cantoo/pdf-lib';

const CONTENTS = PDFName.of('Contents');

export async function loadPdf(path, options = {}) {
  return PDFDocument.load(await readFile(path), options);
}

export async function savePdf(doc, path) {
  await mkdir(dirname(path), { recursive: true });
  // rewrite: true — 변경분 덧붙이기를 끄고 파일 전체를 다시 쓴다.
  await writeFile(path, await doc.save({ rewrite: true }));
}

export function decodeStream(stream) {
  if (!(stream instanceof PDFRawStream)) throw new Error('원본에서 읽은 스트림이 아님');
  return decodePDFRawStream(stream).decode();
}

function contentStreams(page) {
  const c = page.node.Contents();
  if (!c) return [];
  if (c instanceof PDFArray) {
    const out = [];
    for (let k = 0; k < c.size(); k++) out.push(page.doc.context.lookup(c.get(k), PDFStream));
    return out;
  }
  return [c];
}

export function readPageContent(page) {
  const parts = [];
  for (const s of contentStreams(page)) parts.push(Buffer.from(decodeStream(s)), Buffer.from('\n'));
  return new Uint8Array(Buffer.concat(parts));
}

// 주의: 실험용이라 내용 스트림을 여러 쪽이 공유하는 경우를 다루지 않는다.
export function writePageContent(page, bytes, { deleteOld = true } = {}) {
  const ctx = page.doc.context;
  const raw = page.node.get(CONTENTS);
  const oldRefs = [];
  const collect = (arr) => { for (let k = 0; k < arr.size(); k++) if (arr.get(k) instanceof PDFRef) oldRefs.push(arr.get(k)); };
  if (raw instanceof PDFRef) {
    oldRefs.push(raw);
    const target = ctx.lookup(raw);
    if (target instanceof PDFArray) collect(target);
  } else if (raw instanceof PDFArray) collect(raw);

  page.node.set(CONTENTS, ctx.register(ctx.flateStream(bytes)));
  if (deleteOld) for (const ref of oldRefs) ctx.delete(ref);
}
```

- [ ] **Step 2: 그림 비교 모듈**

`spike/lib/render.mjs`:

```js
// poppler로 쪽을 그림(PPM)으로 만들고 화소를 비교한다.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

const pw = (password) => (password ? ['-upw', password] : []);

export function pageCount(pdfPath, password) {
  const out = execFileSync('pdfinfo', [...pw(password), pdfPath], { encoding: 'utf8' });
  return Number(/Pages:\s+(\d+)/.exec(out)[1]);
}

export function renderPage(pdfPath, pageNo, outPrefix, { dpi = 100, password } = {}) {
  mkdirSync(dirname(outPrefix), { recursive: true });
  execFileSync('pdftoppm', [...pw(password), '-r', String(dpi), '-f', String(pageNo), '-l', String(pageNo), '-singlefile', pdfPath, outPrefix]);
  return `${outPrefix}.ppm`;
}

export function readPpm(path) {
  const buf = readFileSync(path);
  let pos = 0;
  const token = () => {
    for (;;) {
      if (buf[pos] === 0x23) { while (buf[pos] !== 0x0a) pos++; }
      else if (buf[pos] <= 0x20) pos++;
      else break;
    }
    const s = pos;
    while (buf[pos] > 0x20) pos++;
    return buf.toString('latin1', s, pos);
  };
  const magic = token();
  if (magic !== 'P6') throw new Error(`P6 형식이 아님: ${magic}`);
  const w = Number(token());
  const h = Number(token());
  token(); // 최댓값
  pos++; // 머리말 뒤 공백 한 글자
  return { w, h, data: buf.subarray(pos) };
}

export function diffImages(a, b) {
  if (a.w !== b.w || a.h !== b.h) return { same: false, sizeMismatch: true, diffPixels: -1, bbox: null };
  let diffPixels = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let p = 0, px = 0; p < a.data.length; p += 3, px++) {
    if (a.data[p] !== b.data[p] || a.data[p + 1] !== b.data[p + 1] || a.data[p + 2] !== b.data[p + 2]) {
      diffPixels++;
      const x = px % a.w, y = (px - x) / a.w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { same: diffPixels === 0, sizeMismatch: false, diffPixels, bbox: diffPixels ? [x0, y0, x1, y1] : null };
}
```

- [ ] **Step 3: 왕복 실험 스크립트**

`spike/exp/exp2-roundtrip.mjs`:

```js
// 읽고 그대로 다시 쓴 PDF가 원본과 화소까지 같은지 확인한다.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { listTargets, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { renderPage, readPpm, diffImages, pageCount } from '../lib/render.mjs';

const MAX_PAGES = 20;
const dir = join(OUT_DIR, 'exp2');
mkdirSync(dir, { recursive: true });
const results = [];

for (const t of listTargets()) {
  const r = { name: t.name, kind: t.kind, status: 'PASS', notes: [] };
  try {
    const doc = await loadPdf(t.path);
    const pages = doc.getPages().slice(0, MAX_PAGES);
    for (const [idx, page] of pages.entries()) {
      const original = readPageContent(page);
      const rewritten = serializeContent(parseContent(original));
      if (!Buffer.from(original).equals(rewritten)) {
        r.status = 'FAIL';
        r.notes.push(`${idx + 1}쪽: 읽고 쓴 바이트가 원문과 다름`);
      }
      writePageContent(page, rewritten);
    }
    const outPath = join(dir, t.name);
    await savePdf(doc, outPath);
    const n = Math.min(pageCount(t.path), MAX_PAGES);
    for (let p = 1; p <= n; p++) {
      const a = readPpm(renderPage(t.path, p, join(dir, `${t.name}.orig`)));
      const b = readPpm(renderPage(outPath, p, join(dir, `${t.name}.out`)));
      const d = diffImages(a, b);
      if (!d.same) {
        r.status = 'FAIL';
        r.notes.push(`${p}쪽: 화소 ${d.diffPixels}개 다름`);
      }
    }
  } catch (e) {
    r.status = 'ERROR';
    r.notes.push(String(e.message ?? e));
  }
  results.push(r);
  console.log(r.status, r.name, r.notes.join(' / '));
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2));
```

- [ ] **Step 4: 실행**

Run: `node spike/exp/exp2-roundtrip.mjs`
Expected: 암호가 없는 fixture 12개가 모두 `PASS`. 암호 fixture 2개는 `ERROR`(암호 없이 열 수 없음)가 정상이며 Task 9에서 다룬다.

**통과 기준**: 암호 없는 fixture 전부 PASS. 실제 샘플은 PASS 비율과 실패·오류 사유를 그대로 기록한다.

FAIL이 나오면 원인을 찾는다: 바이트가 다르면 `content-stream.mjs`가 읽지 못한 문법이 있는 것이므로 해당 부분의 원문을 출력해 테스트로 재현한 뒤 고친다. 바이트는 같은데 화소가 다르면 저장 과정의 문제이므로 `pdffonts`·`pdfinfo`로 원본과 결과를 비교해 달라진 것을 기록한다.

- [ ] **Step 5: 커밋**

```bash
git add spike/lib/pdf-io.mjs spike/lib/render.mjs spike/exp/exp2-roundtrip.mjs
git commit -m "쪽 내용 입출력과 왕복 실험 추가"
```

---

### Task 4: 폰트 정보 해석과 문서 조사

글자를 바꾸려면 "이 바이트가 어떤 글자인가"(글자 대응표)와 "그 글자의 폭이 얼마인가"를 알아야 한다. PDF마다 폰트 저장 방식이 달라서, 실제 문서들이 어떤 방식인지부터 조사한다.

**Files:**
- Create: `spike/lib/font-info.mjs`, `spike/exp/exp1-inventory.mjs`
- Test: `spike/lib/font-info.test.mjs`

**Interfaces:**
- Consumes: `decodeStream`, `loadPdf`, `readPageContent`, `parseContent`, `listTargets`
- Produces:
  - `parseToUnicode(bytes: Uint8Array): Map<number, string>` — 글자 코드 → 글자
  - `pageFonts(page): Map<string, FontInfo>` — 키는 쪽 자원의 폰트 이름(예: `F1`)
  - `FontInfo = { resName, ref, subtype, baseFont, encoding, twoByte, toUnicode: Map | null, widthOf(code): number, widthsKnown, fontFileKey: string | null, fontProgram(): Uint8Array | null }`

- [ ] **Step 1: 대응표 해석 테스트 작성**

`spike/lib/font-info.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseToUnicode } from './font-info.mjs';

const cmap = (body) => new Uint8Array(Buffer.from(`begincmap\n${body}\nendcmap`, 'latin1'));

test('bfchar를 읽는다', () => {
  const m = parseToUnicode(cmap('2 beginbfchar\n<0001> <ACC4>\n<0002> <C57D>\nendbfchar'));
  assert.equal(m.get(1), '계');
  assert.equal(m.get(2), '약');
});

test('bfrange의 연속 형식을 읽는다', () => {
  const m = parseToUnicode(cmap('1 beginbfrange\n<0010> <0012> <0041>\nendbfrange'));
  assert.deepEqual([m.get(0x10), m.get(0x11), m.get(0x12)], ['A', 'B', 'C']);
});

test('bfrange의 배열 형식을 읽는다', () => {
  const m = parseToUnicode(cmap('1 beginbfrange\n<0020> <0021> [<AC00> <B098>]\nendbfrange'));
  assert.deepEqual([m.get(0x20), m.get(0x21)], ['가', '나']);
});

test('한 코드가 여러 글자로 풀리는 경우를 읽는다', () => {
  const m = parseToUnicode(cmap('1 beginbfchar\n<0005> <00660069>\nendbfchar'));
  assert.equal(m.get(5), 'fi');
});
```

- [ ] **Step 2: 실패 확인**

Run: `node --test spike/lib/font-info.test.mjs`
Expected: FAIL, `Cannot find module ... font-info.mjs`

- [ ] **Step 3: 구현**

`spike/lib/font-info.mjs`:

```js
// 쪽의 폰트 사전을 해석한다: 종류, 글자 대응표, 글자 폭, 폰트 프로그램.
import { PDFName, PDFArray, PDFDict, PDFNumber, PDFStream } from '@cantoo/pdf-lib';
import { decodeStream } from './pdf-io.mjs';

const N = (s) => PDFName.of(s);

export function parseToUnicode(bytes) {
  const s = Buffer.from(bytes).toString('latin1');
  const map = new Map();
  const hexToStr = (h) => {
    const buf = Buffer.from(h, 'hex');
    let out = '';
    for (let k = 0; k + 1 < buf.length; k += 2) out += String.fromCharCode((buf[k] << 8) | buf[k + 1]);
    return out;
  };
  for (const m of s.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const p of m[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g)) map.set(parseInt(p[1], 16), hexToStr(p[2]));
  }
  for (const m of s.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const p of m[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([^\]]*)\])/g)) {
      const lo = parseInt(p[1], 16);
      const hi = parseInt(p[2], 16);
      if (p[3] !== undefined) {
        const base = hexToStr(p[3]);
        const head = base.slice(0, -1);
        const last = base.charCodeAt(base.length - 1);
        for (let c = lo; c <= hi; c++) map.set(c, head + String.fromCharCode(last + (c - lo)));
      } else {
        const items = [...p[4].matchAll(/<([0-9A-Fa-f]*)>/g)];
        for (let c = lo; c <= hi && c - lo < items.length; c++) map.set(c, hexToStr(items[c - lo][1]));
      }
    }
  }
  return map;
}

// 합성 폰트(Type0)의 폭 배열 W: "c [w1 w2 …]" 또는 "c처음 c끝 w" 형식이 섞여 있다.
function parseCidWidths(W) {
  const m = new Map();
  let k = 0;
  while (k < W.size()) {
    const first = W.lookup(k, PDFNumber).asNumber();
    const second = W.lookup(k + 1);
    if (second instanceof PDFArray) {
      for (let j = 0; j < second.size(); j++) m.set(first + j, second.lookup(j, PDFNumber).asNumber());
      k += 2;
    } else {
      const w = W.lookup(k + 2, PDFNumber).asNumber();
      for (let c = first; c <= second.asNumber(); c++) m.set(c, w);
      k += 3;
    }
  }
  return m;
}

function nameOf(obj) {
  return obj instanceof PDFName ? obj.decodeText() : obj instanceof PDFDict ? '(사전)' : obj ? '(스트림)' : null;
}

function describe(resName, ref, dict) {
  const subtype = dict.lookup(N('Subtype'), PDFName).decodeText();
  const baseFont = nameOf(dict.lookup(N('BaseFont')));
  const encoding = nameOf(dict.lookup(N('Encoding')));
  const tu = dict.lookupMaybe(N('ToUnicode'), PDFStream);
  const toUnicode = tu ? parseToUnicode(decodeStream(tu)) : null;
  const twoByte = subtype === 'Type0';

  let descriptor;
  let widths = new Map();
  let defaultWidth = 0;
  let widthsKnown = false;
  if (twoByte) {
    const desc = dict.lookup(N('DescendantFonts'), PDFArray).lookup(0, PDFDict);
    descriptor = desc.lookupMaybe(N('FontDescriptor'), PDFDict);
    defaultWidth = desc.lookupMaybe(N('DW'), PDFNumber)?.asNumber() ?? 1000;
    const W = desc.lookupMaybe(N('W'), PDFArray);
    if (W) widths = parseCidWidths(W);
    widthsKnown = true;
  } else {
    descriptor = dict.lookupMaybe(N('FontDescriptor'), PDFDict);
    const first = dict.lookupMaybe(N('FirstChar'), PDFNumber)?.asNumber();
    const arr = dict.lookupMaybe(N('Widths'), PDFArray);
    defaultWidth = descriptor?.lookupMaybe(N('MissingWidth'), PDFNumber)?.asNumber() ?? 0;
    if (arr && first !== undefined) {
      for (let j = 0; j < arr.size(); j++) widths.set(first + j, arr.lookup(j, PDFNumber).asNumber());
      widthsKnown = true;
    }
  }

  const fontFileKey = descriptor ? ['FontFile', 'FontFile2', 'FontFile3'].find((k) => descriptor.has(N(k))) ?? null : null;
  return {
    resName, ref, subtype, baseFont, encoding, twoByte, toUnicode, widthsKnown, fontFileKey,
    widthOf: (code) => widths.get(code) ?? defaultWidth,
    fontProgram: () => (fontFileKey ? decodeStream(descriptor.lookup(N(fontFileKey), PDFStream)) : null),
  };
}

export function pageFonts(page) {
  const out = new Map();
  const fontDict = page.node.Resources()?.lookupMaybe(N('Font'), PDFDict);
  if (!fontDict) return out;
  for (const [key, value] of fontDict.entries()) {
    const dict = page.doc.context.lookup(value, PDFDict);
    out.set(key.decodeText(), describe(key.decodeText(), value, dict));
  }
  return out;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `node --test spike/lib/font-info.test.mjs`
Expected: 4개 모두 PASS

- [ ] **Step 5: 문서 조사 스크립트**

`spike/exp/exp1-inventory.mjs`:

```js
// 실험 대상 PDF의 폰트 저장 방식과 글자 명령의 모습을 조사한다.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PDFName, PDFDict, PDFStream } from '@cantoo/pdf-lib';
import { listTargets, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';

const MAX_PAGES = 20;
const SHOW = new Set(['Tj', 'TJ', "'", '"']);
const dir = join(OUT_DIR, 'exp1');
mkdirSync(dir, { recursive: true });
const rows = [];

for (const t of listTargets()) {
  const row = { name: t.name, kind: t.kind, pages: 0, fonts: [], showOps: 0, invisibleShowOps: 0, formXObjects: 0, inlineImages: 0, error: null };
  try {
    const doc = await loadPdf(t.path);
    const pages = doc.getPages().slice(0, MAX_PAGES);
    row.pages = doc.getPageCount();
    const seen = new Set();
    for (const page of pages) {
      for (const f of pageFonts(page).values()) {
        const id = `${f.baseFont}|${f.subtype}`;
        if (seen.has(id)) continue;
        seen.add(id);
        row.fonts.push({ baseFont: f.baseFont, subtype: f.subtype, encoding: f.encoding, toUnicode: f.toUnicode ? f.toUnicode.size : 0, widthsKnown: f.widthsKnown, fontFile: f.fontFileKey });
      }
      let renderMode = 0;
      for (const op of parseContent(readPageContent(page)).ops) {
        if (op.op === 'Tr') renderMode = op.operands[0].v;
        if (SHOW.has(op.op)) { row.showOps++; if (renderMode === 3) row.invisibleShowOps++; }
        if (op.op === 'BI') row.inlineImages++;
      }
      const xo = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
      for (const [, v] of xo?.entries() ?? []) {
        const s = page.doc.context.lookup(v, PDFStream);
        if (s.dict.lookupMaybe(PDFName.of('Subtype'), PDFName)?.decodeText() === 'Form') row.formXObjects++;
      }
    }
  } catch (e) {
    row.error = String(e.message ?? e);
  }
  rows.push(row);
  console.log(`\n== ${row.name} (${row.kind}) 쪽 ${row.pages}, 글자 명령 ${row.showOps}(보이지 않음 ${row.invisibleShowOps}), 폼 묶음 ${row.formXObjects}${row.error ? `, 오류: ${row.error}` : ''}`);
  console.table(row.fonts);
}
writeFileSync(join(dir, 'inventory.json'), JSON.stringify(rows, null, 2));
```

- [ ] **Step 6: 실행하고 결과 기록**

Run: `node spike/exp/exp1-inventory.mjs`
Expected: 대상마다 폰트 표가 나온다.

보고서에 적을 것(항목 2의 근거):
- 폰트 종류(`Type0`, `TrueType`, `Type1`, `Type3`)별 개수, fixture와 실제 샘플을 나눠서
- 글자 대응표(`toUnicode`)가 **없는** 폰트의 개수와 그 문서
- 폰트 프로그램이 들어 있지 않은(`fontFile`이 null) 폰트의 개수
- 인코딩이 `Identity-H`가 아닌 `Type0` 폰트의 개수(이 실험 코드는 2바이트 고정 코드만 다룬다)
- 보이지 않는 글자 명령이 있는 문서, 폼 묶음 안에 내용이 있는 문서

- [ ] **Step 7: 커밋**

```bash
git add spike/lib/font-info.mjs spike/lib/font-info.test.mjs spike/exp/exp1-inventory.mjs
git commit -m "폰트 정보 해석과 문서 조사 실험 추가"
```

---

### Task 5: 글자 조각 추출과 위치 계산 검증

내용 명령을 순서대로 따라가며 각 글자 조각이 "어떤 글자이고 쪽의 어디에 찍히는지"를 계산한다. 계산이 맞는지는 독립된 구현인 PDF.js의 글자 위치와 맞춰 본다.

PDF의 글자 위치 규칙: 행렬 `[a b c d e f]`는 점 `(x, y)`를 `(a·x + c·y + e, b·x + d·y + f)`로 옮긴다. 글자 하나를 찍으면 글자 행렬이 `(폭/1000 × 크기 + 자간 + 낱말 간격) × 가로 배율`만큼 오른쪽으로 간다. `TJ` 배열의 숫자는 `-숫자/1000 × 크기 × 가로 배율`만큼 옮긴다.

**Files:**
- Create: `spike/lib/text-run.mjs`, `spike/exp/exp3-positions.mjs`
- Test: `spike/lib/text-run.test.mjs`

**Interfaces:**
- Consumes: `parseContent`, `pageFonts`, `FontInfo`
- Produces:
  - `extractRuns(ops: Op[], fonts: Map<string, FontInfo>): Run[]`
  - `Run = { opIndex, font, size, codes: number[], text, origin: [x, y], glyphOrigins: [x, y][], advance, renderMode }` — 좌표는 쪽의 기본 좌표계(pt)

- [ ] **Step 1: 실패하는 테스트 작성**

`spike/lib/text-run.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseContent } from './content-stream.mjs';
import { extractRuns } from './text-run.mjs';

const ops = (s) => parseContent(new Uint8Array(Buffer.from(s, 'latin1'))).ops;
const font = (over = {}) => ({ twoByte: false, toUnicode: null, widthOf: () => 500, ...over });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('Td로 옮긴 위치에서 글자가 시작하고 폭만큼 나아간다', () => {
  const [run] = extractRuns(ops('BT /F1 10 Tf 100 700 Td (AB) Tj ET'), new Map([['F1', font()]]));
  assert.equal(run.text, 'AB');
  assert.deepEqual(run.origin, [100, 700]);
  near(run.advance, 10); // 500/1000 × 10 × 2글자
  near(run.glyphOrigins[1][0], 105);
});

test('연속된 Tj는 앞 글자가 끝난 자리에서 이어진다', () => {
  const runs = extractRuns(ops('BT /F1 10 Tf 100 700 Td (A) Tj (B) Tj ET'), new Map([['F1', font()]]));
  near(runs[1].origin[0], 105);
});

test('TJ의 숫자는 왼쪽으로 당기고, 자간과 낱말 간격을 더한다', () => {
  const [run] = extractRuns(ops('BT /F1 10 Tf 1 Tc 2 Tw 0 0 Td [(A ) -100 (B)] TJ ET'), new Map([['F1', font()]]));
  // A: 5+1, 공백: 5+1+2, 숫자: +1, 이후 B 시작
  near(run.glyphOrigins[2][0], 6 + 8 + 1);
});

test('cm과 Tm이 겹쳐 적용되고 q/Q로 되돌아간다', () => {
  const runs = extractRuns(ops('q 2 0 0 2 10 20 cm BT /F1 10 Tf 1 0 0 1 5 5 Tm (A) Tj ET Q BT /F1 10 Tf 5 5 Td (A) Tj ET'), new Map([['F1', font()]]));
  assert.deepEqual(runs[0].origin, [20, 30]);
  assert.deepEqual(runs[1].origin, [5, 5]);
});

test('2바이트 코드를 대응표로 글자로 바꾼다', () => {
  const f = font({ twoByte: true, toUnicode: new Map([[1, '계'], [2, '약']]), widthOf: () => 1000 });
  const [run] = extractRuns(ops('BT /F1 12 Tf 0 0 Td <00010002> Tj ET'), new Map([['F1', f]]));
  assert.equal(run.text, '계약');
  assert.deepEqual(run.codes, [1, 2]);
  near(run.advance, 24);
});

test("T*와 '는 줄 간격만큼 내려간다", () => {
  const runs = extractRuns(ops("BT /F1 10 Tf 14 TL 0 100 Td (A) Tj T* (B) Tj (C) ' ET"), new Map([['F1', font()]]));
  assert.deepEqual(runs[1].origin, [0, 86]);
  assert.deepEqual(runs[2].origin, [0, 72]);
});
```

- [ ] **Step 2: 실패 확인**

Run: `node --test spike/lib/text-run.test.mjs`
Expected: FAIL, `Cannot find module ... text-run.mjs`

- [ ] **Step 3: 구현**

`spike/lib/text-run.mjs`:

```js
// 내용 명령을 따라가며 글자 조각의 글자와 위치를 계산한다.
// 주의: 실험용이라 q/Q로 저장되는 글자 상태(폰트·크기 등)와 폼 묶음 안의 글자는 다루지 않는다.

// 행렬 곱: 점에 m을 먼저 적용하고 n을 적용한다.
const mul = (m, n) => [
  m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5],
];
const IDENTITY = [1, 0, 0, 1, 0, 0];
const translate = (tx, ty) => [1, 0, 0, 1, tx, ty];

export function extractRuns(ops, fonts) {
  let ctm = IDENTITY;
  const stack = [];
  let tm = IDENTITY;
  let tlm = IDENTITY;
  let font = null;
  let size = 0, tc = 0, tw = 0, th = 1, tl = 0, tr = 0;
  const runs = [];
  const num = (op, k) => op.operands[k].v;
  const nextLine = (tx, ty) => { tlm = mul(translate(tx, ty), tlm); tm = tlm; };

  function show(idx, items) {
    const f = fonts.get(font);
    if (!f) return;
    const start = mul(tm, ctm);
    const codes = [];
    const glyphOrigins = [];
    let text = '';
    let advance = 0;
    const step = f.twoByte ? 2 : 1;
    for (const it of items) {
      if (it.t === 'num') {
        const tx = (-it.v / 1000) * size * th;
        tm = mul(translate(tx, 0), tm);
        advance += tx;
        continue;
      }
      for (let k = 0; k + step <= it.bytes.length; k += step) {
        const code = step === 2 ? (it.bytes[k] << 8) | it.bytes[k + 1] : it.bytes[k];
        const at = mul(tm, ctm);
        glyphOrigins.push([at[4], at[5]]);
        codes.push(code);
        text += f.toUnicode?.get(code) ?? (f.twoByte ? '�' : String.fromCharCode(code));
        const tx = ((f.widthOf(code) / 1000) * size + tc + (step === 1 && code === 32 ? tw : 0)) * th;
        tm = mul(translate(tx, 0), tm);
        advance += tx;
      }
    }
    runs.push({ opIndex: idx, font, size, codes, text, origin: [start[4], start[5]], glyphOrigins, advance, renderMode: tr });
  }

  ops.forEach((op, idx) => {
    switch (op.op) {
      case 'q': stack.push(ctm); break;
      case 'Q': ctm = stack.pop() ?? ctm; break;
      case 'cm': ctm = mul(op.operands.map((o) => o.v), ctm); break;
      case 'BT': tm = IDENTITY; tlm = IDENTITY; break;
      case 'Tf': font = op.operands[0].v; size = num(op, 1); break;
      case 'Tc': tc = num(op, 0); break;
      case 'Tw': tw = num(op, 0); break;
      case 'Tz': th = num(op, 0) / 100; break;
      case 'TL': tl = num(op, 0); break;
      case 'Tr': tr = num(op, 0); break;
      case 'Td': nextLine(num(op, 0), num(op, 1)); break;
      case 'TD': tl = -num(op, 1); nextLine(num(op, 0), num(op, 1)); break;
      case 'Tm': tlm = op.operands.map((o) => o.v); tm = tlm; break;
      case 'T*': nextLine(0, -tl); break;
      case 'Tj': show(idx, [op.operands[0]]); break;
      case 'TJ': show(idx, op.operands[0].items); break;
      case "'": nextLine(0, -tl); show(idx, [op.operands[0]]); break;
      case '"': tw = num(op, 0); tc = num(op, 1); nextLine(0, -tl); show(idx, [op.operands[2]]); break;
      default: break;
    }
  });
  return runs;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `node --test spike/lib/text-run.test.mjs`
Expected: 6개 모두 PASS

- [ ] **Step 5: PDF.js와 위치를 맞춰 보는 실험**

`spike/exp/exp3-positions.mjs`:

```js
// 우리가 계산한 글자 위치·글자가 PDF.js의 결과와 일치하는지 확인한다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { listTargets, OUT_DIR, ROOT } from '../lib/targets.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';

const MAX_PAGES = 20;
const TOLERANCE = 0.5; // pt
const PDFJS = join(ROOT, 'spike/node_modules/pdfjs-dist');
const dir = join(OUT_DIR, 'exp3');
mkdirSync(dir, { recursive: true });
const results = [];

for (const t of listTargets()) {
  const r = { name: t.name, kind: t.kind, items: 0, matched: 0, textItems: 0, textMatched: 0, error: null };
  try {
    const doc = await loadPdf(t.path);
    const pdfjsDoc = await getDocument({
      data: new Uint8Array(readFileSync(t.path)),
      cMapUrl: `${PDFJS}/cmaps/`,
      standardFontDataUrl: `${PDFJS}/standard_fonts/`,
      wasmUrl: `${PDFJS}/wasm/`,
      verbosity: 0,
    }).promise;
    const n = Math.min(doc.getPageCount(), MAX_PAGES);
    for (let p = 0; p < n; p++) {
      const page = doc.getPage(p);
      const runs = extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page));
      const origins = runs.flatMap((run) => run.glyphOrigins);
      const ourText = runs.map((run) => run.text).join('').replace(/\s+/g, '');
      const content = await (await pdfjsDoc.getPage(p + 1)).getTextContent();
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        r.items++;
        const [x, y] = [item.transform[4], item.transform[5]];
        if (origins.some(([ox, oy]) => Math.abs(ox - x) <= TOLERANCE && Math.abs(oy - y) <= TOLERANCE)) r.matched++;
        r.textItems++;
        if (ourText.includes(item.str.replace(/\s+/g, ''))) r.textMatched++;
      }
    }
  } catch (e) {
    r.error = String(e.message ?? e);
  }
  results.push(r);
  const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : '-');
  console.log(r.name, `위치 일치 ${pct(r.matched, r.items)} (${r.matched}/${r.items})`, `글자 일치 ${pct(r.textMatched, r.textItems)}`, r.error ?? '');
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2));
```

- [ ] **Step 6: 실행**

Run: `node spike/exp/exp3-positions.mjs`
Expected: 암호 없는 fixture 12개가 위치 일치 100%, 글자 일치 100%.

**통과 기준(항목 2)**: 암호 없는 fixture 전부에서 위치 일치 ≥ 99%, 글자 일치 ≥ 99%. 실제 샘플은 수치를 그대로 기록하고, 낮은 문서는 원인을 분류한다(대응표 없음 / `Identity-H`가 아닌 인코딩 / 폼 묶음 안의 글자 / 회전·보이는 영역 차이 / 그 밖).

fixture에서 기준에 못 미치면 `text-run.mjs`의 계산이 틀린 것이다. 어긋난 항목 하나를 골라 그 쪽의 내용 명령 원문과 우리 계산값, PDF.js 값을 나란히 출력해 원인을 찾고, 테스트로 재현한 뒤 고친다. PDF.js가 글자 대응 파일을 읽지 못한다는 경고를 내면 `spike/node_modules/pdfjs-dist/types/src/display/api.d.ts`의 `cMapUrl` 설명을 읽고 경로 형식을 맞춘다.

- [ ] **Step 7: 커밋**

```bash
git add spike/lib/text-run.mjs spike/lib/text-run.test.mjs spike/exp/exp3-positions.mjs
git commit -m "글자 조각 추출과 위치 검증 실험 추가"
```

---

### Task 6: 기존 폰트 조각의 글자로 바꾸기 (항목 1)

"계약"을 "약계"로 바꾼다. 두 글자 모두 원본 폰트 조각에 이미 있으므로 새 폰트 없이 글자 코드만 바꾸면 된다. 결과를 LibreOffice가 처음부터 "약계"로 만든 정답 PDF와 비교한다.

**Files:**
- Create: `spike/lib/edit.mjs`, `spike/exp/exp4-replace-existing.mjs`

**Interfaces:**
- Consumes: `Run`, `FontInfo`, `Op`, `renderPage`, `readPpm`, `diffImages`
- Produces:
  - `encodeWithExisting(fontInfo, text): (number | null)[]` — 글자별 코드. 원본 폰트 조각에 없는 글자는 `null`
  - `codesToBytes(codes: number[], twoByte: boolean): Uint8Array`
  - `setRunCodes(parsed, run, codes, twoByte): void` — 그 글자 조각의 명령을 `Tj` 하나로 바꾼다
  - `lineBand(run, pageHeightPt, dpi): [y0, y1]` — 그 줄이 차지하는 화소 세로 범위
  - `diffOutsideBand(a, b, band): number` — 범위 밖에서 다른 화소 수
  - `diffInsideBand(a, b, band): { diff: number, total: number }`

- [ ] **Step 1: 편집 모듈**

`spike/lib/edit.mjs`:

```js
// 글자 조각의 글자를 바꾸는 실험용 함수와, 결과를 판정하는 그림 비교 보조 함수.

export function encodeWithExisting(fontInfo, text) {
  const reverse = new Map();
  for (const [code, str] of fontInfo.toUnicode ?? []) if (!reverse.has(str)) reverse.set(str, code);
  return [...text].map((ch) => {
    if (reverse.has(ch)) return reverse.get(ch);
    // 대응표가 없는 1바이트 폰트는 글자 코드를 그대로 쓴다(라틴 문자 한정).
    if (!fontInfo.toUnicode && !fontInfo.twoByte && ch.charCodeAt(0) < 256) return ch.charCodeAt(0);
    return null;
  });
}

export function codesToBytes(codes, twoByte) {
  const out = [];
  for (const c of codes) {
    if (twoByte) out.push((c >> 8) & 0xff, c & 0xff);
    else out.push(c & 0xff);
  }
  return Uint8Array.from(out);
}

export function setRunCodes(parsed, run, codes, twoByte) {
  const op = parsed.ops[run.opIndex];
  if (op.op !== 'Tj' && op.op !== 'TJ') throw new Error(`이 실험이 다루지 않는 글자 명령: ${op.op}`);
  op.op = 'Tj';
  op.operands = [{ t: 'str', bytes: codesToBytes(codes, twoByte) }];
  op.dirty = true;
}

// 줄이 차지하는 세로 범위(화소). 기준선 아래 0.4배, 위 1.2배를 줄의 영역으로 본다.
export function lineBand(run, pageHeightPt, dpi) {
  const toPx = (y) => ((pageHeightPt - y) * dpi) / 72;
  return [Math.floor(toPx(run.origin[1] + run.size * 1.2)), Math.ceil(toPx(run.origin[1] - run.size * 0.4))];
}

function countDiff(a, b, keep) {
  let diff = 0;
  let total = 0;
  for (let y = 0; y < a.h; y++) {
    if (!keep(y)) continue;
    for (let x = 0; x < a.w; x++) {
      const p = (y * a.w + x) * 3;
      total++;
      if (a.data[p] !== b.data[p] || a.data[p + 1] !== b.data[p + 1] || a.data[p + 2] !== b.data[p + 2]) diff++;
    }
  }
  return { diff, total };
}

export const diffOutsideBand = (a, b, [y0, y1]) => countDiff(a, b, (y) => y < y0 || y > y1).diff;
export const diffInsideBand = (a, b, [y0, y1]) => countDiff(a, b, (y) => y >= y0 && y <= y1);
```

- [ ] **Step 2: 실험 스크립트**

`spike/exp/exp4-replace-existing.mjs`:

```js
// 항목 1: 원본 폰트 조각에 이미 있는 글자로 바꿔 저장한다.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURES, FIXTURE_DIR, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { encodeWithExisting, setRunCodes, lineBand, diffOutsideBand, diffInsideBand } from '../lib/edit.mjs';
import { renderPage, readPpm } from '../lib/render.mjs';

const DPI = 150;
const dir = join(OUT_DIR, 'exp4');
mkdirSync(dir, { recursive: true });
const fontList = (p) => execFileSync('pdffonts', [p], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean).length;
const results = [];

for (const f of FIXTURES) {
  const [find, replace] = f.id.startsWith('en-') ? ['term', 'mert'] : ['계약', '약계'];
  const src = join(FIXTURE_DIR, `${f.id}.pdf`);
  const truth = join(FIXTURE_DIR, `${f.id}-swap.pdf`);
  const out = join(dir, `${f.id}.pdf`);
  const r = { id: f.id, status: 'PASS', notes: [] };
  const fail = (msg) => { r.status = 'FAIL'; r.notes.push(msg); };
  try {
    const doc = await loadPdf(src);
    const page = doc.getPage(0);
    const fonts = pageFonts(page);
    const parsed = parseContent(readPageContent(page));
    const run = extractRuns(parsed.ops, fonts).find((x) => x.text.includes(find));
    if (!run) throw new Error(`"${find}"이 든 글자 조각을 찾지 못함`);
    const info = fonts.get(run.font);
    const codes = encodeWithExisting(info, run.text.replace(find, replace));
    if (codes.includes(null)) throw new Error('원본 폰트 조각에 없는 글자가 있음');
    setRunCodes(parsed, run, codes, info.twoByte);
    writePageContent(page, serializeContent(parsed));
    await savePdf(doc, out);

    // 1) 다른 도구가 바뀐 글자를 읽는가
    const text = execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' });
    if (!text.includes(replace)) fail('pdftotext 결과에 바꾼 글자가 없음');
    // 2) 폰트가 늘지 않았는가
    if (fontList(out) !== fontList(src)) fail('폰트 개수가 달라짐');
    // 3) 그 줄 밖은 원본과 화소까지 같은가
    const band = lineBand(run, page.getSize().height, DPI);
    const a = readPpm(renderPage(src, 1, join(dir, `${f.id}.orig`), { dpi: DPI }));
    const b = readPpm(renderPage(out, 1, join(dir, `${f.id}.out`), { dpi: DPI }));
    const outside = diffOutsideBand(a, b, band);
    if (outside !== 0) fail(`줄 밖에서 화소 ${outside}개 다름`);
    // 4) 정답 PDF와 그 줄이 같은가
    const t = readPpm(renderPage(truth, 1, join(dir, `${f.id}.truth`), { dpi: DPI }));
    const inside = diffInsideBand(b, t, band);
    r.truthDiffRatio = inside.diff / inside.total;
    if (r.truthDiffRatio > 0.01) fail(`정답과 줄 안 화소 ${(r.truthDiffRatio * 100).toFixed(2)}% 다름`);
    if (diffOutsideBand(b, t, band) !== 0) fail('정답과 줄 밖 화소가 다름');
  } catch (e) {
    r.status = 'ERROR';
    r.notes.push(String(e.message ?? e));
  }
  results.push(r);
  console.log(r.status, r.id, r.truthDiffRatio !== undefined ? `정답 대비 ${(r.truthDiffRatio * 100).toFixed(3)}%` : '', r.notes.join(' / '));
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2));
```

- [ ] **Step 3: 실행**

Run: `node spike/exp/exp4-replace-existing.mjs`
Expected: fixture 4개 모두 `PASS`.

**통과 기준(항목 1)**: fixture 4개 모두 — 바꾼 글자를 `pdftotext`가 읽고, 폰트 개수가 그대로이고, 그 줄 밖 화소가 원본과 완전히 같고, 정답 PDF와 줄 안 화소 차이가 1% 이하이다.

정답과 차이가 1%를 넘으면 원인을 가린다. 이 실험은 글자 조각을 `Tj` 하나로 바꾸며 `TJ`의 글자 사이 조정값을 버린다. 원본이 조정값을 쓰는 문서라면 그것이 원인이다. `run.opIndex`의 원문 명령을 출력해 조정값이 있는지 확인하고, 있으면 "조정값 보존이 필요하다"를 보고서에 4단계 설계 요구로 적는다. 이 경우에도 기준은 바꾸지 않고 FAIL로 기록하되, 조정값을 유지하도록 `setRunCodes`를 고쳐 다시 실행한 결과를 함께 적는다.

- [ ] **Step 4: 눈으로 확인**

Run:

```bash
for id in ko-nanumgothic ko-nanummyeongjo ko-pretendard en-times; do
  pdftoppm -r 150 -png -singlefile spike/out/exp4/$id.pdf spike/out/exp4/$id.look
done
```

Read 도구로 `spike/out/exp4/ko-nanumgothic.look.png`를 비롯한 네 그림을 열어, 바뀐 낱말이 주변 글자와 폰트·크기·기준선·자간에서 구별되지 않는지 확인한다. 구별되는 점이 보이면 PASS 판정과 별개로 보고서에 적는다.

- [ ] **Step 5: 커밋**

```bash
git add spike/lib/edit.mjs spike/exp/exp4-replace-existing.mjs
git commit -m "기존 글자로 바꾸는 실험 추가"
```

---

### Task 7: 없는 글자를 두 번째 폰트 조각으로 추가하기 (항목 3)

"기간"을 "해지"로 바꾼다. "해"와 "지"는 원본 폰트 조각에 없다. 같은 폰트 파일에서 두 글자만 담은 폰트 조각을 새로 넣고, 그 낱말만 새 조각으로 찍는다. 원본 폰트 조각은 건드리지 않는다.

**Files:**
- Create: `spike/exp/exp5-add-font.mjs`

**Interfaces:**
- Consumes: Task 6의 모든 것, `findFontFile`, `FIXTURES[].ps`

- [ ] **Step 1: 실험 스크립트**

`spike/exp/exp5-add-font.mjs`:

```js
// 항목 3: 원본 폰트 조각에 없는 글자를, 같은 폰트 파일로 만든 두 번째 폰트 조각으로 넣는다.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as fontkit from '@cantoo/fontkit';
import { PDFName, PDFDict } from '@cantoo/pdf-lib';
import { FIXTURES, FIXTURE_DIR, OUT_DIR, findFontFile } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { encodeWithExisting, codesToBytes, lineBand, diffOutsideBand, diffInsideBand } from '../lib/edit.mjs';
import { renderPage, readPpm } from '../lib/render.mjs';

const DPI = 150;
const NEW_FONT = 'MPF1'; // 쪽 자원에 등록할 새 폰트 이름
const dir = join(OUT_DIR, 'exp5');
mkdirSync(dir, { recursive: true });
const results = [];

// 글자열을 "원본 폰트로 쓸 수 있는 구간"과 "새 폰트가 필요한 구간"으로 나눈다.
function segment(info, text) {
  const codes = encodeWithExisting(info, text);
  const segs = [];
  [...text].forEach((ch, k) => {
    const needsNew = codes[k] === null;
    const last = segs[segs.length - 1];
    if (last && last.needsNew === needsNew) { last.text += ch; if (!needsNew) last.codes.push(codes[k]); }
    else segs.push({ needsNew, text: ch, codes: needsNew ? [] : [codes[k]] });
  });
  return segs;
}

for (const f of FIXTURES) {
  const [find, replace] = f.id.startsWith('en-') ? ['term', 'JUMBO'] : ['기간', '해지'];
  const src = join(FIXTURE_DIR, `${f.id}.pdf`);
  const truth = join(FIXTURE_DIR, `${f.id}-new.pdf`);
  const out = join(dir, `${f.id}.pdf`);
  const r = { id: f.id, status: 'PASS', notes: [] };
  const fail = (msg) => { r.status = 'FAIL'; r.notes.push(msg); };
  try {
    const doc = await loadPdf(src);
    doc.registerFontkit(fontkit);
    const page = doc.getPage(0);
    const fonts = pageFonts(page);
    const parsed = parseContent(readPageContent(page));
    const run = extractRuns(parsed.ops, fonts).find((x) => x.text.includes(find));
    if (!run) throw new Error(`"${find}"이 든 글자 조각을 찾지 못함`);
    const info = fonts.get(run.font);
    const segs = segment(info, run.text.replace(find, replace));
    r.newChars = segs.filter((s) => s.needsNew).map((s) => s.text).join('');
    if (!r.newChars) throw new Error('새 글자가 없음: 시험 문장을 확인할 것');

    // 같은 폰트 파일에서 필요한 글자만 담은 조각을 넣는다.
    const added = await doc.embedFont(readFileSync(findFontFile(f.family, f.style)), { subset: true, postscriptName: f.ps });
    page.node.Resources().lookup(PDFName.of('Font'), PDFDict).set(PDFName.of(NEW_FONT), added.ref);

    // 원래 명령을 지우고, 구간마다 "폰트 지정 + 글자 찍기"를 그 자리에 넣는다.
    const name = (v) => ({ t: 'name', v });
    const number = (v) => ({ t: 'num', v });
    const newOps = [];
    for (const s of segs) {
      newOps.push({ op: 'Tf', operands: [name(s.needsNew ? NEW_FONT : run.font), number(run.size)] });
      const bytes = s.needsNew ? added.encodeText(s.text).asBytes() : codesToBytes(s.codes, info.twoByte);
      newOps.push({ op: 'Tj', operands: [{ t: 'str', bytes }] });
    }
    newOps.push({ op: 'Tf', operands: [name(run.font), number(run.size)] });
    const original = parsed.ops[run.opIndex];
    if (original.op !== 'Tj' && original.op !== 'TJ') throw new Error(`이 실험이 다루지 않는 글자 명령: ${original.op}`);
    original.removed = true;
    parsed.ops.splice(run.opIndex + 1, 0, ...newOps);

    writePageContent(page, serializeContent(parsed));
    await savePdf(doc, out);

    const text = execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' });
    if (!text.includes(replace)) fail('pdftotext 결과에 바꾼 글자가 없음');
    r.fonts = execFileSync('pdffonts', [out], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean);
    if (r.fonts.length !== fonts.size + 1) fail(`폰트가 정확히 하나 늘어야 하는데 ${fonts.size} → ${r.fonts.length}`);

    const band = lineBand(run, page.getSize().height, DPI);
    const a = readPpm(renderPage(src, 1, join(dir, `${f.id}.orig`), { dpi: DPI }));
    const b = readPpm(renderPage(out, 1, join(dir, `${f.id}.out`), { dpi: DPI }));
    const outside = diffOutsideBand(a, b, band);
    if (outside !== 0) fail(`줄 밖에서 화소 ${outside}개 다름`);
    const t = readPpm(renderPage(truth, 1, join(dir, `${f.id}.truth`), { dpi: DPI }));
    const inside = diffInsideBand(b, t, band);
    r.truthDiffRatio = inside.diff / inside.total;
    if (r.truthDiffRatio > 0.01) fail(`정답과 줄 안 화소 ${(r.truthDiffRatio * 100).toFixed(2)}% 다름`);
    r.sizeGrowth = readFileSync(out).length - readFileSync(src).length;
  } catch (e) {
    r.status = 'ERROR';
    r.notes.push(String(e.message ?? e));
  }
  results.push(r);
  console.log(r.status, r.id, `새 글자 "${r.newChars ?? ''}"`, r.truthDiffRatio !== undefined ? `정답 대비 ${(r.truthDiffRatio * 100).toFixed(3)}%` : '', `크기 증가 ${r.sizeGrowth ?? '-'}B`, r.notes.join(' / '));
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2));
```

- [ ] **Step 2: 실행**

Run: `node spike/exp/exp5-add-font.mjs`
Expected: fixture 4개 모두 `PASS`.

**통과 기준(항목 3)**: fixture 4개 모두 — 바꾼 글자를 `pdftotext`가 읽고, 폰트가 정확히 하나 늘고, 그 줄 밖 화소가 원본과 완전히 같고, 정답 PDF와 줄 안 화소 차이가 1% 이하이다. 네 fixture는 폰트 형식이 다르므로(TrueType 묶음, CFF 기반 OTF, 라틴 TrueType) 형식별 결과를 따로 적는다.

함께 기록할 것:
- `sizeGrowth`: 새 폰트 조각 때문에 늘어난 바이트. 글자 두 개에 수백 KB 이상 늘면 "필요한 글자만 담기"가 제대로 되지 않은 것이다. 그 폰트 형식과 수치를 적는다.
- 폰트 묶음(.ttc)을 `embedFont`가 받지 못하고 오류를 내면, fontkit으로 묶음에서 해당 폰트를 꺼내는 방법을 `spike/node_modules/@cantoo/pdf-lib/src/core/embedders/CustomFontEmbedder.ts`에서 확인해 맞춘다. 맞추지 못하면 ERROR로 기록한다.

- [ ] **Step 3: 눈으로 확인**

Run:

```bash
for id in ko-nanumgothic ko-nanummyeongjo ko-pretendard en-times; do
  pdftoppm -r 150 -png -singlefile spike/out/exp5/$id.pdf spike/out/exp5/$id.look
  pdftoppm -r 150 -png -singlefile spike/fixtures/pdf/$id-new.pdf spike/out/exp5/$id.truth-look
done
```

Read 도구로 각 fixture의 `.look.png`와 `.truth-look.png`를 나란히 열어, 새 글자가 주변 글자·정답과 폰트·크기·기준선·자간에서 구별되지 않는지 확인한다.

- [ ] **Step 4: 커밋**

```bash
git add spike/exp/exp5-add-font.mjs
git commit -m "두 번째 폰트 조각으로 글자를 추가하는 실험 추가"
```

---

### Task 8: 같은 폰트 판정 (항목 4)

PDF에 적힌 폰트 이름만 믿으면 버전이나 굵기가 다른 폰트를 "같다"고 볼 수 있다. PDF 안의 폰트 조각과 후보 폰트 파일에 공통으로 있는 글자의 폭과 윤곽을 비교해, 맞는 폰트와 틀린 폰트를 가를 수 있는지 확인한다.

**Files:**
- Create: `spike/exp/exp6-font-identity.mjs`

**Interfaces:**
- Consumes: `pageFonts`, `FontInfo.fontProgram()`, `findFontFile`, `FIXTURES`

- [ ] **Step 1: 실험 스크립트**

`spike/exp/exp6-font-identity.mjs`:

```js
// 항목 4: PDF 안의 폰트 조각과 후보 폰트 파일이 같은 폰트인지 글자 폭·윤곽으로 판정한다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as fontkit from '@cantoo/fontkit';
import { FIXTURES, FIXTURE_DIR, OUT_DIR, findFontFile } from '../lib/targets.mjs';
import { loadPdf } from '../lib/pdf-io.mjs';
import { pageFonts } from '../lib/font-info.mjs';

const dir = join(OUT_DIR, 'exp6');
mkdirSync(dir, { recursive: true });

function openCandidate(f) {
  const font = fontkit.create(readFileSync(findFontFile(f.family, f.style)));
  return font.fonts ? font.fonts.find((x) => x.postscriptName === f.ps) : font;
}

// 윤곽을 em 단위로 맞춘 뒤 문자열로 만든다. 단위(unitsPerEm)가 달라도 비교된다.
const outline = (glyph, upm) =>
  glyph.path.commands.map((c) => `${c.command}:${c.args.map((v) => Math.round((v / upm) * 2000)).join(',')}`).join('|');

function compare(info, candidate) {
  const res = { chars: 0, widthMatch: 0, outlineMatch: null, embeddedReadable: false, note: null };
  let embedded = null;
  try {
    const program = info.fontProgram();
    if (program) embedded = fontkit.create(program);
  } catch (e) {
    res.note = `폰트 조각을 fontkit이 읽지 못함: ${e.message}`;
  }
  res.embeddedReadable = Boolean(embedded);
  let outlineMatch = 0;
  for (const [code, str] of info.toUnicode ?? []) {
    if ([...str].length !== 1 || !str.trim()) continue;
    const cand = candidate.glyphForCodePoint(str.codePointAt(0));
    if (!cand || cand.id === 0) continue;
    res.chars++;
    // 폭: PDF에 적힌 폭(1000분율)과 후보 폰트의 폭
    if (Math.abs(info.widthOf(code) - (cand.advanceWidth / candidate.unitsPerEm) * 1000) <= 1) res.widthMatch++;
    // 윤곽: 합성 폰트에서 코드가 곧 글자 번호라고 보고 비교한다(Identity 대응 가정)
    if (embedded && info.twoByte) {
      const own = embedded.getGlyph(code);
      if (own && outline(own, embedded.unitsPerEm) === outline(cand, candidate.unitsPerEm)) outlineMatch++;
    }
  }
  if (embedded && info.twoByte) res.outlineMatch = outlineMatch;
  return res;
}

const rows = [];
for (const f of FIXTURES) {
  const doc = await loadPdf(join(FIXTURE_DIR, `${f.id}.pdf`));
  const info = [...pageFonts(doc.getPage(0)).values()][0];
  for (const cand of FIXTURES) {
    const c = compare(info, openCandidate(cand));
    const ratio = (n) => (n === null ? null : c.chars ? n / c.chars : 0);
    const row = {
      pdf: f.id, candidate: cand.id, expected: f.id === cand.id ? '같음' : '다름', chars: c.chars,
      width: ratio(c.widthMatch), outline: ratio(c.outlineMatch), subtype: info.subtype, fontFile: info.fontFileKey, note: c.note,
    };
    rows.push(row);
  }
}
console.table(rows.map((r) => ({ ...r, width: r.width?.toFixed(2), outline: r.outline?.toFixed(2) ?? '-' })));

// 판정: 맞는 후보의 점수는 0.99 이상, 틀린 후보의 점수는 0.5 미만이어야 가를 수 있다.
const separable = (key) => {
  const usable = rows.filter((r) => r[key] !== null && r.chars >= 5);
  const same = usable.filter((r) => r.expected === '같음');
  const diff = usable.filter((r) => r.expected === '다름');
  return { tested: usable.length, ok: same.length > 0 && same.every((r) => r[key] >= 0.99) && diff.every((r) => r[key] < 0.5) };
};
const verdict = { width: separable('width'), outline: separable('outline') };
console.log('폭만으로 구분:', verdict.width, '/ 윤곽으로 구분:', verdict.outline);
writeFileSync(join(dir, 'results.json'), JSON.stringify({ rows, verdict }, null, 2));
```

- [ ] **Step 2: 실행**

Run: `node spike/exp/exp6-font-identity.mjs`
Expected: 16행(문서 4 × 후보 4) 표와 두 판정이 나온다. 한글은 글자 폭이 폰트마다 같은 경우가 많아 "폭만으로 구분"은 `ok: false`로 나올 것으로 예상한다(예상일 뿐이며 실제 출력으로 판정한다).

**통과 기준(항목 4)**: 폭과 윤곽 중 **하나 이상의 방법으로**, 모든 fixture에서 맞는 후보는 0.99 이상, 틀린 후보는 0.5 미만으로 갈린다.

부분 통과로 기록할 경우:
- 윤곽 비교가 일부 폰트 형식에서만 되는 경우(예: CFF 기반 폰트 조각을 fontkit이 읽지 못함, 합성 폰트가 아니라 코드와 글자 번호가 대응하지 않음). 어느 형식에서 되고 어느 형식에서 안 되는지를 `note`·`subtype`·`fontFile`과 함께 표로 적는다. 안 되는 형식은 4단계 스펙에서 다른 판정 방법(그 글자를 두 폰트로 각각 그려 화소 비교 등)을 정해야 한다고 적는다.

- [ ] **Step 3: 커밋**

```bash
git add spike/exp/exp6-font-identity.mjs
git commit -m "같은 폰트 판정 실험 추가"
```

---

### Task 9: 지운 내용의 잔존 여부와 암호 문서 (항목 5, 6)

**Files:**
- Create: `spike/exp/exp7-deleted-content.mjs`, `spike/exp/exp8-encryption.mjs`

**Interfaces:**
- Consumes: `loadPdf`, `savePdf`, `readPageContent`, `writePageContent`, `decodeStream`, `parseContent`, `serializeContent`, `pageFonts`, `extractRuns`, `renderPage`, `readPpm`, `diffImages`

- [ ] **Step 1: 지운 내용 잔존 실험**

글자 조각 하나를 지우고 저장한 뒤, 결과 파일의 **모든** 스트림을 풀어 지운 글자의 바이트가 남아 있는지 찾는다. 옛 내용 스트림을 명시적으로 지운 경우와 지우지 않은 경우를 둘 다 본다.

`spike/exp/exp7-deleted-content.mjs`:

```js
// 항목 5: 지운 글자가 저장된 파일에 남는지 확인한다.
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PDFRawStream } from '@cantoo/pdf-lib';
import { FIXTURE_DIR, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf, decodeStream } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { codesToBytes } from '../lib/edit.mjs';

const dir = join(OUT_DIR, 'exp7');
mkdirSync(dir, { recursive: true });
const SECRET = '성실히';
const results = [];

for (const deleteOld of [true, false]) {
  const out = join(dir, `deleted-${deleteOld ? 'explicit' : 'implicit'}.pdf`);
  const doc = await loadPdf(join(FIXTURE_DIR, 'ko-nanumgothic.pdf'));
  const page = doc.getPage(0);
  const fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  const run = extractRuns(parsed.ops, fonts).find((x) => x.text.includes(SECRET));
  if (!run) throw new Error(`"${SECRET}"이 든 글자 조각을 찾지 못함`);
  // 지운 글자의 코드 바이트. 결과 파일의 스트림에서 이 바이트열(원문·16진 표기 모두)을 찾는다.
  const at = run.text.indexOf(SECRET);
  const secretBytes = Buffer.from(codesToBytes(run.codes.slice(at, at + SECRET.length), fonts.get(run.font).twoByte));
  parsed.ops[run.opIndex].removed = true;
  writePageContent(page, serializeContent(parsed), { deleteOld });
  await savePdf(doc, out);

  const saved = await loadPdf(out);
  let streams = 0;
  let hits = 0;
  for (const [, obj] of saved.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    streams++;
    let data;
    try { data = Buffer.from(decodeStream(obj)); } catch { continue; }
    if (data.includes(secretBytes) || data.toString('latin1').toLowerCase().includes(secretBytes.toString('hex'))) hits++;
  }
  const visible = execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' }).includes(SECRET);
  const r = { deleteOld, streams, streamsContainingSecret: hits, pdftotextSeesSecret: visible };
  results.push(r);
  console.log(r);
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2));
```

Run: `node spike/exp/exp7-deleted-content.mjs`
Expected: 두 줄이 출력된다. `deleteOld: true`에서는 `streamsContainingSecret: 0`, `pdftotextSeesSecret: false`.

**통과 기준(항목 5)**: `deleteOld: true`일 때 `streamsContainingSecret`이 0이고 `pdftotextSeesSecret`이 false.

`deleteOld: false`의 결과는 판정이 아니라 **기록**이다. 0이 아니면 "pdf-lib는 참조가 끊긴 객체를 저장할 때 스스로 빼지 않으므로, 엔진이 옛 객체를 반드시 명시적으로 지워야 한다"를 4·5단계 설계 요구로 보고서에 적는다. 0이면 그 사실을 적는다.

주의: 글자 폭 정보나 글자 대응표에는 지운 글자의 흔적(그 글자가 폰트 조각에 있었다는 사실)이 남는다. 이 실험은 내용 명령의 잔존만 본다. 이 한계를 보고서에 적는다.

- [ ] **Step 2: 암호 문서 실험**

`spike/exp/exp8-encryption.mjs`:

```js
// 항목 6: 열기 암호 문서를 열고 같은 암호로 다시 저장할 수 있는지, 편집 제한 문서를 열 수 있는지 확인한다.
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURE_DIR, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { renderPage, readPpm, diffImages } from '../lib/render.mjs';

const dir = join(OUT_DIR, 'exp8');
mkdirSync(dir, { recursive: true });
const PASSWORD = 'test1234';
const results = {};
const attempt = async (label, fn) => {
  try { results[label] = { ok: true, value: await fn() }; }
  catch (e) { results[label] = { ok: false, error: String(e.message ?? e) }; }
  console.log(label, results[label]);
};
const info = (path, password) => {
  try { return execFileSync('pdfinfo', [...(password ? ['-upw', password] : []), path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).match(/Encrypted:.*/)?.[0] ?? 'Encrypted 줄 없음'; }
  catch (e) { return `열 수 없음: ${String(e.stderr ?? e.message).trim().split('\n')[0]}`; }
};
const roundtrip = (doc) => {
  const page = doc.getPage(0);
  writePageContent(page, serializeContent(parseContent(readPageContent(page))));
};
const sameRender = (a, aPw, b, bPw, tag) =>
  diffImages(readPpm(renderPage(a, 1, join(dir, `${tag}.a`), { password: aPw })), readPpm(renderPage(b, 1, join(dir, `${tag}.b`), { password: bPw }))).same;

// --- 열기 암호 문서 ---
const open = join(FIXTURE_DIR, 'ko-nanumgothic-open.pdf');
if (existsSync(open)) {
  await attempt('열기암호: 암호 없이 열기(실패해야 정상)', async () => { await loadPdf(open); return '열림'; });
  await attempt('열기암호: 틀린 암호로 열기(실패해야 정상)', async () => { await loadPdf(open, { password: 'wrong' }); return '열림'; });
  await attempt('열기암호: 맞는 암호로 열어 그대로 저장', async () => {
    const doc = await loadPdf(open, { password: PASSWORD });
    roundtrip(doc);
    const out = join(dir, 'open-saved-plain.pdf');
    await savePdf(doc, out);
    return { 암호없이: info(out), 암호로: info(out, PASSWORD) };
  });
  await attempt('열기암호: 맞는 암호로 열어 같은 암호를 걸어 저장', async () => {
    const doc = await loadPdf(open, { password: PASSWORD });
    roundtrip(doc);
    doc.encrypt({ userPassword: PASSWORD, ownerPassword: PASSWORD });
    const out = join(dir, 'open-saved-encrypted.pdf');
    await savePdf(doc, out);
    return { 암호없이: info(out), 암호로: info(out, PASSWORD), 그림같음: sameRender(open, PASSWORD, out, PASSWORD, 'open') };
  });
} else console.log('열기 암호 fixture 없음: Task 1 Step 4의 대체 스크립트로 먼저 만들 것');

// --- 편집 제한 문서 (권한 암호만 있음) ---
const restricted = join(FIXTURE_DIR, 'ko-nanumgothic-restricted.pdf');
if (existsSync(restricted)) {
  for (const [label, options] of [['옵션 없음', {}], ['빈 암호', { password: '' }], ['암호화 무시', { ignoreEncryption: true }], ['권한 암호', { password: 'owner1234' }]]) {
    await attempt(`편집제한: ${label}으로 열어 저장`, async () => {
      const doc = await loadPdf(restricted, options);
      roundtrip(doc);
      const out = join(dir, `restricted-${label.replace(/\s/g, '')}.pdf`);
      await savePdf(doc, out);
      return { 결과: info(out), 그림같음: sameRender(restricted, undefined, out, undefined, `restricted-${label.replace(/\s/g, '')}`) };
    });
  }
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2));
```

Run: `node spike/exp/exp8-encryption.mjs`
Expected: 시도마다 한 줄씩 결과가 나온다.

**통과 기준(항목 6)**:
- 열기 암호: "같은 암호를 걸어 저장"한 파일이 암호 없이는 열리지 않고(`열 수 없음`), 암호로는 열리며, 그림이 원본과 같다.
- 편집 제한: 네 가지 여는 방법 중 **하나 이상**이 성공하고, 그 결과의 그림이 원본과 같다. 성공한 방법과 결과 파일의 `Encrypted` 상태를 그대로 기록한다(스펙 2.2는 "권한 암호를 모르면 결과 파일에 제한이 없다"고 정했으므로, 제한이 풀린 채 저장되는 것은 실패가 아니다).

"암호화 무시"로 연 결과의 그림이 깨져 있으면(암호화된 내용을 그대로 다뤘기 때문) 그 방법은 실패로 적는다.

- [ ] **Step 3: 커밋**

```bash
git add spike/exp/exp7-deleted-content.mjs spike/exp/exp8-encryption.mjs
git commit -m "지운 내용 잔존과 암호 문서 실험 추가"
```

---

### Task 10: 다른 표시 엔진에서의 확인 (항목 7)

지금까지의 그림 비교는 모두 poppler로 했다. 수정한 PDF가 macOS 표시 엔진과 PDF.js에서도 정상으로 보이는지 확인한다.

**Files:**
- Create: `spike/exp/exp9-viewers.mjs`, `spike/exp/pdfjs-view.html`

- [ ] **Step 1: macOS 표시 엔진으로 그림 만들기**

`spike/exp/exp9-viewers.mjs`:

```js
// 항목 7: 수정한 PDF를 macOS 표시 엔진(Quick Look)으로 그림으로 만든다.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/targets.mjs';

const dir = join(OUT_DIR, 'exp9');
const manual = join(dir, 'manual-check');
mkdirSync(manual, { recursive: true });

for (const exp of ['exp4', 'exp5']) {
  const src = join(OUT_DIR, exp);
  if (!existsSync(src)) { console.log(`${exp} 산출물 없음: 먼저 실행할 것`); continue; }
  for (const f of readdirSync(src).filter((x) => x.endsWith('.pdf'))) {
    const copy = join(manual, `${exp}-${f}`);
    copyFileSync(join(src, f), copy);
    execFileSync('qlmanage', ['-t', '-s', '1600', '-o', dir, copy], { stdio: 'ignore' });
    console.log('그림 생성:', join(dir, `${exp}-${f}.png`));
  }
}
console.log('사용자 직접 확인용 폴더:', manual);
```

Run: `node spike/exp/exp9-viewers.mjs`
Expected: `spike/out/exp9/exp4-ko-nanumgothic.pdf.png`를 비롯해 8개 그림이 만들어진다.

Read 도구로 8개 그림을 모두 열어 확인한다: 글자가 깨지거나(네모·물음표) 빠지지 않았는지, 바뀐 낱말이 주변 글자와 구별되지 않는지.

- [ ] **Step 2: PDF.js 화면 표시 확인**

`spike/exp/pdfjs-view.html`:

```html
<!doctype html>
<meta charset="utf-8">
<title>loading</title>
<canvas id="c"></canvas>
<script type="module">
  // 사용: /exp/pdfjs-view.html?f=/out/exp5/ko-nanumgothic.pdf
  import * as pdfjs from '/node_modules/pdfjs-dist/build/pdf.mjs';
  pdfjs.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
  try {
    const url = new URLSearchParams(location.search).get('f');
    const doc = await pdfjs.getDocument({
      url,
      cMapUrl: '/node_modules/pdfjs-dist/cmaps/',
      standardFontDataUrl: '/node_modules/pdfjs-dist/standard_fonts/',
      wasmUrl: '/node_modules/pdfjs-dist/wasm/',
    }).promise;
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.getElementById('c');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    document.title = 'rendered';
  } catch (e) {
    document.title = 'error';
    document.body.append(String(e));
  }
</script>
```

정적 파일 서버를 띄운다(백그라운드 실행):

Run: `python3 -m http.server 8765 --directory spike --bind 127.0.0.1`

Playwright MCP로 다음 8개 주소를 차례로 열고, 탭 제목이 `rendered`가 된 뒤 화면을 캡처한다. 캡처는 `spike/out/exp9/pdfjs-<실험>-<id>.png`로 저장한다.

```
http://127.0.0.1:8765/exp/pdfjs-view.html?f=/out/exp4/ko-nanumgothic.pdf
http://127.0.0.1:8765/exp/pdfjs-view.html?f=/out/exp4/ko-nanummyeongjo.pdf
http://127.0.0.1:8765/exp/pdfjs-view.html?f=/out/exp4/ko-pretendard.pdf
http://127.0.0.1:8765/exp/pdfjs-view.html?f=/out/exp4/en-times.pdf
http://127.0.0.1:8765/exp/pdfjs-view.html?f=/out/exp5/ko-nanumgothic.pdf
http://127.0.0.1:8765/exp/pdfjs-view.html?f=/out/exp5/ko-nanummyeongjo.pdf
http://127.0.0.1:8765/exp/pdfjs-view.html?f=/out/exp5/ko-pretendard.pdf
http://127.0.0.1:8765/exp/pdfjs-view.html?f=/out/exp5/en-times.pdf
```

Expected: 8개 모두 제목이 `rendered`이고, 캡처에서 글자가 깨지지 않으며 바뀐 낱말이 주변 글자와 구별되지 않는다. 제목이 `error`면 화면에 찍힌 오류 문구를 기록한다. 브라우저 콘솔에 폰트 관련 경고가 있으면 함께 기록한다.

확인이 끝나면 서버를 끈다.

**통과 기준(항목 7)**: exp4·exp5의 결과 8개가 poppler(Task 6·7에서 확인), macOS 표시 엔진, PDF.js 세 엔진 모두에서 글자 깨짐 없이 표시된다.

**이 계획으로 확인하지 못하는 것**: Chrome 내장 뷰어와 Adobe Acrobat Reader에서의 표시. 사용자가 `spike/out/exp9/manual-check/`의 PDF를 직접 열어 확인해야 하며, 보고서에 "확인하지 못함, 사용자 확인 필요"로 적는다.

- [ ] **Step 3: 커밋**

```bash
git add spike/exp/exp9-viewers.mjs spike/exp/pdfjs-view.html
git commit -m "다른 표시 엔진 확인 실험 추가"
```

---

### Task 11: 결과 보고서와 판정

**Files:**
- Create: `docs/superpowers/spike/2026-12-03-stage1a-results.md`

- [ ] **Step 1: 전체 실험을 처음부터 다시 실행**

실험 코드를 고친 것이 있으므로, 보고서의 수치는 마지막 코드로 한 번에 다시 돌린 결과로 쓴다.

Run:

```bash
node --test spike/lib/ \
 && node spike/exp/exp1-inventory.mjs \
 && node spike/exp/exp2-roundtrip.mjs \
 && node spike/exp/exp3-positions.mjs \
 && node spike/exp/exp4-replace-existing.mjs \
 && node spike/exp/exp5-add-font.mjs \
 && node spike/exp/exp6-font-identity.mjs \
 && node spike/exp/exp7-deleted-content.mjs \
 && node spike/exp/exp8-encryption.mjs \
 && node spike/exp/exp9-viewers.mjs
```

Expected: 단위 테스트 16개 PASS, 각 실험이 끝까지 실행되고 `spike/out/exp*/results.json`(exp1은 `inventory.json`)이 갱신된다.

- [ ] **Step 2: 보고서 작성**

`docs/superpowers/spike/2026-12-03-stage1a-results.md`를 아래 구성으로 쓴다. 모든 수치는 Step 1의 출력과 `results.json`에서 그대로 옮긴다.

```markdown
# 1A단계 사전 검증 결과

- 실행일:
- 대상: fixture 14개, 실제 샘플 N개 (샘플이 없었으면 "없음"이라고 쓴다)
- 라이브러리: @cantoo/pdf-lib 2.11.1, @cantoo/fontkit 2.0.12, pdfjs-dist 6.5.438

## 판정 요약

| 항목 | 기준 | 결과 | 판정 |
|---|---|---|---|
| 1. 기존 글자로 바꾸기 | fixture 4개 모두 통과 | | 통과 / 실패 |
| 2. 글자·폭·위치 계산 | fixture에서 위치·글자 일치 ≥ 99% | | |
| 3. 두 번째 폰트 조각 추가 | fixture 4개 모두 통과 | | |
| 4. 같은 폰트 판정 | 맞는 후보 ≥ 0.99, 틀린 후보 < 0.5 | | 통과 / 부분 통과 / 실패 |
| 5. 지운 내용 잔존 없음 | 명시 삭제 시 잔존 0 | | |
| 6. 암호 문서 | 열기 암호 재적용, 편집 제한 문서 열기 | | |
| 7. 표시 엔진 | poppler·macOS·PDF.js에서 정상 | | |

## 항목별 결과
(항목마다: 실행한 명령, 수치 표, 실패·오류의 원문 메시지, 눈으로 확인한 내용)

## 실제 샘플에서 드러난 것
(문서 조사 표: 폰트 종류, 대응표 없는 폰트, 폰트 프로그램 없는 폰트, Identity-H가 아닌 인코딩, 폼 묶음, 보이지 않는 글자. 왕복·위치 실험의 샘플별 수치와 실패 원인 분류)

## 확인하지 못한 것
(Chrome 내장 뷰어, Acrobat Reader, 그 밖에 실행하지 못한 항목과 이유)

## 본 개발에 넘기는 설계 요구
(실험에서 드러난 것: TJ 조정값 보존 필요 여부, 옛 객체 명시 삭제 필요 여부, 윤곽 비교가 안 되는 폰트 형식, 폰트 묶음 처리, 새 폰트 조각의 크기 증가, 그 밖)

## 결론
(셋 중 하나)
- 접근 방식 유지: 7개 항목이 모두 통과했다.
- 조건부 유지: 실패·부분 통과 항목이 있으나 대응 방법이 있다. 항목과 대응 방법, 그 근거를 적는다.
- 재검토 필요: 핵심 항목(1, 2, 3)이 실패했다. 실패 원인과 대안을 적고 사용자 결정을 받는다.
```

- [ ] **Step 3: 스펙과 대조**

스펙 `docs/superpowers/specs/2026-12-03-pdf-editor-design.md`의 4.1 일곱 항목을 하나씩 보며, 보고서의 판정 요약에 대응하는 줄이 있고 근거 수치가 채워졌는지 확인한다. 비어 있거나 "예상"으로 적힌 줄이 있으면 실제 결과로 바꾸거나 "확인하지 못함"으로 고친다.

- [ ] **Step 4: 커밋**

```bash
git add docs/superpowers/spike/2026-12-03-stage1a-results.md
git commit -m "1A단계 사전 검증 결과 보고서 추가"
```

- [ ] **Step 5: 사용자에게 보고하고 결정받기**

판정 요약 표와 결론을 사용자에게 전한다. 확인하지 못한 항목(Chrome 내장 뷰어, Acrobat Reader)은 `spike/out/exp9/manual-check/`의 파일을 직접 열어 봐 달라고 요청한다. 결론이 "조건부 유지"나 "재검토 필요"면 다음 단계(1B 계획 작성)로 넘어가기 전에 결정을 받는다.
