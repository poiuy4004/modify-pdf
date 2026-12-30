// 항목 7: 수정한 PDF를 macOS 표시 엔진(Quick Look)으로 그림으로 만들고, 정답 PDF와 화소를 비교한다.
// PNG 읽기 패키지를 추가하지 않기 위해 macOS 의 sips 로 PNG 를 BMP(32비트)로 바꿔 직접 읽는다.
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURES, FIXTURE_DIR, OUT_DIR } from '../lib/targets.mjs';
import { quickLookImage } from '../lib/render.mjs';

const dir = join(OUT_DIR, 'exp9');
const manual = join(dir, 'manual-check');
const src = join(dir, 'ql-src');
for (const d of [dir, manual, src]) mkdirSync(d, { recursive: true });

// 문턱은 미리 고정한다(결과를 본 뒤 바꾸지 않는다).
const THRESHOLDS = [0, 8];

// 반환: 원본 PDF 를 Quick Look 으로 그린 BMP 의 화소(RGB, 흰 바탕에 알파 합성). 구현은 lib/render.mjs 로 옮겼다.
const quickLook = (pdfPath, tag) => quickLookImage(pdfPath, { pngDir: dir, workDir: src, tag });

// 비교가 의미 있으려면 그림에 글자가 있어야 한다: 어두운 화소(회색값<128) 비율의 최소값(PDF.js 쪽과 같은 값, 사전 고정).
const MIN_DARK_FRACTION = 0.0005;

const gray = (d, i) => (d[i] + d[i + 1] + d[i + 2]) / 3;
function darkFraction(img) {
  let n = 0;
  for (let i = 0; i < img.data.length; i += 3) if (gray(img.data, i) < 128) n++;
  return n / (img.w * img.h);
}
function ink(img, [x0, y0, x1, y1]) {
  let s = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) s += 255 - gray(img.data, (y * img.w + x) * 3);
  return Math.round(s);
}

// 채널 차이의 최댓값이 문턱 이하면 같다고 본다. 바꾼 낱말 상자(ref) 안팎 개수도 센다.
function diff(a, b, thr, ref) {
  let n = 0, inRef = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0, px = 0; i < a.data.length; i += 3, px++) {
    const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
    if (d > thr) {
      n++;
      const x = px % a.w, y = (px - x) / a.w;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (ref && x >= ref[0] && x <= ref[2] && y >= ref[1] && y <= ref[3]) inRef++;
    }
  }
  return { total: a.w * a.h, diff: n, bbox: n ? [x0, y0, x1, y1] : null, inChangedWordBox: ref ? inRef : null };
}

// 결과/정답/원문 PDF 를 Quick Look 으로 그려 비교한다. 비교가 의미 없으면 invalid 에 이유를 적는다(0 을 믿을 수 있게).
function compareOne(exp, id, resultPdf, truthPdf, origPdf) {
  const r = quickLook(resultPdf, `${exp}-${id}`);
  const t = quickLook(truthPdf, `${exp}-${id}-truth`);
  const o = quickLook(origPdf, `${exp}-${id}-orig`);
  const row = { exp, id, image: r.png, truthImage: t.png, size: [r.img.w, r.img.h], invalid: [] };
  if (r.img.w !== t.img.w || r.img.h !== t.img.h || o.img.w !== t.img.w || o.img.h !== t.img.h) {
    row.invalid.push(`크기 불일치 결과 ${r.img.w}x${r.img.h} 정답 ${t.img.w}x${t.img.h} 원문 ${o.img.w}x${o.img.h}`);
    return row;
  }
  row.darkFraction = { result: darkFraction(r.img), truth: darkFraction(t.img) };
  if (row.darkFraction.result < MIN_DARK_FRACTION || row.darkFraction.truth < MIN_DARK_FRACTION) row.invalid.push(`그림에 글자가 거의 없음(대체 아이콘 의심) ${JSON.stringify(row.darkFraction)}`);
  // 바꾼 낱말 자리: 원문과 정답이 다른 화소의 바깥 상자(문턱 8)
  const ref = diff(o.img, t.img, 8).bbox;
  row.changedWordBox = ref;
  if (!ref) { row.invalid.push('원문과 정답이 같아 바꾼 낱말 상자가 없음'); return row; }
  for (const thr of THRESHOLDS) row[`thr${thr}`] = diff(r.img, t.img, thr, ref);
  row.inkInChangedWordBox = { result: ink(r.img, ref), truth: ink(t.img, ref) };
  return row;
}

