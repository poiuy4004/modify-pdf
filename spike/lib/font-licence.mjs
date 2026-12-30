// 글꼴 이름 → 글꼴 집안과 배포 조건(1A-2 Task 4 수정 1차 C). 판정이 아니라 표를 만들기 위한 분류다.
// 배포 조건은 확실히 아는 것만 적는다. 갈래:
//   '자유'      — 자유 라이선스(OFL·Apache·GPL·Ubuntu Font Licence·Bitstream Vera 등)로 누구나 받아 다시 배포할 수 있다.
//   '자유 아님' — 운영체제·오피스·회사 전용으로 묶이거나 파는 글꼴(MS·Apple·Adobe·Monotype/Linotype·ITC·Bitstream·삼성·산돌·
//                 윤디자인·한양정보통신(HY)·휴먼컴퓨터·한컴(Haansoft) 등). 편집기가 묶어 배포할 수 없다.
//   '표준 14'   — PDF 표준 14 글꼴 이름(뷰어가 대체 글꼴을 쓴다).
//   '확인 안 함' — 위 어느 쪽인지 확실히 알지 못한다(자체 약관의 무료 글꼴 포함 — KoPub·아리따·함초롬 등). 추측으로 채우지 않는다.
// 근거: '지식' = 배포처·제작사를 알고 있는 것(이 작업에서 웹으로 다시 확인하지 않음), 'fonts-ext' = Task 3 에서 배포처 라이선스 파일을
// 읽어 OFL 로 확인한 집안(spike/fixtures/fonts-ext.json licenceCheck). 문서에 내장된 name 표의 라이선스 문구는 exp13b-font-sources 가 따로 싣는다.
const R = (re, family, licence, basis = '지식') => ({ re, family, licence, basis });
export const FAMILY_RULES = [
  // 자유
  // (수정 2차) fonts-ext 근거는 NanumGothic·NanumMyeongjo 파일에만 해당하므로 나눔 집안을 나눠 근거를 따로 둔다.
  R(/^(NanumGothic|NanumMyeongjo|나눔고딕|나눔명조)/i, '나눔고딕·나눔명조(Naver)', '자유', 'fonts-ext'),
  R(/^(NanumBarunGothic|나눔바른고딕)/i, '나눔바른고딕(Naver)', '자유'),
  R(/^(NanumSquare|나눔스퀘어)/i, '나눔스퀘어(Naver)', '자유'),
  R(/^Nanum/i, '나눔 그 밖(Naver)', '자유'),
  R(/^NotoSansCJK|^NotoSerifCJK|^NotoSansKR|^NotoSerifKR/i, 'Noto CJK(본고딕·본명조)', '자유', 'fonts-ext'),
  R(/^SourceHanSans|^SourceHanSerif/i, 'Source Han(본고딕·본명조)', '자유', 'fonts-ext'),
  R(/^NotoSans|^NotoSerif/i, 'Noto(라틴)', '자유'),
  R(/^Pretendard/i, 'Pretendard', '자유', 'fonts-ext'),
  R(/^OpenSans/i, 'Open Sans', '자유'),
  R(/^RobotoMono/i, 'Roboto Mono', '자유'),
  R(/^Poppins/i, 'Poppins', '자유'),
  R(/^Kanit/i, 'Kanit', '자유'),
  R(/^PublicSans/i, 'Public Sans', '자유'),
  R(/^LiberationSans/i, 'Liberation Sans', '자유'),
  R(/^DejaVu/i, 'DejaVu', '자유'),
  R(/^NimbusRomNo9L/i, 'Nimbus Roman No9 L(URW, GPL)', '자유'),
  R(/^UbuntuSans/i, 'Ubuntu Sans', '자유'),
  R(/^OpenSymbol/i, 'OpenSymbol(LibreOffice)', '자유'),
  R(/^(CM(R|BX|MI|MIB|SY|BSY|EX)\d+|MSBM\d+|SFTT\d+)$/i, 'TeX(Computer Modern·AMS·EC)', '자유'),
  // 표준 14
  R(/^(Times-Roman|Times-Bold|Times-Italic|Times-BoldItalic|Helvetica|Helvetica-Bold|Helvetica-Oblique|Helvetica-BoldOblique|Courier|Courier-Bold|Courier-Oblique|Courier-BoldOblique|Symbol|ZapfDingbats)$/, '표준 14', '표준 14'),
  // 자유 아님: MS
  R(/^(MalgunGothic|맑은 고딕)/i, '맑은 고딕(MS)', '자유 아님'),
  R(/^(Gulim|굴림)/i, '굴림(MS)', '자유 아님'),
  R(/^(Dotum|돋움)/i, '돋움(MS)', '자유 아님'),
  R(/^(Batang|바탕)/i, '바탕(MS)', '자유 아님'),
  R(/^(Gungsuh|궁서)/i, '궁서(MS)', '자유 아님'),
  R(/^(MS[- ]?(Mincho|Gothic|PGothic))/i, 'MS 明朝·ゴシック(MS)', '자유 아님'),
  R(/^Arial/i, 'Arial(MS/Monotype)', '자유 아님'),
  R(/^TimesNewRoman/i, 'Times New Roman(MS/Monotype)', '자유 아님'),
  R(/^(CourierNew|COURIER NEW)/i, 'Courier New(MS/Monotype)', '자유 아님'),
  R(/^Calibri/i, 'Calibri(MS)', '자유 아님'),
  R(/^Cambria/i, 'Cambria(MS)', '자유 아님'),
  R(/^Aptos/i, 'Aptos(MS)', '자유 아님'),
  R(/^Verdana/i, 'Verdana(MS)', '자유 아님'),
  R(/^Wingdings/i, 'Wingdings(MS)', '자유 아님'),
  R(/^SymbolMT$/i, 'Symbol(MS/Monotype)', '자유 아님'),
  R(/^BookAntiqua/i, 'Book Antiqua(MS/Monotype)', '자유 아님'),
  R(/^BookmanOldStyle/i, 'Bookman Old Style(MS/Monotype)', '자유 아님'),
  R(/^FranklinGothic|^ITCFranklinGothic/i, 'Franklin Gothic(ITC)', '자유 아님'),
  // 자유 아님: Apple·Adobe·Monotype/Linotype·Bitstream·회사 전용
  R(/^AppleSDGothicNeo/i, 'Apple SD 산돌고딕 Neo(Apple)', '자유 아님'),
  R(/^SFHello/i, 'SF Hello(Apple)', '자유 아님'),
  R(/^(AdobeMyungjo|Adobe ?명조)/i, 'Adobe Myungjo(Adobe)', '자유 아님'),
  R(/^HelveticaNeue/i, 'Helvetica Neue(Linotype)', '자유 아님'),
  R(/^Univers/i, 'Univers(Linotype)', '자유 아님'),
  R(/^Palatino/i, 'Palatino(Linotype)', '자유 아님'),
  R(/^AvenirLT/i, 'Avenir(Linotype)', '자유 아님'),
  R(/^DIN(Pro)?-/i, 'DIN(Linotype/FontFont)', '자유 아님'),
  R(/^NeoSans/i, 'Neo Sans(Monotype)', '자유 아님'),
  R(/^Hobo-BT/i, 'Hobo(Bitstream)', '자유 아님'),
  R(/^Samsung/i, '삼성 전용(SamsungOne·Sharp Sans)', '자유 아님'),
  // 자유 아님: 한국 글꼴 회사·한컴 오피스 동봉
  R(/^(SDGothicNeo|SDMyeongjoNeo|SDJebib|산돌|Sandoll)/i, '산돌(Sandoll)', '자유 아님'),
  R(/^(YDI|YDV|YoonV|-?(웹)?윤고딕|-?(웹)?윤명조)/i, '윤디자인(윤고딕·윤명조)', '자유 아님'),
  R(/^(H2|HY)/i, 'HY(한양정보통신)', '자유 아님'),
  R(/^휴먼/i, '휴먼(휴먼컴퓨터, 한컴 오피스 동봉)', '자유 아님'),
  R(/^(Haansoft ?(Batang|Dotum)|한컴 ?(바탕|돋움))/i, '한컴바탕·한컴돋움(한컴 오피스 동봉)', '자유 아님'),
  // 확인 안 함(이름으로 집안만 묶음)
  R(/^(HCR ?(Batang|Dotum)|함초롬)/i, '함초롬(HCR, 한컴)', '확인 안 함'),
  R(/^KoPub/i, 'KoPub', '확인 안 함'),
  R(/^Arita/i, '아리따(아모레퍼시픽)', '확인 안 함'),
];

