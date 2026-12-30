// 페이지 내용 명령을 읽고 쓰는 실험용 모듈.
// 손대지 않은 명령은 원문 바이트를 그대로 내보낸다.

const isWs = (c) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0x0c || c === 0x00;
const DELIMS = new Set([...'()<>[]{}/%'].map((ch) => ch.charCodeAt(0)));
const isOctal = (c) => c >= 0x30 && c <= 0x37;

export function parseContent(bytes) {
  const b = bytes;
  const n = b.length;
  let i = 0;
  const latin1 = (s, e) => Buffer.from(b.subarray(s, e)).toString('latin1');

  function skipWs() {
    for (;;) {
      while (i < n && isWs(b[i])) i++;
      if (i < n && b[i] === 0x25) {
        while (i < n && b[i] !== 0x0a && b[i] !== 0x0d) i++;
      } else return;
    }
  }

  function readLiteral() {
    i++; // '('
    let depth = 1;
    const out = [];
    while (i < n) {
      const c = b[i++];
      if (c === 0x5c) {
        const d = b[i++];
        if (d === 0x6e) out.push(10);
        else if (d === 0x72) out.push(13);
        else if (d === 0x74) out.push(9);
        else if (d === 0x62) out.push(8);
        else if (d === 0x66) out.push(12);
        else if (isOctal(d)) {
          let v = d - 0x30;
          for (let k = 0; k < 2 && i < n && isOctal(b[i]); k++) v = v * 8 + (b[i++] - 0x30);
          out.push(v & 0xff);
        } else if (d === 0x0d) {
          if (b[i] === 0x0a) i++; // 줄 이어 쓰기
        } else if (d !== 0x0a) out.push(d);
      } else if (c === 0x28) {
        depth++;
        out.push(c);
      } else if (c === 0x29) {
        depth--;
        if (depth === 0) break;
        out.push(c);
      } else out.push(c);
    }
    return { t: 'str', bytes: Uint8Array.from(out) };
  }

  function readHex() {
    i++; // '<'
    let hex = '';
    while (i < n && b[i] !== 0x3e) {
      if (!isWs(b[i])) hex += String.fromCharCode(b[i]);
      i++;
    }
    i++; // '>'
    if (hex.length % 2) hex += '0';
    return { t: 'str', bytes: Uint8Array.from(Buffer.from(hex, 'hex')) };
  }

  function readDict() {
    const s = i;
    i += 2;
    let depth = 1;
    while (i < n && depth > 0) {
      if (b[i] === 0x3c && b[i + 1] === 0x3c) { depth++; i += 2; }
      else if (b[i] === 0x3e && b[i + 1] === 0x3e) { depth--; i += 2; }
      else if (b[i] === 0x28) readLiteral();
      else i++;
    }
    return { t: 'dict', raw: latin1(s, i) };
  }

  function readValue() {
    const c = b[i];
    if (c === 0x28) return readLiteral();
    if (c === 0x3c && b[i + 1] === 0x3c) return readDict();
    if (c === 0x3c) return readHex();
    if (c === 0x5b) {
      i++;
      const items = [];
      for (;;) {
        skipWs();
        if (i >= n) break;
        if (b[i] === 0x5d) { i++; break; }
        items.push(readValue());
      }
      return { t: 'arr', items };
    }
    if (c === 0x2f) {
      const s = ++i;
      while (i < n && !isWs(b[i]) && !DELIMS.has(b[i])) i++;
      return { t: 'name', v: latin1(s, i) };
    }
    const s = i;
    while (i < n && !isWs(b[i]) && !DELIMS.has(b[i])) i++;
    if (i === s) { i++; return { t: 'op', v: latin1(s, i) }; } // 짝 없는 구분 문자
    const word = latin1(s, i);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) return { t: 'num', v: Number(word), src: word };
    return { t: 'op', v: word };
  }

  // 인라인 이미지: BI 뒤에서 "공백 EI 공백(또는 끝)"을 찾아 거기까지를 원문 그대로 둔다.
  function skipInlineImage() {
    const buf = Buffer.from(b.buffer, b.byteOffset, b.length);
    let j = i;
    for (;;) {
      const k = buf.indexOf('EI', j, 'latin1');
      if (k < 0) { i = n; return; }
      if (isWs(b[k - 1]) && (k + 2 >= n || isWs(b[k + 2]))) { i = k + 2; return; }
      j = k + 2;
    }
  }

  const ops = [];
  let operands = [];
  let opStart = -1;
  for (;;) {
    skipWs();
    if (i >= n) break;
    if (opStart < 0) opStart = i;
    const tok = readValue();
    if (tok.t !== 'op') { operands.push(tok); continue; }
    if (tok.v === 'BI') skipInlineImage();
    ops.push({ op: tok.v, operands, start: opStart, end: i });
    operands = [];
    opStart = -1;
  }
  return { ops, source: b };
}

const fmtNum = (v) => String(Number(v.toFixed(5)));

function writeTok(tok) {
  switch (tok.t) {
    case 'num': return tok.src ?? fmtNum(tok.v);
    case 'name': return `/${tok.v}`;
    case 'str': return `<${Buffer.from(tok.bytes).toString('hex')}>`;
    case 'arr': return `[${tok.items.map(writeTok).join(' ')}]`;
    case 'dict': return tok.raw;
    default: throw new Error(`쓸 수 없는 토큰: ${tok.t}`);
  }
}

export function serializeContent({ ops, source }) {
  const parts = [];
  let prevEnd = 0;
  for (const op of ops) {
    const original = op.start !== undefined;
    if (original && !op.dirty && !op.removed) {
      parts.push(source.subarray(prevEnd, op.end));
      prevEnd = op.end;
      continue;
    }
    if (original) {
      parts.push(source.subarray(prevEnd, op.start));
      prevEnd = op.end;
    }
    if (!op.removed) {
      // Task 6: 새 명령이 손대지 않은 원래 명령 바로 뒤에 오면 앞 글자와 붙지 않게 줄바꿈을 넣는다(예: "BT" + "1 0 Td").
      const prev = parts.at(-1);
      const sep = prev?.length && !isWs(prev[prev.length - 1]) && !DELIMS.has(prev[prev.length - 1]) ? '\n' : '';
      const text = [...op.operands.map(writeTok), op.op].join(' ');
      // Task 6 수정 1차 F: 수정 전(4eddc74) 직렬화기가 두 토큰을 붙여 썼을 자리를 기록한다(조사용, 기본은 꺼짐).
      if (sep && globalThis.__serializeGlueLog) globalThis.__serializeGlueLog.push({ prevTail: prev.subarray(Math.max(0, prev.length - 24)).toString('latin1'), next: text.slice(0, 24) });
      parts.push(Buffer.from(`${sep}${text}\n`, 'latin1'));
    }
  }
  parts.push(source.subarray(prevEnd));
  return Buffer.concat(parts);
}
