// M2.4·M2.6 자식 프로세스(문서 하나): 원 폰트 파일을 구한 실제 문서에서 새 글자 넣기와 글자 수가 바뀌는 수정을 잰다.
// 낱말(측정 전 고정): 그 문서의 A3″ 표본 낱말이 있는 쪽마다 width-retype.mjs candidateWords 의 후보 가운데,
//   첫 글자 폰트의 파일을 찾았고(m2-fonts.mjs) 폭 확인을 통과한 낱말을 쪽·줄 순서로 문서당 PER_DOC 개까지.
// 편집(낱말 가운데 글자 = 순번 ⌊n/2⌋):
//   sub  그 글자를 문서 조각에 없는 글자로(같은 글자 수 → ⓑ 원점 유지 또는 ⓒ)    subCtl 양성 대조: 새 글자 명령을 0.25em 옮김
//   ins  그 글자 뒤에 조각에 없는 글자를 끼움(글자 수 +1, 새 조각 + ⓒ)             dup 그 글자를 겹침(+1, 새 조각 없음)   del 그 글자를 뺌(−1)
//   p3   양성 대조(문서당 둘): sub 를 옛 내용 스트림을 남긴 채 저장 → 잔여물 판정이 잡아야 함
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { isChild, runChild } from '../exp2/lib/child.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { extractRuns, pageView } from '../lib/text-run.mjs';
import { flatGlyphs, isBlank } from '../lib/edit-width.mjs';
import { encodableChars, runGlyphBytes } from '../lib/edit-same-code.mjs';
import { candidateWords } from '../lib/width-retype.mjs';
import { openFace, checkFontFile, faceHas } from '../lib/unified-font.mjs';
import { pageCtx, makeOriginal, judge, shiftOp } from './m1-edit-steps.mjs';
import { fontSourceFor, psNameOf } from './m2-fonts.mjs';
import { editFile } from './m2-file-edit.mjs';
import { judgeShift } from './m2-newglyph-judge.mjs';

const PER_DOC = 15, P3_PER_DOC = 2;
const HANGUL = [...'이다의는을에가한하고로서지도기리사대어자시아수인정제과들해전성부나일조용장보상위그동국원주소구화경학여세모민'];
const LATIN = [...'etaoinshrdlucmfwypvbgkqjxzETAOINSHRDLUCMFWYPVBGKQJXZ0123456789'];

// 조각에 없고 폰트 파일에는 있는 첫 글자(가운데 글자와 같은 갈래의 고정 목록에서)
function absentChar(font, face, like) {
  const have = font.decode ? encodableChars(font).ok : new Map();
  return (/[가-힣]/.test(like) ? HANGUL : LATIN).find((ch) => !have.has(ch) && faceHas(face, ch) && ch !== like) ?? null;
}

function pickWords(doc, pages) {
  const out = [];
  for (const p of pages) {
    const c = pageCtx(doc, p);
    for (const w of candidateWords(c.runs)) {
      if (out.length >= PER_DOC) return out;
      const info = c.fonts.get(w.glyphs[0].run.font), src = fontSourceFor(info);
      if (!src || !checkFontFile(openFace(src), w.glyphs, c.fonts).ok) continue;
      out.push({ page: p, key: w.glyphs.map((g) => `${g.ri}:${g.gi}`).join(','), text: w.glyphs.map((g) => g.text).join(''), followers: w.followers.map((g) => `${g.ri}:${g.gi}`), ps: psNameOf(info), where: src.where });
    }
  }
  return out;
}

const oldPat = (base, gl) => { const g = gl[gl.length >> 1], run = g.run; return [{ pat: Buffer.concat(runGlyphBytes(base.parsed.ops[run.opIndex], base.fonts.get(run.font)).filter((_, i) => gl.some((x) => x.ri === g.ri && x.gi === i)).map((b) => Buffer.from(b))), k: 1 }]; };

