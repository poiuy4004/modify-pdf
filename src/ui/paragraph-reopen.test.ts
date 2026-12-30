// 문단 편집에 든 줄을 누르면 줄 칸 대신 그 문단을 다시 연다(5단계 D 과제 15 — D40, paragraph-reopen.ts)
import assert from "node:assert/strict";
import { test } from "node:test";
import { PARAGRAPH_TEXT } from "../app/paragraph-text.ts";
import { createDocState, type DocState } from "../core/doc-state.ts";
import { putParagraphEdit } from "../core/paragraph-edit-ops.ts";
import type { ParagraphEdit } from "../core/paragraph-edits.ts";
import type { ParagraphUiModule } from "./paragraph-chunk.ts";
import { openParagraph } from "./paragraph-open.ts";
import { reopenParagraph, type ReopenHost } from "./paragraph-reopen.ts";
import { createParagraphSession } from "./paragraph-session.ts";
import { TOGGLE_TEXT } from "./paragraph-toggle-steps.ts";

const edit: ParagraphEdit = { lines: [2, 3], prints: ["a".repeat(16), "b".repeat(16)], text: "저장된 글", verdict: { lines: 2, grown: 0, overlap: false } };
const withEdit = (): DocState => putParagraphEdit(createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 2 }), "a:0", edit);

function hostOf(state: DocState, drafting = false) {
  const said: string[] = [], reported: string[] = [];
  const store = { getState: () => ({ doc: { history: { present: state } } }) };
  const session = createParagraphSession();
  const host = {
    store, report: (t: string) => void reported.push(t),
    paragraphs: { store, engine: {}, session },
    lines: { session: { get: () => (drafting ? {} : null) }, status: (t: string) => void said.push(t) },
  } as unknown as ReopenHost;
  return { host, said, reported, session };
}

const fakeUi = (answer: string | null, calls: unknown[][] = []) => async () =>
  ({ openParagraph: async (...a: unknown[]) => (calls.push(a), answer) }) as unknown as ParagraphUiModule;

test("reopenParagraph: 문단 편집에 들지 않은 줄은 null(줄 칸으로), 든 줄은 조각의 openParagraph 로 다시 연다 — 그 쪽·줄·줄 정보·알림 띠를 넘긴다", async () => {
  const { host, said, reported } = hostOf(withEdit());
  assert.equal(reopenParagraph(host, "a:0", 1, [], fakeUi(null)), null);
  assert.equal(reopenParagraph(host, "a:1", 2, [], fakeUi(null)), null, "다른 쪽의 같은 줄 번호는 아니다");
  const calls: unknown[][] = [];
  const infos = [{ line: 2 }] as never;
  const run = reopenParagraph(host, "a:0", 3, infos, fakeUi(null, calls));
  assert.ok(run !== null);
  await run;
  assert.equal(calls.length, 1);
  const [wiring, page, line, passed, signal, clean, say] = calls[0]!;
  assert.deepEqual([wiring, page, line, passed, signal], [host.paragraphs, "a:0", 3, infos, undefined]);
  assert.equal((clean as () => boolean)(), true);
  (say as (t: string) => void)("닫힘");
  assert.deepEqual(reported, ["닫힘"]);
  assert.deepEqual(said, [], "열렸으면 알릴 것이 없다");
});

test("reopenParagraph: 돌려받은 문구는 줄 상태 알림으로, 빈 글(낡은 답)은 알리지 않는다, 조각을 받지 못하면 loadFailed", async () => {
  const a = hostOf(withEdit());
  await reopenParagraph(a.host, "a:0", 2, [], fakeUi("가린 영역에 든 줄이 있어 문단으로 편집할 수 없습니다."));
  await reopenParagraph(a.host, "a:0", 2, [], fakeUi(""));
  await reopenParagraph(a.host, "a:0", 2, [], () => Promise.reject(new Error("못 받음")));
  assert.deepEqual(a.said, ["가린 영역에 든 줄이 있어 문단으로 편집할 수 없습니다.", TOGGLE_TEXT.loadFailed]);
});

test("reopenParagraph: 문단 세션이 이미 열려 있으면 조각의 openBusy 를 알리고 열린 세션은 그대로(실제 openParagraph)", async () => {
  const { host, said, session } = hostOf(withEdit());
  const open = { page: "a:1", chain: [0, 1], lines: [0, 1], text: "고치던 글", taken: [], reopened: false };
  session.open(open);
  await reopenParagraph(host, "a:0", 2, [], async () => ({ openParagraph }) as unknown as ParagraphUiModule);
  assert.deepEqual(said, [PARAGRAPH_TEXT.openBusy]);
  assert.equal(session.getState(), open);
});

test("reopenParagraph: 줄 칸이 열려 있으면 clean 이 거짓 — 기다리는 사이 시작한 줄 편집을 덮지 않는다", async () => {
  const calls: unknown[][] = [];
  const { host } = hostOf(withEdit(), true);
  await reopenParagraph(host, "a:0", 2, [], fakeUi(null, calls));
  assert.equal((calls[0]![5] as () => boolean)(), false);
});