// (수정 2차) 표시 이름이 규칙에 없으면 FontDescriptor 의 FontFamily, 그다음 name 표 family 로 다시 맞춘다(classifyFontAll).
// 표시 이름(부분집합 접두를 떼고 EUC-KR 을 풀어 낸 것) → { family, licence, basis }. 규칙에 없으면 이름을 집안으로, '확인 안 함'.
// 이름 끝의 '-Identity-H', '-WinCharSetFFFF-H2', ',Bold' 같은 꼬리는 떼고 맞춘다. '@' 로 시작하면(세로쓰기 글꼴) '@' 를 뗀다.
export function classifyFont(displayName) {
  const n = String(displayName ?? '').replace(/^[@*]/, '').replace(/-(Identity-[HV]|WinCharSetFFFF-H2|KSCpc-EUC-H)$/, '').replace(/,(Bold|Italic|BoldItalic)$/, '');
  for (const r of FAMILY_RULES) if (r.re.test(n)) return { family: r.family, licence: r.licence, basis: r.basis };
  return { family: n.replace(/[-,](Bold|Regular|Italic|Light|Medium|SemiBold|ExtraBold|Black|Heavy|Thin|Roman|Bd|BdIt|It)$/i, '') || '(이름 없음)', licence: '확인 안 함', basis: '-' };
}

// 이름 후보 여럿(표시 이름, FontFamily, name 표 family) 중 처음으로 규칙에 맞는 것. 아무것도 안 맞으면 표시 이름 기준 결과.
export function classifyFontAll(names) {
  const list = names.filter(Boolean);
  for (const n of list) { const c = classifyFont(n); if (c.basis !== '-') return { ...c, matchedBy: n }; }
  return { ...classifyFont(list[0] ?? ''), matchedBy: null };
}
