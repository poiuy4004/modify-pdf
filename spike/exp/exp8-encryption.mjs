// 항목 6: 열기 암호 문서를 열고 저장(암호 없이 / 같은 암호로)할 수 있는지, 편집 제한만 있는 문서를 열 수 있는지 확인한다.
// 모든 "열림"은 내용이 실제로 읽히는지(글자 비교), 편집·저장 뒤 pdftotext·pdfinfo·그림 비교로 다시 확인한다.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURE_DIR, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { findSpan, replaceSpan } from '../lib/edit.mjs';
import { renderPage, readPpm, diffImages } from '../lib/render.mjs';

const dir = join(OUT_DIR, 'exp8');
mkdirSync(dir, { recursive: true });
const OPEN_PW = 'test1234';
const OWNER_PW = 'owner1234';
const [FIND, REPLACE] = ['계약', '약계']; // exp4 의 낱말 바꾸기
const compact = (t) => t.replace(/\s+/g, '').replace(/\u0001/g, '');
const pw = (p) => (p ? ['-upw', p] : []);
const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const firstLine = (e) => String(e.stderr || e.message || e).trim().split('\n')[0];

const encState = (path, password, ownerPassword) => {
  try { return sh('pdfinfo', [...pw(password), ...(ownerPassword ? ['-opw', ownerPassword] : []), path]).match(/Encrypted:.*/)?.[0] ?? 'Encrypted 줄 없음'; }
  catch (e) { return `열 수 없음: ${firstLine(e)}`; }
};
const textOf = (path, password) => {
  try { return compact(sh('pdftotext', [...pw(password), path, '-'])); } catch (e) { return `열 수 없음: ${firstLine(e)}`; }
};
const render = (path, tag, password) => {
  try { return readPpm(renderPage(path, 1, join(dir, tag), { password })); } catch (e) { return { error: firstLine(e) }; }
};
const sameImage = (a, b) => (a.error || b.error ? `그림 만들기 실패: ${a.error ?? b.error}` : diffImages(a, b).same ? '같음' : `다름(${diffImages(a, b).diffPixels}화소)`);

// 쪽의 글자를 extractRuns 로 읽어 이어 붙인다. 복호화가 안 된 내용이면 예외이거나 쓰레기가 된다.
const pageText = (doc) => {
  const page = doc.getPage(0);
  const runs = extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page));
  return compact(runs.map((r) => r.glyphTexts.join('')).join(''));
};
const swapEdit = (doc) => {
  const page = doc.getPage(0);
  const fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  const runs = extractRuns(parsed.ops, fonts);
  const span = findSpan(runs, FIND);
  if (!span) throw new Error(`"${FIND}"을 찾지 못함`);
  replaceSpan(parsed, runs, fonts, span, REPLACE);
  writePageContent(page, serializeContent(parsed));
};
const roundtrip = (doc) => {
  const page = doc.getPage(0);
  writePageContent(page, serializeContent(parseContent(readPageContent(page))));
};

// --- 기준 자료: 암호 없는 원본과 그 원본에 같은 편집을 한 결과 ---
const plainSrc = join(FIXTURE_DIR, 'ko-nanumgothic.pdf');
const baseDoc = await loadPdf(plainSrc);
const baseText = pageText(baseDoc);
const refEditPath = join(dir, 'ref-edit.pdf');
{ const d = await loadPdf(plainSrc); swapEdit(d); await savePdf(d, refEditPath); }
const refEditImg = render(refEditPath, 'ref-edit');
const refPlainImg = render(plainSrc, 'ref-plain');
const refEditText = textOf(refEditPath);
if (!refEditText.includes(REPLACE) || refEditText.split(FIND).length - 1 !== compact(sh('pdftotext', [plainSrc, '-'])).split(FIND).length - 1 - 1) {
  console.log(`ERROR 기준 편집본에 바꾼 낱말이 제대로 들어 있지 않음(${REPLACE} 포함: ${refEditText.includes(REPLACE)}, ${FIND} 횟수 원본->편집본 ${compact(sh('pdftotext', [plainSrc, '-'])).split(FIND).length - 1}->${refEditText.split(FIND).length - 1})`);
  process.exit(1);
}
console.log(`기준: 암호 없는 ko-nanumgothic.pdf 의 쪽 글자 ${baseText.length}자 "${baseText.slice(0, 24)}…", 편집본(${FIND}->${REPLACE}) pdftotext 에 "${REPLACE}" 있음: ${refEditText.includes(REPLACE)}`);

