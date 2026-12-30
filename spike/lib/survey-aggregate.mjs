// 문서 조사 결과(surveyDocument)를 조건별로 나누고 만든 프로그램별로 묶는다.
// 조건의 정의는 결과를 보기 전에 여기 고정한다(Task 4 Step 4).

// 만든 프로그램 계열: Producer(p)·Creator(c) 문자열로 정한다. 위에서부터 처음 맞는 규칙을 쓴다.
// 순서: 스캔 변환(Creator) → 분명한 Producer → Creator → 일반 PDF 라이브러리 Producer.
const FAMILY_RULES = [
  ['c', /Image Conversion|ezPDFImage|ImageToPDF/i, '스캔 이미지 변환'],
  ['p', /Image Conversion/i, '스캔 이미지 변환'],
  ['p', /Hancom PDF|Haansoft PDF/i, '한컴(한글)'],
  ['p', /Quartz PDFContext/i, 'macOS Quartz'],
  ['p', /LibreOffice|OpenOffice/i, 'LibreOffice'],
  ['p', /Microsoft® Word|Microsoft Word/i, 'MS Word(직접 저장)'],
  ['p', /Skia|Chrome|Chromium/i, 'Chrome/Skia·Google'],
  ['p', /PDFWriter/i, 'Acrobat PDFWriter(옛 인쇄 드라이버)'],
  ['p', /pdfTeX|XeTeX|LuaTeX/i, 'TeX'],
  ['p', /cairo/i, 'cairo(자동 생성)'],
  ['p', /Aspose|iText|ezPDF|Unidocs|Designer|LiveCycle/i, '서버·보고서 생성기·폼 도구'],
  ['c', /InDesign/i, 'Adobe InDesign'],
  ['c', /PDFMaker/i, 'Acrobat PDFMaker(Word)'],
  ['c', /PScript5/i, '인쇄 드라이버(PScript5/Distiller)'],
  ['c', /^Hwp |Hangul/i, '한컴(한글)'],
  // (수정 1차) Producer 없이 Creator 'Google' 만 있는 문서는 Skia 라는 근거가 없으므로 따로 둔다.
  ['c', /^Google$/i, '미상(Creator Google)'],
  ['c', /Microsoft® Word|Microsoft Word/i, 'MS Word(직접 저장)'],
  ['p', /Distiller/i, '인쇄 드라이버(PScript5/Distiller)'],
];

export function producerFamily(producer, creator) {
  const v = { p: producer ?? '', c: creator ?? '' };
  for (const [field, re, name] of FAMILY_RULES) if (re.test(v[field])) return name;
  return v.p || v.c ? `기타(${(v.p || v.c).slice(0, 30)})` : '정보 없음';
}

// "1A 엔진이 그대로 다룰 수 있는" 폰트: 폰트 프로그램 내장 + ToUnicode 스트림 + (Type0 이면 Identity-H, 아니면 단순 폰트 Type1/MMType1/TrueType).
// Type 3 은 (가)에 넣지 않는다(폰트 프로그램이 없고 (나)에서 따로 센다). 해석: 브리프의 "단순 폰트"에 Type 1 을 포함(엄격판은 Type 1 제외).
// 보조 변형(1차 실행 뒤 추가, 서술용): relaxSimple 이면 단순 폰트가 ToUnicode 없이 표준 인코딩 이름(WinAnsi/MacRoman/Standard)만 가져도 허용.
const STANDARD_ENCODINGS = new Set(['WinAnsiEncoding', 'MacRomanEncoding', 'StandardEncoding']);
export function fontSupported(f, { allowType1 = true, relaxSimple = false } = {}) {
  if (!f || f.error) return false;
  if (!f.embedded || f.subtype === 'Type3') return false;
  const simpleStd = f.subtype !== 'Type0' && STANDARD_ENCODINGS.has(f.encoding);
  if (f.toUnicode !== 'stream' && !(relaxSimple && simpleStd)) return false;
  if (f.subtype === 'Type0') return f.encodingKind === 'Identity-H';
  if (f.subtype === 'TrueType') return true;
  if (f.subtype === 'Type1' || f.subtype === 'MMType1') return allowType1;
  return false;
}

