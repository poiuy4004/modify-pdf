// 배포 번들(화면 번들·엔진 워커 번들)에 실제로 들어가는 node_modules 파일 목록. 임시 폴더에 소스맵을 켜고
// 빌드한 뒤(vite build --sourcemap, 설치본 CLI 도움말로 옵션 확인) 소스맵의 sources 를 읽는다.
// PDF.js 워커(pdf.worker.min.mjs)는 번들하지 않고 그대로 복사하므로 목록에 없다(머리 고지 주석이 파일에 남는다).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");

/** 결과: node_modules 기준 상대 경로 목록(정렬, 중복 없음). 예: "@cantoo/pdf-lib/es/utils/base64.js" */
export function bundledSources() {
  const out = mkdtempSync(join(tmpdir(), "modifypdf-bundled-"));
  try {
    execFileSync(process.execPath, [join(ROOT, "node_modules/vite/bin/vite.js"), "build", "--sourcemap", "--outDir", out, "--emptyOutDir", "--logLevel", "error"], {
      cwd: ROOT,
      stdio: "pipe",
      // 소스 목록만 필요하므로 PDF.js 자원을 작업 트리의 public/pdfjs/ 로 복사하지 않는다(vite.config.ts)
      env: { ...process.env, MODIFYPDF_SKIP_PDFJS_COPY: "1" },
    });
    const files = new Set();
    for (const map of readdirSync(join(out, "assets")).filter((f) => f.endsWith(".map"))) {
      for (const source of JSON.parse(readFileSync(join(out, "assets", map), "utf8")).sources) {
        const i = source.lastIndexOf("node_modules/");
        // "?url" 같은 질의는 떼어 낸다(pdf.worker.min.mjs?url 은 워커 파일 주소만 번들에 넣는다 — 파일은 그대로 복사됨)
        if (i >= 0) files.add(source.slice(i + "node_modules/".length).replace(/\?.*$/, ""));
      }
    }
    return [...files].sort();
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** "@scope/name/a/b.js" → "@scope/name", "react/index.js" → "react" */
export const packageOf = (file) => {
  const parts = file.split("/");
  return parts[0].startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0];
};
