// 문단 후보 선행 측정 보고(.md) 글 만들기(5단계 D 과제 2 — paragraph-measure.mjs 에서 나눔, 파일 120줄 GC5). 글은 싣지 않는다(GC20).
const pct = (a, b) => (b === 0 ? "측정 0" : `${((a / b) * 100).toFixed(1)}%`);

/** 글자 갈래 하나의 양쪽 맞춤 줄(조정자 판정 1) */
function scriptLine(label, s) {
  return `- ${label}: 막힘 ${s.justified}/${s.candidates} (${pct(s.justified, s.candidates)}) — 오른쪽 끝 모임 ${s.byEnds}, 줄마다 Tc·Tw 다름 ${s.byTcTw}; `
    + `끝 모임이면서 Tc=Tw=0 ${s.flat}개(마지막 줄을 뺀 ${s.flatInner}줄 가운데 오른쪽 끝 0.5pt 안 ${s.flatEdge}줄)`;
}

/** 측정 보고서(report — paragraph-measure.mjs)를 마크다운 글로 */
export function measureMarkdown(r) {
  const { sum, evidence: e, scripts } = r;
  const skipped = r.docs.filter((d) => d.skip);
  return [
    `# 문단 후보 선행 측정 — ${r.date}`, "",
    ...(skipped.length > 0 ? [`**빠진 문서 ${skipped.length}개**(시간·RSS·크기·열기 실패 — 아래 수치의 분모에 없다): ${skipped.map((d) => `${d.name}(${d.skip})`).join(", ")}`, ""] : []),
    `- 표본: 여러 줄 후보 ${r.pool} 가운데 씨앗 ${r.seed} 무작위 ${r.sample}`,
    `- 후보 수 ≠ 서로 다른 문단 수: 다른 후보와 줄을 나눈 후보 ${sum.overlapping}/${sum.candidates} (${pct(sum.overlapping, sum.candidates)}), 후보에 든 줄 합 ${sum.multiLines} 가운데 서로 다른 줄 ${sum.distinctLines} — 아래 분모(후보 수)는 겹친 후보를 따로 센다`,
    `- pdftotext 빈 줄 문단과 일치: ${r.matched}/${r.sample} (${pct(r.matched, r.sample)}) — 문턱 ${r.threshold * 100}%(판정은 조정자)`,
    `- 쓸 수 있는 후보(거절 까닭 없음)만: ${r.usableMatched}/${r.usable} (${pct(r.usableMatched, r.usable)})`,
    `- pdftotext 로 읽지 못한 쪽에 든 표본: ${r.unreadable}`,
    `- 후보가 0 인 문서(문단 편집이 통째로 안 되는 꼴 — 줄마다 클립·세로로 나아가는 글 등): ${r.zeroDocs.length}개 ${r.zeroDocs.join(", ")}`,
    `- 양쪽 맞춤으로 막히는 후보: ${sum.justified}/${sum.candidates} (${pct(sum.justified, sum.candidates)})`,
    scriptLine("  한글 과반 후보", scripts.hangul),
    scriptLine("  그 밖 후보", scripts.other),
    `- 줄 지우기 계획 거절(8.3): ${sum.eraseRefused}/${sum.editable} (${pct(sum.eraseRefused, sum.editable)}) — ${JSON.stringify(sum.eraseWhy)}`,
    `- 잇기 규칙 근거(표본 후보의 줄 경계): ${e.pairs} 가운데 한글↔한글 ${e.koreanMid} (${pct(e.koreanMid, e.pairs)}), 줄 끝 하이픈 ${e.hyphenEnd} (${pct(e.hyphenEnd, e.pairs)})`,
    `- 문서 ${r.docs.length}(SKIP ${skipped.length}) · 쪽 ${sum.pages}(엔진이 읽지 못한 쪽 ${sum.unreadablePages})`, "",
    "이 측정은 지우기 계획과 후보만 잰다 — 다시 흘리기가 실제로 받아지는 비율은 과제 9 의 받아짐 측정이 잰다(D39).", "",
  ].join("\n");
}
