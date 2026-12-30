// poppler pdfinfo 출력을 읽어 사전으로 돌려준다. 표본 목록 갱신과 문서 조사가 함께 쓴다.
import { spawnSync } from 'node:child_process';
import { TOOL_TIMEOUT_MS } from './render.mjs';

// 값은 UTF-8 로 받는다(-enc UTF-8). 실패하면 { error } 만 돌려준다(던지지 않음: 조사에서는 실패도 자료다).
export function pdfInfo(path) {
  const r = spawnSync('pdfinfo', ['-enc', 'UTF-8', '-isodates', path], { encoding: 'utf8', timeout: TOOL_TIMEOUT_MS });
  if (r.error) return { error: String(r.error.message ?? r.error) };
  if (r.status !== 0) return { error: `pdfinfo 종료 ${r.status}: ${(r.stderr ?? '').trim().split('\n').slice(-1)[0]}` };
  const out = {};
  for (const line of r.stdout.split('\n')) {
    const m = /^([A-Za-z][A-Za-z ]*?):\s?(.*)$/.exec(line);
    if (m) out[m[1].trim()] = m[2].trim();
  }
  return {
    producer: out.Producer ?? null,
    creator: out.Creator ?? null,
    pages: out.Pages ? Number(out.Pages) : null,
    encrypted: out.Encrypted ?? null, // 예: "no", "yes (print:yes copy:no change:no addNotes:no algorithm:AES)"
    tagged: out.Tagged ?? null,
    form: out.Form ?? null,
    pdfVersion: out['PDF version'] ?? null,
    optimized: out.Optimized ?? null,
  };
}
