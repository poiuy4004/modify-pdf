// 읽기 화면을 보이기 전에 끝내는 검사: 파일 앞부분만 보고 PDF 인지 거른다. 여러 파일이면 첫 PDF 를 고른다.
import { checkFile, type FileRejection } from "../core/file-check.ts";

export type Inspection =
  | { ok: true; file: File }
  | { ok: false; reason: FileRejection | "read-failed"; file: File };

export async function inspectFiles(
  files: readonly File[],
  readHead: (file: File) => Promise<Uint8Array>,
): Promise<Inspection | null> {
  let firstFailure: Inspection | null = null;
  for (const file of files) {
    const verdict = await inspectOne(file, readHead);
    if (verdict.ok) return verdict;
    firstFailure ??= verdict;
  }
  return firstFailure;
}

async function inspectOne(file: File, readHead: (file: File) => Promise<Uint8Array>): Promise<Inspection> {
  try {
    const checked = checkFile({ size: file.size, head: await readHead(file) });
    return checked.ok ? { ok: true, file } : { ok: false, reason: checked.reason, file };
  } catch {
    return { ok: false, reason: "read-failed", file };
  }
}
