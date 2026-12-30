// sfnt(TrueType/OpenType) 바이트에서 OS/2 표의 fsType(글꼴 삽입 허용 표시)을 직접 읽는다(4단계 선행 측정 M3).
// 근거: OpenType 명세 OS/2 표(learn.microsoft.com/typography/opentype/spec/os2, 2026-12-21 확인) — fsType 은 표 시작에서 8바이트 뒤
// uint16. 0–3 비트가 사용 권한(0 설치 가능, 2 제한, 4 미리보기·인쇄, 8 편집 가능), 8 비트 부분 집합 금지, 9 비트 비트맵만.
// 판 0~1 은 4~15 비트를 무시하고, 판 0~2 는 0~3 비트가 여럿이면 덜 제한적인 것이 앞선다. 판 3 이상은 여럿이면 규격 위반이다.
// .ttc(ttcf) 는 얼굴마다 sfnt 머리가 따로 있고, 표 오프셋은 파일 시작 기준이다.

// 얼굴마다 sfnt 머리의 오프셋. sfnt 가 아니면 [].
export function sfntFaceOffsets(bytes) {
  const b = Buffer.from(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength ?? bytes.length);
  if (b.length < 12) return [];
  const tag = b.toString('latin1', 0, 4);
  if (tag === 'ttcf') {
    const n = b.readUInt32BE(8);
    if (12 + 4 * n > b.length) return [];
    return Array.from({ length: n }, (_, i) => b.readUInt32BE(12 + 4 * i));
  }
  if (b.readUInt32BE(0) === 0x00010000 || tag === 'OTTO' || tag === 'true') return [0];
  return [];
}

// { raw, version } 또는 null(sfnt 아님·OS/2 없음·잘림).
export function readFsType(bytes, faceIndex = 0) {
  const b = Buffer.from(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength ?? bytes.length);
  const off = sfntFaceOffsets(b)[faceIndex];
  if (off === undefined || off + 12 > b.length) return null;
  const numTables = b.readUInt16BE(off + 4);
  for (let i = 0; i < numTables; i++) {
    const rec = off + 12 + i * 16;
    if (rec + 16 > b.length) return null;
    if (b.toString('latin1', rec, rec + 4) !== 'OS/2') continue;
    const t = b.readUInt32BE(rec + 8);
    if (t + 10 > b.length) return null;
    return { raw: b.readUInt16BE(t + 8), version: b.readUInt16BE(t) };
  }
  return null;
}

// 사용 권한 갈래와 "편집한 문서에 부분 집합으로 넣고 저장해도 되는가"(embedForEdit).
// 여러 비트: 판 0~2 는 명세대로 덜 제한적인 것, 판 3 이상은 규격 위반이므로 이 측정에서는 **가장 제한적인 것**으로 본다(보수적 선택 —
// 명세는 "어떤 프로그램은 덜 제한적인 것으로 본다"고만 적는다). 0 비트(예약)는 무시한다.
export function describeFsType(raw, version) {
  const usageBits = raw & 0x000e;
  const multipleBits = [2, 4, 8].filter((m) => usageBits & m).length > 1;
  const order = ['installable', 'editable', 'preview-print', 'restricted']; // 덜 제한적 → 더 제한적
  const kinds = [];
  if (usageBits === 0) kinds.push('installable');
  if (usageBits & 8) kinds.push('editable');
  if (usageBits & 4) kinds.push('preview-print');
  if (usageBits & 2) kinds.push('restricted');
  kinds.sort((a, c) => order.indexOf(a) - order.indexOf(c));
  const usage = multipleBits && version >= 3 ? kinds.at(-1) : kinds[0];
  const high = version >= 2;
  const noSubsetting = high && (raw & 0x0100) !== 0;
  const bitmapOnly = high && (raw & 0x0200) !== 0;
  const embedForEdit = (usage === 'installable' || usage === 'editable') && !noSubsetting && !bitmapOnly;
  return { usage, noSubsetting, bitmapOnly, multipleBits, embedForEdit };
}
