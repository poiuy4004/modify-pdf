// Task 7: 다른 프로그램이 만든 암호 문서를 열 수 있는지, 저장할 때 권한을 지킬 수 있는지.
// 실행(출력은 spike/out/exp27/, 커밋하지 않음. 만든 대상은 지우지 않고 실행 번호로 남긴다):
//   node spike/exp/exp27-encryption-variants.mjs                  새 실행 run-NN 을 만들고 측정
//   node spike/exp/exp27-encryption-variants.mjs measure run-NN   이미 만든 실행을 다시 측정
//   node spike/exp/exp27-encryption-variants.mjs batch            LibreOffice AES-256 반복 묶음 batch-NN 을 만들고 측정
//   node spike/exp/exp27-encryption-variants.mjs batch-measure batch-NN
//
// 역사: 첫 커밋 7665938 에서 대상·기준·대조·기대를 고정했다. b67629d 는 대상 확인 ERROR 를 기록으로 바꾸고 대상을 바꿨다
// (lo20-restricted 제외, Step 4 대체). f1d0f27 은 반복 측정·C7b 를 더했다. 아래 "수정 1차"(검토 지적 반영)는 이 파일의
// 수정 1차 커밋이 측정보다 먼저다. 1~3차 실행은 실행마다 대상을 지우고 새로 만들었다 — 수정 1차부터는 남긴다.
//
// ===== 대상(Step 1). 암호는 시험용 값: 열기 user1234, 권한 owner1234, 틀린 암호 wrong-pass-0 =====
//   (a) Quartz(CGPDFContext, spike/fixtures/make-quartz-encrypted.swift). 키 길이 지정 안 함·128 → AES-128(V4 R4 AESV2),
//       40~96 → RC4(V2 R3, Length=키 길이). (1차 보고서의 "40 도 AES-128, RC4 는 못 만듦"은 틀림 — 대상 만들기 시험에서
//       키 길이 자리에 '-' 를 줬다. 검토에서 바로잡음.)
//       AES-128: q-open(열기만), q-open-restricted(열기+권한, 권한 17), q-restricted(권한만, 권한 3).
//       수정 1차 추가 RC4: q40-open, q40-open-restricted(권한 17), q40-restricted(권한 3), q96-open-restricted(권한 17).
//       Quartz RC4(V2 R3 Length 40/96)는 pdf-lib 프로필(RC4-40 = V1 R2, RC4-128 = V2 R3 Length 128)에 없다.
//   (b) LibreOffice(옵션 이름은 설치본 도움말 pdf_params.html). SelectPdfVersion 17 → RC4-128(V2 R3), 20(도움말에 없음) →
//       AES-256(V5 R6). lo17-open / lo17-restricted / lo17-open-restricted, lo20-open / lo20-open-restricted.
//       lo20-restricted 는 LibreOffice 가 암호화하지 않아(Encrypt 없음) 대상을 구하지 못함으로 기록만 한다.
//       권한 제한: Printing 1, Changes 0, EnableCopyingOfContent false, EnableTextAccessForAccessibilityTools true.
//   (c) 공개 표본: samples/public 을 pdfinfo 로 다시 본다. 암호 문서가 있으면 ERROR(구현하지 않음).
//   (d) 1A exp8 의 pdf-lib AES-256(열기=권한 test1234).
//   기준 글자: 같은 내용을 암호 없이 만든 쌍둥이 문서의 pdftotext(빈칸 없앰). 쌍둥이 글자가 원문과 다르면 ERROR.
//   poppler 가 대상을 맞는 암호로 읽는지는 기록만 한다(b67629d 부터).
//
// ===== Step 2 통과 기준(대상마다, 7665938 에서 고정, 바꾸지 않음) =====
//   ① pdf-lib 가 맞는 암호(권한 암호만이면 '')로 열고 암호 없이 다시 저장한 파일의 pdftotext 가 기준과 같다
//   ② pdf-lib 가 틀린 암호를 거부한다 ③ pdfjs-dist(Node)가 맞는 암호(권한 암호만이면 암호 없이)로 열고 글자가 기준과 같다
//   ④ 열기 암호 문서는 pdfjs 가 틀린 암호를 PasswordException code 2 로 거부한다. 권한 암호만 문서의 pdfjs 틀린 암호는
//   측정 전에 판정에서 뺐다(제품은 묻지 않음) — 기록은 한다.
//   수정 1차: **LibreOffice AES-256 방식은 한 장이 아니라 묶음으로 판정한다.** batch 에서 lo20-open 30장 +
//   lo20-open-restricted 30장을 고르지 않고 모두 Step 2 에 넣어 통과 수/60 을 낸다. 방식 판정 PASS = 60/60.
//   (비교용으로 pdf-lib AES-256 30장도 같은 검사를 받는다 — 판정 아님.) 실행 단위 대상의 lo20 한 장 결과는 기록이다.
//   묶음에서 함께 세는 것(판정 아님): poppler 열기 암호 글자, poppler 권한 암호(열기 암호만 문서는 열기 암호를 -opw 로)
//   열림, poppler "Missing 'endstream'" 경고, /Length 어긋난 스트림 수(spike/lib/stream-length.mjs), macOS CG 암호 해제와
//   CG 그림(쌍둥이 그림과 비교, 어두운 화소 수), PDFKit 글자.
//
// ===== Step 3(됨/안 됨) =====
//   원본 P → pdf-lib permissions, 같은 알고리즘·같은 열기 암호·(알면) 같은 권한 암호로 다시 건다. 됨 = pdfinfo 권한 부분
//   (print/copy/change/addNotes)과 algorithm, V/R/Length/CFM/P, pdfjs getPermissions 가 원본과 같고, 열기 암호로 열려
//   글자 같음, 권한 암호로 열림(pdf-lib), 틀린 암호 거부. 권한 암호를 모를 때는 임의 권한 암호.
//   수정 1차: 원래 권한 암호가 결과에서 통하는지를 poppler 로도 잰다(열기 암호가 있는 파일만 — 권한 암호만 문서는
//   poppler 가 빈 열기 암호로 열어 구분 못 함 → null).
//   수정 1차: pdf-lib 에 같은 방식이 없으면(algorithm null) "안 됨(같은 방식 없음)"으로 적고, 대신 RC4-128 과 AES-256 으로
//   올려 다시 건다. 올림 판정 "권한 같음" = P·pdfjs getPermissions·pdfinfo 권한 부분이 같고 열기/권한/틀린 암호가 위와 같음
//   (방식 칸 V/R/Length/CFM/algorithm 은 달라지는 것이 당연하므로 기록만).
//
// ===== Step 4(됨/안 됨): 우리가 pdf-lib 로 건 AES-256 =====
//   (d) / lo20-open 을 Step 3 으로 다시 건 것 / q-restricted 를 AES-256 으로(권한 암호만) / lo17-open 을 기본값 AES-256 으로 /
//   수정 1차 추가: lo17-open-restricted 를 AES-256 으로(열기 user1234 ≠ 권한 owner1234, 제한 걸림) /
//   여러 쪽 문서(LibreOffice 로 3쪽 평문을 만들어 같은 암호·제한으로 AES-256).
//   PDF.js 됨 = 헤드리스 Chrome 에서 맞는 암호로 1쪽을 그려 쌍둥이 그림과 화소까지 같음, 틀린 암호 거부, Node pdfjs 의
//   쪽 수와 모든 쪽 글자가 쌍둥이와 같음. macOS 됨 = CG 암호 해제(또는 처음부터 풀림), PDFKit 모든 쪽 글자가 기준과 같음,
//   CG·PDFKit 쪽 수가 쌍둥이와 같음, CG 1쪽 그림이 쌍둥이와 같음, 틀린 암호는 CG·PDFKit 모두 거부.
//
// ===== 양성 대조(모두 "다름/거부 안 됨/열림"으로 잡혀야 함) =====
//   C1 글자 비교기 / C2 복호화 없이 연 것 / C3 pdf-lib 거부 검출기 / C4 pdfjs 거부 검출기 / C5 권한 비교기(copying 뒤집음) /
//   C6 알고리즘 비교기 / C7 그림 비교기(크기 다른 쌍둥이) / C7b 그림 비교기(같은 크기, 낱말 하나 다름) / C8 macOS 거부 검출기
//   수정 1차 추가: C9 /Length 검사기 — 우리 AES-256 파일의 직접 /Length 하나를 1 줄인 사본에서 어긋남을 잡음.
//   C10 Step 2 판정기 — lo17-open-restricted 사본의 모든 스트림 가운데 바이트를 뒤집은 파일이 FAIL.
//   C11 poppler 원래 권한 암호 검출기 — 권한 암호를 알고 다시 건 q-open-restricted 결과에서 "열림"을 보고.
//   C12 쪽 수 비교기 — 3쪽 문서를 1쪽 쌍둥이와 비교하면 다름.
//
// ===== 측정 전 기대 =====
//   (7665938) Step 2 전부 PASS(lo20 가 가장 불확실), pdfjs getPermissions = P, 빈 암호 저장 = Encrypted: no,
//   Step 3 됨, Step 4 됨. (이 기대들의 결과는 1차 보고서에 있음.)
//   수정 1차 기대: Quartz RC4 4개 Step 2 PASS(검토자가 q40 한 장을 pdf-lib·pdfjs 로 엶). Step 3 은 4개 모두 "안 됨(같은
//   방식 없음)", RC4-128·AES-256 올림은 권한 같음·열림 정상. RC4-128 올림의 pdfinfo 줄은 원본과 같다(algorithm:RC4 로 같게
//   보임, Length 만 다름). LibreOffice AES-256 묶음: Step 2 통과 수 < 60(반복 측정 54~58/60 정도) → 방식 판정 FAIL.
//   /Length 어긋남은 LibreOffice AES-256 60/60(ToUnicode·Metadata 두 개), pdf-lib 0/30. poppler 경고도 LibreOffice 60/60.
//   CG 그림: 내용이 풀리지 않는 LibreOffice 파일은 흰 화면. 새 Step 4 두 파일 됨, 여러 쪽 문서 쪽 수 같음.
//   원래 권한 암호: 열기 암호가 있는 파일의 임의 권한 암호 결과에서 poppler 도 거부.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { PDFDocument } from '@cantoo/pdf-lib';
import { OUT_DIR, ROOT, FIXTURE_DIR } from '../lib/targets.mjs';
import { loadPdf, savePdf } from '../lib/pdf-io.mjs';
import { readEncryptInfo, permissionsFromP, permissionFlags } from '../lib/encryption-info.mjs';
import { checkStreamLengths } from '../lib/stream-length.mjs';
import { renderPdfjsMany } from '../lib/pdfjs-render.mjs';

