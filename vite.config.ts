import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { META_CSP as CSP, SECURITY_HEADERS } from "./src/config/security-headers.ts";
import { copyPdfjsAssets } from "./scripts/copy-pdfjs-assets.mjs";

// 빌드 결과의 index.html 에만 넣는 보안 정책(CSP). 개발 서버에는 넣지 않는다(HMR 과 충돌).
// 정책은 src/config/security-headers.ts 한 곳에서 정의하고 meta·preview 헤더·vercel.json 이 함께 쓴다.
// meta CSP 는 워커에 상속되지 않으므로(워커는 자기 응답 헤더를 따름) preview 도 같은 정책을 응답 헤더로 준다.
function cspPlugin(): Plugin {
  return {
    name: "modifypdf-csp",
    apply: "build",
    transformIndexHtml() {
      return [
        {
          tag: "meta",
          attrs: { "http-equiv": "Content-Security-Policy", content: CSP },
          injectTo: "head-prepend",
        },
      ];
    },
  };
}

// PDF.js 자원(public/pdfjs/)을 dev 서버 시작·빌드 시작 때 복사한다. buildStart 는 dev 서버 시작 때 한 번,
// 빌드 때 한 번 불린다(Vite 문서 api-plugin "Rolldown Hooks", context7 /vitejs/vite). npm 훅에만 두면 npx vite 로 띄울 때 빠진다.
// preview 는 이미 만든 dist/ 를 내주므로 복사가 필요 없다.
// 환경변수 MODIFYPDF_SKIP_PDFJS_COPY=1 이면 건너뛴다: 시험 안의 빌드(scripts/bundled-sources.mjs)가 작업 트리(public/pdfjs/)에
// 쓰지 않게 한다(과제 15 검토 Minor 6).
function pdfjsAssetsPlugin(): Plugin {
  return {
    name: "modifypdf-pdfjs-assets",
    buildStart() {
      if (process.env.MODIFYPDF_SKIP_PDFJS_COPY === "1") return;
      const c = copyPdfjsAssets();
      if (c.copied > 0) this.info(`PDF.js 자원 ${c.copied}개 복사`);
    },
  };
}

export default defineConfig({
  plugins: [react(), cspPlugin(), pdfjsAssetsPlugin()],
  server: { port: 5183, strictPort: true },
  preview: { port: 5184, strictPort: true, headers: { ...SECURITY_HEADERS } },
  // 번들한 의존 라이브러리의 라이선스를 dist/THIRD-PARTY-LICENSES.md 로 내보낸다(build.license, 설치본 vite 8.4.1 d.ts 확인).
  // 번들 과정에서 PDF.js 의 @licstart 머리 주석이 빠지므로 고지를 별도 파일로 함께 배포한다. 손으로 쓴 고지는
  // public/THIRD-PARTY-NOTICES.md(복사한 자산·옮긴 코드 포함).
  build: { license: { fileName: "THIRD-PARTY-LICENSES.md" } },
  worker: { format: "es" },
  // 개발 서버: fontkit 은 엔진 워커가 글꼴을 처음 쓸 때만 동적 import 해서(engine/font-shelf.ts) 시작 때 훑기에 잡히지 않는다. 캐시가 빈
  // 첫 실행에서 그때 새로 묶느라 첫 텍스트 끝내기가 멈추고 페이지 전체를 다시 읽어(열린 문서·쓰던 글을 잃음) — 미리 묶어 둔다
  // (과제 15 수정 1회차 I2. optimizeDeps.include — context7 /vitejs/vite 문서 확인). 빌드에는 영향이 없다.
  optimizeDeps: { include: ["@cantoo/fontkit"] },
});
