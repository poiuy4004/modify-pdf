// 5단계 B3 과제 17 r2 코퍼스(D27): 지우기를 모두 켠 저장에서, 저장 전 결과(적용만 한 저장)에서 따로 읽은 원래 값(redact-b3-values.mjs)이 바이트 어디에도
// 없어야 한다(appearsAnywhereMany — 날 바이트·풀린 스트림·다시 읽은 객체, 모든 열쇠). 그 값이 지울 주인과 그 딸린 객체 밖(쪽 글 등 — 지우기 대상이 아님)에도
// 있으면 대상에서 빼고 elsewhere 로 출처별로 센다(주인은 딸린 객체까지 — 고침 1 I3). 값은 자식 밖으로 내지 않는다 — 보고에는 출처·해시 앞 12자리만(GC29).
import { PDFName, PDFRef } from "@cantoo/pdf-lib";
import { appearsAnywhereMany, appearsInObjectsMany } from "../../src/engine/test-support/leak-search.ts";
import { openLib } from "./object-pdf.mjs";
import { judgeR2 } from "./redact-b3-checks.mjs";
import { elsewhereByKind, holderKinds } from "./redact-b3-holders.mjs";
import { ownerClosure } from "./redact-b3-owners.mjs";
import { scrubValues, valueHash, valueNeedles } from "./redact-b3-values.mjs";
import { xmpStreamRows } from "./redact-b3-xmp-hash.mjs";

/** 문서마다 판정하는 값 수 상한(바이트 찾기는 문서를 세 번 다시 읽는다 — 값 수와 무관하지만 보고 크기를 묶는다) */
export const VALUES_MAX = 60;

/** 값마다 needle 범위를 붙여 한 번에 찾을 needle 목록을 만든다 */
function flatten(values) {
  const all = [];
  const ranges = values.map((v) => { const ns = valueNeedles(v.value, v.raw); const r = [all.length, all.length + ns.length]; all.push(...ns); return r; });
  return { all, hit: (set, i) => { for (let k = ranges[i][0]; k < ranges[i][1]; k++) if (set.has(k)) return true; return false; } };
}

/** 출처마다 남아도 되는 수(고침 1 I4): 한도(limited)면 끝없음, 아니면 읽지 못한 곳(unreadable) 수까지 — 셈에 든 만큼만(GC17) */
const allowOf = (sources) => Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, v.limited ? Infinity : v.unreadable]));

/** elsewhere 값의 보유 객체 종류를 출처마다 센다(고침 2 N7 — 기록): { 출처: { content, struct, other } } */
async function byKind(bytes, pw, outside, owners, doc) {
  if (outside.length === 0) return {};
  const marks = await elsewhereByKind(bytes, pw, outside, owners, holderKinds(doc));
  const out = {};
  outside.forEach((v, i) => { for (const k of Object.keys(marks[i])) (out[v.source] ??= {})[k] = (out[v.source][k] ?? 0) + 1; });
  return out;
}

/** r2 코퍼스 판정. c: { preBytes(저장 전), password, scrubbed(scrubbedSave 결과), rem(남은 곳 보고 — termList 는 자식 안에서만) } */
export async function corpusR2({ preBytes, password, scrubbed, rem }) {
  const doc = await openLib(preBytes, password);
  const found = scrubValues(doc, rem.termList);
  const values = found.slice(0, VALUES_MAX);
  const pw = password ?? undefined;
  const { all, hit } = flatten(values);
  // 지울 주인과 그 딸린 객체(/AP·/RC·/MK 등 — 고침 1 I3)는 "다른 곳"이 아니다
  const owners = ownerClosure(doc.context, values.flatMap((v) => v.owners));
  const meta = doc.catalog.get(PDFName.of("Metadata"));
  if (meta instanceof PDFRef) owners.add(meta.toString()); // 카탈로그 XMP 는 문서 정보 지우기가 통째로 뺀다(D16 — metaEmpty 로 따로 본다)
  const before = all.length ? await appearsAnywhereMany(preBytes, all, pw) : new Set();
  const elsewhere = all.length ? await appearsInObjectsMany(preBytes, all, pw, (ref) => owners.has(ref.toString())) : new Set();
  const after = all.length ? await appearsAnywhereMany(scrubbed.saved.bytes, all, pw) : new Set();
  const rows = [], other = {}, outside = [];
  values.forEach((v, i) => {
    if (hit(elsewhere, i)) return void (other[v.source] = (other[v.source] ?? 0) + 1, outside.push(v));
    rows.push({ id: `${v.source}:${valueHash(v.value)}`, source: v.source, before: hit(before, i), after: hit(after, i) });
  });
  // 쪽·그림·폼 XMP(값으로 모으지 않음)는 스트림 해시 행으로(최종 고침 T17 M9 잔여)
  rows.push(...(await xmpStreamRows(preBytes, scrubbed.saved.bytes, password, rem.termList)));
  const elsewhereBy = await byKind(preBytes, pw, outside, owners, doc);
  const verdict = judgeR2({ values: rows, allow: allowOf(rem.sources), counts: scrubbed.counts, metaEmpty: scrubbed.metaEmpty, pristine: scrubbed.pristine, offSame: scrubbed.offSame, encrypted: scrubbed.encrypted });
  return { ...verdict, elsewhere: other, elsewhereBy, cut: found.length - values.length };
}
