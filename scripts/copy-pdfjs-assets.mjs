// PDF.js 의 cmaps·standard_fonts·wasm·iccs 와 pdfjs-dist 의 LICENSE 를 public/pdfjs/ 로 복사한다.
// 같은 출처에서 제공하기 위함이다(외부 CDN 을 쓰지 않는다). 각 폴더의 라이선스 파일(LICENSE_FOXIT 등)은 폴더째 함께 간다.
// 이미 있고 내용(SHA-256)이 같으면 건너뛰고, 다르면 덮어쓴다(크기만 보면 버전을 올렸을 때 낡은 자원이 남을 수 있다).
// vite.config.ts 의 플러그인이 dev 서버 시작·빌드 시작 때 부르고(npx vite 로 직접 띄워도 돈다), 손으로도 돌릴 수 있다.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const FOLDERS = ["cmaps", "standard_fonts", "wasm", "iccs"];
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const digest = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const sameContent = (a, b) => existsSync(b) && statSync(a).size === statSync(b).size && digest(a) === digest(b);

function copyFile(source, target, counter) {
  if (sameContent(source, target)) {
    counter.skipped += 1;
  } else {
    copyFileSync(source, target);
    counter.copied += 1;
  }
}

function copyFolder(from, to, counter) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) copyFolder(source, target, counter);
    else copyFile(source, target, counter);
  }
}

/** sourceRoot(pdfjs-dist 폴더)의 자원을 targetRoot 로 복사한다. 결과: { copied, skipped } */
export function copyPdfjsAssets(sourceRoot = join(ROOT, "node_modules", "pdfjs-dist"), targetRoot = join(ROOT, "public", "pdfjs")) {
  if (!existsSync(sourceRoot)) throw new Error("pdfjs-dist 가 설치되어 있지 않습니다. 먼저 npm ci 를 실행하세요.");
  const counter = { copied: 0, skipped: 0 };
  for (const folder of FOLDERS) {
    const from = join(sourceRoot, folder);
    if (!existsSync(from)) throw new Error(`pdfjs-dist/${folder} 폴더가 없습니다.`);
    copyFolder(from, join(targetRoot, folder), counter);
  }
  copyFile(join(sourceRoot, "LICENSE"), join(targetRoot, "LICENSE"), counter);
  return counter;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const c = copyPdfjsAssets();
  console.log(`PDF.js 자원: 복사 ${c.copied}개, 건너뜀 ${c.skipped}개`);
}
