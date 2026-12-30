import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectFiles } from "./file-inspect.ts";

const file = (name: string, size = 10) => ({ name, size }) as unknown as File;
const head = (text: string) => async () => new TextEncoder().encode(text);

test("첫 PDF 를 고른다", async () => {
  const files = [file("a.txt"), file("b.pdf")];
  const result = await inspectFiles(files, async (f) => new TextEncoder().encode(f.name === "b.pdf" ? "%PDF-1.4" : "x"));
  assert.deepEqual(result, { ok: true, file: files[1] });
});

test("모두 거절이면 첫 파일의 이유", async () => {
  const files = [file("a.txt"), file("b.txt", 0)];
  const result = await inspectFiles(files, head("x"));
  assert.deepEqual(result, { ok: false, reason: "not-pdf", file: files[0] });
});

test("머리를 읽다 실패하면 read-failed 와 그 파일", async () => {
  const files = [file("a.pdf")];
  const result = await inspectFiles(files, async () => {
    throw new Error("denied");
  });
  assert.deepEqual(result, { ok: false, reason: "read-failed", file: files[0] });
});