const USER = 'user1234', OWNER = 'owner1234', WRONG = 'wrong-pass-0';
const BASE = join(OUT_DIR, 'exp27');
const BIN = join(BASE, 'bin');
let RUN, T, S3, MAC, RES; // 실행(또는 묶음) 폴더
const setRun = (dir) => { RUN = dir; T = join(dir, 'targets'); S3 = join(dir, 'step3'); MAC = join(dir, 'mac'); RES = join(dir, 'resave'); for (const d of [T, S3, MAC, RES]) mkdirSync(d, { recursive: true }); };
const nextDir = (parent, prefix) => {
  mkdirSync(parent, { recursive: true });
  const n = Math.max(0, ...readdirSync(parent).map((f) => Number(new RegExp(`^${prefix}-(\\d+)$`).exec(f)?.[1] ?? 0))) + 1;
  return join(parent, `${prefix}-${String(n).padStart(2, '0')}`);
};
const compact = (t) => t.replace(/\s+/g, '');
const firstLine = (e) => String(e?.stderr || e?.message || e).trim().split('\n')[0];
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

const KO_LINES = ['계약 기간은 3일 이내로 한다.', '갑과 을은 본 계약을 성실히 이행한다.', 'Contract No. 2026-001']; // make-fixtures.mjs 의 KO.base
const Q_LINES = ['Quartz encryption sample 2026', 'The quick brown fox jumps over the lazy dog 0123456789.', 'Contract amount 1,250,000 KRW due 2026-12-31.'];
const MULTI_PAGES = [KO_LINES, ['둘째 쪽 본문입니다.', 'Page two 2026'], ['셋째 쪽 끝.', 'Page three']];

// ---------- 대상 정의 ----------
const LO_RESTRICT = { RestrictPermissions: true, PermissionPassword: OWNER, Printing: 1, Changes: 0, EnableCopyingOfContent: false, EnableTextAccessForAccessibilityTools: true };
const LO_OPEN = { EncryptFile: true, DocumentOpenPassword: USER };
const TARGET_DEFS = [
  { id: 'q-open', maker: 'Quartz', kind: 'open', user: USER, owner: OWNER, twin: 'q-plain', quartz: [USER, OWNER, '128', '-'] },
  { id: 'q-open-restricted', maker: 'Quartz', kind: 'open', user: USER, owner: OWNER, twin: 'q-plain', quartz: [USER, OWNER, '128', '17'] },
  { id: 'q-restricted', maker: 'Quartz', kind: 'restricted', user: null, owner: OWNER, twin: 'q-plain', quartz: ['-', OWNER, '128', '3'] },
  { id: 'q40-open', maker: 'Quartz', kind: 'open', user: USER, owner: OWNER, twin: 'q-plain', quartz: [USER, OWNER, '40', '-'] },
  { id: 'q40-open-restricted', maker: 'Quartz', kind: 'open', user: USER, owner: OWNER, twin: 'q-plain', quartz: [USER, OWNER, '40', '17'] },
  { id: 'q40-restricted', maker: 'Quartz', kind: 'restricted', user: null, owner: OWNER, twin: 'q-plain', quartz: ['-', OWNER, '40', '3'] },
  { id: 'q96-open-restricted', maker: 'Quartz', kind: 'open', user: USER, owner: OWNER, twin: 'q-plain', quartz: [USER, OWNER, '96', '17'] },
  { id: 'lo17-open', maker: 'LibreOffice', kind: 'open', user: USER, owner: null, twin: 'lo17-plain', lo: { v: 17, o: LO_OPEN } },
  { id: 'lo17-restricted', maker: 'LibreOffice', kind: 'restricted', user: null, owner: OWNER, twin: 'lo17-plain', lo: { v: 17, o: LO_RESTRICT } },
  { id: 'lo17-open-restricted', maker: 'LibreOffice', kind: 'open', user: USER, owner: OWNER, twin: 'lo17-plain', lo: { v: 17, o: { ...LO_OPEN, ...LO_RESTRICT } } },
  { id: 'lo20-open', maker: 'LibreOffice', kind: 'open', user: USER, owner: null, twin: 'lo20-plain', lo: { v: 20, o: LO_OPEN } },
  { id: 'lo20-restricted', maker: 'LibreOffice', kind: 'restricted', user: null, owner: OWNER, twin: 'lo20-plain', lo: { v: 20, o: LO_RESTRICT } },
  { id: 'lo20-open-restricted', maker: 'LibreOffice', kind: 'open', user: USER, owner: OWNER, twin: 'lo20-plain', lo: { v: 20, o: { ...LO_OPEN, ...LO_RESTRICT } } },
  { id: 'pdflib-exp8', maker: 'pdf-lib(1A exp8)', kind: 'open', user: 'test1234', owner: 'test1234', twin: 'ko-nanumgothic' },
];
let TARGETS = [];
const TWINS = { 'q-plain': Q_LINES, 'lo17-plain': KO_LINES, 'lo20-plain': KO_LINES, 'ko-nanumgothic': KO_LINES, 'multi-plain': MULTI_PAGES.flat() };
const twinPath = (id) => (id === 'ko-nanumgothic' ? join(FIXTURE_DIR, 'ko-nanumgothic.pdf') : join(T, `${id}.pdf`));
const EXP8_FILE = join(OUT_DIR, 'exp8', 'open-맞는_암호-그대로저장(같은암호).pdf');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
// pages: 쪽마다 줄 배열. 둘째 쪽부터 첫 문단에 쪽 나눔.
const fodt = (pages) => `<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.text">
 <office:font-face-decls><style:font-face style:name="F" svg:font-family="'Nanum Gothic'"/></office:font-face-decls>
 <office:automatic-styles><style:style style:name="P1" style:family="paragraph"><style:paragraph-properties fo:text-align="start" fo:margin-bottom="0.3cm"/>
  <style:text-properties style:font-name="F" style:font-name-asian="F" style:font-name-complex="F" fo:font-size="12pt" style:font-size-asian="12pt" fo:language="ko" fo:country="KR"/></style:style>
  <style:style style:name="PB" style:family="paragraph" style:parent-style-name="P1"><style:paragraph-properties fo:break-before="page"/>
  <style:text-properties style:font-name="F" style:font-name-asian="F" style:font-name-complex="F" fo:font-size="12pt" style:font-size-asian="12pt" fo:language="ko" fo:country="KR"/></style:style></office:automatic-styles>
 <office:body><office:text>
${pages.map((lines, p) => lines.map((l, i) => `  <text:p text:style-name="${p > 0 && i === 0 ? 'PB' : 'P1'}">${esc(l)}</text:p>`).join('\n')).join('\n')}
 </office:text></office:body>
</office:document>
`;
const loOptions = (v, o) => {
  const typed = { SelectPdfVersion: { type: 'long', value: String(v) } };
  for (const [k, val] of Object.entries(o)) typed[k] = typeof val === 'boolean' ? { type: 'boolean', value: String(val) } : typeof val === 'number' ? { type: 'long', value: String(val) } : { type: 'string', value: val };
  return `pdf:writer_pdf_Export:${JSON.stringify(typed)}`;
};
const loEnv = () => ({ ...process.env, FONTCONFIG_FILE: process.env.FONTCONFIG_FILE ?? '/opt/homebrew/etc/fonts/fonts.conf' });
// LibreOffice 로 여러 fodt 를 한 번에 PDF 로(임시 사용자 프로필, 끝나면 지움)
function soffice(srcs, filter, outDir) {
  const profile = join(RUN, 'lo-profile');
  try { execFileSync('soffice', [`-env:UserInstallation=file://${profile}`, '--headless', '--convert-to', filter, '--outdir', outDir, ...srcs], { stdio: 'ignore', env: loEnv() }); }
  finally { rmSync(profile, { recursive: true, force: true }); }
}
function compileTools() {
  mkdirSync(BIN, { recursive: true });
  execFileSync('swiftc', ['-O', join(ROOT, 'spike/fixtures/make-quartz-encrypted.swift'), '-o', join(BIN, 'make-quartz')], { stdio: 'inherit' });
  execFileSync('swiftc', ['-O', join(ROOT, 'spike/exp/exp27-mac-open.swift'), '-o', join(BIN, 'mac-open')], { stdio: 'inherit' });
}

