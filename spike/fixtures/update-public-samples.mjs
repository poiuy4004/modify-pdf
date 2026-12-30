// public-samples.json 의 각 항목에 파일에서 읽은 sha256·Producer·Creator·쪽수·크기를 채운다.
// 사용: node spike/fixtures/update-public-samples.mjs        (목록을 고쳐 쓴다)
//       node spike/fixtures/update-public-samples.mjs --check (고쳐 쓰지 않고 sha256 일치만 확인, 다르면 종료 코드 1)
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../lib/targets.mjs';
import { pdfInfo } from '../lib/pdfinfo.mjs';

export const PUBLIC_DIR = join(ROOT, 'samples/public');
const LIST = join(ROOT, 'spike/fixtures/public-samples.json');
const check = process.argv.includes('--check');

const list = JSON.parse(readFileSync(LIST, 'utf8'));
let bad = 0;
for (const s of list.samples) {
  const p = join(PUBLIC_DIR, s.file);
  if (!existsSync(p)) { console.log(`없음: ${s.file}`); bad++; continue; }
  const sha256 = createHash('sha256').update(readFileSync(p)).digest('hex');
  if (check) {
    if (sha256 !== s.sha256) { console.log(`sha256 다름: ${s.file}`); bad++; }
    continue;
  }
  const info = pdfInfo(p);
  Object.assign(s, {
    sha256,
    bytes: statSync(p).size,
    producer: info.producer ?? null,
    creator: info.creator ?? null,
    pages: info.pages ?? null,
    encrypted: info.encrypted ?? null,
    downloadedAt: '2026-12-03',
    ...(info.error ? { pdfinfoError: info.error } : {}),
  });
}
const listed = new Set(list.samples.map((s) => s.file));
for (const f of readdirSync(PUBLIC_DIR).filter((f) => f.toLowerCase().endsWith('.pdf'))) {
  if (!listed.has(f)) { console.log(`목록에 없는 파일: ${f}`); bad++; }
}
if (!check) writeFileSync(LIST, `${JSON.stringify(list, null, 2)}\n`);
console.log(`${list.samples.length}개 항목, 문제 ${bad}건${check ? ' (확인만)' : ''}`);
process.exitCode = bad ? 1 : 0;