// 저장본 하나를 검사해 { 암호상태, 글자, 그림 } 요약을 돌려준다.
function inspect(out, password, wantEdit, tag, ownerPassword) {
  const text = textOf(out, password);
  const refText = wantEdit ? refEditText : compact(sh('pdftotext', [plainSrc, '-']));
  return {
    pdfinfo_noPassword: encState(out),
    pdfinfo_withPassword: password ? encState(out, password) : '(암호 없음)',
    ...(ownerPassword ? { pdfinfo_ownerPasswordOnly: encState(out, undefined, ownerPassword) } : {}),
    pdftotext_matchesReference: text === refText ? '같음' : `다름: "${text.slice(0, 40)}"`,
    image_vsReference: sameImage(render(out, tag, password), wantEdit ? refEditImg : refPlainImg),
  };
}

const attempts = []; // 한 시도 = 한 줄 판정
async function attempt(group, label, { options, expectOpen, afterOpen, expectError, usesOwner = false }) {
  const rec = { group, label, options, usesOwner, opened: false, error: null, readable: null, saves: {}, verdict: '', reasons: [] };
  let doc;
  try { doc = await loadPdf(group.src, options); rec.opened = true; }
  catch (e) { rec.error = String(e.message ?? e); }
  if (rec.opened) {
    rec.isEncryptedFlag = doc.isEncrypted;
    try {
      const t = pageText(doc);
      rec.readable = t === baseText ? '글자 일치' : `글자 불일치: ${JSON.stringify(t.slice(0, 30))}(${t.length}자)`;
    } catch (e) { rec.readable = `글자 읽기 실패: ${String(e.message ?? e)}`; }
    if (rec.readable === '글자 일치') {
      for (const [name, wantEdit, encrypt] of afterOpen) {
        const tag = `${group.tag}-${label.replace(/[^\w가-힣]+/g, '_')}-${name}`;
        const out = join(dir, `${tag}.pdf`);
        try {
          const d = await loadPdf(group.src, options);
          if (wantEdit) swapEdit(d); else roundtrip(d);
          // encrypt: 문자열(열기·권한 암호 같음) | { password, permissions } | { user, owner }(서로 다른 암호)
          const e = typeof encrypt === 'string' ? { user: encrypt, owner: encrypt } : encrypt ? { user: encrypt.user ?? encrypt.password, owner: encrypt.owner ?? encrypt.password, permissions: encrypt.permissions } : null;
          const encPw = e?.user;
          if (e) d.encrypt({ userPassword: e.user, ownerPassword: e.owner, permissions: e.permissions });
          await savePdf(d, out);
          rec.saves[name] = inspect(out, encPw, wantEdit, tag, e && e.owner !== e.user ? e.owner : undefined);
        } catch (e) { rec.saves[name] = { error: String(e.message ?? e) }; }
      }
    }
  }
  // 판정
  const reasons = rec.reasons;
  if (expectOpen === false) {
    if (rec.opened) reasons.push('열리면 안 되는데 열림');
    else if (!expectError.test(rec.error)) reasons.push(`오류 문구가 기대(${expectError})와 다름: ${rec.error}`);
  } else {
    if (!rec.opened) reasons.push(`열리지 않음: ${rec.error}`);
    else if (rec.readable !== '글자 일치') reasons.push(rec.readable);
    else for (const [name, s] of Object.entries(rec.saves)) {
      if (s.error) { reasons.push(`${name}: ${s.error}`); continue; }
      if (s.pdftotext_matchesReference !== '같음') reasons.push(`${name}: pdftotext ${s.pdftotext_matchesReference}`);
      if (s.image_vsReference !== '같음') reasons.push(`${name}: 그림 ${s.image_vsReference}`);
    }
    if (rec.opened && rec.readable === '글자 일치' && Object.keys(rec.saves).length !== afterOpen.length) reasons.push('저장 검사 일부 미실행');
  }
  rec.verdict = reasons.length ? (expectOpen === false ? 'FAIL' : 'NOT WORKING') : (expectOpen === false ? 'OK (실패해야 정상이고 실패함)' : 'WORKS');
  attempts.push(rec);
  console.log(`\n[${rec.verdict}] ${group.name} / ${label}  옵션=${JSON.stringify(options)}`);
  console.log(`  열림: ${rec.opened}${rec.error ? `  오류 메시지: "${rec.error}"` : ''}${rec.opened ? `  doc.isEncrypted=${rec.isEncryptedFlag}  내용: ${rec.readable}` : ''}`);
  for (const [name, s] of Object.entries(rec.saves)) console.log(`  저장 ${name}:`, JSON.stringify(s));
  if (reasons.length) console.log('  이유:', reasons.join(' | '));
  return rec;
}

