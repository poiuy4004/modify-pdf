// 5단계 B1 과제 13 ⑨(스펙 9.1 B1 + 계획 개정 1 M13): 가리기 엔진 소스의 한 곳을 지우거나 바꾸면 가리기 시험이 실패해야 한다(약속이 시험으로 지켜지는가).
// 실행은 redact-mutations.mjs(소스를 잠깐 바꾸고 시험을 돌린 뒤 되돌린다 — 4단계 C glyph-mutations.mjs 꼴). 여기는 표와 시험 파일 목록만.
// R1~R7 은 과제 13 본문 ⑨, R8~R15 는 개정 1 M13 의 더함, R16~R18 은 최종 검토(C-1·I-1·I-2) 고침의 더함.
// R19~R59 는 5단계 B2 과제 11 의 더함(R41 은 과제 12 앞 고침, R42~R48 은 그 고침 1, R49~R52 는 고침 2, R53~R59 는 최종 고침)(redact-mutation-list-b2.mjs — 저마다 잡을 시험 파일 test 를 적는다).
// R60~R71 은 5단계 B3 과제 17 의 더함(redact-mutation-list-b3.mjs — 남은 곳 찾기·지우기). 가리기 시험 목록에 remnant-·scrub- 시험을 더했다.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./common.mjs";
import { B2_MUTATIONS } from "./redact-mutation-list-b2.mjs";
import { B3_MUTATIONS } from "./redact-mutation-list-b3.mjs";

/** 돌릴 가리기 시험: src/engine 의 build-redact*·redact-*·preview-redact·remnant-*·scrub-* 시험 파일 전부(저장소 기준 경로, 정렬) */
export function redactTests(root = ROOT) {
  const dir = join(root, "src/engine");
  return readdirSync(dir).filter((f) => /^(build-redact|redact-|preview-redact|remnant-|scrub-).*\.test\.ts$/u.test(f)).sort().map((f) => `src/engine/${f}`);
}

/** 변이: { name, what, file(저장소 기준), old(정확히 한 번 있어야 한다), new, test?(B2 — 잡을 시험 파일) } — 시험은 모두 redactTests()(B2 는 test 를 먼저) */
export const REDACT_MUTATIONS = Object.freeze([
  { name: "R1", what: "뺄 글자 하나 남기기", file: "src/engine/redact-collect.ts", old: "const shows = rewriteShows(content, f.read, new Set(glyphs));", new: "const shows = rewriteShows(content, f.read, new Set(glyphs.slice(1)));" },
  { name: "R2", what: "그림 이름 정리 빼기(그 쪽 자원 사본의 첫 걸음)", file: "src/engine/redact-cleanup.ts", old: "attachImages(ctx, leaf, [], plan.goneImageNames);", new: "" },
  { name: "R3", what: "/Thumb 남기기", file: "src/engine/redact-cleanup.ts", old: "const EXTRAS: readonly Extra[] = [\"Thumb\", \"PieceInfo\", \"Metadata\"];", new: "const EXTRAS: readonly Extra[] = [\"PieceInfo\", \"Metadata\"];" },
  { name: "R4", what: "대체 글 남기기(표시 내용 BDC 패치 빼기)", file: "src/engine/redact-collect.ts", old: "const patches: Patch[] = [...shows, ...marked.patches];", new: "const patches: Patch[] = [...shows];" },
  { name: "R5", what: "주석 남기기", file: "src/engine/redact-cleanup.ts", old: "dropAnnots(ctx, leaf, plan.annots);", new: "" },
  { name: "R6", what: "칠하기를 `n` 대신 그대로 두기", file: "src/engine/redact-collect.ts", old: "patches.push(tokenPatch(content, p.opStart, p.opEnd, \"n\"));", new: "void p;" },
  { name: "R7", what: "보정 숫자 부호 뒤집기", file: "src/engine/redact-show.ts", old: "n += (-this.removedTx * 1000) / this.scale;", new: "n += (this.removedTx * 1000) / this.scale;" },
  { name: "R8", what: "bad 글자 쪽 막음 빼기(D6′)", file: "src/engine/redact-glyphs.ts", old: "if (read.glyphs.some((g) => g.bad !== null)) return \"glyph-width\";", new: "" },
  { name: "R9", what: "ownStart 를 개체 쓰기 전 길이로(I2)", file: "src/engine/redact-write-page.ts", old: "ownStart: ownStartOf(content, t.tail)", new: "ownStart: content.bytes.length" },
  { name: "R10", what: "그림 OBJR 빼기 생략(I4)", file: "src/engine/build-structure-walk.ts", old: "if (goneKid(w, v, pg)) return false;", new: "" },
  { name: "R11", what: "dropXfa 생략(I14)", file: "src/engine/build-dependents.ts", old: "xfaRemoved: redacted.widgetGone && dropXfa(pdf)", new: "xfaRemoved: false" },
  { name: "R12", what: "BDC 대체 글 남기기(/Properties 복제에서 대체 글 열쇠를 빼지 않음 — D13)", file: "src/engine/redact-cleanup.ts", old: "for (const k of r.dropKeys) copy.delete(N(k));", new: "" },
  { name: "R13", what: "StructElem /Alt 남기기(I13/D13′)", file: "src/engine/build-structure-walk.ts", old: "if (hit) for (const key of ALT_KEYS) elem.delete(N(key));", new: "" },
  { name: "R14", what: "flush 생략(3단계 글상자 글자가 남음 — D4)", file: "src/engine/build.ts", old: "await pdf.flush();", new: "" },
  { name: "R15", what: "줄 정보 text 비우기 생략(C2/D25′)", file: "src/engine/redact-lines.ts", old: "(covered(l) ? { ...l, text: \"\", block: \"redacted\" } : l)", new: "(covered(l) ? { ...l, block: \"redacted\" } : l)" },
  { name: "R16", what: "이름 속성 원래 사전 남기기(그 쪽 자원 사본의 원래 이름 항목을 대체 글 뺀 복제로 바꾸지 않음 — 최종 검토 C-1)", file: "src/engine/redact-cleanup.ts", old: "props.set(N(r.from), copy.clone(ctx));", new: "" },
  { name: "R17", what: "/ParentTree 로만 닿는 구조 요소 건너뛰기(최종 검토 I-1)", file: "src/engine/build-structure.ts", old: "dropParentTreeAlt(w, root);", new: "" },
  { name: "R18", what: "순환 구조 트리 감지 빼기(최종 검토 I-2)", file: "src/engine/build-structure-walk.ts", old: "if (w.onPath.has(elem)) throw new Uncertain();", new: "" },
  ...B2_MUTATIONS,
  ...B3_MUTATIONS,
]);
