// poppler로 쪽을 그림(PPM)으로 만들고 화소를 비교한다.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

const pw = (password) => (password ? ['-upw', password] : []);
// 외부 도구 한 번 호출의 시간 제한(수정 3차). 넘으면 오류로 끝낸다.
export const TOOL_TIMEOUT_MS = 120000;

export function pageCount(pdfPath, password) {
  const out = execFileSync('pdfinfo', [...pw(password), pdfPath], { encoding: 'utf8' });
  return Number(/Pages:\s+(\d+)/.exec(out)[1]);
}

// crop: [x, y, w, h] 화소(pdftoppm -x -y -W -H). 없으면 쪽 전체.
// onStderr: pdftoppm 이 stderr 에 낸 줄(경고)을 받는다(수정 3차). 없으면 stderr 를 그대로 흘려보낸다.
export function renderPage(pdfPath, pageNo, outPrefix, { dpi = 100, password, crop, onStderr } = {}) {
  mkdirSync(dirname(outPrefix), { recursive: true });
  const c = crop ? ['-x', String(crop[0]), '-y', String(crop[1]), '-W', String(crop[2]), '-H', String(crop[3])] : [];
  const args = [...pw(password), '-r', String(dpi), ...c, '-f', String(pageNo), '-l', String(pageNo), '-singlefile', pdfPath, outPrefix];
  const r = spawnSync('pdftoppm', args, { encoding: 'utf8', timeout: TOOL_TIMEOUT_MS, stdio: ['ignore', 'ignore', onStderr ? 'pipe' : 'inherit'] });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`pdftoppm 실패(${r.status ?? r.signal}): ${pdfPath} ${r.stderr ?? ''}`);
  if (onStderr) onStderr((r.stderr ?? '').split('\n').filter(Boolean));
  return `${outPrefix}.ppm`;
}

export function readPpm(path) {
  const buf = readFileSync(path);
  let pos = 0;
  const token = () => {
    for (;;) {
      if (buf[pos] === 0x23) { while (buf[pos] !== 0x0a) pos++; }
      else if (buf[pos] <= 0x20) pos++;
      else break;
    }
    const s = pos;
    while (buf[pos] > 0x20) pos++;
    return buf.toString('latin1', s, pos);
  };
  const magic = token();
  if (magic !== 'P6') throw new Error(`P6 형식이 아님: ${magic}`);
  const w = Number(token());
  const h = Number(token());
  token(); // 최댓값
  pos++; // 머리말 뒤 공백 한 글자
  return { w, h, data: buf.subarray(pos) };
}

// 32비트 BMP(sips 가 PNG 에서 바꾼 것)를 읽어 RGB(흰 바탕에 알파 합성)로 돌려준다.
// exp9-viewers.mjs 에 있던 것을 두 파일(exp9, pdfjs-render)이 함께 쓰게 되어 옮겼다.
export function readBmp(path) {
  const b = readFileSync(path);
  if (b.toString('latin1', 0, 2) !== 'BM') throw new Error('BMP 가 아님');
  const off = b.readUInt32LE(10);
  const hdr = b.readUInt32LE(14);
  const w = b.readInt32LE(18);
  let h = b.readInt32LE(22);
  const bpp = b.readUInt16LE(28);
  const comp = b.readUInt32LE(30);
  if (bpp !== 32) throw new Error(`32비트가 아님: ${bpp}`);
  const masks = comp === 3 && hdr >= 40 ? [b.readUInt32LE(54), b.readUInt32LE(58), b.readUInt32LE(62), hdr >= 56 ? b.readUInt32LE(66) : 0] : [0xff0000, 0xff00, 0xff, 0];
  const shift = (m) => (m ? Math.log2(m & -m) : 0);
  const [sr, sg, sb, sa] = masks.map(shift);
  const topDown = h < 0;
  h = Math.abs(h);
  const data = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    const row = topDown ? y : h - 1 - y;
    for (let x = 0; x < w; x++) {
      const v = b.readUInt32LE(off + (row * w + x) * 4);
      const a = masks[3] ? ((v & masks[3]) >>> sa) / 255 : 1;
      const p = (y * w + x) * 3;
      data[p] = Math.round(((v & masks[0]) >>> sr) * a + 255 * (1 - a));
      data[p + 1] = Math.round(((v & masks[1]) >>> sg) * a + 255 * (1 - a));
      data[p + 2] = Math.round(((v & masks[2]) >>> sb) * a + 255 * (1 - a));
    }
  }
  return { w, h, data };
}

// macOS 표시 엔진(Quick Look)으로 쪽 1을 긴 변 size(기본 1600)px 그림으로 만들고 sips 로 BMP 로 바꿔 읽는다.
// pngDir 에 "<tag>.pdf.png", workDir 에 복사본 PDF 와 BMP 를 둔다. exp9 와 pdfjs-render 가 함께 쓴다.
export function quickLookImage(pdfPath, { pngDir, workDir, tag, size = 1600 }) {
  mkdirSync(pngDir, { recursive: true });
  mkdirSync(workDir, { recursive: true });
  const copy = join(workDir, `${tag}.pdf`);
  copyFileSync(pdfPath, copy);
  const png = join(pngDir, `${tag}.pdf.png`);
  rmSync(png, { force: true });
  execFileSync('qlmanage', ['-t', '-s', String(size), '-o', pngDir, copy], { stdio: 'ignore', timeout: TOOL_TIMEOUT_MS });
  if (!existsSync(png)) throw new Error(`Quick Look 그림이 만들어지지 않음: ${tag}`);
  const bmp = join(workDir, `${tag}.bmp`);
  execFileSync('sips', ['-s', 'format', 'bmp', png, '--out', bmp], { stdio: 'ignore', timeout: TOOL_TIMEOUT_MS });
  return { png, img: readBmp(bmp) };
}

export function diffImages(a, b) {
  if (a.w !== b.w || a.h !== b.h) return { same: false, sizeMismatch: true, diffPixels: -1, bbox: null };
  let diffPixels = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let p = 0, px = 0; p < a.data.length; p += 3, px++) {
    if (a.data[p] !== b.data[p] || a.data[p + 1] !== b.data[p + 1] || a.data[p + 2] !== b.data[p + 2]) {
      diffPixels++;
      const x = px % a.w, y = (px - x) / a.w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { same: diffPixels === 0, sizeMismatch: false, diffPixels, bbox: diffPixels ? [x0, y0, x1, y1] : null };
}
