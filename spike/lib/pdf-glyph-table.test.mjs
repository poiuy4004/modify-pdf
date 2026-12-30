import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pdfGlyphTable } from './pdf-glyph-table.mjs';

const FIX = new URL('../fixtures/', import.meta.url).pathname;

test('폭은 PDF 폭 표의 값이다 — PDF.js 가 Type 1 의 FontMatrix 로 바꾼 값이 아니다(ko-pretendard: 한글 864, 공백 250)', async () => {
  const t = await pdfGlyphTable(`${FIX}pdf/ko-pretendard.pdf`);
  const f = t.fonts.find((x) => /Pretendard/.test(x.name));
  assert.equal(f.glyphs.find((g) => g.unicode === '계').width, 864);
  assert.equal(f.glyphs.find((g) => g.code === 3).width, 250);
  assert.equal(f.embedded, true); // FontFile* 가 있는 폰트
});

test('Identity CID 폰트와 Type 3 를 가르고, 유니코드 없는 글자도 코드로 남긴다', async () => {
  const c = await pdfGlyphTable(`${FIX}pdf/ko-chrome-nanumgothic.pdf`);
  assert.equal(c.fonts.find((x) => /NanumGothic/.test(x.name)).identity, true);
  const t3 = await pdfGlyphTable(`${FIX}pdf/ko-chrome-pretendard.pdf`);
  assert.ok(t3.fonts.some((x) => x.type3 && x.glyphs.length > 0));
});
