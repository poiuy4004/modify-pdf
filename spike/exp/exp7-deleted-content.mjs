// 항목 5: 지운 글자가 저장된 파일에 남는지 확인한다(여섯 가족 전부).
// 검색 대상은 유니코드 글자가 아니라 "내용 스트림에 적힌 글자 코드 바이트"다(유니코드 표현은 보조 확인으로 따로 찾는다).
// 검색 함수는 spike/lib/residue-search.mjs 에 있고 단위 테스트와 같은 함수를 쓴다.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PDFRawStream, PDFStream, PDFName, PDFArray, PDFRef } from '@cantoo/pdf-lib';
import { FIXTURES, FIXTURE_DIR, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf, decodeStream } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { findSpan, codesToBytes, lineBand, diffOutsideBand, diffInsideBand } from '../lib/edit.mjs';
import { renderPage, readPpm } from '../lib/render.mjs';
import { makePattern, searchFile, analyzeData, runPositiveControls } from '../lib/residue-search.mjs';

const DPI = 150;
const CHECKS = 16; // 명시 삭제 경우의 판정 항목 수(대조군 단언 포함). 모두 실행되지 않으면 PASS 로 두지 않는다.
const dir = join(OUT_DIR, 'exp7');
mkdirSync(dir, { recursive: true });
const results = [];

// 쪽 글자 전체에서 한 번만 나오는 낱말을 쓴다(다른 곳의 우연한 일치를 막기 위해). 확인은 아래에서 한다.
const wordFor = (id) => (id.startsWith('en-') ? 'parties' : '성실히');
const pdftotext = (p) => execFileSync('pdftotext', [p, '-'], { encoding: 'utf8' });
const pdftotextRaw = (p) => execFileSync('pdftotext', ['-raw', p, '-'], { encoding: 'utf8' }); // 내용 스트림 순서대로(읽기 순서 재배열 없음)
const compact = (t) => t.replace(/\s+/g, '').replace(/\u0001/g, '');
const objectCount = (doc) => [...doc.context.enumerateIndirectObjects()].length;
const count = (t, w) => t.split(w).length - 1;

console.log('검색 대상: 지운 글자의 "코드 바이트"(내용 스트림에 적힌 글자 코드, 유니코드 아님).');
console.log('표기: 원바이트 / 괄호 문자열(( ) \\ \\n \\r 이스케이프) / 8진 이스케이프 / 16진 소문자 / 16진 대문자. 직렬화기는 새 문자열을 16진 소문자로 쓴다.');
console.log('보조: 낱말의 유니코드 표현(UTF-8, UTF-16BE, UTF-16BE 16진)을 푼 스트림과 스트림 밖에서 찾는다.');
console.log('저장은 rewrite:true(파일 전체를 다시 씀). 증분 저장된 옛 판은 다루지 않는다.\n');

// ===== 양성 대조(실험 시작 때 한 번): 하나라도 못 찾으면 전체 ERROR =====
const controls = runPositiveControls();
console.log('===== 양성 대조 =====');
const byWhere = {};
for (const r of controls) { const k = `${r.where}`; (byWhere[k] ??= []).push(r); }
for (const [where, rows] of Object.entries(byWhere)) {
  console.log(`  ${where}: ${rows.filter((r) => r.ok).length}/${rows.length} 찾음 (표기 ${[...new Set(rows.map((r) => r.form))].join(',')} x 패턴 ${[...new Set(rows.map((r) => r.pattern))].join(',')})`);
}
const badControls = controls.filter((r) => !r.ok);
if (badControls.length) {
  for (const r of badControls) console.log(`  못 찾음: ${r.variant}/${r.form}/${r.pattern} ${r.where} 적중 ${r.hits}`);
  console.log('ERROR 양성 대조 실패: 검색 함수가 일부 갈래에서 찾지 못하므로 전체 실험을 신뢰할 수 없다.');
  process.exit(1);
}
console.log('  양성 대조 전부 통과\n');