async function variant(env, w, kind) {
  const { buf, orig, tmp, doc } = env;
  const base = pageCtx(doc, w.page);
  const by = new Map(base.G.map((g) => [`${g.ri}:${g.gi}`, g]));
  const gl = w.key.split(',').map((k) => by.get(k)), mid = gl.length >> 1;
  const info = base.fonts.get(gl[0].run.font), src = fontSourceFor(info);
  const abs = absentChar(info, openFace(src), gl[mid].text);
  if (!abs && kind !== 'dup' && kind !== 'del') return { outcome: 'skipped', why: '조각에 없는 글자를 고르지 못함' };
  const t = gl.map((g) => g.text);
  const chars = kind === 'sub' || kind === 'subCtl' || kind === 'p3' ? t.map((c, i) => (i === mid ? abs : c)) : kind === 'ins' ? [...t.slice(0, mid + 1), abs, ...t.slice(mid + 1)] : kind === 'dup' ? [...t.slice(0, mid + 1), t[mid], ...t.slice(mid + 1)] : [...t.slice(0, mid), ...t.slice(mid + 1)];
  const out = tmp(kind);
  let e;
  try { e = await editFile({ buf, out, pageIndex: w.page - 1, span: () => gl.map((g) => ({ runIndex: g.ri, glyphIndex: g.gi })), replace: chars.join(''), font: src, deleteOld: kind !== 'p3' }); } catch (err) {
    return err.code ? { outcome: 'refused', code: err.code, detail: String(err.detail ?? '').slice(0, 120) } : { outcome: 'error', detail: String(err.stack ?? err).split('\n').slice(0, 2).join(' ') };
  }
  const row = { outcome: 'edited', to: chars.join(''), abs, path: e.res.path, flags: e.res.flags, newFont: e.res.newFont?.kind ?? null, ms: e.ms, shiftPt: e.res.report.shiftPt ?? 0, justify: e.res.justify?.kind ?? null, oldAlign: e.res.report.alignment ?? null,
    overPt: e.res.justify?.R != null && e.res.report.segmentEndAfter != null ? e.res.report.segmentEndAfter - e.res.justify.R : null, slackPt: e.res.justify?.slack ?? null };
  let bytes = e.bytes;
  if (kind === 'subCtl') {
    const p = parseContent(bytes), runs = extractRuns(p.ops, e.ctx.fonts), G = flatGlyphs(runs);
    const k = base.G.indexOf(gl[mid]);
    row.ctlApplied = G.length === base.G.length && shiftOp(p, G[k].run);
    bytes = Buffer.from(serializeContent(p));
  }
  if (chars.length === gl.length) Object.assign(row, { j: await judge({ orig, path: out, pageNo: w.page, base, gl, chars, bytes, fonts: e.ctx.fonts, oldPats: oldPat(base, gl), view: pageView(base.page), skipRender: kind === 'subCtl' }) });
  else row.j = await judgeShift({ orig, out, w, base, gl, chars, e, mid, view: pageView(base.page) });
  rmSync(out, { force: true });
  return row;
}

export async function newGlyphJob(job) {
  const srcPath = join(job.publicDir, job.file), buf = readFileSync(srcPath);
  const doc = await PDFDocument.load(buf);
  const tmpDir = join(job.tmpDir, job.file);
  const env = { buf, doc, orig: makeOriginal(srcPath, buf, tmpDir) };
  const rows = [];
  for (const [wi, w] of pickWords(doc, job.pages).entries()) {
    env.tmp = (t) => join(tmpDir, `${wi}.${t}.pdf`);
    const row = { file: job.file, family: job.family, page: w.page, text: w.text, ps: w.ps, where: w.where };
    for (const kind of ['sub', 'subCtl', 'ins', 'dup', 'del', ...(wi < P3_PER_DOC ? ['p3'] : [])]) row[kind] = await variant(env, w, kind);
    rows.push(row);
  }
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(dirname(job.outPath), { recursive: true });
  writeFileSync(job.outPath, JSON.stringify({ file: job.file, family: job.family, rows }));
  return { summary: { words: rows.length, sub: rows.filter((r) => r.sub.outcome === 'edited').length, ins: rows.filter((r) => r.ins.outcome === 'edited').length, dup: rows.filter((r) => r.dup.outcome === 'edited').length, del: rows.filter((r) => r.del.outcome === 'edited').length, errors: rows.filter((r) => ['sub', 'ins', 'dup', 'del'].some((k) => r[k].outcome === 'error')).length } };
}

if (isChild()) runChild(newGlyphJob);
