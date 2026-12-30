// 1A-2 Task 4 수정 1차 A4·A5·A6·B·C·F: 표본이 쓰는 글꼴과 Type 3 의 출처를 표로 낸다(판정 없음, 서술용).
// 입력: exp13 의 results.json(조사 결과) + samples/public 의 PDF(사전·글리프 프로그램·내장 폰트 name 표를 다시 읽음).
// 출력: spike/out/exp13b/results.json 과 콘솔 표. 종료 코드는 오류일 때만 1.
//   A4  부분집합 접두가 여러 문서에 걸치는지, Type 3 글리프 프로그램(경로가 있는 것)이 문서 사이에 바이트 단위로 같은지.
//   A5  Producer 문자열별 문서 수·Type 3 있는 문서 수·글꼴 종류.
//   A6  Type 3 글꼴의 성질(칠하기 연산자, d0/d1, 그림, FontMatrix, BaseFont·FontDescriptor·ToUnicode 유무).
//   B   내장 비-Type 3 글꼴의 부분집합 비율(계열별), (가) 문서 중 폼 묶음 안 글자가 있는 문서.
//   C   보이는 글자에 쓰인 글꼴의 집안·배포 조건(lib/font-licence.mjs), 문서별 "모두 자유 / 일부 / 하나도 없음", 내장 name 표 라이선스 문구.
//   (수정 2차) C: name 표를 sfnt 에서 직접 읽음(lib/sfnt-name.mjs), 근거 종류 칸, 이 기기 글꼴 파일의 라이선스 문구, 한글 별칭·FontFamily·
//        name 표 family 로 분류, 미확인 비중, 민감도(배포 조건을 바꿔 본 경우의 문서 수), '모두 자유' 문서와 폼 묶음 문서의 겹침.
//   F   (사) 원래 정의(글자 없음/보이지 않는 글자만)와 넓힌 정의(+그림 밑 글자) 수.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as fontkit from '@cantoo/fontkit';
import { PDFName, PDFDict, PDFStream, PDFRef, PDFArray, PDFString, PDFHexString } from '@cantoo/pdf-lib';
import { ROOT, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, decodeStream } from '../lib/pdf-io.mjs';
import { collectType3Fonts, readType3Font } from '../lib/type3-glyphs.mjs';
import { fontDisplayName, subsetPrefix } from '../lib/font-names.mjs';
import { classifyFontAll } from '../lib/font-licence.mjs';
import { readNameTable, nameFields } from '../lib/sfnt-name.mjs';
import { execFileSync } from 'node:child_process';

const PUBLIC = join(ROOT, 'samples/public');
const dir = join(OUT_DIR, 'exp13b');
mkdirSync(dir, { recursive: true });
const res = JSON.parse(readFileSync(join(OUT_DIR, 'exp13/results.json'), 'utf8'));
const docs = res.docs.filter((d) => d.survey);
const N = (s) => PDFName.of(s);
const look = (ctx, o) => (o instanceof PDFRef ? ctx.lookup(o) : o);
const dictOf = (o) => (o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null);
const strOf = (o) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : null);
const inc = (m, k, n = 1) => { m[k] = (m[k] ?? 0) + n; return m; };
const kindOf = (f) => (f.subtype === 'Type0' ? `Type0/${f.descendantSubtype}${f.embedded ? '' : '(비내장)'}` : `${f.subtype}${f.embedded ? '' : '(비내장)'}`);
const group = (fam) => (fam === '한컴(한글)' ? '한컴' : /Word|PDFMaker/.test(fam) ? 'Word' : fam === 'Adobe InDesign' ? 'InDesign' : '그 밖');

