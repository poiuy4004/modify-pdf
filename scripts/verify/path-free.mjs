// scripts/verify/path-free.mjs
// 보고서에 싣는 자식 출력(stderr 등)에서 절대 경로를 지운다(GC8 — 경로·계정 이름을 보고서에 남기지 않는다, 과제 9 검토 m7).
// 저장소 뿌리 → ".", 홈 디렉터리 → "~" 순서(뿌리가 홈 아래에 있으므로 뿌리를 먼저). 그 뒤에도 남은 /Users/<이름>·/home/<이름> 은 "~" 로 바꾼다.
import { homedir } from "node:os";
import { ROOT } from "./common.mjs";

/** text 의 절대 경로를 지운 것. root·home 은 시험용(기본 = 이 저장소 뿌리·이 계정 홈) */
export function pathFree(text, { root = ROOT, home = homedir() } = {}) {
  let out = String(text);
  for (const [from, to] of [[root, "."], [home, "~"]]) if (from) out = out.split(from).join(to);
  return out.replace(/\/(?:Users|home)\/[^/\s:'")]+/g, "~");
}