function makeTargets() {
  setRun(nextDir(join(BASE, 'runs'), 'run'));
  compileTools();
  const src = join(RUN, 'src'); mkdirSync(src, { recursive: true });
  execFileSync(join(BIN, 'make-quartz'), [join(T, 'q-plain.pdf'), '-', '-', '-', '-']);
  for (const t of TARGET_DEFS.filter((x) => x.quartz)) execFileSync(join(BIN, 'make-quartz'), [join(T, `${t.id}.pdf`), ...t.quartz]);
  const lo = (id, filter, pages = [KO_LINES]) => {
    const p = join(src, `${id}.fodt`);
    writeFileSync(p, fodt(pages));
    soffice([p], filter, T);
    if (!existsSync(join(T, `${id}.pdf`))) throw new Error(`LibreOffice 가 ${id}.pdf 를 만들지 못함`);
  };
  lo('lo17-plain', loOptions(17, {}));
  lo('lo20-plain', loOptions(20, {}));
  lo('multi-plain', loOptions(17, {}), MULTI_PAGES);
  for (const t of TARGET_DEFS.filter((x) => x.lo)) lo(t.id, loOptions(t.lo.v, t.lo.o));
  if (!existsSync(EXP8_FILE)) {
    spawnSync('node', [join(ROOT, 'spike/exp/exp8-encryption.mjs')], { stdio: 'inherit' });
    if (!existsSync(EXP8_FILE)) throw new Error('exp8 을 돌려도 (d) 파일이 없음');
  }
  copyFileSync(EXP8_FILE, join(T, 'pdflib-exp8.pdf'));
  const manifest = readdirSync(T).filter((f) => f.endsWith('.pdf')).sort().map((f) => ({ file: f, sha256: sha(join(T, f)) }));
  writeFileSync(join(RUN, 'manifest.json'), JSON.stringify({ createdAt: new Date().toISOString(), files: manifest }, null, 2));
  console.log(`대상을 만듦: ${RUN}`);
}

// ---------- 도구 ----------
const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const pwArgs = (pw) => (pw ? ['-upw', pw] : []);
const pdftotext = (p, pw) => { try { return { ok: true, text: compact(sh('pdftotext', [...pwArgs(pw), p, '-'])) }; } catch (e) { return { ok: false, error: firstLine(e) }; } };
const encLine = (p, pw) => { try { return sh('pdfinfo', [...pwArgs(pw), p]).match(/Encrypted:\s*(.*)/)?.[1] ?? '(Encrypted 줄 없음)'; } catch (e) { return `열 수 없음: ${firstLine(e)}`; } };
const encInfo = async (p) => readEncryptInfo(await PDFDocument.load(readFileSync(p), { ignoreEncryption: true, updateMetadata: false }));
// pdfinfo Encrypted 줄: 열기 암호 → 권한 암호 → 열기 암호를 -opw 로(b67629d). pdfinfo 의 권한 표시는 어느 암호로 열어도 P 그대로.
const encLineAny = (p, user, owner) => {
  const tries = [[pwArgs(user), user ? '열기 암호' : '암호 없이'], ...(owner ? [[['-opw', owner], '권한 암호']] : []), ...(user ? [[['-opw', user], '열기 암호를 -opw 로']] : [])];
  const failed = [];
  for (const [args, how] of tries) {
    try { return { line: sh('pdfinfo', [...args, p]).match(/Encrypted:\s*(.*)/)?.[1] ?? '(Encrypted 줄 없음)', how, failed }; }
    catch (e) { failed.push(`${how}: ${firstLine(e)}`); }
  }
  return { line: `열 수 없음(${failed.join('; ')})`, how: null, failed };
};
const splitPdfinfo = (line) => ({ perms: /\((print:.*?addNotes:\w+)/.exec(line)?.[1] ?? line, algorithm: /algorithm:([\w-]+)/.exec(line)?.[1] ?? null });
const popplerOpensWithOwner = (p, owner) => { try { sh('pdfinfo', ['-opw', owner, p]); return true; } catch { return false; } };
const popplerPages = (p, pw, owner) => { for (const a of [pwArgs(pw), ...(owner ? [['-opw', owner]] : [])]) { try { return Number(/Pages:\s+(\d+)/.exec(sh('pdfinfo', [...a, p]))[1]); } catch { /* 다음 */ } } return null; };

async function pdflibOpen(p, options) {
  try { return { ok: true, doc: await loadPdf(p, options) }; } catch (e) { return { ok: false, error: `${e.constructor?.name}: ${String(e.message ?? e).split('\n')[0]}` }; }
}
async function pdflibText(p, options, tag) {
  const r = await pdflibOpen(p, options);
  if (!r.ok) return { opened: false, error: r.error };
  const out = join(RES, `${tag}.pdf`);
  await savePdf(r.doc, out);
  return { opened: true, isEncryptedFlag: r.doc.isEncrypted, resaved: out, resavedEncrypted: encLine(out), ...pdftotext(out) };
}

const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
// 모든 쪽 글자(text), 쪽 수, 권한
async function pdfjsRead(p, password) {
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(p)), ...(password !== undefined ? { password } : {}), verbosity: 0 });
  try {
    const doc = await task.promise;
    let text = '';
    for (let i = 1; i <= doc.numPages; i++) text += (await (await doc.getPage(i)).getTextContent()).items.map((it) => it.str).join('');
    const perms = await doc.getPermissions();
    const { info } = await doc.getMetadata();
    return { ok: true, text: compact(text), numPages: doc.numPages, permissions: perms ? [...perms].sort((a, b) => a - b) : null, encryptFilterName: info.EncryptFilterName ?? null };
  } catch (e) { return { ok: false, name: e?.name, code: e?.code, error: String(e?.message ?? e) }; }
  finally { await task.destroy(); }
}