// ===== 열기 암호 문서 =====
const OPEN = { name: '열기암호(RC4, 열기 암호 test1234)', tag: 'open', src: join(FIXTURE_DIR, 'ko-nanumgothic-open.pdf') };
console.log('\n===== 열기 암호 문서 =====');
console.log('원본 pdfinfo(암호 없이):', encState(OPEN.src), '| 암호로:', encState(OPEN.src, OPEN_PW));
await attempt(OPEN, '옵션 없음', { options: {}, expectOpen: false, expectError: /is encrypted/ });
await attempt(OPEN, '빈 암호', { options: { password: '' }, expectOpen: false, expectError: /NEEDS PASSWORD/ });
await attempt(OPEN, '틀린 암호', { options: { password: 'wrong' }, expectOpen: false, expectError: /Password incorrect/ });
await attempt(OPEN, '암호화 무시', { options: { ignoreEncryption: true }, expectOpen: undefined, afterOpen: [['편집저장(암호없이)', true, null]] });
await attempt(OPEN, '맞는 암호', {
  options: { password: OPEN_PW },
  afterOpen: [['그대로저장(암호없이)', false, null], ['편집저장(암호없이)', true, null], ['그대로저장(같은암호)', false, OPEN_PW], ['편집저장(같은암호)', true, OPEN_PW],
    ['편집저장(열기암호와 권한암호 다름)', true, { user: OPEN_PW, owner: 'ownerX9999' }],
    ['편집저장(같은암호+권한전체허용)', true, { password: OPEN_PW, permissions: { printing: 'highResolution', modifying: true, copying: true, annotating: true, fillingForms: true, contentAccessibility: true, documentAssembly: true } }]],
});

// ===== 편집 제한 문서 =====
const RES = { name: '편집제한(RC4, 열기 암호 없음, 권한 암호 owner1234, 변경 불가)', tag: 'restricted', src: join(FIXTURE_DIR, 'ko-nanumgothic-restricted.pdf') };
console.log('\n===== 편집 제한 문서 =====');
console.log('원본 pdfinfo(암호 없이):', encState(RES.src));
const resAfter = [['그대로저장', false, null], ['편집저장', true, null]];
for (const [label, options] of [
  ['옵션 없음', {}], ['빈 암호', { password: '' }], ['암호화 무시', { ignoreEncryption: true }],
  ['권한 암호', { password: OWNER_PW }], ['빈 암호 + 암호화 무시', { password: '', ignoreEncryption: true }], ['틀린 암호', { password: 'wrong' }],
]) await attempt(RES, label, { options, afterOpen: resAfter, expectOpen: label === '틀린 암호' ? false : undefined, expectError: label === '틀린 암호' ? /Password incorrect/ : undefined, usesOwner: label === '권한 암호' });

// ===== pdfjs-dist 로 "읽기만" 확인(발견 기록용, 우회 구현 아님) =====
console.log('\n===== pdfjs-dist 로 읽기만 =====');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
const pdfjsRead = async (path, password) => {
  try {
    const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), password, verbosity: 0 });
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const tc = await page.getTextContent();
    const t = compact(tc.items.map((i) => i.str).join(''));
    await task.destroy();
    return t === baseText ? '글자 일치' : `글자 불일치: ${JSON.stringify(t.slice(0, 30))}`;
  } catch (e) { return `실패: ${e.name}: ${e.message}`; }
};
const pdfjsRows = {
  '편집제한, 암호 없이': await pdfjsRead(RES.src),
  '열기암호, 암호 없이': await pdfjsRead(OPEN.src),
  '열기암호, 맞는 암호': await pdfjsRead(OPEN.src, OPEN_PW),
};
for (const [k, v] of Object.entries(pdfjsRows)) console.log(`  pdfjs ${k}: ${v}`);

