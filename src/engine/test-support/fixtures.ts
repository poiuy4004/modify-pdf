// 엔진 테스트 전용 도우미(Node 전용). 본 코드에서 가져오지 않는다.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { SecurityOptions } from "@cantoo/pdf-lib";

const FIXTURE_DIR = join(import.meta.dirname, "../../../spike/fixtures/pdf");

/** 사전 검증 fixture(spike/fixtures/pdf) 를 읽는다 */
export function readFixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(FIXTURE_DIR, name)));
}

/** 임시 폴더에 바이트를 써 두고 fn 을 부른 뒤 폴더를 지운다 */
export function withTempFile<T>(bytes: Uint8Array, fn: (path: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "modifypdf-engine-"));
  try {
    const path = join(dir, "input.pdf");
    writeFileSync(path, bytes);
    return fn(path);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const checkedTools = new Set<string>();

/** poppler 도구가 없으면 원인이 분명한 문구로 실패시킨다(건너뛰지 않는다) */
export function requirePoppler(tool: "pdftotext" | "pdfinfo"): void {
  if (checkedTools.has(tool)) return;
  try {
    execFileSync(tool, ["-v"], { stdio: "ignore" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error(`이 테스트는 poppler 의 ${tool} 가 필요합니다(macOS: brew install poppler). PATH 에서 찾지 못했습니다.`);
    }
    // -v 가 0 이 아닌 코드로 끝나는 판도 있다. 실행은 됐으므로 있는 것으로 본다
  }
  checkedTools.add(tool);
}

/** poppler pdftotext 결과(쪽 나눔 포함) */
export function pdftotext(bytes: Uint8Array, userPassword?: string): string {
  requirePoppler("pdftotext");
  return withTempFile(bytes, (path) =>
    execFileSync("pdftotext", [...(userPassword !== undefined ? ["-upw", userPassword] : []), path, "-"], {
      encoding: "utf8",
    }),
  );
}

/** 평문 fixture 를 pdf-lib 로 열어 주어진 방식으로 암호를 건 바이트(AES 원본 fixture 대용) */
export async function encryptFixture(name: string, options: SecurityOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.load(readFixture(name), { updateMetadata: false });
  doc.encrypt(options);
  return doc.save({ rewrite: true });
}