function macOpen(p, password, grayOut) {
  const r = spawnSync(join(BIN, 'mac-open'), [p, password ?? '-', grayOut ?? '-'], { encoding: 'utf8', timeout: 120000 });
  if (r.status !== 0) return { error: `mac-open 종료 ${r.status}: ${r.stderr}` };
  const j = JSON.parse(r.stdout);
  if (grayOut && j.grayWidth) j.gray = { w: j.grayWidth, h: j.grayHeight, data: readFileSync(grayOut) };
  return j;
}
const sameGray = (a, b) => {
  if (!a || !b) return '그림 없음';
  if (a.w !== b.w || a.h !== b.h) return `크기 다름 ${a.w}x${a.h} / ${b.w}x${b.h}`;
  let n = 0; for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) n++;
  return n === 0 ? '같음' : `다름(${n}화소)`;
};

// ---------- (c) 공개 표본 ----------
function surveyPublic() {
  const pub = join(ROOT, 'samples/public');
  const files = readdirSync(pub).filter((f) => f.toLowerCase().endsWith('.pdf')).sort();
  const enc = files.map((f) => ({ f, line: encLine(join(pub, f)) })).filter((x) => !/^no$/.test(x.line));
  console.log(`(c) 공개 표본 ${files.length}개 중 Encrypted: no 가 아닌 것 ${enc.length}개`);
  if (enc.length) { for (const x of enc) console.log(`  ${x.f}: ${x.line}`); throw new Error('ERROR 공개 표본에 암호 문서가 있음 — 구현하지 않음'); }
  return { count: files.length, encrypted: 0 };
}

// ---------- Step 1 ----------
async function step1() {
  const rows = [], notMade = [];
  TARGETS = [];
  for (const def of TARGET_DEFS) {
    const t = { ...def, path: join(T, `${def.id}.pdf`) };
    t.info = await encInfo(t.path);
    if (!t.info) { notMade.push({ id: t.id, maker: t.maker, reason: `만든 파일에 Encrypt 사전이 없음(pdfinfo: ${encLine(t.path)})` }); continue; }
    const pi = encLineAny(t.path, t.user, t.owner);
    t.pdfinfo = pi.line;
    t.ref = compact(pdftotext(twinPath(t.twin)).text ?? '');
    if (t.ref !== compact(TWINS[t.twin].join(''))) throw new Error(`ERROR ${t.id}: 쌍둥이 ${t.twin} 의 pdftotext 가 원문과 다름: ${t.ref}`);
    const pt = pdftotext(t.path, t.user);
    t.popplerReads = pt.ok ? (pt.text === t.ref ? '읽힘·글자 같음' : '읽힘·글자 다름') : `안 읽힘: ${pt.error}`;
    t.sha256 = sha(t.path);
    t.streamLength = checkStreamLengths(readFileSync(t.path));
    TARGETS.push(t);
    const i = t.info;
    rows.push({ id: t.id, maker: t.maker, kind: t.kind, pdfVersion: i.pdfVersion, V: i.V, R: i.R, Length: i.length, CFM: i.cfm, cfLength: i.cfLength, EncryptMetadata: i.encryptMetadata, P: i.P, algorithm: i.algorithm, pdfinfo: t.pdfinfo, pdfinfoOpenedWith: pi.how, pdfinfoFailed: pi.failed, popplerWithUserPassword: t.popplerReads, lengthMismatches: t.streamLength.mismatches, sha256: t.sha256 });
  }
  console.log(`\n===== Step 1: 대상과 방식 (${RUN.split('/').pop()}) =====`);
  for (const r of rows) console.log(`  ${r.id.padEnd(22)} ${r.maker.padEnd(16)} ${r.kind.padEnd(10)} PDF ${r.pdfVersion} V${r.V} R${r.R} Length=${r.Length} CFM=${r.CFM ?? '-'}(${r.cfLength ?? '-'}) EM=${r.EncryptMetadata} P=${r.P} → ${r.algorithm ?? '(pdf-lib 프로필에 없음)'} | pdfinfo(${r.pdfinfoOpenedWith}${r.pdfinfoFailed.length ? `; 실패: ${r.pdfinfoFailed.join(', ')}` : ''}): ${r.pdfinfo} | pdftotext(열기 암호): ${r.popplerWithUserPassword} | /Length 어긋남 ${r.lengthMismatches.length} | sha256 ${r.sha256.slice(0, 16)}`);
  for (const n of notMade) console.log(`  대상을 구하지 못함: ${n.id} (${n.maker}) — ${n.reason}`);
  return { rows, notMade };
}

// ---------- Step 2 ----------
// 대상 하나의 Step 2 판정(①~④). t: { id, path, kind, user, owner, ref, info }
async function step2One(t, tagPrefix = '') {
  const lib = await pdflibText(t.path, { password: t.user ?? '' }, `${tagPrefix}${t.id}-pdflib`);
  const libWrong = await pdflibOpen(t.path, { password: WRONG });
  const js = await pdfjsRead(t.path, t.kind === 'open' ? t.user : undefined);
  const jsWrong = await pdfjsRead(t.path, WRONG);
  const c = {
    '①pdf-lib 맞는 암호·글자': lib.opened && lib.ok && lib.text === t.ref,
    '②pdf-lib 틀린 암호 거부': !libWrong.ok,
    '③pdfjs 열림·글자': js.ok && js.text === t.ref,
    ...(t.kind === 'open' ? { '④pdfjs 틀린 암호 거부(code 2)': !jsWrong.ok && jsWrong.name === 'PasswordException' && jsWrong.code === 2 } : {}),
  };
  return { id: t.id, verdict: Object.values(c).every(Boolean) ? 'PASS' : 'FAIL', checks: c, lib, libWrong, js, jsWrong };
}
async function step2() {
  console.log('\n===== Step 2: 열기 =====');
  const rows = [];
  for (const t of TARGETS) {
    const r = await step2One(t);
    const libNoOpt = await pdflibOpen(t.path, {});
    const jsNoPw = t.kind === 'open' ? await pdfjsRead(t.path) : null;
    const libOwner = t.owner ? await pdflibText(t.path, { password: t.owner }, `${t.id}-pdflib-owner`) : null;
    const { lib, libWrong, js, jsWrong } = r;
    const row = {
      id: t.id, sha256: t.sha256, verdict: r.verdict, checks: r.checks,
      pdflib: { opened: lib.opened, error: lib.error, textSame: lib.text === t.ref, resavedEncrypted: lib.resavedEncrypted },
      pdflibWrong: libWrong.ok ? '열림' : libWrong.error, pdflibNoOption: libNoOpt.ok ? '열림' : libNoOpt.error,
      pdflibOwner: libOwner ? (libOwner.opened ? (libOwner.text === t.ref ? '열림·글자 같음' : '열림·글자 다름') : libOwner.error) : '(권한 암호 모름)',
      pdfjs: js.ok ? { textSame: js.text === t.ref, permissions: js.permissions, permissionsMatchP: JSON.stringify(js.permissions) === JSON.stringify(permissionFlags(t.info.P)), encryptFilterName: js.encryptFilterName } : js,
      pdfjsWrong: jsWrong.ok ? `열림(글자 ${jsWrong.text === t.ref ? '같음' : '다름'})` : `${jsWrong.name} code ${jsWrong.code}: ${jsWrong.error}`,
      pdfjsNoPassword: jsNoPw ? (jsNoPw.ok ? '열림' : `${jsNoPw.name} code ${jsNoPw.code}`) : '(권한 암호만)',
    };
    rows.push(row);
    console.log(`[${row.verdict}] ${t.id} (sha256 ${t.sha256.slice(0, 16)})  ${Object.entries(r.checks).map(([k, v]) => `${k}=${v ? 'O' : 'X'}`).join(' ')}`);
    console.log(`  pdf-lib: ${lib.opened ? `열림, 다시 저장 Encrypted: ${lib.resavedEncrypted}, 글자 ${lib.text === t.ref ? '같음' : `다름 ${lib.error ?? lib.text}`}` : lib.error} | 틀린: ${row.pdflibWrong} | 옵션 없음: ${row.pdflibNoOption} | 권한 암호: ${row.pdflibOwner}`);
    console.log(`  pdfjs: ${js.ok ? `열림, 글자 ${js.text === t.ref ? '같음' : `다름 "${js.text.slice(0, 40)}"`}, getPermissions=${JSON.stringify(js.permissions)} (P 비트와 ${row.pdfjs.permissionsMatchP ? '같음' : '다름'})` : `${js.name} code ${js.code}: ${js.error}`} | 틀린: ${row.pdfjsWrong} | 암호 없이: ${row.pdfjsNoPassword}`);
  }
  console.log('\n----- 권한 암호만 걸린 문서를 pdf-lib 로 열어 그대로 저장 -----');
  const restrictedSaves = [];
  for (const t of TARGETS.filter((x) => x.kind === 'restricted')) {
    for (const [n, [label, options]] of [['빈 암호', { password: '' }], ['ignoreEncryption(암호 없이)', { ignoreEncryption: true }], ['권한 암호', { password: t.owner }]].entries()) {
      const r = await pdflibText(t.path, options, `${t.id}-save-${n}`);
      const outInfo = r.opened ? await encInfo(r.resaved).catch(() => null) : null;
      const rec = { id: t.id, label, opened: r.opened, error: r.error, savedEncrypted: r.resavedEncrypted, savedP: outInfo?.P ?? null, originalP: t.info.P, textSame: r.ok ? r.text === t.ref : `읽기 실패: ${r.error}` };
      restrictedSaves.push(rec);
      console.log(`  ${t.id} / ${label}: ${r.opened ? `저장본 Encrypted: ${r.resavedEncrypted}, P ${rec.savedP} (원본 ${t.info.P}), 글자 ${rec.textSame === true ? '같음' : rec.textSame}` : `안 열림: ${r.error}`}`);
    }
  }
  return { rows, restrictedSaves };
}

