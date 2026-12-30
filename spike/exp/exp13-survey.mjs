// Task 4: 공개 문서 표본 조사. (1) 조사 코드 검증(fixture 20개 수치 일치 + 합성 양성 대조 3개)
// (2) samples/public 의 표본 조사 (3) 조건별·만든 프로그램별 집계. 통과 기준은 (1)만이다. 비율에는 기준이 없다.
// (수정 1차) (1-다) 머리 결론이 기대는 칸의 정답 대조와 (2) 의 pdffonts 칸 대조를 더했다. 이 둘은 checksR1 에 따로 모은다
// (Step 3 판정 = checks 26개는 그대로). 공개 표본의 문서별 Type 3 글자 몫(공백 아닌 글자 수, pdfjs)도 더했다.
// 사용: node exp/exp13-survey.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURE_DIR, OUT_DIR, ROOT } from '../lib/targets.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { surveyDocument } from '../lib/survey.mjs';
import { docConditions, fontTally, producerFamily } from '../lib/survey-aggregate.mjs';
import { pdfInfo } from '../lib/pdfinfo.mjs';
import { makeSurveyControls } from '../fixtures/make-survey-controls.mjs';
import { PDFName, PDFDict } from '@cantoo/pdf-lib';
import { pdfFontsTable, compareFonts } from '../lib/pdffonts.mjs';

const MAX_PAGES = 20;
// 1A exp1 의 inventory.json 수치(브리프 Step 3). 실행 전에 고정.
const EXPECTED_FIXTURE = { total: 69, TrueType: 9, Type1: 3, Type0: 3, Type3: 54 };
const EXPECTED_NOT_OPENED = ['ko-nanumgothic-open.pdf', 'ko-nanumgothic-restricted.pdf'];
const PUBLIC_DIR = join(ROOT, 'samples/public');
const dir = join(OUT_DIR, 'exp13');
mkdirSync(dir, { recursive: true });
const checks = []; // { name, ok, detail }
const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); };

// 문서 하나 열기: 옵션 없이 → 실패가 암호화면 빈 암호로(편집 제한 문서). 어떻게 열었는지 남긴다.
async function open(path) {
  try { return { doc: await loadPdf(path), loadMode: '옵션 없음' }; }
  catch (e) {
    const first = String(e.message ?? e);
    // 복호화한 문서에서는 Encrypt 사전이 지워지므로 암호 정보는 복호화하지 않고 한 번 더 열어 읽는다.
    let encryptionCtx = null;
    try { encryptionCtx = (await loadPdf(path, { ignoreEncryption: true })).context; } catch { /* 암호 정보 없이 진행 */ }
    try { return { doc: await loadPdf(path, { password: '' }), encryptionCtx, loadMode: `빈 암호(처음 오류: ${first.slice(0, 80)})` }; }
    catch (e2) { return { error: `${first} / 빈 암호: ${String(e2.message ?? e2)}` }; }
  }
}

// 쪽 단위 선언 폰트(폼 묶음 제외)를 문서 안에서 한 번씩 센다 — 1A exp1 과 같은 기준.
function pageLevelTally(s) {
  const keys = new Set(s.pages.flatMap((p) => p.declaredFontsPage));
  const t = { total: 0 };
  for (const k of keys) { const st = s.fonts[k]?.subtype ?? '(오류)'; t[st] = (t[st] ?? 0) + 1; t.total++; }
  return t;
}
const sameTally = (got, want) => Object.keys({ ...got, ...want }).every((k) => (got[k] ?? 0) === (want[k] ?? 0));