if (process.argv[2] === '--check') { // 사용: --check <결과.pdf> <정답.pdf> <원문.pdf> (자체 점검용)
  const row = compareOne('check', 'one', process.argv[3], process.argv[4], process.argv[5]);
  console.log(JSON.stringify(row, null, 1));
  process.exit(row.invalid.length ? 1 : 0);
}

const results = [];
let anyInvalid = false;
for (const exp of ['exp4', 'exp5']) {
  const suffix = exp === 'exp4' ? 'swap' : 'new';
  for (const fx of FIXTURES) {
    const resultPdf = join(OUT_DIR, exp, `${fx.id}.pdf`);
    const truthPdf = join(FIXTURE_DIR, `${fx.id}-${suffix}.pdf`);
    const origPdf = join(FIXTURE_DIR, `${fx.id}.pdf`);
    if (!existsSync(resultPdf)) { console.log(`${exp} 산출물 없음: ${resultPdf}`); anyInvalid = true; continue; }
    const row = compareOne(exp, fx.id, resultPdf, truthPdf, origPdf);
    results.push(row);
    if (row.invalid.length) {
      anyInvalid = true;
      console.log(`비교 무효 ${exp}-${fx.id}: ${row.invalid.join(' / ')}`);
    } else {
      console.log(`그림 생성 ${exp}-${fx.id}  ${row.size[0]}x${row.size[1]}  결과-정답 다른 화소: 문턱0 ${row.thr0.diff}, 문턱8 ${row.thr8.diff} (바꾼 자리 안 ${row.thr8.inChangedWordBox}, bbox ${JSON.stringify(row.thr8.bbox)}) 바꾼 자리 ${JSON.stringify(row.changedWordBox)}  바꾼 자리 먹물 결과/정답 ${row.inkInChangedWordBox.result}/${row.inkInChangedWordBox.truth}`);
    }
    // 사용자 직접 확인용: 결과와 정답을 이름으로 짝지어 둔다.
    copyFileSync(resultPdf, join(manual, `${exp}-${fx.id}.result.pdf`));
    copyFileSync(truthPdf, join(manual, `${exp}-${fx.id}.truth.pdf`));
  }
}
writeFileSync(join(dir, 'ql-results.json'), JSON.stringify({ thresholds: THRESHOLDS, minDarkFraction: MIN_DARK_FRACTION, note: 'macOS 는 한 배율(세로 1600px, 약 137dpi)이라 poppler 150dpi 수치와 직접 비교할 수 없다', results }, null, 1));
writeFileSync(join(manual, 'README.txt'), [
  'Chrome 내장 PDF 뷰어와 Adobe Acrobat Reader 로 직접 확인하는 폴더입니다.',
  '"<실험>-<id>.result.pdf"(수정 결과)와 "<실험>-<id>.truth.pdf"(정답)를 같은 뷰어에서 나란히 엽니다. exp4=기존 글자 교체, exp5=새 글꼴 추가.',
  '바뀐 낱말이 주변 글자와 같은 글꼴·크기·위치로 보이는지, 글자가 네모·물음표로 깨지거나 빠지지 않았는지 봅니다.',
  '정답과 눈에 띄게 다르면 파일 이름과 어떤 뷰어에서 어떻게 달랐는지 알려 주세요.',
  '확인할 뷰어: Chrome(파일을 창에 끌어다 놓기), Adobe Acrobat Reader. 문서 속성의 글꼴 목록에서 글꼴이 포함됨으로 나오는지도 보면 좋습니다.',
].join('\n') + '\n');
console.log('사용자 직접 확인용 폴더:', manual);
if (anyInvalid) { console.log('FAIL: 의미 없는 비교가 있다(위 "비교 무효" 참조)'); process.exitCode = 1; }
