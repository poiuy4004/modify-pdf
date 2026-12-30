// poppler pdffonts 출력과 조사 코드(survey.mjs)의 글꼴 칸을 글꼴 객체 단위로 대조한다(1A-2 Task 4 수정 1차 E).
// 칸: 종류(type) · 내장(emb) · 부분집합(sub) · ToUnicode(uni). pdffonts 의 열 폭은 머리 아래 '---' 줄로 정한다.
// 이름에 비 ASCII 바이트가 있을 수 있으므로 출력을 latin1(1바이트 = 1글자)로 읽어 바이트 위치로 자른다.
import { spawnSync } from 'node:child_process';
import { TOOL_TIMEOUT_MS } from './render.mjs';

// pdffonts -l lastPage 결과 행: { name, type, encoding, emb, sub, uni, obj: 'n g R' | null }. 실패하면 { error }.
export function pdfFontsTable(path, lastPage = 20) {
  const r = spawnSync('pdffonts', ['-l', String(lastPage), path], { encoding: 'latin1', timeout: TOOL_TIMEOUT_MS });
  if (r.error) return { error: String(r.error.message ?? r.error) };
  if (r.status !== 0) return { error: `pdffonts 종료 ${r.status}: ${(r.stderr ?? '').trim().split('\n').slice(-1)[0]}` };
  const lines = r.stdout.split('\n');
  const dash = lines.findIndex((l) => /^-+ -+/.test(l));
  if (dash < 0) return { rows: [] };
  const cols = [];
  for (const m of lines[dash].matchAll(/-+/g)) cols.push([m.index, m.index + m[0].length]);
  const cut = (l, k) => l.slice(cols[k][0], k + 1 < cols.length ? cols[k + 1][0] : undefined).trim();
  const rows = lines.slice(dash + 1).filter((l) => l.trim()).map((l) => {
    const [num, gen] = cut(l, 6).split(/\s+/).map(Number);
    return { name: cut(l, 0), type: cut(l, 1), encoding: cut(l, 2), emb: cut(l, 3) === 'yes', sub: cut(l, 4) === 'yes', uni: cut(l, 5) === 'yes', obj: num > 0 ? `${num} ${gen} R` : null };
  });
  return { rows };
}

// 종류를 굵은 갈래로: Type3 / TrueType / Type1 / CID2(CID TrueType) / CID0(CID Type 0·0C).
export function pdffontsClass(type) {
  if (/^Type 3/.test(type)) return 'Type3';
  if (/^CID TrueType/.test(type)) return 'CID2';
  if (/^CID Type 0/.test(type)) return 'CID0';
  if (/^TrueType/.test(type)) return 'TrueType';
  if (/^Type 1/.test(type)) return 'Type1';
  return `?${type}`;
}
export function surveyClass(f) {
  if (f.subtype === 'Type0') return f.descendantSubtype === 'CIDFontType2' ? 'CID2' : f.descendantSubtype === 'CIDFontType0' ? 'CID0' : `?Type0/${f.descendantSubtype}`;
  if (f.subtype === 'MMType1') return 'Type1';
  return f.subtype;
}

// fonts: survey.fonts(열쇠 'n g R' 또는 '직접#n'). 반환 { compared, fieldMismatch: [{ obj, field, ours, theirs }], onlyPdffonts, onlySurvey }.
// 직접 객체 글꼴(번호 없음)은 짝을 지을 수 없어 따로 센다(onlySurvey 에 넣지 않음).
export function compareFonts(fonts, rows) {
  const theirs = new Map(rows.filter((r) => r.obj).map((r) => [r.obj, r]));
  const fieldMismatch = [], onlySurvey = [];
  let compared = 0;
  for (const [key, f] of Object.entries(fonts)) {
    if (!/ R$/.test(key)) continue;
    const t = theirs.get(key);
    if (!t) { onlySurvey.push(key); continue; }
    compared++;
    const pairs = [['type', surveyClass(f), pdffontsClass(t.type)], ['emb', !!f.embedded, t.emb], ['sub', !!f.subset, t.sub], ['uni', f.toUnicode === 'stream', t.uni]];
    for (const [field, ours, th] of pairs) if (ours !== th) fieldMismatch.push({ obj: key, field, ours, theirs: th, name: t.name });
  }
  const onlyPdffonts = [...theirs.keys()].filter((k) => !(k in fonts));
  return { compared, fieldMismatch, onlyPdffonts, onlySurvey, directOnly: Object.keys(fonts).filter((k) => !/ R$/.test(k)).length, pdffontsNoObj: rows.filter((r) => !r.obj).length };
}
