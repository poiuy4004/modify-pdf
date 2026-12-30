// M3 1번·4번: 표본 58개 + fixture + 이번에 만든 문서의 글꼴 이름을 만든 프로그램별로 모으고, (ⓐ) 이 PC 에 같은 이름의 글꼴이 있는가
// (ⓑ) 저장소 public/fonts/ 의 다섯 글꼴과 같은가, 그리고 내장 글꼴·이 PC 시스템 글꼴의 OS/2 fsType 분포를 낸다.
// 사용: cd spike && node exp4/m3-names.mjs
// 입력: 표본은 앞선 조사(exp13b results.json 의 fontRows — 보이는 글자에 쓰인 글꼴, 앞 20쪽)를 목록으로 쓰고, 내장 프로그램은 PDF 를 다시
// 열어 읽는다(문서마다 자식 프로세스, RSS 상한 4GiB). fixture·새 문서는 첫 쪽의 글꼴을 직접 읽는다.
// 출력: spike/out/exp4/m3/names.json, 콘솔 표. 기록의 경로는 홈 아래를 ~ 로 바꾼다.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { PDFName, PDFDict, PDFArray, PDFStream, PDFRef } from '@cantoo/pdf-lib';
import { ROOT, OUT_DIR } from '../lib/targets.mjs';
import { inChild, isChild, runChild } from '../exp2/lib/child.mjs';
import { loadPdf, decodeStream } from '../lib/pdf-io.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { fontDisplayName } from '../lib/font-names.mjs';
import { classifyFontAll } from '../lib/font-licence.mjs';
import { readNameTable, nameFields } from '../lib/sfnt-name.mjs';
import { readFsType, describeFsType, sfntFaceOffsets } from '../lib/sfnt-os2.mjs';
import { listSystemFaces, matchFontName, normFontName, tildePath } from '../lib/sys-font-index.mjs';

const N = (s) => PDFName.of(s);
const look = (ctx, o) => (o instanceof PDFRef ? ctx.lookup(o) : o);
const dictOf = (o) => (o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null);

// 폰트 사전 → 내장 프로그램 바이트(없으면 null)와 FontFile 종류.
function fontProgramOf(ctx, dict) {
  let desc = dictOf(look(ctx, dict.get(N('FontDescriptor'))));
  if (look(ctx, dict.get(N('Subtype')))?.decodeText?.() === 'Type0') {
    const ds = look(ctx, dict.get(N('DescendantFonts')));
    desc = dictOf(look(ctx, dictOf(look(ctx, ds instanceof PDFArray ? ds.get(0) : null))?.get(N('FontDescriptor'))));
  }
  const key = desc && ['FontFile', 'FontFile2', 'FontFile3'].find((k) => desc.has(N(k)));
  if (!key) return { key: null, bytes: null };
  return { key, bytes: Buffer.from(decodeStream(look(ctx, desc.get(N(key))))) };
}

// 자식: job = { pdf, refs?: ['n g R'] } — refs 가 없으면 첫 쪽 글꼴 전부.
async function childMain(job) {
  const doc = await loadPdf(job.pdf, { ignoreEncryption: true });
  const ctx = doc.context;
  const targets = job.refs
    ? job.refs.map((k) => { const m = /^(\d+) (\d+) R$/.exec(k); return { key: k, dict: m ? dictOf(ctx.lookup(PDFRef.of(+m[1], +m[2]))) : null }; })
    : [...pageFonts(doc.getPage(0)).values()].map((i) => ({ key: i.ref?.toString?.() ?? i.resName, dict: dictOf(ctx.lookup(i.ref)), name: i.fontName, subtype: i.subtype }));
  const out = [];
  for (const t of targets) {
    if (!t.dict) { out.push({ key: t.key, error: '사전 없음' }); continue; }
    const subtype = look(ctx, t.dict.get(N('Subtype')))?.decodeText?.() ?? null;
    const base = look(ctx, t.dict.get(N('BaseFont')))?.decodeText?.() ?? t.name ?? null;
    const { key, bytes } = subtype === 'Type3' ? { key: null, bytes: null } : fontProgramOf(ctx, t.dict);
    const row = { key: t.key, subtype, name: base, display: base ? fontDisplayName(base) : null, fontFileKey: key, embedded: !!bytes };
    if (bytes) {
      const fs = readFsType(bytes);
      row.fsType = fs ? { ...fs, ...describeFsType(fs.raw, fs.version) } : null; // null = sfnt 아님(맨 CFF·Type 1) 또는 OS/2 없음
      const nt = nameFields(readNameTable(bytes));
      row.nameTable = nt ? { family: nt.family, postscript: nt.postscript } : null;
      row.programKind = sfntFaceOffsets(bytes).length ? 'sfnt' : 'sfnt 아님'; // 아니면 맨 CFF(FontFile3)·Type 1(FontFile)
    }
    out.push(row);
  }
  return { fonts: out };
}

