// M2.5 — 양쪽 정렬로 보이는 줄 가려내기(lib/justify-detect.mjs)를 정답을 아는 fixture 와 앞선 눈 분류 20줄에 견준다.
// 실행(spike/ 에서): node exp4/m2-justify.mjs   결과: out/exp4/m2/justify.json
//   fixture: fixtures/pdf2 c-al-{start,center,end,justify}-base, w-just-base — 빈칸 아닌 글자 6개 이상인 구획마다 분류
//   눈 분류: out/exp24/eye.json(읽기만) ↔ infer.json 의 줄(파일·쪽·기준선 y·글자열로 구획을 다시 찾음). 앞선 추정(infer)도 나란히.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { flatGlyphs, isBlank, scaleOf } from '../lib/edit-width.mjs';
import { pageSegments } from '../lib/edit-context.mjs';
import { classifySegment } from '../lib/justify-detect.mjs';

const fr = { dir: [1, 0], along: (p) => p[0], perp: (p) => p[1] };
const segsOf = async (path, pageNo) => {
  const page = (await loadPdf(path)).getPage(pageNo - 1);
  return pageSegments(flatGlyphs(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page))), fr);
};
const emOf = (s) => s.glyphs[0].run.size * scaleOf(s.glyphs[0].run);
const textOf = (s) => s.glyphs.filter((g) => !isBlank(g.text)).map((g) => g.text).join('');

async function fixtures() {
  const out = [];
  for (const id of ['c-al-start-base', 'c-al-center-base', 'c-al-end-base', 'c-al-justify-base', 'w-just-base']) {
    const segs = await segsOf(join(ROOT, 'spike/fixtures/pdf2', `${id}.pdf`), 1);
    const rows = segs.filter((s) => s.glyphs.length >= 6).map((s) => ({ ...classifySegment(segs, s, emOf(s), fr), y: s.glyphs[0].o[1], text: textOf(s).slice(0, 24) }));
    out.push({ id, rows });
    console.log(`${id}: ${rows.map((r) => `${r.kind}${r.isLast ? '(끝줄)' : ''}[모자람 ${r.slack.toFixed(2)}pt]`).join(' ')}`);
  }
  return out;
}

async function eye() {
  const dir = join(OUT_DIR, 'exp24');
  const eyes = JSON.parse(readFileSync(join(dir, 'eye.json'), 'utf8')), infer = JSON.parse(readFileSync(join(dir, 'infer.json'), 'utf8'));
  const rows = [];
  for (const x of infer) {
    const segs = await segsOf(join(ROOT, 'samples/public', x.file), x.page);
    const me = segs.find((s) => Math.abs(s.glyphs[0].o[1] - x.y) < 0.01 && textOf(s).startsWith(x.text.slice(0, 8)));
    const r = me ? classifySegment(segs, me, emOf(me), fr) : { kind: 'not-found' };
    const e = eyes.find((y) => y.line === x.line).eye;
    rows.push({ line: x.line, file: x.file, eye: e, old: x.infer, now: r.kind, slack: r.slack, lines: r.lines, isLast: r.isLast });
    console.log(`${x.line} 눈 ${e.padEnd(8)} 앞선 추정 ${x.infer.padEnd(8)} 새 규칙 ${r.kind.padEnd(8)} 단 줄 ${r.lines ?? '-'} 모자람 ${r.slack?.toFixed(2) ?? '-'}pt${r.isLast ? ' 끝줄' : ''}`);
  }
  const strict = (e, k) => (e === 'justify' || e === 'left' ? k === e : k === 'unknown' || k === e);
  const bin = (e, k) => (e === 'justify') === (k === 'justify');
  const n = (f) => rows.filter(f).length;
  const s = {
    n: rows.length, eyeJustify: n((r) => r.eye === 'justify'),
    strictNow: n((r) => strict(r.eye, r.now)), strictOld: n((r) => r.eye === r.old),
    binNow: n((r) => bin(r.eye, r.now)), binOld: n((r) => bin(r.eye, r.old)),
    hitNow: n((r) => r.eye === 'justify' && r.now === 'justify'), falseNow: n((r) => r.eye !== 'justify' && r.now === 'justify'),
    hitOld: n((r) => r.eye === 'justify' && r.old === 'justify'), falseOld: n((r) => r.eye !== 'justify' && r.old === 'justify'),
  };
  console.log(`눈 분류 ${s.n}줄(justify ${s.eyeJustify}): 갈래 일치 새 규칙 ${s.strictNow} / 앞선 추정 ${s.strictOld} | 양쪽 정렬 여부 일치 새 ${s.binNow} / 앞선 ${s.binOld} | 양쪽 정렬 맞힘 새 ${s.hitNow}/${s.eyeJustify}(잘못 짚음 ${s.falseNow}) / 앞선 ${s.hitOld}/${s.eyeJustify}(잘못 짚음 ${s.falseOld})`);
  return { rows, summary: s };
}

const result = { fixtures: await fixtures(), eye: await eye() };
mkdirSync(join(OUT_DIR, 'exp4/m2'), { recursive: true });
writeFileSync(join(OUT_DIR, 'exp4/m2/justify.json'), JSON.stringify(result, null, 1));
