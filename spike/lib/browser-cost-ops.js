// 1A-2 Task 8 — 브라우저(Web Worker)와 Node 가 "같은 코드"로 재도록 둔 측정 동작들.
// 일반 스크립트(classic script)다: 워커는 importScripts 로, Node 는 vm.runInThisContext 로 불러온다(ESM 이 아님).
// 라이브러리도 두 쪽이 같은 배포 파일을 같은 방식으로 불러온다:
//   @cantoo/pdf-lib dist/pdf-lib.js(UMD → 전역 PDFLib), @cantoo/fontkit dist/fontkit.umd.js(UMD → 전역 fontkit).
// 쓰는 API(설치본으로 확인): PDFDocument.load(bytes, { parseSpeed }), ParseSpeeds.Fastest, registerFontkit, embedFont(bytes, { subset }),
//   PDFPage.drawText(text, { x, y, size, font, lineHeight }), getHeight, flush(), save({ objectsPerTick }), PDFDocument.create,
//   copyPages(src, [i]), addPage — cjs/api/PDFDocument.d.ts·PDFPageOptions.d.ts·PDFDocumentOptions.d.ts(2.11.1).
//   fontkit.create(bytes), font.numGlyphs, getGlyph(id).path.commands — dist/index.d.ts·fontkit.umd.js(2.0.12).
// 시간은 performance.now()(ms). 메모리는 부르는 쪽이 잰다.
(function (root) {
  'use strict';
  const now = () => performance.now();

  // 넣을 글자: 한글 음절 U+AC00 + 11k (k = 0..n-1). 세 폰트 모두에 있음을 측정 전에 확인했다(exp28 준비 단계가 다시 확인).
  // 25자마다 줄을 바꿔 쪽 안에 둔다.
  function hangulText(n) {
    let s = '';
    for (let k = 0; k < n; k++) {
      if (k && k % 25 === 0) s += '\n';
      s += String.fromCharCode(0xac00 + k * 11);
    }
    return s;
  }

  // (a) 폰트 열기.
  function fontOpen(fontkit, fontBytes) {
    const t0 = now();
    const f = fontkit.create(fontBytes);
    const t1 = now();
    return { ms: { open: t1 - t0 }, info: { ps: f.postscriptName, numGlyphs: f.numGlyphs } };
  }

  // 모든 글리프 경로 꺼내기(font-match.mjs faceBoxes 의 fontkit 부분과 같은 호출: getGlyph(id).path.commands).
  // faceBoxes 자체는 브라우저에서 불러올 수 없어(보고서 참고) 같은 라이브러리 일만 두 쪽에서 잰다.
  function allGlyphPaths(fontkit, fontBytes) {
    const f = fontkit.create(fontBytes);
    const t0 = now();
    let cmds = 0;
    for (let id = 1; id < f.numGlyphs; id++) cmds += f.getGlyph(id).path.commands.length;
    const t1 = now();
    return { ms: { paths: t1 - t0 }, info: { numGlyphs: f.numGlyphs, cmds } };
  }

  // 편집 한 번의 흐름: 열기 → 폰트 부분 내장 → 글자 조각 그리기 → flush(새 폰트 객체를 문서에 씀)
  //   → [extract: 고친 쪽만 담은 작은 PDF 만들기(스펙 3.4)] → 전체 저장.
  // chars = 0 이면 편집 없이 열기·저장만. fast = 참이면 pdf-lib 의 틱 나누기를 끈다(parseSpeed Fastest, objectsPerTick Infinity).
  // 기본값(fast 거짓)은 설치본 기본: load parseSpeed = ParseSpeeds.Slow(100), save objectsPerTick = 50 이고 틱마다 setTimeout(0)
  // (dist/pdf-lib.js 의 PDFDocument.load·save·waitForTick 에서 확인).
  async function editCycle(PDFLib, fontkit, { docBytes, fontBytes, chars, pageIndex, extract, fast }) {
    const t0 = now();
    const doc = await PDFLib.PDFDocument.load(docBytes, fast ? { parseSpeed: PDFLib.ParseSpeeds.Fastest } : {});
    const t1 = now();
    let t2 = t1, t3 = t1, t4 = t1;
    if (chars > 0) {
      doc.registerFontkit(fontkit);
      const font = await doc.embedFont(fontBytes, { subset: true });
      t2 = now();
      const page = doc.getPage(pageIndex);
      page.drawText(hangulText(chars), { x: 40, y: page.getHeight() - 60, size: 10, lineHeight: 12, font });
      t3 = now();
      await doc.flush();
      t4 = now();
    }
    let pageBytes = null;
    let t5 = t4;
    const saveOpts = fast ? { objectsPerTick: Infinity } : {};
    if (extract) {
      const one = await PDFLib.PDFDocument.create();
      const [p] = await one.copyPages(doc, [pageIndex]);
      one.addPage(p);
      pageBytes = await one.save(saveOpts);
      t5 = now();
    }
    const saved = await doc.save(saveOpts);
    const t6 = now();
    return {
      ms: { load: t1 - t0, embed: t2 - t1, draw: t3 - t2, flush: t4 - t3, extract: t5 - t4, save: t6 - t5, total: t6 - t0 },
      saved, pageBytes,
      info: { pages: doc.getPageCount(), inBytes: docBytes.length, savedBytes: saved.length, pageBytes: pageBytes ? pageBytes.length : null },
    };
  }

  // (수정 1차) 실제 문서: 열기 → 가운데 쪽만 담은 쪽 PDF 만들기(스펙 3.4) → 전체 저장. 글자는 넣지 않는다.
  // ignoreEncryption: 표본 중 암호(소유자 암호만) 문서도 읽기만 하려고(LoadOptions.ignoreEncryption, d.ts 확인).
  async function realCycle(PDFLib, { docBytes, fast }) {
    const t0 = now();
    const doc = await PDFLib.PDFDocument.load(docBytes, { ignoreEncryption: true, ...(fast ? { parseSpeed: PDFLib.ParseSpeeds.Fastest } : {}) });
    const t1 = now();
    const saveOpts = fast ? { objectsPerTick: Infinity } : {};
    const pageIndex = Math.floor(doc.getPageCount() / 2);
    const one = await PDFLib.PDFDocument.create();
    const [p] = await one.copyPages(doc, [pageIndex]);
    one.addPage(p);
    const pageBytes = await one.save(saveOpts);
    const t2 = now();
    const saved = await doc.save(saveOpts);
    const t3 = now();
    return { ms: { load: t1 - t0, extract: t2 - t1, save: t3 - t2, total: t3 - t0 }, saved, pageBytes, doc, info: { pages: doc.getPageCount(), pageIndex, inBytes: docBytes.length, savedBytes: saved.length, pageBytes: pageBytes.length } };
  }

  root.BrowserCostOps = { hangulText, fontOpen, allGlyphPaths, editCycle, realCycle };
})(typeof self !== 'undefined' ? self : globalThis);
