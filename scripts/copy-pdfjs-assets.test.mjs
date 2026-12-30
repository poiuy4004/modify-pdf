import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyPdfjsAssets } from "./copy-pdfjs-assets.mjs";

function fakePdfjs() {
  const dir = mkdtempSync(join(tmpdir(), "modifypdf-copy-"));
  const src = join(dir, "pdfjs-dist");
  for (const f of ["cmaps", "standard_fonts", "wasm", "iccs"]) {
    mkdirSync(join(src, f), { recursive: true });
    writeFileSync(join(src, f, "a.bin"), `${f}-v1`);
  }
  writeFileSync(join(src, "standard_fonts", "LICENSE_FOXIT"), "foxit");
  writeFileSync(join(src, "LICENSE"), "apache");
  return { dir, src, dst: join(dir, "public-pdfjs") };
}

test("copyPdfjsAssets: 네 폴더와 pdfjs-dist 의 LICENSE 를 복사한다", () => {
  const { dir, src, dst } = fakePdfjs();
  try {
    const c = copyPdfjsAssets(src, dst);
    assert.equal(readFileSync(join(dst, "LICENSE"), "utf8"), "apache");
    assert.equal(readFileSync(join(dst, "standard_fonts", "LICENSE_FOXIT"), "utf8"), "foxit");
    assert.equal(readFileSync(join(dst, "wasm", "a.bin"), "utf8"), "wasm-v1");
    assert.deepEqual(c, { copied: 6, skipped: 0 });
    assert.deepEqual(copyPdfjsAssets(src, dst), { copied: 0, skipped: 6 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("copyPdfjsAssets: 크기가 같아도 내용이 다르면 덮어쓴다(버전을 올렸을 때 낡은 자원이 남지 않게)", () => {
  const { dir, src, dst } = fakePdfjs();
  try {
    copyPdfjsAssets(src, dst);
    writeFileSync(join(src, "cmaps", "a.bin"), "cmaps-v2"); // 같은 길이
    assert.deepEqual(copyPdfjsAssets(src, dst), { copied: 1, skipped: 5 });
    assert.equal(readFileSync(join(dst, "cmaps", "a.bin"), "utf8"), "cmaps-v2");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