// ---------- Step 3 ----------
async function reencrypt(t, tag, { owner, permissions, algorithm }) {
  const d = await loadPdf(t.path, { password: t.user ?? '' });
  d.encrypt({ userPassword: t.user ?? '', ownerPassword: owner, permissions, algorithm, allowWeakCryptography: algorithm.startsWith('RC4') });
  const out = join(S3, `${t.id}-${tag}.pdf`);
  await savePdf(d, out);
  return out;
}
const METHOD_KEYS = ['V', 'R', 'length', 'cfm', 'algorithm', 'pdfinfo algorithm'];
async function comparePerm(t, out, owner) {
  const o = await encInfo(out);
  const jsOrig = await pdfjsRead(t.path, t.user ?? undefined);
  const jsOut = await pdfjsRead(out, t.user ?? undefined);
  const userOpen = await pdflibText(out, { password: t.user ?? '' }, `s3-${out.split('/').pop()}-user`);
  const diffs = [];
  const eq = (name, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) diffs.push({ name, text: `${name}: 원본 ${JSON.stringify(a)} / 결과 ${JSON.stringify(b)}` }); };
  const pa = splitPdfinfo(t.pdfinfo), pb = splitPdfinfo(encLineAny(out, t.user, owner).line);
  eq('pdfinfo 권한', pa.perms, pb.perms);
  eq('pdfinfo algorithm', pa.algorithm, pb.algorithm);
  for (const k of ['V', 'R', 'length', 'cfm', 'P', 'algorithm']) eq(k, t.info[k], o?.[k]);
  eq('pdfjs getPermissions', jsOrig.permissions, jsOut.permissions);
  const facts = {
    userOpens: userOpen.opened && userOpen.text === t.ref,
    ownerOpens: !!(await pdflibOpen(out, { password: owner })).ok,
    wrongRejected: !(await pdflibOpen(out, { password: WRONG })).ok,
    origOwnerOpens: t.owner ? !!(await pdflibOpen(out, { password: t.owner })).ok : null,
    // 수정 1차: poppler 로도. 열기 암호가 있는 파일만(권한 암호만 문서는 poppler 가 빈 열기 암호로 열어 구분 못 함)
    popplerOrigOwnerOpens: t.owner && t.user ? popplerOpensWithOwner(out, t.owner) : null,
    popplerText: pdftotext(out, t.user).text === t.ref,
    outVersion: o?.pdfVersion, outCfLength: o?.cfLength, outEncryptMetadata: o?.encryptMetadata,
  };
  if (!facts.userOpens) diffs.push({ name: 'open', text: '열기 암호로 열어 글자가 기준과 같지 않음' });
  if (!facts.ownerOpens) diffs.push({ name: 'open', text: '권한 암호로 열리지 않음' });
  if (!facts.wrongRejected) diffs.push({ name: 'open', text: '틀린 암호가 거부되지 않음' });
  return { diffs: diffs.map((d) => d.text), permDiffs: diffs.filter((d) => !METHOD_KEYS.includes(d.name)).map((d) => d.text), facts };
}
const printFacts = (f) => `열기 암호로 열림·글자 ${f.userOpens}, 권한 암호로 열림 ${f.ownerOpens}, 틀린 암호 거부 ${f.wrongRejected}, 원래 권한 암호로 열림 pdf-lib ${f.origOwnerOpens} / poppler ${f.popplerOrigOwnerOpens}, 결과 PDF ${f.outVersion}`;

async function step3() {
  console.log('\n===== Step 3: 같은 권한으로 다시 걸기 =====');
  const rows = [];
  for (const t of TARGETS) {
    const { permissions, unrepresentable } = permissionsFromP(t.info.P, t.info.R);
    const algorithm = t.info.algorithm;
    const row = { id: t.id, algorithm, permissions, unrepresentable };
    const knownOwner = t.owner ?? t.user;
    console.log(`\n${t.id} (${algorithm ?? `pdf-lib 에 없음: V${t.info.V} R${t.info.R} Length ${t.info.length}`}, P=${t.info.P}${unrepresentable.length ? `, 표현 불가: ${unrepresentable}` : ''})`);
    if (!algorithm) {
      row.known = { verdict: '안 됨(같은 방식 없음)', diffs: [`pdf-lib 에 V${t.info.V} R${t.info.R} Length ${t.info.length} 프로필이 없음`] };
      row.upgrades = [];
      for (const up of ['RC4-128', 'AES-256']) {
        try {
          const out = await reencrypt(t, `upgrade-${up}`, { owner: knownOwner, permissions, algorithm: up });
          const c = await comparePerm(t, out, knownOwner);
          row.upgrades.push({ to: up, out, verdict: c.permDiffs.length || unrepresentable.length ? '권한 다름' : '권한 같음', ...c });
        } catch (e) { row.upgrades.push({ to: up, verdict: '예외', diffs: [firstLine(e)], permDiffs: [firstLine(e)] }); }
      }
      console.log(`  [${row.known.verdict}] ${row.known.diffs[0]}`);
      for (const u of row.upgrades) {
        console.log(`  올림 → ${u.to}: [${u.verdict}] 차이: ${u.diffs.join(' | ') || '없음'}`);
        if (u.facts) console.log(`    ${printFacts(u.facts)}`);
      }
      rows.push(row);
      continue;
    }
    try {
      const out = await reencrypt(t, 'known-owner', { owner: knownOwner, permissions, algorithm });
      const c = await comparePerm(t, out, knownOwner);
      row.known = { out, verdict: c.diffs.length || unrepresentable.length ? '안 됨' : '됨', ...c, ownerNote: t.owner ? '원본과 같은 권한 암호' : '원본 권한 암호 모름 — 열기 암호를 씀' };
    } catch (e) { row.known = { verdict: '안 됨', diffs: [`예외: ${firstLine(e)}`] }; }
    try {
      const randomOwner = randomBytes(12).toString('hex');
      const out = await reencrypt(t, 'random-owner', { owner: randomOwner, permissions, algorithm });
      const c = await comparePerm(t, out, randomOwner);
      row.unknown = { out, verdict: c.diffs.length || unrepresentable.length ? '안 됨' : '됨(권한 같음)', ...c };
    } catch (e) { row.unknown = { verdict: '안 됨', diffs: [`예외: ${firstLine(e)}`] }; }
    rows.push(row);
    for (const [k, r] of [['권한 암호 앎', row.known], ['권한 암호 모름(임의)', row.unknown]]) {
      console.log(`  [${r.verdict}] ${k}${r.ownerNote ? ` (${r.ownerNote})` : ''}${r.diffs.length ? ' — ' + r.diffs.join(' | ') : ''}`);
      if (r.facts) console.log(`    ${printFacts(r.facts)}`);
    }
  }
  return rows;
}

