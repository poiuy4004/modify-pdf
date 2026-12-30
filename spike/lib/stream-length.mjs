// 파일 바이트에서 스트림마다 사전의 /Length 와 실제 "endstream" 위치가 맞는지 본다(Task 7 수정 1차).
// 맞음 = 데이터 시작에서 /Length 바이트 뒤가 (선택적 줄바꿈 하나 +) "endstream". poppler 의
// "Missing 'endstream' or incorrect stream length" 와 같은 조건이다. 압축 객체 스트림 안의 객체는 보지 않는다
// (스트림은 객체 스트림 안에 들어갈 수 없으므로 빠지는 스트림은 없다).
// 돌려줌: { streams, mismatches: [{ obj, declared, toEndstream }] } — toEndstream 은 데이터 시작부터 다음 "endstream"
// 앞 줄바꿈까지의 바이트 수.
export function checkStreamLengths(bytes) {
  const s = Buffer.from(bytes).toString('latin1');
  // 간접 길이 객체 "N G obj 정수 endobj" 를 미리 모은다
  const ints = new Map();
  for (const m of s.matchAll(/(\d+)\s+\d+\s+obj\s*(\d+)\s*endobj/g)) ints.set(Number(m[1]), Number(m[2]));
  const out = { streams: 0, mismatches: [] };
  const re = />>\s*stream(\r\n|\n|\r)/g;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    // 이 스트림 사전이 속한 객체: 앞쪽에서 가장 가까운 "N G obj"
    let head = null;
    const before = s.slice(Math.max(0, m.index - 4096), m.index);
    for (const h of before.matchAll(/(\d+)\s+(\d+)\s+obj\b/g)) head = h;
    if (!head) continue;
    const dict = before.slice(head.index);
    const L = /\/Length\s+(\d+)(\s+(\d+)\s+R)?/.exec(dict);
    if (!L) continue;
    const declared = L[2] ? ints.get(Number(L[1])) : Number(L[1]);
    out.streams++;
    const end = s.indexOf('endstream', start);
    let toEndstream = end - start;
    if (s[end - 1] === '\n') toEndstream -= s[end - 2] === '\r' ? 2 : 1;
    else if (s[end - 1] === '\r') toEndstream -= 1;
    const okAt = declared !== undefined && /^(\r\n|\n|\r)?endstream/.test(s.slice(start + declared, start + declared + 11));
    if (!okAt) out.mismatches.push({ obj: Number(head[1]), declared: declared ?? null, toEndstream });
    re.lastIndex = Math.max(re.lastIndex, end + 9);
  }
  return out;
}