// ===== (1-가) fixture 20개 =====
console.log('===== 조사 코드 검증: fixture =====');
const fixtures = readdirSync(FIXTURE_DIR).filter((f) => f.endsWith('.pdf')).sort();
const fixtureTally = { total: 0 };
const fixtureAll = { total: 0 };
const fixtureFallback = { total: 0 };
const notOpenedPlain = [];
// 1A exp1 은 옵션 없이 열었고, 열리지 않은 문서(암호 2개)는 폰트 0개로 남겼다. 같은 수치를 보려면 같은 방법으로 연다.
// 빈 암호로 더 열리는 문서의 폰트는 따로(fixtureFallback) 센다.
for (const f of fixtures) {
  const path = join(FIXTURE_DIR, f);
  let doc = null;
  try { doc = await loadPdf(path); } catch { notOpenedPlain.push(f); }
  const tallyInto = (target, s) => { for (const [k, v] of Object.entries(pageLevelTally(s))) target[k] = (target[k] ?? 0) + v; };
  if (doc) {
    const s = surveyDocument(doc, new Uint8Array(readFileSync(path)), { maxPages: MAX_PAGES });
    tallyInto(fixtureTally, s);
    for (const fnt of Object.values(s.fonts)) { fixtureAll.total++; fixtureAll[fnt.subtype] = (fixtureAll[fnt.subtype] ?? 0) + 1; }
  } else {
    const o = await open(path);
    if (!o.error) tallyInto(fixtureFallback, surveyDocument(o.doc, new Uint8Array(readFileSync(path)), { maxPages: MAX_PAGES }));
  }
}
check('옵션 없이 열리지 않는 fixture 가 1A inventory 의 오류 2건과 같음', JSON.stringify(notOpenedPlain) === JSON.stringify(EXPECTED_NOT_OPENED), JSON.stringify(notOpenedPlain));
console.log(`(참고) 빈 암호로 더 연 fixture 의 쪽 단위 폰트: ${JSON.stringify(fixtureFallback)}`);
check(`fixture ${fixtures.length}개가 20개`, fixtures.length === 20, `${fixtures.length}`);
check('fixture 쪽 단위 폰트 사전 수가 1A inventory 와 같음', sameTally(fixtureTally, EXPECTED_FIXTURE), `얻음 ${JSON.stringify(fixtureTally)} / 기대 ${JSON.stringify(EXPECTED_FIXTURE)}`);
// 양성 대조: 기대값을 일부러 하나 바꾸면 비교가 실패해야 한다.
check('양성 대조: 틀린 기대값(TrueType 10)과는 다르다고 판정', !sameTally(fixtureTally, { ...EXPECTED_FIXTURE, TrueType: 10 }));
console.log(`(참고) 폼 묶음·주석 포함 전체 폰트 사전: ${JSON.stringify(fixtureAll)}`);