// ===== 추가 확인(기존 판정 6개와 별도): pdf-lib 가 다시 건 AES-256 저장본을 pdf-lib 가 다시 여는가 =====
// 확인 범위: "pdf-lib 가 만든 AES-256 을 pdf-lib 가 연다"까지. 다른 프로그램이 만든 AES 문서는 이 확인과 무관하다.
console.log('\n===== 추가 확인: AES-256 재암호화 저장본을 pdf-lib 로 다시 열기 =====');
const refEditTextLib = pageText(await loadPdf(refEditPath));
const reopenChecks = [];
for (const [name, wantText] of [['그대로저장(같은암호)', baseText], ['편집저장(같은암호)', refEditTextLib]]) {
  const path = join(dir, `${OPEN.tag}-${'맞는 암호'.replace(/[^\w가-힣]+/g, '_')}-${name}.pdf`);
  const row = { name, path, algorithm: encState(path, OPEN_PW) };
  try { await loadPdf(path, { password: 'wrong' }); row.wrongPassword = '열림(실패해야 함)'; } catch (e) { row.wrongPassword = `열리지 않음: ${String(e.message ?? e)}`; }
  try {
    const d = await loadPdf(path, { password: OPEN_PW });
    const t = pageText(d);
    row.withPassword = t === wantText ? '글자 일치' : `글자 불일치: ${JSON.stringify(t.slice(0, 30))}`;
  } catch (e) { row.withPassword = `실패: ${String(e.message ?? e)}`; }
  row.ok = row.withPassword === '글자 일치' && row.wrongPassword.startsWith('열리지 않음');
  reopenChecks.push(row);
  console.log(`  ${row.ok ? 'PASS' : 'FAIL'}  ${name}: 맞는 암호 ${row.withPassword} / 틀린 암호 ${row.wrongPassword} / ${row.algorithm}`);
}

// ===== 요약 =====
const find = (g, l) => attempts.find((a) => a.group === g && a.label === l);
console.log('\n===== 판정 요약 =====');
for (const a of attempts) console.log(`  ${a.verdict.padEnd(32)} ${a.group.tag}: ${a.label}`);
const criteria = [];
const must = find(OPEN, '맞는 암호');
const s1 = must?.saves['그대로저장(같은암호)'];
criteria.push(['열기암호: 같은 암호 저장본이 암호 없이는 안 열림', !!s1 && /열 수 없음/.test(s1.pdfinfo_noPassword)]);
criteria.push(['열기암호: 같은 암호 저장본이 암호로는 열리고 Encrypted: yes', !!s1 && /yes/.test(s1.pdfinfo_withPassword)]);
criteria.push(['열기암호: 같은 암호 저장본 그림이 원본과 같음(그대로·편집 둘 다)', must?.saves['그대로저장(같은암호)']?.image_vsReference === '같음' && must?.saves['편집저장(같은암호)']?.image_vsReference === '같음']);
criteria.push(['열기암호: 암호 없이 저장한 쪽도 pdftotext·그림 일치', must?.verdict === 'WORKS']);
criteria.push(['열기암호: 암호 없이·틀린 암호는 실패함', find(OPEN, '옵션 없음').verdict.startsWith('OK') && find(OPEN, '틀린 암호').verdict.startsWith('OK')]);
const resWorks = attempts.filter((a) => a.group === RES && a.verdict === 'WORKS' && !a.usesOwner);
const resOwnerOnly = attempts.filter((a) => a.group === RES && a.verdict === 'WORKS' && a.usesOwner);
console.log(`  (참고, 기준 6 에 세지 않음) 권한 암호로 연 시도: ${resOwnerOnly.map((a) => `${a.label}=${a.verdict}`).join(', ') || '없음'}`);
criteria.push([`편집제한(권한 암호 없이): 열고 편집·저장해 글자·그림이 맞는 방법이 1개 이상 (${resWorks.map((a) => a.label).join(', ') || '없음'})`, resWorks.length >= 1]);
for (const [name, ok] of criteria) console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`);
console.log(`  (추가 확인, 판정 6개와 별도) AES-256 저장본 pdf-lib 재열기: ${reopenChecks.every((r) => r.ok) ? 'PASS' : 'FAIL'}`);
writeFileSync(join(dir, 'results.json'), JSON.stringify({ attempts: attempts.map((a) => ({ ...a, group: a.group.tag })), pdfjsRows, criteria, reopenChecks }, null, 2));
if (criteria.some(([, ok]) => !ok) || reopenChecks.some((r) => !r.ok)) process.exitCode = 1;
