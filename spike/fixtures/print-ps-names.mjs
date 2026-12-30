// 시험용 폰트 파일의 경로와 PostScript 이름을 출력한다.
import { readFileSync } from 'node:fs';
import * as fontkit from '@cantoo/fontkit';
import { FIXTURES, findFontFile } from '../lib/targets.mjs';

for (const f of FIXTURES) {
  const file = findFontFile(f.family, f.style);
  const font = fontkit.create(readFileSync(file));
  console.log(f.id, file, (font.fonts ?? [font]).map((x) => x.postscriptName));
}