// ===== (1-나) 합성 양성 대조 3개 =====
console.log('\n===== 조사 코드 검증: 합성 양성 대조 =====');
const controls = await makeSurveyControls(join(dir, 'controls'));
const surveyOf = async (path) => { const o = await open(path); return surveyDocument(o.doc, new Uint8Array(readFileSync(path)), { maxPages: MAX_PAGES, encryptionCtx: o.encryptionCtx }); };
const cForm = await surveyOf(controls.formText);
const cSpace = await surveyOf(controls.spacingOps);
const cCmap = await surveyOf(controls.predefinedCMap);
const p0 = (s) => s.pages[0];
check('폼 묶음 대조: 폼 묶음을 그림', p0(cForm).formsDrawn === 1, `formsDrawn=${p0(cForm).formsDrawn}`);
check('폼 묶음 대조: 폼 안 글자 명령을 셈', p0(cForm).showOpsForm === 1 && p0(cForm).showOpsPage === 0, `form=${p0(cForm).showOpsForm} page=${p0(cForm).showOpsPage}`);
check('폼 묶음 대조: 폼 안 폰트를 선언 폰트로 셈', p0(cForm).declaredFontsForm.length === 1, `${p0(cForm).declaredFontsForm.length}`);
check('폼 묶음 대조: 조건 (바) 폼 묶음 안 글자', docConditions(cForm).formText === true);
check('폼 묶음 대조(특이성): Tc 없음', p0(cForm).tcNonZero === 0);
check('간격 대조: Tc', p0(cSpace).tcNonZero === 1, `${p0(cSpace).tcNonZero}`);
check('간격 대조: Tw·Tz·Ts', p0(cSpace).twNonZero === 1 && p0(cSpace).tzNot100 === 1 && p0(cSpace).tsNonZero === 1, JSON.stringify([p0(cSpace).twNonZero, p0(cSpace).tzNot100, p0(cSpace).tsNonZero]));
check('간격 대조: Tr 3 뒤 글자 명령을 보이지 않음으로 셈', p0(cSpace).showOpsInvisible === 1 && p0(cSpace).tr['3'] === 1, `invisible=${p0(cSpace).showOpsInvisible}`);
check('간격 대조: TJ 커닝 숫자', p0(cSpace).tjKerned === 1, `${p0(cSpace).tjKerned}`);
check('간격 대조: 쪽당 내용 스트림 2개', p0(cSpace).contentStreams === 2, `${p0(cSpace).contentStreams}`);
check('간격 대조(특이성): 폼 안 글자 없음', docConditions(cSpace).formText === false);
const cmapFonts = Object.values(cCmap.fonts);
check('CMap 대조: 미리 정의된 CMap 이름', cmapFonts.some((f) => f.encodingKind === 'predefined' && f.encoding === 'UniKS-UCS2-H'), JSON.stringify(cmapFonts.map((f) => f.encoding)));
check('CMap 대조: 세로쓰기(-V)', cmapFonts.some((f) => f.vertical && f.encoding === 'UniKS-UCS2-V'));
check('CMap 대조: 비내장·조건 (라)(마)', docConditions(cCmap).cmapNotIdentity && docConditions(cCmap).nonEmbedded);
check('CMap 대조: 조건 (가) 아님', docConditions(cCmap).supported === false);
check('CMap 대조(특이성): 간격 대조 문서에는 (라) 없음', docConditions(cSpace).cmapNotIdentity === false);
// (3차 실행 뒤 추가) 암호 정보 읽기: 1A 의 편집 제한 fixture(RC4 V2 R3, 변경 불가)와 암호 없는 fixture(특이성).
const cRes = await surveyOf(join(FIXTURE_DIR, 'ko-nanumgothic-restricted.pdf'));
check('암호 대조: 편집 제한 fixture 의 V·R·P 와 변경 불가', cRes.encryption?.V === 2 && cRes.encryption?.R === 3 && cRes.encryption?.P === -1324 && cRes.encryption?.perms.modify === false && cRes.encryption?.perms.print === true, JSON.stringify(cRes.encryption));
check('암호 대조(특이성): 암호 없는 fixture 는 암호 정보 없음', (await surveyOf(join(FIXTURE_DIR, 'ko-nanumgothic.pdf'))).encryption === null);
// (1차 실행 뒤 추가) 그림이 덮은 글자
const cCover = await surveyOf(controls.coveredText);
check('덮임 대조: 글자 뒤 쪽 전체 그림 → 덮인 글자', cCover.pages[0].textCoveredByImage === true, `fullPageImages=${cCover.pages[0].fullPageImages}`);
check('덮임 대조(특이성): 그림 위 글자 → 덮이지 않음', cCover.pages[1].textCoveredByImage === false);
check('덮임 대조: 1쪽만 보면 (사) 스캔+그림 밑 글자', docConditions({ ...cCover, pages: [cCover.pages[0]] }).scan === '스캔+그림 밑 글자', String(docConditions({ ...cCover, pages: [cCover.pages[0]] }).scan));
check('덮임 대조(특이성): 2쪽은 글자 있는 쪽', docConditions({ ...cCover, pages: [cCover.pages[1]] }).hasText === true);

