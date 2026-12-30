// 4단계 C 검증(과제 14 Step 3 — 수정 2 m4)의 안전 검사 변이 표: 새 글자 길의 안전 검사 한 줄을 지우거나 느슨하게 바꾸면 그 검사를 맡은 단위 시험이
// 실패해야 한다(검사가 시험으로 지켜지는가). 실행은 glyph-mutations.mjs(소스를 잠깐 바꾸고 시험을 돌린 뒤 되돌린다). 여기는 표와 순수 함수만.
// G1 찍히지 않는 글자 거절 · G2 없는 글리프 · G3 Type3 · G4 다시 읽기 · G5 원점 확인·글꼴 이름 · G6 이름 겹침 · G7 닿지 않는 개체 버리기
// (G7b 는 부분 집합 캐시 열쇠 — 저장 길에 버리기 단계가 따로 있어 G7 만으로는 시험이 통과하므로 더했다) · G8 저장 때 판정 대조 · G9 내장 허용 규칙 ·
// G10 같은 글꼴 판정 문턱 · G11 글꼴 등록소·재시도.

/** 변이: { name, what, file(저장소 기준), old(정확히 한 번 있어야 한다), new, tests(돌릴 시험 파일) } */
export const GLYPH_MUTATIONS = Object.freeze([
  { name: "G1a", what: "찍히지 않는 글자(잉크 없음) 거절", file: "src/engine/line-encode.ts", old: "if (g === null || (!g.inked && !g.space)) return", new: "if (g === null) return", tests: ["src/engine/line-glyph-plan.test.ts", "src/engine/line-encode.test.ts"] },
  { name: "G1b", what: "찍히지 않는 글자(잉크 없음) 거절", file: "src/engine/line-encode.ts", old: "if ((ink === null || ink === \"empty\") && !g.space) return { ok: false, reason: \"font-lacks\" };", new: "", tests: ["src/engine/line-glyph-plan.test.ts", "src/engine/line-encode.test.ts"] },
  { name: "G2", what: "없는 글리프 거절", file: "src/engine/line-encode.ts", old: "if (g === null || (!g.inked && !g.space)) return", new: "if (g !== null && !g.inked && !g.space) return", tests: ["src/engine/line-glyph-plan.test.ts", "src/engine/line-encode.test.ts"] },
  { name: "G3", what: "Type3 글꼴 거절", file: "src/engine/line-encode.ts", old: "if (base.font.kind === \"type3\") return { ok: false, reason: \"glyph-type3\" };", new: "", tests: ["src/engine/line-glyph-plan.test.ts", "src/engine/line-encode.test.ts"] },
  { name: "G4", what: "다시 읽기(readsBack) 확인", file: "src/engine/line-encode.ts", old: "if (width === null || !readsBack(nf.font, unit, char)) return", new: "if (width === null) return", tests: ["src/engine/line-glyph-plan.test.ts", "src/engine/line-encode.test.ts"] },
  { name: "G5a", what: "원점 확인·글꼴 이름", file: "src/engine/line-apply.ts", old: "const miss = verifyOrigins(model, after, plans);", new: "const miss = null;", tests: ["src/engine/line-glyph-plan.test.ts", "src/engine/line-apply.test.ts"] },
  { name: "G5b", what: "원점 확인·글꼴 이름", file: "src/engine/line-glyph-subset.ts", old: "return `glyph:${subset.key}:${tag}`;", new: "return subset.fontRef.tag;", tests: ["src/engine/line-glyph-plan.test.ts", "src/engine/line-glyph-subset.test.ts"] },
  { name: "G6", what: "이름 겹침 거절", file: "src/engine/line-glyph-write.ts", old: "if ([...added.keys()].some((name) => taken.has(name))) return \"name-taken\";", new: "", tests: ["src/engine/line-glyph-write.test.ts"] },
  { name: "G7", what: "닿지 않는 개체 버리기", file: "src/engine/text-edit-write.ts", old: "return dropOrphanedResources(ctx, new Set(dropped.filter((o): o is PDFRef => o instanceof PDFRef)));", new: "return 0;", tests: ["src/engine/line-glyph-write.test.ts", "src/engine/text-edit-write.test.ts"] },
  { name: "G7b", what: "닿지 않는 개체 버리기", file: "src/engine/line-glyph-subset.ts", old: "const id = cacheId(font.key, sorted);", new: "const id = cacheId(font.key, []);", tests: ["src/engine/line-glyph-write.test.ts", "src/engine/line-glyph-subset.test.ts"] },
  { name: "G8", what: "저장 때 판정 다시 대조", file: "src/engine/text-edit-write.ts", old: "if (!sameVerdict(o.verdict, edit.verdict)) throw refused(target, edit.line, \"verify\");", new: "", tests: ["src/engine/line-glyph-write.test.ts", "src/engine/text-edit-write.test.ts"] },
  { name: "G9a", what: "내장 허용(fsType) 규칙", file: "src/core/font-embed-rule.ts", old: "if (hasFvar) return \"variable\";", new: "", tests: ["src/core/font-embed-rule.test.ts", "src/engine/font-registry.test.ts", "src/judge/font-inspect.test.ts"] },
  { name: "G9b", what: "내장 허용(fsType) 규칙", file: "src/core/font-embed-rule.ts", old: "if (fsType === null) return \"no-os2\";", new: "if (fsType === null) return \"installable\";", tests: ["src/core/font-embed-rule.test.ts", "src/engine/font-registry.test.ts", "src/judge/font-inspect.test.ts"] },
  { name: "G9c", what: "내장 허용(fsType) 규칙", file: "src/core/font-embed-rule.ts", old: "if (level === \"preview-print\" || level === \"restricted\") return level;", new: "", tests: ["src/core/font-embed-rule.test.ts", "src/engine/font-registry.test.ts", "src/judge/font-inspect.test.ts"] },
  { name: "G9d", what: "내장 허용(fsType) 규칙", file: "src/core/font-embed-rule.ts", old: "if (bits & NO_SUBSETTING) return \"no-subset\";", new: "", tests: ["src/core/font-embed-rule.test.ts", "src/engine/font-registry.test.ts", "src/judge/font-inspect.test.ts"] },
  { name: "G9e", what: "내장 허용(fsType) 규칙", file: "src/core/font-embed-rule.ts", old: "if (bits & BITMAP_ONLY) return \"bitmap-only\";", new: "", tests: ["src/core/font-embed-rule.test.ts", "src/engine/font-registry.test.ts", "src/judge/font-inspect.test.ts"] },
  { name: "G9f", what: "내장 허용(fsType) 규칙", file: "src/engine/font-registry-open.ts", old: "if (rule !== \"editable\" && rule !== \"installable\") throw refuse(rule);", new: "", tests: ["src/engine/font-registry.test.ts"] },
  { name: "G10a", what: "같은 글꼴 판정 문턱", file: "src/core/glyph-font-limits.ts", old: "export const JUDGE_WIDTH_TOL = 1;", new: "export const JUDGE_WIDTH_TOL = 1.02;", tests: ["src/judge/same-font.test.ts"] },
  { name: "G10b", what: "같은 글꼴 판정 문턱", file: "src/core/glyph-font-limits.ts", old: "export const JUDGE_OUTLINE_TOL = 2;", new: "export const JUDGE_OUTLINE_TOL = 2.02;", tests: ["src/judge/same-font.test.ts"] },
  { name: "G10c", what: "같은 글꼴 판정 문턱", file: "src/core/glyph-font-limits.ts", old: "export const JUDGE_MIN_COMPARED = 5;", new: "export const JUDGE_MIN_COMPARED = 4;", tests: ["src/judge/same-font.test.ts"] },
  { name: "G10d", what: "같은 글꼴 판정 문턱", file: "src/core/glyph-font-limits.ts", old: "export const JUDGE_MAX_UNREADABLE = 0.2;", new: "export const JUDGE_MAX_UNREADABLE = 0.22;", tests: ["src/judge/same-font.test.ts"] },
  { name: "G10e", what: "같은 글꼴 판정 문턱", file: "src/judge/same-font.ts", old: "if (stats.missing > 0) return result(\"reject\", `없는 글자 ${stats.missing}`, stats);", new: "", tests: ["src/judge/same-font.test.ts"] },
  { name: "G10f", what: "같은 글꼴 판정 문턱", file: "src/judge/same-font.ts", old: "if (cmp.toRescue.length > 0 && !rescueAll(cmp, face, stats, onStep, signal)) return cancelled();", new: "", tests: ["src/judge/same-font.test.ts"] },
  { name: "G11a", what: "글꼴 등록소·재시도", file: "src/app/glyph-font-registry-client.ts", old: "if (keys === null) throw e;", new: "throw e;", tests: ["src/app/glyph-font-registry-client.test.ts"] },
  { name: "G11b", what: "글꼴 등록소·재시도", file: "src/app/glyph-font-registry-client.ts", old: "      return send(q);\n    }\n  };", new: "      return send(q).catch(async () => { await register(fonts); return send(q); });\n    }\n  };", tests: ["src/app/glyph-font-registry-client.test.ts"] },
  { name: "G11c", what: "글꼴 등록소·재시도", file: "src/engine/font-registry.ts", old: "    if (pins.has(k)) doomed.add(k);\n    else drop(k);", new: "    drop(k);", tests: ["src/engine/font-registry.test.ts"] },
  { name: "G11d", what: "글꼴 등록소·재시도", file: "src/engine/font-registry.ts", old: "  if (e === undefined) throw new EngineError(\"font-unknown\", UNKNOWN_TEXT, { fonts: [key] });\n  return e;", new: "  return e;", tests: ["src/engine/font-registry.test.ts"] },
]);

/** src 에서 m.old 를 m.new 로(정확히 한 번 있을 때만): { src, line(1부터) } 또는 { error } */
export function mutated(src, m) {
  const n = src.split(m.old).length - 1;
  if (n !== 1) return { error: `찾은 수 ${n}` };
  const at = src.indexOf(m.old);
  return { src: src.slice(0, at) + m.new + src.slice(at + m.old.length), line: src.slice(0, at).split("\n").length };
}

/** node --test --test-reporter=tap 출력에서 실패한 시험 이름(파일 단위 줄 — files 또는 root 기준 절대 경로 — 은 뺀다). 정렬·중복 없음 */
export function failedTests(tap, files, root) {
  const skip = new Set(files.flatMap((f) => [f, `${root}/${f}`, f.split("/").at(-1)]));
  const names = [...tap.matchAll(/^\s*not ok \d+ - (.*)$/gmu)].map((m) => m[1].trim()).filter((n) => !skip.has(n));
  return [...new Set(names)].sort();
}