// ---- 문서마다 PDF 를 다시 열어 글꼴 사전의 이름·FontFamily·내장 name 표를 읽는다 ----
const fontRows = []; // 글꼴 하나(문서 × 객체)
const t3ByDoc = {};
for (const d of docs) {
  let doc;
  try { doc = await loadPdf(join(PUBLIC, d.file)); } catch { doc = await loadPdf(join(PUBLIC, d.file), { ignoreEncryption: true }); }
  const ctx = doc.context;
  const used = new Set(d.survey.pages.flatMap((p) => p.fontsUsedVisible ?? []));
  for (const [key, f] of Object.entries(d.survey.fonts)) {
    const row = { file: d.file, producerFamily: d.family, producer: d.producer, key, subtype: f.subtype, kind: kindOf(f), embedded: f.embedded, subset: f.subset, usedVisible: used.has(key), name: f.realFontName, display: f.realFontName ? fontDisplayName(f.realFontName) : null, prefix: subsetPrefix(f.realFontName) };
    const m = /^(\d+) (\d+) R$/.exec(key);
    const dict = m ? dictOf(ctx.lookup(PDFRef.of(Number(m[1]), Number(m[2])))) : null;
    if (dict && f.subtype !== 'Type3') {
      let desc = dictOf(look(ctx, dict.get(N('FontDescriptor'))));
      if (f.subtype === 'Type0') { const ds = look(ctx, dict.get(N('DescendantFonts'))); desc = dictOf(look(ctx, dictOf(look(ctx, ds instanceof PDFArray ? ds.get(0) : null))?.get(N('FontDescriptor')))); }
      row.fontFamilyEntry = strOf(look(ctx, desc?.get(N('FontFamily'))));
      const ffKey = ['FontFile2', 'FontFile3'].find((k) => desc?.has(N(k)));
      if (ffKey) {
        const bytes = Buffer.from(decodeStream(look(ctx, desc.get(N(ffKey)))));
        // (수정 2차) name 표는 sfnt 에서 직접 읽는다. fontkit 은 OS/2 fsType 만 쓴다(실패해도 name 표 결과는 남김).
        const nt = nameFields(readNameTable(bytes));
        const sfnt = bytes.length >= 4 && (bytes.readUInt32BE(0) === 0x00010000 || ['OTTO', 'true'].includes(bytes.toString('latin1', 0, 4)));
        row.nameTable = nt ? { family: nt.family, postscript: nt.postscript, license: nt.license, licenseURL: nt.licenseURL, copyright: nt.copyright, records: nt.records } : { absent: true, why: sfnt ? 'sfnt 에 name 표 없음' : `sfnt 아님(${ffKey})` };
        try {
          const fs = fontkit.create(bytes)['OS/2']?.fsType;
          if (fs) row.fsType = Object.entries(fs).filter(([, v]) => v === true).map(([k]) => k);
        } catch (e) { row.fontkitError = String(e.message ?? e).slice(0, 80); }
      }
    }
    Object.assign(row, classifyFontAll([row.display, row.fontFamilyEntry, row.nameTable?.family]));
    if (f.subtype === 'Type3' && !row.name) Object.assign(row, { family: '(Type 3, 이름 없음)', licence: '모름(Type 3 이름 없음)', basis: '-' });
    fontRows.push(row);
  }
  if (d.conditions.type3) {
    const fonts = [...collectType3Fonts(doc, { maxPages: 20 }).values()].map((e) => readType3Font(ctx, e.dict));
    t3ByDoc[d.file] = fonts;
  }
}

// ---- A4: 부분집합 접두, Type 3 글리프 프로그램 해시 ----
const prefixDocs = {};
for (const r of fontRows) if (r.prefix) (prefixDocs[r.prefix] ??= new Set()).add(r.file);
const multiPrefix = Object.entries(prefixDocs).filter(([, s]) => s.size > 1).map(([p, s]) => ({ prefix: p, docs: s.size, families: [...s].reduce((m, f) => inc(m, docs.find((d) => d.file === f).family), {}), nonHancom: [...s].filter((f) => docs.find((d) => d.file === f).family !== '한컴(한글)') }));
const hashDocs = {};
for (const [file, fonts] of Object.entries(t3ByDoc)) {
  for (const t of fonts) for (const h of t.inkHashes) (hashDocs[h] ??= new Set()).add(file);
}
const sharedPairs = {};
for (const [h, s] of Object.entries(hashDocs)) if (s.size > 1) { const k = [...s].sort().join(' ↔ '); (sharedPairs[k] ??= []).push(h); }

// ---- A5: Producer 문자열별 ----
const byProducer = {};
for (const d of docs) {
  const k = `${d.producer ?? '(없음)'} | ${d.creator ?? '(없음)'}`;
  if (!/Hancom|Haansoft|Hwp|Hangul|Aspose/i.test(k)) continue;
  const e = (byProducer[d.producer ?? '(없음)'] ??= { docs: 0, withType3: 0, files: [], kinds: {} });
  e.docs++; if (d.conditions.type3) e.withType3++;
  e.files.push(`${d.file}${d.conditions.type3 ? '(T3)' : ''} [Creator ${d.creator}]`);
  for (const f of Object.values(d.survey.fonts)) inc(e.kinds, kindOf(f));
}

