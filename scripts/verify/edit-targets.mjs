// 편집 열 검증의 targets 기준(최종 검토 I3): 결과의 링크·책갈피·이름 있는 목적지가 결과 안의 쪽을 가리키고, 지운 쪽을 가리키던 것은
// 남지 않는다. 기대 값은 원본에서 만든다 — 바탕의 책갈피(펼친 차례)와 이름 있는 목적지 가운데 지운 쪽을 가리키지 않는 것이 결과와 같고,
// 결과의 쪽마다 링크 대상이 "원본 그 쪽의 링크 가운데 남은 쪽을 가리키던 것을 결과 자리로 옮긴 것"과 같다(끼워 넣은 쪽끼리는 같은 사본 안에서).
// 원본에서 이미 풀리지 않던 목적지(-1)는 바탕 쪽이면 무엇이든 받아들이고, 끼워 넣은 쪽이면 빠져도 남아도 된다.
import { destPage, namedDests, outline, pageIndexOf, pageLinks } from "./pdf-dests.mjs";

/** destPage 값 → 원본 쪽 번호(null·-1 은 그대로, 정수 쪽 번호 -2-n 은 n) */
const target = (p) => (p === null || p === -1 ? p : p <= -2 ? -2 - p : p);
const MAX_PROBLEMS = 6;

/** 원본 문서 하나의 읽기 묶음(한 번만 만든다) */
function reader(pdf) {
  const refs = pdf.getPages().map((p) => p.ref);
  const index = pageIndexOf(refs);
  const names = namedDests(pdf);
  return { pdf, refs, index, names };
}

function checkBaseLists(base, kept, pos, result, problems) {
  const gone = (p) => { const t = target(p); return t !== null && t >= 0 && !kept.has(t); };
  const want = outline(base.pdf, base.index, base.names).filter((x) => !gone(x.page));
  const got = outline(result.pdf, result.index, result.names);
  if (want.map((x) => x.title).join() !== got.map((x) => x.title).join()) problems.push(`책갈피 제목 열이 다름(기대 ${want.length}개, 결과 ${got.length}개)`);
  else want.forEach((x, i) => {
    const t = target(x.page);
    const w = t === null || t === -1 ? t : pos.get(t);
    const g = target(got[i].page);
    if (w !== g && !(w === -1 && g === null)) problems.push(`책갈피 ${i + 1}번 대상: 기대 결과 ${w}, 실제 ${g}`);
  });
  const wantNames = [...base.names].filter(([, v]) => !gone(destPage(base.pdf, base.index, base.names, v))).map(([k]) => k).sort();
  const gotNames = [...result.names.keys()].sort();
  if (wantNames.join("\u0000") !== gotNames.join("\u0000")) problems.push(`이름 있는 목적지: 기대 ${wantNames.length}개, 결과 ${gotNames.length}개`);
}

/** 결과 j 쪽(원본 r 의 sourceIndex 쪽)의 링크 대상이 기대와 같은가 */
function linksMatch(r, sourceIndex, isBase, posInCopy, result, j) {
  const want = [];
  for (const t0 of pageLinks(r.pdf, r.refs[sourceIndex], r.index, r.names)) {
    const t = target(t0);
    if (t === null) want.push(null);
    else if (t === -1) want.push(isBase ? "?" : "?drop");
    else if (posInCopy.has(t)) want.push(posInCopy.get(t));
  }
  const got = pageLinks(result.pdf, result.refs[j], result.index, result.names);
  const same = (w) => w.length === got.length && w.every((x, k) => x === "?" || x === "?drop" || x === got[k]);
  return same(want) || same(want.filter((x) => x !== "?drop")) ? null : `결과 ${j + 1}쪽 링크: 기대 ${JSON.stringify(want).slice(0, 80)}, 실제 ${JSON.stringify(got).slice(0, 80)}`;
}

/**
 * state: 저장한 상태, base: 바탕 원본 번호, originals: Map(파일 → pdf), fileOf: 원본 번호 → 파일, resultPdf: 결과(암호는 풀어 읽은 것)
 * → { status, reason, problems }
 */
export function checkTargets({ state, base, originals, fileOf, resultPdf }) {
  const readers = new Map([...originals].map(([f, pdf]) => [f, reader(pdf)]));
  const result = reader(resultPdf);
  const posBy = new Map();
  state.order.forEach((id, j) => {
    const p = state.pages[id];
    if (p.kind === "source") posBy.set(p.source, (posBy.get(p.source) ?? new Map()).set(p.sourceIndex, j));
  });
  const problems = [];
  const basePos = posBy.get(base) ?? new Map();
  checkBaseLists(readers.get(fileOf(base)), new Set(basePos.keys()), basePos, result, problems);
  state.order.forEach((id, j) => {
    const p = state.pages[id];
    if (p.kind !== "source") return;
    const bad = linksMatch(readers.get(fileOf(p.source)), p.sourceIndex, p.source === base, posBy.get(p.source), result, j);
    if (bad) problems.push(bad);
  });
  if (problems.length === 0) return { status: "PASS", reason: null };
  return { status: "FAIL", reason: `${problems.length}건: ${problems.slice(0, MAX_PROBLEMS).join("; ")}` };
}