// ---------- Step 4 ----------
async function makeOurs() {
  const by = Object.fromEntries(TARGETS.map((t) => [t.id, t]));
  const mk = async (src, password, out, enc) => { const d = await loadPdf(src, password === undefined ? {} : { password }); d.encrypt(enc); await savePdf(d, out); return out; };
  const permsOf = (t) => permissionsFromP(t.info.P, t.info.R).permissions;
  const lor = by['lo17-open-restricted'];
  return [
    { id: 'pdflib-exp8', path: by['pdflib-exp8'].path, user: 'test1234', owner: 'test1234', twin: 'ko-nanumgothic' },
    { id: 'lo20-open→AES-256(열기=권한)', path: await mk(by['lo20-open'].path, USER, join(S3, 'ours-lo20-open-aes256.pdf'), { userPassword: USER, ownerPassword: USER, permissions: permsOf(by['lo20-open']), algorithm: 'AES-256' }), user: USER, owner: USER, twin: 'lo20-plain' },
    { id: 'q-restricted→AES-256(권한 암호만)', path: await mk(by['q-restricted'].path, '', join(S3, 'ours-q-restricted-aes256.pdf'), { userPassword: '', ownerPassword: OWNER, permissions: permsOf(by['q-restricted']), algorithm: 'AES-256' }), user: null, owner: OWNER, twin: 'q-plain' },
    { id: 'lo17-open→기본값 AES-256(열기=권한)', path: await mk(by['lo17-open'].path, USER, join(S3, 'ours-lo17-open-default.pdf'), { userPassword: USER, ownerPassword: USER, permissions: permsOf(by['lo17-open']) }), user: USER, owner: USER, twin: 'lo17-plain' },
    { id: 'lo17-open-restricted→AES-256(열기≠권한, 제한)', path: await mk(lor.path, USER, join(S3, 'ours-lo17-open-restricted-aes256.pdf'), { userPassword: USER, ownerPassword: OWNER, permissions: permsOf(lor), algorithm: 'AES-256' }), user: USER, owner: OWNER, twin: 'lo17-plain' },
    { id: '3쪽 문서→AES-256(열기≠권한, 제한)', path: await mk(twinPath('multi-plain'), undefined, join(S3, 'ours-multi-aes256.pdf'), { userPassword: USER, ownerPassword: OWNER, permissions: permsOf(lor), algorithm: 'AES-256' }), user: USER, owner: OWNER, twin: 'multi-plain' },
  ];
}
async function step4() {
  console.log('\n===== Step 4: 우리가 건 AES-256 을 PDF.js·macOS 가 여는가 =====');
  const ours = await makeOurs();
  for (const f of ours) { f.info = await encInfo(f.path); f.ref = compact(pdftotext(twinPath(f.twin)).text); }
  const originals = TARGETS.map((t) => ({ id: `원본 ${t.id}`, path: t.path, user: t.user, owner: t.owner, twin: t.twin, ref: t.ref, info: t.info, reference: true }));
  const all = [...ours, ...originals];
  const twins = [...new Set([...all.map((f) => f.twin), 'q-plain'])];
  const DPI = 100;
  const jobs = [...twins.map((tw) => ({ pdfPath: twinPath(tw), dpi: DPI })), ...all.map((f) => ({ pdfPath: f.path, dpi: DPI, password: f.user ?? undefined }))];
  let imgs;
  try { imgs = await renderPdfjsMany(jobs); } catch (e) { imgs = null; console.log(`  PDF.js 묶음 그리기 실패: ${firstLine(e)}`); }
  const twinImg = Object.fromEntries(twins.map((tw, i) => [tw, imgs?.[i]]));
  const toGray = (im) => (im ? { w: im.width, h: im.height, data: im.gray } : null);
  const macTwin = Object.fromEntries(twins.map((tw) => [tw, macOpen(twinPath(tw), null, join(MAC, `twin-${tw}.gray`))]));
  const twinPages = Object.fromEntries(twins.map((tw) => [tw, popplerPages(twinPath(tw))]));
  const rows = [];
  for (const [k, f] of all.entries()) {
    const im = imgs?.[twins.length + k];
    let jsWrong = '(열기 암호 없음)';
    if (f.user) { try { await renderPdfjsMany([{ pdfPath: f.path, dpi: 36, password: WRONG }]); jsWrong = '그려짐(거부 안 됨)'; } catch (e) { jsWrong = /PasswordException|Incorrect Password/i.test(String(e.message)) ? '거부' : `다른 오류: ${firstLine(e)}`; } }
    const js = await pdfjsRead(f.path, f.user ?? undefined);
    const mac = macOpen(f.path, f.user, join(MAC, `${k}.gray`));
    const macWrong = f.user ? macOpen(f.path, WRONG, null) : null;
    const want = twinPages[f.twin];
    const r = {
      id: f.id, reference: !!f.reference, algorithm: f.info?.algorithm, userEqualsOwner: f.user === f.owner,
      pdfjsImage: im ? sameGray(toGray(im), toGray(twinImg[f.twin])) : '그리기 실패', pdfjsWrong: jsWrong,
      pdfjsNode: js.ok ? `쪽 ${js.numPages}/${want}, 글자 ${js.text === f.ref ? '같음' : '다름'}` : `${js.name} ${js.code}`,
      macUnlock: f.user ? mac.cgUnlockResult : `(열기 암호 없음) 처음부터 풀림 ${mac.cgUnlockedBefore}`,
      macText: compact(mac.kitTextAll ?? '') === f.ref ? '같음' : `다름: ${JSON.stringify(String(mac.kitTextAll ?? mac.kitError ?? mac.error).slice(0, 40))}`,
      macPages: `CG ${mac.cgPages}/${want}, PDFKit ${mac.kitPages}/${want}`,
      macImage: sameGray(mac.gray, macTwin[f.twin]?.gray), macDark: mac.grayDarkPixels,
      macPermissionsAfter: mac.cgPermissionsAfter,
      macWrong: macWrong ? `CG ${macWrong.cgUnlockResult ? '풀림' : '거부'}, PDFKit ${macWrong.kitUnlockResult ? '풀림' : '거부'}` : '(열기 암호 없음)',
    };
    const pdfjsOk = r.pdfjsImage === '같음' && (!f.user || r.pdfjsWrong === '거부') && js.ok && js.numPages === want && js.text === f.ref;
    const macOk = (f.user ? mac.cgUnlockResult === true : mac.cgUnlockedBefore === true) && r.macText === '같음' && r.macImage === '같음' && mac.cgPages === want && mac.kitPages === want && (!f.user || (macWrong.cgUnlockResult === false && macWrong.kitUnlockResult === false));
    r.verdict = { pdfjs: pdfjsOk ? '됨' : '안 됨', mac: macOk ? '됨' : '안 됨' };
    rows.push(r);
    console.log(`  ${f.reference ? '(참고) ' : ''}${f.id} [${f.info?.algorithm ?? `V${f.info?.V}R${f.info?.R}L${f.info?.length}`}] PDF.js ${r.verdict.pdfjs}: 그림 ${r.pdfjsImage}, 틀린 암호 ${r.pdfjsWrong}, Node ${r.pdfjsNode} | macOS ${r.verdict.mac}: 해제 ${r.macUnlock}, PDFKit 글자 ${r.macText}, ${r.macPages}, 그림 ${r.macImage}, 권한 ${r.macPermissionsAfter}, 틀린 암호 ${r.macWrong}`);
  }
  return { rows, ours, twinImg, macTwin, toGray, imgs, twins, twinPages };
}

