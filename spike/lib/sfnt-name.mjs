// sfnt(TrueType/OpenType) 바이트에서 name 표를 직접 읽는다(1A-2 Task 4 수정 2차 C).
// @cantoo/fontkit 은 한컴 PDF 에 든 부분집합 글꼴의 name 레코드를 비어 있는 것으로 낸다(records = {} — mois-2025plan-coop 의
// Haansoft Batang·Gulim·MalgunGothic 에서 확인). 그래서 표 구조(OpenType 명세의 name 표 형식 0/1)를 직접 읽는다.
// 글자 해석: 플랫폼 3 인코딩 1·10 과 플랫폼 0 → UTF-16BE, 플랫폼 3 인코딩 5(Wansung)·플랫폼 1 인코딩 3(Korean) → EUC-KR,
// 플랫폼 1 인코딩 0 → latin1, 그 밖 → 16진 문자열 표시. 반환: [{ platform, encoding, language, nameID, text }] 또는 null(표 없음).
const euckr = new TextDecoder('euc-kr');
const utf16be = (b) => { let s = ''; for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]); return s; };

export function readNameTable(bytes) {
  const buf = Buffer.from(bytes);
  if (buf.length < 12) return null;
  const tag = buf.toString('latin1', 0, 4);
  if (!(buf.readUInt32BE(0) === 0x00010000 || tag === 'OTTO' || tag === 'true')) return null; // sfnt 가 아님(맨 CFF 등)
  const numTables = buf.readUInt16BE(4);
  let off = null;
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (rec + 16 > buf.length) return null;
    if (buf.toString('latin1', rec, rec + 4) === 'name') { off = buf.readUInt32BE(rec + 8); break; }
  }
  if (off === null || off + 6 > buf.length) return null;
  const count = buf.readUInt16BE(off + 2), strBase = off + buf.readUInt16BE(off + 4);
  const out = [];
  for (let i = 0; i < count; i++) {
    const r = off + 6 + i * 12;
    if (r + 12 > buf.length) break;
    const platform = buf.readUInt16BE(r), encoding = buf.readUInt16BE(r + 2), language = buf.readUInt16BE(r + 4), nameID = buf.readUInt16BE(r + 6);
    const len = buf.readUInt16BE(r + 8), start = strBase + buf.readUInt16BE(r + 10);
    if (start + len > buf.length) continue;
    const b = buf.subarray(start, start + len);
    let text;
    if (platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10 || encoding === 0))) text = utf16be(b);
    else if ((platform === 3 && encoding === 5) || (platform === 1 && encoding === 3)) text = euckr.decode(platform === 3 ? b.filter((x, k) => !(k % 2 === 0 && x === 0)) : b);
    else if (platform === 1 && encoding === 0) text = b.toString('latin1');
    else text = `<${b.toString('hex').slice(0, 40)}>`;
    out.push({ platform, encoding, language, nameID, text });
  }
  return out;
}

// nameID 별 첫 값(영어·유니코드 레코드 우선). 0 저작권, 1 집안, 6 PostScript, 13 라이선스, 14 라이선스 URL, 16 선호 집안.
export function nameFields(records) {
  if (!records) return null;
  const pick = (id) => {
    const rs = records.filter((r) => r.nameID === id && r.text);
    const pref = rs.find((r) => r.platform === 3 && r.language === 0x409) ?? rs.find((r) => r.platform === 3) ?? rs[0];
    return pref?.text ?? null;
  };
  return { copyright: pick(0), family: pick(16) ?? pick(1), postscript: pick(6), license: pick(13), licenseURL: pick(14), records: records.length };
}
