// 실험 대상 PDF 목록과 시스템 폰트 파일 찾기.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const ROOT = new URL('../..', import.meta.url).pathname;
export const FIXTURE_DIR = join(ROOT, 'spike/fixtures/pdf');
export const SAMPLE_DIR = join(ROOT, 'samples');
export const OUT_DIR = join(ROOT, 'spike/out');

// ps는 폰트 묶음(.ttc) 안에서 고를 PostScript 이름. Step 4에서 실제 값으로 확정한다.
export const FIXTURES = [
  { id: 'ko-nanumgothic', family: 'Nanum Gothic', style: 'Regular', ps: 'NanumGothic' },
  { id: 'ko-nanummyeongjo', family: 'Nanum Myeongjo', style: 'Regular', ps: 'NanumMyeongjo' },
  { id: 'ko-pretendard', family: 'Pretendard', style: 'Regular', ps: 'Pretendard-Regular' },
  { id: 'en-times', family: 'Times New Roman', style: 'Regular', ps: 'TimesNewRomanPSMT' },
  { id: 'ko-chrome-nanumgothic', family: 'Nanum Gothic', style: 'Regular', ps: 'NanumGothic', source: 'chrome' },
  { id: 'ko-chrome-pretendard', family: 'Pretendard', style: 'Regular', ps: 'Pretendard-Regular', source: 'chrome' },
];

export function findFontFile(family, style) {
  // style 이 "Medium,Regular" 처럼 여러 이름을 가진 파일(Pretendard-Medium)이 Regular 로 잡히지 않도록
  // 첫 번째 style 이름이 정확히 일치하는 파일을 우선한다.
  const out = execFileSync('fc-list', [`:family=${family}:style=${style}`, 'file', 'style'], { encoding: 'utf8' });
  const rows = out.split('\n').filter(Boolean).map((l) => {
    const m = l.match(/^(.*?): :style=(.*)$/);
    if (!m) throw new Error(`fc-list 출력 형식을 해석하지 못함: ${l}`);
    return { file: m[1].trim(), firstStyle: m[2].split(',')[0] };
  });
  const hit = rows.find((r) => r.firstStyle === style) ?? rows[0];
  if (!hit) throw new Error(`폰트 파일을 찾지 못함: ${family} ${style}`);
  return hit.file;
}

export function listTargets() {
  const pick = (dir, kind) =>
    existsSync(dir)
      ? readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.pdf')).sort()
          .map((f) => ({ name: f, path: join(dir, f), kind }))
      : [];
  return [...pick(FIXTURE_DIR, 'fixture'), ...pick(SAMPLE_DIR, 'sample')];
}
