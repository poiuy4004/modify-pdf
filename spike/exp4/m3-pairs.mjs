// M3 "같은 파일" 판정의 고정 대조 쌍(m3-report.md 0.2 절 — 실행 전에 고정). 결과를 본 뒤 고치지 않는다.
// 문서: { id, pdf(저장소 기준 경로), font?(판정할 PDF 폰트 이름의 일부 — 없으면 글자가 가장 많은 폰트), cands: [[집단, 후보]] }
// 집단: same(만든 바로 그 파일) / same-assumed(그 파일로 추정) / diffver(같은 이름 다른 판) / repack(같은 판 다른 포장) /
//       othername(같은 디자인 다른 이름) / neighbor(이웃 굵기) / other(다른 글꼴)
// 후보: ['sys', PS 이름] = 이 PC 의 글꼴(fc-list 첫 파일), ['ext', fonts-ext id, { wght }] = spike/fixtures/fonts-ext.json 의 내려받아 둔 파일.
const S = (ps) => ['sys', ps];
const E = (id, extra) => ['ext', id, extra];
const FX = (id) => `spike/fixtures/pdf/${id}.pdf`;
const F4 = (id) => `spike/fixtures/pdf4/${id}.pdf`;
const DOC = (id) => `spike/out/exp4/m3/docs/${id}.pdf`;

const nanumGothic = [['same', S('NanumGothic')], ['diffver', E('gf-nanumgothic-regular')], ['neighbor', S('NanumGothicBold')], ['neighbor', E('gf-nanumgothic-bold')],
  ['other', S('Pretendard-Regular')], ['other', S('AppleSDGothicNeo-Regular')], ['other', E('noto-cjk-notosanskr-regular')], ['other', S('NanumMyeongjo')]];
const pretendard = [['same', S('Pretendard-Regular')], ['repack', E('pretendard-1.3.9-ttf-regular')], ['repack', E('pretendard-1.3.9-variable', { wght: 400 })],
  ['repack', E('pretendard-1.3.9-woff2-regular')], ['diffver', E('pretendard-1.3.8-otf-regular')],
  ['neighbor', S('Pretendard-Medium')], ['neighbor', S('Pretendard-Light')], ['neighbor', E('pretendard-1.3.9-ttf-medium')], ['neighbor', E('pretendard-1.3.9-ttf-light')],
  ['neighbor', E('pretendard-1.3.9-variable', { wght: 500 })], ['neighbor', E('pretendard-1.3.9-variable', { wght: 300 })],
  ['other', S('NanumGothic')], ['other', S('AppleSDGothicNeo-Regular')], ['other', E('noto-cjk-notosanskr-regular')], ['other', S('AppleMyungjo')]];
const sdGothicRegular = [['neighbor', S('AppleSDGothicNeo-Medium')], ['neighbor', S('AppleSDGothicNeo-Light')], ['neighbor', S('AppleSDGothicNeo-SemiBold')],
  ['other', S('AppleGothic')], ['other', S('NanumGothic')], ['other', S('Pretendard-Regular')], ['other', E('noto-cjk-notosanskr-regular')]];
const myungjo = [['other', S('NanumMyeongjo')], ['other', E('noto-serif-kr-2.003-regular')], ['other', S('AppleGothic')]];
const helvetica = [['neighbor', S('Helvetica-Bold')], ['neighbor', S('Helvetica-Light')], ['other', S('ArialMT')], ['other', S('HelveticaNeue')], ['other', S('Georgia')]];

