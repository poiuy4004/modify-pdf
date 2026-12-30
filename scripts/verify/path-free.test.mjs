// 보고서용 출력에서 절대 경로 지우기(과제 9 검토 m7 — GC8)
import assert from "node:assert/strict";
import { test } from "node:test";
import { pathFree } from "./path-free.mjs";

const at = { root: "/srv/u1/work/repo", home: "/srv/u1" };

test("저장소 뿌리는 \".\", 홈은 \"~\" 로 바꾼다 — 뿌리를 먼저(홈 아래이므로)", () => {
  const stack = "Error: x\n    at f (file:///srv/u1/work/repo/src/a.ts:3:5)\n    at g (/srv/u1/.cache/b.js:1:1)";
  assert.equal(pathFree(stack, at), "Error: x\n    at f (file://./src/a.ts:3:5)\n    at g (~/.cache/b.js:1:1)");
});

test("다른 계정의 홈 경로도 이름 없이 \"~\" 로 바꾼다", () => {
  const other = ["", "Users", "other", "x.pdf"].join("/"); // 다른 계정(지어낸 이름)의 맥 홈 경로
  assert.equal(pathFree(`open '${other}' failed; /home/bob/y`, at), "open '~/x.pdf' failed; ~/y");
});

test("경로가 없으면 그대로, 문자열이 아니어도 문자열로", () => {
  assert.equal(pathFree("RangeError: out of memory", at), "RangeError: out of memory");
  assert.equal(pathFree(undefined, at), "undefined");
});
