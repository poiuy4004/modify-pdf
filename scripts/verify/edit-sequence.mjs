// 씨앗으로 정해지는 편집 열(스펙 6.2 "보이는 것 = 저장되는 것" 검증의 재료). 편집은 화면과 같은 길 — src/core 의 실제 연산과 History.
// 같은 씨앗은 같은 열을 낸다. 한 열에 다섯 편집 종류(옮기기·삭제·회전·끼워 넣기·빈 쪽)와 실행 취소·다시 실행이 모두 한 번 이상 나온다
// (안 나왔으면 끝에 덧붙인다). 끼워 넣을 문서마다 마지막 상태에 그 쪽이 남게 한다(없으면 맨 끝에 끼워 넣는다 — 최종 검토 I3:
// 양식·암호 문서를 끼워 넣은 저장을 문서마다 늘 본다).
import { createDocState } from "../../src/core/doc-state.ts";
import { canRedo, canUndo, commit, createHistory, redo, undo } from "../../src/core/history.ts";
import { deletePages, insertBlank, insertSource, movePages, rotatePages } from "../../src/core/page-ops.ts";

/** 한 걸음에서 실행 취소·다시 실행을 고를 확률(보고서에 적는다). 나머지는 다섯 편집 종류를 같은 확률로 */
export const SEQUENCE_ODDS = { undo: 0.12, redo: 0.08 };
export const EDIT_KINDS = ["move", "delete", "rotate", "insert", "blank"];
/** 빈 쪽 크기(pt): A4 세로, US Letter 세로 */
const BLANK_SIZES = [{ width: 595, height: 842 }, { width: 612, height: 792 }];
/** 끼워 넣은 원본 번호에 붙이는 구분자. 같은 문서를 두 번 넣으면 새 번호(`ins~2`)를 쓴다 — verify-edits 는 앞부분으로 원본을 찾는다 */
export const COPY_MARK = "~";

/** 씨앗 고정 난수(mulberry32). () => [0,1) */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pickInt = (rand, n) => Math.floor(rand() * n);

/** order 에서 서로 다른 쪽 k 개(문서 순서가 아니라 고른 순서) */
function pickIds(rand, order, k) {
  const pool = [...order];
  const out = [];
  while (out.length < k && pool.length > 0) out.push(...pool.splice(pickInt(rand, pool.length), 1));
  return out;
}

/** 편집 한 종류를 지금 상태에 적용할 인자를 고르고 적용한다. 적용할 수 없으면 null */
function applyKind(kind, rand, state, ctx) {
  const { order } = state;
  switch (kind) {
    case "move": {
      const ids = pickIds(rand, order, 1 + pickInt(rand, 3));
      const slot = pickInt(rand, order.length + 1);
      const before = slot === order.length ? null : order[slot];
      return { next: movePages(state, ids, before), args: { ids, before } };
    }
    case "delete": {
      if (order.length < 2) return null;
      const ids = pickIds(rand, order, 1 + pickInt(rand, Math.min(3, order.length - 1)));
      return { next: deletePages(state, ids), args: { ids } };
    }
    case "rotate": {
      const ids = pickIds(rand, order, 1 + pickInt(rand, 3));
      const by = rand() < 0.5 ? 90 : -90;
      return { next: rotatePages(state, ids, by), args: { ids, by } };
    }
    case "insert": {
      const from = ctx.forced ?? ctx.insertables[pickInt(rand, ctx.insertables.length)];
      const n = (ctx.copies.get(from.id) ?? 0) + 1;
      ctx.copies.set(from.id, n);
      const source = { ...from, id: `${from.id}${COPY_MARK}${n}` };
      const at = pickInt(rand, order.length + 1);
      return { next: insertSource(state, source, at), args: { source: source.id, at } };
    }
    case "blank": {
      const afterId = order[pickInt(rand, order.length)];
      const size = BLANK_SIZES[pickInt(rand, BLANK_SIZES.length)];
      const id = `blank-${++ctx.blankSeq}`; // 실행 취소 뒤에도 번호를 다시 쓰지 않는다(화면과 같은 규칙)
      ctx.blanks.push({ id, ...size });
      return { next: insertBlank(state, afterId, size, id), args: { afterId, id, ...size } };
    }
    default:
      throw new Error(`모르는 편집 종류: ${kind}`);
  }
}

/** 한 걸음: 편집이면 이력에 넣고 log 에 적는다. 바뀐 것이 없으면 적지 않는다 */
function step(kind, rand, run) {
  if (kind === "undo" || kind === "redo") {
    const can = kind === "undo" ? canUndo(run.history) : canRedo(run.history);
    if (!can) return;
    run.history = kind === "undo" ? undo(run.history) : redo(run.history);
    run.log.push({ op: kind, args: {} });
    return;
  }
  const applied = applyKind(kind, rand, run.history.present, run.ctx);
  if (applied === null || applied.next === run.history.present) return;
  run.history = commit(run.history, applied.next);
  run.log.push({ op: kind, args: applied.args });
}

function chooseKind(rand, history) {
  const r = rand();
  if (r < SEQUENCE_ODDS.undo && canUndo(history)) return "undo";
  if (r < SEQUENCE_ODDS.undo + SEQUENCE_ODDS.redo && canRedo(history)) return "redo";
  return EDIT_KINDS[pickInt(rand, EDIT_KINDS.length)];
}

/** 열에 빠진 종류를 끝에 덧붙인다(편집 종류 → 실행 취소 → 다시 실행). 적용이 안 되면(예: 1쪽에서 삭제) 앞에 쪽을 늘려 다시 해 본다 */
function fillMissing(rand, run) {
  const has = (k) => run.log.some((e) => e.op === k);
  for (const kind of EDIT_KINDS) {
    for (let tries = 0; !has(kind) && tries < 20; tries++) {
      if (kind === "delete" && run.history.present.order.length < 2) step("blank", rand, run);
      step(kind, rand, run);
    }
  }
  if (!has("undo")) step("undo", rand, run);
  if (!has("redo")) {
    if (!canRedo(run.history)) step("undo", rand, run);
    step("redo", rand, run);
  }
}

/** 마지막 상태에 쪽이 하나도 없는 끼워 넣을 문서를 하나씩 끼워 넣는다 */
function insertEach(rand, run) {
  for (const from of run.ctx.insertables) {
    if (Object.keys(run.history.present.sources).some((s) => s.split(COPY_MARK)[0] === from.id)) continue;
    run.ctx.forced = from;
    step("insert", rand, run);
    run.ctx.forced = null;
  }
}

/**
 * 씨앗으로 정해지는 편집 열을 실제 core 함수로 적용한다.
 * base: SourceInfo, insertables: SourceInfo[] → { state, history, log: [{ op, args }], blanks: [{ id, width, height }] }
 */
export function runEditSequence({ seed, base, insertables, steps = 30 }) {
  const rand = mulberry32(seed);
  const run = { history: createHistory(createDocState(base)), log: [], ctx: { insertables, copies: new Map(), blankSeq: 0, blanks: [], forced: null } };
  for (let i = 0; i < steps; i++) step(chooseKind(rand, run.history), rand, run);
  fillMissing(rand, run);
  insertEach(rand, run);
  return { state: run.history.present, history: run.history, log: run.log, blanks: run.ctx.blanks };
}