export const PAIR_DOCS = [
  { id: 'ko-nanumgothic', pdf: FX('ko-nanumgothic'), cands: nanumGothic },
  { id: 'ko-chrome-nanumgothic', pdf: FX('ko-chrome-nanumgothic'), cands: nanumGothic },
  { id: 'ko-nanummyeongjo', pdf: FX('ko-nanummyeongjo'), cands: [['same', S('NanumMyeongjo')], ['diffver', E('gf-nanummyeongjo-regular')], ['neighbor', S('NanumMyeongjoBold')], ['neighbor', E('gf-nanummyeongjo-bold')], ['other', S('NanumGothic')], ['other', S('AppleMyungjo')], ['other', S('Pretendard-Regular')]] },
  { id: 'ko-pretendard', pdf: FX('ko-pretendard'), cands: pretendard },
  { id: 'ko-chrome-pretendard', pdf: FX('ko-chrome-pretendard'), cands: pretendard },
  { id: 'en-times', pdf: FX('en-times'), cands: [['same', S('TimesNewRomanPSMT')], ['neighbor', S('TimesNewRomanPS-BoldMT')], ['other', S('Times-Roman')], ['other', S('Georgia')], ['other', S('ArialMT')]] },
  { id: 'ko-notosanskr', pdf: 'spike/fixtures/pdf3/ko-notosanskr.pdf', cands: [['same', E('noto-cjk-notosanskr-regular')], ['othername', E('source-han-sans-kr-regular')], ['othername', E('source-han-sans-k-regular')], ['diffver', E('gf-notosanskr-variable', { wght: 400 })],
    ['neighbor', E('noto-cjk-notosanskr-medium')], ['neighbor', E('noto-cjk-notosanskr-demilight')], ['neighbor', E('noto-cjk-notosanskr-light')], ['neighbor', E('gf-notosanskr-variable', { wght: 500 })],
    ['other', S('Pretendard-Regular')], ['other', S('NanumGothic')], ['other', S('AppleSDGothicNeo-Regular')], ['other', S('AppleMyungjo')]] },
  { id: 'ko-notoserifkr', pdf: F4('ko-notoserifkr'), cands: [['same', E('noto-cjk-notoserifkr-regular')], ['diffver', E('noto-serif-kr-2.003-regular')], ['othername', E('source-han-serif-kr-regular')],
    ['neighbor', E('noto-cjk-notoserifkr-medium')], ['neighbor', E('noto-cjk-notoserifkr-light')], ['neighbor', E('noto-cjk-notoserifkr-semibold')], ['other', S('AppleMyungjo')], ['other', S('NanumMyeongjo')]] },
  { id: 'ko-notoserifkr2003', pdf: F4('ko-notoserifkr2003'), cands: [['same', E('noto-serif-kr-2.003-regular')], ['diffver', E('noto-cjk-notoserifkr-regular')], ['othername', E('source-han-serif-kr-regular')],
    ['neighbor', E('noto-serif-kr-2.003-medium')], ['neighbor', E('noto-serif-kr-2.003-light')], ['other', S('AppleMyungjo')], ['other', S('NanumMyeongjo')]] },
  { id: 'ko-ibmplexsanskr', pdf: F4('ko-ibmplexsanskr'), cands: [['same', E('ibm-plex-sans-kr-1.1.0-otf-regular')], ['repack', E('ibm-plex-sans-kr-1.1.0-ttf-hinted-regular')], ['repack', E('ibm-plex-sans-kr-1.1.0-ttf-unhinted-regular')],
    ['diffver', E('gf-ibmplexsanskr-regular')], ['neighbor', E('ibm-plex-sans-kr-1.1.0-otf-medium')], ['neighbor', E('ibm-plex-sans-kr-1.1.0-otf-light')], ['other', S('Pretendard-Regular')], ['other', S('NanumGothic')]] },
  { id: 'ko-suit', pdf: F4('ko-suit'), cands: [['same', E('suit-2.0.5-otf-regular')], ['repack', E('suit-2.0.5-ttf-regular')], ['diffver', E('suit-2.0.3-otf-regular')],
    ['neighbor', E('suit-2.0.5-otf-medium')], ['neighbor', E('suit-2.0.5-otf-light')], ['other', S('Pretendard-Regular')], ['other', S('AppleSDGothicNeo-Regular')]] },
  { id: 'lat-notosanskr', pdf: F4('lat-notosanskr'), cands: [['same', E('noto-cjk-notosanskr-regular')], ['othername', E('source-han-sans-kr-regular')], ['neighbor', E('noto-cjk-notosanskr-medium')], ['other', S('Pretendard-Regular')], ['other', S('ArialMT')], ['other', S('Helvetica')]] },
  { id: 'lat-pretendard', pdf: F4('lat-pretendard'), cands: [['same', E('pretendard-1.3.9-otf-regular')], ['same', S('Pretendard-Regular')], ['repack', E('pretendard-1.3.9-ttf-regular')], ['diffver', E('pretendard-1.3.8-otf-regular')],
    ['neighbor', E('pretendard-1.3.9-ttf-medium')], ['other', E('suit-2.0.5-otf-regular')], ['other', E('noto-cjk-notosanskr-regular')]] },
  // 이번에 시스템 글꼴로 새로 만든 문서(m3-make-docs.mjs)
  { id: 'lo-applesdgothicneo', pdf: DOC('lo-applesdgothicneo'), cands: [['same', S('AppleSDGothicNeo-Regular')], ...sdGothicRegular] },
  { id: 'qz-applesdgothicneo', pdf: DOC('qz-applesdgothicneo'), cands: [['same', S('AppleSDGothicNeo-Regular')], ...sdGothicRegular] },
  { id: 'lo-applemyungjo', pdf: DOC('lo-applemyungjo'), cands: [['same', S('AppleMyungjo')], ...myungjo] },
  { id: 'qz-applemyungjo', pdf: DOC('qz-applemyungjo'), cands: [['same', S('AppleMyungjo')], ...myungjo] },
  { id: 'lo-applegothic', pdf: DOC('lo-applegothic'), cands: [['same', S('AppleGothic')], ['other', S('AppleSDGothicNeo-Regular')], ['other', S('NanumGothic')]] },
  { id: 'lo-arialunicode', pdf: DOC('lo-arialunicode'), cands: [['same', S('ArialUnicodeMS')], ['other', S('AppleSDGothicNeo-Regular')], ['other', S('NanumGothic')], ['other', S('ArialMT')]] },
  { id: 'lo-helvetica', pdf: DOC('lo-helvetica'), cands: [['same', S('Helvetica')], ...helvetica] },
  { id: 'qz-helvetica', pdf: DOC('qz-helvetica'), cands: [['same', S('Helvetica')], ...helvetica] },
  { id: 'lo-arial', pdf: DOC('lo-arial'), cands: [['same', S('ArialMT')], ['neighbor', S('Arial-BoldMT')], ['othername', S('ArialUnicodeMS')], ['other', S('Helvetica')], ['other', S('Georgia')]] },
  { id: 'lo-georgia', pdf: DOC('lo-georgia'), cands: [['same', S('Georgia')], ['neighbor', S('Georgia-Bold')], ['other', S('TimesNewRomanPSMT')], ['other', S('Times-Roman')]] },
  // 공개 표본 가운데 이 PC 에서 만든 문서(2026-12-03, 같은 macOS 빌드 26B131 — 글꼴 파일 날짜 2026-11-06 이 그 전)
  { id: 'local-quartz-ko#Bold', pdf: 'samples/public/local-quartz-ko.pdf', font: 'AppleSDGothicNeo-Bold', cands: [['same-assumed', S('AppleSDGothicNeo-Bold')], ['neighbor', S('AppleSDGothicNeo-SemiBold')], ['neighbor', S('AppleSDGothicNeo-ExtraBold')], ['neighbor', S('AppleSDGothicNeo-Regular')]] },
  { id: 'local-quartz-ko#Regular', pdf: 'samples/public/local-quartz-ko.pdf', font: 'AppleSDGothicNeo-Regular', cands: [['same-assumed', S('AppleSDGothicNeo-Regular')], ...sdGothicRegular] },
  { id: 'local-quartz-ko#Times', pdf: 'samples/public/local-quartz-ko.pdf', font: 'Times-Roman', cands: [['same-assumed', S('Times-Roman')], ['neighbor', S('Times-Bold')], ['other', S('TimesNewRomanPSMT')], ['other', S('Georgia')]] },
];

export const POSITIVE = ['same', 'same-assumed'];
export const NEGATIVE = ['diffver', 'neighbor', 'other'];
export const REPORT_ONLY = ['repack', 'othername'];
