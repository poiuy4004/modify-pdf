// 5단계 B3 과제 17: 합성·코퍼스가 함께 쓰는 r2 의 저장 쪽 재료 — 지우기를 모두 켠 저장(D15), pdfinfo -meta(D16 카탈로그 XMP 통째),
// 적용 영역 없고 깃발을 다 끈(말은 실은) 저장이 원본 그대로인지(약속 16-① — 최종 고침 판정 1: 효력 = anyScrub, 앱은 [적용] 커밋만 깃발을 켠다), 깃발을 다 끄고 말은 실은 저장이 지우기 없는 적용 저장과 같은지(16-② — 고침 1 I5·고침 2 N5 gateOff).
// 암호 문서는 저장마다 바이트가 달라(무작위 IV) 푼 객체 내용으로 견준다(redact-b3-canon.mjs). r4 의 쪽 덮음 셈은 redact-b3-cover.mjs 로 옮겼다(고침 1 M8).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { SCRUB_FLAGS } from "../../src/core/remnant-report.ts";
import { poppler } from "./edit-checks.mjs";
import { isEncrypted, sameSave } from "./redact-b3-canon.mjs";
import { allScrubs, sameCounts } from "./redact-b3-session.mjs";

/** 견줄 수 없으면(암호 문서를 다시 열지 못함 등) null */
async function compare(a, b, how) {
  try { return await sameSave(a, b, how); } catch { return how.encrypted ? null : false; }
}

/**
 * 16-② 문 시험 상태(고침 2 N5): 깃발은 모두 거짓이되 말·쪽·아는 쪽은 그대로 실은 상태. 앱은 넷 다 끄면 mergeScrubs 가 NO_SCRUBS 로 돌려주므로
 * (scrubs.ts) 그 길의 저장 비교는 같은 상태를 두 번 저장한 결정성 확인일 뿐이다 — 16-② 는 앱에서 구조로 보장된다. 이 상태는 걸이 문(scrubsInEffect)을 직접 지난다
 */
export const gateOff = (state) => ({ ...state, scrubs: { ...state.scrubs, ...Object.fromEntries(SCRUB_FLAGS.map((f) => [f, false])) } });

/**
 * 지우기 넷을 켠 저장(파일로도 — pdfinfo 가 읽는다)과 그 재료: counts(깃발마다 확인 창 셈 = 저장 셈), metaEmpty(pdfinfo -meta 출력이 빔),
 * pristine(적용 영역 없는 base 에 말만 싣고 깃발을 끈 gateOff 저장 = bareBytes — 16-①, 판정 1), offSame(gateOff 상태의 저장 = preBytes — 16-②), encrypted
 */
export async function scrubbedSave(session, { applied, base, remnants, bareBytes, preBytes, workDir, password }) {
  const saved = await session.build(allScrubs(applied, remnants));
  const path = join(workDir, "b3-scrubbed.pdf");
  writeFileSync(path, saved.bytes);
  const meta = poppler("pdfinfo", [...(password ? ["-upw", password] : []), "-meta", path]);
  const how = { encrypted: await isEncrypted(bareBytes), password };
  const plus = await session.build(gateOff(allScrubs(base, remnants)), true);
  const off = await session.build(gateOff(allScrubs(applied, remnants)));
  return {
    saved, path, counts: sameCounts(remnants, saved.detail), metaEmpty: meta.ok ? meta.stdout.trim() === "" : false,
    pristine: await compare(plus.bytes, bareBytes, how), offSame: await compare(off.bytes, preBytes, how), encrypted: how.encrypted,
    destsRenamed: saved.detail?.scrubs?.found?.destsRenamed ?? 0,
  };
}