// ---------- 양성 대조 ----------
async function controls(s3, s4) {
  console.log('\n===== 양성 대조 =====');
  const by = Object.fromEntries(TARGETS.map((t) => [t.id, t]));
  const res = [];
  const add = (name, detected, detail) => { res.push({ name, detected, detail }); console.log(`  ${detected ? 'OK  ' : 'FAIL'} ${name}: ${detail}`); };
  const q = await pdflibText(by['q-open'].path, { password: USER }, 'c1');
  add('C1 글자 비교기(다른 대상 기준과 비교)', q.text !== by['lo17-open'].ref, `같음=${q.text === by['lo17-open'].ref}`);
  const c2 = await pdflibText(by['lo17-open'].path, { ignoreEncryption: true }, 'c2');
  add('C2 복호화 없이 연 것', !(c2.ok && c2.text === by['lo17-open'].ref), c2.opened ? `열림, 저장본 Encrypted: ${c2.resavedEncrypted}, pdftotext ${c2.ok ? (c2.text === by['lo17-open'].ref ? '같음' : '다름') : c2.error}` : c2.error);
  const c3 = await pdflibOpen(twinPath('lo17-plain'), { password: WRONG });
  add('C3 pdf-lib 거부 검출기(암호 없는 파일에 틀린 암호)', c3.ok, c3.ok ? '열림 → "거부 안 됨"으로 보고됨' : c3.error);
  const c4 = await pdfjsRead(twinPath('lo17-plain'), WRONG);
  add('C4 pdfjs 거부 검출기(같은 것)', c4.ok, c4.ok ? '열림 → "거부 안 됨"으로 보고됨' : `${c4.name} ${c4.code}`);
  const t = by['lo17-restricted'];
  const { permissions } = permissionsFromP(t.info.P, t.info.R);
  const c5 = await comparePerm(t, await reencrypt(t, 'control-flip-copy', { owner: OWNER, permissions: { ...permissions, copying: !permissions.copying }, algorithm: t.info.algorithm }), OWNER);
  add('C5 권한 비교기(copying 뒤집음)', c5.permDiffs.some((d) => d.startsWith('P:')) && c5.permDiffs.some((d) => d.startsWith('pdfinfo 권한')), c5.diffs.join(' | '));
  const c6 = await comparePerm(t, await reencrypt(t, 'control-aes256', { owner: OWNER, permissions, algorithm: 'AES-256' }), OWNER);
  add('C6 알고리즘 비교기(AES-256 으로 바꿈)', c6.diffs.some((d) => d.startsWith('algorithm:')), c6.diffs.join(' | '));
  const exp8Row = s4.ours.findIndex((f) => f.id === 'pdflib-exp8');
  const im = s4.imgs?.[s4.twins.length + exp8Row];
  const c7js = im ? sameGray(s4.toGray(im), s4.toGray(s4.twinImg['q-plain'])) : '그림 없음';
  const mac = macOpen(by['pdflib-exp8'].path, 'test1234', join(MAC, 'c7.gray'));
  const c7mac = sameGray(mac.gray, s4.macTwin['q-plain'].gray);
  add('C7 그림 비교기(다른 쌍둥이와 비교)', c7js !== '같음' && c7mac !== '같음' && c7js !== '그림 없음' && c7mac !== '그림 없음', `PDF.js ${c7js}, macOS ${c7mac}`);
  const swap = join(FIXTURE_DIR, 'ko-nanumgothic-swap.pdf');
  const [swapJs] = await renderPdfjsMany([{ pdfPath: swap, dpi: 100 }]);
  const c7bjs = im ? sameGray(s4.toGray(im), s4.toGray(swapJs)) : '그림 없음';
  const c7bmac = sameGray(mac.gray, macOpen(swap, null, join(MAC, 'c7b-swap.gray')).gray);
  add('C7b 그림 비교기(같은 크기, 낱말 하나 다른 문서와 비교)', /^다름/.test(c7bjs) && /^다름/.test(c7bmac), `PDF.js ${c7bjs}, macOS ${c7bmac}`);
  const c8 = macOpen(twinPath('lo17-plain'), WRONG, null);
  add('C8 macOS 거부 검출기(암호 없는 파일에 틀린 암호)', !(c8.cgUnlockResult === false && c8.kitUnlockResult === false), `CG 해제 결과 ${c8.cgUnlockResult}, PDFKit ${c8.kitUnlockResult ?? '(잠기지 않아 시도 안 함)'}`);
  // C9 /Length 검사기
  const oursFile = s4.ours.find((f) => f.id.startsWith('lo17-open-restricted→')).path;
  const raw = readFileSync(oursFile).toString('latin1');
  const before = checkStreamLengths(readFileSync(oursFile));
  const m = /\/Length (\d+)(?!\s+\d+\s+R)/.exec(raw);
  const tampered = join(RES, 'c9-tampered.pdf');
  writeFileSync(tampered, Buffer.from(raw.slice(0, m.index) + `/Length ${Number(m[1]) - 1}` + raw.slice(m.index + m[0].length), 'latin1'));
  const after = checkStreamLengths(readFileSync(tampered));
  add('C9 /Length 검사기(직접 /Length 하나를 1 줄임)', after.mismatches.length > before.mismatches.length, `원본 어긋남 ${before.mismatches.length}/${before.streams}, 바꾼 사본 ${after.mismatches.length}/${after.streams}`);
  // C10 Step 2 판정기: 모든 스트림 가운데 바이트를 뒤집은 사본
  const lor = by['lo17-open-restricted'];
  const buf = Buffer.from(readFileSync(lor.path));
  const s = buf.toString('latin1');
  for (const mm of s.matchAll(/>>\s*stream(\r\n|\n|\r)/g)) { const st = mm.index + mm[0].length; const en = s.indexOf('endstream', st); const mid = st + Math.floor((en - st) / 2); buf[mid] ^= 0xff; }
  const corrupt = join(RES, 'c10-corrupt.pdf'); writeFileSync(corrupt, buf);
  const c10 = await step2One({ ...lor, id: 'c10-corrupt', path: corrupt }, 'c10-');
  add('C10 Step 2 판정기(스트림 바이트를 뒤집은 사본)', c10.verdict === 'FAIL', `판정 ${c10.verdict}: ${Object.entries(c10.checks).map(([k, v]) => `${k}=${v ? 'O' : 'X'}`).join(' ')}`);
  // C11 poppler 원래 권한 암호 검출기
  const qk = s3.find((r) => r.id === 'q-open-restricted')?.known;
  add('C11 poppler 원래 권한 암호 검출기(권한 암호를 알고 다시 건 결과)', qk?.facts?.popplerOrigOwnerOpens === true, `popplerOrigOwnerOpens=${qk?.facts?.popplerOrigOwnerOpens}`);
  // C12 쪽 수 비교기
  const multi = s4.ours.find((f) => f.id.startsWith('3쪽'));
  const mj = await pdfjsRead(multi.path, USER);
  add('C12 쪽 수 비교기(3쪽 문서를 1쪽 쌍둥이와)', mj.numPages !== s4.twinPages['lo17-plain'], `pdfjs ${mj.numPages} / 쌍둥이 ${s4.twinPages['lo17-plain']}`);
  return res;
}