// ===== (1-다) 수정 1차: 머리 결론이 기대는 칸의 정답 대조 =====
// 정답은 fixture 를 만든 방법에서 온다: ko-chrome-pretendard = Chrome 인쇄가 Pretendard 를 Type 3 으로 넣은 문서(글꼴 18개,
// 이름 AAAAAA+Pretendard-Regular 가 FontDescriptor 에 있음), ko-nanumgothic = pdf-lib 가 NanumGothic 을 부분집합 TrueType 으로
// 넣은 문서, ko-chrome-nanumgothic = Chrome 이 NanumGothic 을 CID TrueType(Identity-H) 으로 넣은 문서. 이름 없음·ToUnicode 없음은
// 같은 Chrome 문서를 메모리에서 고쳐(FontDescriptor 의 FontName 지우기, ToUnicode 지우기) 만든다.
console.log('\n===== 수정 1차: 정답 대조 =====');
const checksR1 = [];
const checkR1 = (name, ok, detail = '') => { checksR1.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); };
const surveyDoc = async (path, mutate) => { const doc = await loadPdf(path); if (mutate) mutate(doc); return surveyDocument(doc, new Uint8Array(readFileSync(path)), { maxPages: MAX_PAGES }); };
const chromeT3 = join(FIXTURE_DIR, 'ko-chrome-pretendard.pdf');
const kT3 = await surveyDoc(chromeT3);
const kT3f = Object.values(kT3.fonts);
checkR1('정답: Chrome Pretendard → Type 3 글꼴 18개 모두 Type 3', kT3f.length === 18 && kT3f.every((f) => f.subtype === 'Type3'), `${kT3f.length}개 ${[...new Set(kT3f.map((f) => f.subtype))]}`);
checkR1('정답: Chrome Type 3 → 원 이름(FontDescriptor FontName) 있음', kT3f.every((f) => f.realFontName === 'AAAAAA+Pretendard-Regular' && f.baseFont === null), JSON.stringify([...new Set(kT3f.map((f) => f.realFontName))]));
checkR1('정답: Chrome Type 3 → 내장·ToUnicode 있음, 조건 (나) 참·(가) 거짓', kT3f.every((f) => f.embedded && f.toUnicode === 'stream') && docConditions(kT3).type3 && !docConditions(kT3).supported);
const t3Dicts = (doc) => doc.context.enumerateIndirectObjects().map(([, o]) => o).filter((o) => o instanceof PDFDict && o.get(PDFName.of('Subtype'))?.toString() === '/Type3');
const kNoName = await surveyDoc(chromeT3, (doc) => { for (const d of t3Dicts(doc)) doc.context.lookup(d.get(PDFName.of('FontDescriptor')), PDFDict).delete(PDFName.of('FontName')); });
checkR1('정답: FontName 을 지운 Type 3 → 원 이름 없음(null)', Object.values(kNoName.fonts).every((f) => f.realFontName === null), JSON.stringify([...new Set(Object.values(kNoName.fonts).map((f) => f.realFontName))]));
const kNoTu = await surveyDoc(chromeT3, (doc) => { for (const d of t3Dicts(doc)) d.delete(PDFName.of('ToUnicode')); });
checkR1('정답: ToUnicode 를 지운 Type 3 → ToUnicode 없음(null)', Object.values(kNoTu.fonts).every((f) => f.toUnicode === null));
const kTT = await surveyDoc(join(FIXTURE_DIR, 'ko-nanumgothic.pdf'));
const kTTf = Object.values(kTT.fonts);
checkR1('정답: pdf-lib NanumGothic → TrueType 1개, 내장·부분집합·ToUnicode, 이름 BAAAAA+NanumGothic', kTTf.length === 1 && kTTf[0].subtype === 'TrueType' && kTTf[0].embedded && kTTf[0].subset && kTTf[0].toUnicode === 'stream' && kTTf[0].realFontName === 'BAAAAA+NanumGothic', JSON.stringify(kTTf.map((f) => [f.subtype, f.embedded, f.subset, f.toUnicode, f.realFontName])));
checkR1('정답: pdf-lib NanumGothic → 조건 (가) 참·(나) 거짓', docConditions(kTT).supported === true && docConditions(kTT).type3 === false);
const kCid = await surveyDoc(join(FIXTURE_DIR, 'ko-chrome-nanumgothic.pdf'));
const kCidf = Object.values(kCid.fonts);
checkR1('정답: Chrome NanumGothic → Type0/CIDFontType2 Identity-H, 내장·ToUnicode, 조건 (가) 참', kCidf.length === 1 && kCidf[0].subtype === 'Type0' && kCidf[0].descendantSubtype === 'CIDFontType2' && kCidf[0].encodingKind === 'Identity-H' && kCidf[0].embedded && kCidf[0].toUnicode === 'stream' && docConditions(kCid).supported === true, JSON.stringify(kCidf.map((f) => [f.subtype, f.descendantSubtype, f.encodingKind])));
checkR1('정답: 비내장 HYSMyeongJo(CMap 대조 문서) → 내장 아님', cmapFonts.every((f) => f.embedded === false && f.fontFile === null));
// pdffonts 칸 대조의 양성 대조: fixture 의 조사 결과를 일부러 네 칸 틀리게 바꾸면 네 칸 모두 어긋남으로 잡혀야 한다.
const pfT3 = pdfFontsTable(chromeT3, MAX_PAGES);
checkR1('pdffonts 대조(정답 문서): Chrome Pretendard 18개 네 칸 일치', !pfT3.error && compareFonts(kT3.fonts, pfT3.rows).compared === 18 && compareFonts(kT3.fonts, pfT3.rows).fieldMismatch.length === 0, JSON.stringify(pfT3.error ?? compareFonts(kT3.fonts, pfT3.rows).fieldMismatch.slice(0, 2)));
const pfTT = pdfFontsTable(join(FIXTURE_DIR, 'ko-nanumgothic.pdf'), MAX_PAGES);
const wrong = Object.fromEntries(Object.entries(kTT.fonts).map(([k, f]) => [k, { ...f, subtype: 'Type1', embedded: false, subset: false, toUnicode: null }]));
const wrongCmp = compareFonts(wrong, pfTT.rows ?? []);
checkR1('pdffonts 대조 양성 대조: 네 칸을 틀리게 바꾸면 네 칸 모두 어긋남', wrongCmp.compared === 1 && ['type', 'emb', 'sub', 'uni'].every((f) => wrongCmp.fieldMismatch.some((m) => m.field === f)), JSON.stringify(wrongCmp.fieldMismatch.map((m) => m.field)));
checkR1('pdffonts 대조(특이성): 바꾸지 않으면 어긋남 없음', compareFonts(kTT.fonts, pfTT.rows ?? []).fieldMismatch.length === 0 && compareFonts(kTT.fonts, pfTT.rows ?? []).compared === 1);

