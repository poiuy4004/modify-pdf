import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { normFontName, parseFcList, matchFontName, tildePath } from './sys-font-index.mjs';

test('normFontName: 부분집합 접두·인코딩 꼬리·쉼표 굵기·공백·하이픈을 떼고 소문자', () => {
  assert.equal(normFontName('ABCDEF+MalgunGothic-Bold'), 'malgungothicbold');
  assert.equal(normFontName('BCDEEE+Gulim-Identity-H'), 'gulim');
  assert.equal(normFontName('Arial,Bold'), 'arialbold');
  assert.equal(normFontName('Apple SD Gothic Neo'), 'applesdgothicneo');
  assert.equal(normFontName('@BatangChe'), 'batangche');
});

test('parseFcList: 탭으로 나눈 fc-list 출력(파일·번호·PS 이름·집안 여럿·스타일 여럿·판)', () => {
  const rows = parseFcList('/a/b.ttc\t1\tAppleSDGothicNeo-Medium\tApple SD Gothic Neo,애플 SD 산돌고딕 Neo\tMedium,중간\t65536\n\n');
  assert.deepEqual(rows, [{ file: '/a/b.ttc', index: 1, ps: 'AppleSDGothicNeo-Medium', families: ['Apple SD Gothic Neo', '애플 SD 산돌고딕 Neo'], styles: ['Medium', '중간'], fontversion: 65536 }]);
});

test('matchFontName: PS 이름 일치와 집안 이름 일치를 가른다', () => {
  const faces = parseFcList([
    '/x/AppleSDGothicNeo.ttc\t0\tAppleSDGothicNeo-Regular\tApple SD Gothic Neo\tRegular\t1',
    '/x/AppleSDGothicNeo.ttc\t1\tAppleSDGothicNeo-Bold\tApple SD Gothic Neo\tBold\t1',
    '/x/Times.ttc\t0\tTimes-Roman\tTimes\tRegular\t1',
  ].join('\n'));
  const m = matchFontName('AAAAAC+AppleSDGothicNeo-Regular', faces);
  assert.deepEqual(m.ps.map((f) => f.ps), ['AppleSDGothicNeo-Regular']);
  assert.deepEqual(m.family.map((f) => f.ps).sort(), ['AppleSDGothicNeo-Bold', 'AppleSDGothicNeo-Regular']);
  assert.deepEqual(matchFontName('MalgunGothic', faces), { ps: [], family: [] });
  // 집안 이름만 있는 PDF 이름(예: 'Times')도 집안으로 맞춘다
  assert.deepEqual(matchFontName('Times', faces).family.map((f) => f.ps), ['Times-Roman']);
});

test('tildePath: 홈 아래 경로를 ~ 로 바꾼다', () => {
  assert.equal(tildePath(`${homedir()}/Library/Fonts/x.otf`), '~/Library/Fonts/x.otf');
  assert.equal(tildePath('/System/Library/Fonts/y.ttc'), '/System/Library/Fonts/y.ttc');
});