// ---------- LibreOffice AES-256 묶음 판정(수정 1차) ----------
export const BATCH_N = 30;
const BATCH_KINDS = [
  { kind: 'lo20-open', user: USER, owner: null, lo: LO_OPEN, judged: true },
  { kind: 'lo20-open-restricted', user: USER, owner: OWNER, lo: { ...LO_OPEN, ...LO_RESTRICT }, judged: true },
  { kind: 'pdflib-aes256', user: USER, owner: OWNER, judged: false },
];
function makeBatch() {
  setRun(nextDir(join(BASE, 'batches'), 'batch'));
  if (!existsSync(join(BIN, 'mac-open'))) compileTools();
  const src = join(RUN, 'src'); mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'lo20-plain.fodt'), fodt([KO_LINES]));
  soffice([join(src, 'lo20-plain.fodt')], loOptions(20, {}), T);
  for (const k of BATCH_KINDS.filter((x) => x.lo)) {
    const srcs = [];
    for (let i = 0; i < BATCH_N; i++) { const p = join(src, `${k.kind}-${String(i).padStart(2, '0')}.fodt`); writeFileSync(p, fodt([KO_LINES])); srcs.push(p); }
    soffice(srcs, loOptions(20, k.lo), T);
  }
}
async function makeBatchPdflib() {
  const perms = permissionsFromP(-3388, 6).permissions; // lo20-open-restricted 와 같은 P
  for (let i = 0; i < BATCH_N; i++) {
    const d = await loadPdf(join(T, 'lo20-plain.pdf'));
    d.encrypt({ userPassword: USER, ownerPassword: OWNER, permissions: perms, algorithm: 'AES-256' });
    await savePdf(d, join(T, `pdflib-aes256-${String(i).padStart(2, '0')}.pdf`));
  }
  writeFileSync(join(RUN, 'manifest.json'), JSON.stringify({ createdAt: new Date().toISOString(), files: readdirSync(T).filter((f) => f.endsWith('.pdf')).sort().map((f) => ({ file: f, sha256: sha(join(T, f)) })) }, null, 2));
}
async function measureBatch() {
  const twin = join(T, 'lo20-plain.pdf');
  const ref = compact(pdftotext(twin).text);
  if (ref !== compact(KO_LINES.join(''))) throw new Error(`ERROR 묶음 쌍둥이 글자가 원문과 다름: ${ref}`);
  const macTwin = macOpen(twin, null, join(MAC, 'twin.gray'));
  const rows = [];
  for (const k of BATCH_KINDS) {
    const files = readdirSync(T).filter((f) => new RegExp(`^${k.kind}-\\d\\d\\.pdf$`).test(f)).sort();
    if (files.length !== BATCH_N) throw new Error(`ERROR ${k.kind} 가 ${files.length}장(기대 ${BATCH_N})`);
    for (const f of files) {
      const path = join(T, f);
      const info = await encInfo(path);
      const t = { id: f.replace(/\.pdf$/, ''), path, kind: 'open', user: k.user, owner: k.owner, ref, info };
      const s2 = await step2One(t, 'batch-');
      const pu = pdftotext(path, k.user);
      const ownerTry = k.owner ?? k.user;
      // poppler 경고: 열리는 암호로 pdftotext 의 stderr 를 본다(열기 암호 → 권한 암호 순)
      let warn = null;
      for (const a of [['-upw', k.user], ['-opw', ownerTry]]) {
        const r = spawnSync('pdftotext', [...a, path, '-'], { encoding: 'utf8' });
        if (r.status === 0) { warn = { with: a[0], missingEndstream: (r.stderr.match(/Missing 'endstream'/g) ?? []).length }; break; }
      }
      const mac = macOpen(path, k.user, join(MAC, `${t.id}.gray`));
      const sl = checkStreamLengths(readFileSync(path));
      rows.push({ kind: k.kind, file: f, sha256: sha(path), algorithm: info?.algorithm, P: info?.P, step2: s2.verdict, checks: s2.checks,
        popplerUserText: pu.ok && pu.text === ref, popplerUserError: pu.ok ? null : pu.error, popplerOwnerOpens: popplerOpensWithOwner(path, ownerTry),
        popplerWarning: warn, lengthMismatches: sl.mismatches, streams: sl.streams,
        macUnlock: mac.cgUnlockResult === true, macImage: sameGray(mac.gray, macTwin.gray), macDark: mac.grayDarkPixels ?? null, macKitText: compact(mac.kitTextAll ?? '') === ref });
    }
  }
  console.log(`\n===== LibreOffice AES-256 묶음 (${RUN.split('/').pop()}, 종류마다 ${BATCH_N}장, 고르지 않음) =====`);
  for (const k of BATCH_KINDS) {
    const rs = rows.filter((r) => r.kind === k.kind);
    const n = (fn) => `${rs.filter(fn).length}/${rs.length}`;
    console.log(`  ${k.kind.padEnd(22)} ${k.judged ? '[판정]' : '[비교]'} Step 2 PASS ${n((r) => r.step2 === 'PASS')} | ①${n((r) => r.checks['①pdf-lib 맞는 암호·글자'])} ②${n((r) => r.checks['②pdf-lib 틀린 암호 거부'])} ③${n((r) => r.checks['③pdfjs 열림·글자'])} ④${n((r) => r.checks['④pdfjs 틀린 암호 거부(code 2)'])}`);
    console.log(`    poppler 열기 암호 글자 ${n((r) => r.popplerUserText)}, 권한 암호 열림 ${n((r) => r.popplerOwnerOpens)}, "Missing 'endstream'" 경고 있음 ${n((r) => r.popplerWarning?.missingEndstream > 0)}(어느 암호로도 안 열림 ${n((r) => !r.popplerWarning)}) | /Length 어긋난 파일 ${n((r) => r.lengthMismatches.length > 0)} (어긋난 객체 모양: ${[...new Set(rs.map((r) => r.lengthMismatches.map((m) => `${m.obj}:${m.declared}/${m.toEndstream}`).join(',')))].slice(0, 3).join(' ; ')})`);
    console.log(`    macOS CG 해제 ${n((r) => r.macUnlock)}, CG 그림 쌍둥이와 같음 ${n((r) => r.macImage === '같음')}, CG 그림 흰 화면(어두운 화소 0) ${n((r) => r.macDark === 0)}, PDFKit 글자 ${n((r) => r.macKitText)}`);
    for (const r of rs.filter((x) => x.step2 !== 'PASS' || !x.popplerUserText || !x.popplerOwnerOpens || !x.macUnlock)) console.log(`    ${r.file}: Step2 ${r.step2} ${Object.values(r.checks).map((v) => (v ? 'O' : 'X')).join('')} | poppler 열기 ${r.popplerUserText}(${r.popplerUserError}) 권한 ${r.popplerOwnerOpens} | CG 해제 ${r.macUnlock} 그림 ${r.macImage} 어두운 화소 ${r.macDark}`);
  }
  const judged = rows.filter((r) => BATCH_KINDS.find((k) => k.kind === r.kind).judged);
  const pass = judged.filter((r) => r.step2 === 'PASS').length;
  const verdict = pass === judged.length ? 'PASS' : 'FAIL';
  console.log(`\n  LibreOffice AES-256 방식 판정(Step 2, 묶음 ${RUN.split('/').pop()}): ${verdict} ${pass}/${judged.length}`);
  writeFileSync(join(RUN, 'results.json'), JSON.stringify({ verdict, pass, total: judged.length, rows }, null, 2));
  return { verdict, pass, total: judged.length };
}

// ---------- 실행 ----------
async function measureRun() {
  const pub = surveyPublic();
  const s1 = await step1();
  const s2 = await step2();
  const s3 = await step3();
  const s4 = await step4();
  const ctl = await controls(s3, s4);
  const tag = RUN.split('/').pop();
  console.log(`\n===== 요약 (${tag}; 이 PC 가 만들 수 있던 변형에 한함) =====`);
  console.log(`  대상을 구하지 못함: ${s1.notMade.map((n) => `${n.id}(${n.reason})`).join(', ') || '없음'}; 공개 표본 ${pub.count}개 중 암호 문서 ${pub.encrypted} — 실제 문서 대상을 구하지 못함`);
  const nonLo20 = s2.rows.filter((r) => !r.id.startsWith('lo20-'));
  console.log(`  Step 2(${tag} 의 대상 한 장씩, LibreOffice AES-256 제외): PASS ${nonLo20.filter((r) => r.verdict === 'PASS').length}/${nonLo20.length}  ${nonLo20.map((r) => `${r.id}=${r.verdict}`).join(', ')}`);
  console.log(`  Step 2 LibreOffice AES-256 한 장씩(기록, 방식 판정은 batch): ${s2.rows.filter((r) => r.id.startsWith('lo20-')).map((r) => `${r.id}=${r.verdict}(sha256 ${r.sha256.slice(0, 16)})`).join(', ')}`);
  console.log(`  Step 3(권한 암호 앎): ${s3.map((r) => `${r.id}=${r.known.verdict}`).join(', ')}`);
  console.log(`  Step 3(권한 암호 모름): ${s3.map((r) => `${r.id}=${r.unknown?.verdict ?? '-'}`).join(', ')}`);
  console.log(`  Step 3(같은 방식 없음 → 올림): ${s3.filter((r) => r.upgrades).map((r) => `${r.id}: ${r.upgrades.map((u) => `${u.to} ${u.verdict}`).join(', ')}`).join('; ') || '없음'}`);
  console.log(`  Step 4(우리 AES-256): ${s4.rows.filter((r) => !r.reference).map((r) => `${r.id}: PDF.js ${r.verdict.pdfjs} / macOS ${r.verdict.mac}`).join('; ')}`);
  console.log(`  양성 대조: ${ctl.filter((c) => c.detected).length}/${ctl.length}`);
  writeFileSync(join(RUN, 'results.json'), JSON.stringify({ run: tag, publicSamples: pub, step1: s1, step2: s2, step3: s3, step4: s4.rows, controls: ctl }, null, 2));
  if (nonLo20.some((r) => r.verdict !== 'PASS') || ctl.some((c) => !c.detected)) process.exitCode = 1;
}

const [mode, arg] = process.argv.slice(2);
if (!mode) { makeTargets(); await measureRun(); }
else if (mode === 'measure') { setRun(join(BASE, 'runs', arg)); await measureRun(); }
else if (mode === 'batch') { makeBatch(); await makeBatchPdflib(); const b = await measureBatch(); if (b.verdict !== 'PASS') process.exitCode = 1; }
else if (mode === 'batch-measure') { setRun(join(BASE, 'batches', arg)); const b = await measureBatch(); if (b.verdict !== 'PASS') process.exitCode = 1; }
else throw new Error(`모르는 모드: ${mode}`);