// ===== (2) 공개 표본 조사 =====
console.log('\n===== 공개 표본 조사 =====');
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
const PDFJS_DIR = join(ROOT, 'spike/node_modules/pdfjs-dist');
// pdfjs-dist 로 앞 20쪽의 글자 조각 수를 센다(열리는지 + 글자층 비교용). Node 에서는 cMapUrl 을 파일 경로로 읽는다.
async function pdfjsProbe(path) {
  try {
    const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0, cMapUrl: `${PDFJS_DIR}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${PDFJS_DIR}/standard_fonts/` });
    const d = await task.promise;
    const perPage = [];
    // (수정 1차) 공백 아닌 글자 수와 그중 Type 3 글꼴로 그린 글자 수. 글자 조각의 fontName 은 연산 목록을 만든 뒤
    // commonObjs 에 실린 글꼴 객체(isType3Font)로 가른다 — 설치본 legacy/build/pdf.mjs 에서 확인한 이름.
    let nonWs = 0, type3NonWs = 0, unknownFontNonWs = 0;
    for (let p = 1; p <= Math.min(d.numPages, MAX_PAGES); p++) {
      const page = await d.getPage(p);
      await page.getOperatorList();
      const tc = await page.getTextContent();
      perPage.push(tc.items.reduce((n, it) => n + (it.str?.length ?? 0), 0));
      for (const it of tc.items) {
        const n = (it.str ?? '').replace(/\s/g, '').length;
        if (!n) continue;
        nonWs += n;
        if (!page.commonObjs.has(it.fontName)) unknownFontNonWs += n;
        else if (page.commonObjs.get(it.fontName).isType3Font) type3NonWs += n;
      }
    }
    await task.destroy();
    return { pages: d.numPages, chars: perPage, nonWs, type3NonWs, unknownFontNonWs };
  } catch (e) { return { error: String(e.message ?? e) }; }
}
// 1A 추출기(text-run)를 그대로 돌려 어디서 실패하는지 기록한다(고치지 않음 — Task 5).
function extractorProbe(doc) {
  const out = [];
  for (const [i, page] of doc.getPages().slice(0, MAX_PAGES).entries()) {
    const r = { page: i + 1 };
    try {
      const fonts = pageFonts(page);
      const ops = parseContent(readPageContent(page)).ops;
      const shows = ops.filter((o) => ['Tj', 'TJ', "'", '"'].includes(o.op)).length;
      const runs = extractRuns(ops, fonts);
      const glyphs = runs.reduce((n, x) => n + x.glyphTexts.length, 0);
      r.shows = shows; r.runs = runs.length; r.glyphs = glyphs;
      r.replacement = runs.reduce((n, x) => n + x.glyphTexts.filter((g) => g === '�').length, 0);
    } catch (e) { r.error = String(e.message ?? e).slice(0, 160); }
    out.push(r);
  }
  return out;
}

