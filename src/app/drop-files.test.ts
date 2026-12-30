import { test } from "node:test";
import assert from "node:assert/strict";
import { filesFromTransfer } from "./drop-files.ts";

type FakeItem = { kind: string; isDir?: boolean; file?: File | null; noEntryApi?: boolean };

function transfer(items: FakeItem[], files: File[] = []): Parameters<typeof filesFromTransfer>[0] {
  return {
    items: items.map((i) => ({
      kind: i.kind,
      getAsFile: () => i.file ?? null,
      webkitGetAsEntry: i.noEntryApi ? undefined : () => (i.kind === "file" ? { isDirectory: i.isDir === true } : null),
    })),
    files,
  } as unknown as Parameters<typeof filesFromTransfer>[0];
}

const f = (name: string) => ({ name }) as unknown as File;

test("폴더는 세고 파일은 모은다", () => {
  const a = f("a.pdf");
  const result = filesFromTransfer(transfer([{ kind: "file", file: a }, { kind: "file", isDir: true, file: f("dir") }]));
  assert.deepEqual(result, { files: [a], folders: 1 });
});

test("파일이 아닌 항목(글자)은 무시한다", () => {
  assert.deepEqual(filesFromTransfer(transfer([{ kind: "string" }])), { files: [], folders: 0 });
});

test("webkitGetAsEntry 가 없으면 파일로 본다", () => {
  const a = f("a.pdf");
  assert.deepEqual(filesFromTransfer(transfer([{ kind: "file", file: a, noEntryApi: true }])), { files: [a], folders: 0 });
});

test("items 가 비어 있으면 files 목록으로 대신한다", () => {
  const a = f("a.pdf");
  assert.deepEqual(filesFromTransfer(transfer([], [a])), { files: [a], folders: 0 });
});

// ── 과제 14: 그림 파일 가려내기 ──
import { allImageFiles, draggedImagesOnly, draggedKind, isImageFile } from "./drop-files.ts";

const file = (name: string, type: string) => ({ name, type }) as unknown as File;

test("isImageFile: MIME image/* 이거나 그림 확장자면 그림 길(형식은 그림 워커가 매직 바이트로 다시 본다)", () => {
  assert.equal(isImageFile(file("a.png", "image/png")), true);
  assert.equal(isImageFile(file("사진.HEIC", "")), true, "MIME 이 비어도 확장자로");
  assert.equal(isImageFile(file("가짜.png", "")), true, "이름만 .png 인 글 파일도 그림 길 — 워커가 형식 오류를 알린다");
  assert.equal(isImageFile(file("drawing.svg", "image/svg+xml")), true, "SVG 도 그림 길로 가서 받지 않는 형식이라고 알린다");
  assert.equal(isImageFile(file("a.pdf", "application/pdf")), false);
  assert.equal(isImageFile(file("noext", "")), false);
});

test("allImageFiles: 모두 그림일 때만(빈 목록·PDF 가 섞이면 거짓)", () => {
  assert.equal(allImageFiles([file("a.png", "image/png"), file("b.jpg", "image/jpeg")]), true);
  assert.equal(allImageFiles([file("a.png", "image/png"), file("b.pdf", "application/pdf")]), false);
  assert.equal(allImageFiles([]), false);
});

test("draggedImagesOnly: 끄는 동안 항목의 MIME 이 모두 image/* 인 파일일 때만", () => {
  const t = (items: { kind: string; type: string }[]) => ({ items }) as unknown as DataTransfer;
  assert.equal(draggedImagesOnly(t([{ kind: "file", type: "image/png" }, { kind: "file", type: "image/webp" }])), true);
  assert.equal(draggedImagesOnly(t([{ kind: "file", type: "image/png" }, { kind: "file", type: "application/pdf" }])), false);
  assert.equal(draggedImagesOnly(t([{ kind: "file", type: "" }])), false, "MIME 을 모르면 그림으로 보지 않는다(2단계 표시 그대로)");
  assert.equal(draggedImagesOnly(t([])), false);
  assert.equal(draggedImagesOnly(null), false);
});

test("draggedKind(판정 4): 끄는 동안 모두 그림이면 images, MIME 을 모르는 파일이 섞였지만 그림 아닌 것이 확실하지 않으면 unknown(HEIC 등)", () => {
  const t = (items: { kind: string; type: string }[]) => ({ items }) as unknown as DataTransfer;
  assert.equal(draggedKind(t([{ kind: "file", type: "image/png" }])), "images");
  assert.equal(draggedKind(t([{ kind: "file", type: "" }])), "unknown", "MIME 이 빈 HEIC");
  assert.equal(draggedKind(t([{ kind: "file", type: "image/png" }, { kind: "file", type: "" }])), "unknown");
  assert.equal(draggedKind(t([{ kind: "file", type: "" }, { kind: "file", type: "application/pdf" }])), "other", "PDF 가 확실히 섞이면 2단계 길");
  assert.equal(draggedKind(t([{ kind: "file", type: "application/pdf" }])), "other");
  assert.equal(draggedKind(t([{ kind: "string", type: "text/plain" }])), "other");
  assert.equal(draggedKind(t([])), "other");
  assert.equal(draggedKind(null), "other");
});