export function docConditions(s) {
  const fontsOf = (keys) => keys.map((k) => s.fonts[k]);
  const declared = new Set(s.pages.flatMap((p) => [...p.declaredFontsPage, ...p.declaredFontsForm]));
  const declaredFonts = fontsOf([...declared]);
  // 글자가 있는 쪽 = 보이게 쓴 글자 명령이 있고, 그 글자가 뒤에 그린 쪽 전체 그림에 덮이지 않은 쪽(덮임 판단은 1차 실행 뒤 추가).
  const textPages = s.pages.filter((p) => p.visibleShows > 0 && !p.textCoveredByImage);
  const coveredAny = s.pages.some((p) => p.textCoveredByImage);
  const used = fontsOf([...new Set(textPages.flatMap((p) => p.fontsUsedVisible))]);
  const anyShow = s.pages.some((p) => p.showOpsPage + p.showOpsForm > 0);
  const imagesAny = s.pages.some((p) => p.imagesDrawn + p.inlineImages > 0);
  const noFontShows = textPages.some((p) => p.showOpsNoFont > 0);
  return {
    hasText: textPages.length > 0,
    // (가) 글자가 있는 쪽에서 보이게 쓰인 폰트가 모두 지원 형식. 폰트를 찾지 못한 글자 명령이 있으면 지원 아님.
    supported: textPages.length > 0 && !noFontShows && used.length > 0 && used.every((f) => fontSupported(f)),
    supportedRelaxed: textPages.length > 0 && !noFontShows && used.length > 0 && used.every((f) => fontSupported(f, { relaxSimple: true })),
    supportedStrict: textPages.length > 0 && !noFontShows && used.length > 0 && used.every((f) => fontSupported(f, { allowType1: false })),
    type3: declaredFonts.some((f) => f?.subtype === 'Type3'),
    type1: declaredFonts.some((f) => f?.subtype === 'Type1' || f?.subtype === 'MMType1'),
    cmapNotIdentity: declaredFonts.some((f) => f?.subtype === 'Type0' && (f.encodingKind === 'predefined' || f.encodingKind === 'embedded')),
    nonEmbedded: declaredFonts.some((f) => f && !f.error && !f.embedded),
    formText: s.pages.some((p) => p.showOpsForm > 0),
    // (사) 스캔: 본 쪽 전체에 보이는 글자가 없고 그림이 있다. 글자 명령이 아예 없으면 "글자 없음", 있는데 모두 보이지 않으면 "보이지 않는 글자만".
    // 글자가 그림에 덮인 경우는 "스캔+그림 밑 글자"(1차 실행 뒤 추가: govinfo 관보처럼 OCR 글자를 Tr 3 이 아니라 그림으로 덮는 방식).
    scan: textPages.length > 0 ? null : !imagesAny ? (anyShow ? '보이지 않는 글자만(그림 없음)' : '글자·그림 없음') : coveredAny ? '스캔+그림 밑 글자' : anyShow ? '스캔+보이지 않는 글자' : '스캔(글자 없음)',
    coveredPages: s.pages.filter((p) => p.textCoveredByImage).length,
    kerningTJ: s.pages.some((p) => p.tjKerned > 0),
    vertical: declaredFonts.some((f) => f?.vertical),
    usedUnsupported: used.filter((f) => !fontSupported(f)).map((f) => `${f?.subtype}/${f?.encodingKind ?? ''}/${f?.embedded ? '내장' : '비내장'}/${f?.toUnicode ? 'TU' : '무TU'}`),
  };
}

// 폰트 사전 단위 집계(문서 여러 개를 합친다).
export function fontTally(surveys) {
  const t = { total: 0, bySubtype: {}, type0Descendant: {}, type0Encoding: {}, fontFile: {}, fontFile3Subtype: {}, embedded: 0, subset: 0, nonEmbedded: 0, nonEmbeddedStd14: 0, toUnicode: 0, simpleEncoding: {}, simpleDifferences: 0, errors: 0 };
  const inc = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
  for (const s of surveys) {
    for (const f of Object.values(s.fonts)) {
      t.total++;
      if (f.error) { t.errors++; continue; }
      inc(t.bySubtype, f.subtype ?? '(없음)');
      if (f.subtype === 'Type0') { inc(t.type0Descendant, f.descendantSubtype ?? '(없음)'); inc(t.type0Encoding, f.encodingKind === 'predefined' || f.encodingKind === 'embedded' ? `${f.encodingKind}:${f.encoding}` : f.encodingKind); }
      else { inc(t.simpleEncoding, f.encodingKind === 'name' ? f.encoding : f.encodingKind === 'dict' ? `dict(${f.encoding ?? '기본'})` : 'none'); if (f.differences) t.simpleDifferences++; }
      inc(t.fontFile, f.fontFile ?? (f.subtype === 'Type3' ? 'Type3(CharProcs)' : '없음'));
      if (f.fontFile3Subtype) inc(t.fontFile3Subtype, f.fontFile3Subtype);
      if (f.embedded) t.embedded++; else { t.nonEmbedded++; if (f.standard14) t.nonEmbeddedStd14++; }
      if (f.subset) t.subset++;
      if (f.toUnicode) t.toUnicode++;
    }
  }
  return t;
}