// ---- A6: Type 3 성질 ----
const t3traits = Object.entries(t3ByDoc).map(([file, fonts]) => {
  const ops = {};
  for (const t of fonts) for (const [op, n] of Object.entries(t.ops)) inc(ops, op, n);
  return {
    file, fonts: fonts.length, glyphs: fonts.reduce((n, t) => n + t.glyphCount, 0),
    paintOps: Object.fromEntries(Object.entries(ops).filter(([op]) => ['f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'S', 's', 'n', 'W', 'W*', 'cm', 'q', 'Q', 'w', 'Tj', 'TJ'].includes(op))),
    d0: ops.d0 ?? 0, d1: ops.d1 ?? 0, images: fonts.reduce((n, t) => n + t.images, 0), otherOps: Object.keys(ops).filter((op) => !['m', 'l', 'c', 'v', 'y', 'h', 're', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'S', 's', 'n', 'd0', 'd1'].includes(op)),
    fontMatrix: [...new Set(fonts.map((t) => JSON.stringify(t.fontMatrix)))], baseFont: fonts.filter((t) => t.baseFont).length, fontDescriptor: fonts.filter((t) => t.fontDescriptor).length, toUnicode: fonts.filter((t) => t.toUnicode).length,
    fontsWithB: fonts.filter((t) => (t.ops.B ?? 0) + (t.ops['B*'] ?? 0) > 0).length,
  };
});

// ---- B: 부분집합 비율, (가) 문서 중 폼 안 글자 ----
const embNon3 = fontRows.filter((r) => r.embedded && r.subtype !== 'Type3');
const subsetByFamily = {};
for (const r of embNon3) { const e = (subsetByFamily[r.family] ??= { embedded: 0, subset: 0 }); e.embedded++; if (r.subset) e.subset++; }
const supportedForm = docs.filter((d) => d.conditions.supported && d.conditions.formText).map((d) => d.file);

// ---- C: 글꼴 집안 표와 문서별 분류 ----
// 이 기기의 글꼴 파일에서 라이선스 문구 읽기: 집안에 쓰인 PostScript 이름(부분집합 접두 뗀 것)으로 fc-list 를 찾고 fontkit 으로 연다.
const machineLicence = (ps) => {
  let file;
  try { file = execFileSync('fc-list', [`:postscriptname=${ps}`, 'file'], { encoding: 'utf8' }).split('\n').filter(Boolean).map((l) => l.replace(/:\s*$/, '').trim())[0]; } catch { return null; }
  if (!file) return null;
  try {
    const top = fontkit.create(readFileSync(file));
    const f = top.fonts ? top.fonts.find((x) => x.postscriptName === ps) : top;
    return f ? { file, license: f.getName('license'), copyright: f.getName('copyright') } : null;
  } catch { return null; }
};
const famTable = {};
for (const r of fontRows.filter((x) => x.usedVisible)) {
  const e = (famTable[r.family] ??= { licence: r.licence, basis: r.basis, docs: new Set(), producers: {}, names: new Set(), fontFamilyEntry: new Set(), nameTableLicence: new Set(), nameTableCopyright: new Set(), nameTableRead: 0, nameTableAbsent: 0, matchedBy: new Set() });
  if (!e.docs.has(r.file)) inc(e.producers, r.producerFamily);
  e.docs.add(r.file);
  if (r.display) e.names.add(r.display);
  if (r.matchedBy && r.matchedBy !== r.display) e.matchedBy.add(r.matchedBy);
  if (r.fontFamilyEntry) e.fontFamilyEntry.add(r.fontFamilyEntry);
  if (r.nameTable?.absent) e.nameTableAbsent++;
  else if (r.nameTable) e.nameTableRead++;
  if (r.nameTable?.license) e.nameTableLicence.add(r.nameTable.license.slice(0, 90));
  if (r.nameTable?.copyright) e.nameTableCopyright.add(r.nameTable.copyright.slice(0, 70));
}
const famOut = Object.entries(famTable).map(([family, e]) => {
  const machine = [];
  for (const n of e.names) { const ml = machineLicence(n.replace(/,.*$/, '')); if (ml) machine.push({ ps: n, ...ml }); }
  // 근거 종류(우선순): 내장본 라이선스 문구 > Task 3 목록(fonts-ext) > 이 기기 글꼴 파일의 라이선스 문구 > 내장본 저작권 문구만 > 지식(미확인)
  const evidence = e.nameTableLicence.size ? '내장본 라이선스 문구' : e.basis === 'fonts-ext' ? 'Task 3 목록(fonts-ext)' : machine.some((m) => m.license) ? '이 기기 글꼴 파일' : e.nameTableCopyright.size ? '내장본 저작권 문구만' : e.licence === '확인 안 함' || e.licence.startsWith('모름') ? '-' : '지식(미확인)';
  return { family, licence: e.licence, basis: e.basis, evidence, docs: e.docs.size, producers: e.producers, names: [...e.names].slice(0, 8), matchedBy: [...e.matchedBy], fontFamilyEntry: [...e.fontFamilyEntry].slice(0, 4), nameTableRead: e.nameTableRead, nameTableAbsent: e.nameTableAbsent, nameTableLicence: [...e.nameTableLicence], nameTableCopyright: [...e.nameTableCopyright].slice(0, 3), machine: machine.slice(0, 3).map((m) => ({ ps: m.ps, license: m.license?.slice(0, 90) ?? null, copyright: m.copyright?.slice(0, 60) ?? null })) };
}).sort((a, b) => b.docs - a.docs || a.family.localeCompare(b.family));
const evidenceTally = {};
for (const f of famOut) inc((evidenceTally[f.licence] ??= {}), f.evidence);
// 문서 분류. override: { 집안: 배포 조건 } 으로 바꿔 본다(민감도).
const classify = (override = {}) => docs.map((d) => {
  const rows = fontRows.filter((r) => r.file === d.file && r.usedVisible);
  const lic = new Set(rows.map((r) => override[r.family] ?? r.licence));
  const free = lic.has('자유'), nonFree = lic.has('자유 아님'), unknown = [...lic].some((l) => l.startsWith('확인 안 함') || l.startsWith('모름'));
  const cls = !rows.length ? '보이는 글자 없음' : free && !nonFree && !unknown ? '모두 자유(표준 14 포함 가능)' : free ? '일부만 자유' : nonFree && !unknown ? '하나도 자유 아님' : '자유 없음, 모름 포함';
  return { file: d.file, family: d.family, group: group(d.family), cls, formText: !!d.conditions.formText, licences: [...lic], families: [...new Set(rows.map((r) => r.family))] };
});
const docClass = classify();
const classByGroup = {};
for (const c of docClass) inc((classByGroup[c.group] ??= {}), c.cls);
const classAll = docClass.reduce((m, c) => inc(m, c.cls), {});
const allFree = (cl) => cl.filter((c) => c.cls.startsWith('모두 자유'));
const SCENARIOS = [
  ['기본', {}],
  ['함초롬이 자유라면', { '함초롬(HCR, 한컴)': '자유' }],
  ['함초롬·Aspekta 가 자유라면', { '함초롬(HCR, 한컴)': '자유', 'Aspekta-650': '자유' }],
  ['나눔바른고딕이 자유가 아니라면', { '나눔바른고딕(Naver)': '자유 아님' }],
  ["'지식' 근거의 자유를 모두 모름으로", Object.fromEntries(famOut.filter((f) => f.licence === '자유' && f.evidence === '지식(미확인)').map((f) => [f.family, '확인 안 함']))],
];
const sensitivity = SCENARIOS.map(([name, ov]) => { const cl = classify(ov); const af = allFree(cl); return { name, allFree: af.length, hancom: af.filter((c) => c.group === '한컴').length, word: af.filter((c) => c.group === 'Word').length, indesign: af.filter((c) => c.group === 'InDesign').length, files: af.map((c) => c.file) }; });
const allFreeFormOverlap = allFree(docClass).filter((c) => c.formText).map((c) => c.file);
const nameTableByProducer = {};
for (const r of fontRows.filter((x) => x.nameTable)) { const e = (nameTableByProducer[r.producerFamily] ??= { read: 0, absent: 0, licence: 0, copyright: 0 }); if (r.nameTable.absent) { e.absent++; inc((e.why ??= {}), r.nameTable.why); } else e.read++; if (r.nameTable.license) e.licence++; if (r.nameTable.copyright) e.copyright++; }

// ---- F: (사) 두 정의 ----
const scanOrig = docs.filter((d) => d.conditions.scan && d.conditions.scan !== '스캔+그림 밑 글자').map((d) => `${d.file}(${d.conditions.scan})`);
const scanWide = docs.filter((d) => d.conditions.scan).map((d) => `${d.file}(${d.conditions.scan})`);

const out = { multiPrefix, sharedType3Programs: Object.fromEntries(Object.entries(sharedPairs).map(([k, hs]) => [k, hs.length])), byProducer, t3traits, subsetByFamily, embeddedNonType3: embNon3.length, subsetNonType3: embNon3.filter((r) => r.subset).length, supportedForm, famTable: famOut, evidenceTally, sensitivity, allFreeFormOverlap, nameTableByProducer, docClass, classByGroup, classAll, scan: { original: scanOrig, widened: scanWide }, fontRows };
writeFileSync(join(dir, 'results.json'), JSON.stringify(out, null, 2));
const { fontRows: _omit, docClass: _dc, famTable: _ft, ...brief } = out;
console.log(JSON.stringify(brief, null, 1));
console.log('\n글꼴 집안(보이는 글자에 쓰인 것):');
for (const f of famOut) console.log(`${f.docs}\t${f.licence}\t${f.evidence}\t${f.family}\t${JSON.stringify(f.producers)}\t${f.names.join(', ')}${f.nameTableLicence.length ? `\t[name 표: ${f.nameTableLicence.join(' / ')}]` : ''}`);
console.log('\n문서별:');
for (const c of docClass) console.log(`${c.group}\t${c.cls}\t${c.file}\t${c.families.join(', ')}`);