const manifest = JSON.parse(readFileSync(join(ROOT, 'spike/fixtures/public-samples.json'), 'utf8')).samples;
const docs = [];
for (const m of manifest) {
  const path = join(PUBLIC_DIR, m.file);
  const row = { file: m.file, lang: m.lang, producer: m.producer, creator: m.creator, family: producerFamily(m.producer, m.creator) };
  if (!existsSync(path)) { row.error = '파일 없음'; docs.push(row); continue; }
  row.pdfinfo = pdfInfo(path);
  const o = await open(path);
  if (o.error) row.error = `pdf-lib 열기 실패: ${o.error}`;
  else {
    row.loadMode = o.loadMode;
    try {
      row.survey = surveyDocument(o.doc, new Uint8Array(readFileSync(path)), { maxPages: MAX_PAGES, encryptionCtx: o.encryptionCtx });
      row.conditions = docConditions(row.survey);
    } catch (e) { row.error = `조사 실패: ${String(e.message ?? e)}`; }
    row.extractor = extractorProbe(o.doc);
    if (row.survey) {
      const pf = pdfFontsTable(path, MAX_PAGES);
      row.pdffonts = pf.error ? { error: pf.error } : compareFonts(row.survey.fonts, pf.rows);
    }
  }
  row.pdfjs = await pdfjsProbe(path);
  docs.push(row);
  const c = row.conditions;
  console.log(`${row.error ? 'ERROR' : 'ok   '} ${m.file} [${row.family}] ${row.error ?? `쪽 ${row.survey.pagesExamined}/${row.survey.pageCount} 폰트 ${Object.keys(row.survey.fonts).length} 가=${c.supported} 나=${c.type3} 다=${c.type1} 라=${c.cmapNotIdentity} 마=${c.nonEmbedded} 바=${c.formText} 사=${c.scan ?? '-'}`}`);
}

