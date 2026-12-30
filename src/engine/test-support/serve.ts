// 연결 시험 도우미(Node 전용): 가짜 워커가 받은 요청에 차례로 성공으로 답하기, 보낸 요청 요약. 본 코드에서 가져오지 않는다.
import type { EngineRequest } from "../protocol.ts";
import { okAdd, okBuild, okClose, okDrop, okOpen, tick } from "./fake-transport.ts";
import type { FakeTransport } from "./fake-transport.ts";

/** 약속이 끝나면 오류(또는 성공이면 null)를 돌려준다 */
export const settle = (p: Promise<unknown>): Promise<unknown> => p.then(() => null, (e: unknown) => e);

/** 요청 하나를 그 종류의 성공으로 답한다. build 결과는 buildSize 바이트 */
export function answer(t: FakeTransport, req: EngineRequest, buildSize = 1): void {
  if (req.type === "open") t.reply(okOpen(req.id));
  else if (req.type === "add-source") t.reply(okAdd(req.id, req.sourceId));
  else if (req.type === "drop-source") t.reply(okDrop(req.id));
  else if (req.type === "close") t.reply(okClose(req.id));
  else t.reply(okBuild(req.id, buildSize));
}

/** index 번째 워커(음수면 뒤에서)가 보낸 요청을 차례로(앞의 것에 답해야 다음이 오는 재열기 포함) 성공으로 답한다 */
export async function serve(h: { transports: FakeTransport[] }, index: number, buildSize = 1): Promise<EngineRequest[]> {
  let answered = 0;
  let seen: FakeTransport | undefined;
  for (let i = 0; i < 20; i++) {
    await tick();
    const t = h.transports.at(index);
    if (t === undefined) continue;
    if (t !== seen) {
      seen = t;
      answered = 0;
    }
    while (answered < t.posted.length) answer(t, t.posted[answered++]!, buildSize);
  }
  return seen?.posted ?? [];
}

/** 보낸 요청 요약: open·add-source 는 "종류:번호:암호(없으면 -)", 나머지는 종류 */
export const summary = (reqs: readonly EngineRequest[]): string[] =>
  reqs.map((r) => (r.type === "open" || r.type === "add-source" ? `${r.type}:${r.sourceId}:${r.password ?? "-"}` : r.type));