for (const f of FIXTURES) {
  const find = wordFor(f.id);
  const src = join(FIXTURE_DIR, `${f.id}.pdf`);
  const r = { id: f.id, word: find, status: 'PASS', checks: 0, notes: [], cases: {} };
  const fail = (msg) => { r.status = 'FAIL'; r.notes.push(msg); };
  try {
    // --- 준비: 원본에서 낱말의 글자 조각과 코드 바이트를 정한다
    const base = await loadPdf(src);
    const bpage = base.getPage(0);
    const bfonts = pageFonts(bpage);
    const bcontent = readPageContent(bpage);
    const bruns = extractRuns(parseContent(bcontent).ops, bfonts);
    const joined = bruns.map((x) => x.glyphTexts.join('')).join('');
    const occurrences = joined.split(find).length - 1;
    if (occurrences !== 1) throw new Error(`"${find}"이 쪽 글자에서 ${occurrences}번 나옴(정확히 1번이어야 함)`);
    r.objectsBefore = objectCount(base);
    const origPdftotext = compact(pdftotext(src));
    const origRaw = compact(pdftotextRaw(src));
    if (!origPdftotext.includes(find)) throw new Error('원본 pdftotext 에 낱말이 없음');
    const origRender = readPpm(renderPage(src, 1, join(dir, `${f.id}.orig`), { dpi: DPI }));

    for (const deleteOld of [true, false]) {
      const label = deleteOld ? 'explicit' : 'implicit';
      const out = join(dir, `${f.id}.deleted-${label}.pdf`);
      const doc = await loadPdf(src);
      const page = doc.getPage(0);
      const fonts = pageFonts(page);
      const parsed = parseContent(readPageContent(page));
      const runs = extractRuns(parsed.ops, fonts);
      const span = findSpan(runs, find);
      if (!span) throw new Error(`"${find}"을 찾지 못함`);
      // 낱말이 걸친 모든 조각의 글자 명령을 지운다. 검색 대상은 낱말에 속한 글자 코드를 순서대로 이은 바이트열 하나다.
      const runIdxs = [...new Set(span.map((s) => s.runIndex))];
      const parts = runIdxs.map((ri) => {
        const gl = span.filter((s) => s.runIndex === ri).map((s) => s.glyphIndex);
        const lo = Math.min(...gl), hi = Math.max(...gl);
        return Buffer.from(codesToBytes(runs[ri].codes.slice(lo, hi + 1), fonts.get(runs[ri].font).twoByte));
      });
      const pat = makePattern(Buffer.concat(parts));
      const deletedRunText = runIdxs.map((ri) => compact(runs[ri].glyphTexts.join('')));
      for (const ri of runIdxs) parsed.ops[runs[ri].opIndex].removed = true;
      // 옛 내용 스트림의 참조(Contents 가 참조 하나이거나, 배열이거나, 배열을 가리키는 참조)
      const oldRefs = [];
      const rawContents = page.node.get(PDFName.of('Contents'));
      const collect = (arr) => { for (let k = 0; k < arr.size(); k++) if (arr.get(k) instanceof PDFRef) oldRefs.push(arr.get(k)); };
      if (rawContents instanceof PDFRef) {
        oldRefs.push(rawContents);
        const t = doc.context.lookup(rawContents);
        if (t instanceof PDFArray) collect(t);
      } else if (rawContents instanceof PDFArray) collect(rawContents);
      writePageContent(page, serializeContent(parsed), { deleteOld });
      await savePdf(doc, out);

      // 원본 파일 전체에서 같은 검색(기준값). 비내용 스트림의 우연한 일치와 유니코드 사본의 원래 개수를 알기 위해.
      const orig = searchFile(readFileSync(src), pat, find);
      const rep = searchFile(readFileSync(out), pat, find);
      const saved = await loadPdf(out);
      // pdf-lib 로 다시 읽은 모든 스트림에서 내용 스트림 검색
      const lib = { logical: 0, raw: 0, contentStreams: 0 };
      for (const [, obj] of saved.context.enumerateIndirectObjects()) {
        if (!(obj instanceof PDFRawStream)) continue;
        let data;
        try { data = Buffer.from(decodeStream(obj)); } catch { continue; } // 풀 수 없는 스트림은 rep.undecodable 로 따로 본다
        const a = analyzeData(data, pat);
        if (a.content) { lib.contentStreams++; lib.logical += a.logical; lib.raw += a.raw; }
      }
      const oldAlive = oldRefs.map((ref) => saved.context.lookup(ref) instanceof PDFStream);
      const sees = compact(pdftotext(out)).includes(find) || compact(pdftotextRaw(out)).includes(find);
      const c = {
        label, deleteOld, pattern: pat.hex, original: orig, saved: rep, savedPdfLib: lib,
        objectsAfter: objectCount(saved), oldContentObjectStillInFile: oldAlive, oldRefs: oldRefs.map(String),
        pdftotextSeesSecret: sees,
        objectStreamsInFile: rep.kinds.ObjStm ?? 0, xrefStreamInFile: (rep.kinds.XRef ?? 0) > 0,
      };
      r.cases[label] = c;

      if (!deleteOld) {
        // 대조군 단언: 지우지 않은 파일에서는 검색이 살아남은 사본을 찾아야 하고 옛 객체가 살아 있어야 한다.
        if (!(rep.content.logical >= 1)) throw new Error('대조군 실패: 지우지 않은 파일을 직접 훑는 검색이 살아남은 사본을 못 봄');
        r.checks++;
        if (!(lib.logical >= 1)) throw new Error('대조군 실패: 지우지 않은 파일을 pdf-lib 로 다시 읽는 검색이 살아남은 사본을 못 봄');
        r.checks++;
        if (oldAlive.length === 0 || !oldAlive.every(Boolean)) throw new Error('대조군 실패: 지우지 않았는데 옛 내용 스트림 객체가 없음');
        r.checks++;
        continue;
      }

      // ===== 명시 삭제 판정 =====
      if (!(orig.content.logical >= 1)) throw new Error('원본 내용 스트림에서 검색이 비밀을 찾지 못함: 검색기가 비밀을 못 봄');
      r.checks++; // 1 원본에서 찾음
      if (rep.undecodable.length) fail(`풀지 못한 스트림이 있어 판정 불가: ${JSON.stringify(rep.undecodable)}`);
      r.checks++; // 2
      if (rep.btUnparsed.length) fail(`BT 를 담았으나 내용 스트림으로 해석되지 않은 스트림 ${rep.btUnparsed.length}개: ${JSON.stringify(rep.btUnparsed)}`);
      r.checks++; // 3
      if (rep.content.logical + rep.content.raw !== 0) fail(`내용 스트림(${rep.content.objNums})에 남음: 논리 ${rep.content.logical} 표기 ${rep.content.raw}`);
      r.checks++; // 4
      // 5 비내용 스트림(폰트 프로그램 제외): 종류별 일치 수가 원본보다 많으면 FAIL, 같거나 적으면 참고
      const more = Object.entries(rep.nonContent.byKind).filter(([k, n]) => n > (orig.nonContent.byKind[k] ?? 0));
      if (more.length) fail(`비내용 스트림 일치가 원본보다 늘었음: ${JSON.stringify(more)} (원본 ${JSON.stringify(orig.nonContent.byKind)})`);
      r.checks++;
      if (lib.logical + lib.raw !== 0) fail(`pdf-lib 로 다시 읽은 내용 스트림에 남음 논리 ${lib.logical} 표기 ${lib.raw}`);
      r.checks++; // 6
      if (rep.outside !== 0) fail(`스트림 밖 바이트에 남음 ${rep.outside}`);
      r.checks++; // 7
      if (rep.unicodeTotal !== 0) fail(`낱말의 유니코드 표현이 저장본에 남음: ${JSON.stringify(rep.unicode)}`);
      r.checks++; // 8
      if (sees) fail('pdftotext 가 지운 글자를 봄');
      r.checks++; // 9
      if (oldAlive.length === 0 || oldAlive.some(Boolean)) fail('옛 내용 스트림 객체가 저장본에 남았거나 확인 못함');
      r.checks++; // 10
      // 11·12 지움이 보이는가: 줄 안은 달라지고 줄 밖은 같다
      const band = lineBand(runs[runIdxs[0]], page.getSize().height, DPI);
      const after = readPpm(renderPage(out, 1, join(dir, `${f.id}.out`), { dpi: DPI }));
      const inside = diffInsideBand(origRender, after, band);
      r.insideDiffPixels = inside.diff;
      if (!(inside.diff > 0)) fail('줄 안 화소가 원본과 같음: 지움이 그림에 나타나지 않음');
      r.checks++;
      const outsideDiff = diffOutsideBand(origRender, after, band);
      if (outsideDiff !== 0) fail(`줄 밖에서 화소 ${outsideDiff}개 다름`);
      r.checks++;
      // 13 낱말 횟수가 1 줄고, 나머지 글자열은 지운 조각의 글자만 빠진 채 그대로다.
      //    기본 모드 pdftotext 는 읽기 순서를 재배열할 수 있어(ko-chrome-nanumgothic 에서 확인) 내용 스트림 순서를 유지하는 -raw 로 비교한다.
      const after2 = compact(pdftotextRaw(out));
      let expected = origRaw;
      for (const t of deletedRunText) expected = expected.replace(t, '');
      const wordDrop = count(origRaw, find) - count(after2, find);
      if (wordDrop !== 1) fail(`낱말 횟수 ${count(origRaw, find)} -> ${count(after2, find)} (1 줄지 않음)`);
      else if (after2 !== expected) fail(`나머지 글자열이 달라짐: 기대 "${expected.slice(0, 40)}" 실제 "${after2.slice(0, 40)}"`);
      r.checks++;
      // 참고: 기본 모드 결과(재배열 여부)
      r.defaultModeSameAsRaw = compact(pdftotext(out)) === expected;
      r.expectedRemainder = after2 === expected;
    }
  } catch (e) {
    r.status = 'ERROR';
    r.notes.push(String(e.message ?? e));
  }
  if (r.status === 'PASS' && r.checks !== CHECKS) { r.status = 'ERROR'; r.notes.push(`판정 ${r.checks}/${CHECKS}개만 실행됨`); }
  results.push(r);
  const ex = r.cases.explicit, im = r.cases.implicit;
  if (r.defaultModeSameAsRaw === false) r.notes.push('(참고) pdftotext 기본 모드는 읽기 순서를 재배열해 나머지 글자열이 -raw 와 다르게 나옴');
  console.log(`${r.status} ${r.id} 낱말 "${r.word}" 판정 ${r.checks}/${CHECKS}`, r.notes.join(' / '));
  if (ex) console.log(`  검색 바이트(16진): ${ex.pattern}`);
  for (const c of [ex, im]) {
    if (!c) continue;
    const s = c.saved;
    console.log(`  [${c.label}] 원본 파일: 내용 스트림 논리 ${c.original.content.logical}/표기 ${c.original.content.raw}, 비내용(폰트 제외) ${JSON.stringify(c.original.nonContent.byKind)}, 유니코드 사본 ${c.original.unicodeTotal}건${c.original.unicodeTotal === 0 ? '(이 fixture 에는 해당 사본이 원래 없음)' : ''}`);
    console.log(`    저장본 직접 푼 스트림: 내용 ${JSON.stringify(s.content.objNums)} 논리 ${s.content.logical} 표기 ${s.content.raw} / 비내용 종류별 일치 ${JSON.stringify(s.nonContent.byKind)} / 스트림 밖 ${s.outside} / 유니코드 ${s.unicodeTotal}`);
    console.log(`    제외(폰트 프로그램): ${s.nonContent.fontPrograms.map((x) => `obj ${x.objNum} 일치 ${x.rawHits}`).join(', ') || '없음'}`);
    console.log(`    비내용 일치 위치: ${s.nonContent.matches.map((x) => `obj ${x.objNum}(${x.kind})`).join(', ') || '없음'} | 풀지 못한 스트림 ${s.undecodable.length} | BT 해석 실패 ${s.btUnparsed.length}`);
    console.log(`    pdf-lib 재읽기: 내용 스트림 ${c.savedPdfLib.contentStreams}개 논리 ${c.savedPdfLib.logical} 표기 ${c.savedPdfLib.raw} | pdftotext 보임 ${c.pdftotextSeesSecret}`);
    console.log(`    객체 수 ${r.objectsBefore} -> ${c.objectsAfter}, 옛 내용 스트림 객체 남음 ${JSON.stringify(c.oldContentObjectStillInFile)} (${c.oldRefs.join(',')}), 파일 스트림 ${JSON.stringify(s.kinds)}, 객체 스트림 ${c.objectStreamsInFile}개 풀어 검색, xref 스트림 ${c.xrefStreamInFile}`);
  }
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, (k, v) => (typeof v === 'bigint' ? String(v) : v), 2));
console.log('\n요약:', results.map((x) => `${x.id}=${x.status}`).join(' '));
if (results.some((x) => x.status !== 'PASS')) process.exitCode = 1;