// ===== (3) 집계 =====
const ok = docs.filter((d) => d.survey);
const COND = [['supported', '(가) 지원 형식만'], ['supportedStrict', "(가') 지원 형식만, Type 1 제외"], ['supportedRelaxed', '(가+) 지원 형식만, 표준 인코딩 단순 폰트는 ToUnicode 없어도 허용(1차 뒤 추가)'], ['type3', '(나) Type 3 포함'], ['type1', '(다) Type 1 포함'], ['cmapNotIdentity', '(라) 미리 정의된/내장 CMap'], ['nonEmbedded', '(마) 비내장 폰트'], ['formText', '(바) 폼 묶음 안 글자'], ['scan', '(사) 스캔(글자 없음/보이지 않는 글자만)'], ['kerningTJ', 'TJ 커닝 숫자 사용'], ['vertical', '세로쓰기 CMap']];
const tableFor = (list) => Object.fromEntries(COND.map(([k, label]) => [label, `${list.filter((d) => d.conditions[k]).length}/${list.length}`]));
const families = [...new Set(ok.map((d) => d.family))].sort();
const byFamily = Object.fromEntries(families.map((f) => [f, tableFor(ok.filter((d) => d.family === f))]));
const sum = (fn) => ok.reduce((n, d) => n + d.survey.pages.reduce((m, p) => m + fn(p), 0), 0);
const docsWith = (fn) => ok.filter((d) => d.survey.pages.some(fn)).length;
const summary = {
  sampleCount: docs.length,
  surveyed: ok.length,
  errors: docs.filter((d) => d.error).map((d) => ({ file: d.file, error: d.error })),
  pagesExamined: ok.reduce((n, d) => n + d.survey.pagesExamined, 0),
  docsTruncatedTo20: ok.filter((d) => d.survey.pageCount > MAX_PAGES).map((d) => `${d.file}(${d.survey.pageCount}쪽)`),
  conditionsAll: tableFor(ok),
  conditionsKorean: tableFor(ok.filter((d) => d.lang.startsWith('ko'))),
  byFamily,
  fonts: fontTally(ok.map((d) => d.survey)),
  content: {
    docsTc: docsWith((p) => p.tcNonZero > 0), docsTw: docsWith((p) => p.twNonZero > 0), docsTz: docsWith((p) => p.tzNot100 > 0), docsTs: docsWith((p) => p.tsNonZero > 0),
    docsTr3: docsWith((p) => (p.tr['3'] ?? 0) + (p.tr['7'] ?? 0) > 0), docsTjKerned: docsWith((p) => p.tjKerned > 0),
    tjOps: sum((p) => p.tjOps), tjKerned: sum((p) => p.tjKerned),
    docsMultiStreamPage: docsWith((p) => p.contentStreams > 1), docsFormsDrawn: docsWith((p) => p.formsDrawn > 0),
    docsRotated: docsWith((p) => p.rotate % 360 !== 0),
    docsCropOriginNonZero: docsWith((p) => (p.cropBox ?? p.mediaBox)?.slice(0, 2).some((v) => v !== 0)),
    docsCropDiffersMedia: docsWith((p) => p.cropBox && p.mediaBox && p.cropBox.some((v, k) => v !== p.mediaBox[k])),
    docsActualText: docsWith((p) => p.actualText > 0), docsReversedChars: docsWith((p) => p.reversedChars > 0),
    docsAnnotText: docsWith((p) => p.annotAppearanceShowOps > 0), docsPageErrors: docsWith((p) => p.errors.length > 0),
    docsMissingFontRef: docsWith((p) => p.missingFontRefs > 0 || p.showOpsNoFont > 0),
  },
  structure: {
    encrypted: ok.filter((d) => d.survey.encryption).map((d) => ({ file: d.file, ...d.survey.encryption })),
    tagged: ok.filter((d) => d.survey.tagged.structTree).length,
    markedTrue: ok.filter((d) => d.survey.tagged.marked).length,
    acroForm: ok.filter((d) => d.survey.acroForm?.fields > 0).map((d) => `${d.file}(${d.survey.acroForm.fields}칸${d.survey.acroForm.xfa ? ', XFA' : ''})`),
    incremental: ok.filter((d) => d.survey.history.incremental).map((d) => `${d.file}(%%EOF ${d.survey.history.eofMarkers}${d.survey.history.linearized ? ', 선형화' : ''})`),
    linearized: ok.filter((d) => d.survey.history.linearized).length,
  },
  extractor: {
    docsWithError: docs.filter((d) => d.extractor?.some((r) => r.error)).map((d) => `${d.file}: ${d.extractor.find((r) => r.error).error}`),
    docsWithReplacement: docs.filter((d) => d.extractor?.some((r) => r.replacement > 0)).map((d) => d.file),
    docsDroppedShows: docs.filter((d) => d.extractor?.some((r) => r.shows > r.runs)).map((d) => d.file),
  },
  pdfjsErrors: docs.filter((d) => d.pdfjs?.error).map((d) => `${d.file}: ${d.pdfjs.error}`),
  // Type 3 을 가진 문서에서 보이는 글자 명령 중 Type 3 폰트로 쓴 몫, 그리고 원래 글꼴 이름이 없는 Type 3 폰트 수.
  type3Share: ok.filter((d) => d.conditions.type3).map((d) => {
    let t3 = 0, all = 0;
    for (const p of d.survey.pages) for (const [k, n] of Object.entries(p.visibleShowsByFont)) { all += n; if (d.survey.fonts[k]?.subtype === 'Type3') t3 += n; }
    const t3fonts = Object.values(d.survey.fonts).filter((f) => f.subtype === 'Type3');
    return `${d.file} [${d.family}]: 글자 명령 ${t3}/${all}, Type 3 폰트 ${t3fonts.length}개 중 이름 없음 ${t3fonts.filter((f) => !f.realFontName).length}`;
  }),
};
// (수정 1차) pdffonts 칸 대조: 표본 전체에서 어긋난 칸 0, 짝 못 지은 글꼴 0 이어야 한다(기준은 실행 전에 고정).
const pfDocs = ok.filter((d) => d.pdffonts);
const pfMis = pfDocs.flatMap((d) => (d.pdffonts.fieldMismatch ?? []).map((m) => ({ file: d.file, ...m })));
const pfUnpaired = pfDocs.filter((d) => d.pdffonts.error || d.pdffonts.onlyPdffonts?.length || d.pdffonts.onlySurvey?.length).map((d) => d.file);
checkR1('pdffonts 칸 대조(표본): 모든 문서에서 type·emb·sub·uni 어긋남 0', pfDocs.length === ok.length && pfMis.length === 0, `문서 ${pfDocs.length}/${ok.length}, 글꼴 ${pfDocs.reduce((n, d) => n + (d.pdffonts.compared ?? 0), 0)}개, 어긋남 ${pfMis.length}${pfMis.length ? ` ${JSON.stringify(pfMis.slice(0, 3))}` : ''}`);
checkR1('pdffonts 칸 대조(표본): 짝 못 지은 글꼴 없음', pfUnpaired.length === 0, pfUnpaired.join(', '));
summary.pdffontsCheck = { docs: pfDocs.length, fontsCompared: pfDocs.reduce((n, d) => n + (d.pdffonts.compared ?? 0), 0), mismatches: pfMis, unpairedDocs: pfUnpaired, directOnly: pfDocs.reduce((n, d) => n + (d.pdffonts.directOnly ?? 0), 0), pdffontsNoObj: pfDocs.reduce((n, d) => n + (d.pdffonts.pdffontsNoObj ?? 0), 0) };
// (수정 1차) Type 3 이 있는 문서의 글자 수 기준 Type 3 몫(pdfjs, 처음 20쪽, 공백 아닌 글자). Creator 가 한글 프로그램을 직접 가리키는지 함께.
summary.type3CharShare = ok.filter((d) => d.conditions.type3).map((d) => ({
  file: d.file, family: d.family, producer: d.producer, creator: d.creator, creatorIsHwp: /^Hwp |Hangul/i.test(d.creator ?? ''),
  type3: d.pdfjs?.type3NonWs ?? null, all: d.pdfjs?.nonWs ?? null, unknownFont: d.pdfjs?.unknownFontNonWs ?? null,
  share: d.pdfjs?.nonWs ? +(100 * d.pdfjs.type3NonWs / d.pdfjs.nonWs).toFixed(2) : null,
})).sort((a, b) => (b.share ?? -1) - (a.share ?? -1));
const failed = checks.filter((c) => !c.ok);
const failedR1 = checksR1.filter((c) => !c.ok);
writeFileSync(join(dir, 'results.json'), JSON.stringify({ checks, verdict: failed.length ? 'FAIL' : 'PASS', checksR1, verdictR1: failedR1.length ? 'FAIL' : 'PASS', fixtureTally, fixtureAll, fixtureFallback, notOpenedPlain, summary, docs }, null, 2));
console.log('\n===== 집계 =====');
console.log(JSON.stringify(summary, null, 2));
console.log(`\n검증 판정: ${failed.length ? 'FAIL' : 'PASS'} (${checks.length - failed.length}/${checks.length})`);
console.log(`수정 1차 정답·pdffonts 대조: ${failedR1.length ? 'FAIL' : 'PASS'} (${checksR1.length - failedR1.length}/${checksR1.length})`);
process.exitCode = failed.length || failedR1.length ? 1 : 0;
