// 1A-2 Task 3(exp12)의 고정 후보표와 폰트 찾기. exp12-font-variants.mjs 와 exp12b-matcher.mjs 가 함께 쓴다(수정 1차에서 옮김, 내용 불변).
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { FIXTURES, FIXTURE_DIR, OUT_DIR, ROOT } from './targets.mjs';

// ---------- 폰트 찾기 ----------
// 내려받은 폰트: spike/fixtures/fonts-ext.json 의 id. 쓰기 전에 sha256 을 목록과 대조한다(다르면 던짐).
export const EXT = JSON.parse(readFileSync(join(ROOT, 'spike/fixtures/fonts-ext.json'), 'utf8'));
const shaChecked = new Set();
export function ext(id, extra = {}) {
  const e = EXT.fonts.find((x) => x.id === id);
  if (!e) throw new Error(`fonts-ext.json 에 없는 id: ${id}`);
  const file = join(OUT_DIR, 'fonts-ext', e.path);
  if (!shaChecked.has(file)) {
    if (!existsSync(file)) throw new Error(`내려받은 파일이 없음(fonts-ext.json 대로 받을 것): ${file}`);
    const h = createHash('sha256').update(readFileSync(file)).digest('hex');
    if (h !== e.sha256) throw new Error(`sha256 이 목록과 다름: ${file}`);
    shaChecked.add(file);
  }
  return { label: `${id}${extra.wght ? `@wght${extra.wght}` : ''}`, file, ...extra };
}
// 이 PC 의 폰트: PostScript 이름으로 fc-list(exp6 과 같은 방법).
export function sys(ps) {
  const out = execFileSync('fc-list', [`:postscriptname=${ps}`, 'file'], { encoding: 'utf8' });
  const file = out.split('\n').filter(Boolean).map((l) => l.replace(/:\s*$/, '').trim())[0];
  if (!file) throw new Error(`이 PC 에 없는 폰트: ${ps}`);
  return { label: ps, file, ps };
}

// ---------- 고정한 후보표(결과를 보기 전에 정했고 바꾸지 않는다) ----------
// 집단: same(fixture 를 만든 바로 그 파일) / variant(같은 디자인 다른 파일) / neighbor(같은 집안 이웃 굵기) / other(다른 글꼴)
const C = (group, spec) => ({ group, spec });
const PRETENDARD = () => [
  C('same', sys('Pretendard-Regular')), // = Pretendard 1.3.9 릴리스의 OTF 와 바이트 동일(sha256 3ffbacde…, fonts-ext.json)
  C('variant', ext('pretendard-1.3.9-ttf-regular')),
  C('variant', ext('pretendard-1.3.9-variable', { wght: 400 })),
  C('variant', ext('pretendard-1.3.9-woff2-regular')),
  C('variant', ext('pretendard-1.3.8-otf-regular')),
  C('neighbor', sys('Pretendard-Medium')), C('neighbor', sys('Pretendard-Light')),
  C('neighbor', ext('pretendard-1.3.9-ttf-medium')), C('neighbor', ext('pretendard-1.3.9-ttf-light')),
  C('neighbor', ext('pretendard-1.3.9-variable', { wght: 500 })), C('neighbor', ext('pretendard-1.3.9-variable', { wght: 300 })),
  C('other', sys('NanumGothic')), C('other', sys('AppleSDGothicNeo-Regular')), C('other', ext('noto-cjk-notosanskr-regular')), C('other', sys('AppleMyungjo')),
];
const NANUMGOTHIC = () => [
  C('same', sys('NanumGothic')),
  C('variant', ext('gf-nanumgothic-regular')),
  C('neighbor', sys('NanumGothicBold')), C('neighbor', ext('gf-nanumgothic-bold')),
  C('other', sys('Pretendard-Regular')), C('other', sys('AppleSDGothicNeo-Regular')), C('other', ext('noto-cjk-notosanskr-regular')), C('other', sys('NanumMyeongjo')),
];
export const CANDIDATES = {
  'ko-nanumgothic': NANUMGOTHIC,
  'ko-chrome-nanumgothic': NANUMGOTHIC,
  'ko-nanummyeongjo': () => [
    C('same', sys('NanumMyeongjo')),
    C('variant', ext('gf-nanummyeongjo-regular')),
    C('neighbor', sys('NanumMyeongjoBold')), C('neighbor', ext('gf-nanummyeongjo-bold')),
    C('other', sys('NanumGothic')), C('other', sys('AppleMyungjo')), C('other', sys('Pretendard-Regular')),
  ],
  'ko-pretendard': PRETENDARD,
  'ko-chrome-pretendard': PRETENDARD,
  'en-times': () => [ // 같은 디자인 다른 파일: 공개 라이선스 배포본 없음(fonts-ext.json notObtained)
    C('same', sys('TimesNewRomanPSMT')),
    C('neighbor', sys('TimesNewRomanPS-BoldMT')),
    C('other', sys('Times-Roman')), C('other', sys('Georgia')), C('other', sys('ArialMT')),
  ],
  'ko-notosanskr': () => [
    C('same', ext('noto-cjk-notosanskr-regular')),
    C('variant', ext('source-han-sans-kr-regular')),
    C('variant', ext('source-han-sans-k-regular')),
    C('variant', ext('gf-notosanskr-variable', { wght: 400 })),
    C('neighbor', ext('noto-cjk-notosanskr-medium')), C('neighbor', ext('noto-cjk-notosanskr-demilight')), C('neighbor', ext('noto-cjk-notosanskr-light')),
    C('neighbor', ext('gf-notosanskr-variable', { wght: 500 })),
    C('other', sys('Pretendard-Regular')), C('other', sys('NanumGothic')), C('other', sys('AppleSDGothicNeo-Regular')), C('other', sys('AppleMyungjo')),
  ],
};
export const FIXTURE_PDF = (id) => (id === 'ko-notosanskr' ? join(ROOT, 'spike/fixtures/pdf3', `${id}.pdf`) : join(FIXTURE_DIR, `${id}.pdf`));
export const TRUTH_PDF = (id) => FIXTURE_PDF(id).replace(/\.pdf$/, '-new.pdf');
export const ALL_FIXTURES = [...FIXTURES.map((f) => f.id), 'ko-notosanskr'];

export const GROUPS = ['same', 'variant', 'neighbor', 'other'];
export const GROUP_KO = { same: '같은 파일', variant: '같은 디자인 다른 파일', neighbor: '같은 집안 이웃 굵기', other: '다른 글꼴' };