if (isChild()) runChild(childMain);
else {
  const dir = join(OUT_DIR, 'exp4/m3');
  mkdirSync(dir, { recursive: true });
  // ---- 이 PC 의 글꼴: fc-list(얼굴) + system_profiler(파일·얼굴 이름, 교차 확인) ----
  const faces = listSystemFaces();
  let sp = null;
  try {
    const j = JSON.parse(execFileSync('system_profiler', ['-json', 'SPFontsDataType'], { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 120_000 }));
    sp = j.SPFontsDataType.flatMap((f) => (f.typefaces ?? []).map((t) => ({ ps: t._name, family: t.family, file: tildePath(f.path), embeddable: t.embeddable, copyProtected: t.copy_protected })));
  } catch (e) { sp = { error: String(e.message).slice(0, 200) }; }
  const spPs = new Set(Array.isArray(sp) ? sp.map((t) => normFontName(t.ps)) : []);
  // 맑은 고딕·한컴·굴림·바탕 등이 이 PC 에 있는지(조정자 확인을 다시 확인)
  const COMMERCIAL = /malgun|맑은|gulim|굴림|batang|바탕|dotum|돋움|gungsuh|hancom|한컴|함초롬|hcr|haansoft|휴먼|^hy|^h2/i;
  const commercialHere = {
    fcList: faces.filter((f) => COMMERCIAL.test(f.ps) || f.families.some((x) => COMMERCIAL.test(x))).map((f) => `${f.ps}(${tildePath(f.file)})`),
    systemProfiler: Array.isArray(sp) ? sp.filter((t) => COMMERCIAL.test(t.ps ?? '') || COMMERCIAL.test(t.family ?? '')).map((t) => `${t.ps}/${t.family}(${t.file})`) : sp,
  };
  // ---- public/fonts 다섯 ----
  const pubDir = join(ROOT, 'public/fonts');
  const pub = readdirSync(pubDir).filter((f) => /\.(otf|ttf)$/.test(f)).map((f) => { const nt = nameFields(readNameTable(readFileSync(join(pubDir, f)))); return { file: f, ps: nt.postscript, family: nt.family }; });
  const pubMatch = (name) => pub.filter((p) => normFontName(p.ps) === normFontName(name) || normFontName(p.family) === normFontName(String(name).replace(/^[A-Z]{6}\+/, '').replace(/[-,].*$/, ''))).map((p) => p.file);

  // ---- 문서 목록 ----
  const exp13b = JSON.parse(readFileSync(join(OUT_DIR, 'exp13b/results.json'), 'utf8'));
  const byFile = {};
  for (const r of exp13b.fontRows.filter((x) => x.usedVisible)) (byFile[r.file] ??= { family: r.producerFamily, rows: [] }).rows.push(r);
  const jobs = Object.entries(byFile).map(([file, v]) => ({ id: file, group: v.family, pdf: join(ROOT, 'samples/public', file), refs: v.rows.map((r) => r.key), prior: v.rows }));
  const fx = (sub, pred) => readdirSync(join(ROOT, sub)).filter((f) => f.endsWith('.pdf') && pred(f)).map((f) => ({ id: `${sub.split('/').pop()}/${f}`, group: sub.includes('exp4') ? 'M3 새 문서(이 PC 시스템 글꼴)' : 'fixture', pdf: join(ROOT, sub, f) }));
  jobs.push(...fx('spike/fixtures/pdf', (f) => !/-(new|swap|open|restricted)\.pdf$/.test(f)), ...fx('spike/fixtures/pdf3', (f) => !f.endsWith('-new.pdf')), ...fx('spike/fixtures/pdf4', (f) => !f.endsWith('-new.pdf')));
  if (existsSync(join(OUT_DIR, 'exp4/m3/docs'))) jobs.push(...fx('spike/out/exp4/m3/docs', (f) => !f.endsWith('-new.pdf')));

  const docs = [];
  for (const j of jobs) {
    const r = await inChild(new URL(import.meta.url).href, { pdf: j.pdf, refs: j.refs }, { timeoutMs: 180_000 });
    const fonts = (r.fonts ?? []).map((f) => {
      const prior = j.prior?.find((p) => p.key === f.key);
      const nm = f.display ?? prior?.display ?? null;
      const m = nm ? matchFontName(nm, faces) : { ps: [], family: [] };
      const lic = prior ? { family: prior.family, licence: prior.licence } : classifyFontAll([nm, f.nameTable?.family]);
      return { ...f, display: nm, licenceFamily: lic.family, licence: lic.licence, here: { ps: [...new Set(m.ps.map((x) => x.ps))], family: [...new Set(m.family.map((x) => x.families[0]))], systemProfilerPs: nm ? spPs.has(normFontName(nm)) : false }, publicFonts: nm ? pubMatch(nm) : [] };
    });
    docs.push({ id: j.id, group: j.group, error: r.error ?? null, fonts });
  }

  // ---- 문서별 덮임: 보이는 글자의 내장 글꼴(Type 3 제외·표준 14 제외)이 모두 이 PC 에 PS 이름으로 있는가 ----
  const docCover = docs.map((d) => {
    const fs = d.fonts.filter((f) => f.subtype !== 'Type3' && f.licence !== '표준 14');
    const t3 = d.fonts.filter((f) => f.subtype === 'Type3').length;
    const psAll = fs.length > 0 && t3 === 0 && fs.every((f) => f.here.ps.length);
    const famAll = fs.length > 0 && t3 === 0 && fs.every((f) => f.here.ps.length || f.here.family.length);
    const pubAny = d.fonts.some((f) => f.publicFonts.length);
    return { id: d.id, group: d.group, fonts: d.fonts.length, type3: t3, psAll, famAll, psSome: fs.some((f) => f.here.ps.length), pubAny };
  });
  const byGroup = {};
  for (const c of docCover) { const g = (byGroup[c.group] ??= { docs: 0, psAll: 0, famAll: 0, psSome: 0, pubAny: 0, withType3: 0 }); g.docs++; for (const k of ['psAll', 'famAll', 'psSome', 'pubAny']) if (c[k]) g[k]++; if (c.type3) g.withType3++; }

  // ---- 글꼴 이름 표(만든 프로그램 × 표시 이름) ----
  const nameTable = {};
  for (const d of docs) for (const f of d.fonts) {
    const k = `${d.group}|${f.subtype === 'Type3' ? `(Type 3) ${f.display ?? '이름 없음'}` : f.display}`;
    const e = (nameTable[k] ??= { group: d.group, name: f.subtype === 'Type3' ? `(Type 3) ${f.display ?? '이름 없음'}` : f.display, licence: f.licence, docs: new Set(), herePs: f.here.ps, hereFamily: f.here.family, publicFonts: f.publicFonts, fsType: {} });
    e.docs.add(d.id);
    const u = f.fsType ? `${f.fsType.usage}${f.fsType.noSubsetting ? '+noSubset' : ''}${f.fsType.bitmapOnly ? '+bitmapOnly' : ''}` : f.embedded ? 'OS/2 없음(맨 CFF·Type 1·이름표 없는 부분집합 등)' : f.subtype === 'Type3' ? 'Type 3' : '비내장';
    e.fsType[u] = (e.fsType[u] ?? 0) + 1;
  }
  const names = Object.values(nameTable).map((e) => ({ ...e, docs: e.docs.size })).sort((a, b) => a.group.localeCompare(b.group) || b.docs - a.docs);

  // ---- fsType 분포: 내장 글꼴(글꼴 객체 단위)과 이 PC 시스템 글꼴(얼굴 단위, 한국어 얼굴 따로) ----
  const tallyFs = (list) => list.reduce((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {});
  const embFs = tallyFs(docs.flatMap((d) => d.fonts.filter((f) => f.embedded).map((f) => `${d.group === 'fixture' || d.group.startsWith('M3') ? '시험 문서' : '표본'}|${f.fsType ? `${f.fsType.usage}${f.fsType.noSubsetting ? '+noSubset' : ''}${f.fsType.bitmapOnly ? '+bitmapOnly' : ''}(raw 0x${f.fsType.raw.toString(16)})` : 'OS/2 없음'}`)));
  const embFsByGroup = tallyFs(docs.flatMap((d) => d.fonts.filter((f) => f.embedded).map((f) => `${d.group}|${f.fsType ? f.fsType.usage : 'OS/2 없음'}`)));
  // fc-list 는 가변 글꼴의 이름 있는 인스턴스를 index = (인스턴스 << 16) | 얼굴 로 따로 낸다(이 PC 에서 1,824줄). fsType 은 얼굴 단위라
  // 아래 16비트(얼굴 번호)로 묶어 파일 × 얼굴마다 한 번만 센다.
  const faceKey = (file, index) => `${file}\t${Number(index) & 0xffff}`;
  const koFaces = new Set(execFileSync('fc-list', [':lang=ko', '-f', '%{file}\t%{index}\n'], { encoding: 'utf8' }).split('\n').filter(Boolean).map((l) => faceKey(...l.split('\t'))));
  const uniqFaces = [...new Map(faces.map((f) => [faceKey(f.file, f.index), f])).values()];
  const fileCache = new Map();
  const sysFs = uniqFaces.map((f) => {
    let fs = null;
    try { if (!fileCache.has(f.file)) { fileCache.clear(); fileCache.set(f.file, readFileSync(f.file)); } fs = readFsType(fileCache.get(f.file), f.index & 0xffff); } catch { /* 읽지 못함 */ }
    const d = fs ? describeFsType(fs.raw, fs.version) : null;
    return { ps: f.ps, ko: koFaces.has(faceKey(f.file, f.index)), key: d ? `${d.usage}${d.noSubsetting ? '+noSubset' : ''}${d.bitmapOnly ? '+bitmapOnly' : ''}` : 'OS/2 없음·sfnt 아님', embedForEdit: d?.embedForEdit ?? null };
  });
  const sysFsAll = tallyFs(sysFs.map((s) => s.key)), sysFsKo = tallyFs(sysFs.filter((s) => s.ko).map((s) => s.key));
  const sysNotEditable = sysFs.filter((s) => s.ko && s.embedForEdit === false).map((s) => `${s.ps}(${s.key})`);

  const out = { at: new Date().toISOString(), commercialHere, systemFaces: faces.length, systemFacesUnique: uniqFaces.length, systemFiles: new Set(faces.map((f) => f.file)).size, systemProfilerFaces: Array.isArray(sp) ? sp.length : sp, publicFonts: pub, byGroup, docCover, names, embFs, embFsByGroup, sysFsAll, sysFsKo, sysKoNotEditable: sysNotEditable, docs };
  writeFileSync(join(dir, 'names.json'), JSON.stringify(out, null, 1));
  console.log('상용 한글 글꼴(맑은 고딕·한컴·굴림·바탕 등) 이 PC:', JSON.stringify(commercialHere));
  console.log(`이 PC 글꼴: fc-list 얼굴 ${faces.length}(파일 ${out.systemFiles}), system_profiler 얼굴 ${out.systemProfilerFaces}`);
  console.log('public/fonts:', pub.map((p) => `${p.ps}(${p.family})`).join(', '));
  console.log('\n만든 프로그램별 덮임(문서 수): 모든 보이는 내장 글꼴이 이 PC 에 PS 이름으로 / 집안 이름까지 / 하나라도 PS 이름 / public/fonts 와 같은 이름 하나라도 / Type 3 있음');
  for (const [g, v] of Object.entries(byGroup)) console.log(`  ${g.padEnd(34)} 문서 ${v.docs}  PS 전부 ${v.psAll}  집안까지 ${v.famAll}  PS 하나라도 ${v.psSome}  public ${v.pubAny}  Type3 ${v.withType3}`);
  console.log('\n글꼴 이름(만든 프로그램 | 이름 | 배포 조건 | 문서 수 | 이 PC PS | 이 PC 집안 | public/fonts | fsType):');
  for (const n of names) console.log(`  ${n.group} | ${n.name} | ${n.licence} | ${n.docs} | ${n.herePs.join(',') || '-'} | ${n.hereFamily.join(',') || '-'} | ${n.publicFonts.join(',') || '-'} | ${JSON.stringify(n.fsType)}`);
  console.log('\n내장 글꼴 fsType:', JSON.stringify(embFs, null, 1));
  console.log('이 PC 시스템 글꼴 fsType(얼굴):', JSON.stringify(sysFsAll), '\n  그중 한국어 얼굴:', JSON.stringify(sysFsKo), '\n  한국어 얼굴 중 편집 문서에 넣기 불가:', sysNotEditable.join(', ') || '없음');
}
